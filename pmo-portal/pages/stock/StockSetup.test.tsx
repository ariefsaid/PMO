import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/ui';
import { AppError } from '@/src/lib/appError';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';

const ownership = vi.hoisted(() => ({ mode: 'pmo' }));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ isOwnershipCacheSynced: () => true, routeDomainWrite: () => ownership.mode, subscribeOwnershipCache: () => () => {} }));

const { master, profile, project, reports, tags } = vi.hoisted(() => ({
  master: {
    listUnits: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn(), listKeepers: vi.fn(),
    createUnit: vi.fn(), updateUnit: vi.fn(), createItem: vi.fn(), updateItem: vi.fn(),
    createWarehouse: vi.fn(), updateWarehouse: vi.fn(), archive: vi.fn(), setKeeper: vi.fn(),
  },
  tags: { list: vi.fn(), create: vi.fn(), update: vi.fn(), archive: vi.fn() },
  profile: { listOrgProfiles: vi.fn() },
  project: { listIdentity: vi.fn() },
  reports: { onHand: vi.fn() },
}));
vi.mock('@/src/lib/repositories/stockSiteWork', () => ({ stockSiteWorkRepository: { tags } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, reports }, profile, project } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));

let realRole: Role = 'Admin';
let effectiveRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole, effectiveRole }) }));

import StockSetup from './StockSetup';

const unit = { id: 'u1', org_id: 'org-1', code: 'bag', name: 'Bag', whole_only: true, archived_at: null, created_at: '2026-01-01T00:00:00Z' };
const item = { id: 'i1', org_id: 'org-1', code: 'CEM-50', name: 'Cement 50kg', description: null, unit_id: 'u1', lead_time_days: 7, archived_at: null, created_at: '2026-01-01T00:00:00Z' };
const wh = { id: 'w1', org_id: 'org-1', code: 'CENTRAL', name: 'Central store', kind: 'central', project_id: null, archived_at: null, created_at: '2026-01-01T00:00:00Z' };
const members = [
  { id: 'p1', full_name: 'Ayu Keeper', status: 'active' },
  { id: 'p2', full_name: 'Bima Gone', status: 'disabled' },
];

const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="location" data-path={location.pathname} data-search={location.search} />;
};

const renderPage = (role: Role = 'Admin', viewingAs: Role = role, initialEntry = '/stock/setup') => {
  realRole = role;
  effectiveRole = viewingAs;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <LocationProbe />
          <StockSetup />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
};

beforeAll(() => {
  i18next.addResourceBundle('en', 'stock', stockEn, true, true); // the suite mounts no catalogue by default
});

beforeEach(() => {
  vi.clearAllMocks();
  ownership.mode = 'pmo';
  tags.list.mockResolvedValue([]);
  tags.create.mockResolvedValue({});
  master.listUnits.mockResolvedValue([unit]);
  master.listItems.mockResolvedValue([item]);
  master.listWarehouses.mockResolvedValue([wh]);
  master.listKeepers.mockResolvedValue([]);
  for (const k of ['createUnit', 'updateUnit', 'createItem', 'updateItem', 'createWarehouse', 'updateWarehouse', 'archive', 'setKeeper'] as const) master[k].mockResolvedValue(undefined);
  profile.listOrgProfiles.mockResolvedValue(members);
  project.listIdentity.mockResolvedValue([{ id: 'pr1', name: 'Tower A' }]);
  reports.onHand.mockResolvedValue([]);
});

describe('StockSetup screen states (AC-STK-032)', () => {
  it('AC-STK-032 shows a loading skeleton, then the populated rows', async () => {
    renderPage();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(await screen.findByText('Bag')).toBeInTheDocument();
    expect(screen.queryByTestId('liststate-loading')).not.toBeInTheDocument();
  });

  it('AC-STK-032 an empty collection offers the first-add action', async () => {
    master.listUnits.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No units yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add the first unit' })).toBeInTheDocument();
  });

  it('AC-STK-032 an error shows a retry and no zero rows', async () => {
    master.listUnits.mockRejectedValueOnce(new AppError('boom'));
    renderPage();
    expect(await screen.findByText("Couldn't load stock setup")).toBeInTheDocument();
    master.listUnits.mockResolvedValue([unit]);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('Bag')).toBeInTheDocument();
  });

  it('AC-STK-032 an archived row is dimmed with a Restore action', async () => {
    master.listUnits.mockResolvedValue([{ ...unit, archived_at: '2026-02-01T00:00:00Z' }]);
    renderPage('Admin', 'Admin', '/stock/setup?archived=true');
    expect(await screen.findByText('Archived')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: /row actions/i })[0]);
    expect(await screen.findByRole('menuitem', { name: 'Restore' })).toBeInTheDocument();
  });
});

describe('StockSetup reads only the open tab', () => {
  it('the Units tab reads the units once; items, locations, keepers, people and projects wait for their tab', async () => {
    renderPage();
    expect(await screen.findByText('Bag')).toBeInTheDocument();
    expect(master.listUnits).toHaveBeenCalledOnce();
    for (const [name, read] of Object.entries({ items: master.listItems, locations: master.listWarehouses, keepers: master.listKeepers, people: profile.listOrgProfiles, projects: project.listIdentity, onHand: reports.onHand })) expect(read, name).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('tab', { name: 'Warehouses' }));
    expect(await screen.findByText('Central store')).toBeInTheDocument();
    expect(master.listKeepers).toHaveBeenCalledOnce();
    expect(master.listItems).not.toHaveBeenCalled();
  });
});

describe('StockSetup section navigation', () => {
  it('offers the Stock section strip and returns to On hand from Setup', async () => {
    renderPage();
    await screen.findByText('Bag');
    const stockSections = screen.getByRole('navigation', { name: 'Stock sections' });

    expect(within(stockSections).getByRole('link', { name: 'Setup' })).toHaveAttribute('aria-current', 'page');
    await userEvent.click(within(stockSections).getByRole('link', { name: 'On hand' }));
    expect(screen.getByTestId('location')).toHaveAttribute('data-path', '/stock');
  });
});

describe('StockSetup tabs a11y', () => {
  it('C1: shows on-hand quantity beside an item before its archive rule is needed', async () => {
    reports.onHand.mockResolvedValue([
      { itemId: 'i1', itemCode: 'CEM-50', itemName: 'Cement 50kg', unitCode: 'bag', wholeOnly: true, warehouseId: 'w1', warehouseCode: 'CENTRAL', warehouseName: 'Central store', warehouseKind: 'central', qtyOnHand: '7' },
      { itemId: 'i1', itemCode: 'CEM-50', itemName: 'Cement 50kg', unitCode: 'bag', wholeOnly: true, warehouseId: 'w2', warehouseCode: 'SITE', warehouseName: 'Site store', warehouseKind: 'site', qtyOnHand: '5' },
    ]);
    renderPage();
    await userEvent.click(await screen.findByRole('tab', { name: 'Items' }));
    const table = await screen.findByRole('table', { name: 'Items' });

    expect(within(table).getByRole('columnheader', { name: 'On hand' })).toBeInTheDocument();
    expect(within(table).getByRole('row', { name: /CEM-50/ })).toHaveTextContent('12');
  });

  it('AC-STK-032 each tab points at a real tabpanel labelled by it (axe aria-valid-attr-value)', async () => {
    renderPage();
    await screen.findByText('Bag');
    const tab = screen.getByRole('tab', { name: 'Units' });
    const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '');
    expect(panel).not.toBeNull();
    expect(panel).toHaveAttribute('role', 'tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', tab.id);
    await userEvent.click(screen.getByRole('tab', { name: 'Items' }));
    await screen.findByText('Cement 50kg');
    expect(document.getElementById('stock-setup-tabpanel-items')).not.toBeNull();
  });
});

describe('C10 StockSetup.tsx:45-46 URL-owned filters', () => {
  it('restores the selected tab and archived filter, then preserves unrelated URL state', async () => {
    renderPage('Admin', 'Admin', '/stock/setup?keep=preserve&tab=items&archived=true');
    await screen.findByText('Cement 50kg');
    expect(screen.getByRole('tab', { name: 'Items' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('checkbox', { name: /show archived/i })).toBeChecked();

    await userEvent.click(screen.getByRole('tab', { name: 'Warehouses' }));
    const changed = new URLSearchParams(screen.getByTestId('location').getAttribute('data-search') ?? '');
    expect(changed.get('keep')).toBe('preserve');
    expect(changed.get('tab')).toBe('warehouses');
    expect(changed.get('archived')).toBe('true');
  });
});

describe('StockSetup permissions (AC-STK-033)', () => {
  it('C1: the read-only hint names Finance as a role that can change stock setup', async () => {
    renderPage('Engineer');
    await screen.findByText('Bag');
    expect(screen.getByText(/Finance, Project Managers, Executives, and Admins can change it/)).toBeInTheDocument();
  });

  it('AC-STK-033 an Engineer sees the data but no Add / Edit affordance', async () => {
    renderPage('Engineer');
    await screen.findByText('Bag');
    expect(screen.queryByRole('button', { name: 'New unit' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Items' }));
    await screen.findByText('Cement 50kg');
    expect(screen.queryByRole('button', { name: 'New item' })).not.toBeInTheDocument();
    expect(screen.getByText(/Finance, Project Managers, Executives, and Admins can change it/)).toBeInTheDocument();
  });

  it('AC-STK-033 a Project Manager can add an item but sees no keepers control', async () => {
    renderPage('Project Manager');
    await userEvent.click(await screen.findByRole('tab', { name: 'Items' }));
    expect(await screen.findByRole('button', { name: 'New item' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Warehouses' }));
    await screen.findByText('Central store');
    expect(screen.queryByRole('button', { name: /^Keepers/ })).not.toBeInTheDocument();
  });
});

describe('StockSetup view-as and failed loads', () => {
  it('FR-STK-064 a view-as session is read-only: no add, no row actions, no keepers button', async () => {
    renderPage('Admin', 'Engineer');
    await screen.findByText('Bag');
    expect(screen.queryByRole('button', { name: 'New unit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /row actions/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Warehouses' }));
    await screen.findByText('Central store');
    expect(screen.queryByRole('button', { name: /^Keepers/ })).not.toBeInTheDocument();
  });

  it('AC-STK-032 a failed keeper list is an error with retry, never "Keepers 0"', async () => {
    master.listKeepers.mockRejectedValueOnce(new AppError('boom'));
    renderPage('Admin');
    await userEvent.click(await screen.findByRole('tab', { name: 'Warehouses' }));
    expect(await screen.findByText("Couldn't load stock setup")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Keepers/ })).not.toBeInTheDocument();
    master.listKeepers.mockResolvedValue([]);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByRole('button', { name: /^Keepers/ })).toBeInTheDocument();
  });

  it('AC-STK-032 a failed unit lookup on the Items tab is an error, never a blank unit', async () => {
    master.listUnits.mockRejectedValue(new AppError('boom'));
    renderPage('Project Manager');
    await userEvent.click(await screen.findByRole('tab', { name: 'Items' }));
    expect(await screen.findByText("Couldn't load stock setup")).toBeInTheDocument();
  });
});

describe('C13 the keepers fact reaches the writer, not only the reader', () => {
  it("C13 the keepers cell names them for a writer too, instead of showing a count", async () => {
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'p1', org_id: 'org-1' }]);
    renderPage('Admin');
    await userEvent.click(await screen.findByRole('tab', { name: 'Warehouses' }));
    const table = await screen.findByRole('table', { name: 'Warehouses' });
    expect(within(table).getByRole('button', { name: /^Keepers/ })).toHaveTextContent(/Ayu Keeper/);
  });
});

describe('StockSetup writes', () => {
  it('FR-STK-007 creating a unit passes the typed text and the whole-number flag, never an org id', async () => {
    renderPage('Project Manager');
    await userEvent.click(await screen.findByRole('button', { name: 'New unit' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Code/), ' kg ');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Kilogram');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /whole numbers only/i }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create unit' }));
    await waitFor(() => expect(master.createUnit).toHaveBeenCalledWith({ code: ' kg ', name: 'Kilogram', wholeOnly: true }));
  });

  it('FR-STK-080 a rejected create shows the stock-code copy, else the generic classification', async () => {
    master.createUnit.mockRejectedValueOnce(new AppError('STK_INVALID: bad', 'P0001'));
    renderPage('Project Manager');
    await userEvent.click(await screen.findByRole('button', { name: 'New unit' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Code/), 'kg');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Kilogram');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create unit' }));
    expect(await within(dialog).findByText('Some of the details are not valid.')).toBeInTheDocument();
  });

  it('FR-STK-080 a non-stock failure falls back to the shared classifier copy', async () => {
    const err = new AppError('permission denied for table stock_units', '42501');
    master.createUnit.mockRejectedValueOnce(err);
    renderPage('Project Manager');
    await userEvent.click(await screen.findByRole('button', { name: 'New unit' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Code/), 'kg');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Kilogram');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create unit' }));
    const { detail } = classifyMutationError(err);
    expect(await within(dialog).findByText(detail)).toBeInTheDocument();
  });

  it('FR-STK-004 the keepers panel is Admin only and toggling calls setKeeper', async () => {
    renderPage('Admin');
    await userEvent.click(await screen.findByRole('tab', { name: 'Warehouses' }));
    await screen.findByText('Central store');
    await userEvent.click(screen.getByRole('button', { name: /^Keepers/ }));
    const panel = await screen.findByRole('dialog');
    expect(await within(panel).findByText('Ayu Keeper')).toBeInTheDocument();
    expect(within(panel).queryByText('Bima Gone')).not.toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('checkbox', { name: /Ayu Keeper/ }));
    await waitFor(() => expect(master.setKeeper).toHaveBeenCalledWith({ warehouseId: 'w1', userId: 'p1', assigned: true }));
  });

  it('FR-STK-006 archiving asks for confirmation and then archives the table row', async () => {
    renderPage('Project Manager');
    await screen.findByText('Bag');
    await userEvent.click(screen.getAllByRole('button', { name: /row actions/i })[0]);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(master.archive).toHaveBeenCalledWith('stock_units', 'u1', true));
  });
});

it('lets an admin create an organisation-named zero-cost tag', async () => {
  renderPage();
  await userEvent.click(await screen.findByRole('button', { name: 'Manage stock tags' }));
  await userEvent.type(screen.getByLabelText(/Tag name/), 'Client material');
  await userEvent.click(screen.getByLabelText('Zero cost'));
  await userEvent.click(screen.getByRole('button', { name: 'Add tag' }));
  await waitFor(() => expect(tags.create).toHaveBeenCalledWith({ name: 'Client material', zeroCost: true, paperRequired: false }));
});

it('does not offer tag management to a project manager', async () => {
  renderPage('Project Manager');
  await screen.findByText('Bag');
  expect(screen.queryByRole('button', { name: 'Manage stock tags' })).not.toBeInTheDocument();
});

it('shows the organisation tag on the stock item list', async () => {
  tags.list.mockResolvedValue([{ id: 't1', name: 'Client material', zero_cost: true, paper_required: false, archived_at: null }]);
  master.listItems.mockResolvedValue([{ ...item, tag_id: 't1' }]);
  renderPage();
  await userEvent.click(await screen.findByRole('tab', { name: 'Items' }));
  expect(await screen.findByText('Client material')).toBeInTheDocument();
});

it('asks before archiving a stock tag', async () => {
  tags.list.mockResolvedValue([{ id: 't1', name: 'Client material', zero_cost: true, paper_required: false, archived_at: null }]);
  tags.archive.mockResolvedValue(undefined);
  renderPage();
  await userEvent.click(await screen.findByRole('button', { name: 'Manage stock tags' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));
  expect(tags.archive).not.toHaveBeenCalled();
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Archive' }));
  await waitFor(() => expect(tags.archive).toHaveBeenCalledWith('t1', true));
});

it('lets an admin rename a tag and require paper for it', async () => {
  tags.list.mockResolvedValue([{ id: 't1', name: 'Client material', zero_cost: true, paper_required: false, archived_at: null }]);
  tags.update.mockResolvedValue(undefined);
  renderPage();
  await userEvent.click(await screen.findByRole('button', { name: 'Manage stock tags' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  const name = screen.getByLabelText(/Tag name/);
  await userEvent.clear(name);
  await userEvent.type(name, 'Owner supply');
  await userEvent.click(screen.getByLabelText('Paper required'));
  await userEvent.click(screen.getByRole('button', { name: 'Save tag' }));
  await waitFor(() => expect(tags.update).toHaveBeenCalledWith('t1', { name: 'Owner supply', zeroCost: true, paperRequired: true }));
});

it('explains that stock tags are unavailable when inventory is connected', async () => {
  ownership.mode = 'external';
  renderPage();
  await screen.findByText('Bag');
  expect(screen.queryByRole('button', { name: 'Manage stock tags' })).not.toBeInTheDocument();
  expect(screen.getByText('Stock tags are unavailable while inventory is connected.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('tab', { name: 'Items' }));
  await userEvent.click(await screen.findByRole('button', { name: 'New item' }));
  expect(screen.queryByLabelText(/Stock tag/)).not.toBeInTheDocument();
});

it('explains why a moved tag cannot change its cost rule', async () => {
  tags.list.mockResolvedValue([{ id: 't1', name: 'Client material', zero_cost: true, paper_required: false, archived_at: null }]);
  tags.update.mockRejectedValue({ message: 'STK_TAG_LOCKED: used by stock' });
  renderPage();
  await userEvent.click(await screen.findByRole('button', { name: 'Manage stock tags' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  await userEvent.click(screen.getByLabelText('Zero cost'));
  await userEvent.click(screen.getByRole('button', { name: 'Save tag' }));
  expect(await screen.findByText('This tag cannot be changed after stock has moved.')).toBeInTheDocument();
});

it('does not let an item be created while its stock tags cannot load', async () => {
  tags.list.mockRejectedValue(new Error('offline'));
  renderPage();
  await userEvent.click(await screen.findByRole('tab', { name: 'Items' }));
  expect(await screen.findByText("Couldn't load stock setup")).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'New item' })).not.toBeInTheDocument();
});

describe("the location's recorded cover (#2694)", () => {
  const openWarehouseEdit = async (whRow: Record<string, unknown> = wh) => {
    master.listWarehouses.mockResolvedValue([whRow]);
    renderPage();
    await userEvent.click(await screen.findByRole('tab', { name: 'Warehouses' }));
    const table = await screen.findByRole('table', { name: 'Warehouses' });
    await userEvent.click(within(within(table).getByRole('row', { name: /CENTRAL/ })).getByRole('button', { name: /row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
  };

  it('AC-SAR-310 a recorded cover saves through the warehouse update', async () => {
    await openWarehouseEdit();
    await userEvent.type(screen.getByLabelText('Cover value'), '2500');
    await userEvent.click(screen.getByRole('button', { name: 'Save warehouse' }));
    await waitFor(() => expect(master.updateWarehouse).toHaveBeenCalledWith('w1', expect.objectContaining({ coverValue: '2500' })));
  });

  it('AC-SAR-310 editing a location with a cover prefills it, and clearing the field records it as not recorded', async () => {
    await openWarehouseEdit({ ...wh, cover_value: 2500 });
    const field = screen.getByLabelText('Cover value') as HTMLInputElement;
    expect(field.value).toBe('2500');
    await userEvent.clear(field);
    await userEvent.click(screen.getByRole('button', { name: 'Save warehouse' }));
    await waitFor(() => expect(master.updateWarehouse).toHaveBeenCalledWith('w1', expect.objectContaining({ coverValue: null })));
  });

  it('AC-SAR-310 a negative or over-precise cover is refused with the field error, and nothing is sent', async () => {
    await openWarehouseEdit();
    await userEvent.type(screen.getByLabelText('Cover value'), '-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save warehouse' }));
    expect(await screen.findByText('A cover is 0 or more, 2 decimals at most.')).toBeInTheDocument();
    expect(master.updateWarehouse).not.toHaveBeenCalled();
    const field = screen.getByLabelText('Cover value');
    await userEvent.clear(field);
    await userEvent.type(field, '2.555');
    await userEvent.click(screen.getByRole('button', { name: 'Save warehouse' }));
    expect(await screen.findByText('A cover is 0 or more, 2 decimals at most.')).toBeInTheDocument();
    expect(master.updateWarehouse).not.toHaveBeenCalled();
  });

  it('AC-SAR-310 a new location starts with no cover, and one can be recorded at creation', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('tab', { name: 'Warehouses' }));
    await userEvent.click(await screen.findByRole('button', { name: 'New warehouse' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Code/), 'SITE-Z');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Site Z');
    await userEvent.type(within(dialog).getByLabelText('Cover value'), '1000');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create warehouse' }));
    await waitFor(() => expect(master.createWarehouse).toHaveBeenCalledWith(expect.objectContaining({ coverValue: '1000' })));
  });
});

it.each(["Admin", "Executive", "Project Manager", "Finance"] as const)("does not tell current writer %s that setup is read only", async (role) => { renderPage(role); await screen.findByText("Bag"); expect(screen.queryByText(/You can view stock setup/)).toBeNull(); });

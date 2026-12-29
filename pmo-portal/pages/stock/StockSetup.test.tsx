import { describe, it, expect, vi, beforeAll, beforeEach, onTestFinished } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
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
  render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <LocationProbe />
          <StockSetup />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return qc;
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
    // #2956: one create action; the page's Options menu stays.
    expect(screen.queryByRole('button', { name: 'New unit' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Options' })).toBeInTheDocument();
  });

  it('AC-STK-032 an error shows a retry and no zero rows', async () => {
    master.listUnits.mockRejectedValueOnce(new AppError('boom'));
    renderPage();
    expect(await screen.findByText('Stock setup could not be loaded.')).toBeInTheDocument();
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
  it('loads units only on their tab after a direct warehouse link', async () => {
    renderPage('Admin', 'Admin', '/stock/setup?tab=warehouses');
    expect(await screen.findByText('Central store')).toBeVisible();
    expect(master.listUnits).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('tab', { name: 'Units' }));
    expect(await screen.findByText('Bag')).toBeVisible();
    expect(master.listUnits).toHaveBeenCalledOnce();
  });

  it('names a single warehouse and a single unit in the singular', async () => {
    renderPage();
    expect(await screen.findByText('1 unit')).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Warehouses' }));
    expect(await screen.findByText('1 warehouse')).toBeVisible();
  });

  it('the Units tab reads the units once; locations, keepers, people and projects wait for their tab', async () => {
    renderPage();
    expect(await screen.findByText('Bag')).toBeInTheDocument();
    expect(master.listUnits).toHaveBeenCalledOnce();
    for (const [name, read] of Object.entries({ locations: master.listWarehouses, keepers: master.listKeepers, people: profile.listOrgProfiles, projects: project.listIdentity })) expect(read, name).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('tab', { name: 'Warehouses' }));
    expect(await screen.findByText('Central store')).toBeInTheDocument();
    expect(master.listKeepers).toHaveBeenCalledOnce();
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
  it('AC-STK-032 each tab points at a real tabpanel labelled by it (axe aria-valid-attr-value)', async () => {
    renderPage();
    await screen.findByText('Bag');
    const tab = screen.getByRole('tab', { name: 'Units' });
    const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '');
    expect(panel).not.toBeNull();
    expect(panel).toHaveAttribute('role', 'tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', tab.id);
    await userEvent.click(screen.getByRole('tab', { name: 'Warehouses' }));
    await screen.findByText('Central store');
    expect(document.getElementById('stock-setup-tabpanel-warehouses')).not.toBeNull();
  });
});

describe('C10 StockSetup.tsx:45-46 URL-owned filters', () => {
  it('restores the selected tab and archived filter, then preserves unrelated URL state', async () => {
    renderPage('Admin', 'Admin', '/stock/setup?keep=preserve&tab=warehouses&archived=true');
    await screen.findByText('Central store');
    expect(screen.getByRole('tab', { name: 'Warehouses' })).toHaveAttribute('aria-selected', 'true');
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
    expect(screen.getByText(/Finance, Project Managers, Executives, and Admins can change it/)).toBeInTheDocument();
  });

  it('AC-STK-033 a Project Manager can add a location but sees no keepers control', async () => {
    renderPage('Project Manager');
    await userEvent.click(await screen.findByRole('tab', { name: 'Warehouses' }));
    expect(await screen.findByRole('button', { name: 'New warehouse' })).toBeInTheDocument();
    await screen.findByText('Central store');
    expect(screen.queryByRole('button', { name: /^Keepers ·/ })).not.toBeInTheDocument();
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
    expect(screen.queryByRole('button', { name: /^Keepers ·/ })).not.toBeInTheDocument();
  });

  it('AC-STK-032 a failed keeper list is an error with retry, never "Keepers 0"', async () => {
    master.listKeepers.mockRejectedValueOnce(new AppError('boom'));
    renderPage('Admin');
    await userEvent.click(await screen.findByRole('tab', { name: 'Warehouses' }));
    expect(await screen.findByText('Warehouse keepers could not be loaded.')).toBeInTheDocument();
    expect(screen.getByText('Central store')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Keepers ·/ })).not.toBeInTheDocument();
    master.listKeepers.mockResolvedValue([]);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByRole('button', { name: /^Keepers ·/ })).toBeInTheDocument();
  });

});

describe('Warehouse keeper feedback (#3546)', () => {
  const open = () => renderPage('Admin', 'Admin', '/stock/setup?tab=warehouses');
  const assigned = [{ warehouse_id: 'w1', user_id: 'p1', org_id: 'org-1' }];

  it('keeps the warehouse visible while names load and never asserts that no keeper exists', async () => {
    master.listKeepers.mockResolvedValue(assigned);
    profile.listOrgProfiles.mockReturnValueOnce(new Promise(() => {}));
    open();
    expect(await screen.findByText('Central store')).toBeInTheDocument();
    expect(screen.getByText('Loading keepers…')).toBeInTheDocument();
    expect(screen.queryByText(/No keeper/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Keepers ·/ })).toBeNull();
  });

  it('repeats just the missing names once, keeping Retry focused and the warehouse visible', async () => {
    let finish!: (value: typeof members) => void;
    master.listKeepers.mockResolvedValue(assigned);
    profile.listOrgProfiles.mockRejectedValueOnce(new AppError('unavailable'))
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    open();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.getByText('Central store')).toBeInTheDocument();
    await userEvent.click(retry);
    await waitFor(() => expect(retry).toHaveAttribute('aria-disabled', 'true'));
    expect(retry).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    finish(members);
    expect(await screen.findByRole('button', { name: /Keepers · Ayu Keeper/ })).toBeInTheDocument();
    expect(profile.listOrgProfiles).toHaveBeenCalledTimes(2);
    expect(master.listKeepers).toHaveBeenCalledOnce();
    expect(master.listWarehouses).toHaveBeenCalledOnce();
    expect(project.listIdentity).toHaveBeenCalledOnce();
  });

  it('distinguishes a recorded keeper with an unavailable name from an unassigned warehouse', async () => {
    master.listKeepers.mockResolvedValue([...assigned, { ...assigned[0], user_id: 'p2' }]);
    open();
    expect(await screen.findByRole('button', { name: /Ayu Keeper, Name unavailable/ })).toBeInTheDocument();
    expect(screen.queryByText(/Bima Gone|No keeper/)).toBeNull();
  });

  it('holds confirmed assignments during a failed drawer refresh and recovers without a write', async () => {
    master.listKeepers.mockResolvedValue(assigned);
    const client = open();
    await userEvent.click(await screen.findByRole('button', { name: /Keepers · Ayu Keeper/ }));
    const panel = within(await screen.findByRole('dialog'));
    master.listKeepers.mockRejectedValueOnce(new AppError('interrupted'));
    await act(async () => { await client.invalidateQueries({ queryKey: ['stock-keepers'] }); });
    const retry = await panel.findByRole('button', { name: 'Retry' });
    const check = panel.getByRole('checkbox', { name: /Ayu Keeper/ });
    expect(check).toBeChecked();
    expect(check).toBeDisabled();
    expect(panel.queryByText('No active members to assign.')).toBeNull();
    await userEvent.click(retry);
    await waitFor(() => expect(check).toBeEnabled());
    expect(check).toBeChecked();
    expect(master.setKeeper).not.toHaveBeenCalled();
    expect(profile.listOrgProfiles).toHaveBeenCalledOnce();
  });

  it('shows the empty choice message only for a confirmed empty directory', async () => {
    profile.listOrgProfiles.mockResolvedValue([]);
    open();
    await userEvent.click(await screen.findByRole('button', { name: /Keepers · No keeper/ }));
    expect(await screen.findByText('No active members to assign.')).toBeInTheDocument();
  });
});

describe('C13 the keepers fact reaches the writer, not only the reader', () => {
  it("C13 the keepers cell names them for a writer too, instead of showing a count", async () => {
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'p1', org_id: 'org-1' }]);
    renderPage('Admin');
    await userEvent.click(await screen.findByRole('tab', { name: 'Warehouses' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Table view' }));
    const table = await screen.findByRole('table', { name: 'Warehouses' });
    expect(within(table).getByRole('button', { name: /^Keepers ·/ })).toHaveTextContent(/Ayu Keeper/);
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
    await userEvent.click(screen.getByRole('button', { name: /^Keepers ·/ }));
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


describe("the location's recorded cover (#2694)", () => {
  const openWarehouseEdit = async (whRow: Record<string, unknown> = wh) => {
    master.listWarehouses.mockResolvedValue([whRow]);
    renderPage();
    await userEvent.click(await screen.findByRole('tab', { name: 'Warehouses' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Table view' }));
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

  it.each([['id-ID', '2.500', '2500'], ['id-ID', '1,5', '1.5'], ['en-US', '2,500.5', '2500.5']])('%s: a cover typed "%s" is saved as %s', async (numberLocale, typed, saved) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    await openWarehouseEdit();
    await userEvent.type(screen.getByLabelText('Cover value'), typed);
    await userEvent.click(screen.getByRole('button', { name: 'Save warehouse' }));
    await waitFor(() => expect(master.updateWarehouse).toHaveBeenCalledWith('w1', expect.objectContaining({ coverValue: saved })));
  });
  it.each([['id-ID', '2.5'], ['en-US', '2,5']])('%s: a cover typed in the other convention ("%s") is refused at the field', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    await openWarehouseEdit();
    await userEvent.type(screen.getByLabelText('Cover value'), typed);
    await userEvent.click(screen.getByRole('button', { name: 'Save warehouse' }));
    expect(await screen.findByText('A cover is 0 or more, 2 decimals at most.')).toBeInTheDocument();
    expect(master.updateWarehouse).not.toHaveBeenCalled();
  });
  it.each([['id-ID', '2500,5'], ['en-US', '2500.5']])('%s: a stored cover of 2500.5 is shown as "%s" and an untouched save keeps it', async (numberLocale, shown) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    await openWarehouseEdit({ ...wh, cover_value: 2500.5 });
    expect((screen.getByLabelText('Cover value') as HTMLInputElement).value).toBe(shown);
    await userEvent.click(screen.getByRole('button', { name: 'Save warehouse' }));
    await waitFor(() => expect(master.updateWarehouse).toHaveBeenCalledWith('w1', expect.objectContaining({ coverValue: '2500.5' })));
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

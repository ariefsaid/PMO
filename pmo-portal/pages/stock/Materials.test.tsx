import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';

/**
 * Stock › Materials (#3275) — the material master list, moved out of Stock setup.
 *
 * Everything the Items tab did keeps working here: on-hand beside the item, the organisation tag,
 * add/edit/archive, import, view-as read-only, and a failed read that says so instead of showing a
 * blank. The list is now server-paged and searched (see Materials.roleJob.test.tsx for the job).
 */
const ownership = vi.hoisted(() => ({ mode: 'pmo' }));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ isOwnershipCacheSynced: () => true, routeDomainWrite: () => ownership.mode, subscribeOwnershipCache: () => () => {} }));

const { master, profile, project, reports, tags } = vi.hoisted(() => ({
  master: {
    listUnits: vi.fn(), listItems: vi.fn(), listItemsPage: vi.fn(), listMaterialCategories: vi.fn(),
    listWarehouses: vi.fn(), listKeepers: vi.fn(),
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

import Materials from './Materials';

const unit = { id: 'u1', org_id: 'org-1', code: 'bag', name: 'Bag', whole_only: true, archived_at: null, created_at: '2026-01-01T00:00:00Z' };
const item = { id: 'i1', org_id: 'org-1', code: 'CEM-50', name: 'Cement 50kg', description: null, unit_id: 'u1', lead_time_days: 7, archived_at: null, created_at: '2026-01-01T00:00:00Z', consumable: false, needs_quality_check: false, needs_heat_number: false, tag_id: null, material_category_id: null };
const mortar = { ...item, id: 'i2', code: 'MOR-10', name: 'Mortar 10kg', material_category_id: 'c1' };

const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="location" data-path={location.pathname} data-search={location.search} />;
};

const renderPage = (role: Role = 'Admin', viewingAs: Role = role, initialEntry = '/stock/materials') => {
  realRole = role;
  effectiveRole = viewingAs;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <LocationProbe />
          <Materials />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
};

beforeAll(() => {
  i18next.addResourceBundle('en', 'stock', stockEn, true, true);
});

beforeEach(() => {
  window.localStorage.clear();
  vi.clearAllMocks();
  ownership.mode = 'pmo';
  realRole = 'Admin'; effectiveRole = 'Admin';
  tags.list.mockResolvedValue([]);
  master.listUnits.mockResolvedValue([unit]);
  master.listItems.mockResolvedValue([item]);
  master.listItemsPage.mockResolvedValue({ rows: [item], total: 1 });
  master.listMaterialCategories.mockResolvedValue([]);
  master.listWarehouses.mockResolvedValue([]);
  master.listKeepers.mockResolvedValue([]);
  for (const k of ['createItem', 'updateItem', 'archive'] as const) master[k].mockResolvedValue(undefined);
  profile.listOrgProfiles.mockResolvedValue([]);
  project.listIdentity.mockResolvedValue([]);
  reports.onHand.mockResolvedValue([]);
});

describe('the material list keeps what the Items tab showed', () => {
  it('uses a singular count and a compact hint for a single material', async () => {
    renderPage();
    await screen.findByRole('row', { name: /CEM-50/ });
    expect(screen.getByText('1 material')).toBeInTheDocument();
    expect(screen.getByLabelText('Search materials')).toHaveAttribute('placeholder', 'Code or name');
  });

  it('keeps earlier items and focus, withholding totals while a search is pending', async () => {
    renderPage();
    await screen.findByRole('row', { name: /CEM-50/ });
    const search = screen.getByLabelText('Search materials');
    master.listItemsPage.mockImplementationOnce(() => new Promise(() => {}));
    await userEvent.type(search, 'mortar');
    await waitFor(() => expect(master.listItemsPage).toHaveBeenCalledWith(expect.objectContaining({ search: 'mortar' })));
    expect(screen.getByRole('row', { name: /CEM-50/ })).toBeInTheDocument();
    expect(search).toHaveFocus();
    expect(screen.queryByText(/^Showing /)).toBeNull();
    expect(screen.getByText('Updating results…')).toBeInTheDocument();
  });

  it('keeps the code as an optional column that asks the server to sort by code', async () => {
    renderPage();
    await screen.findByRole('row', { name: /CEM-50/ });
    const user = userEvent.setup();
    expect(screen.queryByRole('columnheader', { name: /Code/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /columns/i }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Code' }));
    await user.keyboard('{Escape}');
    await user.click(within(screen.getByRole('columnheader', { name: /Code/ })).getByRole('button'));
    expect(screen.getByRole('columnheader', { name: /Code/ })).toHaveAttribute('aria-sort', 'ascending');
    await user.click(within(screen.getByRole('columnheader', { name: /Code/ })).getByRole('button'));
    await waitFor(() => expect(master.listItemsPage).toHaveBeenCalledWith(expect.objectContaining({ sortKey: 'code', sortDir: 'desc' })), { timeout: 5000 });
  });

  it('clears the heat number filter and waits for the full register before calling it empty', async () => {
    master.listItemsPage.mockResolvedValueOnce({ rows: [], total: 0 });
    renderPage('Admin', 'Admin', '/stock/materials?heat=true');
    await screen.findByText('No materials match these filters.');
    master.listItemsPage.mockImplementationOnce(() => new Promise(() => {}));
    await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(screen.getByTestId('location').getAttribute('data-search')).not.toContain('heat=');
    await waitFor(() => expect(master.listItemsPage).toHaveBeenCalledWith(expect.objectContaining({ needsHeatNumber: false })));
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.getByLabelText('Search materials')).toBeEnabled();
  });

  it('C1: shows on-hand quantity beside an item', async () => {
    reports.onHand.mockResolvedValue([
      { itemId: 'i1', itemCode: 'CEM-50', itemName: 'Cement 50kg', unitCode: 'bag', wholeOnly: true, warehouseId: 'w1', warehouseCode: 'CENTRAL', warehouseName: 'Central store', warehouseKind: 'central', qtyOnHand: '7' },
      { itemId: 'i1', itemCode: 'CEM-50', itemName: 'Cement 50kg', unitCode: 'bag', wholeOnly: true, warehouseId: 'w2', warehouseCode: 'SITE', warehouseName: 'Site store', warehouseKind: 'site', qtyOnHand: '5' },
    ]);
    renderPage();
    const table = await screen.findByRole('table', { name: 'Materials' });
    expect(within(table).getByRole('columnheader', { name: 'On hand' })).toBeInTheDocument();
    expect(within(table).getByRole('row', { name: /CEM-50/ })).toHaveTextContent('12');
  });

  it('reads the balances without the tag names; the column needs only quantities (#3757)', async () => {
    renderPage();
    await screen.findByRole('table', { name: 'Materials' });
    expect(reports.onHand).toHaveBeenCalled();
    const readTags = reports.onHand.mock.calls[0][1] as () => Promise<unknown[]>;
    await expect(readTags()).resolves.toEqual([]);
  });

  it('shows stock as pending until a confirmed empty response establishes zero', async () => {
    let release!: (v: unknown[]) => void;
    reports.onHand.mockReturnValue(new Promise((resolve) => { release = resolve; }));
    renderPage();
    const row = await screen.findByRole('row', { name: /CEM-50/ });
    expect(within(row).getByText('Loading…')).toBeInTheDocument();
    expect(within(row).queryByText('0')).toBeNull();
    release([]);
    expect(await within(row).findByText('0')).toBeInTheDocument();
  });

  it('keeps the list usable and retries balances alone instead of reporting zero on failure', async () => {
    reports.onHand.mockRejectedValue(new Error('offline'));
    renderPage();
    const row = await screen.findByRole('row', { name: /CEM-50/ });
    expect(await within(row).findByText('Unavailable')).toBeInTheDocument();
    expect(within(row).queryByText('0')).toBeNull();
    const items = master.listItemsPage.mock.calls.length;
    const tagReads = tags.list.mock.calls.length;
    reports.onHand.mockResolvedValue([]);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await within(row).findByText('0')).toBeInTheDocument();
    expect(master.listItemsPage.mock.calls.length).toBe(items);
    expect(tags.list.mock.calls.length).toBe(tagReads);
  });

  it('shows the organisation tag on the item', async () => {
    tags.list.mockResolvedValue([{ id: 't1', name: 'Client material', zero_cost: true, paper_required: false, archived_at: null }]);
    master.listItemsPage.mockResolvedValue({ rows: [{ ...item, tag_id: 't1' }], total: 1 });
    renderPage();
    expect(await screen.findByText('Client material')).toBeInTheDocument();
  });

  it('a failed item read is an error with retry, never a blank list', async () => {
    master.listItemsPage.mockRejectedValue(new AppError('boom'));
    renderPage();
    expect(await screen.findByText('The materials could not be loaded.')).toBeInTheDocument();
    master.listItemsPage.mockResolvedValue({ rows: [item], total: 1 });
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByRole('row', { name: /CEM-50/ })).toBeInTheDocument();
  });

  it('recovers the tag choices before offering the first item in an empty catalogue', async () => {
    tags.list.mockRejectedValue(new Error('offline'));
    master.listItemsPage.mockResolvedValue({ rows: [], total: 0 });
    renderPage();
    expect(await screen.findByText('No items yet')).toBeInTheDocument();
    const retry = await screen.findByRole('button', { name: /retry/i });
    expect(screen.queryByRole('button', { name: 'Add the first item' })).toBeNull();
    const reads = master.listItemsPage.mock.calls.length;
    tags.list.mockResolvedValue([]);
    await userEvent.click(retry);
    expect(await screen.findByRole('button', { name: 'Add the first item' })).toBeEnabled();
    expect(master.listItemsPage.mock.calls.length).toBe(reads);
  });

  it('keeps the list usable when only the tags fail, and never calls a missing label untagged', async () => {
    tags.list.mockRejectedValue(new Error('offline'));
    master.listItemsPage.mockResolvedValue({ rows: [{ ...item, tag_id: 't1' }, { ...item, id: 'i2', code: 'SND-1', name: 'Sand', tag_id: null }], total: 2 });
    renderPage();
    expect(await screen.findByRole('row', { name: /CEM-50/ })).toHaveTextContent('Unavailable');
    expect(screen.getByRole('row', { name: /SND-1/ })).not.toHaveTextContent('Unavailable');
    expect(screen.queryByText('The materials could not be loaded.')).toBeNull();
    expect(screen.getByTestId('stock-tags-unavailable')).toHaveTextContent(/tag labels/i);
    expect(screen.getByRole('searchbox', { name: 'Search materials' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'New item' })).toBeNull();
  });

  it('retries only the failed tag read once, keeps focus, and restores the labels', async () => {
    tags.list.mockRejectedValue(new Error('offline'));
    master.listItemsPage.mockResolvedValue({ rows: [{ ...item, tag_id: 't1' }], total: 1 });
    renderPage();
    const retry = await screen.findByRole('button', { name: /retry/i });
    const itemReads = master.listItemsPage.mock.calls.length;
    const tagReads = tags.list.mock.calls.length;
    let release!: (v: unknown) => void;
    tags.list.mockReturnValue(new Promise((r) => { release = r; }));
    retry.focus();
    await userEvent.click(retry);
    expect(retry).toHaveAccessibleName('Trying again…');
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(retry);
    expect(tags.list.mock.calls.length).toBe(tagReads + 1);
    expect(retry).toHaveFocus();
    release([{ id: 't1', name: 'Client material', zero_cost: true, paper_required: false, archived_at: null }]);
    expect(await screen.findByText('Client material')).toBeInTheDocument();
    expect(master.listItemsPage.mock.calls.length).toBe(itemReads);
    expect(screen.queryByTestId('stock-tags-unavailable')).toBeNull();
  });

  it('with both reads failing the page error retries the items, then the tag notice appears', async () => {
    tags.list.mockRejectedValue(new Error('offline'));
    master.listItemsPage.mockRejectedValue(new AppError('boom'));
    renderPage();
    expect(await screen.findByText('The materials could not be loaded.')).toBeInTheDocument();
    master.listItemsPage.mockResolvedValue({ rows: [item], total: 1 });
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByRole('row', { name: /CEM-50/ })).toBeInTheDocument();
    expect(screen.getByTestId('stock-tags-unavailable')).toHaveTextContent(/tag labels/i);
  });

  it('stays silent and never reads tags when the inventory is not owned here', async () => {
    ownership.mode = 'erp';
    renderPage();
    await screen.findByRole('row', { name: /CEM-50/ });
    expect(tags.list).not.toHaveBeenCalled();
    expect(screen.queryByTestId('stock-tags-unavailable')).toBeNull();
  });

  it('#3278 groups the materials by category from the toolbar Group control', async () => {
    master.listItemsPage.mockResolvedValue({ rows: [item, mortar], total: 2 });
    master.listMaterialCategories.mockResolvedValue([{ id: 'c1', code: 'CIVIL', name: 'Civil' }]);
    renderPage();
    await screen.findByRole('row', { name: /CEM-50/ });
    expect(within(screen.getByTestId('stock-materials-filters')).getByRole('button', { name: /add filter/i })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText(/group by/i), 'category');
    expect(await screen.findByRole('button', { name: /Civil/ })).toBeInTheDocument();
  });

  it('FR-STK-064 a view-as session is read-only: no new, no row actions', async () => {
    renderPage('Admin', 'Engineer');
    await screen.findByRole('row', { name: /CEM-50/ });
    expect(screen.queryByRole('button', { name: 'New item' })).toBeNull();
    expect(screen.queryByRole('button', { name: /row actions/i })).toBeNull();
  });

  it('an archived row is dimmed and offers Restore', async () => {
    master.listItemsPage.mockResolvedValue({ rows: [{ ...item, archived_at: '2026-02-01T00:00:00Z' }], total: 1 });
    renderPage('Admin', 'Admin', '/stock/materials?archived=true');
    expect(await screen.findByText('Archived')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: /row actions/i })[0]);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Restore' }));
    await waitFor(() => expect(master.archive).toHaveBeenCalledWith('stock_items', 'i1', false));
  });
});

describe('the material writes', () => {
  it('creates an item with the typed values and its quality-check flag', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'New item' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Code/), 'CEM-51');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Cement 51 kg');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Unit/), 'u1');
    await userEvent.click(within(dialog).getByLabelText(/Needs a quality check on receipt/));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create item' }));
    await waitFor(() => expect(master.createItem).toHaveBeenCalledWith(expect.objectContaining({ code: 'CEM-51', name: 'Cement 51 kg', unitId: 'u1', needsQualityCheck: true })));
  });

  it('floor: item form sends its fields and refuses an out-of-range lead time', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'New item' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Code/), 'ANCHOR');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Chemical anchor');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Unit/), 'u1');
    const leadTime = within(dialog).getByLabelText('Lead time (days)');
    await userEvent.type(leadTime, '366');
    await userEvent.type(within(dialog).getByLabelText('Description'), 'Fixing compound');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create item' }));
    expect(master.createItem).not.toHaveBeenCalled();
    expect(within(dialog).getAllByRole('alert').length).toBeGreaterThan(0);

    await userEvent.clear(leadTime);
    await userEvent.type(leadTime, '14');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create item' }));
    await waitFor(() => expect(master.createItem).toHaveBeenCalledWith(expect.objectContaining({ code: 'ANCHOR', name: 'Chemical anchor', description: 'Fixing compound', unitId: 'u1', leadTimeDays: 14, consumable: false })));
  });

  it('JOB-1122-10 an item can be marked as a consumable on its form', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'New item' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Code/), 'ROD');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Welding rod');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Unit/), 'u1');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Consumable/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create item' }));
    await waitFor(() => expect(master.createItem).toHaveBeenCalledWith(expect.objectContaining({ code: 'ROD', consumable: true })));
  });

  it('archiving asks for confirmation and then archives the item', async () => {
    renderPage();
    await screen.findByRole('row', { name: /CEM-50/ });
    await userEvent.click(screen.getAllByRole('button', { name: /row actions/i })[0]);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(master.archive).toHaveBeenCalledWith('stock_items', 'i1', true));
  });
});

describe('the needs-heat-number flag (#3292)', () => {
  it('shows which materials need a heat number, as a column', async () => {
    master.listItemsPage.mockResolvedValue({
      rows: [{ ...item, needs_heat_number: true }, { ...item, id: 'i2', code: 'SAND-01', name: 'Sand', needs_heat_number: false }],
      total: 2,
    });
    renderPage();
    const table = await screen.findByRole('table', { name: 'Materials' });
    expect(within(table).getByRole('columnheader', { name: 'Heat number' })).toBeInTheDocument();
    expect(within(table).getByRole('row', { name: /CEM-50/ })).toHaveTextContent('Required');
    expect(within(table).getByRole('row', { name: /SAND-01/ })).toHaveTextContent('Not needed');
  });

  it('filters the list to the materials that need one, on the server', async () => {
    // The filter is a chip on the list block; its state lives in the URL (?heat=true).
    renderPage('Admin', 'Admin', '/stock/materials?heat=true');
    await screen.findByRole('row', { name: /CEM-50/ });
    await waitFor(() => expect(master.listItemsPage).toHaveBeenCalledWith(expect.objectContaining({ needsHeatNumber: true })));
  });

  it('the material form sets the flag when creating an item', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'New item' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Code/), 'PIPE-6');
    await userEvent.type(within(dialog).getByLabelText(/^Name/), 'Pipe 6 inch');
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Unit/), 'u1');
    await userEvent.click(within(dialog).getByLabelText(/Needs a heat number on receipt/));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create item' }));
    await waitFor(() => expect(master.createItem).toHaveBeenCalledWith(expect.objectContaining({ code: 'PIPE-6', needsHeatNumber: true })));
  });
});

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import type { Role } from '@/src/auth/AuthContext';

/**
 * #3275 role job — the storekeeper opens Stock › Materials and finds an item by code.
 *
 * The storekeeper works at the stores counter: the item list is where every request, order and
 * movement starts, and a code is what they hold in their hand (a delivery note, a label). The list
 * therefore searches on the server by code or name, and the storekeeper's own access level (an
 * Engineer) reads it without gaining the master-data writer's buttons.
 */
const h = vi.hoisted(() => ({
  master: {
    listItemsPage: vi.fn(), listMaterialCategories: vi.fn(), listItems: vi.fn(), listUnits: vi.fn(),
    createItem: vi.fn(), answerMissingMaterial: vi.fn(), updateItem: vi.fn(), archive: vi.fn(), listWarehouses: vi.fn(), listKeepers: vi.fn(),
    createUnit: vi.fn(), updateUnit: vi.fn(), createWarehouse: vi.fn(), updateWarehouse: vi.fn(), setKeeper: vi.fn(),
  },
  role: 'Engineer' as Role,
  may: (_action: string, _entity: string): boolean => true,
}));

vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master: h.master, reports: { onHand: vi.fn() } } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => h.may, useBuiltInRoleKey: () => 'storekeeper' }));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ isOwnershipCacheSynced: () => true, routeDomainWrite: () => 'pmo', subscribeOwnershipCache: () => () => {} }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: () => ({ data: [], isSuccess: true }) }));

import Materials from '@/pages/stock/Materials';

const unit = { id: 'u1', org_id: 'org-1', code: 'pc', name: 'Piece', whole_only: true, archived_at: null, created_at: '2026-01-01T00:00:00Z' };
const item = {
  id: 'i1', org_id: 'org-1', code: 'CEM-50', name: 'Cement 50 kg', description: null, unit_id: 'u1',
  lead_time_days: 7, archived_at: null, created_at: '2026-01-01T00:00:00Z', consumable: false,
  needs_quality_check: true, needs_heat_number: false, tag_id: null, material_category_id: 'c1',
};

const renderPage = (url = '/stock/materials') => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[url]}>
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
  vi.clearAllMocks();
  h.role = 'Engineer';
  h.may = () => true;
  h.master.listItemsPage.mockResolvedValue({ rows: [item], total: 1 });
  h.master.listMaterialCategories.mockResolvedValue([{ id: 'c1', code: 'CIVIL', name: 'Civil' }]);
  h.master.listItems.mockResolvedValue([item]);
  h.master.listUnits.mockResolvedValue([unit]);
  h.master.updateItem.mockResolvedValue(undefined);
  h.master.createItem.mockResolvedValue({ id: 'new-item' });
  h.master.answerMissingMaterial.mockResolvedValue(1);
  h.master.archive.mockResolvedValue(undefined);
});

describe('JOB-STK-MATERIALS: a storekeeper finds a material by its code', () => {
  it('opens Stock › Materials and reads the item with its unit, category and quality flag', async () => {
    renderPage();
    const row = await screen.findByRole('row', { name: /CEM-50/ });
    expect(row).toHaveTextContent('Cement 50 kg');
    expect(row).toHaveTextContent('Piece');
    expect(row).toHaveTextContent('Civil');
    expect(row).toHaveTextContent('On receipt');
    // The list asks the server for page 1 of the active items.
    expect(h.master.listItemsPage).toHaveBeenCalledWith(expect.objectContaining({ page: 1, includeArchived: false }));
  });

  it('types a code and the server searches code or name', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('row', { name: /CEM-50/ });
    const search = screen.getByRole('searchbox', { name: 'Search materials' });
    await user.type(search, 'CEM-50');
    // The text commits to the URL after the typing pause, and the read carries it.
    expect(await screen.findByDisplayValue('CEM-50')).toBeInTheDocument();
    await vi.waitFor(() => expect(h.master.listItemsPage).toHaveBeenCalledWith(expect.objectContaining({ search: 'CEM-50' })));
  });

  it('filters to the items that need a quality check', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('row', { name: /CEM-50/ });
    // The view pill, not the (also sortable) column header of the same name.
    const views = screen.getByRole('group', { name: 'Quality check' });
    await user.click(within(views).getByRole('button', { name: 'Quality check' }));
    await vi.waitFor(() => expect(h.master.listItemsPage).toHaveBeenCalledWith(expect.objectContaining({ needsQualityCheck: true })));
  });

  it('an Engineer storekeeper reads the list and is offered no master-data write', async () => {
    h.may = () => false;
    renderPage();
    await screen.findByRole('row', { name: /CEM-50/ });
    expect(screen.queryByRole('button', { name: 'New item' })).toBeNull();
    expect(within(screen.getByRole('row', { name: /CEM-50/ })).queryByRole('button', { name: /row actions/i })).toBeNull();
  });

  it('marks a material as needing a heat number and filters the list by it (#3292)', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('row', { name: /CEM-50/ });

    // The storekeeper opens the item, ticks the flag and saves it on the same screen.
    await user.click(screen.getAllByRole('button', { name: /row actions/i })[0]);
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByLabelText(/Needs a heat number on receipt/));
    await user.click(within(dialog).getByRole('button', { name: 'Save item' }));
    await vi.waitFor(() => expect(h.master.updateItem).toHaveBeenCalledWith('i1', expect.objectContaining({ needsHeatNumber: true })));

    // And the list narrows to the materials that need one, on the server.
    await user.click(screen.getByRole('button', { name: /^Add filter$/ }));
    await user.click(await screen.findByRole('option', { name: 'Needs heat number' }));
    await user.click(await screen.findByRole('option', { name: 'is' }));
    await user.click(await screen.findByRole('option', { name: 'Required' }));
    await vi.waitFor(() => expect(h.master.listItemsPage).toHaveBeenCalledWith(expect.objectContaining({ needsHeatNumber: true })));
  });

  it('#3564 a maintainer who opens a missing-material request gets the New item form holding the requested name, and nothing is created', async () => {
    renderPage('/stock/materials?newItem=Galvanised%20elbow%202%20in');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByDisplayValue('Galvanised elbow 2 in')).toBeInTheDocument();
    expect(h.master.createItem).not.toHaveBeenCalled();
  });

  it('#3564 a maintainer who saves the item from a request answers that request with the new item, once', async () => {
    const user = userEvent.setup();
    renderPage('/stock/materials?newItem=Galvanised%20elbow&request=req-1');
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Code/), 'ELB-2');
    await user.selectOptions(within(dialog).getByLabelText(/^Unit/), 'u1');
    await user.click(within(dialog).getByRole('button', { name: 'Create item' }));
    await vi.waitFor(() => expect(h.master.answerMissingMaterial).toHaveBeenCalledWith({ requestId: 'req-1', itemId: 'new-item' }));
    expect(h.master.answerMissingMaterial).toHaveBeenCalledTimes(1);
  });

  it('#3564 an item added from the ordinary New item button answers no request', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'New item' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Code/), 'ELB-3');
    await user.type(within(dialog).getByLabelText(/^Name/), 'Elbow');
    await user.selectOptions(within(dialog).getByLabelText(/^Unit/), 'u1');
    await user.click(within(dialog).getByRole('button', { name: 'Create item' }));
    await vi.waitFor(() => expect(h.master.createItem).toHaveBeenCalled());
    expect(h.master.answerMissingMaterial).not.toHaveBeenCalled();
  });

  it('#3564 someone who may not add materials opening that address gets no form', async () => {
    h.may = () => false;
    renderPage('/stock/materials?newItem=Galvanised%20elbow');
    await screen.findByRole('row', { name: /CEM-50/ });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

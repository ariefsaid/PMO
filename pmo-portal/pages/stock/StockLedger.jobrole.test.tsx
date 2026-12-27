/**
 * AC-3285 role-job (Stock ledger): a Storekeeper traces an item's movements and narrows the trace to
 * one item and one store. The embedded mode the project Materials tab uses is proven in
 * StockLedger.test.tsx; this is the page as the job meets it.
 *
 * Phase B adds the block's search box, its filter chips and its Export & import menu to this same
 * journey; the config (`pages/stock/stockLists.ts`) already names them.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';

const h = vi.hoisted(() => ({
  master: { listItems: vi.fn(), listItemsPage: vi.fn(), listWarehouses: vi.fn() },
  reports: { ledgerPage: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master: h.master, reports: h.reports } } }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Engineer', built_in_role: 'storekeeper' } }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));


const exported = vi.hoisted(() => ({ exportXlsx: vi.fn() }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: exported.exportXlsx, busy: false }) }));

import StockLedger from './StockLedger';

const entry = (seq: number, over: Record<string, unknown> = {}) => ({
  seq, id: `e${seq}`, documentId: 'd1', documentNumber: `ISS-${seq}`, documentStatus: 'Posted', kind: 'issue',
  postedAt: '2026-10-30T03:00:00Z', occurredOn: '2026-10-28', postedBy: 'u1', actorName: 'Eka Engineer',
  itemId: 'i1', itemCode: 'CEM', itemName: 'Cement 50kg', unitCode: 'bag', warehouseId: 'w1', warehouseCode: 'SITE-A',
  projectId: 'p1', projectName: 'Tower A', boqItemId: null, boqItemCode: null, qtyDelta: '-30', qtyAfter: '70', ...over,
});

const renderPageAt = (path: string) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider><MemoryRouter initialEntries={[path]}><StockLedger /></MemoryRouter></ToastProvider>
    </QueryClientProvider>,
  );
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  h.master.listItemsPage.mockImplementation(async (f: { ids?: string[] }) => ({ rows: [{ id: 'i1', code: 'CEM', name: 'Cement 50kg', archived_at: null }, { id: 'i2', code: 'CAB', name: 'Cable 4mm', archived_at: null }].filter((i) => !f.ids || f.ids.includes(i.id)), total: 2 }));
  h.master.listItems.mockResolvedValue([{ id: 'i1', code: 'CEM', name: 'Cement 50kg' }, { id: 'i2', code: 'CAB', name: 'Cable 4mm' }]);
  h.master.listWarehouses.mockResolvedValue([{ id: 'w1', code: 'SITE-A', name: 'Site A' }, { id: 'w2', code: 'CEN', name: 'Central' }]);
  h.reports.ledgerPage.mockImplementation(async (f: { warehouseId?: string }) => ({
    rows: [
      entry(2),
      entry(1, { documentNumber: 'GRN-1', kind: 'receive', itemId: 'i2', itemCode: 'CAB', itemName: 'Cable 4mm', warehouseId: 'w2', warehouseCode: 'CEN', qtyDelta: '100', qtyAfter: '112' }),
    ].filter((r) => !f.warehouseId || r.warehouseId === f.warehouseId),
    nextBeforeSeq: null,
  }));
});

describe('AC-3285 Stock ledger — the Storekeeper’s job', () => {
  it('AC-3285 finds the item’s movement and narrows the trace to one store', async () => {
    // Narrows it to one store and one item: both are chips over the URL working set (#3285).
    renderPageAt('/stock/ledger?warehouse=w2&item=i2');
    expect(await screen.findByText('CAB')).toBeInTheDocument();
    expect(screen.queryByText('CEM')).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-slot="filter-chip"]').length).toBeGreaterThanOrEqual(2);
    await waitFor(() => expect(h.reports.ledgerPage).toHaveBeenLastCalledWith(expect.objectContaining({ itemId: 'i2', warehouseId: 'w2' }), expect.anything()));

    // Exports what is shown: on a wide screen the Export & import menu holds it, on a narrow one the
    // Options disclosure does — click whichever the block rendered, then its Export.
    const menu = screen.queryAllByRole('button', { name: /export & import/i })
      .concat(screen.queryAllByRole('button', { name: /^options$/i }));
    expect(menu.length).toBeGreaterThan(0);
    await userEvent.click(menu[0]!);
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    expect(exported.exportXlsx).toHaveBeenCalled();
    expect((exported.exportXlsx.mock.calls[0]?.[0] as unknown[]).length).toBeGreaterThan(0);
  });

  it('REQ-23 the export holds every entry of the filter, not only the pages loaded (two pages of entries)', async () => {
    h.reports.ledgerPage.mockImplementation(async (f: { beforeSeq?: number }) => (f.beforeSeq === undefined
      ? { rows: [entry(5), entry(4)], nextBeforeSeq: 4 }
      : { rows: [entry(3), entry(2), entry(1)], nextBeforeSeq: null }));
    renderPageAt('/stock/ledger');
    expect(await screen.findByText('ISS-5')).toBeInTheDocument();
    const menu = screen.queryAllByRole('button', { name: /export & import/i }).concat(screen.queryAllByRole('button', { name: /^options$/i }));
    await userEvent.click(menu[0]!);
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    await waitFor(() => expect(exported.exportXlsx).toHaveBeenCalled());
    expect((exported.exportXlsx.mock.calls[0]?.[0] as unknown[]).length).toBe(5);
  });
});

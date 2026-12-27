/**
 * AC-3285 role-job (Stock on hand): a Storekeeper signs in, finds a balance, narrows the list by
 * search and by warehouse, and opens the item's ledger. The floor — and where each control lands on
 * the list block — is docs/plans/2026-12-01-3285-stock-equipment-floor.md.
 *
 * Phase B adds the block's Export & import menu and its filter chips to this same journey; the
 * config (`pages/stock/stockLists.ts`) already names them.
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

const h = vi.hoisted(() => ({ master: { listWarehouses: vi.fn(), listKeepers: vi.fn() }, reports: { onHand: vi.fn() }, reorder: { worklist: vi.fn() } }));

vi.mock('@/src/lib/repositories', async () => {
  const { onHandPageOver } = await import('./onHandPageDouble');
  return {
    repositories: {
      stock: {
        master: h.master,
        reports: { ...h.reports, onHandPage: onHandPageOver((f) => h.reports.onHand(f)) },
        reorder: h.reorder,
      },
    },
  };
});
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Engineer', built_in_role: 'storekeeper' } }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));


const exported = vi.hoisted(() => ({ exportXlsx: vi.fn() }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: exported.exportXlsx, busy: false }) }));

import StockOnHand from './StockOnHand';

const row = (over: Record<string, unknown> = {}) => ({
  itemId: 'i1', itemCode: 'CEM', itemName: 'Cement 50kg', unitCode: 'bag', wholeOnly: true,
  warehouseId: 'w1', warehouseCode: 'SITE-A', warehouseName: 'Site A', warehouseKind: 'site', qtyOnHand: '70', ...over,
});

const renderPageAt = (path: string) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider><MemoryRouter initialEntries={[path]}><StockOnHand /></MemoryRouter></ToastProvider>
    </QueryClientProvider>,
  );
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  h.master.listWarehouses.mockResolvedValue([{ id: 'w1', code: 'SITE-A', name: 'Site A', kind: 'site' }, { id: 'w2', code: 'CEN', name: 'Central', kind: 'central' }]);
  h.master.listKeepers.mockResolvedValue([]);
  h.reports.onHand.mockImplementation(async (f: { warehouseId?: string }) => [
    row(),
    row({ itemId: 'i2', itemCode: 'CAB', itemName: 'Cable 4mm', unitCode: 'm', warehouseId: 'w2', warehouseCode: 'CEN', warehouseName: 'Central', warehouseKind: 'central', qtyOnHand: '12' }),
  ].filter((r) => !f.warehouseId || r.warehouseId === f.warehouseId));
  h.reorder.worklist.mockResolvedValue([]);
});

describe('AC-3285 Stock on hand — the Storekeeper’s job', () => {
  it('AC-3285 finds a balance, narrows it by search and by warehouse, and opens its ledger', async () => {
    const first = renderPageAt('/stock');
    // Finds it.
    expect(await screen.findByText('CEM')).toBeInTheDocument();

    // Narrows it by search (the read's own search, after the typing pause).
    await userEvent.type(screen.getByRole('searchbox'), 'CAB');
    await waitFor(() => expect(screen.queryByText('CEM')).not.toBeInTheDocument());
    expect(screen.getByText('CAB')).toBeInTheDocument();
    await userEvent.clear(screen.getByRole('searchbox'));
    await waitFor(() => expect(screen.getByText('CEM')).toBeInTheDocument());

    // Narrows it to one store: the warehouse is a chip over the URL working set (#3285).
    first.unmount();
    renderPageAt('/stock?warehouse=w2');
    expect(await screen.findByText('CAB')).toBeInTheDocument();
    expect(screen.queryByText('CEM')).not.toBeInTheDocument();
    expect(document.querySelector('[data-slot="filter-chip"]')).not.toBeNull();

    // Does the job: the item opens its ledger, which is how a keeper reads where the stock went.
    expect(screen.getByRole('link', { name: 'Cable 4mm' })).toHaveAttribute('href', '/stock/ledger?item=i2');

    // Exports what is shown: on a wide screen the Export & import menu holds it, on a narrow one the
    // Options disclosure does — click whichever the block rendered, then its Export.
    const menu = screen.queryAllByRole('button', { name: /export & import/i })
      .concat(screen.queryAllByRole('button', { name: /^options$/i }));
    expect(menu.length).toBeGreaterThan(0);
    await userEvent.click(menu[0]!);
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    await waitFor(() => expect(exported.exportXlsx).toHaveBeenCalled());
    expect((exported.exportXlsx.mock.calls[0]?.[0] as unknown[]).length).toBeGreaterThan(0);
  });

  it('REQ-23 the export holds every balance of the filter, not the page on screen (60 balances, 25 on a page)', async () => {
    h.reports.onHand.mockImplementation(async () => Array.from({ length: 60 }, (_, n) => row({ itemId: `i${n}`, itemCode: `ITM-${String(n).padStart(3, '0')}`, itemName: `Item ${n}` })));
    renderPageAt('/stock');
    expect(await screen.findByText('ITM-000')).toBeInTheDocument();
    const menu = screen.queryAllByRole('button', { name: /export & import/i }).concat(screen.queryAllByRole('button', { name: /^options$/i }));
    await userEvent.click(menu[0]!);
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    await waitFor(() => expect(exported.exportXlsx).toHaveBeenCalled());
    expect((exported.exportXlsx.mock.calls[0]?.[0] as unknown[]).length).toBe(60);
  });
});

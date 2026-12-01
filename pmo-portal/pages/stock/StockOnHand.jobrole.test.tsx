/**
 * AC-3285 role-job (Stock on hand): a Storekeeper signs in, finds a balance, narrows the list by
 * warehouse and exports what is shown. Today's controls (the server search, the warehouse select)
 * stay the same on the list block; the floor is docs/plans/2026-12-01-3285-stock-equipment-floor.md.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/ui';
import stockEn from '@/public/locales/en/stock.json';

const h = vi.hoisted(() => ({ master: { listWarehouses: vi.fn(), listKeepers: vi.fn() }, reports: { onHand: vi.fn() }, reorder: { worklist: vi.fn() }, exportXlsx: vi.fn() }));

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
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import StockOnHand from './StockOnHand';

const row = (over: Record<string, unknown> = {}) => ({
  itemId: 'i1', itemCode: 'CEM', itemName: 'Cement 50kg', unitCode: 'bag', wholeOnly: true,
  warehouseId: 'w1', warehouseCode: 'SITE-A', warehouseName: 'Site A', warehouseKind: 'site', qtyOnHand: '70', ...over,
});

const renderPage = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider><MemoryRouter><StockOnHand /></MemoryRouter></ToastProvider>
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
  it('AC-3285 finds a balance, narrows it by warehouse, and exports the rows shown', async () => {
    renderPage();
    // Finds it.
    expect(await screen.findByText('CEM')).toBeInTheDocument();
    expect(screen.getByText('CAB')).toBeInTheDocument();

    // Narrows it by search (the read's own search, after the typing pause).
    await userEvent.type(screen.getByRole('searchbox'), 'CAB');
    await waitFor(() => expect(screen.queryByText('CEM')).not.toBeInTheDocument());
    expect(screen.getByText('CAB')).toBeInTheDocument();
    await userEvent.clear(screen.getByRole('searchbox'));
    await waitFor(() => expect(screen.getByText('CEM')).toBeInTheDocument());

    // Narrows it by the warehouse filter the page already carries.
    await userEvent.selectOptions(screen.getByLabelText('Warehouse'), 'w2');
    await waitFor(() => expect(screen.queryByText('CEM')).not.toBeInTheDocument());
    expect(screen.getByText('CAB')).toBeInTheDocument();

    // Exports what is shown.
    await userEvent.click(screen.getByRole('button', { name: /export/i }));
    const exported = h.exportXlsx.mock.calls[0]?.[0] as Array<{ itemCode: string }>;
    expect(exported.map((r) => r.itemCode)).toEqual(['CAB']);
  });
});

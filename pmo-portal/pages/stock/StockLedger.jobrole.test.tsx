/**
 * AC-3285 role-job (Stock ledger): a Storekeeper traces an item's movements, narrows the trace by
 * warehouse and exports the trace they can see. The embedded mode the project Materials tab uses
 * is proven in StockLedger.test.tsx; this is the page as the job meets it.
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

const h = vi.hoisted(() => ({
  master: { listItems: vi.fn(), listWarehouses: vi.fn() },
  reports: { ledgerPage: vi.fn() },
  exportXlsx: vi.fn(),
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master: h.master, reports: h.reports } } }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Engineer', built_in_role: 'storekeeper' } }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import StockLedger from './StockLedger';

const entry = (seq: number, over: Record<string, unknown> = {}) => ({
  seq, id: `e${seq}`, documentId: 'd1', documentNumber: `ISS-${seq}`, documentStatus: 'Posted', kind: 'issue',
  postedAt: '2026-10-30T03:00:00Z', occurredOn: '2026-10-28', postedBy: 'u1', actorName: 'Eka Engineer',
  itemId: 'i1', itemCode: 'CEM', itemName: 'Cement 50kg', unitCode: 'bag', warehouseId: 'w1', warehouseCode: 'SITE-A',
  projectId: 'p1', projectName: 'Tower A', boqItemId: null, boqItemCode: null, qtyDelta: '-30', qtyAfter: '70', ...over,
});

const renderPage = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider><MemoryRouter><StockLedger /></MemoryRouter></ToastProvider>
    </QueryClientProvider>,
  );
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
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
  it('AC-3285 finds the item’s movement, narrows the trace by warehouse, and exports what is shown', async () => {
    renderPage();
    // Finds it.
    expect(await screen.findByText('CEM')).toBeInTheDocument();
    expect(screen.getByText('CAB')).toBeInTheDocument();

    // Narrows it to one warehouse through the filter the page already carries.
    await userEvent.selectOptions(screen.getByLabelText('Warehouse'), 'w2');
    await waitFor(() => expect(screen.queryByText('CEM')).not.toBeInTheDocument());
    expect(screen.getByText('CAB')).toBeInTheDocument();

    // Exports the trace on screen.
    await userEvent.click(screen.getByRole('button', { name: /export/i }));
    const exported = h.exportXlsx.mock.calls[0]?.[0] as Array<{ itemCode: string }>;
    expect(exported.map((r) => r.itemCode)).toEqual(['CAB']);
  });
});

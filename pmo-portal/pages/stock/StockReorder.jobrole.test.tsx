/**
 * AC-3285 role-job (Stock reorder): a Storekeeper opens the worklist, finds the item that is at or
 * below its level, narrows the worklist by warehouse and exports it — the list they take to raise
 * the restock. The level editor under the list is proven in StockReorder.test.tsx.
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
  master: { listWarehouses: vi.fn(), listItems: vi.fn(), listUnits: vi.fn() },
  reorder: { suggestion: vi.fn(), worklist: vi.fn(), setLevel: vi.fn() },
  exportXlsx: vi.fn(),
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master: h.master, reorder: h.reorder } } }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Engineer', built_in_role: 'storekeeper' } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import StockReorder from './StockReorder';

const worklistRow = (over: Record<string, unknown> = {}) => ({
  itemId: 'i1', itemCode: 'CAB', itemName: 'Cable 4mm', unitCode: 'm', warehouseId: 'w1', warehouseCode: 'CEN',
  qtyOnHand: '27', reorderLevel: '50', reorderQuantity: '60', ...over,
});

const renderPage = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider><MemoryRouter><StockReorder /></MemoryRouter></ToastProvider>
    </QueryClientProvider>,
  );
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  h.master.listWarehouses.mockResolvedValue([{ id: 'w1', code: 'CEN', name: 'Central', archived_at: null }, { id: 'w2', code: 'SITE-A', name: 'Site A', archived_at: null }]);
  h.master.listItems.mockResolvedValue([{ id: 'i1', code: 'CAB', name: 'Cable 4mm', unit_id: 'u1', archived_at: null }]);
  h.master.listUnits.mockResolvedValue([{ id: 'u1', code: 'm', whole_only: false, archived_at: null }]);
  h.reorder.worklist.mockResolvedValue([
    worklistRow(),
    worklistRow({ itemId: 'i2', itemCode: 'ROD', itemName: 'Welding rod', warehouseId: 'w2', warehouseCode: 'SITE-A', qtyOnHand: '3', reorderLevel: '20', reorderQuantity: '17' }),
  ]);
  h.reorder.suggestion.mockResolvedValue({ status: 'insufficient_history', suggestion: null, inputs: { historyDays: 3, usageMovements: 0, minHistoryDays: 28, minMovements: 3 }, current: null });
});

describe('AC-3285 Stock reorder — the Storekeeper’s job', () => {
  it('AC-3285 finds the item below its level, narrows the worklist by warehouse and exports it', async () => {
    renderPage();
    // Finds it.
    expect(await screen.findByText('CAB')).toBeInTheDocument();
    expect(screen.getByText('ROD')).toBeInTheDocument();

    // Narrows the worklist to one store.
    await userEvent.click(screen.getByRole('button', { name: /add filter/i }));
    await userEvent.click(await screen.findByRole('option', { name: 'Central' }));
    await waitFor(() => expect(screen.queryByText('ROD')).not.toBeInTheDocument());
    expect(screen.getByText('CAB')).toBeInTheDocument();

    // Exports the worklist shown.
    await userEvent.click(screen.getByRole('button', { name: /export/i }));
    const exported = h.exportXlsx.mock.calls[0]?.[0] as Array<{ itemCode: string }>;
    expect(exported.map((r) => r.itemCode)).toEqual(['CAB']);
  });
});

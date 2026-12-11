/**
 * AC-3285 role-job (Stock reorder): a Storekeeper opens the worklist and finds the item that is at or
 * below its level, with what is on hand, the level and what to order. The level editor under the
 * list is proven in StockReorder.test.tsx.
 *
 * Phase B adds the block's search, its filter chips (warehouse), its grouping and its Export &
 * import menu to this same journey; the config (`pages/stock/stockLists.ts`) already names them.
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';

const h = vi.hoisted(() => ({
  master: { listWarehouses: vi.fn(), listItems: vi.fn(), listUnits: vi.fn() },
  reorder: { suggestion: vi.fn(), worklist: vi.fn(), setLevel: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master: h.master, reorder: h.reorder } } }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Engineer', built_in_role: 'storekeeper' } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));


const exported = vi.hoisted(() => ({ exportXlsx: vi.fn() }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: exported.exportXlsx, busy: false }) }));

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
  it('AC-3285 finds the item below its level and reads what to order', async () => {
    renderPage();
    // Finds it: both items at or below their level, each in its own store's row, with on hand, the
    // level and what to order.
    const cable = (await screen.findByText('CAB')).closest('tr') as HTMLElement;
    expect(cable.textContent).toContain('CEN');
    expect(cable.textContent).toContain('27');
    expect(cable.textContent).toContain('50');
    expect(cable.textContent).toContain('60');
    const rod = screen.getByText('ROD').closest('tr') as HTMLElement;
    expect(rod.textContent).toContain('SITE-A');
    expect(rod.textContent).toContain('17');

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
});

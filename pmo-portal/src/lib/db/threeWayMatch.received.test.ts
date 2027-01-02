import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rows: [] as unknown[], calls: [] as unknown[][] }));
vi.mock('@/src/lib/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      h.calls.push(['from', table]);
      const chain: Record<string, unknown> = {};
      for (const k of ['select', 'eq', 'is', 'order']) chain[k] = (...args: unknown[]) => { h.calls.push([k, ...args]); return chain; };
      chain.range = () => Promise.resolve({ data: h.rows, error: null });
      return chain;
    },
  },
}));
import { getReceivedQuantities } from './threeWayMatch';

it('adds the receipts of one purchase per item, without a receipt that the accounting system cancelled', async () => {
  const line = (item_id: string, quantity: number, receipt_id: string, erp_docstatus: number | null = null) => ({ item_id, quantity, receipt_id, procurement_receipts: { procurement_id: 'proc-1', erp_docstatus, erp_cancelled_at: null } });
  h.rows = [line('i1', 0.1, 'a'), line('i1', 0.2, 'b', 1), line('i1', 50, 'c', 2), line('i2', 4, 'a')];
  expect([...await getReceivedQuantities('proc-1')]).toEqual([['i1', 0.3], ['i2', 4]]);
  expect(h.calls).toContainEqual(['from', 'procurement_receipt_lines']);
  expect(h.calls).toContainEqual(['eq', 'procurement_receipts.procurement_id', 'proc-1']);
  expect(h.calls).toContainEqual(['is', 'procurement_receipts.erp_cancelled_at', null]);
});

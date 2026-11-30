import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const calls: Array<{ table: string; filters: Array<[string, unknown]> }> = [];
  const rows: Record<string, unknown[]> = { tasks: [], material_installed_usage_alerts: [], po_variations: [] };
  const taskPages: unknown[][] = [];
  const from = vi.fn((table: string) => {
    const call = { table, filters: [] as Array<[string, unknown]> };
    calls.push(call);
    const q: Record<string, unknown> = {};
    for (const method of ['select', 'in', 'eq', 'neq', 'is', 'order', 'limit', 'range', 'gt', 'lte']) {
      q[method] = (...args: unknown[]) => { call.filters.push([method, args]); return q; };
    }
    q.then = (resolve: (value: unknown) => unknown) => resolve({ data: table === 'tasks' && taskPages.length ? taskPages.shift() : rows[table], error: null, count: table === 'tasks' && taskPages.length ? 1001 : rows[table]?.length });
    return q;
  });
  return { calls, rows, taskPages, from };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));

import { listContractOrderTasks, listContractOrderAlerts, listContractOrderVariations } from './contractOrderReads';

beforeEach(() => { h.calls.length = 0; h.taskPages.length = 0; for (const key of Object.keys(h.rows)) h.rows[key] = []; });

describe('contract order reads', () => {
  it('starts one read for each data set, independent of the number of orders', async () => {
    const ids = ['wo-1', 'wo-2', 'wo-3'];
    await listContractOrderTasks(ids);
    await listContractOrderAlerts(ids);
    await listContractOrderVariations(ids);
    expect(h.calls.map((call) => call.table)).toEqual(['tasks', 'material_installed_usage_alerts', 'po_variations']);
    for (const call of h.calls) expect(call.filters).toContainEqual(['in', ['work_order_id', ids]]);
    expect(h.calls[1].filters).toContainEqual(['in', ['kind', ['installed_usage', 'issued_ahead']]]);
  });
  it('keeps warning rows and unresolved ahead counts distinct by order', async () => {
    h.rows.material_installed_usage_alerts = [
      { id: '1', work_order_id: 'wo-1', kind: 'installed_usage', item_id: 'i1', installed_qty: 9, plan_qty: 10, pct: 80, stock_items: { name: 'Steel', stock_units: { code: 'kg' } } },
      { id: '2', work_order_id: 'wo-1', kind: 'issued_ahead', resolved_at: null },
      { id: '3', work_order_id: 'wo-1', kind: 'issued_ahead', resolved_at: '2026-01-01' },
      { id: '4', work_order_id: 'wo-2', kind: 'issued_ahead', resolved_at: null },
    ];
    const result = await listContractOrderAlerts(['wo-1', 'wo-2']);
    expect(result.counts).toEqual({ 'wo-1': 1, 'wo-2': 1 });
    expect(result.warnings['wo-1']).toEqual([{ itemId: 'i1', itemName: 'Steel', unit: 'kg', installedQty: 9, planQty: 10, threshold: 80 }]);
    expect(result.warnings['wo-2']).toBeUndefined();
  });
  it('preserves task due-date order and normalizes missing dependencies', async () => {
    h.rows.tasks = [
      { id: 'a', work_order_id: 'wo-1', end_date: null, assignee: null, dependencies: null },
      { id: 'b', work_order_id: 'wo-2', end_date: '2026-01-01', assignee: null, dependencies: null },
    ];
    const rows = await listContractOrderTasks(['wo-1', 'wo-2']);
    expect(rows.map((row) => row.id)).toEqual(['b', 'a']);
    expect(rows[0].dependencies).toEqual([]);
  });

  it('continues past the server page limit without reading each order', async () => {
    const task = (n: number) => ({ id: String(n).padStart(4, '0'), work_order_id: n % 2 ? 'wo-1' : 'wo-2', end_date: null, assignee: null, dependencies: [] });
    h.taskPages.push(Array.from({ length: 1000 }, (_, i) => task(i)), [task(1000)]);
    const rows = await listContractOrderTasks(['wo-1', 'wo-2']);
    expect(rows).toHaveLength(1001);
    expect(h.calls.map((call) => call.table)).toEqual(['tasks', 'tasks']);
  });

});

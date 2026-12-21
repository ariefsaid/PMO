import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  tables: new Map<string, unknown>(),
  rpcResults: new Map<string, unknown>(),
  rpcCalls: [] as Array<{ name: string; args: unknown }>,
  fromCalls: [] as string[],
  writes: [] as string[],
}));

vi.mock('@/src/lib/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      h.fromCalls.push(table);
      const rows = () => ({ data: h.tables.get(table) ?? [], error: null });
      const builder: Record<string, unknown> = {};
      Object.assign(builder, {
        select: () => builder,
        eq: () => builder,
        in: () => builder,
        order: () => builder,
        range: () => builder,
        maybeSingle: () => Promise.resolve({ data: h.tables.get(table) ?? null, error: null }),
        then: (resolve: (v: unknown) => unknown) => resolve(rows()),
        insert: () => { h.writes.push(`${table}.insert`); return builder; },
        update: () => { h.writes.push(`${table}.update`); return builder; },
        delete: () => { h.writes.push(`${table}.delete`); return builder; },
      });
      return builder;
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      h.rpcCalls.push({ name, args });
      if (name === 'get_stock_on_hand') return Promise.resolve({ data: h.rpcResults.get(String(args.p_item_id)) ?? [], error: null });
      return Promise.resolve({ data: null, error: null });
    },
  },
}));

import { getDsrStockPreviewFacts } from './dsrStockIssue';

beforeEach(() => {
  h.tables.clear(); h.rpcResults.clear(); h.rpcCalls.length = 0; h.fromCalls.length = 0; h.writes.length = 0;
});

describe('getDsrStockPreviewFacts', () => {
  it('reads the project status, site location, work-order lines, items and quantities only, with no writes', async () => {
    h.tables.set('projects', { status: 'Ongoing Project', archived_at: null });
    h.tables.set('work_orders', { site_warehouse_id: 'wh1' });
    h.tables.set('stock_warehouses', { id: 'wh1', name: 'Site one', archived_at: null });
    h.tables.set('work_order_lines', [{ id: 'l1', boq_item_id: 'b1' }]);
    h.tables.set('stock_items', [{ id: 'i1', code: 'ROD', name: 'Welding rod', consumable: true }]);
    h.rpcResults.set('i1', [{ item_id: 'i1', qty_on_hand: '7.5' }]);
    const facts = await getDsrStockPreviewFacts({ projectId: 'p1', workOrderId: 'w1', itemIds: ['i1', 'i1', 'i2'] });
    expect(facts).toEqual({
      project: { status: 'Ongoing Project', archived_at: null },
      siteLocation: { id: 'wh1', name: 'Site one', archivedAt: null },
      workOrderLines: [{ id: 'l1', boqItemId: 'b1' }],
      items: [{ id: 'i1', code: 'ROD', name: 'Welding rod', consumable: true }],
      onHand: [{ itemId: 'i1', qtyOnHand: '7.5' }, { itemId: 'i2', qtyOnHand: '0' }],
    });
    expect(h.rpcCalls).toEqual([
      { name: 'get_stock_on_hand', args: { p_warehouse_id: 'wh1', p_item_id: 'i1', p_include_zero: true } },
      { name: 'get_stock_on_hand', args: { p_warehouse_id: 'wh1', p_item_id: 'i2', p_include_zero: true } },
    ]);
    expect(h.fromCalls).toContain('projects');
    expect(h.fromCalls).toContain('work_orders');
    expect(h.fromCalls).toContain('stock_warehouses');
    expect(h.fromCalls).toContain('work_order_lines');
    expect(h.fromCalls).toContain('stock_items');
    expect(h.writes).toEqual([]);
  });

  it('skips the quantity read when the work order has no location or its location is archived', async () => {
    h.tables.set('projects', { status: 'On Hold', archived_at: null });
    h.tables.set('work_orders', { site_warehouse_id: null });
    const noLocation = await getDsrStockPreviewFacts({ projectId: 'p1', workOrderId: 'w1', itemIds: ['i1'] });
    expect(noLocation.siteLocation).toBeNull();
    expect(noLocation.onHand).toEqual([]);
    expect(h.rpcCalls).toEqual([]);

    h.tables.set('work_orders', { site_warehouse_id: 'wh1' });
    h.tables.set('stock_warehouses', { id: 'wh1', name: 'Old site', archived_at: '2026-01-01T00:00:00Z' });
    const archived = await getDsrStockPreviewFacts({ projectId: 'p1', workOrderId: 'w1', itemIds: ['i1'] });
    expect(archived.siteLocation).toEqual({ id: 'wh1', name: 'Old site', archivedAt: '2026-01-01T00:00:00Z' });
    expect(archived.onHand).toEqual([]);
    expect(h.rpcCalls).toEqual([]);
    expect(h.writes).toEqual([]);
  });

  it('reports a missing project as not available instead of inventing a status', async () => {
    h.tables.set('projects', null);
    h.tables.set('work_orders', { site_warehouse_id: null });
    const facts = await getDsrStockPreviewFacts({ projectId: 'p1', workOrderId: 'w1', itemIds: [] });
    expect(facts.project).toBeNull();
    expect(facts.onHand).toEqual([]);
    expect(h.writes).toEqual([]);
  });
});

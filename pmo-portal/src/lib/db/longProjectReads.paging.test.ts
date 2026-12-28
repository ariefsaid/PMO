import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * AC-CQ-015. Long projects: these reads refused, or stopped, at 1,000 rows. A project of about 2,400 work order lines then showed no line
 * and no line action. The mock models the server cap: one response never carries more than 1,000 rows, for a table and for the
 * nested list of each parent. Every case expects all rows, one request for a short list, and a rejected read when a later page fails.
 */
const h = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  type Call = { table: string; select: string; start: number; filters: Array<[string, unknown]>; orders: Array<[string, boolean]> };
  const tables: Record<string, Row[]> = {};
  const calls: Call[] = [];
  const fail: { table: string | null; start: number } = { table: null, start: 0 };
  const CAP = 1000;
  const from = vi.fn((table: string) => {
    const call: Call = { table, select: '', start: 0, filters: [], orders: [] };
    let end = CAP - 1;
    let limit = CAP;
    const q: Record<string, unknown> = {
      select: (columns: string) => { call.select = columns; return q; },
      eq: (column: string, value: unknown) => { call.filters.push([column, value]); return q; },
      is: () => q,
      order: (column: string, opts?: { ascending?: boolean }) => { call.orders.push([column, opts?.ascending !== false]); return q; },
      limit: (n: number) => { limit = n; return q; },
      range: (a: number, b: number) => { call.start = a; end = b; return q; },
      then: (resolve: (value: unknown) => unknown) => {
        calls.push(call);
        if (fail.table === table && fail.start === call.start) return resolve({ data: null, error: { message: 'canceling statement', code: '57014' } });
        const count = Math.min(end - call.start + 1, limit, CAP);
        const data = (tables[table] ?? []).slice(call.start, call.start + count)
          .map((row) => (Array.isArray(row.lines) ? { ...row, lines: row.lines.slice(0, CAP) } : row));
        return resolve({ data, error: null });
      },
    };
    return q;
  });
  return { tables, calls, fail, from };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));

import { listAllowances } from './stockAllowances';
import { getPlanInputs } from './usageStandards';
import {
  listProjectAcceptances, listProjectWorkOrderLines, listWorkOrderAcceptances, listWorkOrderBoq, listWorkOrderLines, listWorkOrderScope,
} from './workOrderAcceptances';

beforeEach(() => {
  for (const table of Object.keys(h.tables)) delete h.tables[table];
  h.calls.length = 0;
  h.fail.table = null;
});

const id = (i: number) => `id-${String(i).padStart(5, '0')}`;
const lines = (n: number) => Array.from({ length: n }, (_, i) => ({ id: id(i), work_order_id: `wo-${i % 60}`, boq_item_id: `b-${i}`, boq_items: { id: `b-${i}` }, work_orders: { project_id: 'p1' } }));
const acceptances = (n: number) => Array.from({ length: n }, (_, i) => ({ id: id(i), work_order_id: `wo-${i % 60}`, lines: [{ boq_item_id: 'b-1' }] }));

interface Case {
  name: string;
  table: string;
  fill: (n: number) => Array<Record<string, unknown>>;
  run: () => Promise<unknown[]>;
  filter: [string, string];
  orders: Array<[string, boolean]>;
}
const oldestFirst: Case['orders'] = [['created_at', true], ['id', true]];
const newestFirst: Case['orders'] = [['prepared_at', false], ['id', false]];
const cases: Case[] = [
  { name: 'the order lines of a project', table: 'work_order_lines', fill: lines, run: () => listProjectWorkOrderLines('p1'), filter: ['work_orders.project_id', 'p1'], orders: oldestFirst },
  { name: 'the lines of one order', table: 'work_order_lines', fill: lines, run: () => listWorkOrderLines('wo-1'), filter: ['work_order_id', 'wo-1'], orders: oldestFirst },
  { name: 'the scope of one order', table: 'work_order_lines', fill: lines, run: async () => (await listWorkOrderScope('wo-1')).allocations, filter: ['work_order_id', 'wo-1'], orders: oldestFirst },
  { name: 'the contract items of one order', table: 'work_order_lines', fill: lines, run: () => listWorkOrderBoq('wo-1'), filter: ['work_order_id', 'wo-1'], orders: oldestFirst },
  { name: 'the acceptances of a project', table: 'work_order_acceptances', fill: acceptances, run: () => listProjectAcceptances('p1'), filter: ['project_id', 'p1'], orders: newestFirst },
  { name: 'the acceptances of one order', table: 'work_order_acceptances', fill: acceptances, run: () => listWorkOrderAcceptances('wo-1'), filter: ['work_order_id', 'wo-1'], orders: newestFirst },
  { name: 'the material allowances of a project', table: 'boq_material_allowances', fill: lines, run: () => listAllowances('p1'), filter: ['boq_items.project_id', 'p1'], orders: [['id', true]] },
  { name: 'the order lines of a consumable preview', table: 'work_order_lines', fill: lines, run: async () => (await getPlanInputs('wo-1')).lines, filter: ['work_order_id', 'wo-1'], orders: [['id', true]] },
  { name: 'the standards of a consumable preview', table: 'consumable_usage_standards', fill: lines, run: async () => (await getPlanInputs('wo-1')).standards, filter: ['', ''], orders: [['id', true]] },
];

describe.each(cases)('$name', ({ table, fill, run, filter, orders }) => {
  const reads = () => h.calls.filter((call) => call.table === table);

  it('gives all 2,400 rows, once each', async () => {
    h.tables[table] = fill(2400);
    const rows = await run();
    expect(rows).toHaveLength(2400);
    expect(new Set(rows.map((row) => JSON.stringify(row))).size).toBe(2400);
    expect(reads().map((call) => call.start)).toEqual([0, 1000, 2000]);
    for (const call of reads()) {
      expect(call.orders).toEqual(orders);
      if (filter[0]) expect(call.filters).toEqual([filter]);
    }
  });

  it('makes one request when the rows fit in one page', async () => {
    h.tables[table] = fill(999);
    expect(await run()).toHaveLength(999);
    expect(reads()).toHaveLength(1);
  });

  it('rejects the whole read when a later page fails', async () => {
    h.tables[table] = fill(2400);
    h.fail.table = table;
    h.fail.start = 1000;
    await expect(run()).rejects.toMatchObject({ code: '57014', message: 'canceling statement' });
  });
});

describe('an acceptance with more than 1,000 lines', () => {
  const acceptanceLines = Array.from({ length: 1200 }, (_, i) => ({ acceptance_id: 'big', boq_item_id: id(i), quantity: 1 }));

  it.each([
    ['project', () => listProjectAcceptances('p1')],
    ['order', () => listWorkOrderAcceptances('wo-1')],
  ])('reads the lines again for that acceptance only (%s read)', async (_name, run) => {
    h.tables.work_order_acceptances = [{ id: 'small', lines: [{ boq_item_id: 'b-1' }] }, { id: 'big', lines: acceptanceLines }];
    h.tables.work_order_acceptance_lines = acceptanceLines;
    const rows = await run();
    expect(rows.map((row) => row.lines.length)).toEqual([1, 1200]);
    const again = h.calls.filter((call) => call.table === 'work_order_acceptance_lines');
    expect(again.map((call) => call.start)).toEqual([0, 1000]);
    for (const call of again) {
      expect(call.filters).toEqual([['acceptance_id', 'big']]);
      expect(call.orders).toEqual([['boq_item_id', true]]);
    }
  });
});

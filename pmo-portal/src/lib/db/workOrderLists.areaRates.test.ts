import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppError } from '@/src/lib/appError';

/** Areas and area rates (docs/specs/areas-and-area-rates.spec.md, migration 2132): description on an area, a rate per area on a contract line. */
const h = vi.hoisted(() => {
  const result = { value: {} as { data: unknown; error: unknown } };
  const calls: Array<[string, unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const k of ['select', 'eq', 'order', 'limit', 'range', 'gt', 'insert', 'update'] as const) builder[k] = (...a: unknown[]) => { calls.push([k, a]); return builder; };
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result.value);
  const from = vi.fn((t: string) => { calls.push(['from', [t]]); return builder; });
  const rpc = vi.fn((n: string, a?: unknown) => { calls.push(['rpc', [n, a]]); return builder; });
  return { from, rpc, calls, result };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc } }));

import * as dal from './workOrderLists';

beforeEach(() => { h.calls.length = 0; h.result.value = { data: [], error: null }; });

describe('area description', () => {
  it('AC-ARA-001 an area is read and written with its optional description; a group has none', async () => {
    await dal.listWorkOrderListEntries('area');
    expect(h.calls).toContainEqual(['select', ['id, code, name, description, archived_at']]);
    h.calls.length = 0;
    await dal.listWorkOrderListEntries('group');
    expect(h.calls).toContainEqual(['select', ['id, code, name, archived_at']]);
    h.calls.length = 0;
    await dal.createWorkOrderListEntry('area', { code: 'N', name: 'North', description: ' Northern block ' });
    expect(h.calls).toContainEqual(['insert', [{ code: 'N', name: 'North', description: 'Northern block' }]]);
    h.calls.length = 0;
    h.result.value = { data: [{ id: 'g1' }], error: null };
    await dal.createWorkOrderListEntry('group', { code: 'G', name: 'Ops', description: 'ignored' });
    expect(h.calls).toContainEqual(['insert', [{ code: 'G', name: 'Ops' }]]);
  });
});

describe('area rates', () => {
  it('AC-ARA-002 reads the rates of a line and sets one through the RPC; no rate removes it', async () => {
    h.result.value = { data: [{ area_id: 'a1', rate_text: '8.5' }], error: null };
    await expect(dal.listBoqItemAreaRates('b1')).resolves.toEqual([{ areaId: 'a1', rate: '8.5' }]);
    expect(h.calls).toContainEqual(['from', ['boq_item_area_rates']]);
    expect(h.calls).toContainEqual(['select', ['area_id, rate_text:rate::text']]);
    h.calls.length = 0;
    h.result.value = { data: null, error: null };
    await dal.setBoqItemAreaRate('b1', 'a1', '8.5');
    await dal.setBoqItemAreaRate('b1', 'a1', null);
    expect(h.calls.filter(([k]) => k === 'rpc').map(([, a]) => a)).toEqual([
      ['set_boq_item_area_rate', { p_boq_item: 'b1', p_area: 'a1', p_rate: '8.5' }],
      ['set_boq_item_area_rate', { p_boq_item: 'b1', p_area: 'a1' }],
    ]);
  });

  it('AC-ARA-002 a refusal keeps its Postgres code', async () => {
    h.result.value = { data: null, error: { message: 'not authorized', code: '42501' } };
    const err = await dal.setBoqItemAreaRate('b1', 'a1', '5').catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('42501');
  });

  it.each([
    { entered: '10', stored: '10.00000000' },
    { entered: '1000000000.12345678', stored: '1000000000.12345678' },
    { entered: '9007199254740993', stored: '9007199254740993.00000000' },
  ])('AC-ARA-002 keeps the exact rate $entered when stored and shown again', async ({ entered, stored }) => {
      h.result.value = { data: [{ area_id: 'a1', rate_text: stored }], error: null };
      const shown = await dal.listBoqItemAreaRates('b1');
      expect(shown).toEqual([{ areaId: 'a1', rate: entered }]);

      h.calls.length = 0;
      h.result.value = { data: null, error: null };
      await dal.setBoqItemAreaRate('b1', 'a1', entered);
      expect(h.calls).toContainEqual(['rpc', ['set_boq_item_area_rate', {
        p_boq_item: 'b1', p_area: 'a1', p_rate: entered,
      }]]);
      expect(shown[0]?.rate).toBe(entered);
    });
});

describe('#3191 work order scope rates', () => {
  it('reads both rates of each line on one work order through the gated RPC, keyed by contract line, as exact decimals', async () => {
    h.result.value = { data: [{ boq_item_id: 'b1', area_rate: '8.50000000', contract_rate: '5.00' }, { boq_item_id: 'b2', area_rate: null, contract_rate: '12.00' }], error: null };
    expect(await dal.listWorkOrderScopeRates('wo1')).toEqual({ b1: { areaRate: '8.5', contractRate: '5' }, b2: { areaRate: null, contractRate: '12' } });
    expect(h.calls).toContainEqual(['rpc', ['work_order_scope_rates', { p_work_order: 'wo1' }]]);
  });
  it('reads a work order with more than one page of lines whole, in a fixed order', async () => {
    const range = vi.fn((from: number, _to: number) => Promise.resolve({
      data: Array.from({ length: from === 0 ? 1000 : 1 }, (_, i) => ({ boq_item_id: `b${from + i}`, area_rate: null, contract_rate: '1.00' })), error: null,
    }));
    const order = vi.fn((_column: string) => ({ range }));
    h.rpc.mockReturnValueOnce({ order }).mockReturnValueOnce({ order });
    expect(Object.keys(await dal.listWorkOrderScopeRates('wo1'))).toHaveLength(1001);
    expect(range.mock.calls).toEqual([[0, 999], [1000, 1999]]);
    expect(order).toHaveBeenCalledWith('boq_item_id');
  });
  it('an error is thrown, never read as no rate', async () => {
    h.result.value = { data: null, error: { message: 'boom', code: '42501' } };
    await expect(dal.listWorkOrderScopeRates('wo1')).rejects.toBeInstanceOf(AppError);
  });
});

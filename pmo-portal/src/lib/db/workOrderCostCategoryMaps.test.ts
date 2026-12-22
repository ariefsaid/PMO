import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const result = { value: { data: null as unknown, error: null as unknown } };
  const rpc = vi.fn((_n: string, _a?: unknown) => Promise.resolve(result.value));
  return { rpc, result };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, from: vi.fn() } }));

import {
  FROM_THE_START, mappingInForce, nextMappingChange, parseWorkOrderCategoryRollup, setWorkOrderCostCategoryMap,
  getWorkOrderCategoryRollup, type WorkOrderCostCategoryMap,
} from './workOrderCostCategoryMaps';

const map = (over: Partial<WorkOrderCostCategoryMap>): WorkOrderCostCategoryMap => ({
  id: 'm', org_id: 'o', budget_category: 'Materials', labour_class_id: null, category_id: 'mat', effective_from: FROM_THE_START,
  created_by: null, created_at: '', updated_at: '', ...over,
});

beforeEach(() => { h.rpc.mockClear(); h.result.value = { data: null, error: null }; });

describe('MP3.12 cost type mapping', () => {
  it('finds the category in force on a day: the first mapping reaches back, a later change starts on its date', () => {
    const rows = [
      map({ id: 'a', effective_from: FROM_THE_START, category_id: 'mat' }),
      map({ id: 'b', effective_from: '2026-12-22', category_id: 'con' }),
      map({ id: 'c', effective_from: '2027-01-05', category_id: null }),
      map({ id: 'x', budget_category: null, labour_class_id: 'cls', category_id: 'lab' }),
    ];
    expect(mappingInForce(rows, { budgetCategory: 'Materials' }, '2025-03-01')?.id).toBe('a');
    expect(mappingInForce(rows, { budgetCategory: 'Materials' }, '2026-12-22')?.id).toBe('b');
    expect(mappingInForce(rows, { budgetCategory: 'Materials' }, '2027-02-01')?.category_id).toBeNull();
    expect(mappingInForce(rows, { budgetCategory: 'Equipment' }, '2026-12-22')).toBeNull();
    expect(mappingInForce(rows, { labourClassId: 'cls' }, '2026-12-22')?.category_id).toBe('lab');
    expect(nextMappingChange(rows, { budgetCategory: 'Materials' }, '2026-12-22')?.id).toBe('c');
    expect(nextMappingChange(rows, { budgetCategory: 'Materials' }, '2027-01-05')).toBeNull();
  });

  it('sends one cost type, the category and the start date; never org_id', async () => {
    h.result.value = { data: map({ effective_from: '2026-12-22' }), error: null };
    await setWorkOrderCostCategoryMap({ budgetCategory: 'Materials' }, 'mat', '2026-12-22');
    expect(h.rpc).toHaveBeenCalledWith('set_work_order_cost_category_map', {
      p_budget_category: 'Materials', p_labour_class_id: null, p_category_id: 'mat', p_effective_from: '2026-12-22',
    });
    h.result.value = { data: map({ budget_category: null, labour_class_id: 'cls' }), error: null };
    await setWorkOrderCostCategoryMap({ labourClassId: 'cls' }, null, null);
    expect(h.rpc).toHaveBeenLastCalledWith('set_work_order_cost_category_map', { p_budget_category: null, p_labour_class_id: 'cls', p_category_id: null });
  });

  it('keeps the database refusal code', async () => {
    h.result.value = { data: null, error: { message: 'WOCC_MAP_PAST: a mapping change starts today or later', code: '22023' } };
    await expect(setWorkOrderCostCategoryMap({ budgetCategory: 'Materials' }, 'mat', '2026-01-01')).rejects.toMatchObject({ code: '22023' });
  });
});

describe('MP3.12 work order category rollup', () => {
  const wire = {
    work_order_id: 'w1', currency: 'IDR',
    categories: [{ id: 'mat', code: 'MAT', name: 'Materials', archived: false, plan: '200.00', actual: '150.00' },
                 { id: 'con', code: 'CON', name: 'Consumables', archived: true, plan: null, actual: null }],
    uncategorised: { actual: '50.00' },
    unallocated: { plan: '300.00' },
    lines: [{ source: 'expense_claim', record_id: 'r1', category_id: 'mat' }],
  };

  it('parses the categories, Uncategorised, Unallocated and line categories exactly', () => {
    expect(parseWorkOrderCategoryRollup(wire)).toEqual({
      workOrderId: 'w1', currency: 'IDR',
      categories: [{ id: 'mat', code: 'MAT', name: 'Materials', archived: false, plan: '200.00', actual: '150.00' },
                   { id: 'con', code: 'CON', name: 'Consumables', archived: true, plan: null, actual: null }],
      uncategorised: { actual: '50.00' }, unallocated: { plan: '300.00' },
      lines: [{ source: 'expense_claim', recordId: 'r1', categoryId: 'mat' }],
    });
  });

  it('keeps an absent Uncategorised and Unallocated absent, never zero', () => {
    const r = parseWorkOrderCategoryRollup({ ...wire, uncategorised: null, unallocated: null });
    expect(r.uncategorised).toBeNull();
    expect(r.unallocated).toBeNull();
  });

  it('fails on a malformed response instead of showing a plausible figure', () => {
    expect(() => parseWorkOrderCategoryRollup({ ...wire, categories: [{ ...wire.categories[0], actual: 150 }] })).toThrow();
    expect(() => parseWorkOrderCategoryRollup({ ...wire, lines: null })).toThrow();
    expect(() => parseWorkOrderCategoryRollup(null)).toThrow();
  });

  it('reads one work order through the rollup function and keeps a refusal code', async () => {
    h.result.value = { data: wire, error: null };
    await getWorkOrderCategoryRollup('w1');
    expect(h.rpc).toHaveBeenCalledWith('work_order_cost_category_rollup', { p_work_order_id: 'w1' });
    h.result.value = { data: null, error: { message: 'not authorized', code: '42501' } };
    await expect(getWorkOrderCategoryRollup('w1')).rejects.toMatchObject({ code: '42501' });
  });
});

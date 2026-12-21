import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppError } from '@/src/lib/appError';

/**
 * MP3.12 plan partition (migration 3040) — the plan read/write client carries a plan figure's cost category.
 *
 * The whole-order `direct_budget` figure is the total. A `direct_budget` figure that names a cost category is a
 * portion of it. The client reads `category_id` with every plan figure and sends it with a change that addresses a
 * portion. A change without a category keeps the wire shape it had before 3040, so the shipped callers are untouched.
 * A blank category never stands for "no category" on a write: that would address the whole-order total instead.
 */
const h = vi.hoisted(() => {
  const queue: Array<{ data: unknown; error: unknown }> = [];
  const calls = { from: [] as string[], rpc: [] as Array<[string, unknown]>, select: [] as unknown[] };
  const next = () => queue.shift() ?? { data: [], error: null };
  const builder: Record<string, unknown> = {};
  const chain = (name?: keyof typeof calls) => (...a: unknown[]) => { if (name) (calls[name] as unknown[]).push(a.length === 1 ? a[0] : a); return builder; };
  for (const k of ['order', 'limit', 'eq', 'range'] as const) builder[k] = chain();
  builder.select = chain('select');
  builder.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(next()).then(resolve, reject);
  const from = vi.fn((t: string) => { calls.from.push(t); return builder; });
  const rpc = vi.fn((n: string, a?: unknown) => { calls.rpc.push([n, a]); return builder; });
  return { from, rpc, calls, queue };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc } }));
vi.mock('@/src/lib/db/workOrders', () => ({
  listProjectWorkOrders: vi.fn(async () => [{ id: 'A', wo_number: 'WO-1', title: 'One', status: 'Issued', currency: 'IDR' }]),
}));
vi.mock('@/src/lib/db/revenue', () => ({
  parseProjectFinances: (data: unknown) => data,
  getProjectFinances: vi.fn(async () => null),
}));
vi.mock('@/src/lib/db/workOrderBilling', () => ({
  WORK_ORDER_BILLING_ROW_LIMIT: 2000,
  listWorkOrderBilling: vi.fn(async () => []),
}));

import * as dal from './workOrderFinance';
import { workOrderFinanceRepository } from '@/src/lib/repositories/workOrderFinance';
import { workOrderSectionRepository } from '@/src/lib/repositories/workOrderSections';
import { rollupProject, wholeOrderPlanFigures, type PlanLine } from '@/src/lib/workOrderPlanVsActual';

const TOTAL = 'total-row';
const PORTION = 'portion-row';
const CATEGORY = '3f6e3f2e-0d0b-4c8f-9f6a-6b5d4c3b2a10';

/** A plan figure as the project's read returns it (`value::text`). */
const planRow = (extra: Record<string, unknown>) => ({
  id: 'line', work_order_id: 'A', section_id: null, discipline_id: null, category_id: null,
  kind: 'direct_budget', value: '0.00', note: null, ...extra,
});

/** The same figure without `category_id`: what a read that does not select the column returns. */
function withoutCategory(): Record<string, unknown> {
  const row: Record<string, unknown> = planRow({});
  delete row.category_id;
  return row;
}

beforeEach(() => {
  h.from.mockClear(); h.rpc.mockClear(); h.queue.length = 0;
  for (const v of Object.values(h.calls)) (v as unknown[]).length = 0;
});

describe('reading a plan figure', () => {
  it('selects category_id with every plan figure of the project', async () => {
    h.queue.push({ data: [planRow({ id: TOTAL, value: '1000.00' })], error: null });
    await dal.listProjectPlanLines('p1');
    expect(h.calls.select).toContain('id, work_order_id, section_id, discipline_id, category_id, kind, value::text, note');
  });

  it('keeps the category of a portion and leaves the whole-order total without one', async () => {
    h.queue.push({ data: [planRow({ id: TOTAL, value: '1000.00' }), planRow({ id: PORTION, value: '600.00', category_id: CATEGORY })], error: null });
    const plans = await dal.listProjectPlanLines('p1');
    expect(plans.map((line) => [line.id, line.value])).toEqual([[TOTAL, '1000.00'], [PORTION, '600.00']]);
    expect(plans[0].categoryId).toBeUndefined();
    expect(plans[1].categoryId).toBe(CATEGORY);
  });

  it('reads a figure from the project panels bundle field by field, with and without the column', () => {
    // The bundle selects its own columns; a figure it returns without category_id is the whole-order one.
    expect(dal.planRowFromWire(withoutCategory()).category_id).toBeNull();
    expect(dal.planRowFromWire(planRow({ category_id: CATEGORY })).category_id).toBe(CATEGORY);
    expect(dal.parsePlanRows([dal.planRowFromWire(planRow({ category_id: CATEGORY }))])[0].categoryId).toBe(CATEGORY);
    expect(dal.parsePlanRows([dal.planRowFromWire(withoutCategory())])[0].categoryId).toBeUndefined();
  });

  it('a malformed category_id is an error naming the field, never a figure that silently lost its category', () => {
    expect(() => dal.planRowFromWire(planRow({ category_id: 42 }))).toThrowError(AppError);
    expect(() => dal.planRowFromWire(planRow({ category_id: 42 }))).toThrowError(/planLine\.category_id/);
    for (const malformed of [{ id: CATEGORY }, true, '']) {
      expect(() => dal.parsePlanRows([planRow({ category_id: malformed }) as unknown as dal.PlanRow])).toThrowError(/category_id/);
    }
  });

  it('the repository hands the category to the page with the rest of the project figures', async () => {
    h.queue.push({ data: [], error: null });   // money read (empty: not restricted)
    h.queue.push({ data: [planRow({ id: PORTION, value: '600.00', category_id: CATEGORY })], error: null });   // plan lines
    h.queue.push({ data: [], error: null });   // split
    const result = await workOrderFinanceRepository.projectPlanVsActual('p1');
    expect(result.plans.map((line) => [line.id, line.categoryId])).toEqual([[PORTION, CATEGORY]]);
  });
});

describe('saving a plan form', () => {
  it('a change without a category keeps the wire shape it had before 3040', async () => {
    await dal.setWorkOrderPlan('p1', 'A', [{ kind: 'direct_budget', value: '1000.00', note: null }]);
    expect(h.calls.rpc).toEqual([['set_work_order_plan', { p_project_id: 'p1', p_work_order_id: 'A',
      p_changes: [{ kind: 'direct_budget', value: '1000.00', note: null }] }]]);
  });

  it('a change that addresses a portion sends its category_id', async () => {
    await dal.setWorkOrderPlan('p1', 'A', [
      { kind: 'direct_budget', value: '1000.00', note: null },
      { kind: 'direct_budget', value: '600.00', note: 'Concrete works', categoryId: CATEGORY },
    ]);
    expect(h.calls.rpc[0]?.[1]).toEqual({ p_project_id: 'p1', p_work_order_id: 'A', p_changes: [
      { kind: 'direct_budget', value: '1000.00', note: null },
      { kind: 'direct_budget', value: '600.00', note: 'Concrete works', category_id: CATEGORY },
    ] });
  });

  it('removing a portion names the category: a null value alone would remove the whole-order total', async () => {
    await dal.setWorkOrderPlan('p1', 'A', [{ kind: 'direct_budget', value: null, note: null, categoryId: CATEGORY }]);
    expect(h.calls.rpc[0]?.[1]).toEqual({ p_project_id: 'p1', p_work_order_id: 'A',
      p_changes: [{ kind: 'direct_budget', value: null, note: null, category_id: CATEGORY }] });
  });

  it('a blank category is refused before any request: it would otherwise address the whole-order total', async () => {
    await expect(dal.setWorkOrderPlan('p1', 'A', [{ kind: 'direct_budget', value: '900.00', note: null, categoryId: '' }]))
      .rejects.toMatchObject({ code: '22023' });
    await expect(dal.setWorkOrderPlan('p1', 'A', [{ kind: 'direct_budget', value: '900.00', note: null, categoryId: 42 as unknown as string }]))
      .rejects.toBeInstanceOf(AppError);
    expect(h.calls.rpc).toEqual([]);
  });

  it('the repositories pass a portion through to the one transactional form RPC', async () => {
    const changes = [{ kind: 'direct_budget' as const, value: '600.00', note: null, categoryId: CATEGORY }];
    await workOrderFinanceRepository.setPlan('p1', 'A', changes);
    await workOrderSectionRepository.setPlan('p1', 'A', changes);
    const args = { p_project_id: 'p1', p_work_order_id: 'A', p_changes: [{ kind: 'direct_budget', value: '600.00', note: null, category_id: CATEGORY }] };
    expect(h.calls.rpc).toEqual([['set_work_order_plan', args], ['set_work_order_plan', args]]);
  });

  it('a refused form keeps its database code, so the page can name the reason', async () => {
    h.queue.push({ data: null, error: { message: 'WPVA_PLAN_PORTIONS: the category portions exceed the direct budget; lower them first', code: '23514' } });
    const err = await workOrderFinanceRepository.setPlan('p1', 'A', [{ kind: 'direct_budget', value: '900.00', note: null, categoryId: CATEGORY }]).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('23514');
  });
});

describe('summing the direct budget (security review: a portion is never added to the total)', () => {
  const order = { id: 'A', woNumber: 'WO-1', title: 'One', status: 'Issued' as const, currency: 'IDR', revenue: '0.00', revenueComplete: true };
  const rollup = (plans: PlanLine[]) => rollupProject({ workOrders: [order], lines: [], plans, split: null, restricted: false });

  it('the work order direct budget is the total, not the total plus its portions', () => {
    const plans = dal.parsePlanRows([planRow({ id: TOTAL, value: '1000.00' }), planRow({ id: PORTION, value: '600.00', category_id: CATEGORY })]);
    const r = rollup(plans);
    expect(r.workOrders[0].plan.direct_budget).toBe('1000.00');
    expect(r.totals.find((t) => t.currency === 'IDR')?.planDirect).toBe('1000.00');
  });

  it('the panels bundle and the management pack rows carry the category, so the same roll-up counts the total once', () => {
    const plans = dal.parsePlanRows([
      dal.planRowFromWire(planRow({ id: TOTAL, value: '550.00' })),
      dal.planRowFromWire(planRow({ id: PORTION, value: '300.00', category_id: CATEGORY })),
    ]);
    expect(rollup(plans).workOrders[0].plan.direct_budget).toBe('550.00');
  });

  it('portions alone are no direct budget figure: the total is unknown, never their sum', () => {
    const plans = dal.parsePlanRows([planRow({ id: PORTION, value: '300.00', category_id: CATEGORY })]);
    expect(rollup(plans).workOrders[0].plan.direct_budget).toBeNull();
  });

  it('the plan form edits the whole-order figures only: never a portion, a section figure or a discipline figure', () => {
    const plans = dal.parsePlanRows([
      planRow({ id: TOTAL, value: '1000.00' }),
      planRow({ id: PORTION, value: '600.00', category_id: CATEGORY }),
      planRow({ id: 'section-row', value: '10.00', section_id: 'S' }),
      planRow({ id: 'discipline-row', value: '20.00', discipline_id: 'D' }),
      planRow({ id: 'other-order', work_order_id: 'B', value: '30.00' }),
    ]);
    expect(wholeOrderPlanFigures(plans, 'A').map((p) => p.id)).toEqual([TOTAL]);
  });
});

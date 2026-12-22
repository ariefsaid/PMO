import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';
import { fetchAllRowsByKeyset } from '@/src/lib/pagedRead';
import { wireValidator } from '@/src/lib/wireDoc';
import type { Tables } from '@/src/lib/supabase/database.types';

/**
 * MP3.12 (migration 3043): the organisation's cost types mapped to its work-order cost categories, and one work
 * order's direct cost rolled up per category.
 *
 *   • A cost type is a budget category or a labour class. Each map row says: from `effective_from` this cost type
 *     belongs to `category_id` (null = no category). The first mapping of a cost type starts at '-infinity' (from the
 *     start); every later change starts today or later, so a past cost keeps its category (owner ruling 6).
 *   • `getWorkOrderCategoryRollup` is the database's own classification (`work_order_cost_category_rollup`). The
 *     screen never classifies a cost itself. A refused read keeps its Postgres code.
 *
 * org_id is never sent: RLS and the RPCs scope everything to the caller's organisation.
 */

export type WorkOrderCostCategoryMap = Tables<'work_order_cost_category_maps'>;

/** The start of a first mapping: it applies to every cost, whatever its date. */
export const FROM_THE_START = '-infinity';

/** One cost type: exactly one of the two is set. */
export type CostType = { budgetCategory: string; labourClassId?: null } | { budgetCategory?: null; labourClassId: string };

export const costTypeKey = (type: CostType): string =>
  type.labourClassId ? `class:${type.labourClassId}` : `budget:${type.budgetCategory}`;

const MAP_COLUMNS = 'id, org_id, budget_category, labour_class_id, category_id, effective_from, created_by, created_at, updated_at';

function isMapRow(value: unknown): value is WorkOrderCostCategoryMap {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string' && row.id !== ''
    && (row.budget_category === null || typeof row.budget_category === 'string')
    && (row.labour_class_id === null || typeof row.labour_class_id === 'string')
    && (row.budget_category === null) !== (row.labour_class_id === null)
    && (row.category_id === null || typeof row.category_id === 'string')
    && typeof row.effective_from === 'string' && row.effective_from !== '';
}

function requireMapRow(data: unknown): WorkOrderCostCategoryMap {
  if (!isMapRow(data)) throw new AppError('the server returned an invalid cost category mapping', 'malformed-response');
  return data;
}

/** Every dated map row of the caller's organisation. */
export async function listWorkOrderCostCategoryMaps(): Promise<WorkOrderCostCategoryMap[]> {
  const rows = await fetchAllRowsByKeyset<WorkOrderCostCategoryMap>(async (afterId, limit) => {
    let q = supabase.from('work_order_cost_category_maps').select(MAP_COLUMNS).order('id', { ascending: true });
    if (afterId !== null) q = q.gt('id', afterId);
    const { data, error } = await q.limit(limit);
    return { data, error };
  });
  return rows.map(requireMapRow);
}

/**
 * Admin only. Maps one cost type to a category (or to none) from `effectiveFrom`; null means from the start for the
 * first mapping, else today. The database refuses a date before today (`22023`).
 */
export async function setWorkOrderCostCategoryMap(type: CostType, categoryId: string | null, effectiveFrom: string | null): Promise<WorkOrderCostCategoryMap> {
  const budget = type.budgetCategory ?? null;
  const labour = type.labourClassId ?? null;
  if ((budget === null) === (labour === null)) throw new AppError('name one cost type', '22023');
  const { data, error } = await supabase.rpc('set_work_order_cost_category_map', {
    p_budget_category: budget as string,
    p_labour_class_id: labour as string,
    p_category_id: categoryId as string,
    ...(effectiveFrom ? { p_effective_from: effectiveFrom } : {}),
  });
  if (error) throw toAppError(error);
  return requireMapRow(data);
}

/** The category in force for one cost type on `day` (YYYY-MM-DD), and the row that set it; null when none. */
export function mappingInForce(rows: readonly WorkOrderCostCategoryMap[], type: CostType, day: string): WorkOrderCostCategoryMap | null {
  const key = costTypeKey(type);
  const own = rows
    .filter((r) => costTypeKey(r.labour_class_id ? { labourClassId: r.labour_class_id } : { budgetCategory: r.budget_category as string }) === key)
    .filter((r) => r.effective_from === FROM_THE_START || r.effective_from <= day)
    .sort((a, b) => (a.effective_from === FROM_THE_START ? -1 : b.effective_from === FROM_THE_START ? 1 : a.effective_from.localeCompare(b.effective_from)));
  return own.length ? own[own.length - 1] : null;
}

/** The next change after `day` for one cost type, if one is planned. */
export function nextMappingChange(rows: readonly WorkOrderCostCategoryMap[], type: CostType, day: string): WorkOrderCostCategoryMap | null {
  const key = costTypeKey(type);
  return rows
    .filter((r) => costTypeKey(r.labour_class_id ? { labourClassId: r.labour_class_id } : { budgetCategory: r.budget_category as string }) === key)
    .filter((r) => r.effective_from !== FROM_THE_START && r.effective_from > day)
    .sort((a, b) => a.effective_from.localeCompare(b.effective_from))[0] ?? null;
}

// ── the rollup ───────────────────────────────────────────────────────────────────────────────────

export interface WorkOrderCategoryRollupCategory {
  id: string; code: string; name: string; archived: boolean;
  /** The category's plan portion, or null when it has none. */
  plan: string | null;
  /** Null when a cost in it has no readable amount; '0.00' when a planned category has no cost yet. */
  actual: string | null;
}

export interface WorkOrderCategoryRollup {
  workOrderId: string;
  currency: string;
  categories: WorkOrderCategoryRollupCategory[];
  /** Present only when a counted cost has no category; `actual` null when one has no readable amount. */
  uncategorised: { actual: string | null } | null;
  /** Present only when the whole-order direct budget is not fully split. */
  unallocated: { plan: string } | null;
  /** The category of each costed record, for the drill-down. */
  lines: Array<{ source: string; recordId: string; categoryId: string }>;
}

const v = wireValidator('Work-order category rollup', 'malformed-response');
const moneyOrNull = (value: unknown, field: string) => (value === null || value === undefined ? null : v.money(v.str(value, field), field));
const obj = (value: unknown, field: string): Record<string, unknown> => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new AppError(`Work-order category rollup: ${field}`, 'malformed-response');
  return value as Record<string, unknown>;
};
const list = (value: unknown, field: string): unknown[] => {
  if (!Array.isArray(value)) throw new AppError(`Work-order category rollup: ${field}`, 'malformed-response');
  return value;
};

export function parseWorkOrderCategoryRollup(data: unknown): WorkOrderCategoryRollup {
  const r = obj(data, 'rollup');
  const unc = r.uncategorised === null || r.uncategorised === undefined ? null : obj(r.uncategorised, 'uncategorised');
  const una = r.unallocated === null || r.unallocated === undefined ? null : obj(r.unallocated, 'unallocated');
  return {
    workOrderId: v.str(r.work_order_id, 'work_order_id'),
    currency: v.str(r.currency, 'currency'),
    categories: list(r.categories, 'categories').map((item) => {
      const c = obj(item, 'category');
      if (typeof c.archived !== 'boolean') throw new AppError('Work-order category rollup: category.archived', 'malformed-response');
      return {
        id: v.str(c.id, 'category.id'), code: v.str(c.code, 'category.code'), name: v.str(c.name, 'category.name'), archived: c.archived,
        plan: moneyOrNull(c.plan, 'category.plan'), actual: moneyOrNull(c.actual, 'category.actual'),
      };
    }),
    uncategorised: unc ? { actual: moneyOrNull(unc.actual, 'uncategorised.actual') } : null,
    unallocated: una ? { plan: v.money(v.str(una.plan, 'unallocated.plan'), 'unallocated.plan') } : null,
    lines: list(r.lines, 'lines').map((item) => {
      const l = obj(item, 'line');
      return { source: v.str(l.source, 'line.source'), recordId: v.str(l.record_id, 'line.record_id'), categoryId: v.str(l.category_id, 'line.category_id') };
    }),
  };
}

export async function getWorkOrderCategoryRollup(workOrderId: string): Promise<WorkOrderCategoryRollup> {
  const { data, error } = await supabase.rpc('work_order_cost_category_rollup', { p_work_order_id: workOrderId });
  if (error) throw toAppError(error);
  return parseWorkOrderCategoryRollup(data);
}

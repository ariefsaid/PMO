import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { wireValidator } from '@/src/lib/wireDoc';
import { isLabourSource, type CostAmountLine, type CostReason, type FinanceCostSource, type PlanKind, type PlanLine, type SplitPercent } from '@/src/lib/workOrderPlanVsActual';

/**
 * Plan versus actual per work order (#2519, migrations 0997–0999). Data access only — every figure is derived in
 * `src/lib/workOrderPlanVsActual.ts`.
 *
 *   • `listProjectCostAmounts` — the ONE money read (`work_order_cost_amounts`, definer, role-gated): every cost record
 *     of the project with its amount and the reason it is or is not summed. A role that cannot read work-order money
 *     is refused (42501); the repository turns that into "restricted", never into zero.
 *   • plan figures — `work_order_plan_lines` and one transactional form RPC (RLS: Admin, Executive, Finance, Project Manager).
 *     A whole-order direct-budget figure that names a cost category (`category_id`, migration 3040) is a portion of the total.
 *   • the custom shared-cost split — read from `project_shared_cost_splits`, written only through its two RPCs.
 *
 * org_id is never sent: RLS, the column default and the RPCs scope everything to the caller's org.
 */

export interface DashboardWorkOrderCost {
  workOrderId: string;
  currency: string;
  direct: string | null;
  plan: string | null;
}

/** `null` asks for every work order the reader's row access shows (migration 2874), so a board need not wait for its list. */
export async function getDashboardWorkOrderCosts(projectIds: readonly string[] | null): Promise<DashboardWorkOrderCost[]> {
  // The generated Args type has no nullable form for an array argument; the function takes null (2874).
  const { data, error } = await supabase.rpc('work_order_dashboard_costs', { p_project_ids: (projectIds ? [...projectIds] : null) as string[] });
  if (error) throw toAppError(error);
  return data as unknown as DashboardWorkOrderCost[];
}

const v = wireValidator('Work-order cost read', 'malformed-response');
const SOURCES: readonly FinanceCostSource[] = ['purchase_request', 'purchase_order', 'goods_receipt', 'vendor_bill', 'timesheet_entry', 'stock_document', 'equipment_usage', 'expense_claim', 'attendance_day', 'headcount_day', 'project_actuals', 'purchase_balance', 'other_revenue'];
const REASONS: readonly CostReason[] = ['counted', 'commitment', 'stocked', 'transfer', 'no-rate', 'not-posted', 'unassigned', 'split-when-custom', 'outside-basis', 'unresolved-direct', 'other-revenue', 'hours-only', 'counted-with-purchase'];
const KINDS: readonly PlanKind[] = ['direct_budget', 'indirect_budget', 'equipment_hours', 'crew_hours'];

/** One cost record as `work_order_cost_amounts` returns it. `record_id` is null on a Project Manager's aggregated labour row. */
export interface CostAmountRow {
  source: string; record_id: string | null; project_id: string | null; work_order_id: string | null; discipline_id: string | null;
  occurred_on: string | null; reference: string | null; currency: string | null; amount: string | null; reason: string;
  quantity: number | string | null; quantity_unit: string | null; person_id: string | null; labour_class_id?: string | null;
  /** True on labour worked before the start date of labour in project cost; absent on a read from before that setting. */
  before_start?: boolean;
}

/**
 * One cost row as the panels bundle returns it (`to_jsonb(record)`): the same columns, validated field by field, so a
 * renamed RPC column fails at the parser instead of becoming an `undefined` figure. `quantity` is a JSON number on this
 * wire and a decimal string on the RPC's, which is why the row type allows both.
 */
export function costAmountRowFromWire(row: Record<string, unknown>): CostAmountRow {
  return {
    source: v.str(row.source, 'costAmount.source'),
    record_id: v.strOrNull(row.record_id, 'costAmount.record_id'),
    project_id: v.strOrNull(row.project_id, 'costAmount.project_id'),
    work_order_id: v.strOrNull(row.work_order_id, 'costAmount.work_order_id'),
    discipline_id: v.strOrNull(row.discipline_id, 'costAmount.discipline_id'),
    occurred_on: v.strOrNull(row.occurred_on, 'costAmount.occurred_on'),
    reference: v.strOrNull(row.reference, 'costAmount.reference'),
    currency: v.strOrNull(row.currency, 'costAmount.currency'),
    amount: v.strOrNull(row.amount, 'costAmount.amount'),
    reason: v.str(row.reason, 'costAmount.reason'),
    quantity: v.numOrNull(row.quantity, 'costAmount.quantity'),
    quantity_unit: v.strOrNull(row.quantity_unit, 'costAmount.quantity_unit'),
    person_id: v.strOrNull(row.person_id, 'costAmount.person_id'),
    ...(row.labour_class_id == null ? {} : { labour_class_id: v.str(row.labour_class_id, 'costAmount.labour_class_id') }),
    ...(row.before_start == null ? {} : { before_start: v.bool(row.before_start, 'costAmount.before_start') }),
  };
}

/** Every cost record of one project with what it costs. A malformed row is an error, never a plausible figure. */
export async function listProjectCostAmountRows(projectId: string): Promise<CostAmountRow[]> {
  return fetchAllPages<CostAmountRow>((from, to) =>
    supabase.rpc('work_order_cost_amounts', { p_project_id: projectId })
      .order('record_id', { ascending: true }).order('source', { ascending: true })
      // A grouped labour row has no record id: these columns name one group, so two pages never repeat or skip it.
      .order('work_order_id').order('discipline_id').order('labour_class_id').order('reason').order('quantity_unit')
      // Labour before and after the start date is two groups with the same names.
      .order('before_start').range(from, to));
}

/** The part of a paid claim that a counted purchase carries, as exact text. Project cost leaves it out of Spent (migration 3310). */
export interface CarriedClaimAmount { claim_id: string; amount: string }

/** Per claim of one project, the part that Spent leaves out. Only claims the caller can read come back. A caller without the project finances right is refused (42501). */
export async function listCarriedClaimAmounts(projectId: string): Promise<CarriedClaimAmount[]> {
  const rows = await fetchAllPages<CarriedClaimAmount>((from, to) =>
    supabase.rpc('project_claim_carried_amounts', { p_project: projectId }).order('claim_id', { ascending: true }).range(from, to));
  return rows.map((row) => ({ claim_id: v.str(row.claim_id, 'carried.claim_id'), amount: v.money(String(row.amount), 'carried.amount') }));
}

export async function listProjectCostAmounts(projectId: string): Promise<CostAmountLine[]> {
  return parseCostAmountRows(await listProjectCostAmountRows(projectId));
}

export function parseCostAmountRows(rows: CostAmountRow[]): CostAmountLine[] {
  return rows.map((r) => {
    const source = v.oneOf(r.source, SOURCES, 'source');
    const reason = v.oneOf(r.reason, REASONS, 'reason');
    // Labour money for a Project Manager is aggregate (migrations 1298, 1721, 1722, 1933): timesheet money one row per work order,
    // discipline and, on an older read, class; class-priced money (attendance, head count) one row per work order and discipline with
    // no class and no quantity. No record id and no date either way. Every other row resolves to its record.
    const aggregatedLabour = isLabourSource(source) && r.record_id === null
      // 2909: the same reader's crew hours, one row per source and work order, carry no money.
      && (reason === 'counted' || (reason === 'hours-only' && r.amount === null));
    if (!aggregatedLabour) v.str(r.record_id, 'record_id');
    const amount = r.amount === null ? null : v.money(String(r.amount), 'amount');
    return {
      source,
      recordId: r.record_id,
      projectId: r.project_id,
      workOrderId: r.work_order_id,
      disciplineId: r.discipline_id,
      occurredOn: r.occurred_on,
      reference: r.reference,
      currency: r.currency,
      amount,
      reason,
      quantity: v.numOrNull(r.quantity, 'quantity'),
      quantityUnit: r.quantity_unit,
      personId: r.person_id,
      ...(r.labour_class_id ? { labourClassId: r.labour_class_id } : {}),
      ...(r.before_start ? { beforeStart: true } : {}),
    };
  });
}

/**
 * One plan figure as the project's read selects it (`value::text`). `category_id` (migration 3040) is optional
 * because the project panels bundle selects its own columns and does not carry it yet.
 */
export interface PlanRow {
  id: string; work_order_id: string; section_id: string | null; discipline_id: string | null; category_id?: string | null;
  kind: string; value: string; note: string | null;
}

/** One plan row as the panels bundle returns it: the same columns, validated field by field. */
export function planRowFromWire(row: Record<string, unknown>): PlanRow {
  return {
    id: v.str(row.id, 'planLine.id'),
    work_order_id: v.str(row.work_order_id, 'planLine.work_order_id'),
    section_id: v.strOrNull(row.section_id, 'planLine.section_id'),
    discipline_id: v.strOrNull(row.discipline_id, 'planLine.discipline_id'),
    category_id: v.nonEmptyStrOrNull(row.category_id, 'planLine.category_id'),
    kind: v.str(row.kind, 'planLine.kind'),
    value: v.decimal(row.value, 'planLine.value'),
    note: v.strOrNull(row.note, 'planLine.note'),
  };
}

/** The project's plan figures (money as exact scale-two text, hours as a decimal string). */
export async function listProjectPlanLines(projectId: string): Promise<PlanLine[]> {
  const rows = await fetchAllPages<PlanRow>((from, to) =>
    supabase.from('work_order_plan_lines').select('id, work_order_id, section_id, discipline_id, category_id, kind, value::text, note')
      .eq('project_id', projectId).order('id', { ascending: true }).range(from, to));
  return parsePlanRows(rows);
}

export function parsePlanRows(rows: PlanRow[]): PlanLine[] {
  return rows.map((r) => {
    const kind = v.oneOf(r.kind, KINDS, 'kind');
    const value = v.money(String(r.value), 'value');
    // 3040: only a portion of the whole-order direct budget carries a category. A read that does not select the
    // column returns the figure without it, which is the same as null.
    const categoryId = v.nonEmptyStrOrNull(r.category_id, 'category_id');
    return {
      id: r.id, workOrderId: r.work_order_id, sectionId: r.section_id, disciplineId: r.discipline_id, kind, value, note: r.note,
      ...(categoryId ? { categoryId } : {}),
    };
  });
}

/**
 * `sectionId` names a section of the work order (#2576); absent/null addresses the unsectioned figure.
 * `categoryId` (3040) addresses a portion of the whole-order direct budget; absent/null addresses the figure that
 * has no category, which for `direct_budget` is the whole-order total itself.
 */
export interface PlanChange { kind: PlanKind; value: string | null; note: string | null; sectionId?: string | null; categoryId?: string | null }

/** The `category_id` a change sends, or undefined when it addresses the figure that has no category. */
function categoryArg(item: PlanChange): string | undefined {
  if (item.categoryId === undefined || item.categoryId === null) return undefined;
  // A blank id is refused here: sent as "no category" it would address the whole-order total instead of a portion.
  if (typeof item.categoryId !== 'string' || item.categoryId.trim() === '') {
    throw new AppError('a plan portion needs the id of its cost category', '22023');
  }
  return item.categoryId;
}

/** The complete form is saved by one database transaction. */
export async function setWorkOrderPlan(projectId: string, workOrderId: string, changes: readonly PlanChange[]): Promise<void> {
  const { error } = await supabase.rpc('set_work_order_plan', {
    p_project_id: projectId, p_work_order_id: workOrderId,
    p_changes: changes.map((item) => {
      const categoryId = categoryArg(item);
      return { kind: item.kind, value: item.value, note: item.note,
        ...(item.sectionId ? { section_id: item.sectionId } : {}), ...(categoryId ? { category_id: categoryId } : {}) };
    }),
  });
  if (error) throw toAppError(error);
}

/** The saved custom split, or null when the project uses the default. */
export async function getSharedSplit(projectId: string): Promise<SplitPercent[] | null> {
  const rows = await fetchAllPages<SplitRow>((from, to) =>
    supabase.from('project_shared_cost_splits').select('work_order_id, percent').eq('project_id', projectId)
      .order('work_order_id', { ascending: true }).range(from, to));
  return parseSplitRows(rows);
}

/** One shared-cost split row as the project's read selects it. */
export interface SplitRow { work_order_id: string; percent: number | string }

/** One split row as the panels bundle returns it: the same columns, validated field by field. */
export function splitRowFromWire(row: Record<string, unknown>): SplitRow {
  return { work_order_id: v.str(row.work_order_id, 'sharedSplit.work_order_id'), percent: v.num(row.percent, 'sharedSplit.percent') };
}

export function parseSplitRows(rows: SplitRow[]): SplitPercent[] | null {
  if (rows.length === 0) return null;
  return rows.map((r) => {
    const p = v.num(r.percent, 'percent');
    return { workOrderId: r.work_order_id, percent: String(Number(p.toFixed(4))) };
  });
}

/** `opened` = the saved split the form started from (none = []): the database refuses an older copy (SAV_CHANGED, #3798). */
export async function setSharedSplit(projectId: string, split: readonly SplitPercent[], opened?: readonly SplitPercent[]): Promise<number> {
  const { data, error } = await supabase.rpc('set_shared_cost_split', {
    p_project_id: projectId,
    p_split: split.map((s) => ({ work_order_id: s.workOrderId, percent: s.percent })),
    ...(opened ? { p_expected_split: opened.map((s) => ({ work_order_id: s.workOrderId, percent: s.percent })) } : {}),
  });
  if (error) throw toAppError(error);
  return Number(data ?? 0);
}

export async function clearSharedSplit(projectId: string): Promise<number> {
  const { data, error } = await supabase.rpc('clear_shared_cost_split', { p_project_id: projectId });
  if (error) throw toAppError(error);
  return Number(data ?? 0);
}

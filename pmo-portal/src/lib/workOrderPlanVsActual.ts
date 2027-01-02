import { deriveMargin, moneyText, moneyUnits, type ExactMoney, type Margin } from './projectFinances';
import type { CostSource } from './db/workOrderCosts';

/**
 * Plan versus actual and profit per work order (#2519, spec docs/specs/work-order-plan-vs-actual.spec.md).
 *
 * Pure: no I/O. Every money figure on the plan-vs-actual screens flows through `rollupProject`, so the Layer-1
 * tests bind to the same code the screens render. Money is integer cents (bigint) end to end; amounts arrive as
 * exact scale-two strings from `work_order_cost_amounts` (migration 0999).
 *
 * The rules that keep every cost counted exactly once (FR-WPVA-032):
 *   • `counted`, `unassigned`, and `split-when-custom` lines carry project actuals; other rows give context only;
 *   • a counted line naming a work order is that work order's direct cost; one naming none is shared cost;
 *   • shared cost is allocated, or else stays "Not assigned" — never both, never dropped.
 * Margin delegates to `deriveMargin` (FR-GM-001: one margin formula).
 */

/** `headcount_day`: an approved daily head count of people with no name on the roster (1722), priced by class. */
export type FinanceCostSource = CostSource | 'headcount_day' | 'project_actuals' | 'purchase_balance' | 'other_revenue';
export type CostReason = 'counted' | 'commitment' | 'stocked' | 'transfer' | 'no-rate' | 'not-posted' | 'unassigned' | 'split-when-custom' | 'outside-basis' | 'unresolved-direct' | 'other-revenue'
  // 3309: an expense claim that adds nothing, because the purchase that its lines name carries the spending.
  | 'counted-with-purchase'
  // 2909: a masked reader's crew hours on class-priced labour, per source and work order, with no money (never cost).
  | 'hours-only';
export type PlanKind = 'direct_budget' | 'indirect_budget' | 'equipment_hours' | 'crew_hours';
export const PLAN_KINDS: readonly PlanKind[] = ['direct_budget', 'indirect_budget', 'equipment_hours', 'crew_hours'];
export const MONEY_PLAN_KINDS: readonly PlanKind[] = ['direct_budget', 'indirect_budget'];

/** One cost record with what it costs (null when not money, or when the amount cannot be read). */
export interface CostAmountLine {
  source: FinanceCostSource;
  /** Null only on a Project Manager's aggregated labour money row (one row per work order, discipline and class). */
  recordId: string | null;
  projectId: string | null;
  workOrderId: string | null;
  disciplineId: string | null;
  occurredOn: string | null;
  reference: string | null;
  currency: string | null;
  amount: ExactMoney | null;
  reason: CostReason;
  quantity: number | null;
  quantityUnit: string | null;
  /** Labour lines only: whose hours they are — a login for a timesheet line, a person-register id for an attendance day
   *  (crew size is a count of distinct people). */
  personId: string | null;
  /** #2670: the labour class of a priced timesheet line or attendance day (null/absent for every other line). */
  labourClassId?: string | null;
  /** Labour worked before the start date of labour in project cost: hours as always, never project cost. */
  beforeStart?: boolean;
  /** MP3.12: trusted org-owned work-order cost category UUID from the read; null/absent means unclassified. */
  categoryId?: string | null;
}

/** Stable identity for a cost line in explicit trusted category associations. */
export function costLineKey(line: Pick<CostAmountLine, 'source' | 'recordId' | 'workOrderId' | 'disciplineId' | 'occurredOn' | 'reference' | 'labourClassId' | 'beforeStart'>): string {
  return JSON.stringify([line.source, line.recordId, line.workOrderId, line.disciplineId, line.labourClassId ?? null, line.occurredOn, line.reference, ...(line.beforeStart ? ['before-start'] : [])]);
}

/** One organisation-owned work-order cost category from the authoritative grouped read. */
export interface WorkOrderCategoryGroup {
  /** Stable organisation category UUID (never a source type or display name). */
  categoryId: string;
  /** Display name in the organisation's own vocabulary. */
  name: string;
  /** Known direct plan allocated to this category, exact scale-two money in the work order currency; null = unknown/no plan. */
  plan: ExactMoney | null;
  /** Known direct actual for this category, exact scale-two money in the work order currency; null = unknown. */
  actual: ExactMoney | null;
}

/** Authoritative per-work-order grouped classification supplied by the project single read. */
export interface WorkOrderCategoryGrouping {
  workOrderId: string;
  /** The grouping applies only when this equals the work order's currency. */
  currency: string;
  /** Known categories in read order: planned-only, actual-only and both are allowed. */
  categories: readonly WorkOrderCategoryGroup[];
  /** Trusted line-to-category associations keyed by `costLineKey`, when lines do not carry `categoryId`. */
  lineAssociations?: Readonly<Record<string, string | null>>;
  /** Explicit known unclassified direct actual for the work order currency; omitted = sum of unassociated direct lines. */
  unclassifiedActual?: ExactMoney | null;
}

export const UNCLASSIFIED_CATEGORY_ID = 'unclassified';
/** MP3.12 ruling 9: the part of the whole-order direct budget no category portion names. */
export const UNALLOCATED_CATEGORY_ID = 'unallocated';

/** One breakdown row: legacy source category, organisation category UUID, or the unclassified actuals row. */
export interface CategoryBreakdownRow {
  id: string;
  /** Organisation display name for configured categories; absent falls back to legacy source labels. */
  name?: string | null;
  /** Known direct plan (category rows only) or null when no plan is known. */
  plan: ExactMoney | null;
  /** Known direct actual or null when unknown. */
  actual: ExactMoney | null;
  /** Defaults to legacy `source` for existing source-keyed callers. `unallocated` is plan only (ruling 9). */
  kind?: 'source' | 'category' | 'unclassified' | 'unallocated';
  /** A category archived after its costs or plan named it (it stays on them, ruling 6). */
  archived?: boolean;
}

export interface WorkOrderCategoryBreakdown {
  /** Configured category rows, followed by unclassified actuals when present. */
  rows: CategoryBreakdownRow[];
  /** Normalised effective category UUID (or null) keyed by `costLineKey` for every work order line. */
  lineCategoryIds: Readonly<Record<string, string | null>>;
}

/** #2670: priced labour of one work order for one class, in the work order's currency. */
/** One class's priced labour; `classId` null = class-priced money a Project Manager reads without class or hours (1933). */
export interface LabourFigure { classId: string | null; hours: number | null; amount: ExactMoney; /** The group without a class also holds timesheets, not crew and head count alone. */ withTimesheets?: true }

export interface PvaWorkOrder {
  id: string;
  woNumber: string | null;
  title: string;
  status: 'Draft' | 'Issued' | 'Closed' | 'Cancelled';
  currency: string;
  /** Billed work revenue excl. tax, in `currency` (the shipped per-work-order billing derivation). */
  revenue: ExactMoney | null;
  revenueComplete: boolean;
  /** Net order value is a billing ceiling, not revenue. */
  orderValue?: ExactMoney | null;
}

export interface PlanLine {
  id: string;
  workOrderId: string;
  disciplineId: string | null;
  /** #2576: the section the figure belongs to; null/absent = the unsectioned figure. A work order's plan is the sum of all of them. */
  sectionId?: string | null;
  /**
   * MP3.12 (migration 3040): the cost category this whole-order `direct_budget` figure is a portion of. Absent or
   * null is the whole-order direct budget itself (the total), or a figure of another kind. The part of the total no
   * portion names is derived, never stored: total minus the portions.
   */
  categoryId?: string | null;
  kind: PlanKind;
  /** Money kinds: scale-two decimal in the work order's currency. Hour kinds: a decimal number of hours. */
  value: string;
  note: string | null;
}

export interface SplitPercent { workOrderId: string; percent: string }

// ── allocation ─────────────────────────────────────────────────────────────────────────────────────

/** Largest-remainder allocation in cents; ties use input order and a negative pool keeps its sign. */
export function apportion(total: bigint, weights: readonly bigint[]): bigint[] {
  if (weights.length === 0) return [];
  const nonnegative = weights.map((weight) => weight > 0n ? weight : 0n);
  const sum = nonnegative.reduce((a, b) => a + b, 0n);
  if (sum === 0n) {
    if (total !== 0n) throw new RangeError('Cannot apportion without a positive weight');
    return weights.map(() => 0n);
  }
  const magnitude = total < 0n ? -total : total;
  const shares = nonnegative.map((weight, index) => ({ index, cents: magnitude * weight / sum, remainder: magnitude * weight % sum }));
  const left = magnitude - shares.reduce((value, share) => value + share.cents, 0n);
  const ranked = [...shares].sort((a, b) => a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1);
  for (let i = 0; BigInt(i) < left; i++) ranked[i].cents += 1n;
  return shares.map((share) => total < 0n ? -share.cents : share.cents);
}

/** "0".."100" with up to 4 decimals → millionths of the whole (100% = 1 000 000). Anything else → null. */
export function parseSplitPercent(value: string): bigint | null {
  const m = /^(\d{1,3})(?:\.(\d{1,4}))?$/.exec(value.trim());
  if (!m) return null;
  const units = BigInt(m[1]) * 10000n + BigInt((m[2] ?? '').padEnd(4, '0'));
  return units > 1000000n ? null : units;
}

/** The split editor's live sum in millionths of the whole, or null while any entry is unreadable. */
export function splitSum(values: readonly string[]): bigint | null {
  let total = 0n;
  for (const v of values) {
    const p = parseSplitPercent(v);
    if (p === null) return null;
    total += p;
  }
  return total;
}

/** A plan figure as typed: blank (no figure) or a non-negative number with up to 2 decimals (FR-WPVA-002). */
export function planValueProblem(raw: string): 'format' | null {
  const v = raw.trim();
  return v === '' || /^\d{1,15}(\.\d{1,2})?$/.test(v) ? null : 'format';
}

export interface AllocationInput { workOrderId: string; woNumber: string | null; direct: bigint; cancelled: boolean }
export interface AllocationResult {
  basis: 'direct-share' | 'custom' | 'none';
  /** A saved custom split exists but no longer fits the project's work orders (or does not sum to 100). */
  stale: boolean;
  allocations: Map<string, bigint>;
  unallocated: bigint;
}

const byNumber = (a: AllocationInput, b: AllocationInput) =>
  (a.woNumber ?? '').localeCompare(b.woNumber ?? '', undefined, { numeric: true }) || a.workOrderId.localeCompare(b.workOrderId);

/** FR-WPVA-020..024: one project's shared cost over its work orders (all in one currency). */
export function allocateShared(workOrders: readonly AllocationInput[], shared: bigint, split: readonly SplitPercent[] | null): AllocationResult {
  const ordered = [...workOrders].sort(byNumber);
  const live = ordered.filter((w) => !w.cancelled);
  const allocations = new Map<string, bigint>();
  const assign = (targets: AllocationInput[], weights: bigint[]) =>
    apportion(shared, weights).forEach((amount, i) => allocations.set(targets[i].workOrderId, amount));

  let stale = false;
  if (split && split.length > 0) {
    const percents = new Map(split.map((s) => [s.workOrderId, parseSplitPercent(s.percent)]));
    const sum = [...percents.values()].reduce<bigint | null>((t, p) => (t === null || p === null ? null : t + p), 0n);
    const fits = sum === 1000000n && percents.size === live.length && live.every((w) => percents.has(w.workOrderId));
    if (fits) {
      assign(live, live.map((w) => percents.get(w.workOrderId) as bigint));
      return { basis: 'custom', stale: false, allocations, unallocated: 0n };
    }
    stale = true;
  }

  const carrying = ordered.filter((w) => w.direct > 0n);
  if (carrying.length > 0) {
    assign(carrying, carrying.map((w) => w.direct));
    return { basis: 'direct-share', stale, allocations, unallocated: 0n };
  }
  return { basis: 'none', stale, allocations, unallocated: shared };
}

// ── roll-up ────────────────────────────────────────────────────────────────────────────────────────

export interface DisciplineFigures {
  disciplineId: string | null;
  direct: ExactMoney | null;
  allocated: ExactMoney | null;
  planDirect: ExactMoney | null;
  planIndirect: ExactMoney | null;
}

export const isLabourSource = (source: FinanceCostSource): boolean => source === 'timesheet_entry' || source === 'attendance_day' || source === 'headcount_day';

export type DirectCategory = 'labour' | 'equipment' | 'material' | 'invoice' | 'claims' | 'other';
export const categoryOfSource = (source: FinanceCostSource): DirectCategory => {
  if (isLabourSource(source)) return 'labour';
  if (source === 'equipment_usage') return 'equipment';
  if (source === 'vendor_bill') return 'invoice';
  if (source === 'stock_document') return 'material';
  if (source === 'expense_claim') return 'claims';
  return 'other';
};
const categoryOf = categoryOfSource;

export interface WorkOrderFigures {
  workOrderId: string;
  currency: string;
  direct: ExactMoney | null;
  directBySource: Partial<Record<FinanceCostSource, ExactMoney>>;
  directByCategory: Partial<Record<DirectCategory, ExactMoney | null>>;
  /** Configured classification breakdown; null when no grouping was supplied for this work order or the read is restricted. */
  categoryBreakdown: WorkOrderCategoryBreakdown | null;
  otherCurrency: Array<{ currency: string; amount: ExactMoney | null }>;
  allocated: ExactMoney | null;
  disciplines: DisciplineFigures[];
  revenue: ExactMoney | null;
  directMargin: Margin;
  result: Margin;
  equipmentHours: number;
  equipmentDays: number;
  /** Hours of Approved timesheet weeks only (FR-WPVA-012); a Draft, Submitted or Rejected week is never actual. */
  crewHours: number;
  crewSize: number;
  /** Timesheet hours on weeks not yet approved (Draft, Submitted or Rejected): named apart, never counted. */
  pendingCrewHours: number;
  /** Hours on the work order with no rate set: carried as hours, never in the money. Hours before the start date are named on their own line. */
  uncostedHours: number;
  plan: { direct_budget: ExactMoney | null; indirect_budget: ExactMoney | null; equipment_hours: number | null; crew_hours: number | null };
  lines: CostAmountLine[];
  /** #2670: priced labour by class; absent unless the work order has priced labour (a part of `direct`, never added again). */
  labour?: LabourFigure[];
}

export interface CurrencyTotals { currency: string; planDirect: ExactMoney | null; planIndirect: ExactMoney | null; direct: ExactMoney | null; total: ExactMoney | null; notAssigned: ExactMoney | null; revenue: ExactMoney | null; otherRevenue: ExactMoney | null; hasOtherRevenue: boolean; directMargin: Margin; result: Margin }

export interface ProjectRollup {
  restricted: boolean;
  hours: { equipmentHours: number; equipmentDays: number; crewHours: number; crewSize: number; pendingCrewHours: number; planEquipmentHours: number | null; planCrewHours: number | null } | null;
  allocation: { basis: AllocationResult['basis']; stale: boolean; mixedCurrency: boolean; byCurrency: Array<{ currency: string; basis: AllocationResult['basis'] }> };
  workOrders: WorkOrderFigures[];
  /** Project-level discipline roll-up (FR-WPVA-031): direct + allocated per discipline, in the shared currency. */
  disciplines: Array<DisciplineFigures & { currency: string }>;
  totals: CurrencyTotals[];
  /** Shared lines — the basis of every allocation. */
  sharedLines: CostAmountLine[];
}

export interface RollupInput {
  workOrders: readonly PvaWorkOrder[];
  lines: readonly CostAmountLine[];
  plans: readonly PlanLine[];
  split: readonly SplitPercent[] | null;
  /** The caller may not read a source's money (FR-WPVA-013): every money figure is restricted. */
  restricted: boolean;
  /** Existing project billing buckets, including revenue not assigned to a work order. */
  projectRevenue?: ReadonlyArray<{ currency: string; work_revenue: ExactMoney | null; missing_work: number }> | null;
  /** MP3.12: optional authoritative per-work-order grouped classification from the project single read. */
  categoryGroups?: readonly WorkOrderCategoryGrouping[] | null;
}

const text = (c: bigint | null): ExactMoney | null => (c === null ? null : moneyText(c));
const RESTRICTED: Margin = { amount: null, reason: 'restricted-rows' };

/** A sum that turns unknown (null) as soon as one term is unknown — never a partial number. */
function sumOrNull(values: ReadonlyArray<bigint | null>): bigint | null {
  let t = 0n;
  for (const v of values) { if (v === null) return null; t += v; }
  return t;
}

function marginOf(currency: string, revenue: ExactMoney | null, revenueComplete: boolean, cost: bigint | null, comparable: boolean): Margin {
  return deriveMargin(
    { currency, invoice_count: 0, invoiced: null, settled: null, outstanding: null, missing_amount: 0, missing_outstanding: 0,
      tax_basis: 'exclusive', work_revenue: revenueComplete ? revenue : null, missing_work: revenueComplete ? 0 : 1 },
    {
      // Cost in another currency on the work order makes it not comparable: deriveMargin's different-currencies rule.
      currency: comparable ? currency : `${currency}*`,
      as_of: null,
      total: text(cost),
      excludes_restricted_rows: false,
      categories: [{ category: 'work-order', mapped: true, amount: text(cost) }],
    },
  );
}

function sumHours(values: number[]): number {
  return Math.round(values.reduce((t, v) => t + v, 0) * 10000) / 10000;
}

/** MP3.12 (migration 3040): a figure that names a cost category is a portion of the whole-order direct budget, never added to it. */
export function isPlanPortion(plan: Pick<PlanLine, 'categoryId'>): boolean {
  return plan.categoryId !== undefined && plan.categoryId !== null;
}

/** The whole-order figures the plan form edits: no section, no discipline and no category (a portion is not the total). */
export function wholeOrderPlanFigures(plans: readonly PlanLine[], workOrderId: string): PlanLine[] {
  return plans.filter((p) => p.workOrderId === workOrderId && p.disciplineId === null && (p.sectionId ?? null) === null && !isPlanPortion(p));
}

export function rollupProject(input: RollupInput): ProjectRollup {
  const { workOrders, lines, plans, split, restricted } = input;
  // Labour before the start date keeps its hours and its class; it is in no cost, direct, shared or total.
  const costLines = lines.filter((l) => !l.beforeStart);
  const counted = costLines.filter((l) => l.reason === 'counted');
  const directRows = costLines.filter((l) => l.reason === 'counted' || l.reason === 'unresolved-direct');
  const projectCosts = costLines.filter((l) => l.reason === 'counted' || l.reason === 'unassigned' || l.reason === 'split-when-custom');
  const cents = (l: CostAmountLine) => moneyUnits(l.amount);

  const planFor = (woId: string): WorkOrderFigures['plan'] => {
    // A portion is part of the total, so the work order's plan figures leave it out (3040).
    const own = plans.filter((p) => p.workOrderId === woId && !isPlanPortion(p));
    const money = (kind: PlanKind) => {
      const rows = own.filter((p) => p.kind === kind);
      return rows.length === 0 ? null : text(sumOrNull(rows.map((p) => moneyUnits(p.value))));
    };
    const hours = (kind: PlanKind) => {
      const rows = own.filter((p) => p.kind === kind);
      return rows.length === 0 ? null : sumHours(rows.map((p) => Number(p.value)));
    };
    return { direct_budget: money('direct_budget'), indirect_budget: money('indirect_budget'), equipment_hours: hours('equipment_hours'), crew_hours: hours('crew_hours') };
  };

  const hourFigures = (woLines: CostAmountLine[]) => {
    // Draft/Submitted equipment usage and non-Approved timesheet weeks are not actual hours.
    const equip = woLines.filter((l) => l.source === 'equipment_usage' && l.reason !== 'not-posted');
    const timesheet = woLines.filter((l) => l.source === 'timesheet_entry');
    // Approved hours of people with no login (attendance, 1721) are crew hours too; the read returns approved days only.
    // Approved daily head counts (1722) are crew hours too: person-hours, with no person, so they add no crew size.
    const crew = [...timesheet.filter((l) => l.reason !== 'not-posted'), ...woLines.filter((l) => l.source === 'attendance_day' || l.source === 'headcount_day')];
    return {
      equipmentHours: sumHours(equip.filter((l) => l.quantityUnit === 'hours').map((l) => l.quantity ?? 0)),
      equipmentDays: sumHours(equip.filter((l) => l.quantityUnit === 'days').map((l) => l.quantity ?? 0)),
      crewHours: sumHours(crew.map((l) => l.quantity ?? 0)),
      crewSize: new Set(crew.filter((l) => (l.quantity ?? 0) > 0).map((l) => l.personId).filter(Boolean)).size,
      pendingCrewHours: sumHours(timesheet.filter((l) => l.reason === 'not-posted').map((l) => l.quantity ?? 0)),
      uncostedHours: sumHours(woLines.filter((l) => l.reason === 'no-rate' && !l.beforeStart && l.quantityUnit === 'hours').map((l) => l.quantity ?? 0)),
    };
  };

  if (restricted) {
    return {
      restricted: true,
      hours: null,
      allocation: { basis: 'none', stale: false, mixedCurrency: false, byCurrency: [] },
      workOrders: workOrders.map((w) => {
        const woLines = lines.filter((l) => l.workOrderId === w.id);
        return {
          workOrderId: w.id, currency: w.currency, direct: null, directBySource: {}, directByCategory: {}, categoryBreakdown: null, otherCurrency: [], allocated: null,
          disciplines: [], revenue: w.revenue, directMargin: RESTRICTED, result: RESTRICTED, ...hourFigures(woLines),
          plan: planFor(w.id), lines: woLines,
        };
      }),
      disciplines: [],
      totals: [],
      sharedLines: [],
    };
  }

  // Direct cost per work order, in its own currency; anything else on it is listed apart.
  const direct = new Map<string, bigint | null>();
  for (const w of workOrders) {
    direct.set(w.id, sumOrNull(directRows.filter((l) => l.workOrderId === w.id && l.currency === w.currency).map(cents)));
  }

  // Shared pools per currency (FR-WPVA-014: never blended).
  const shared = counted.filter((l) => l.workOrderId === null || !workOrders.some((w) => w.id === l.workOrderId));
  const currencies = [...new Set([...projectCosts.map((l) => l.currency ?? '?'), ...workOrders.map((w) => w.currency), ...(input.projectRevenue ?? []).map((b) => b.currency)])].sort();
  const woCurrencies = new Set(workOrders.map((w) => w.currency));
  const mixedCurrency = woCurrencies.size > 1;

  const allocated = new Map<string, bigint | null>();
  const notAssigned = new Map<string, bigint | null>();
  let basis: AllocationResult['basis'] = 'none';
  const byCurrency: Array<{ currency: string; basis: AllocationResult['basis'] }> = [];
  let stale = false;
  for (const cur of currencies) {
    const targets = workOrders.filter((w) => w.currency === cur);
    const candidates = targets.map((w) => ({ workOrderId: w.id, woNumber: w.woNumber, direct: direct.get(w.id) ?? 0n, cancelled: w.status === 'Cancelled' }));
    const splitCheck = allocateShared(candidates, 0n, split);
    const eligibleCustom = !mixedCurrency && splitCheck.basis === 'custom';
    if (targets.length > 0 && split?.length) stale = stale || mixedCurrency || splitCheck.stale;
    const conditional = projectCosts.filter((l) => l.reason === 'split-when-custom' && (l.currency ?? '?') === cur);
    const held = projectCosts.filter((l) => l.reason === 'unassigned' && (l.currency ?? '?') === cur)
      .concat(eligibleCustom ? [] : conditional);
    const heldTotal = sumOrNull(held.map(cents));
    const pool = sumOrNull(shared.filter((l) => (l.currency ?? '?') === cur).concat(eligibleCustom ? conditional : []).map(cents));
    if (heldTotal === null) {
      targets.forEach((w) => allocated.set(w.id, null));
      notAssigned.set(cur, null);
      continue;
    }
    if (pool === null) {
      targets.forEach((w) => allocated.set(w.id, null));
      notAssigned.set(cur, targets.length === 0 ? null : heldTotal);
      continue;
    }
    if (targets.some((w) => direct.get(w.id) === null)) {
      // An unknown direct cost makes every share in this pool unknown — never a share computed from a partial weight.
      targets.forEach((w) => allocated.set(w.id, null));
      notAssigned.set(cur, heldTotal);
      continue;
    }
    const r = allocateShared(
      targets.map((w) => ({ workOrderId: w.id, woNumber: w.woNumber, direct: direct.get(w.id) as bigint, cancelled: w.status === 'Cancelled' })),
      pool,
      mixedCurrency ? null : split,
    );
    targets.forEach((w) => allocated.set(w.id, r.allocations.get(w.id) ?? 0n));
    notAssigned.set(cur, heldTotal === null ? null : heldTotal + r.unallocated);
    if (targets.length > 0) { byCurrency.push({ currency: cur, basis: r.basis }); basis = r.basis; stale = stale || r.stale || (mixedCurrency && Boolean(split?.length)); }
  }

  const projectDisciplines = new Map<string, { disciplineId: string | null; currency: string; direct: bigint | null; allocated: bigint | null; planDirect: bigint | null; planIndirect: bigint | null }>();
  const addProjectDiscipline = (disciplineId: string | null, currency: string, d: bigint | null, a: bigint | null, pd: bigint | null, pi: bigint | null) => {
    const key = `${currency}|${disciplineId ?? ''}`;
    const cur = projectDisciplines.get(key) ?? { disciplineId, currency, direct: 0n, allocated: 0n, planDirect: null, planIndirect: null };
    cur.direct = cur.direct === null || d === null ? null : cur.direct + d;
    cur.allocated = cur.allocated === null || a === null ? null : cur.allocated + a;
    if (pd !== null) cur.planDirect = (cur.planDirect ?? 0n) + pd;
    if (pi !== null) cur.planIndirect = (cur.planIndirect ?? 0n) + pi;
    projectDisciplines.set(key, cur);
  };

  const figures: WorkOrderFigures[] = workOrders.map((w) => {
    const woLines = lines.filter((l) => l.workOrderId === w.id);
    const own = directRows.filter((l) => l.workOrderId === w.id && l.currency === w.currency);
    const others = directRows.filter((l) => l.workOrderId === w.id && l.currency !== w.currency);
    const d = direct.get(w.id) ?? null;
    const a = allocated.has(w.id) ? allocated.get(w.id)! : 0n;

    const directBySource: Partial<Record<FinanceCostSource, ExactMoney>> = {};
    for (const source of [...new Set(own.map((l) => l.source))]) {
      const s = sumOrNull(own.filter((l) => l.source === source).map(cents));
      if (s !== null) directBySource[source] = moneyText(s);
    }

    const directByCategory: WorkOrderFigures['directByCategory'] = {};
    for (const category of new Set(own.map((l) => categoryOf(l.source)))) {
      directByCategory[category] = text(sumOrNull(own.filter((l) => categoryOf(l.source) === category).map(cents)));
    }

    // MP3.12: authoritative grouped classification, when supplied for this work order and currency.
    const grouping = input.categoryGroups?.find((g) => g.workOrderId === w.id);
    let categoryBreakdown: WorkOrderCategoryBreakdown | null = null;
    if (grouping) {
      const currencyMatches = grouping.currency === w.currency;
      const categories = currencyMatches ? grouping.categories : [];
      const knownIds = new Set(categories.map((c) => c.categoryId));
      const lineCategoryIds: Record<string, string | null> = {};
      for (const l of woLines) {
        const key = costLineKey(l);
        const raw = l.categoryId !== undefined ? l.categoryId : grouping.lineAssociations?.[key] ?? null;
        lineCategoryIds[key] = raw !== null && knownIds.has(raw) ? raw : null;
      }
      const exact = (value: ExactMoney | null | undefined): ExactMoney | null => {
        const units = value === null || value === undefined ? null : moneyUnits(value);
        return units === null ? null : moneyText(units);
      };
      const rows: CategoryBreakdownRow[] = categories.map((c) => ({
        id: c.categoryId, name: c.name, plan: exact(c.plan), actual: exact(c.actual), kind: 'category' as const,
      }));
      let hasUnclassified = false;
      let unclassified: ExactMoney | null = null;
      if (currencyMatches && grouping.unclassifiedActual !== undefined) {
        hasUnclassified = true;
        unclassified = exact(grouping.unclassifiedActual);
      } else {
        const unclassifiedLines = own.filter((l) => lineCategoryIds[costLineKey(l)] === null);
        if (unclassifiedLines.length > 0) {
          hasUnclassified = true;
          unclassified = text(sumOrNull(unclassifiedLines.map(cents)));
        }
      }
      if (hasUnclassified) rows.push({ id: UNCLASSIFIED_CATEGORY_ID, name: null, plan: null, actual: unclassified, kind: 'unclassified' });
      categoryBreakdown = { rows, lineCategoryIds };
    }

    const otherCurrency = [...new Set(others.map((l) => l.currency ?? '?'))].sort().map((currency) => ({
      currency, amount: text(sumOrNull(others.filter((l) => (l.currency ?? '?') === currency).map(cents))),
    }));

    // Disciplines: direct per discipline; the allocation split by each discipline's share of direct (FR-WPVA-031).
    const ids = [...new Set([...own.map((l) => l.disciplineId), ...plans.filter((p) => p.workOrderId === w.id && p.disciplineId !== null && MONEY_PLAN_KINDS.includes(p.kind)).map((p) => p.disciplineId)])].sort((x, y) => (x === null ? 1 : y === null ? -1 : x.localeCompare(y)));
    const dDirect = ids.map((id) => sumOrNull(own.filter((l) => l.disciplineId === id).map(cents)));
    let dAlloc: Array<bigint | null>;
    if (a === null || dDirect.some((v) => v === null)) dAlloc = ids.map(() => null);
    else if (ids.length === 0 || (d ?? 0n) <= 0n) dAlloc = ids.map(() => 0n);
    else dAlloc = apportion(a, dDirect as bigint[]);
    const disciplinePlan = (id: string | null, kind: PlanKind) => {
      if (id === null) return null; // Work-order-wide plans do not name a discipline.
      const matching = plans.filter((p) => p.workOrderId === w.id && p.disciplineId === id && p.kind === kind);
      return matching.length ? text(sumOrNull(matching.map((p) => moneyUnits(p.value)))) : null;
    };
    const disciplines: DisciplineFigures[] = ids.map((id, i) => ({ disciplineId: id, direct: text(dDirect[i]), allocated: text(dAlloc[i]),
      planDirect: disciplinePlan(id, 'direct_budget'), planIndirect: disciplinePlan(id, 'indirect_budget') }));
    if (a !== null && a !== 0n && (ids.length === 0 || (d ?? 0n) <= 0n)) {
      // No direct cost to weigh by: the allocation rolls under "No discipline".
      const none = disciplines.find((x) => x.disciplineId === null);
      if (none) none.allocated = moneyText(a);
      else disciplines.push({ disciplineId: null, direct: '0.00', allocated: moneyText(a), planDirect: null, planIndirect: null });
    }
    disciplines.forEach((x) => addProjectDiscipline(x.disciplineId, w.currency, moneyUnits(x.direct), moneyUnits(x.allocated), moneyUnits(x.planDirect), moneyUnits(x.planIndirect)));

    const labourByClass = new Map<string, { hours: number; cents: bigint }>();
    let unclassed: bigint | null = null;
    let withTimesheets = false;
    // Every counted hour of the work order, also one before the start date: a class shows the work that was done.
    for (const l of woLines) {
      if (!isLabourSource(l.source) || l.reason !== 'counted' || l.currency !== w.currency) continue;
      if (!l.labourClassId) {
        // A Project Manager's money (1933): no record, no class. Shown as one line with no hours.
        if (l.recordId !== null) continue;
        unclassed = (unclassed ?? 0n) + (moneyUnits(l.amount) ?? 0n);
        withTimesheets ||= l.source === 'timesheet_entry';
        continue;
      }
      const cur = labourByClass.get(l.labourClassId) ?? { hours: 0, cents: 0n };
      cur.hours += l.quantity ?? 0;
      cur.cents += moneyUnits(l.amount) ?? 0n;
      labourByClass.set(l.labourClassId, cur);
    }
    const labour: LabourFigure[] = [...labourByClass.entries()].sort(([x], [y]) => x.localeCompare(y))
      .map(([classId, v]): LabourFigure => ({ classId, hours: sumHours([v.hours]), amount: moneyText(v.cents) }));
    if (unclassed !== null) labour.push({ classId: null, hours: null, amount: moneyText(unclassed), ...(withTimesheets ? { withTimesheets } : {}) });

    const comparable = others.length === 0;
    const directMargin = marginOf(w.currency, w.revenue, w.revenueComplete, d, comparable);
    const result = marginOf(w.currency, w.revenue, w.revenueComplete, d === null || a === null ? null : d + a, comparable);

    return {
      workOrderId: w.id, currency: w.currency, direct: text(d), directBySource, directByCategory, categoryBreakdown, otherCurrency, allocated: text(a),
      disciplines, revenue: w.revenue, directMargin, result, ...hourFigures(woLines), plan: planFor(w.id), lines: woLines,
      ...(labour.length > 0 ? { labour } : {}),
    };
  });

  const totals: CurrencyTotals[] = currencies.map((currency) => {
    const total = sumOrNull(projectCosts.filter((l) => (l.currency ?? '?') === currency).map(cents));
    const directCost = sumOrNull(directRows.filter((l) => l.workOrderId !== null && (l.currency ?? '?') === currency).map(cents));
    const planSum = (kind: 'direct_budget' | 'indirect_budget') => {
      const values = figures.filter((f) => f.currency === currency).map((f) => f.plan[kind]).filter((v) => v !== null);
      return values.length ? text(sumOrNull(values.map(moneyUnits))) : null;
    };
    const bucket = input.projectRevenue?.find((b) => b.currency === currency);
    const revenue = bucket ? bucket.work_revenue : input.projectRevenue != null ? '0.00' : null;
    const complete = input.projectRevenue != null && revenue !== null && (bucket?.missing_work ?? 0) === 0;
    return { currency, planDirect: planSum('direct_budget'), planIndirect: planSum('indirect_budget'), direct: text(directCost), total: text(total), notAssigned: text(notAssigned.get(currency) ?? null), revenue: complete ? revenue : null,
      otherRevenue: text(sumOrNull(lines.filter((l) => l.reason === 'other-revenue' && l.currency === currency).map(cents))),
      hasOtherRevenue: lines.some((l) => l.reason === 'other-revenue' && l.currency === currency),
      directMargin: marginOf(currency, revenue, complete, directCost, true),
      result: marginOf(currency, revenue, complete, total, true) };
  });

  const projectPlanHours = (kind: PlanKind) => {
    const matching = plans.filter((p) => p.kind === kind);
    return matching.length ? sumHours(matching.map((p) => Number(p.value))) : null;
  };
  return {
    restricted: false,
    hours: { ...hourFigures([...lines]), planEquipmentHours: projectPlanHours('equipment_hours'), planCrewHours: projectPlanHours('crew_hours') },
    allocation: { basis, stale, mixedCurrency, byCurrency },
    workOrders: figures,
    disciplines: [...projectDisciplines.values()].map((x) => ({ disciplineId: x.disciplineId, currency: x.currency, direct: text(x.direct), allocated: text(x.allocated), planDirect: text(x.planDirect), planIndirect: text(x.planIndirect) })),
    totals,
    sharedLines: lines.filter((l) => l.workOrderId === null && l.reason !== 'other-revenue'),
  };
}

// ── labour before the start date ───────────────────────────────────────────────────────────────────

/** Labour before the start date, for any set of cost rows (a project, or one work order). */
export interface EarlierLabour {
  hours: number;
  /** The part of `hours` with no rate. */
  unpricedHours: number;
  /** Null when any of these hours has no rate: a part of the amount is never shown as the amount. */
  amount: ExactMoney | null;
  currency: string | null;
}

/** An approved hour before the start date; a timesheet nobody has approved is not labour yet. */
export const isEarlierLabour = (line: CostAmountLine): boolean =>
  line.beforeStart === true && isLabourSource(line.source) && line.reason !== 'not-posted';

/** The one answer for the project page, the work order page, the budget records and a phone; null when no hour is left before the date. */
export function earlierLabour(lines: readonly CostAmountLine[]): EarlierLabour | null {
  const own = lines.filter(isEarlierLabour);
  if (own.length === 0) return null;
  const unpriced = own.filter((l) => l.reason === 'no-rate');
  // A grouped row carries its money on one row and its hours on another ('hours-only'), so each is added once.
  const priced = own.filter((l) => l.reason === 'counted');
  const currencies = new Set(priced.map((l) => l.currency));
  const known = unpriced.length === 0 && currencies.size === 1;
  return {
    hours: sumHours(own.map((l) => l.quantity ?? 0)),
    unpricedHours: sumHours(unpriced.map((l) => l.quantity ?? 0)),
    amount: known ? text(sumOrNull(priced.map((l) => moneyUnits(l.amount)))) : null,
    currency: currencies.size === 1 ? [...currencies][0] : null,
  };
}

// ── plan vs actual ─────────────────────────────────────────────────────────────────────────────────

export type Variance = { state: 'over' | 'within'; by: ExactMoney } | { state: 'no-plan' | 'unknown'; by: null };

/** FR-WPVA-041: how an actual stands against its plan, as words the screen can say (never colour only). */
export function planVariance(plan: ExactMoney | null, actual: ExactMoney | null): Variance {
  const p = moneyUnits(plan);
  if (p === null) return { state: 'no-plan', by: null };
  const a = moneyUnits(actual);
  if (a === null) return { state: 'unknown', by: null };
  return a > p ? { state: 'over', by: moneyText(a - p) } : { state: 'within', by: moneyText(p - a) };
}

export type HoursVariance = { state: 'over' | 'within'; by: number } | { state: 'no-plan'; by: null };
export function hoursVariance(plan: number | null, actual: number): HoursVariance {
  if (plan === null) return { state: 'no-plan', by: null };
  const by = Math.round(Math.abs(actual - plan) * 10000) / 10000;
  return actual > plan ? { state: 'over', by } : { state: 'within', by };
}

export type CategoryStatus = 'over' | 'no-plan' | 'near' | 'within' | 'unknown';
export function categoryStatus(plan: ExactMoney | null, actual: ExactMoney | null): CategoryStatus {
  const p = moneyUnits(plan);
  if (p === null) return 'no-plan';
  const a = moneyUnits(actual);
  if (a === null) return 'unknown';
  if (p > 0n && a >= p) return 'over';
  if (p > 0n && a * 10n >= p * 9n) return 'near';
  if (p === 0n && a > 0n) return 'over';
  return 'within';
}
/** Actual less plan; unknown plans and actuals do not contribute a variance. */
export function categoryDifference(plan: ExactMoney | null, actual: ExactMoney | null): ExactMoney | null {
  const p = moneyUnits(plan);
  const a = moneyUnits(actual);
  return p === null || a === null ? null : moneyText(a - p);
}
export function sortCategoryRows<T extends { plan: ExactMoney | null; actual: ExactMoney | null }>(rows: readonly T[]): T[] {
  const rank: Record<CategoryStatus, number> = { over: 0, 'no-plan': 1, near: 2, within: 3, unknown: 4 };
  return [...rows].sort((a, b) => rank[categoryStatus(a.plan, a.actual)] - rank[categoryStatus(b.plan, b.actual)]);
}


/** Effective category id for a drilldown line, using the breakdown's normalised map when present. */
export function lineCategoryId(
  line: Pick<CostAmountLine, 'source' | 'recordId' | 'workOrderId' | 'disciplineId' | 'occurredOn' | 'reference' | 'labourClassId' | 'categoryId'>,
  lineCategoryIds?: Readonly<Record<string, string | null>>,
): string | null {
  if (lineCategoryIds) {
    const key = costLineKey(line);
    if (Object.prototype.hasOwnProperty.call(lineCategoryIds, key)) return lineCategoryIds[key] ?? null;
  }
  return line.categoryId ?? null;
}


/** The database's per-category rollup of one work order (`work_order_cost_category_rollup`, migration 3043). */
export interface CategoryRollupInput {
  categories: ReadonlyArray<{ id: string; name: string; archived: boolean; plan: ExactMoney | null; actual: ExactMoney | null }>;
  uncategorised: { actual: ExactMoney | null } | null;
  unallocated: { plan: ExactMoney } | null;
  lines: ReadonlyArray<{ source: string; recordId: string; categoryId: string }>;
}

/**
 * MP3.12: the breakdown rows from the database's classification. The screen classifies nothing itself: a line's
 * category is the one the rollup names for its record, else none. Rows: the categories in read order, then
 * Uncategorised (actual only) and Unallocated (plan only), each only when the database returned it, so neither is
 * ever shown as a zero (ruling 9).
 */
export function categoryBreakdownFromRollup(rollup: CategoryRollupInput, lines: readonly CostAmountLine[]): WorkOrderCategoryBreakdown {
  const byRecord = new Map(rollup.lines.map((l) => [`${l.source}|${l.recordId}`, l.categoryId]));
  const lineCategoryIds: Record<string, string | null> = {};
  for (const line of lines) {
    lineCategoryIds[costLineKey(line)] = line.recordId ? byRecord.get(`${line.source}|${line.recordId}`) ?? null : null;
  }
  const rows: CategoryBreakdownRow[] = rollup.categories.map((c) => ({
    id: c.id, name: c.name, plan: c.plan, actual: c.actual, kind: 'category' as const, ...(c.archived ? { archived: true } : {}),
  }));
  if (rollup.uncategorised) rows.push({ id: UNCLASSIFIED_CATEGORY_ID, name: null, plan: null, actual: rollup.uncategorised.actual, kind: 'unclassified' });
  if (rollup.unallocated) rows.push({ id: UNALLOCATED_CATEGORY_ID, name: null, plan: rollup.unallocated.plan, actual: null, kind: 'unallocated' });
  return { rows, lineCategoryIds };
}

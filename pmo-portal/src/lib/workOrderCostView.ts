import { COST_SOURCES, type CostSource, type WorkOrderCostLine } from '@/src/lib/db/workOrderCosts';
import { sumDecimal } from '@/src/lib/exactDecimal';
import { moneyText, moneyUnits, type ExactMoney } from '@/src/lib/projectFinances';
import { categoryOfSource, lineCategoryId, UNCLASSIFIED_CATEGORY_ID, type CategoryBreakdownRow, type CostAmountLine, type DirectCategory } from '@/src/lib/workOrderPlanVsActual';

/**
 * The Costs section's view model (#2518, AC-WORP-006/007): the #2517 cost lines grouped by source, then discipline.
 * Money is never on the cost-line view; it comes per source from that source's own read (`moneyBySource`):
 *   - key absent  → this version reads no money for the source (quantities only, no note);
 *   - `null`      → the read was refused / empty: the caller cannot read it (restricted, total omitted — never 0);
 *   - a record map → totals are the exact sum of the rows; a record missing from the map, or mixed currencies, omits the total.
 */
export const NO_DISCIPLINE = '__none__';
/** Dated lines shown initially when an item expands in the cost breakdown (E05-REQ-06). */
export const INITIAL_DATED_LINES = 4;

/** A reference is "code · name"; a record whose name is its code reads once ("CR-1", not "CR-1 · CR-1"). */
export function oneCostName(reference: string | null): string | null {
  if (!reference) return reference;
  const parts = reference.split(' · ');
  return parts.length === 2 && parts[0].trim() === parts[1].trim() ? parts[0].trim() : reference;
}

function matchesMachineName(reference: string | null, machineFilter: string): boolean {
  if (!reference) return false;
  const code = (value: string) => value.split(' · ')[0].trim().toLocaleLowerCase();
  return code(reference) === code(machineFilter);
}

/** `beforeStart`: labour before the start date of labour in project cost. Its own amount shows; no total holds it. */
export interface CostMoney { amount: number; currency: string; beforeStart?: boolean }
export type MoneyBySource = Partial<Record<CostSource, Record<string, CostMoney> | null>>;

export interface DisciplineGroup { disciplineId: string; lines: WorkOrderCostLine[]; total: CostMoney | null; totals: CostMoney[] }
export interface SourceGroup { source: CostSource; lines: WorkOrderCostLine[]; disciplines: DisciplineGroup[]; total: CostMoney | null; totals: CostMoney[]; restricted: boolean; moneyByRecord: Record<string, CostMoney> | null }

function sum(lines: WorkOrderCostLine[], money: Record<string, CostMoney>): CostMoney | null {
  let amount = 0;
  let currency: string | null = null;
  for (const l of lines) {
    const m = money[l.recordId];
    if (!m || !Number.isFinite(m.amount)) return null;
    if (m.beforeStart) continue;
    if (currency && currency !== m.currency) return null;
    currency = m.currency;
    amount += m.amount;
  }
  return currency ? { amount: Math.round(amount * 100) / 100, currency } : null;
}

function sums(lines: WorkOrderCostLine[], money: Record<string, CostMoney>): CostMoney[] {
  const byCurrency = new Map<string, WorkOrderCostLine[]>();
  for (const line of lines) {
    const value = money[line.recordId];
    if (!value || !Number.isFinite(value.amount)) return [];
    if (value.beforeStart) continue;
    byCurrency.set(value.currency, [...(byCurrency.get(value.currency) ?? []), line]);
  }
  return [...byCurrency.keys()].sort().map((currency) => sum(byCurrency.get(currency)!, money)!);
}

export function buildCostView(lines: readonly WorkOrderCostLine[], moneyBySource: MoneyBySource): SourceGroup[] {
  const out: SourceGroup[] = [];
  for (const source of COST_SOURCES) {
    const own = lines.filter((l) => l.source === source);
    if (own.length === 0) continue;
    const money = moneyBySource[source];
    const readable = money && typeof money === 'object' ? money : null;
    const byDiscipline = new Map<string, WorkOrderCostLine[]>();
    for (const l of own) {
      const key = l.disciplineId ?? NO_DISCIPLINE;
      byDiscipline.set(key, [...(byDiscipline.get(key) ?? []), l]);
    }
    const disciplines = [...byDiscipline.entries()]
      .sort(([a], [b]) => (a === NO_DISCIPLINE ? 1 : b === NO_DISCIPLINE ? -1 : a.localeCompare(b)))
      .map(([disciplineId, ls]) => ({ disciplineId, lines: ls, total: readable ? sum(ls, readable) : null, totals: readable ? sums(ls, readable) : [] }));
    out.push({ source, lines: own, disciplines, total: readable ? sum(own, readable) : null, totals: readable ? sums(own, readable) : [], restricted: money === null, moneyByRecord: readable });
  }
  return out;
}

/**
 * Per-day cost (#1126): the SAME lines and amounts the cost list shows, grouped by each record's own day. No second rule:
 * a record is priced exactly as `buildCostView` prices it, so the days plus the undated line add up to the list's source totals.
 * Only sources that count as direct cost appear (a request, order or receipt is a commitment, not a cost). A record with no day
 * goes on `undated`; it is never spread over days. A cell is a number, `undefined` (no record of that kind) or `null` (a record
 * whose amount this caller cannot read, or in another currency): unknown is never zero, and it makes the day's total unknown.
 */
export type DayCategory = 'labour' | 'equipment' | 'material' | 'other';
export const DAY_CATEGORIES: readonly DayCategory[] = ['labour', 'equipment', 'material', 'other'];
const CATEGORY_OF: Partial<Record<CostSource, DayCategory>> = {
  timesheet_entry: 'labour', attendance_day: 'labour', equipment_usage: 'equipment',
  stock_document: 'material', vendor_bill: 'material', expense_claim: 'other',
};
export type DailyCostCells = Record<DayCategory, number | null | undefined> & { total: number | null };
export interface DailyCost { days: Record<string, DailyCostCells>; undated: DailyCostCells | null }

export function buildDailyCost(groups: readonly SourceGroup[], currency: string): DailyCost {
  const cents: Record<string, Partial<Record<DayCategory, number | null>>> = {};
  const UNDATED = '';
  for (const g of groups) {
    const cat = CATEGORY_OF[g.source];
    if (!cat) continue;
    for (const l of g.lines) {
      const m = g.moneyByRecord?.[l.recordId];
      const value = m && m.currency === currency && Number.isFinite(m.amount) ? Math.round(m.amount * 100) : null;
      const cell = (cents[l.occurredOn ?? UNDATED] ??= {});
      const prev = cell[cat];
      cell[cat] = value === null || prev === null ? null : (prev ?? 0) + value;
    }
  }
  const finish = (c: Partial<Record<DayCategory, number | null>>): DailyCostCells => {
    const known = DAY_CATEGORIES.map((k) => c[k]);
    const out = { total: known.some((v) => v === null) ? null : known.reduce<number>((s, v) => s + (v ?? 0), 0) / 100 } as DailyCostCells;
    for (const k of DAY_CATEGORIES) { const v = c[k]; out[k] = v == null ? v : v / 100; }
    return out;
  };
  const days: Record<string, DailyCostCells> = {};
  for (const d of Object.keys(cents).filter((k) => k !== UNDATED).sort()) days[d] = finish(cents[d]);
  return { days, undated: cents[UNDATED] ? finish(cents[UNDATED]) : null };
}

/**
 * Filter the cost ledger to one equipment machine (E05-REQ-08). Keeps only `equipment_usage`
 * lines matching `machine` and reuses each record's existing `moneyByRecord` amount without
 * changing any money rule.
 */
export function filterCostGroupsByMachine(
  groups: readonly SourceGroup[],
  machine: string | null | undefined,
  links: Record<string, string> = {},
): SourceGroup[] {
  const needle = machine?.trim();
  if (!needle) return [...groups];
  const out: SourceGroup[] = [];
  for (const group of groups) {
    if (group.source !== 'equipment_usage') continue;
    const disciplines: DisciplineGroup[] = [];
    const lines: WorkOrderCostLine[] = [];
    for (const d of group.disciplines) {
      const matched = d.lines.filter((line) => needle.startsWith('/equipment/assets/') ? links[`${line.source}:${line.recordId}`] === needle : matchesMachineName(line.reference, needle));
      if (matched.length === 0) continue;
      lines.push(...matched);
      disciplines.push({
        disciplineId: d.disciplineId,
        lines: matched,
        total: group.moneyByRecord ? sum(matched, group.moneyByRecord) : null,
        totals: group.moneyByRecord ? sums(matched, group.moneyByRecord) : [],
      });
    }
    if (lines.length === 0) continue;
    out.push({
      ...group,
      lines,
      disciplines,
      total: group.moneyByRecord ? sum(lines, group.moneyByRecord) : null,
      totals: group.moneyByRecord ? sums(lines, group.moneyByRecord) : [],
    });
  }
  return out;
}

export interface CategoryBreakdownItem {
  key: string;
  label: string | null;
  source: CostAmountLine['source'];
  /** Exact counted actual in the work order's currency; null when unknown or only excluded lines exist. */
  actual: ExactMoney | null;
  hasCountedLines: boolean;
  /** Aggregated quantity across lines sharing `quantityUnit` (never blends different units). */
  quantity: number | null;
  quantityUnit: string | null;
  /** Caller-visible asset link identifies the machine when filtering the cost ledger (E05-REQ-08). */
  machineFilterValue: string | null;
  /** Dated lines sorted newest first (undated last). */
  lines: CostAmountLine[];
}

/** Exact decimal sum at the 3-decimal quantity scale; any missing or malformed line keeps the total unknown. */
function sumQuantity(lines: readonly CostAmountLine[]): number | null {
  if (lines.length === 0) return null;
  const values: string[] = [];
  for (const line of lines) {
    if (typeof line.quantity !== 'number' || !Number.isFinite(line.quantity)) return null;
    const text = String(line.quantity);
    if (!/^-?\d+(?:\.\d+)?$/.test(text)) return null;
    values.push(text);
  }
  const total = Number(sumDecimal(values, 3));
  if (!Number.isFinite(total)) return null;
  return total === 0 ? 0 : total;
}

function compareDatedLines(a: CostAmountLine, b: CostAmountLine): number {
  if (a.occurredOn && b.occurredOn && a.occurredOn !== b.occurredOn) {
    return b.occurredOn.localeCompare(a.occurredOn);
  }
  if (a.occurredOn && !b.occurredOn) return -1;
  if (!a.occurredOn && b.occurredOn) return 1;
  return (a.recordId ?? '').localeCompare(b.recordId ?? '');
}

/**
 * Group a work order's cost lines within one direct category into items and dated lines
 * (E05-REQ-05, E05-REQ-06, E05-REQ-20). Reuses exact `CostAmountLine` amounts from `rollupProject`
 * without altering eligibility or money calculations, keeps distinct quantity units separate, and
 * retains excluded/context lines without adding them to counted actuals.
 */
const SOURCE_CATEGORIES: readonly DirectCategory[] = ['labour', 'equipment', 'material', 'invoice', 'claims', 'other'];
const isSourceCategory = (id: string): id is DirectCategory => (SOURCE_CATEGORIES as readonly string[]).includes(id);

type CategoryTarget = { kind: 'source'; id: DirectCategory } | { kind: 'category'; id: string } | { kind: 'unclassified' };

function categoryTarget(category: DirectCategory | CategoryBreakdownRow): CategoryTarget {
  if (typeof category === 'string') return { kind: 'source', id: category };
  if (category.kind === 'unclassified' || category.id === UNCLASSIFIED_CATEGORY_ID) return { kind: 'unclassified' };
  if ((category.kind === 'source' || category.kind === undefined) && isSourceCategory(category.id)) return { kind: 'source', id: category.id };
  return { kind: 'category', id: category.id };
}

export function buildCategoryItems(
  category: DirectCategory | CategoryBreakdownRow,
  lines: readonly CostAmountLine[],
  currency: string,
  labels: Record<string, { person: string; weekStart: string }> = {},
  ledgerGroups: readonly SourceGroup[] = [],
  links: Record<string, string> = {},
  lineCategoryIds?: Readonly<Record<string, string | null>>,
): CategoryBreakdownItem[] {
  // Ledger rows are caller-visible under their source RLS. Money rows can omit a reference.
  const ledgerById = new Map(ledgerGroups.flatMap((group) => group.lines.map((line) => [`${line.source}:${line.recordId}`, line] as const)));
  const target = categoryTarget(category);
  const relevant = lines.filter((line) => {
    if (line.reason === 'other-revenue') return false;
    if (!(line.currency === null || line.currency === currency)) return false;
    if (target.kind === 'source') return categoryOfSource(line.source) === target.id;
    const assigned = lineCategoryId(line, lineCategoryIds);
    return target.kind === 'unclassified' ? assigned === null : assigned === target.id;
  });
  if (relevant.length === 0) return [];

  const buckets = new Map<string, {
    label: string | null;
    source: CostAmountLine['source'];
    quantityUnit: string | null;
    machineFilterValue: string | null;
    lines: CostAmountLine[];
  }>();

  for (const line of relevant) {
    const cleanRef = oneCostName(line.reference);
    const unit = line.quantityUnit ?? null;
    const sheet = line.recordId ? labels[line.recordId] : undefined;
    let key: string;
    let label: string | null;
    let machineFilterValue: string | null = null;

    if (line.source === 'equipment_usage') {
      const ledger = line.recordId ? ledgerById.get(`${line.source}:${line.recordId}`) : undefined;
      label = oneCostName(ledger?.reference ?? null);
      const asset = ledger && line.recordId ? links[`${line.source}:${line.recordId}`] : undefined;
      machineFilterValue = asset ?? null;
      // An unreadable identity cannot be merged with any other record.
      const identity = asset ?? `unknown:${line.recordId ?? buckets.size}`;
      key = `equipment|${identity}|${unit ?? ''}`;
    } else if (line.source === 'timesheet_entry' && sheet?.person) {
      label = sheet.person;
      // Names can coincide. Without a visible person ID, keep each entry separate.
      const identity = line.personId ? `person:${line.personId}` : `entry:${line.recordId}`;
      key = `timesheet_entry|${identity}|${unit ?? ''}`;
    } else if (line.source === 'timesheet_entry' || line.source === 'attendance_day' || line.source === 'headcount_day') {
      label = cleanRef;
      key = `${line.source}|${line.labourClassId ?? ''}|${cleanRef ?? ''}|${unit ?? ''}`;
    } else {
      label = cleanRef;
      key = `${line.source}|${cleanRef ?? line.recordId ?? ''}|${unit ?? ''}`;
    }

    const bucket = buckets.get(key) ?? {
      label,
      source: line.source,
      quantityUnit: unit,
      machineFilterValue,
      lines: [],
    };
    bucket.lines.push(line);
    buckets.set(key, bucket);
  }

  const items: CategoryBreakdownItem[] = [];
  for (const [key, bucket] of buckets.entries()) {
    const sortedLines = [...bucket.lines].sort(compareDatedLines);
    const countedLines = sortedLines.filter(
      (line) => (line.reason === 'counted' || line.reason === 'unresolved-direct') && line.currency === currency,
    );
    let actual: ExactMoney | null = null;
    if (countedLines.length > 0) {
      let totalCents: bigint | null = 0n;
      for (const line of countedLines) {
        const units = moneyUnits(line.amount);
        if (units === null) {
          totalCents = null;
          break;
        }
        totalCents += units;
      }
      actual = totalCents === null ? null : moneyText(totalCents);
    }

    const quantityBasis = countedLines.length > 0 ? countedLines : sortedLines;
    const quantity = sumQuantity(quantityBasis);

    items.push({
      key,
      label: bucket.label,
      source: bucket.source,
      actual,
      hasCountedLines: countedLines.length > 0,
      quantity,
      quantityUnit: bucket.quantityUnit,
      machineFilterValue: bucket.machineFilterValue,
      lines: sortedLines,
    });
  }

  return items.sort((a, b) => {
    const aUnits = moneyUnits(a.actual);
    const bUnits = moneyUnits(b.actual);
    if (aUnits !== null && bUnits !== null && aUnits !== bUnits) return bUnits > aUnits ? 1 : -1;
    if (aUnits !== null && bUnits === null) return -1;
    if (aUnits === null && bUnits !== null) return 1;
    if (a.lines.length !== b.lines.length) return b.lines.length - a.lines.length;
    return (a.label ?? '').localeCompare(b.label ?? '');
  });
}

/** The noun for "3 machines": the one kind all items share (by their source), or "other" when they mix. Never read from a name. */
export function countNounKey(items: ReadonlyArray<Pick<CategoryBreakdownItem, 'source'>>): DirectCategory {
  const kinds = new Set(items.map((item) => categoryOfSource(item.source)));
  return kinds.size === 1 ? [...kinds][0] : 'other';
}

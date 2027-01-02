import { supabase } from '@/src/lib/supabase/client';
import { toAppError } from '@/src/lib/appError';
import type { CostSource, WorkOrderCostLine } from '@/src/lib/db/workOrderCosts';
import { listProjectCostAmountRows, type CostAmountRow } from '@/src/lib/db/workOrderFinance';
import type { CostMoney, MoneyBySource } from '@/src/lib/workOrderCostView';

/**
 * Money behind a work order's cost lines (#2518, FR-WORP-022). The #2517 view carries no money: each source's own
 * read does (RLS decides). Reads the sources that carry a monetary amount on the record itself. A source
 * whose read returns no rows for ids that exist is reported `null` = restricted; it is never shown as zero.
 */
const TABLE: Partial<Record<CostSource, 'purchase_requests' | 'purchase_orders' | 'procurement_invoices'>> = {
  purchase_request: 'purchase_requests',
  purchase_order: 'purchase_orders',
  vendor_bill: 'procurement_invoices',
};
const CHUNK = 200;
const chunksOf = (ids: readonly string[]): string[][] => Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));
const PRICED_BY_PROJECT_READ: readonly CostSource[] = ['equipment_usage', 'stock_document', 'timesheet_entry', 'attendance_day', 'expense_claim'];

export async function listWorkOrderCostMoney(lines: readonly WorkOrderCostLine[], readProject?: (projectId: string) => Promise<CostAmountRow[]>): Promise<MoneyBySource> {
  const out: MoneyBySource = {};
  // Every source table and id group is requested together; the answers are read in the order they were asked, so the first refusal reported is unchanged.
  const sources = (Object.keys(TABLE) as CostSource[])
    .map((source) => ({ source, ids: lines.filter((l) => l.source === source).map((l) => l.recordId) }))
    .filter(({ ids }) => ids.length > 0);
  const answers = await Promise.all(sources.map(({ source, ids }) => Promise.all(
    chunksOf(ids).map((group) => supabase.from(TABLE[source] as 'purchase_orders').select('id, amount, currency').in('id', group)),
  )));
  sources.forEach(({ source, ids }, index) => {
    const found: Record<string, { amount: number; currency: string }> = {};
    let readableCount = 0;
    for (const { data, error } of answers[index]) {
      if (error) throw toAppError(error);
      readableCount += data?.length ?? 0;
      for (const r of data ?? []) if (r.amount != null) found[r.id] = { amount: Number(r.amount), currency: r.currency };
    }
    out[source] = readableCount < new Set(ids).size ? null : found;
  });

  // The project cost read prices equipment hire, posted stock issues and returns, and labour per record. It refuses a caller who
  // may not read money (42501). A Project Manager reads labour in groups with no record id, so no per-record amount comes back.
  const priced = lines.filter((line) => PRICED_BY_PROJECT_READ.includes(line.source));
  if (priced.length === 0) return out;
  const wanted = new Map<CostSource, Set<string>>();
  const projects = new Set<string>();
  for (const line of priced) {
    if (!line.projectId) {
      if (line.source === 'equipment_usage') { out.equipment_usage = null; return out; }
      continue;
    }
    projects.add(line.projectId);
    wanted.set(line.source, (wanted.get(line.source) ?? new Set<string>()).add(line.recordId));
  }
  const found: Partial<Record<CostSource, Record<string, CostMoney>>> = {};
  const foundIds = new Set<string>();
  for (const projectId of projects) {
    const { data, error } = await (readProject ?? listProjectCostAmountRows)(projectId)
      .then((data) => ({ data, error: null }), (error: { code?: string }) => ({ data: null, error }));
    if (error) {
      if (error.code === '42501') {
        if (wanted.has('equipment_usage')) out.equipment_usage = null;
        return out;
      }
      throw toAppError(error);
    }
    for (const row of data ?? []) {
      const source = row.source as CostSource;
      if (!row.record_id || !wanted.get(source)?.has(row.record_id)) continue;
      const amount = row.amount == null ? null : Number(row.amount);
      if (source === 'equipment_usage') foundIds.add(row.record_id);
      if (row.currency && amount != null && Number.isFinite(amount)) (found[source] ??= {})[row.record_id] = { amount, currency: row.currency, ...(row.before_start ? { beforeStart: true } : {}) };
    }
  }
  if (wanted.has('equipment_usage')) out.equipment_usage = foundIds.size === wanted.get('equipment_usage')!.size ? found.equipment_usage ?? {} : null;
  // A line the read did not price (a receipt, a day with no rate, a group row) shows no amount; it is never read as zero or as restricted.
  for (const source of ['stock_document', 'timesheet_entry', 'attendance_day', 'expense_claim'] as const) if (found[source]) out[source] = found[source];
  return out;
}

/** Resolve a purchase record to the timeline of its caller-visible parent case. */
export async function listWorkOrderCostLinks(lines: readonly WorkOrderCostLine[]): Promise<Record<string, string>> {
  const tables = {
    purchase_request: 'purchase_requests', purchase_order: 'purchase_orders',
    goods_receipt: 'procurement_receipts', vendor_bill: 'procurement_invoices',
  } as const;
  const links: Record<string, string> = {};
  const sources = (Object.keys(tables) as Array<keyof typeof tables>).map((source) => ({ source, ids: lines.filter((line) => line.source === source).map((line) => line.recordId) }));
  const equipmentIds = lines.filter((line) => line.source === 'equipment_usage').map((line) => line.recordId);
  // Asset identities are optional: an unreadable equipment record never blocks the cost ledger. All groups are requested together.
  const [answers, equipment] = await Promise.all([
    Promise.all(sources.map(({ source, ids }) => Promise.all(chunksOf(ids).map((group) => supabase.from(tables[source]).select('id, procurement_id').in('id', group))))),
    Promise.all(chunksOf(equipmentIds).map(async (group) => {
      try {
        // bounded: a chunk of ids as long as the limit, one row per id
        return await supabase.from('equipment_usage_entries').select('id, asset_id').in('id', group).limit(CHUNK);
      } catch { return null; }
    })),
  ]);
  sources.forEach(({ source }, index) => {
    for (const { data, error } of answers[index]) {
      if (error) throw toAppError(error);
      for (const row of data ?? []) links[`${source}:${row.id}`] = `/procurement/${encodeURIComponent(row.procurement_id)}/timeline#cost-${encodeURIComponent(row.id)}`;
    }
  });
  for (const answer of equipment) if (answer && !answer.error) for (const row of answer.data ?? []) if (row.asset_id) links[`equipment_usage:${row.id}`] = `/equipment/assets/${encodeURIComponent(row.asset_id)}`;
  return links;
}

/** Caller-visible timesheet owner and week, for readable labels on attributed entries. */
export async function listWorkOrderTimesheetLabels(lines: readonly WorkOrderCostLine[]): Promise<Record<string, { person: string; weekStart: string }>> {
  const ids = lines.filter((line) => line.source === 'timesheet_entry').map((line) => line.recordId);
  const labels: Record<string, { person: string; weekStart: string }> = {};
  const answers = await Promise.all(chunksOf(ids).map((group) => supabase.from('timesheet_entries')
    .select('id, timesheet:timesheets(week_start_date, owner:profiles!timesheets_user_id_fkey(full_name))')
    .in('id', group).limit(CHUNK))); // bounded: a chunk of ids as long as the limit, one row per id
  for (const { data, error } of answers) {
    if (error) throw toAppError(error);
    for (const row of data ?? []) {
      const sheet = row.timesheet;
      if (sheet?.week_start_date && sheet.owner?.full_name) labels[row.id] = { person: sheet.owner.full_name, weekStart: sheet.week_start_date };
    }
  }
  return labels;
}

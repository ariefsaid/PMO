import { supabase } from '@/src/lib/supabase/client';
import { toAppError } from '@/src/lib/appError';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { wireValidator, type WireRecord } from '@/src/lib/wireDoc';
import type { ExactMoney } from '@/src/lib/projectFinances';
import type { WorkOrderEarnedBilledRow } from '@/src/lib/earnedBilledProfit';

/**
 * Earned and billed revenue (#2733, migrations 1270-1272). Data access only: figures are joined in
 * `src/lib/earnedBilledProfit.ts`. org_id is never sent; the RPCs scope to the caller's organisation and return
 * nothing while the organisation setting (`discipline_profit_enabled`) is off.
 */
const v = wireValidator('Earned and billed read');
const SCALE_TWO = /^-?\d+\.\d{2}$/;
/** A finite figure, written at scale two. A blank or non-number value is a refusal, never 0.00. */
const money = (raw: unknown, field: string): ExactMoney => {
  const n = v.num(raw, field);
  const text = String(raw);
  return SCALE_TWO.test(text) ? text : n.toFixed(2);
};
const count = (raw: unknown, field: string): number => v.int(raw, field, { min: 0 });

/** A caller who may not see revenue is refused by the server (42501): returned as `'restricted'`, never as an empty list. */
export async function listWorkOrderEarnedBilled(projectId: string): Promise<WorkOrderEarnedBilledRow[] | 'restricted'> {
  try {
    return parseEarnedBilledRows(await fetchAllPages((from, to) =>
      supabase.rpc('project_work_order_earned_billed', { p_project: projectId }).order('work_order_id').range(from, to)));
  } catch (error) {
    if ((error as { code?: string }).code === '42501') return 'restricted';
    throw error;
  }
}

/** The one parser for the read's rows (the bundle read hands it the same shape, #3249). */
export function parseEarnedBilledRows(rows: ReadonlyArray<Record<string, unknown>>): WorkOrderEarnedBilledRow[] {
  return rows.map((r, i) => {
    const p = `rows[${i}]`;
    return {
      workOrderId: v.str(r.work_order_id, `${p}.work_order_id`), currency: v.str(r.currency, `${p}.currency`),
      earned: r.earned === null ? null : money(r.earned, `${p}.earned`),
      earnedLines: count(r.earned_lines, `${p}.earned_lines`), unratedLines: count(r.unrated_lines, `${p}.unrated_lines`),
      billed: r.billed === null ? null : money(r.billed, `${p}.billed`),
      billedComplete: v.bool(r.billed_complete, `${p}.billed_complete`),
    };
  });
}

export interface PackEarnedRow {
  projectId: string;
  currency: string;
  earned: ExactMoney;
  unratedLines: number;
  workOrders: number;
  workOrdersWithoutProgress: number;
}

/** The Finance report's one read (#3356): the earned rows, the names of their projects and the sources behind billed and cost. */
export interface PackEarnedBilledRead {
  rows: PackEarnedRow[];
  names: Record<string, string>;
  /** Per project, the answer of `get_projects_plan_actual_sources`; parsed in `repositories/workOrderFinance.ts`. */
  sources: WireRecord;
}

/** Only projects whose revenue the caller may see. One JSON value, so the API row cap cannot cut it. */
export async function readPackEarnedBilled(): Promise<PackEarnedBilledRead> {
  const { data, error } = await supabase.rpc('management_pack_earned_billed');
  if (error) throw toAppError(error);
  const read = v.rec(data, 'read');
  const rows = v.arr(read.earned, 'earned').map((raw, i) => {
    const p = `rows[${i}]`;
    const r = v.rec(raw, p);
    return {
      projectId: v.str(r.project_id, `${p}.project_id`), currency: v.str(r.currency, `${p}.currency`),
      earned: money(r.earned, `${p}.earned`), unratedLines: count(r.unrated_lines, `${p}.unrated_lines`),
      workOrders: count(r.work_orders, `${p}.work_orders`),
      workOrdersWithoutProgress: count(r.work_orders_without_progress, `${p}.work_orders_without_progress`),
    };
  });
  const names = Object.fromEntries(Object.entries(v.rec(read.projects, 'projects')).map(([id, name]) => [id, v.text(name, `projects.${id}`)]));
  return { rows, names, sources: v.rec(read.sources, 'sources') };
}

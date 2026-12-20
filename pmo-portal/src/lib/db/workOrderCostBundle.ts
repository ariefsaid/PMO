import { supabase } from '@/src/lib/supabase/client';
import { toAppError } from '@/src/lib/appError';
import { wireValidator } from '@/src/lib/wireDoc';
import { parseIdleCostRows } from '@/src/lib/db/idleCost';
import { parseProjectPerformance } from '@/src/lib/db/workOrderPerformance';
import { costAmountRowFromWire, type CostAmountRow } from '@/src/lib/db/workOrderFinance';

const v = wireValidator('Work-order cost bundle');
export interface CostBundleFlags { idle: boolean; performance: boolean }

/** The server computes the canonical project costs once and independently gates the other sections. */
export async function readWorkOrderCostBundle(projectId: string, flags: CostBundleFlags): Promise<unknown> {
  const { data, error } = await supabase.rpc('work_order_cost_tab_bundle', {
    p_project_id: projectId, p_include_idle: flags.idle, p_include_performance: flags.performance,
  });
  if (error) throw toAppError(error);
  return v.rec(data, 'response');
}

/** Adapt each section separately: one failure must not hide a different section's result. */
function section(bundle: unknown, name: string): unknown {
  const record = v.rec(v.rec(bundle, 'response')[name], name);
  if (!('error' in record) || !('data' in record)) return v.fail(name);
  if (record.error !== null) {
    const error = v.rec(record.error, `${name}.error`);
    throw toAppError({ code: v.str(error.code, `${name}.error.code`), message: v.str(error.message, `${name}.error.message`), details: v.strOrNull(error.details, `${name}.error.details`) });
  }
  if (record.skipped === true || record.data === null) return v.fail(`${name}.data`);
  if ('skipped' in record && record.skipped !== false) return v.fail(`${name}.skipped`);
  return record.data;
}

export function bundleCostAmounts(bundle: unknown): CostAmountRow[] {
  return v.arr(section(bundle, 'costAmounts'), 'costAmounts.data').map((value, i) => costAmountRowFromWire(v.rec(value, `costAmounts.data[${i}]`)));
}
export function bundleIdleCost(bundle: unknown) { return parseIdleCostRows(section(bundle, 'idleCost')); }
export function bundlePerformance(bundle: unknown) { return parseProjectPerformance(section(bundle, 'performance')); }

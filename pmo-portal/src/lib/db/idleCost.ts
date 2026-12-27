import { supabase } from '@/src/lib/supabase/client';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { toAppError } from '@/src/lib/appError';
import { sumDecimal } from '@/src/lib/exactDecimal';
import { wireValidator } from '@/src/lib/wireDoc';

/**
 * Idle hours as cost (#2673, migrations 1255-1256). Data access only. The switch is written by Admin and Finance
 * (RPC is the authority, ADR-0016). The read returns nothing unless BOTH this switch and labour cost are on.
 * Money is exact text (scale two), never a float on the wire.
 */
export interface IdleCostRow {
  workOrderId: string; reasonId: string; reasonLabel: string; minutes: number; hours: string;
  hourlyCost: string | null; amount: string | null; currency: string; reason: 'counted' | 'no-rate';
  /** Only where the organisation's scope is people_and_equipment (1731); null under labour_average. */
  peopleAmount: string | null; equipmentAmount: string | null; headcountHours: string | null;
}
export type IdleCostScope = 'labour_average' | 'people_and_equipment';
const REASONS = ['counted', 'no-rate'] as const;
const v = wireValidator('Idle cost read', 'malformed');

export async function getIdleCostEnabled(): Promise<boolean> {
  const { data, error } = await supabase.from('idle_cost_settings').select('enabled').maybeSingle();
  if (error) throw toAppError(error);
  return data?.enabled === true;
}

export async function setIdleCostEnabled(enabled: boolean): Promise<void> {
  const { error } = await supabase.rpc('save_idle_cost_setting', { p_enabled: enabled });
  if (error) throw toAppError(error);
}

/** What idle cost covers (1730). No row means the default, labour_average: today's figure. */
export async function getIdleCostScope(): Promise<IdleCostScope> {
  const { data, error } = await supabase.from('idle_cost_settings').select('scope').maybeSingle();
  if (error) throw toAppError(error);
  return data?.scope === 'people_and_equipment' ? 'people_and_equipment' : 'labour_average';
}

export async function setIdleCostScope(scope: IdleCostScope): Promise<void> {
  const { error } = await supabase.rpc('save_idle_cost_scope', { p_scope: scope });
  if (error) throw toAppError(error);
}

export async function listProjectIdleCost(projectId: string): Promise<IdleCostRow[]> {
  return parseIdleCostRows(await fetchAllPages((from, to) => supabase.rpc('work_order_idle_cost', { p_project_id: projectId })
    .order('work_order_id').order('reason_label').order('reason_id').range(from, to)));
}

/** The idle section of a cost bundle uses the same validation as the standalone RPC. */
export function parseIdleCostRows(data: unknown): IdleCostRow[] {
  return v.arr(data, 'rows').map((value, i) => {
    const p = `rows[${i}]`;
    const r = v.rec(value, p);
    return {
      workOrderId: v.str(r.work_order_id, `${p}.work_order_id`), reasonId: v.str(r.reason_id, `${p}.reason_id`),
      reasonLabel: v.text(r.reason_label, `${p}.reason_label`), minutes: v.int(r.minutes, `${p}.minutes`, { min: 0 }),
      hours: v.money(r.hours, `${p}.hours`), hourlyCost: v.moneyOrNull(r.hourly_cost, `${p}.hourly_cost`),
      amount: v.moneyOrNull(r.amount, `${p}.amount`), currency: v.str(r.currency, `${p}.currency`),
      reason: v.oneOf(r.reason, REASONS, `${p}.reason`),
      peopleAmount: v.moneyOrNull(r.people_amount, `${p}.people_amount`),
      equipmentAmount: v.moneyOrNull(r.equipment_amount, `${p}.equipment_amount`),
      headcountHours: v.moneyOrNull(r.headcount_hours, `${p}.headcount_hours`),
    };
  });
}

/** Sum of the priced rows of one work order, exact to the cent: the amount strings are summed as exact decimals, no float drift. */
export function totalIdleAmount(rows: readonly IdleCostRow[]): string | null {
  const priced = rows.filter((r) => r.amount !== null);
  if (priced.length === 0) return null;
  return sumDecimal(priced.map((r) => r.amount), 2);
}

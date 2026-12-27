import { supabase } from '@/src/lib/supabase/client';
import { nullableArg } from './nullableArg';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { AppError, toAppError } from '@/src/lib/appError';
import { assertAmountFitsColumn, assertWritableCurrency } from '@/src/lib/currencyWrite';
import { candidateKey, type PlanCandidate } from '@/src/lib/billingPlan';

/**
 * The monthly billing plan (#2682; migrations 1375, 1376). The candidates are ONE security-invoker read (accepted-not-yet-claimed work,
 * computed in the database from the same sources as the project Cascade); the settings are two small tables written only through
 * Admin/Finance definer functions. No pick is ever sent anywhere: nothing here writes a claim or an invoice.
 */
export const PLAN_LIMIT = 500;

export interface PlanCandidatesResult {
  rows: PlanCandidate[];
  /** True when the database held more than the bound: the screen says so instead of implying a complete list. */
  truncated: boolean;
}

export interface UnacceptedProgressCandidate {
  projectId: string;
  projectName: string;
  boqItemId: string;
  itemCode: string | null;
  description: string | null;
  unit: string | null;
  quantity: string;
  today: string;
}

export interface UnacceptedProgressResult {
  rows: UnacceptedProgressCandidate[];
  truncated: boolean;
}

export interface PlanSettings {
  monthlyTarget: number | null;
  targetCurrency: string | null;
  /** Done-not-claimed reminder switch. Off by default. */
  reminderOn: boolean;
  /** #2675: lines older than this many days are flagged while the reminder is on. Null = no limit set (no default). */
  doneNotClaimedAfterDays?: number | null;
  monthTargets: Array<{ month: string; target: number }>;
}

const num = (v: number | string | null): number | null => (v === null ? null : Number(v));

function fail(error: { message: string; code?: string; details?: string | null }): never {
  const detail = typeof error.details === 'string' && /^[a-z][a-z-]*$/.test(error.details) ? error.details : undefined;
  throw new AppError(error.message, detail ?? error.code);
}

/** `workOrderId` narrows the read in the database (2930), before its bound, so one work order's list is complete (#3130). */
export async function getPlanCandidates(projectId: string | null, workOrderId?: string): Promise<PlanCandidatesResult> {
  const { data, error } = await supabase.rpc('billing_plan_candidates', {
    ...(projectId ? { p_project: projectId } : {}), ...(workOrderId ? { p_work_order: workOrderId } : {}),
  });
  if (error) throw toAppError(error);
  const all = data ?? [];
  return {
    truncated: all.length > PLAN_LIMIT,
    rows: all.slice(0, PLAN_LIMIT).map((r) => {
      const kind = r.kind === 'order' ? 'order' as const : 'line' as const;
      const base = { kind, workOrderId: r.work_order_id, boqItemId: r.boq_item_id };
      return {
        key: candidateKey(base),
        ...base,
        projectId: r.project_id,
        projectName: r.project_name,
        currency: r.currency,
        woNumber: r.wo_number,
        itemCode: r.item_code,
        description: r.description,
        unit: r.unit,
        earningBasis: r.earning_basis,
        contractQuantity: num(r.contract_quantity),
        acceptedQuantity: num(r.accepted_quantity),
        claimedQuantity: num(r.claimed_quantity),
        unclaimedQuantity: num(r.unclaimed_quantity),
        value: Number(r.value),
        acceptedOn: r.accepted_on,
        today: r.today,
      };
    }),
  };
}

/** Positive assessed quantity above confirmed client acceptance, one bounded read over all visible projects. */
export const UNACCEPTED_PROGRESS_LIMIT = 500;

export async function getUnacceptedProgressCandidates(projectId: string | null): Promise<UnacceptedProgressResult> {
  const { data, error } = await supabase.rpc('billing_unaccepted_progress', projectId ? { p_project: projectId } : {});
  if (error) throw toAppError(error);
  const all = data ?? [];
  return { truncated: all.length > UNACCEPTED_PROGRESS_LIMIT, rows: all.slice(0, UNACCEPTED_PROGRESS_LIMIT).map((row) => ({
    projectId: row.project_id,
    projectName: row.project_name,
    boqItemId: row.boq_item_id,
    itemCode: row.item_code,
    description: row.description,
    unit: row.unit,
    quantity: String(row.quantity),
    today: row.today,
  })) };
}

export async function getPlanSettings(): Promise<PlanSettings> {
  const [settings, months] = await Promise.all([
    supabase.from('org_billing_plan_settings').select('monthly_target, target_currency, done_not_claimed_reminder_on, done_not_claimed_after_days').maybeSingle(),
    // The month is the key of the table (with the organisation), so this order is total.
    fetchAllPages((from, to) => supabase.from('billing_plan_month_targets').select('month, target').order('month', { ascending: true }).range(from, to)),
  ]);
  if (settings.error) throw toAppError(settings.error);
  return {
    monthlyTarget: num(settings.data?.monthly_target ?? null),
    targetCurrency: settings.data?.target_currency ?? null,
    reminderOn: settings.data?.done_not_claimed_reminder_on ?? false,
    doneNotClaimedAfterDays: settings.data?.done_not_claimed_after_days ?? null,
    monthTargets: months.map((m) => ({ month: m.month, target: Number(m.target) })),
  };
}

export async function savePlanSettings(input: { monthlyTarget: number | null; targetCurrency: string | null; reminderOn: boolean }): Promise<void> {
  if (input.monthlyTarget !== null) {
    assertAmountFitsColumn(input.monthlyTarget, 'target-invalid');
    if (input.targetCurrency === null) throw new AppError('A monthly target needs a currency', 'target-currency-missing');
    assertWritableCurrency(input.targetCurrency, 'target-currency-unsupported');
  }
  const { error } = await supabase.rpc('set_billing_plan_settings', {
    p_target: nullableArg(input.monthlyTarget), p_currency: nullableArg(input.targetCurrency), p_reminder_on: input.reminderOn,
  });
  if (error) fail(error);
}

/** #2675: the reminder switch and its day limit (null = no limit). Admin/Finance only, enforced by the definer. */
export async function savePlanReminder(input: { reminderOn: boolean; afterDays: number | null }): Promise<void> {
  const { error } = await supabase.rpc('set_billing_plan_reminder', { p_reminder_on: input.reminderOn, p_after_days: nullableArg(input.afterDays) });
  if (error) fail(error);
}

export async function saveMonthTarget(month: string, target: number | null): Promise<void> {
  const { error } = await supabase.rpc('set_billing_plan_month_target', { p_month: month, p_target: nullableArg(target) });
  if (error) fail(error);
}

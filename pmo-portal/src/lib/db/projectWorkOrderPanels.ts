/**
 * db/projectWorkOrderPanels.ts — the ONE read behind the money panels under a project's Orders table (#3249).
 *
 * Before this call, plan-versus-actual, profit per discipline, the revenue plan, earned-versus-billed and the daily
 * target each read their own sources: the work orders, the billing view, the cost amounts, the finances, the plan lines,
 * the shared split, the discipline list, the discipline revenue, the earned/billed roll-up, the organisation switches,
 * the revenue plan and the daily target. `project_work_order_panels` answers all of it in one request and this module
 * hands each section to the SAME parser the individual read used, so a seeded panel renders exactly what its own read
 * would have rendered.
 */
import { supabase } from '@/src/lib/supabase/client';
import { AppError } from '@/src/lib/appError';
import { wireValidator } from '@/src/lib/wireDoc';
import { parseBillingRows, type WorkOrderBillingRow } from './workOrderBilling';
import { costAmountRowFromWire, parseCostAmountRows, parsePlanRows, planRowFromWire, parseSplitRows, splitRowFromWire } from './workOrderFinance';
import { parseDisciplineRevenueRows } from './disciplineProfit';
import { parseEarnedBilledRows } from './earnedBilled';
import { parseProjectFinances } from './revenue';
import { parseProject, type ProjectRevenuePlan } from '@/src/lib/revenuePlan';
import { parseProjectDailyTarget, type ProjectDailyTarget } from '@/src/lib/dailyTarget';
import { DEFAULT_WORKING_WEEKDAYS, type RevenuePlanSettings } from './workOrderRevenuePlan';
import type { CostAmountLine, PlanLine, SplitPercent } from '@/src/lib/workOrderPlanVsActual';
import type { CostDiscipline } from './workOrderCosts';
import type { DisciplineRevenueRow } from '@/src/lib/disciplineProfit';
import type { WorkOrderEarnedBilledRow } from '@/src/lib/earnedBilledProfit';
import type { ProjectFinances } from '@/src/lib/projectFinances';
import type { WorkOrderStatus } from './workOrders';

/** The statuses `work_orders.status` is constrained to; the wire is checked against the union before it reaches `assemble`. */
const WORK_ORDER_STATUSES: readonly WorkOrderStatus[] = ['Draft', 'Issued', 'Closed', 'Cancelled'];

/** The discipline list's own order (`listCostDisciplines`): names, then codes, case- and accent-aware — not the database's. */
const byDisciplineName = (a: CostDiscipline, b: CostDiscipline): number => a.name.localeCompare(b.name) || a.code.localeCompare(b.code);

export interface ProjectWorkOrderPanelsRead {
  /** The plan-versus-actual sources, already parsed: the roll-up itself is computed on the client, as it always was. */
  workOrders: { id: string; wo_number: string | null; title: string; status: WorkOrderStatus; currency: string }[];
  billing: WorkOrderBillingRow[];
  costAmounts: CostAmountLine[] | null;
  planLines: PlanLine[];
  split: SplitPercent[] | null;
  finances: ProjectFinances | null;
  disciplines: CostDiscipline[];
  disciplineRevenue: DisciplineRevenueRow[] | 'restricted';
  earnedBilled: WorkOrderEarnedBilledRow[] | 'restricted';
  disciplineProfitEnabled: boolean;
  revenueSettings: RevenuePlanSettings | null;
  revenuePlan: ProjectRevenuePlan | null;
  dailyTarget: ProjectDailyTarget | null;
}

const v = wireValidator('Project work order panels');

export async function readProjectWorkOrderPanels(
  projectId: string,
  flags: { cost: boolean; discipline: boolean; revenue: boolean },
): Promise<ProjectWorkOrderPanelsRead> {
  const { data, error } = await supabase.rpc('project_work_order_panels', {
    p_project_id: projectId,
    p_include_cost: flags.cost,
    p_include_discipline: flags.discipline,
    p_include_revenue: flags.revenue,
  });
  if (error) throw new AppError(error.message, error.code);
  const read = v.rec(data, 'panels');

  const workOrders = flags.cost ? v.arr(read.workOrders, 'workOrders').map((value) => {
    const o = v.rec(value, 'workOrder');
    return {
      id: v.str(o.id, 'workOrder.id'),
      wo_number: v.strOrNull(o.wo_number, 'workOrder.wo_number'),
      title: v.str(o.title, 'workOrder.title'),
      status: v.oneOf(o.status, WORK_ORDER_STATUSES, 'workOrder.status'),
      currency: v.str(o.currency, 'workOrder.currency'),
    };
  }) : [];
  const billing = flags.cost
    ? await parseBillingRows(v.arr(read.billing, 'billing').map((value) => v.rec(value, 'billingRow')), false)
    : [];
  const costAmounts = flags.cost
    ? parseCostAmountRows(v.arr(read.costAmounts, 'costAmounts').map((value) => costAmountRowFromWire(v.rec(value, 'costAmount'))))
    : null;
  const planLines = flags.cost
    ? parsePlanRows(v.arr(read.planLines, 'planLines').map((value) => planRowFromWire(v.rec(value, 'planLine'))))
    : [];
  const split = flags.cost
    ? parseSplitRows(v.arr(read.sharedSplit, 'sharedSplit').map((value) => splitRowFromWire(v.rec(value, 'sharedSplitRow'))))
    : null;
  const financesRaw = read.finances == null ? null : v.rec(read.finances, 'finances');
  const finances = financesRaw ? parseProjectFinances(financesRaw, projectId) : null;
  const disciplines = flags.discipline
    ? v.arr(read.disciplines, 'disciplines').map((value) => {
      const d = v.rec(value, 'discipline');
      return { id: v.str(d.id, 'discipline.id'), code: v.str(d.code, 'discipline.code'), name: v.str(d.name, 'discipline.name') };
    }).sort(byDisciplineName)
    : [];
  const disciplineRevenue = flags.discipline
    ? parseDisciplineRevenueRows(v.arr(read.disciplineRevenue, 'disciplineRevenue').map((value) => v.rec(value, 'disciplineRevenueRow')))
    : [];
  const earnedBilled = flags.discipline
    ? parseEarnedBilledRows(v.arr(read.earnedBilled, 'earnedBilled').map((value) => v.rec(value, 'earnedBilledRow')))
    : [];
  const revenueSettingsRaw = flags.revenue && read.revenueSettings != null ? v.rec(read.revenueSettings, 'revenueSettings') : null;
  const revenueSettings: RevenuePlanSettings | null = revenueSettingsRaw
    ? {
      enabled: revenueSettingsRaw.enabled === true,
      workingWeekdays: Array.isArray(revenueSettingsRaw.working_weekdays) ? revenueSettingsRaw.working_weekdays.map(Number) : [...DEFAULT_WORKING_WEEKDAYS],
    }
    : null;
  const revenuePlanRaw = flags.revenue && read.revenuePlan != null ? v.rec(read.revenuePlan, 'revenuePlan') : null;
  const dailyTargetRaw = flags.revenue && read.dailyTarget != null ? v.rec(read.dailyTarget, 'dailyTarget') : null;

  return {
    workOrders,
    billing,
    costAmounts,
    planLines,
    split,
    finances,
    disciplines,
    disciplineRevenue,
    earnedBilled,
    disciplineProfitEnabled: read.disciplineProfitEnabled === true,
    revenueSettings,
    revenuePlan: revenuePlanRaw ? parseProject(revenuePlanRaw) : null,
    dailyTarget: dailyTargetRaw ? parseProjectDailyTarget(dailyTargetRaw) : null,
  };
}

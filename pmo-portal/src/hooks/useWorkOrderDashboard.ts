import { workOrderFinanceRepository } from "@/src/lib/repositories/workOrderFinance";
import { useContext, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { ProjectMoneyScopeContext } from './useProjectMoneyScope';
import { useOrgQuery } from './useOrgQuery';
import { useAllWorkOrders, useProjectWorkOrders } from './useWorkOrders';
import { useBoqItems } from './useProgressBilling';
import { useProjectWorkOrderLines, useWorkOrderAcceptances } from './useWorkOrderAcceptances';
import { useWorkOrderBilling } from './useWorkOrderBilling';
import { useDashboardOpenSteps } from './useBillingSteps';
import { useOpenCloseoutDue } from './useCloseoutChecklist';
import { useCostDisciplines } from './useWorkOrderCosts';
import { useProjectOrdersTable } from './useProjectOrdersTable';
import { workOrderDashboardRepository } from '@/src/lib/repositories/workOrderDashboard';
import type { WorkOrderBoardProgress } from '@/src/lib/db/workOrderDashboard';
import { buildDashboardRows, type DashboardRow, type DashboardWorkOrder } from '@/src/lib/workOrderDashboard';
import { closeoutOverdueByWorkOrder, orgToday } from '@/src/lib/checklistDue';
import { getActiveOrgTimezone } from '@/src/lib/locale/activeLocale';

export type CostState = 'shown' | 'hidden';

/**
 * The work-order dashboard's rows (#2805), for every work order the reader may see or for one project. A fixed set of
 * reads whatever the row count: the work orders, their contract lines, the allocated contract items, confirmed
 * acceptances, billing, billing steps and close-out items, each one request (paged by thousands). Cost is the
 * direct-cost and budget roll-up for the projects in view, fetched as a batch.
 * Billing needs the invoice view right and cost the plan view right, exactly as on the work-order page.
 */
export function useWorkOrderDashboard(projectId?: string, costProjectIds?: readonly string[], detailsEnabled = true) {
  const may = usePermission();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const scoped = Boolean(projectId);
  const pid = projectId ?? '';
  // On a project page outside the reader's money scope (DD-R1125-14) the board reads like one for a role with no money.
  const moneyInScope = useContext(ProjectMoneyScopeContext);
  const canBilling = may('view', 'salesInvoice') && moneyInScope;
  const canPlan = may('view', 'workOrderPlan') && moneyInScope;
  const projectTable = useProjectOrdersTable(pid, scoped);

  const allOrders = useAllWorkOrders(!scoped);
  const projectOrders = useProjectWorkOrders(pid, false);
  // The list's three progress sets arrive in one read (2891); each is handed on like a read of its own.
  const allProgress = useOrgQuery(['work-order-dashboard', 'progress'], workOrderDashboardRepository.progress, { enabled: !scoped && detailsEnabled });
  const part = <K extends keyof WorkOrderBoardProgress>(key: K) => ({
    data: allProgress.data?.[key], isPending: allProgress.isPending, isError: allProgress.isError, refetch: allProgress.refetch,
  });
  const allLines = part('lines');
  const allItems = part('items');
  const allAcceptances = part('acceptances');
  const allBilling = useOrgQuery(['work-order-dashboard', 'billing'], workOrderDashboardRepository.billing, { enabled: !scoped && canBilling && detailsEnabled });
  const projectLines = useProjectWorkOrderLines('');
  const projectItems = useBoqItems('');
  const projectAcceptances = useWorkOrderAcceptances('');
  const projectBilling = useWorkOrderBilling('', false);
  const steps = useDashboardOpenSteps(projectId, !scoped && detailsEnabled);
  const closeout = useOpenCloseoutDue(!scoped && detailsEnabled);
  const disciplines = useCostDisciplines(!scoped && detailsEnabled);

  const orders = scoped ? projectOrders : allOrders;
  const lines = scoped ? projectLines : allLines;
  const items = scoped ? projectItems : allItems;
  const acceptances = scoped ? projectAcceptances : allAcceptances;
  const billing = scoped ? projectBilling : allBilling;

  const workOrders = useMemo<DashboardWorkOrder[]>(() => (orders.data ?? []).map((o) => ({
    id: o.id, wo_number: o.wo_number, title: o.title, status: o.status, project_id: o.project_id,
    project_name: 'project_name' in o ? (o.project_name as string | null) : null, start_date: o.start_date, end_date: o.end_date,
    order_value: o.order_value, currency: o.currency,
  })), [orders.data]);

  // A project tab or filter names its projects up front; the module list uses null for every visible project.
  const costIds = useMemo<readonly string[] | null>(
    () => scoped ? [pid] : costProjectIds ? [...new Set(costProjectIds)].sort() : null,
    [scoped, pid, costProjectIds],
  );
  const costsEligible = !scoped && Boolean(orgId) && canPlan && (costIds === null || costIds.length > 0);
  const readCosts = detailsEnabled && costsEligible;
  const costRead = useQuery({
    queryKey: ['work-order-plan-vs-actual', orgId, 'dashboard', costIds ?? 'all', currentUser?.id, currentUser?.role],
    queryFn: () => workOrderFinanceRepository.dashboardCosts(costIds),
    enabled: readCosts,
  });
  const cost = useMemo(() => costRead.data ? new Map(costRead.data.map(({ workOrderId, ...figures }) => [workOrderId, figures])) : undefined,
    [costRead.data]);
  const costState: CostState = !canPlan || costRead.data === null ? 'hidden' : 'shown';

  const today = orgToday(new Date(), getActiveOrgTimezone());
  const rows = useMemo<DashboardRow[]>(() => buildDashboardRows({
    workOrders,
    lines: lines.data,
    items: items.data,
    acceptances: acceptances.data?.filter((a) => a.status === 'Confirmed'),
    billing: canBilling ? billing.data : undefined,
    cost: costState === 'shown' ? cost : undefined,
    steps: steps.data,
    closeoutOverdue: closeoutOverdueByWorkOrder(closeout.data ?? [], today),
    today,
  }), [workOrders, lines.data, items.data, acceptances.data, billing.data, canBilling, cost, costState, steps.data, closeout.data, today]);

  if (scoped) return {
    rows: projectTable.data?.rows ?? [],
    disciplines: projectTable.data?.disciplines ?? [],
    isPending: projectTable.isPending,
    isError: projectTable.isError,
    error: projectTable.error,
    refetch: projectTable.refetch,
    figuresPending: projectTable.isPending,
    exceptionPending: projectTable.isPending,
    costPending: canPlan && projectTable.isPending,
    exceptionError: projectTable.isError,
    costError: projectTable.isError || projectTable.data?.costError === true,
    disciplinePending: projectTable.isPending,
    disciplineError: projectTable.isError,
    progressError: projectTable.isError,
    figuresError: projectTable.isError || projectTable.data?.costError === true,
    retryFigures: projectTable.refetch,
    canBilling,
    costState: canPlan ? 'shown' as const : 'hidden' as const,
    lists: projectTable.data?.lists,
  };
  return {
    rows,
    isPending: orders.isPending,
    isError: orders.isError,
    error: orders.error,
    refetch: () => { void orders.refetch(); },
    /** Figures still arriving: their cells read as loading rather than blank. */
    figuresPending: lines.isPending || items.isPending || acceptances.isPending || (canBilling && billing.isPending) || (costsEligible && costRead.isPending),
    exceptionPending: steps.isPending || closeout.isPending,
    costPending: costsEligible && costRead.isPending,
    exceptionError: steps.isError || closeout.isError,
    costError: costsEligible && costRead.isError,
    billingError: canBilling && billing.isError,
    disciplinePending: allProgress.isPending || disciplines.isPending,
    disciplineError: allProgress.isError || disciplines.isError,
    progressError: allProgress.isError,
    figuresError: lines.isError || items.isError || acceptances.isError || (canBilling && billing.isError) || steps.isError || closeout.isError || (readCosts && costRead.isError),
    retryFigures: () => {
      for (const q of [lines, items, acceptances, billing, steps, closeout]) void q.refetch();
      if (readCosts) void costRead.refetch();
      if (disciplines.isError) void disciplines.refetch();
    },
    canBilling,
    costState,
    disciplines: disciplines.data ?? [],
    lists: undefined,
  };
}

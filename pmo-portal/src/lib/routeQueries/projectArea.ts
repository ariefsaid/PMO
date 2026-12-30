import { repositories, type ProcurementWithRefs } from '@/src/lib/repositories';
import { MONEY_QUERY_OPTIONS } from '@/src/lib/queryPolicies';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import type { IncidentStatus } from '@/src/lib/db/incidents';
import type { ProjectOrdersViewer } from './useWorkOrders';

/**
 * The keys and reads the project page's sections share with the early route read (`projectAreaReads`), so a read
 * started with the navigation is the one the section finds when its code arrives.
 */

/** `rowsOnly`: the list's rows without the open-commitment figures, under its own key. */
export const projectProcurementsQuery = (orgId: string | undefined, projectId: string | null | undefined, rowsOnly = false) => ({
  queryKey: ['procurements', orgId, rowsOnly ? 'by-project-rows' : 'by-project', projectId],
  queryFn: ({ signal }: { signal: AbortSignal }): Promise<ProcurementWithRefs[]> => (rowsOnly
    ? repositories.procurement.listByProject(projectId as string, signal, { openCommitments: false })
    : repositories.procurement.listByProject(projectId as string, signal)),
});

export const erpPurchasesQuery = (orgId: string | undefined, projectId?: string) => ({
  queryKey: ['erp-purchases', orgId, projectId ?? null],
  queryFn: () => repositories.erpPurchases.list(projectId),
});

/** Materials used by one project over the given days. The server leaves the values out for a person who may not see prices. */
export const projectConsumptionQuery = (orgId: string | undefined, projectId: string, from: string, to: string) => ({
  queryKey: ['stock-consumption', orgId, projectId, from, to],
  queryFn: () => repositories.stock.consumption.report(projectId, from, to),
});

/** The accounting documents that are in no purchase (set-aside ones left out). */
export const erpOrphansQuery = (orgId: string | undefined, projectId?: string) => ({
  queryKey: ['erp-purchases', orgId, projectId ?? null, 'orphans'],
  queryFn: () => repositories.erpPurchases.listOrphans(projectId),
});

export const salesInvoicesQuery = (orgId: string | undefined, projectId?: string) => ({
  queryKey: ['salesInvoices', orgId, projectId ?? 'all'],
  queryFn: (): Promise<SalesInvoiceRow[]> => repositories.revenue.listInvoices(projectId ? { projectId } : undefined),
  ...MONEY_QUERY_OPTIONS,
});

export interface IncidentsPageArgs { page: number; pageSize: number; status?: IncidentStatus; search?: string; overdue?: boolean; projectId?: string; workOrderId?: string }

export const incidentsPageQuery = (orgId: string | undefined, args: IncidentsPageArgs) => ({
  queryKey: ['incidents', orgId, 'page', args.status ?? 'all', args.search ?? '', args.overdue ? 'overdue' : 'any', args.projectId ?? '', args.workOrderId ?? '', args.page, args.pageSize],
  queryFn: () => repositories.incident.listPage(args),
});

export const incidentsCountQuery = (orgId: string | undefined, scope: { projectId?: string; workOrderId?: string }) => ({
  queryKey: ['incidents', orgId, 'count', scope.projectId ?? '', scope.workOrderId ?? ''],
  queryFn: () => repositories.incident.count({ projectId: scope.projectId, workOrderId: scope.workOrderId }),
});

/** The Tasks tab's task read, under its own key (the page's `useTasks(..., { tab: true })`). */
export const projectTasksTabQuery = (orgId: string | undefined, projectId: string) => ({
  queryKey: ['tasks', orgId, projectId, 'tab'] as const,
  queryFn: () => repositories.task.listTab(projectId),
});

export const milestonesQuery = (orgId: string | undefined, projectId: string) => ({
  queryKey: ['milestones', orgId, projectId] as const,
  queryFn: () => repositories.milestone.list(projectId),
});

/** The Budget tab's two reads. They carry prices: start them only where the page does. */
export const budgetKey = (orgId: string | undefined, projectId: string) => ['budget', orgId, projectId] as const;
export const budgetVersionsKey = (orgId: string | undefined, projectId: string) => ['budget-versions', orgId, projectId] as const;
export const projectBudgetQuery = (orgId: string | undefined, projectId: string) => ({
  queryKey: budgetKey(orgId, projectId),
  queryFn: () => repositories.budget.deriveProjectBudget(projectId),
});
export const budgetVersionsQuery = (orgId: string | undefined, projectId: string) => ({
  queryKey: budgetVersionsKey(orgId, projectId),
  queryFn: () => repositories.budget.listVersions(projectId),
});

/** The caller's own projects for money (actor_money_projects), read once per session. Both the project page and the early route read use this key. */
export const moneyScopeQuery = (userId: string | undefined) => ({
  queryKey: ['money-projects', userId] as const,
  queryFn: () => repositories.projectMoney.ownProjectIds(),
  staleTime: 5 * 60_000,
});

/** The Orders tab's table. `billing` and `cost` are the caller's rights to those figures on this project; they are part of the key. */
export const projectOrdersTableQuery = (user: { orgId: string | undefined; id: string | undefined; role: string | undefined }, projectId: string, billing: boolean, cost: boolean) => ({
  queryKey: ['work-order-plan-vs-actual', user.orgId, 'project-table', projectId, user.id, user.role, billing, cost] as const,
  queryFn: () => import('@/src/lib/repositories/workOrderDashboard').then(({ workOrderDashboardRepository }) => workOrderDashboardRepository.project(projectId, billing, cost)),
});

/** The lower parts of the Contract section: the drawdown card and the customer orders' lines and acceptances. */
/** The project's customer orders (the page's `useProjectWorkOrders`). */
export const projectWorkOrdersQuery = (user: ProjectOrdersViewer | null | undefined, projectId: string) => ({
  queryKey: ['work-orders', user?.org_id, projectId, user?.id, user?.role, user?.manager_id],
  queryFn: () => repositories.workOrder.list(projectId),
  enabled: Boolean(user?.org_id) && Boolean(projectId),
});

/** The project's document register (the page's `useDocuments`). */
export const projectDocumentsQuery = (orgId: string | undefined, projectId: string) => ({
  queryKey: ['project-documents', orgId, projectId],
  queryFn: () => repositories.document.list(projectId),
});

export const projectDrawdownQuery = (orgId: string | undefined, projectId: string) => ({
  queryKey: ['project-drawdown', orgId, projectId] as const,
  queryFn: () => repositories.workOrder.drawdown(projectId),
});
export const projectWorkOrderLinesQuery = (orgId: string | undefined, projectId: string) => ({
  queryKey: ['work-order-lines', orgId, 'project', projectId] as const,
  queryFn: () => repositories.workOrderAcceptance.listProjectLines(projectId),
});
export const projectAcceptancesQuery = (orgId: string | undefined, projectId: string) => ({
  queryKey: ['work-order-acceptances', orgId, projectId] as const,
  queryFn: () => repositories.workOrderAcceptance.listByProject(projectId),
});

/** Incoming payments, all or narrowed to one customer or invoice. */
export const incomingPaymentsQuery = (orgId: string | undefined, customerId?: string, salesInvoiceId?: string) => ({
  queryKey: ['incomingPayments', orgId, customerId ?? 'all', salesInvoiceId ?? 'all-invoices'],
  queryFn: () => repositories.revenue.listPayments({
    ...(customerId ? { customerId } : {}),
    ...(salesInvoiceId ? { salesInvoiceId } : {}),
  }),
});

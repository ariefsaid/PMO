import { projectWorkOrdersQuery, type ProjectOrdersViewer } from './routeQueries/useWorkOrders';
import { billingReconciliationPageQuery, claimBillingTraceQuery } from './routeQueries/useBillingStages';
import { projectClaimsQuery } from './routeQueries/useProgressBilling';
import { projectQuery } from './routeQueries/useProjects';
import { taskQuery } from './routeQueries/useTasks';
import { workOrderAcceptancesQuery, workOrderAllocationsQuery, workOrderQuery } from './routeQueries/useWorkOrderRecord';
import { isPriceVisibilityResolved } from './priceReadPath';
import { projectOverviewFlags, type ProjectOverviewAccess } from '@/src/auth/projectOverviewAccess';
import { moneyScoped, projectMoneyInScope } from '@/src/auth/policy';
import type { QueryClient } from '@tanstack/react-query';
import { projectBudgetPositionsQuery, projectOverviewQuery } from './projectRouteQueries';
import { recordHistoryQuery } from './recordHistoryQuery';

export function preloadProjectActivity(client: QueryClient, orgId: string, projectId: string): void {
  if (!orgId || !projectId) return;
  void client.prefetchInfiniteQuery(recordHistoryQuery(orgId, 'project', projectId, true));
}

/** Navigation uses the hooks' query factories and resolved real-role policy. */
export function preloadProjectHeader(client: QueryClient, orgId: string, projectId: string, access?: ProjectOverviewAccess): void {
  if (!orgId || !projectId || !access?.realRole || !isPriceVisibilityResolved()) return;
  void client.prefetchQuery(projectQuery(orgId, projectId));
  if (access.may("view", "salesInvoice")) {
    void client.prefetchQuery(projectBudgetPositionsQuery(orgId, [projectId]));
  }
}

export function preloadProjectOverview(client: QueryClient, orgId: string, projectId: string, access?: ProjectOverviewAccess): void {
  if (!orgId || !projectId || !access?.realRole) return;
  // #3392: the project row read is price-free — `projects` is not a maskable table and its select embeds
  // only companies and profiles — so it starts while the price answer is still in flight. The overview and
  // budget reads carry prices, so they still wait for the answer (the shell re-fires this preload the
  // moment it resolves, so they start without a navigation).
  void client.prefetchQuery(projectQuery(orgId, projectId));
  if (!isPriceVisibilityResolved()) return;
  if (moneyScoped(access.realRole, access.builtInRoleKey)) {
    // The screen evaluates this same policy from the project and its cached stand-in list.
    // A cold or unresolved scope cannot safely start a money-bearing overview on navigation;
    // the mounted screen will read the appropriate overview once it knows the project.
    const project = client.getQueryData<{ id: string; project_manager_id?: string | null; deputy_manager_id?: string | null }>(projectQuery(orgId, projectId).queryKey) ?? { id: projectId };
    const ownProjects = access.userId ? client.getQueryData<string[]>(['money-projects', access.userId]) : undefined;
    if (!projectMoneyInScope(access.realRole, access.builtInRoleKey, access.userId, project, ownProjects)) return;
  }
  void client.prefetchQuery(projectOverviewQuery(client, orgId, projectId, projectOverviewFlags(access)));
  if (access.may('view', 'salesInvoice')) {
    void client.prefetchQuery(projectBudgetPositionsQuery(orgId, [projectId]));
  }
}

export function preloadTask(client: QueryClient, orgId: string, id: string): void {
  void client.prefetchQuery(taskQuery(orgId, id));
  void client.fetchQuery(taskQuery(orgId, id)).then((row) => {
    if (!row) return;
    if (row.project_id) void client.prefetchQuery(projectQuery(orgId, row.project_id));
    if (row.work_order_id) void client.prefetchQuery(workOrderQuery(orgId, row.work_order_id));
  }).catch(() => {
    // Mounted queries own retries and error states.
  });
}

export function preloadWorkOrder(client: QueryClient, orgId: string, id: string, options: { primaryOnly?: boolean } = {}): void {
  // #3063: except on Checks, the page's own reads start WITH the navigation — the record, its
  // allocations with their contract lines in one read; the record names the project, so the BAST list starts
  // the moment it lands (still ahead of the page chunk), not one render behind the mounted page. Mounted
  // queries dedupe onto these cache entries. #3249: the record carries its project and its counts, so there
  // is no project read and no list read to start for them.
  void client.prefetchQuery(workOrderQuery(orgId, id));
  if (options.primaryOnly) return;
  void client.prefetchQuery(workOrderAllocationsQuery(orgId, id));
  void client.fetchQuery(workOrderQuery(orgId, id)).then((row) => {
    if (!row) return;
    void client.prefetchQuery(workOrderAcceptancesQuery(orgId, row.project_id, id));
  }).catch(() => {
    // Mounted queries own retries and error states.
  });
}

export function preloadProjectOrders(client: QueryClient, orgId: string, projectId: string, _canViewPlan: boolean, viewer?: ProjectOrdersViewer): void {
  void client.prefetchQuery(projectQuery(orgId, projectId));
  if (viewer) void client.prefetchQuery(projectWorkOrdersQuery(viewer, projectId));
}

function preloadProjectAndOrders(client: QueryClient, orgId: string, projectId: string, viewer?: ProjectOrdersViewer): void {
  void client.prefetchQuery(projectQuery(orgId, projectId));
  if (viewer) void client.prefetchQuery(projectWorkOrdersQuery(viewer, projectId));
}

/** The contract tab's shared project and work-order list reads. */
export function preloadContractProject(client: QueryClient, orgId: string, projectId: string, _canViewBilling: boolean, viewer?: ProjectOrdersViewer): void {
  preloadProjectAndOrders(client, orgId, projectId, viewer);
}

export function preloadClaimDrawer(client: QueryClient, orgId: string, projectId: string, claimId: string): void {
  void client.prefetchQuery(projectQuery(orgId, projectId));
  void client.prefetchQuery(projectClaimsQuery(orgId, projectId));
  void client.prefetchQuery(claimBillingTraceQuery(orgId, claimId, projectId));
}

export function preloadOrderReconciliation(client: QueryClient, orgId: string, projectId: string, workOrderId: string, viewer?: ProjectOrdersViewer): void {
  preloadProjectAndOrders(client, orgId, projectId, viewer);
  void client.prefetchQuery(billingReconciliationPageQuery(orgId, projectId, 0, workOrderId));
}

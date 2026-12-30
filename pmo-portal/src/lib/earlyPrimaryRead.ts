import type { QueryClient } from '@tanstack/react-query';
import type { Role } from '@/src/auth/AuthContext';
import { sessionTokenMatchesUser } from './earlyRouteRead';
import { createSessionReadClient } from './supabase/client';
import { projectQuery, projectsQuery } from './routeQueries/useProjects';
import { dashboardQuery } from './routeQueries/useDashboard';
import { homeNeedsQuery } from './routeQueries/useHomeNeeds';
import { wrap } from './repositories/repositoryErrors';
import { financeHubKey } from './finance/financeHubKey';
import { inboxKey } from './approvals/inboxKey';
import { CompanyDashboard, EngineerDashboard } from '@/src/components/dashboard/roleHomes';
import { homeTasksQuery, myTasksPageQuery, myTasksQuery } from './routeQueries/useMyTasks';
import { timesheetVisibleRange, timesheetWeek, timesheetWindowFloor, timesheetsQuery } from './routeQueries/useTimesheets';
import { companiesPageQuery, contactsPageQuery, companyPageArgs, contactPageArgs } from './routeQueries/useDirectories';
import { FEATURE_ENV_DEFAULT, type ResolvedFeatureSet } from './features';
import { can, isDeliveryRole, listsOwnProjectsOnly } from '@/src/auth/policy';
import { expensePageQuery } from './routeQueries/useExpenseClaims';
import { stockOnHandPageQuery } from './routeQueries/useStockOnHand';
import { projectListHealthQuery } from './routeQueries/projectListHealth';
import { projectKeys } from '@/src/hooks/projectQueryKeys';
import { procurementsKey } from '@/src/hooks/approvalsQueryKeys';
import { canShowProcurementHeadline, orphanTabRoles, procurementHeadlineKey } from './procurement/procurementHeadline';
import { projectAreaReads, projectTabCountReads } from './projectAreaReads';
import { PAGE_FIRST_READ_PATHS, RECORD_FIRST_READ } from './routeQueries/pageFirstReadPaths';
import { erpOrphansQuery, moneyScopeQuery } from './routeQueries/projectArea';
import { recordHistoryQuery } from './recordHistoryQuery';
import { repositories } from './repositories';
import { preloadRepository } from './repositories/lazyRepository';
import { SESSION_QUERY_OPTIONS } from './queryPolicies';
import { allWorkOrdersQuery, workOrderQuery } from './routeQueries/useWorkOrderRecord';

const homeReadByRole: Partial<Record<Role, 'company' | 'manager' | 'engineer'>> = {
  Admin: 'company', Executive: 'company', Finance: 'company', 'Project Manager': 'manager', Engineer: 'engineer',
};
const projectManagerRole = 'Project Manager';

export interface EarlyIdentity {
  userId: string;
  orgId: string;
  role: Role | null;
  profileRole: Role;
  builtInRoleKey?: string | null;
  /** Part of the key of the project's orders read, so the early read and the page's own read are one. */
  managerId?: string | null;
  token: string;
  invitePending: boolean;
  lightAccount?: boolean;
  isCurrent: () => boolean;
}

export function prefetch<T>(client: QueryClient, identity: Pick<EarlyIdentity, 'isCurrent'>, query: { queryKey: readonly unknown[]; queryFn: (context: { signal: AbortSignal; client: QueryClient }) => Promise<T>; staleTime?: number; initialPageParam?: unknown }): Promise<void> {
  const { initialPageParam, ...plain } = query;
  const options = {
    ...plain,
    retry: false,
    queryFn: async (context: { signal: AbortSignal; client: QueryClient }) => {
      if (!identity.isCurrent()) throw new Error('Session changed');
      const result = await query.queryFn(context);
      if (!identity.isCurrent()) throw new Error('Session changed');
      return result;
    },
  };
  // A paged list must start as one: the library wraps the answer in its page list, and wraps a ready-made page list twice
  // when the page's hook created the query first.
  return 'initialPageParam' in query
    ? client.prefetchInfiniteQuery({ ...options, initialPageParam })
    : client.prefetchQuery(options);
}

export function prefetchPrimaryRoute(client: QueryClient, href: string, identity: EarlyIdentity | undefined): void {
  if (!identity?.orgId || identity.invitePending || identity.lightAccount || !identity.isCurrent() || !sessionTokenMatchesUser(identity.token, identity.userId)) return;
  let url: URL;
  try { url = new URL(href, 'http://localhost'); } catch { return; }
  // This old address only forwards to the Purchases tab (pages/ErpPurchases.tsx).
  if (url.pathname === '/erp-purchases') url = new URL('/procurement?tab=orphans', url);
  const sessionClient = () => createSessionReadClient(identity.token);
  const path = url.pathname.replace(/\/$/, '') || '/';
  // The home page holds one file per kind of home, so the role picks which one starts here.
  if (path === '/' && identity.role && homeReadByRole[identity.role] === 'company') CompanyDashboard.preload().catch(() => undefined);
  if (path === '/' && identity.role && homeReadByRole[identity.role] === 'engineer') EngineerDashboard.preload().catch(() => undefined);
  const startMyTasks = () => prefetch(client, identity, { ...myTasksQuery(identity.orgId, identity.userId), queryFn: () => import('./repositories/tasks').then(({ sessionTaskReads }) => sessionTaskReads.listByAssignee(sessionClient(), identity.userId)) });
  const startHomeTasks = () => prefetch(client, identity, { ...homeTasksQuery(identity.orgId, identity.userId), queryFn: () => import('./repositories/tasks').then(({ sessionTaskReads }) => sessionTaskReads.myHome(sessionClient())) });
  const startPageReads = () => {
    // The Calendar reads the same month whatever its filters are; every other page here starts only without filters.
    if (url.search && path !== '/calendar') return;
    void import('./routeQueries/pageFirstReads').then(({ startPageFirstReads }) => startPageFirstReads(client, identity, path, (query) => prefetch(client, identity, query), url.searchParams)).catch(() => undefined);
  };
  if (path === '/my-tasks') {
    void Promise.all([import('./myTasksAddress'), import('@/src/hooks/useOrgToday')]).then(([{ myTasksPageInput }, { orgDayNow }]) => {
      if (!identity.isCurrent()) return;
      const input = myTasksPageInput(url.searchParams, orgDayNow());
      prefetch(client, identity, { ...myTasksPageQuery(identity.orgId, identity.userId, input), queryFn: () => import('./repositories/tasks').then(({ sessionTaskReads }) => sessionTaskReads.listMyPage(sessionClient(), input)) });
    }).catch(() => undefined);
    return;
  }
  if (path === '/administration/integrations' || path === '/administration/accounting') {
    const integrations = path === '/administration/integrations';
    const viewer = { realRole: identity.profileRole, builtInRoleKey: identity.builtInRoleKey ?? null };
    if (!(integrations ? can('manage', 'integration', viewer) : can('view', 'user', viewer))) return;
    // Only a page's first read starts here; its own hook owns every later one.
    const context = { orgId: identity.orgId, hash: url.hash, isCurrent: identity.isCurrent, start: (query: Parameters<typeof prefetch>[2]) => client.getQueryState(query.queryKey)?.data === undefined ? prefetch(client, identity, query) : Promise.resolve() };
    // Loaded on demand: every page would download it otherwise.
    void import('./routeQueries/adminFirstReads').then(({ startAccountingReads, startIntegrationsReads }) => {
      if (!identity.isCurrent()) return;
      if (integrations) void startIntegrationsReads(client, context);
      else startAccountingReads(client, context);
    }).catch(() => undefined);
    return;
  }
  if (path === '/expenses') {
    if (!can('view', 'expenseClaim', { realRole: identity.profileRole, builtInRoleKey: identity.builtInRoleKey ?? null })) return;
    void import('./expenses/expensePageFilters').then(({ expenseRouteFilters }) => {
      if (!identity.isCurrent()) return;
      const { filters, page } = expenseRouteFilters(url.searchParams);
      prefetch(client, identity, { ...expensePageQuery(identity.orgId, filters, page), queryFn: () => import('./repositories/expenseClaims').then(({ sessionExpenseReads }) => sessionExpenseReads.page(sessionClient(), filters, page)) });
    }).catch(() => undefined);
    return;
  }
  if (path === '/stock') {
    const features = client.getQueryData<ResolvedFeatureSet>(['orgFeatures', 'own', identity.orgId]);
    if (!features || !(features.display.stock ?? FEATURE_ENV_DEFAULT.stock) || url.searchParams.get('belowReorder') === '1' || url.searchParams.get('kind')) return;
    const warehouseId = url.searchParams.get('warehouse') ?? '';
    const includeZero = url.searchParams.get('zero') === '1';
    const search = (url.searchParams.get('q') ?? '').trim();
    const tag = url.searchParams.get('tag') ?? '';
    const page = Math.max(1, Number.parseInt(url.searchParams.get('page') ?? '', 10) || 1);
    const filters = { ...(warehouseId ? { warehouseId } : {}), ...(includeZero ? { includeZero: true } : {}), ...(search ? { search } : {}), ...(tag ? { tag } : {}), page, pageSize: 25 };
    prefetch(client, identity, { ...stockOnHandPageQuery(identity.orgId, filters), queryFn: () => import('./repositories/stock').then(({ sessionStockReads }) => sessionStockReads.onHandPage(sessionClient(), filters)) });
    return;
  }
  if (path === '/work-orders' && url.searchParams.get('view') === 'materials') {
    const features = client.getQueryData<ResolvedFeatureSet>(['orgFeatures', 'own', identity.orgId]);
    const materialsOn = (features?.display.stock ?? FEATURE_ENV_DEFAULT.stock) || can('view', 'clientRequisition', { realRole: identity.profileRole, builtInRoleKey: identity.builtInRoleKey ?? null });
    if (materialsOn) {
      if (!client.getQueryData(projectKeys.all(identity.orgId))) prefetch(client, identity, { queryKey: [...projectKeys.all(identity.orgId), 'picker'], queryFn: () => import('./repositories/projects').then(({ sessionProjectReads }) => sessionProjectReads.listPickerOptions(sessionClient())) });
    } else {
      prefetch(client, identity, { ...allWorkOrdersQuery(identity.orgId, identity.userId, identity.profileRole), queryFn: () => import('./repositories/workOrders').then(({ sessionWorkOrderReads }) => sessionWorkOrderReads.listAll(sessionClient())) });
    }
    return;
  }
  if (path === '/finance') {
    if (!can('view', 'finance', { realRole: identity.profileRole, builtInRoleKey: identity.builtInRoleKey ?? null })) return;
    prefetch(client, identity, { queryKey: financeHubKey(identity.orgId), queryFn: () => import('./db/financeHub').then(({ getFinanceHubFigures }) => wrap(() => getFinanceHubFigures(sessionClient()))) });
    return;
  }
  if (path === '/procurement') {
    const features = client.getQueryData<ResolvedFeatureSet>(['orgFeatures', 'own', identity.orgId]);
    const orphans = url.searchParams.get('tab') === 'orphans' && orphanTabRoles.has(identity.profileRole);
    if (!features || !(features.display.procurement ?? FEATURE_ENV_DEFAULT.procurement)
      // An Engineer has no Purchases link but does have the page: their own requests, which the database narrows.
      || !(isDeliveryRole(identity.profileRole) || can('view', 'procurement', { realRole: identity.profileRole, builtInRoleKey: identity.builtInRoleKey ?? null }))) return;
    if (orphans) { prefetch(client, identity, erpOrphansQuery(identity.orgId)); return; }
    // The Project Manager list resolves scope and rights together in the first page.
    if (identity.profileRole === projectManagerRole) {
      prefetch(client, identity, { queryKey: ['procurements', identity.orgId, 'scoped-first', identity.userId], queryFn: ({ signal }) => import('./repositories/procurement').then(({ sessionProcurementReads }) => sessionProcurementReads.scopedPage(sessionClient(), signal)) });
      return;
    }
    // The answer that narrows an Engineer's rows, read beside them rather than when the page mounts.
    if (isDeliveryRole(identity.profileRole) && !client.getQueryState(['purchase-case-read', identity.orgId])) {
      prefetch(client, identity, { queryKey: ['purchase-case-read', identity.orgId], queryFn: () => repositories.procurement.mayReadPurchaseCases(), ...SESSION_QUERY_OPTIONS });
    }
    const fullQuery = client.getQueryState(procurementsKey(identity.orgId, true, true));
    if (canShowProcurementHeadline(identity.profileRole, url.search) && !fullQuery?.data && fullQuery?.fetchStatus !== 'fetching') {
      prefetch(client, identity, { queryKey: procurementHeadlineKey(identity.orgId), queryFn: ({ signal }) => import('./repositories/procurement').then(({ sessionProcurementReads }) => sessionProcurementReads.headline(sessionClient(), signal)) });
      return;
    }
    const restricted = listsOwnProjectsOnly(identity.profileRole, identity.builtInRoleKey);
    const order = client.getQueryState<boolean>(['may-order-purchases', identity.orgId]);
    const caseRead = client.getQueryState<boolean>(['purchase-case-read', identity.orgId]);
    if (restricted && (!order || !caseRead || order.status === 'pending' || caseRead.status === 'pending')) return;
    const scopeUserId = restricted && order?.data !== true && caseRead?.data !== true ? identity.userId : undefined;
    const opts = { withRefs: true, withSharedDetails: true, ...(scopeUserId ? { scope: { userId: scopeUserId } } : {}) };
    prefetch(client, identity, { queryKey: procurementsKey(identity.orgId, true, true, false, scopeUserId), queryFn: ({ signal }) => import('./repositories/procurement').then(({ sessionProcurementReads }) => sessionProcurementReads.list(sessionClient(), { ...opts, signal })) });
    return;
  }
  if (path === '/approvals') {
    prefetch(client, identity, { queryKey: inboxKey(identity.orgId, identity.userId, identity.profileRole), queryFn: () => import('./db/approvalsInbox').then(({ readApprovalsInbox }) => readApprovalsInbox(identity.profileRole, sessionClient())) });
    return;
  }
  if (path === '/timesheets') {
    const features = client.getQueryData<ResolvedFeatureSet>(['orgFeatures', 'own', identity.orgId]);
    if (!features || !(features.display.timesheets ?? FEATURE_ENV_DEFAULT.timesheets)
      || !can('create', 'timesheet', { realRole: identity.profileRole, builtInRoleKey: identity.builtInRoleKey ?? null })) return;
    const match = url.searchParams.get('week')?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : undefined;
    if (date && Number.isNaN(date.getTime())) return;
    const start = (day: Date) => {
      const range = timesheetVisibleRange(timesheetWeek(day));
      prefetch(client, identity, { ...timesheetsQuery(identity.orgId, identity.userId, range.fromWeek, range.toWeek), queryFn: () => import('./repositories/timesheets').then(({ sessionTimesheetReads }) => sessionTimesheetReads.list(sessionClient(), identity.userId, range)) });
    };
    // No ?week= : the page shows the organisation's current week, so the read uses the same window (not the whole history).
    if (date) start(date);
    else void import('@/src/hooks/useOrgToday').then(({ orgDayDate }) => { if (identity.isCurrent()) start(orgDayDate()); });
    return;
  }
  if (path === '/companies' || path === '/contacts') {
    const features = client.getQueryData<ResolvedFeatureSet>(['orgFeatures', 'own', identity.orgId]);
    const entity = path === '/companies' ? 'company' : 'contact';
    if (!features || !(features.display.crm ?? FEATURE_ENV_DEFAULT.crm)
      || !can('view', entity, { realRole: identity.profileRole, builtInRoleKey: identity.builtInRoleKey ?? null })) return;
    if (path === '/contacts') {
      const input = { companyId: url.searchParams.get('company') || 'All', search: url.searchParams.get('q') ?? '', page: 1, pageSize: 50 };
      prefetch(client, identity, { ...contactsPageQuery(identity.orgId, input), queryFn: () => import('./repositories/companies').then(({ sessionDirectoryReads }) => sessionDirectoryReads.contacts(sessionClient(), contactPageArgs(input))) });
    } else {
      void import('./listWorkingSet').then(({ parseListWorkingSet }) => {
        if (!identity.isCurrent()) return;
        const filters = parseListWorkingSet('companies', url.searchParams);
        const input = { type: filters.type, search: filters.q, page: 1, pageSize: 50 };
        prefetch(client, identity, { ...companiesPageQuery(identity.orgId, input), queryFn: () => import('./repositories/companies').then(({ sessionDirectoryReads }) => sessionDirectoryReads.companies(sessionClient(), companyPageArgs(input))) });
      }).catch(() => undefined);
    }
    return;
  }
  if (PAGE_FIRST_READ_PATHS.includes(path) || RECORD_FIRST_READ.test(path)) { startPageReads(); return; }
  if (path === '/incidents' || path === '/site-reports' || path === '/meetings') {
    const entity = path === '/incidents' ? 'incident' : path === '/site-reports' ? 'dailySiteReport' : 'meeting';
    const features = client.getQueryData<ResolvedFeatureSet>(['orgFeatures', 'own', identity.orgId]);
    if (path === '/incidents' && (!features || !(features.display.incidents ?? FEATURE_ENV_DEFAULT.incidents))) return;
    if (!can('view', entity, { realRole: identity.profileRole, builtInRoleKey: identity.builtInRoleKey ?? null })) return;
    // Only the unfiltered first page starts here: any address filter changes the page's key.
    const filtered = (keys: string[]) => keys.some((key) => url.searchParams.has(key));
    void import('./routeQueries/listFirstReads').then(async (reads) => {
      if (!identity.isCurrent()) return;
      if (path === '/incidents' && !filtered(['q', 'status', 'due', 'page', 'project', 'pageSize', 'groupBy'])) {
        const { incidentsPageQuery } = await import('./routeQueries/projectArea');
        const { INCIDENTS_PAGE_SIZE } = await import('./db/incidentsPageSize');
        prefetch(client, identity, incidentsPageQuery(identity.orgId, { page: 1, pageSize: INCIDENTS_PAGE_SIZE }));
      } else if (path === '/site-reports' && !filtered(['crew', 'status', 'page', 'pageSize'])) {
        prefetch(client, identity, reads.siteReportsListQuery(identity.orgId, {}, 0));
      } else if (path === '/meetings' && !filtered(['q', 'project', 'archived'])) {
        const pagesRead = reads.meetingsPagesQuery(identity.orgId);
        void client.prefetchInfiniteQuery({ ...pagesRead, retry: false, queryFn: (context) => { if (!identity.isCurrent()) throw new Error('Session changed'); return pagesRead.queryFn(context); } });
        prefetch(client, identity, reads.meetingsCountQuery(identity.orgId));
      }
    }).catch(() => undefined);
    return;
  }
  if (path === '/projects') {
    const list = prefetch(client, identity, { ...projectsQuery(identity.orgId), queryFn: () => import('./repositories/projects').then(({ sessionProjectReads }) => sessionProjectReads.list(sessionClient(), identity.orgId)) });
    // The risk flags gate the rows' money cells, so they start with the list rather than at page mount.
    const health = prefetch(client, identity, projectListHealthQuery(identity.orgId, identity.userId, identity.profileRole, identity.builtInRoleKey));
    if (identity.role && homeReadByRole[identity.role] === 'engineer') startMyTasks();
    // The list and the flags set the order, so they set which rows are on the first page. The rows' figures follow them.
    // An Engineer opens on their own projects, which wait for their tasks.
    // Their code loads now: were it loaded after the list arrives, the page would draw first and hold these reads back a second or more (#3785).
    if (identity.role && homeReadByRole[identity.role] !== 'engineer' && !url.search) {
      preloadRepository(repositories.milestone);
      preloadRepository(repositories.projectMoney);
      void Promise.all([import('./routeQueries/pageFirstReads'), list, health])
        .then(([{ startPageFirstReads }]) => startPageFirstReads(client, identity, path, (query) => prefetch(client, identity, query)))
        .catch(() => undefined);
    }
  }
  else if (path === '/' && identity.role && ['company', 'manager'].includes(homeReadByRole[identity.role] ?? '')) {
    const figures = homeReadByRole[identity.role] === 'company' ? prefetch(client, identity, { ...dashboardQuery(identity.orgId), queryFn: () => import('./repositories/dashboard').then(({ sessionDashboardReads }) => sessionDashboardReads.executive(sessionClient())) }) : undefined;
    if (figures) void import('./homeFigureReads').then(async ({ orgContextRead, companyFigureReads }) => {
      // The first figures follow the dashboard read rather than run beside it, so the database gets one heavy read at a time.
      await Promise.all([figures, prefetch(client, identity, orgContextRead(identity.orgId))]);
      if (!identity.isCurrent()) return;
      for (const query of companyFigureReads(client, identity.orgId, url.searchParams)) if (!client.getQueryState(query.queryKey)) void prefetch<unknown>(client, identity, query);
    }).catch(() => undefined);
    // The company home's portfolio chain starts from this switch, so it is read with the figures.
    if (homeReadByRole[identity.role] === 'company') void import('./routeQueries/useOrgSwitch').then(({ orgSwitchQuery }) => { if (identity.isCurrent()) void prefetch(client, identity, orgSwitchQuery(identity.orgId, 'managementViews')); }).catch(() => undefined);
    // The manager's "Waits on you" keeps a loading row until the person's own tasks are here.
    if (homeReadByRole[identity.role] === 'manager') startHomeTasks();
    // "Waits on you" is on the first screen of both homes, so it does not wait for the figures.
    prefetch(client, identity, { ...homeNeedsQuery(identity.orgId, identity.userId, identity.role), queryFn: () => import('./db/homeNeeds').then(({ readHomeNeeds }) => readHomeNeeds(identity.role ?? undefined, false, sessionClient())) });
  }
  else if (path === '/' && identity.role && homeReadByRole[identity.role] === 'engineer') {
    startHomeTasks();
    const fromWeek = timesheetWindowFloor(new Date(), 4);
    prefetch(client, identity, { ...timesheetsQuery(identity.orgId, identity.userId, fromWeek), queryFn: () => import('./repositories/timesheets').then(({ sessionTimesheetReads }) => sessionTimesheetReads.list(sessionClient(), identity.userId, { fromWeek })) });
  }
  else if (path === '/work-orders' && url.searchParams.get('view') !== 'materials') prefetch(client, identity, { ...allWorkOrdersQuery(identity.orgId, identity.userId, identity.profileRole), queryFn: () => import('./repositories/workOrders').then(({ sessionWorkOrderReads }) => sessionWorkOrderReads.listAll(sessionClient())) });
  else if (/^\/sales\/[^/]+$/.test(path)) {
    // The old sales address opens the project page, so its project read starts now, behind the same feature switch (#3757).
    const features = client.getQueryData<ResolvedFeatureSet>(['orgFeatures', 'own', identity.orgId]);
    if (!features || !(features.display.sales_pipeline ?? FEATURE_ENV_DEFAULT.sales_pipeline)) return;
    try {
      const id = decodeURIComponent(path.slice('/sales/'.length));
      prefetch(client, identity, { ...projectQuery(identity.orgId, id), queryFn: () => import('./repositories/projects').then(({ sessionProjectReads }) => sessionProjectReads.getWithRefs(sessionClient(), id, identity.orgId)) });
    } catch { /* An invalid encoded route is handled by the router. */ }
  }
  else {
    const project = /^\/projects\/([^/]+)(?:\/([^/]+))?$/.exec(path);
    const order = /^\/work-orders\/([^/]+)(?:\/([^/]+))?$/.exec(path);
    try {
      if (project && project[1] !== 'new' && project[1] !== 'work-in-hand') {
        const id = decodeURIComponent(project[1]);
        prefetch(client, identity, { ...projectQuery(identity.orgId, id), queryFn: () => import('./repositories/projects').then(({ sessionProjectReads }) => sessionProjectReads.getWithRefs(sessionClient(), id, identity.orgId)) });
        if (project[2] === 'activity' || project[2] === 'history') {
          const history = recordHistoryQuery(identity.orgId, 'project', id, true);
          void client.prefetchInfiniteQuery({ ...history, retry: false, queryFn: (context) => { if (!identity.isCurrent()) throw new Error('Session changed'); return history.queryFn(context); } });
        }
        if (project[2] === 'documents' && !['page', 'pageSize', 'open', 'documentsView'].some((key) => url.searchParams.get(key))) {
          void import('./documents/registerFirstPage').then(async ({ documentRegisterFirstPageQuery }) => {
            const register = await documentRegisterFirstPageQuery(identity.orgId, id);
            if (identity.isCurrent() && !client.getQueryState(register.queryKey)) void prefetch(client, identity, register);
          }).catch(() => undefined);
        }
        if (project[2] === 'materials') startPageReads();
        const reads = [...projectAreaReads(client, identity, id, project[2], url.searchParams), ...projectTabCountReads(identity, id)];
        for (const query of reads) {
          // Only the first read of a section starts here; its own hook owns every later one.
          if (!query.afterMoneyScope && !query.outsideMoneyScope && !client.getQueryState(query.queryKey)) prefetch(client, identity, query);
        }
        const gated = reads.filter((query) => query.afterMoneyScope || query.outsideMoneyScope);
        if (gated.length) {
          // Which of these the page shows depends on whether the project is in the person's money scope, so they wait for that answer.
          const scope = moneyScopeQuery(identity.userId);
          void prefetch(client, identity, scope).then(() => {
            const mine = client.getQueryData<string[]>(scope.queryKey);
            if (!identity.isCurrent() || !mine) return;
            for (const query of gated) if (Boolean(query.afterMoneyScope) === mine.includes(id) && !client.getQueryState(query.queryKey)) prefetch(client, identity, query);
          });
        }
      }
      else if (order && order[2] !== 'material-completion') prefetch(client, identity, { ...workOrderQuery(identity.orgId, decodeURIComponent(order[1])), queryFn: () => import('./repositories/workOrders').then(({ sessionWorkOrderReads }) => sessionWorkOrderReads.get(sessionClient(), decodeURIComponent(order[1]))) });
    } catch { /* An invalid encoded route is handled by the router. */ }
  }
}

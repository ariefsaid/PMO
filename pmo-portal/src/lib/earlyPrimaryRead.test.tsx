import React, { Suspense, useEffect } from 'react';
import { homeTasksQuery } from './routeQueries/useMyTasks';
import { CompanyDashboard, EngineerDashboard } from '@/src/components/dashboard/roleHomes';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { DataRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

const reads = vi.hoisted(() => ({ sessionClient: vi.fn(() => ({})), projects: vi.fn(), projectPicker: vi.fn(), project: vi.fn(), dashboard: vi.fn(), home: vi.fn(), approvals: vi.fn(), finance: vi.fn(), positions: vi.fn(), stockPage: vi.fn(), expenses: vi.fn(), procurement: vi.fn(), procurementScoped: vi.fn(), procurementHeadline: vi.fn(), myTasks: vi.fn(), homeTasks: vi.fn(async () => ({})), timesheets: vi.fn(), workOrders: vi.fn(), workOrder: vi.fn(), companies: vi.fn(), contacts: vi.fn(), caseRead: vi.fn(), projectTasks: vi.fn(), moneyScope: vi.fn(), history: vi.fn(), milestones: vi.fn(async () => []) }));
const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { project: { list: reads.projects, getWithRefs: reads.project }, dashboard: { executive: reads.dashboard }, workOrder: { listAll: reads.workOrders, get: reads.workOrder }, company: { listPage: reads.companies }, contact: { listPage: reads.contacts }, timesheet: { list: reads.timesheets }, task: { listByAssignee: reads.myTasks, myHome: reads.homeTasks, list: reads.projectTasks }, milestone: { list: reads.milestones }, recordHistory: { list: reads.history }, projectMoney: { ownProjectIds: reads.moneyScope }, procurement: { mayReadPurchaseCases: reads.caseRead } } }));
vi.mock('@/src/lib/supabase/client', () => ({ createSessionReadClient: reads.sessionClient }));
vi.mock('@/src/lib/repositories/projects', () => ({ sessionProjectReads: { list: () => reads.projects(), listPickerOptions: () => reads.projectPicker(), getWithRefs: (_client: unknown, id: string) => reads.project(id) } }));
vi.mock('@/src/lib/repositories/companies', () => ({ sessionDirectoryReads: { companies: (_client: unknown, input: unknown) => reads.companies(input), contacts: (_client: unknown, input: unknown) => reads.contacts(input) } }));
vi.mock('@/src/lib/repositories/timesheets', () => ({ sessionTimesheetReads: { list: (_client: unknown, user: string, opts: unknown) => reads.timesheets(user, opts) } }));
vi.mock('@/src/lib/repositories/expenseClaims', () => ({ sessionExpenseReads: { page: (_client: unknown, filters: unknown, page: number) => reads.expenses(filters, page) } }));
vi.mock('@/src/lib/repositories/stock', () => ({ sessionStockReads: { onHandPage: (_client: unknown, filters: unknown) => reads.stockPage(filters) } }));
vi.mock('@/src/lib/repositories/projectMoney', () => ({ sessionProjectMoneyReads: { budgetPositions: (_client: unknown, ids: string[]) => reads.positions(ids) } }));
vi.mock('@/src/lib/repositories/procurement', () => ({ sessionProcurementReads: { list: (_client: unknown, input: unknown) => reads.procurement(input), headline: (_client: unknown, signal: AbortSignal) => reads.procurementHeadline(signal), scopedPage: (_client: unknown, signal: AbortSignal) => reads.procurementScoped(signal) } }));
vi.mock('@/src/lib/repositories/tasks', () => ({ sessionTaskReads: { listByAssignee: (_client: unknown, id: string) => reads.myTasks(id), myHome: () => reads.homeTasks() } }));
vi.mock('@/src/lib/repositories/dashboard', () => ({ sessionDashboardReads: { executive: () => reads.dashboard() } }));
vi.mock('@/src/lib/repositories/workOrders', () => ({ sessionWorkOrderReads: { listAll: () => reads.workOrders(), get: (_client: unknown, id: string) => reads.workOrder(id) } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => auth.value }));
vi.mock('@/src/lib/db/financeHub', () => ({ getFinanceHubFigures: reads.finance }));
vi.mock('@/src/lib/db/approvalsInbox', () => ({ readApprovalsInbox: reads.approvals }));
vi.mock('@/src/lib/db/homeNeeds', () => ({ readHomeNeeds: reads.home }));

import { myTasksKey } from './myTasksKey';
import { prefetchPrimaryRoute } from './earlyPrimaryRead';
import { projectsQuery } from './routeQueries/useProjects';
import { usePrimaryRoutePrefetch } from './usePrimaryRoutePrefetch';

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: 'user-1' }))}.x`;
const identity = { userId: 'user-1', orgId: 'org-1', role: 'Admin' as const, profileRole: 'Admin' as const, token, invitePending: false, isCurrent: () => true };

it('starts the project read while the catalogue is pending and the screen reuses it', async () => {
  reads.projects.mockReset().mockResolvedValue([{ id: 'p1' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  let release!: () => void;
  let pending = true;
  const catalogue = new Promise<void>((resolve) => { release = () => { pending = false; resolve(); }; });
  function Screen() {
    if (pending) throw catalogue;
    return <Rows />;
  }
  function Rows() {
    const q = useQuery(projectsQuery('org-1'));
    return <span>{q.data?.[0]?.id}</span>;
  }
  function Entry() {
    useEffect(() => { prefetchPrimaryRoute(client, '/projects', identity); }, []);
    return <Suspense fallback={<span>Waiting for catalogue</span>}><Screen /></Suspense>;
  }
  render(<QueryClientProvider client={client}><Entry /></QueryClientProvider>);
  await waitFor(() => expect(reads.projects).toHaveBeenCalledTimes(1));
  expect(screen.getByText('Waiting for catalogue')).toBeInTheDocument();
  release();
  await waitFor(() => expect(screen.getByText('p1')).toBeInTheDocument());
  expect(reads.projects).toHaveBeenCalledTimes(1);
  expect(reads.sessionClient).toHaveBeenCalledWith(token);
});

it('starts nothing without a signed-in user, a settled organization, or a matching session token', () => {
  const client = new QueryClient();
  reads.projects.mockClear();
  prefetchPrimaryRoute(client, '/projects', undefined);
  prefetchPrimaryRoute(client, '/projects', { ...identity, orgId: '' });
  prefetchPrimaryRoute(client, '/projects', { ...identity, userId: 'other-user' });
  prefetchPrimaryRoute(client, '/projects', { ...identity, invitePending: true });
  expect(reads.projects).not.toHaveBeenCalled();
  expect(client.getQueryCache().getAll()).toHaveLength(0);
});

it('starts the company home dashboard read and shares it with the screen', async () => {
  reads.dashboard.mockReset().mockResolvedValue({ active_projects: 2 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  prefetchPrimaryRoute(client, '/', identity);
  await waitFor(() => expect(reads.dashboard).toHaveBeenCalledTimes(1));
  function Dashboard() {
    const q = useQuery({ queryKey: ['dashboard', 'org-1'], queryFn: reads.dashboard, staleTime: 10000 });
    return <span>{q.data?.active_projects}</span>;
  }
  render(<QueryClientProvider client={client}><Dashboard /></QueryClientProvider>);
  await waitFor(() => expect(screen.getByText('2')).toBeInTheDocument());
  expect(reads.dashboard).toHaveBeenCalledTimes(1);
});

it.each([['Executive', 1, 0], ['Admin', 1, 0], ['Finance', 1, 0], ['Engineer', 0, 1], ['Project Manager', 0, 0]] as const)('the home of the %s starts its own page file with the navigation', async (role, company, engineer) => {
  const starts = [vi.spyOn(CompanyDashboard, 'preload').mockResolvedValue({} as never), vi.spyOn(EngineerDashboard, 'preload').mockResolvedValue({} as never)];
  prefetchPrimaryRoute(new QueryClient({ defaultOptions: { queries: { retry: false } } }), '/', { ...identity, role });
  expect(starts.map((start) => start.mock.calls.length)).toEqual([company, engineer]);
  starts.forEach((start) => start.mockRestore());
});

it('starts the project manager home waiting snapshot using the screen key', async () => {
  reads.myTasks.mockResolvedValue([]);
  reads.home.mockReset().mockResolvedValue({ sources: { approvals: [] }, failed: [], counts: {} });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  prefetchPrimaryRoute(client, '/', { ...identity, role: 'Project Manager' });
  await waitFor(() => expect(reads.home).toHaveBeenCalledWith('Project Manager', false, {}));
  expect(client.getQueryData(['home-needs', 'org-1', 'user-1', 'Project Manager', false])).toEqual({ sources: { approvals: [] }, failed: [], counts: {} });
  // "Waits on you" shows a loading row until the person's own tasks are here.
  await waitFor(() => expect(client.getQueryState(homeTasksQuery('org-1', 'user-1').queryKey)?.status).toBe('success'));
});

it('starts the company home waiting snapshot beside its figures, with the screen key', async () => {
  reads.dashboard.mockReset().mockResolvedValue({ active_projects: 2 });
  reads.home.mockReset().mockResolvedValue({ sources: {}, failed: [], counts: {} });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  prefetchPrimaryRoute(client, '/', identity);
  await waitFor(() => expect(client.getQueryData(['home-needs', 'org-1', 'user-1', 'Admin', false])).toBeDefined());
  expect(reads.dashboard).toHaveBeenCalledTimes(1);
});

it('starts project and work-order records with the same keys used by their screens', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  reads.project.mockReset().mockResolvedValue({ id: 'project-1' });
  reads.workOrder.mockReset().mockResolvedValue({ id: 'work-1' });
  prefetchPrimaryRoute(client, '/projects/project-1/budget', identity);
  prefetchPrimaryRoute(client, '/work-orders/work-1', identity);
  await waitFor(() => expect(client.getQueryData(['project', 'org-1', 'project-1'])).toEqual({ id: 'project-1' }));
  await waitFor(() => expect(client.getQueryData(['work-order', 'org-1', 'work-1'])).toEqual({ id: 'work-1' }));
  expect(reads.project).toHaveBeenCalledTimes(1);
  expect(reads.workOrder).toHaveBeenCalledTimes(1);
});

it('#3757 the old sales address starts the project read at once, only while the sales pipeline is on', async () => {
  reads.project.mockReset().mockResolvedValue({ id: 'p1' });
  const off = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  off.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { sales_pipeline: false }, states: {} });
  prefetchPrimaryRoute(off, '/sales/p1', identity);
  await new Promise((done) => setTimeout(done, 20));
  expect(reads.project).not.toHaveBeenCalled();
  const on = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  on.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { sales_pipeline: true }, states: {} });
  prefetchPrimaryRoute(on, '/sales/p1', identity);
  await waitFor(() => expect(on.getQueryData(['project', 'org-1', 'p1'])).toEqual({ id: 'p1' }));
  expect(reads.project).toHaveBeenCalledTimes(1);
});

it('starts the work-order list but leaves the materials view to its own query', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  reads.workOrders.mockReset().mockResolvedValue([]);
  prefetchPrimaryRoute(client, '/work-orders?view=materials', identity);
  expect(reads.workOrders).not.toHaveBeenCalled();
  prefetchPrimaryRoute(client, '/work-orders', identity);
  await waitFor(() => expect(reads.workOrders).toHaveBeenCalledTimes(1));
  expect(client.getQueryState(['work-orders', 'org-1', 'all', 'user-1', 'Admin'])).toBeDefined();
});

it('uses URL filters for CRM and does not prefetch an unresolved or disabled feature', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  reads.companies.mockReset().mockResolvedValue({ rows: [], total: 0 });
  reads.contacts.mockReset().mockResolvedValue({ rows: [], total: 0 });
  prefetchPrimaryRoute(client, '/companies?type=Vendor&q=steel', identity);
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { crm: false }, states: {} });
  prefetchPrimaryRoute(client, '/contacts?company=c1&q=ana', identity);
  expect(reads.companies).not.toHaveBeenCalled();
  expect(reads.contacts).not.toHaveBeenCalled();
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { crm: true }, states: {} });
  prefetchPrimaryRoute(client, '/companies?type=Vendor&q=steel', identity);
  prefetchPrimaryRoute(client, '/contacts?company=c1&q=ana', identity);
  await waitFor(() => expect(reads.companies).toHaveBeenCalledWith({ page: 1, pageSize: 50, type: 'Vendor', search: 'steel' }), { timeout: 8000 });
  await waitFor(() => expect(reads.contacts).toHaveBeenCalledWith({ page: 1, pageSize: 50, companyId: 'c1', search: 'ana' }));
  expect(client.getQueryState(['companies', 'org-1', 'page', 'Vendor', 'steel', 1, 50])).toBeDefined();
  expect(client.getQueryState(['contacts', 'org-1', 'page', 'c1', 'ana', 1, 50])).toBeDefined();
});

it('starts the same bounded timesheet window the screen uses after its feature resolves', async () => {
  const { timesheetsQuery } = await import('./routeQueries/useTimesheets');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  reads.timesheets.mockReset().mockResolvedValue([]);
  prefetchPrimaryRoute(client, '/timesheets?week=2020-01-06', identity);
  expect(reads.timesheets).not.toHaveBeenCalled();
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { timesheets: true }, states: {} });
  prefetchPrimaryRoute(client, '/timesheets?week=2020-01-06', identity);
  await waitFor(() => expect(reads.timesheets).toHaveBeenCalledWith('user-1', { fromWeek: '2019-12-30', toWeek: '2020-01-06' }));
  expect(client.getQueryState(['timesheets', 'org-1', 'user-1', 'from', '2019-12-30', 'to', '2020-01-06'])).toBeDefined();
  await client.fetchQuery(timesheetsQuery('org-1', 'user-1', '2019-12-30', '2020-01-06'));
  expect(reads.timesheets).toHaveBeenCalledTimes(1);
});

it('does not publish a pending read after the session changes', async () => {
  let finish!: (rows: unknown[]) => void;
  let active = true;
  reads.projects.mockReset().mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  prefetchPrimaryRoute(client, '/projects', { ...identity, isCurrent: () => active });
  await waitFor(() => expect(reads.projects).toHaveBeenCalledTimes(1));
  active = false;
  finish([{ id: 'old' }]);
  await waitFor(() => expect(client.getQueryState(['projects', 'org-1'])?.status).toBe('error'));
  expect(client.getQueryData(['projects', 'org-1'])).toBeUndefined();
});

it('prefetches the destination when the router starts navigation', async () => {
  reads.projects.mockReset().mockResolvedValue([{ id: 'p1' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  auth.value = { loading: false, profileError: null, currentUser: { id: 'user-1', org_id: 'org-1', role: 'Admin' }, session: { access_token: token, user: { id: 'user-1', user_metadata: {} } } };
  let callback!: (state: unknown) => void;
  const router = { state: { location: { pathname: '/other', search: '' }, navigation: {} }, subscribe: (fn: (state: unknown) => void) => { callback = fn; return () => {}; } } as unknown as DataRouter;
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  renderHook(() => usePrimaryRoutePrefetch(router, 'Admin'), { wrapper });
  act(() => callback({ location: { pathname: '/other', search: '' }, navigation: { location: { pathname: '/projects', search: '' } } }));
  await waitFor(() => expect(reads.projects).toHaveBeenCalledTimes(1));
});

it('starts no read in the hook until the session and organization settle, then restarts for a new organization', async () => {
  reads.projects.mockReset().mockResolvedValue([{ id: 'p1' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  const router = { state: { location: { pathname: '/projects', search: '' }, navigation: {} } } as unknown as DataRouter;
  auth.value = { loading: false, profileError: null, currentUser: null, session: null };
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { rerender } = renderHook(() => usePrimaryRoutePrefetch(router, 'Admin', true), { wrapper });
  expect(reads.projects).not.toHaveBeenCalled();
  const session = { access_token: token, user: { id: 'user-1', user_metadata: {} } };
  auth.value = { loading: false, profileError: null, currentUser: { id: 'user-1', role: 'Admin' }, session };
  rerender();
  expect(reads.projects).not.toHaveBeenCalled();
  auth.value = { ...auth.value, currentUser: { id: 'user-1', org_id: 'org-1', role: 'Admin' } };
  rerender();
  await waitFor(() => expect(reads.projects).toHaveBeenCalledTimes(1));
  auth.value = { ...auth.value, currentUser: { id: 'user-1', org_id: 'org-2', role: 'Admin' } };
  rerender();
  await waitFor(() => expect(reads.projects).toHaveBeenCalledTimes(2));
  expect(client.getQueryState(['projects', 'org-2'])).toBeDefined();
});

it('starts the initial Home read without waiting for the routed application', async () => {
  const { InitialHomeRead } = await import('./InitialHomeRead');
  reads.dashboard.mockReset().mockResolvedValue({ active_projects: 2 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  auth.value = { loading: false, profileError: null, role: 'Admin', currentUser: { id: 'user-1', org_id: 'org-1', role: 'Admin' }, session: { access_token: token, user: { id: 'user-1', user_metadata: {} } } };
  window.history.replaceState({}, '', '/');
  let release!: () => void;
  const catalogue = new Promise<void>((resolve) => { release = resolve; });
  function RoutedApplication(): never { throw catalogue; }
  render(<QueryClientProvider client={client}><InitialHomeRead /><Suspense fallback={<span>Waiting for routed app</span>}><RoutedApplication /></Suspense></QueryClientProvider>);
  await waitFor(() => expect(reads.dashboard).toHaveBeenCalledTimes(1));
  expect(screen.getByText('Waiting for routed app')).toBeInTheDocument();
  release();
});

it('does not start the initial Home read for a signed-out or unsettled session', async () => {
  const { InitialHomeRead } = await import('./InitialHomeRead');
  reads.dashboard.mockReset();
  const client = new QueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  window.history.replaceState({}, '', '/');
  auth.value = { loading: false, profileError: null, role: null, currentUser: null, session: null };
  const { rerender } = render(<InitialHomeRead />, { wrapper });
  auth.value = { loading: false, profileError: null, role: 'Admin', currentUser: { id: 'user-1', role: 'Admin' }, session: { access_token: token, user: { id: 'user-1', user_metadata: {} } } };
  rerender(<InitialHomeRead />);
  expect(reads.dashboard).not.toHaveBeenCalled();
  expect(client.getQueryCache().getAll()).toHaveLength(0);
});


it('starts the Engineer Home four-week timesheet read before the routed app, then reuses it', async () => {
  const { InitialHomeRead } = await import('./InitialHomeRead');
  const { timesheetWindowFloor, timesheetsQuery } = await import('./routeQueries/useTimesheets');
  reads.timesheets.mockReset().mockResolvedValue([{ id: 'sheet-1' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  auth.value = { loading: false, profileError: null, role: 'Engineer', currentUser: { id: 'user-1', org_id: 'org-1', role: 'Engineer' }, session: { access_token: token, user: { id: 'user-1', user_metadata: {} } } };
  window.history.replaceState({}, '', '/');
  render(<QueryClientProvider client={client}><InitialHomeRead /></QueryClientProvider>);
  const floor = timesheetWindowFloor(new Date(), 4);
  await waitFor(() => expect(reads.timesheets).toHaveBeenCalledWith('user-1', { fromWeek: floor }));
  await client.fetchQuery(timesheetsQuery('org-1', 'user-1', floor));
  expect(reads.timesheets).toHaveBeenCalledTimes(1);
});


it.each(['Engineer', 'Project Manager'] as const)('starts the one task read of the %s home before route catalogues and shares the result, never the whole list', async (role) => {
  reads.myTasks.mockReset();
  reads.home.mockReset().mockResolvedValue({ sources: {}, failed: [], counts: {} });
  reads.homeTasks.mockClear();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  prefetchPrimaryRoute(client, '/', { ...identity, role, profileRole: role });
  await waitFor(() => expect(reads.homeTasks).toHaveBeenCalledTimes(1));
  const { homeTasksQuery } = await import('./routeQueries/useMyTasks');
  await client.fetchQuery(homeTasksQuery('org-1', 'user-1'));
  expect(reads.homeTasks).toHaveBeenCalledTimes(1);
  expect(reads.myTasks).not.toHaveBeenCalled();
});


it('starts the approvals inbox before the page mounts with the real role and session', async () => {
  reads.approvals.mockReset().mockResolvedValue({ failed: [], decisions: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  prefetchPrimaryRoute(client, '/approvals', identity);
  await waitFor(() => expect(reads.approvals).toHaveBeenCalledWith('Admin', {}));
  expect(client.getQueryData(['approvals-inbox', 'org-1', 'user-1', 'Admin'])).toEqual({ failed: [], decisions: [] });
});


it('starts the permitted procurement list with the screen cache key and skips the orphans tab', async () => {
  reads.procurement.mockReset().mockResolvedValue([{ id: 'p1' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  prefetchPrimaryRoute(client, '/procurement', identity);
  expect(reads.procurement).not.toHaveBeenCalled();
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { procurement: true }, states: {} });
  prefetchPrimaryRoute(client, '/procurement?tab=orphans', identity);
  expect(reads.procurement).not.toHaveBeenCalled();
  reads.procurementHeadline.mockReset().mockResolvedValue({ total: 8, approval: 2 });
  prefetchPrimaryRoute(client, '/procurement', identity);
  await waitFor(() => expect(reads.procurementHeadline).toHaveBeenCalledTimes(1));
  expect(reads.procurement).not.toHaveBeenCalled();
  expect(client.getQueryData(['procurements', 'org-1', 'headline'])).toEqual({ total: 8, approval: 2 });
  function Headline() {
    const query = useQuery({ queryKey: ['procurements', 'org-1', 'headline'], queryFn: reads.procurementHeadline });
    return <span>{query.data?.total} purchases</span>;
  }
  render(<QueryClientProvider client={client}><Headline /></QueryClientProvider>);
  expect(screen.getByText('8 purchases')).toBeInTheDocument();
  expect(reads.procurementHeadline).toHaveBeenCalledTimes(1);
  expect(reads.procurementHeadline).toHaveBeenCalledWith(expect.any(AbortSignal));
  prefetchPrimaryRoute(client, '/procurement?status=Paid', identity);
  await waitFor(() => expect(reads.procurement).toHaveBeenCalledWith({ signal: expect.any(AbortSignal), withRefs: true, withSharedDetails: true }));
  expect(client.getQueryData(['procurements', 'org-1', 'shared-list'])).toEqual([{ id: 'p1' }]);
});


it('prefetches the manager scoped page without separate rights reads', async () => {
  reads.procurement.mockReset().mockResolvedValue([]);
  reads.procurementScoped.mockReset().mockResolvedValue({ rows: [], total: 0 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { procurement: true }, states: {} });
  const manager = { ...identity, role: 'Project Manager' as const, profileRole: 'Project Manager' as const };
  prefetchPrimaryRoute(client, '/procurement', manager);
  await waitFor(() => expect(reads.procurementScoped).toHaveBeenCalledTimes(1));
  expect(reads.procurementScoped).toHaveBeenCalledWith(expect.any(AbortSignal));
  expect(reads.procurement).not.toHaveBeenCalled();
  expect(client.getQueryState(['procurements', 'org-1', 'scoped-first', 'user-1'])).toBeDefined();
});


it('prefetches Finance figures only for a role allowed to view Finance', async () => {
  reads.finance.mockReset().mockResolvedValue({ pack: {}, statement: {} });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  prefetchPrimaryRoute(client, '/finance', { ...identity, role: 'Engineer', profileRole: 'Engineer' });
  expect(reads.finance).not.toHaveBeenCalled();
  prefetchPrimaryRoute(client, '/finance', identity);
  await waitFor(() => expect(reads.finance).toHaveBeenCalledWith({}));
  expect(client.getQueryState(['financeHubFigures', 'org-1'])).toBeDefined();
});


it('leaves project budget positions to the existing page preload', async () => {
  const { setHidePricesActive, setPricesHidden } = await import('./priceReadPath');
  reads.project.mockReset().mockResolvedValue({ id: 'project-1' });
  reads.positions.mockReset().mockResolvedValue({});
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  setHidePricesActive(false); setPricesHidden(false, true);
  prefetchPrimaryRoute(client, '/projects/project-1/budget', identity);
  await waitFor(() => expect(reads.project).toHaveBeenCalledTimes(1));
  expect(reads.positions).not.toHaveBeenCalled();
  expect(client.getQueryState(['project-budget-positions', 'org-1', 'project-1'])).toBeUndefined();
  setHidePricesActive(null);
});


it('starts the work-order Materials project picker and reuses its cache entry', async () => {
  reads.projectPicker.mockReset().mockResolvedValue([{ id: 'p1' }]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  prefetchPrimaryRoute(client, '/work-orders?view=materials', identity);
  await waitFor(() => expect(reads.projectPicker).toHaveBeenCalledTimes(1));
  expect(client.getQueryData(['projects', 'org-1', 'picker'])).toEqual([{ id: 'p1' }]);
  const warmed = new QueryClient();
  warmed.setQueryData(['projects', 'org-1'], [{ id: 'p1' }]);
  reads.projectPicker.mockClear();
  prefetchPrimaryRoute(warmed, '/work-orders?view=materials', identity);
  expect(reads.projectPicker).not.toHaveBeenCalled();
});


it('starts the stock page with its URL filters only when the stock feature is enabled', async () => {
  reads.stockPage.mockReset().mockResolvedValue({ rows: [], total: 0 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  prefetchPrimaryRoute(client, '/stock?q= steel &zero=1&warehouse=w1&tag=t1&page=2', identity);
  expect(reads.stockPage).not.toHaveBeenCalled();
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { stock: true }, states: {} });
  prefetchPrimaryRoute(client, '/stock?belowReorder=1', identity);
  expect(reads.stockPage).not.toHaveBeenCalled();
  prefetchPrimaryRoute(client, '/stock?q= steel &zero=1&warehouse=w1&tag=t1&page=2', identity);
  const filters = { warehouseId: 'w1', includeZero: true, search: 'steel', tag: 't1', page: 2, pageSize: 25 };
  await waitFor(() => expect(reads.stockPage).toHaveBeenCalledWith(filters));
  expect(client.getQueryState(['stock-on-hand', 'org-1', 'page', filters])).toBeDefined();
});


it('starts the expenses page with the same filtered cache key', async () => {
  reads.expenses.mockReset().mockResolvedValue({ rows: [], truncated: false });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  prefetchPrimaryRoute(client, '/expenses?status=Rejected&kind=claim&category=Travel&q= kit &page=2', identity);
  const filters = { status: 'Rejected', kind: 'claim', budgetCategory: 'Travel', search: 'kit' };
  await waitFor(() => expect(reads.expenses).toHaveBeenCalledWith(filters, 2));
  expect(client.getQueryState(['expense-claims', 'org-1', filters, 'pages', 2])).toBeDefined();
});

it('starts the windowed timesheet read for plain /timesheets, with the key the screen uses', async () => {
  const { timesheetsQuery, timesheetVisibleRange, timesheetWeek } = await import('./routeQueries/useTimesheets');
  const { orgDayDate } = await import('@/src/hooks/useOrgToday');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  reads.timesheets.mockReset().mockResolvedValue([]);
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { timesheets: true }, states: {} });
  prefetchPrimaryRoute(client, '/timesheets', identity);
  const range = timesheetVisibleRange(timesheetWeek(orgDayDate()));
  await waitFor(() => expect(reads.timesheets).toHaveBeenCalledWith('user-1', range));
  await client.fetchQuery(timesheetsQuery('org-1', 'user-1', range.fromWeek, range.toWeek));
  expect(reads.timesheets).toHaveBeenCalledTimes(1);
});

it('starts the Purchases read for the old accounting documents address, which only forwards there', async () => {
  reads.procurementScoped.mockReset().mockResolvedValue([]);
  const client = new QueryClient();
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { procurement: true } });
  prefetchPrimaryRoute(client, '/erp-purchases', { ...identity, role: 'Project Manager', profileRole: 'Project Manager' });
  await waitFor(() => expect(reads.procurementScoped).toHaveBeenCalledTimes(1));
});

it.each([['Executive', 1], ['Admin', 0], ['Finance', 0]] as const)('%s at the tab address for documents without a purchase starts %i quick purchase figures', async (role, calls) => {
  // The Executive is not offered that tab and gets the full list, so the list's quick figures apply (#3743).
  reads.procurementHeadline.mockReset().mockResolvedValue({ total: 8, approval: 2 });
  const client = new QueryClient();
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { procurement: true } });
  prefetchPrimaryRoute(client, '/erp-purchases', { ...identity, role, profileRole: role });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  expect(reads.procurementHeadline).toHaveBeenCalledTimes(calls);
  expect(reads.procurement).not.toHaveBeenCalled();
});

it('starts the documents without a purchase for the two roles that have that tab', async () => {
  const client = new QueryClient();
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { procurement: true } });
  const key = ['erp-purchases', 'org-1', null, 'orphans'];
  prefetchPrimaryRoute(client, '/erp-purchases', { ...identity, role: 'Executive', profileRole: 'Executive' });
  expect(client.getQueryState(key)).toBeUndefined();
  prefetchPrimaryRoute(client, '/erp-purchases', { ...identity, role: 'Finance', profileRole: 'Finance' });
  expect(client.getQueryState(key)).toBeDefined();
});

it("starts an Engineer's tasks with the project list, because their own projects follow from them", () => {
  const engineer = new QueryClient();
  prefetchPrimaryRoute(engineer, '/projects', { ...identity, role: 'Engineer', profileRole: 'Engineer' });
  expect(engineer.getQueryState(myTasksKey('org-1', 'user-1'))).toBeDefined();
  const admin = new QueryClient();
  prefetchPrimaryRoute(admin, '/projects', { ...identity, role: 'Admin', profileRole: 'Admin' });
  expect(admin.getQueryState(myTasksKey('org-1', 'user-1'))).toBeUndefined();
});

it("starts an Engineer's own purchase list and the case answer that narrows it, also from the old address", async () => {
  reads.procurement.mockReset().mockResolvedValue([]);
  reads.caseRead.mockReset().mockResolvedValue(false);
  const engineer = { ...identity, role: 'Engineer' as const, profileRole: 'Engineer' as const };
  for (const path of ['/procurement', '/erp-purchases']) {
    reads.procurement.mockClear(); reads.caseRead.mockClear();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
    client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { procurement: true }, states: {} });
    prefetchPrimaryRoute(client, path, engineer);
    await waitFor(() => { expect(reads.procurement).toHaveBeenCalledTimes(1); expect(reads.caseRead).toHaveBeenCalledTimes(1); });
    expect(client.getQueryState(['procurements', 'org-1', 'shared-list'])).toBeDefined();
    expect(client.getQueryState(['purchase-case-read', 'org-1'])).toBeDefined();
  }
});

it('starts the Overview reads for a manager only once the scope answer leaves the project out', async () => {
  const manager = { ...identity, role: 'Project Manager' as const, profileRole: 'Project Manager' as const };
  reads.project.mockReset().mockResolvedValue({ id: 'p1' });
  reads.projectTasks.mockReset().mockResolvedValue([]);
  for (const [scope, calls] of [[['p1'], 0], [['p2'], 1]] as const) {
    reads.projectTasks.mockClear();
    reads.moneyScope.mockReset().mockResolvedValue(scope);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
    prefetchPrimaryRoute(client, '/projects/p1/contract', manager);
    expect(reads.projectTasks).not.toHaveBeenCalled();
    await waitFor(() => expect(client.getQueryData(['money-projects', 'user-1'])).toEqual(scope));
    await new Promise((done) => setTimeout(done, 20));
    expect(reads.projectTasks).toHaveBeenCalledTimes(calls);
  }
});

it("starts a project's history with its Activity address, in the shape the page reads", async () => {
  reads.project.mockReset().mockResolvedValue({ id: 'p1' });
  reads.history.mockReset().mockResolvedValue({ events: [], nextCursor: null });
  for (const area of ['activity', 'history']) {
    reads.history.mockClear();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
    prefetchPrimaryRoute(client, `/projects/p1/${area}`, identity);
    await waitFor(() => expect(client.getQueryData(['record-history', 'org-1', 'project', 'p1', true, null])).toEqual({ pages: [{ events: [], nextCursor: null }], pageParams: [null] }));
    expect(reads.history).toHaveBeenCalledTimes(1);
  }
});

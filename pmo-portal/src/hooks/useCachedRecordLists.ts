import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { hashKey, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { contactNamesKey } from '@/src/hooks/contactQueryKeys';
import type { RecordLists } from '@/src/components/shell/routeMatch';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import type { SalesPipeline, PipelineProject } from '@/src/lib/db/dashboard';
import type { UserViewListRow } from '@/src/lib/db/userViews';

type CachedKey = readonly unknown[] | undefined;
type CachedState = ReturnType<QueryClient['getQueryState']>;

/**
 * Reads the CACHED state of several queries PASSIVELY — no observer is ever attached to a page's
 * key, so it can neither fetch nor leak a `queryFn` onto the shared query (#840). ONE query-cache
 * subscription serves every key (the cache notifies each listener on every event; one listener
 * instead of one per watched list), and the snapshot is a tuple that keeps its identity until a
 * watched query's state object changes, so unrelated cache events cause no re-render.
 * ⚑ The subscription callback is DEFERRED (#891): the query cache notifies synchronously — and a
 * page mounted after the shell (lazy chunk) creates its queries and subscribes its observers
 * mid-render, so an immediate setState here is React's "Cannot update a component (ShellChrome)
 * while rendering a different component (ExecutiveDashboard)". A microtask runs after that
 * render's stack unwinds; useSyncExternalStore re-reads the snapshot on every notification, so
 * coalescing several cache events into one deferred re-render loses nothing.
 */
function useCachedStates(keys: CachedKey[], enabledByOrg: boolean): CachedState[] {
  const qc = useQueryClient();
  const cache = qc.getQueryCache();
  // One remembered tuple PER key set: during a navigation the committed render (old route) and the in-progress render
  // (new route) read different keys at once. A single shared slot made each overwrite the other's tuple, so every cache
  // event handed the committed render a "changed" snapshot, re-rendered it at sync priority and restarted the navigation
  // in a loop until React forced it after ~5 s (release run, 28 Nov 2026).
  const memo = useRef(new Map<string, CachedState[]>());
  const subscribe = useCallback(
    (cb: () => void) => cache.subscribe(() => queueMicrotask(cb)),
    [cache],
  );
  const id = JSON.stringify([keys, enabledByOrg]);
  // #3490: hash each key ONCE per key set. `getQueryState(key)` hashed the key on every render and every
  // cache event (15 watched keys, finance receivables measured ~140 ms); the hash is the cache's own lookup
  // key, so the snapshot reads the query straight from it. `id` is built from every key and the org flag, so
  // the memo recomputes whenever any key changes.
  const hashes = useMemo(
    () => keys.map((key) => (key && enabledByOrg ? hashKey(key) : undefined)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `keys` is a fresh array each render; `id` carries every key
    [id],
  );
  return useSyncExternalStore(subscribe, () => {
    const next: CachedState[] = hashes.map((hash) => (hash === undefined ? undefined : cache.get(hash)?.state));
    const prev = memo.current.get(id);
    if (prev && prev.every((state, i) => state === next[i])) return prev;
    memo.current.delete(id);
    memo.current.set(id, next);
    // ponytail: a handful of recent routes; the committed and the in-progress render need two.
    if (memo.current.size > 4) memo.current.delete(memo.current.keys().next().value as string);
    return next;
  });
}

function asCached<T>(state: CachedState) {
  const typed = state as { data?: T; status?: string } | undefined;
  // A key-less / org-less read stays unsettled, which callers treat as "not resolved yet".
  return { data: typed?.data, settled: Boolean(typed) && typed?.status !== 'pending' };
}

/** The detail query key (the page's own by-id read) for a detail route, plus its record id. */
function detailKeyFor(pathname: string, orgId: string | undefined, actorId: string | undefined, role: string | undefined) {
  const routes: [prefix: string, key: string][] = [
    ['/projects/', 'project'],
    ['/work-orders/', 'work-order'],
    ['/safety-days/', 'safety-day'],
    ['/procurement/', 'procurement'],
    ['/companies/', 'company'],
    ['/contacts/', 'contact'],
    ['/incidents/', 'incident'],
    ['/meetings/', 'meeting'],
    ['/expenses/', 'expense-claim'],
    ['/views/', 'user_view'],
    ['/stock/documents/', 'stock-document'],
    ['/material-requests/', 'material-requests'],
    ['/payment-requests/', 'payment-requests'],
    ['/tasks/', 'tasks'],
    ['/imprest/', 'imprest-float'],
    ['/people/', 'people'],
    ['/site-reports/', 'daily-site-report'],
  ];
  for (const [prefix, key] of routes) {
    if (!pathname.startsWith(prefix)) continue;
    const id = pathname.slice(prefix.length).split('/')[0];
    // `/site-reports/crews` is a page of its own, not a report.
    if (prefix === '/site-reports/' && id === 'crews') continue;
    if (id) {
      const queryKey = key === 'daily-site-report'
        ? ['daily-site-reports', orgId, 'detail', id]
        : key === 'safety-day'
        ? ['safety-days', orgId, 'detail', id]
        : key === 'procurement'
        ? [key, orgId, id, actorId, role]
        : key === 'payment-requests'
        ? [key, orgId, 'request', id]
        : key === 'material-requests' || key === 'tasks'
          ? [key, orgId, 'one', id]
          : [key, orgId, id];
      return { prefix, key: queryKey, id };
    }
  }
  return undefined;
}

export interface CachedRecordLists {
  lists: RecordLists & {
    projects?: ProjectWithRefs[];
    opportunities?: PipelineProject[];
    procurements?: ProcurementWithRefs[];
  };
  /**
   * True once the record behind the current detail route has a settled answer — the page's own
   * by-id read finished (found, absent or failed) or a cached list that covers it exists. While
   * false the breadcrumb keeps its parent, without a raw id or premature "Not found".
   */
  resolved: boolean;
}

/**
 * Cache-only inputs for the shell's breadcrumb / route entity (#840). The shell used to call eight
 * list hooks on every cold page just to name a crumb; this reads the same data from the React Query
 * cache WITHOUT ever triggering a list fetch. A list an index page already loaded is used as-is; a
 * cold deep link keeps its parent until the page's own detail query resolves, then shows the record name.
 */
export function useCachedRecordLists(pathname: string, search = ''): CachedRecordLists {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const has = Boolean(orgId);

  const detailRoute = detailKeyFor(pathname, orgId, currentUser?.id, currentUser?.role);
  const detailPrefix = detailRoute?.prefix;
  // The work-order's project key depends on the detail record read from the same snapshot, so it is
  // derived from a second read of the cache (a plain lookup, no subscription of its own).
  const qc = useQueryClient();
  const woDetail = detailPrefix === '/work-orders/' && has && detailRoute
    ? (qc.getQueryState<Record<string, unknown> | null>(detailRoute.key)?.data ?? undefined)
    : undefined;
  const taskDetail = detailPrefix === '/tasks/' && has && detailRoute
    ? (qc.getQueryState<Record<string, unknown> | null>(detailRoute.key)?.data ?? undefined)
    : undefined;
  // A safety day names its work order (and through it the project) the same way: the day's own by-id read
  // gives the work order id, whose page cache (filled by the day page) gives the number.
  const sdDetail = detailPrefix === '/safety-days/' && has && detailRoute
    ? (qc.getQueryState<{ day?: { work_order_id?: string } } | null>(detailRoute.key)?.data ?? undefined)
    : undefined;
  // A day that is not started has no record: its address names the work order (#3858).
  const newDayWorkOrderId = pathname === '/safety-days/new' ? new URLSearchParams(search).get('workOrder') : null;
  const sdWorkOrderId = newDayWorkOrderId ? newDayWorkOrderId : typeof sdDetail?.day?.work_order_id === 'string'
    ? sdDetail.day.work_order_id
    : typeof taskDetail?.work_order_id === 'string' ? taskDetail.work_order_id : undefined;
  const sdWorkOrder = sdWorkOrderId && orgId
    ? (qc.getQueryState<Record<string, unknown> | null>(['work-order', orgId, sdWorkOrderId])?.data ?? undefined)
    : undefined;
  const woProjectId = typeof woDetail?.project_id === 'string'
    ? woDetail.project_id
    : typeof taskDetail?.project_id === 'string'
      ? taskDetail.project_id
      : typeof sdWorkOrder?.project_id === 'string' ? sdWorkOrder.project_id : undefined;
  const taskMeetingId = typeof taskDetail?.meeting_id === 'string' ? taskDetail.meeting_id : undefined;

  const states = useCachedStates(
    [
      ['projects', orgId],
      ['procurements', orgId],
      ['sales-pipeline', orgId],
      ['lost-deals', orgId],
      ['incidents', orgId, 'all'],
      ['companies', orgId, 'all'],
      contactNamesKey(orgId),
      ['meetings', orgId, 'all', ''],
      ['user_views', orgId],
      // The register is read in pages (`useEquipmentAssetPages`): the label comes from every page loaded so far.
      ['equipment-assets', orgId, 'pages'],
      ['imprest-floats', orgId],
      detailRoute?.key,
      woProjectId ? ['project', orgId, woProjectId] : undefined,
      sdWorkOrderId ? ['work-order', orgId, sdWorkOrderId] : undefined,
      taskMeetingId ? ['meeting', orgId, taskMeetingId] : undefined,
    ],
    has,
  );
  const projects = asCached<ProjectWithRefs[]>(states[0]);
  const procurements = asCached<ProcurementWithRefs[]>(states[1]);
  const pipeline = asCached<SalesPipeline>(states[2]);
  const lostDeals = asCached<PipelineProject[]>(states[3]);
  const incidents = asCached<{ id: string; type: string }[]>(states[4]);
  const companies = asCached<{ id: string; name: string }[]>(states[5]);
  const contacts = asCached<{ id: string; full_name: string }[]>(states[6]);
  const meetings = asCached<{ id: string; title: string }[]>(states[7]);
  const userViews = asCached<UserViewListRow[]>(states[8]);
  const equipmentAssets = asCached<{ pages: { rows: { id: string; name: string; code?: string | null }[] }[] }>(states[9]);
  const imprestFloats = asCached<{ rows: { id: string; project: { name: string } | null }[] }>(states[10]);
  const detail = asCached<Record<string, unknown> | null>(states[11]);
  const woProject = asCached<ProjectWithRefs | null>(states[12]);
  const sdWorkOrderState = asCached<{ id: string; wo_number: string | null; title: string; project_id?: string } | null>(states[13]);
  const taskMeetingState = asCached<{ id: string; title: string } | null>(states[14]);

  return useMemo(() => {
    const one = <T,>(list: T[] | undefined, match: boolean): T[] | undefined => {
      const rec = match && detail.data ? (detail.data as unknown as T) : undefined;
      return rec ? [...(list ?? []), rec] : list;
    };
    const at = (prefix: string) => detailPrefix === prefix;
    // The work-order read already carries its project; a cold deep link does not fetch
    // the project again. It has the identity fields the breadcrumb needs.
    const embeddedProject = at('/work-orders/') && detail.data?.project && typeof detail.data.project === 'object'
      ? detail.data.project as { id?: unknown; name?: unknown }
      : undefined;
    const orderProject = embeddedProject && typeof embeddedProject.id === 'string' && typeof embeddedProject.name === 'string'
      ? embeddedProject as ProjectWithRefs
      : undefined;
    const parentProject = woProject.data ?? orderProject;
    const lists: CachedRecordLists['lists'] = {
      projects: parentProject ? [...(one(projects.data, at('/projects/')) ?? []), parentProject] : one(projects.data, at('/projects/')),
      workOrders: (at('/safety-days/') || at('/tasks/')) && sdWorkOrderState.data
        ? [sdWorkOrderState.data]
        : one(undefined, at('/work-orders/')) as RecordLists['workOrders'],
      safetyDays: newDayWorkOrderId ? [{ id: 'new', work_order_id: newDayWorkOrderId }] : at('/safety-days/') && sdWorkOrderId && detail.data
        ? [{ id: (detail.data as { day: { id: string } }).day.id, work_order_id: sdWorkOrderId }]
        : undefined,
      opportunities: [...(pipeline.data?.projects ?? []), ...(lostDeals.data ?? [])],
      procurements: one(procurements.data, at('/procurement/')),
      incidents: one(incidents.data, at('/incidents/')),
      companies: one(companies.data, at('/companies/')),
      contacts: one(contacts.data, at('/contacts/')),
      meetings: taskMeetingState.data
        ? [...(one(meetings.data, at('/meetings/')) ?? []), taskMeetingState.data]
        : one(meetings.data, at('/meetings/')),
      expenses: one(undefined, at('/expenses/')) as RecordLists['expenses'],
      imprestFloats: (() => {
        const list = imprestFloats.data?.rows.map((f) => ({ id: f.id, name: f.project?.name ?? '' }));
        const rec = at('/imprest/') ? (detail.data as { id: string; project: { name: string } | null } | null | undefined) : undefined;
        return rec ? [...(list ?? []), { id: rec.id, name: rec.project?.name ?? '' }] : list;
      })(),
      equipmentAssets: equipmentAssets.data?.pages.flatMap((page) => page.rows).map((a) => ({ id: a.id, name: a.name, code: a.code })),
      userViews: one(userViews.data?.map((v) => ({ id: v.id, name: v.name })), at('/views/')),
      stockDocuments: one(undefined, at('/stock/documents/')) as RecordLists['stockDocuments'],
      paymentRequests: at('/payment-requests/') && detail.data ? [(detail.data as unknown as { request: NonNullable<RecordLists['paymentRequests']>[number] }).request] : undefined,
      materialRequests: one(undefined, at('/material-requests/')) as RecordLists['materialRequests'],
      people: one(undefined, at('/people/')) as RecordLists['people'],
      tasks: one(undefined, at('/tasks/')) as RecordLists['tasks'],
      // The report page's own by-id read names the crumb: the work order label.
      siteReports: (() => {
        const rec = at('/site-reports/') ? (detail.data as { report?: { id: string }; workOrder?: { label: string } | null } | null | undefined) : undefined;
        return rec?.report && rec.workOrder?.label ? [{ id: rec.report.id, label: rec.workOrder.label }] : undefined;
      })(),
    };
    const listSettled =
      (pathname.startsWith('/projects/') && projects.settled && pipeline.settled && lostDeals.settled) ||
      (pathname.startsWith('/procurement/') && procurements.settled) ||
      (pathname.startsWith('/incidents/') && incidents.settled) ||
      (pathname.startsWith('/companies/') && companies.settled) ||
      (pathname.startsWith('/contacts/') && contacts.settled) ||
      (pathname.startsWith('/meetings/') && meetings.settled) ||
      (pathname.startsWith('/expenses/') && detail.settled) ||
      (pathname.startsWith('/sales/') && pipeline.settled) ||
      (pathname.startsWith('/imprest/') && imprestFloats.settled) ||
      (pathname.startsWith('/equipment/assets/') && equipmentAssets.settled) ||
      (pathname.startsWith('/views/') && userViews.settled);
    return { lists, resolved: Boolean(listSettled || (detailPrefix && detail.settled)) };
  }, [
    pathname,
    detailPrefix,
    detail.data,
    detail.settled,
    woProject.data,
    sdWorkOrderState.data,
    taskMeetingState.data,
    sdWorkOrderId,
    newDayWorkOrderId,
    projects.data, projects.settled,
    procurements.data, procurements.settled,
    pipeline.data, pipeline.settled,
    lostDeals.data, lostDeals.settled,
    incidents.data, incidents.settled,
    companies.data, companies.settled,
    contacts.data, contacts.settled,
    meetings.data, meetings.settled,
    userViews.data, userViews.settled,
    imprestFloats.data, imprestFloats.settled,
    equipmentAssets.data, equipmentAssets.settled,
  ]);
}

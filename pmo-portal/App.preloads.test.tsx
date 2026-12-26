import { setHidePricesActive, setPricesHidden } from '@/src/lib/priceReadPath';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { createMemoryRouter, matchRoutes } from 'react-router';

const permissionState = vi.hoisted(() => ({ role: 'Finance' }));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, entity: string) => action === 'view' && entity === 'finance' && ['Finance', 'Executive', 'Admin'].includes(permissionState.role),
}));

// These tests assert WHAT a route preloads, never that a chunk really downloads. Loading the real
// pages here starts ~30 s of module graph for no assertion — and leaves imports resolving after the
// environment is torn down.
vi.mock('@/src/lib/lazyWithPreload', () => {
  const inert = () => ({ preload: async () => ({}) });
  return { lazyWithPreload: inert };
});

import { subscribeToRoutePreloads } from './App';
import { preloadForPath } from './appRoutes';
import { ProjectDetail, preloadsForPath, namespacesForPath, preloadRuleForPath, PRELOAD_PATHS } from './routePreload';
import { BillingTab, BudgetTab, ContractCascade, OverviewContent, ProjectSCurve, TasksTab, WorkOrdersTab } from './pages/project-detail/lazyProjectChunks';
import { QueryClient } from '@tanstack/react-query';

it('preloads work in hand rather than treating its path as a project ID', () => {
  setHidePricesActive(false);
  setPricesHidden(false, true);
  const client = new QueryClient();
  const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue();
  preloadForPath('/projects/work-in-hand', { orgId: 'org', client, overviewAccess: { may: () => true, realRole: 'Finance' } });
  expect(prefetch).not.toHaveBeenCalled();
  expect(namespacesForPath('/projects/work-in-hand')).toEqual(expect.arrayContaining(['workInHand', 'financeHub']));
  client.clear();
});

it('starts overview reads from route navigation with resolved hook access', () => {
  setHidePricesActive(false);
  setPricesHidden(false, true);
  const client = new QueryClient();
  const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue();
  preloadForPath('/projects/p1', { orgId: 'org', client, overviewAccess: { may: () => false, realRole: 'Engineer' } });
  const keys = prefetch.mock.calls.map(([query]) => query.queryKey);
  expect(keys).toContainEqual(['project-overview-read', 'org', 'p1', { money: false, commitments: false, budget: false }]);
  expect(keys.some((key) => key[0] === 'tasks')).toBe(false);
  expect(keys.some((key) => key[0] === 'project-budget-positions')).toBe(false);
  prefetch.mockClear();
  preloadForPath('/sales/p1', { orgId: 'org', client, overviewAccess: { may: () => true, realRole: 'Finance' } });
  expect(prefetch).not.toHaveBeenCalled();
  client.clear();
});

it.each(['activity', 'procurement', 'tasks', 'documents', 'budget', 'contract', 'billing', 'work-orders', 'orders'])(
  'S19: /projects/:id/%s starts shared header reads and only visible summaries',
  (tab) => {
    setHidePricesActive(false);
    setPricesHidden(false, true);
    const client = new QueryClient();
    const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue();
    const prefetchHistory = vi.spyOn(client, 'prefetchInfiniteQuery').mockResolvedValue();
    preloadForPath(`/projects/p1/${tab}`, { orgId: 'org', client, overviewAccess: { may: () => true, realRole: 'Finance' } });
    const keys = prefetch.mock.calls.map(([query]) => query.queryKey);
    if (tab === 'activity') {
      // Activity opens with its history page only; the header and summary reads start after first data.
      expect(prefetchHistory.mock.calls.map(([query]) => query.queryKey)).toContainEqual(['record-history', 'org', 'project', 'p1', true, null]);
      expect(keys).toHaveLength(0);
    } else {
      if (['contract', 'billing', 'work-orders'].includes(tab)) expect(keys).not.toContainEqual(['project-budget-positions', 'org', 'p1']);
      else expect(keys).toContainEqual(['project-budget-positions', 'org', 'p1']);
      expect(keys.filter((key) => key[0] === 'project-overview-read')).toHaveLength(0);
    }
    client.clear();
  },
);

it('#2972 keeps the chart out of navigation preloads', () => {
  for (const tab of ['documents', 'tasks', 'budget', 'contract', 'orders', 'activity']) {
    expect(preloadsForPath(`/projects/p1/${tab}`)).not.toContain(ProjectSCurve);
  }
  expect(preloadsForPath('/projects/p1')).not.toContain(ProjectSCurve);
  expect(preloadsForPath('/projects/p1/overview')).not.toContain(ProjectSCurve);
});
import { i18next } from '@/src/lib/i18n';
import { queryClient } from '@/src/lib/queryClient';
import { appRouteConfig } from './appRoutes';
import fs from 'node:fs';
import path from 'node:path';
import { NAMESPACES } from '@/src/lib/i18n';

afterEach(cleanup);

describe('#2097: route preload rules load the route namespace in parallel with its chunk', () => {
  it.each([
    ['/projects', ['projects']],
    // PH1 "one home at every width": / is the phone's landing route too, and its bottom bar
    // labels (PhoneNavBar) come from `home`, so the dashboard's first paint needs that catalogue.
    ['/', ['dashboard', 'home', 'waitingList', 'commonPages', 'status', 'materialRequests', 'workOrders', 'myHome', 'lostReason', 'workInHand']],
    ['/procurement', ['procurement', 'procurementList', 'commonPages', 'ui', 'dashboard', 'home', 'status']],
    ['/finance/receivables', ['finance', 'financeHub', 'status', 'commonPages']],
    ['/administration/users', ['administration', 'costAttribution', 'plans', 'procurement', 'safety', 'commonPages', 'tasks']],  // #3194: the Task templates section
    ['/settings/profile', ['profilePreferences']],
    ['/stock/ledger', ['stock']],
  ])('%s preloads %j', (route, expected) => {
    expect(namespacesForPath(route)).toEqual(expect.arrayContaining(expected));
  });

  it.each(['/finance/receivables/payments', '/finance/receivables/invoices', '/incoming-payments', '/sales-invoices'])(
    '%s loads the same page and state labels as the receivables hub', route => {
      expect(preloadsForPath(route)).toEqual(preloadsForPath('/finance/receivables'));
      expect(namespacesForPath(route)).toEqual(namespacesForPath('/finance/receivables'));
    },
  );

  it('preloadForPath asks i18next for the route namespaces (they ride with the chunk)', () => {
    const loadNamespaces = vi.spyOn(i18next, 'loadNamespaces').mockResolvedValue({} as never);
    preloadForPath('/projects');
    expect(loadNamespaces).toHaveBeenCalledWith(namespacesForPath('/projects'));
    expect(namespacesForPath('/projects')).toContain('projects');
    loadNamespaces.mockRestore();
  });

  it('a route with no namespace of its own asks for none', () => {
    const loadNamespaces = vi.spyOn(i18next, 'loadNamespaces').mockResolvedValue({} as never);
    preloadForPath('/definitely/not/a/route');
    expect(loadNamespaces).not.toHaveBeenCalled();
    loadNamespaces.mockRestore();
  });

  it.each([
    ['/views', ['viewBuilder', 'projects']],
    ['/approvals', ['approvalInbox', 'procurement', 'imprest', 'timesheets', 'finance', 'materialRequests', 'waitingList', 'commonPages']],
    ['/timesheets/review', ['timesheets', 'projects']],
    // #3281: a deep-linked task drawer mounts RecordHistory on entry, which uses commonPages copy.
    ['/my-tasks', ['tasks', 'projects', 'commonPages']],
    ['/expenses', ['expenseClaims', 'projects']],
    ['/imprest', ['imprest', 'projects']],
    ['/material-requests', ['materialRequests', 'projects']],
  ])('%s preloads its first-paint copy', (route, expected) => {
    expect(namespacesForPath(route)).toEqual(expect.arrayContaining(expected));
  });

  it('every namespace a rule names is a real catalogue in en AND id', () => {
    const routes = [
      '/', '/projects', '/projects/new', '/projects/p1/budget', '/projects/p1/contract',
      '/projects/p1', '/sales', '/sales/s1', '/procurement', '/procurement/new',
      '/procurement/p1', '/procurement/p1/overview', '/timesheets', '/approvals', '/companies',
      '/master-data/users', '/companies/c1', '/contacts', '/contacts/c1', '/incidents',
      '/incidents/i1', '/my-tasks', '/calendar', '/meetings', '/meetings/new', '/meetings/m1',
      '/expenses', '/expenses/new', '/expenses/e1', '/imprest', '/imprest/i1', '/equipment',
      '/equipment/assets', '/equipment/assets/a1', '/reports', '/administration',
      '/administration/users', '/finance', '/finance/receivables', '/finance/payables',
      '/finance/reports', '/finance/statements', '/sales-invoices', '/sales-invoices/i1',
      '/incoming-payments', '/incoming-payments/r1', '/revenue-by-project', '/erp-purchases',
      '/financial-statements', '/integrations', '/views', '/views/new', '/views/v1/edit',
      '/views/v1', '/settings/profile', '/stock', '/stock/setup', '/stock/documents',
      '/stock/documents/d1', '/stock/documents/d1/edit', '/stock/ledger', '/stock/reorder',
      '/stock/new/po', '/definitely/not/a/route',
    ];
    const named = new Set(routes.flatMap((route) => namespacesForPath(route)));
    expect(named.size).toBeGreaterThan(10);
    for (const namespace of named) {
      expect(NAMESPACES as readonly string[]).toContain(namespace);
      for (const locale of ['en', 'id']) {
        const file = path.join(process.cwd(), 'public', 'locales', locale, `${namespace}.json`);
        expect(fs.existsSync(file), `${locale}/${namespace}.json`).toBe(true);
      }
    }
  });

  it('#3745: every page starts the wording of the shared parts with its code, so no late file redraws it', () => {
    const [notFound] = preloadsForPath('/definitely/not/a/route');
    for (const route of appRouteConfig) {
      const pathname = route.path?.startsWith('/') ? route.path.replace(/\/$/, '') || '/' : null;
      // An old address that only forwards has no page of its own here.
      if (pathname === null || preloadsForPath(pathname)[0] === notFound) continue;
      expect(namespacesForPath(pathname), pathname).toEqual(expect.arrayContaining(['ui', 'status', 'projects', 'recordFolders']));
      expect(new Set(namespacesForPath(pathname)).size, pathname).toBe(namespacesForPath(pathname).length);
    }
    expect(namespacesForPath('/login')).toEqual([]);
  });

  it('every page has its own row: without one it starts nothing early and shows English for a moment', () => {
    const notFound = preloadRuleForPath('/definitely/not/a/route');
    const paths = appRouteConfig.map((route) => route.path ?? '').filter((path) => path.startsWith('/'));
    expect(paths.length).toBeGreaterThan(100);
    // /home only forwards to /.
    expect(paths.filter((path) => preloadRuleForPath(path) === notFound)).toEqual(['/home']);
  });

  it('every row names an address the app serves', () => {
    const orphans = PRELOAD_PATHS.filter((path) => !matchRoutes(appRouteConfig, path)?.some(({ route }) => route.path !== '*'));
    expect(orphans).toEqual(['/login']);
    // A row behind a wider one would never run.
    expect(PRELOAD_PATHS.filter((path) => preloadRuleForPath(path)?.path !== path)).toEqual([]);
  });
});

describe('preloadsForPath (#1834 route-entry preload rules)', () => {
  it('maps static routes to their single route chunk', () => {
    expect(preloadsForPath('/procurement')).toHaveLength(1);
    // The old address only forwards to Purchases, so it starts the same code.
    expect(preloadsForPath('/erp-purchases')).toEqual(expect.arrayContaining(preloadsForPath('/procurement')));
    expect(namespacesForPath('/erp-purchases')).toEqual(expect.arrayContaining([...namespacesForPath('/procurement')]));
    expect(preloadsForPath('/timesheets')).toHaveLength(1);
    expect(preloadsForPath('/meetings')).toHaveLength(1);
  });

  it('search and hash are ignored; trailing slash normalises to the same rule', () => {
    const plain = preloadsForPath('/procurement');
    expect(preloadsForPath('/procurement?tab=all')).toEqual(plain);
    expect(preloadsForPath('/procurement/#section')).toEqual(plain);
    expect(preloadsForPath('/procurement/')).toEqual(plain);
  });

  it('meeting detail includes the MinutesEditor chunk — and both meeting routes share ONE memoized loader', () => {
    const detail = preloadsForPath('/meetings/ab27e123-0000-0000-0000-000000000001');
    const create = preloadsForPath('/meetings/new');
    expect(detail).toHaveLength(2);
    expect(create).toHaveLength(2);
    // The shared lazyMinutesEditor module: same preload handle everywhere, so the
    // editor chunk downloads once no matter which route fires first.
    expect(detail[1].preload).toBe(create[1].preload);
  });

  it('project detail navigation starts Overview without the Tasks code', () => {
    expect(preloadsForPath('/projects/41000000-0000-0000-0000-000000000001')).toEqual([ProjectDetail, OverviewContent]);
  });

  it('a deep-linked lazy tab pulls the tab chunks in the same batch', () => {
    expect(preloadsForPath('/projects/p1/budget')).toEqual([ProjectDetail, BudgetTab]);
    expect(preloadsForPath('/projects/p1/tasks')).toEqual([ProjectDetail, TasksTab]);
    // Contract renders cascade + billing tools + work orders together.
    expect(preloadsForPath('/projects/p1/contract')).toEqual([ProjectDetail, ContractCascade, BillingTab, WorkOrdersTab]);
  });

  it('literal routes beat params: /projects/new is the create page, not the detail bundle', () => {
    expect(preloadsForPath('/projects/new')).toHaveLength(1);
  });

  it('redirect routes preload the TARGET page chunks', () => {
    expect(preloadsForPath('/reports')).toHaveLength(1);
    expect(preloadsForPath('/sales-invoices')).toHaveLength(1);
    expect(preloadsForPath('/financial-statements')).toHaveLength(1);
  });

  it('unknown paths fall through to the catch-all chunk', () => {
    expect(preloadsForPath('/definitely/not/a/route')).toHaveLength(1);
  });

  it('every appRouteConfig path has a preload rule — spot-checks across the table', () => {
    const covered = [
      '/', '/sales', '/sales/sp-1', '/procurement/new', '/procurement/p-1', '/procurement/p-1/overview',
      '/approvals', '/companies', '/master-data/users', '/companies/c-1', '/contacts', '/contacts/c-1',
      '/incidents', '/incidents/i-1', '/my-tasks', '/expenses', '/expenses/new', '/expenses/x-1',
      '/imprest', '/imprest/f-1', '/equipment', '/equipment/assets', '/equipment/assets/a-1',
      '/administration/users', '/administration', '/finance', '/finance/receivables', '/finance/payables',
      '/finance/reports', '/finance/statements', '/sales-invoices/inv-1', '/incoming-payments',
      '/incoming-payments/r-1', '/revenue-by-project', '/erp-purchases', '/integrations',
      '/views', '/views/new', '/views/v-1/edit', '/views/v-1', '/settings/profile',
      '/stock', '/stock/setup', '/stock/documents', '/stock/documents/d-1', '/stock/documents/d-1/edit',
      '/stock/ledger', '/stock/reorder', '/stock/new/po',
    ];
    for (const path of covered) {
      expect(preloadsForPath(path).length, path).toBeGreaterThan(0);
    }
  });
});

it.each(['checks', 'inspections', 'closeout'])('starts only the work order for the %s entry', (area) => {
  const client = new QueryClient();
  const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue(undefined);
  preloadForPath(`/work-orders/w1/${area}`, { orgId: 'o1', client });
  expect(prefetch.mock.calls.map(([options]) => options.queryKey)).toEqual([['work-order', 'o1', 'w1']]);
  client.clear();
});

it.each(['checks', 'inspections', 'closeout'])('starts only the work order for a legacy %s hash link', (area) => {
  const client = new QueryClient();
  const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue(undefined);
  preloadForPath(`/work-orders/w1#wo-${area}`, { orgId: 'o1', client });
  expect(prefetch.mock.calls.map(([options]) => options.queryKey)).toEqual([['work-order', 'o1', 'w1']]);
  client.clear();
});

it("#3745 a page starts the file that reads its data together with its own code", () => {
  // Without this the page draws first, asks for that file, and only then sends its first read.
  const addresses = ['/stock/reorder', '/stock/new/receive', '/stock/documents/d1/edit', '/material-requests/m1/edit', '/procurement/p1', '/procurement/p1/items', '/sales-invoices/i1', '/views', '/my-tasks', '/finance/billing-board', '/site-reports/r1',
    '/people', '/equipment', '/equipment/assets/a1', '/finance/reports', '/finance/work-in-hand', '/projects/work-in-hand', '/incidents/closing-time', '/expenses/e1', '/imprest/f1'];
  expect(addresses.filter((address) => !preloadRuleForPath(address)!.dataCode)).toEqual([]);
});

it('preserves a legacy Checks hash for the navigation preloader', async () => {
  const router = createMemoryRouter([{ path: '/' }, { path: '/work-orders/:id' }]);
  const calls: string[] = [];
  const stop = subscribeToRoutePreloads(router, (href) => calls.push(href));
  try {
    await router.navigate('/work-orders/w1#wo-checks');
    expect(calls).toContain('/work-orders/w1#wo-checks');
  } finally { stop(); router.dispose(); }
});

it('#2919 starts the work order record, its allocations and its acceptances at route entry; #3079 the other tabs wait for their tab', () => {
  const prefetch = vi.spyOn(queryClient, 'prefetchQuery').mockResolvedValue(undefined);
  try {
    preloadForPath('/work-orders/w1/cost', { orgId: 'o1', client: queryClient });
    expect(prefetch.mock.calls.map(([options]) => options.queryKey)).toEqual([
      ['work-order', 'o1', 'w1'],
      ['work-order-lines', 'o1', 'wo', 'w1', 'scope'],
      ['work-order-acceptances', 'o1', 'work-order', 'w1'], // #3733: the order ID in the address is enough
    ]);
    prefetch.mockClear();
    preloadForPath('/work-orders/w1');
    expect(prefetch).not.toHaveBeenCalled();
  } finally {
    prefetch.mockRestore();
  }
});

it('#2919 starts work order reads during navigation, before the new page can commit', async () => {
  let finishLoader!: () => void;
  const loader = new Promise<null>((resolve) => { finishLoader = () => resolve(null); });
  const router = createMemoryRouter([
    { path: '/' },
    { path: '/work-orders/:id', loader: () => loader },
  ]);
  const prefetch = vi.spyOn(queryClient, 'prefetchQuery').mockResolvedValue(undefined);
  let unsubscribe: (() => void) | undefined;
  try {
    unsubscribe = subscribeToRoutePreloads(router, (href) => preloadForPath(href, { orgId: 'o1', client: queryClient }));
    const navigation = router.navigate('/work-orders/w1');
    expect(router.state.location.pathname).toBe('/');
    expect(prefetch.mock.calls.map(([options]) => options.queryKey)).toContainEqual(['work-order', 'o1', 'w1']);
    finishLoader();
    await navigation;
    expect(prefetch).toHaveBeenCalledTimes(3);
  } finally {
    finishLoader();
    unsubscribe?.();
    router.dispose();
    prefetch.mockRestore();
  }
});

it('#2895 starts the project orders list at entry and defers rollups', () => {
  const orgId = 'o1';
  const fetch = vi.spyOn(queryClient, 'fetchQuery').mockResolvedValue(true);
  const prefetch = vi.spyOn(queryClient, 'prefetchQuery').mockResolvedValue(undefined);
  try {
    const context = {
      orgId, client: queryClient, canViewWorkOrderPlan: true,
      viewer: { org_id: orgId, id: 'u1', role: 'Finance' as const, manager_id: null },
    };
    preloadForPath('/projects/p1/orders', context);
    expect(prefetch.mock.calls.map(([options]) => options.queryKey)).toContainEqual(
      ['work-orders', orgId, 'p1', 'u1', 'Finance', null],
    );
    expect(prefetch.mock.calls.map(([options]) => options.queryKey)).not.toContainEqual(['work-order-plan-vs-actual', orgId, 'p1']);
    expect(prefetch.mock.calls.map(([options]) => options.queryKey)).not.toContainEqual(['earned-billed', orgId, 'p1']);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
    prefetch.mockRestore();
  }
});

it.each(['/contract?openType=billingClaim', '/billing?openType=billingClaim', '/work-orders?openType=workOrderClaim'])(
  '#2893 starts claim stage and claim list reads together at %s',
  (suffix) => {
    const prefetch = vi.spyOn(queryClient, 'prefetchQuery').mockResolvedValue(undefined);
    try {
      const href = `/projects/p1${suffix}&open=c1#claims`;
      preloadForPath(href, { orgId: 'o1', client: queryClient, canReadClaims: true });
      expect(prefetch.mock.calls.map(([options]) => options.queryKey)).toContainEqual(['claim-billing-trace', 'o1', 'c1', 'p1']);
      expect(prefetch.mock.calls.map(([options]) => options.queryKey)).toContainEqual(['progress-claims', 'o1', 'p1']);

      prefetch.mockClear();
      preloadForPath(href, { orgId: 'o1', client: queryClient });
      expect(prefetch.mock.calls.map(([options]) => options.queryKey)).not.toContainEqual(['claim-billing-trace', 'o1', 'c1', 'p1']);
    } finally {
      prefetch.mockRestore();
    }
  },
);

it('#2819 starts one order’s reconciliation before the project or contract tab resolves', () => {
  const prefetch = vi.spyOn(queryClient, 'prefetchQuery').mockResolvedValue(undefined);
  try {
    const href = '/projects/p1/contract?open=w1&openType=workOrder';
    preloadForPath(href, { orgId: 'o1', client: queryClient, canViewBilling: true });
    expect(prefetch.mock.calls.map(([options]) => options.queryKey)).toContainEqual(['billing-reconciliation', 'o1', 'p1', 'w1', 'page', 0]);

    prefetch.mockClear();
    preloadForPath(href, { orgId: 'o1', client: queryClient });
    expect(prefetch.mock.calls.map(([options]) => options.queryKey)).not.toContainEqual(['billing-reconciliation', 'o1', 'p1', 'w1', 'page', 0]);
  } finally {
    prefetch.mockRestore();
  }
});

it.each(['/projects/p1/contract?wo=w1', '/projects/p1/contract'])(
  'preloads the contract project and work orders without the deferred reconciliation at %s',
  (href) => {
    const prefetch = vi.spyOn(queryClient, 'prefetchQuery').mockResolvedValue(undefined);
    try {
      preloadForPath(href, {
        orgId: 'o1',
        client: queryClient,
        canViewBilling: true,
        viewer: { org_id: 'o1', id: 'u1', role: 'Finance', manager_id: null },
      });
      const queryKeys = prefetch.mock.calls.map(([options]) => options.queryKey);
      expect(queryKeys).toContainEqual(['project', 'o1', 'p1']);
      expect(queryKeys).toContainEqual(['work-orders', 'o1', 'p1', 'u1', 'Finance', null]);
      expect(queryKeys.map((key) => key[0])).not.toContain('billing-reconciliation');
    } finally {
      prefetch.mockRestore();
    }
  },
);

it('does not preload project reconciliation when billing is not visible', () => {
  const prefetch = vi.spyOn(queryClient, 'prefetchQuery').mockResolvedValue(undefined);
  try {
    preloadForPath('/projects/p1/contract?wo=w1', {
      orgId: 'o1',
      client: queryClient,
      viewer: { org_id: 'o1', id: 'u1', role: 'Project Manager', manager_id: null },
    });
    expect(prefetch.mock.calls.map(([options]) => options.queryKey))
      .not.toContainEqual(['billing-reconciliation', 'o1', 'p1', null, 'page', 0]);
  } finally {
    prefetch.mockRestore();
  }
});

it.each([
  ['/procurement/r1', ['procurement', 'org', 'r1', 'u1', 'Finance']],
  ['/procurement/r1/lines', ['procurement', 'org', 'r1', 'u1', 'Finance']],
  ['/meetings/r1', ['meeting', 'org', 'r1']],
  ['/meetings/r1/minutes', ['meeting', 'org', 'r1']],
  ['/incidents/r1', ['incident', 'org', 'r1']],
  ['/incidents/r1/actions', ['incident', 'org', 'r1']],
  ['/site-reports/r1', ['daily-site-reports', 'org', 'detail', 'r1']],
  ['/equipment/people/r1', ['people', 'org', 'r1']],
])('a detail page %s starts its record read under the page key', (path, key) => {
  const client = new QueryClient();
  const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue();
  preloadForPath(path, { orgId: 'org', client, viewer: { id: 'u1', role: 'Finance' } as never });
  expect(prefetch.mock.calls.map(([query]) => query.queryKey)).toContainEqual(key);
  client.clear();
});

it.each([
  ['/procurement/r1/purchase-orders/o1/print', ['procurement', 'org', 'r1', 'u1', 'Finance']],
  ['/sales-invoices/r1', ['salesInvoice', 'org', 'r1']],
  ['/incoming-payments/r1', ['incomingPayment', 'org', 'r1']],
  ['/quantity-changes/r1', ['quantity-changes', 'org', 'detail', 'r1']],
  ['/subcontract-certificates/r1', ['subcontract-certificates', 'org', 'view', 'r1']],
  ['/work-orders/0e1d4c1e-4f5a-4c2b-9a7e-1b2c3d4e5f60/material-completion', ['wo-material-completion', 'org', '0e1d4c1e-4f5a-4c2b-9a7e-1b2c3d4e5f60']],
])('W12 the record page %s starts its first read under the page key', (path, key) => {
  const client = new QueryClient();
  const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue();
  preloadForPath(path, { orgId: 'org', client, canViewBilling: true, viewer: { id: 'u1', role: 'Finance' } as never });
  expect(prefetch.mock.calls.map(([query]) => query.queryKey)).toContainEqual(key);
  client.clear();
});

it.each(['/sales-invoices/r1', '/incoming-payments/r1'])('W12 %s starts nothing for a person who may not view billing', (path) => {
  const client = new QueryClient();
  const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue();
  preloadForPath(path, { orgId: 'org', client, canViewBilling: false, viewer: { id: 'u1', role: 'Engineer' } as never });
  expect(prefetch).not.toHaveBeenCalled();
  client.clear();
});

it.each([
  ['/sales-invoices/r1', 'sales_invoices'],
  ['/subcontract-certificates/r1', 'procurement'],
  ['/procurement/r1/purchase-orders/o1/print', 'procurement'],
  ['/work-orders/0e1d4c1e-4f5a-4c2b-9a7e-1b2c3d4e5f60/material-completion', 'stock'],
])('W12 %s starts nothing once the organisation has switched %s off', (path, feature) => {
  const client = new QueryClient();
  client.setQueryData(['orgFeatures', 'own', 'org'], { display: { [feature]: false }, states: {} });
  const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue();
  preloadForPath(path, { orgId: 'org', client, canViewBilling: true, viewer: { id: 'u1', role: 'Finance' } as never });
  expect(prefetch).not.toHaveBeenCalled();
  client.clear();
});

it('W12 the material completion preload needs a valid work order id', () => {
  const client = new QueryClient();
  const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue();
  preloadForPath('/work-orders/not-an-id/material-completion', { orgId: 'org', client });
  expect(prefetch).not.toHaveBeenCalled();
  client.clear();
});

it('a person record starts its documents read with the person', () => {
  const client = new QueryClient();
  const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue();
  preloadForPath('/equipment/people/r1', { orgId: 'org', client });
  expect(prefetch.mock.calls.map(([query]) => query.queryKey)).toContainEqual(['document-expiry', 'org', 'subject', 'person', 'r1']);
  client.clear();
});

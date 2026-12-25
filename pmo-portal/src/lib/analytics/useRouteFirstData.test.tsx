import React from 'react';
import { act, render } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const capture = vi.fn();
const startLoad = vi.fn();
vi.mock('./client', () => ({ analyticsClient: { capture: (...a: unknown[]) => capture(...a), startLoad: () => startLoad() } }));

// The route map is the single source of the page hierarchy names (route.ts, owned elsewhere).
// Delegating by default keeps every existing assertion on the REAL map; one test overrides it to
// prove the event publishes nav group / module / page type / section exactly as the map names them.
const routeOverride = vi.hoisted(() => ({ value: null as null | Record<string, unknown> }));
vi.mock('./route', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./route')>();
  return {
    ...actual,
    routeAnalyticsForPath: (path: string) => routeOverride.value ?? actual.routeAnalyticsForPath(path),
  };
});

vi.mock('@/src/hooks/useResolvedLocale', () => ({ useOrgDefaultsReady: () => true }));

import { useRouteFirstData } from './useRouteFirstData';
import { RequireAuth } from '@/src/auth/RequireAuth';
import { AuthContext } from '@/src/auth/AuthContext';

let nav: (to: string) => void;
const Probe: React.FC = () => {
  useRouteFirstData();
  nav = useNavigate();
  return null;
};

const mount = (client = new QueryClient()) =>
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/projects/9f1c2e3a-1111-2222-3333-444455556666?token=secret']}>
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  );

const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const pending = (client: QueryClient, key: string) => {
  let release!: () => void;
  void client.fetchQuery({ queryKey: [key], queryFn: () => new Promise<number>((r) => { release = () => r(1); }) });
  return () => release();
};
/** A query that settles when `release()` is called, so a test can place it on the timeline. */
const controllable = (client: QueryClient, key: string) => {
  let release!: () => void;
  const done = client.fetchQuery({
    queryKey: [key],
    queryFn: () => new Promise<number>((r) => { release = () => r(1); }),
  });
  void done.catch(() => {});
  return () => release();
};
/** A client whose reads fail immediately — the attribution must name the failure, not the wait. */
const failing = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe('useRouteFirstData', () => {
  beforeEach(() => { vi.useFakeTimers(); capture.mockClear(); startLoad.mockClear(); });
  afterEach(() => vi.useRealTimers());

  it('emits once per navigation with route pattern, never the URL; first is cold, later warm', async () => {
    mount();
    await advance(400);
    await advance(400);
    expect(capture).toHaveBeenCalledTimes(1);
    const [name, props] = capture.mock.calls[0];
    expect(name).toBe('route_first_data');
    expect(props).toMatchObject({ route: '/projects/:projectId', temperature: 'cold' });
    expect(typeof props.duration_ms).toBe('number');
    expect(JSON.stringify(props)).not.toMatch(/9f1c2e3a|secret|token/);

    act(() => nav('/companies?x=1'));
    await advance(400);
    expect(capture).toHaveBeenCalledTimes(2);
    expect(capture.mock.calls[1][1]).toMatchObject({ route: '/companies', temperature: 'warm' });
  });

  it('releases the deferred analytics start only once the first screen\'s data has settled', async () => {
    const client = new QueryClient();
    mount(client);
    const release = pending(client, 'slow');
    await advance(400);
    expect(startLoad).not.toHaveBeenCalled();
    release();
    await advance(10);
    expect(startLoad).toHaveBeenCalledTimes(1);
  });

  it('does not settle on the first tick when nothing has fetched yet (idle window)', async () => {
    mount();
    await advance(10);
    expect(capture).not.toHaveBeenCalled();
    await advance(300);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][1].duration_ms).toBeGreaterThanOrEqual(300);
  });

  it('a late-starting query (after the first tick) is waited for, not reported as ~0 ms', async () => {
    const client = new QueryClient();
    mount(client);
    await advance(100);
    const release = pending(client, 'late');
    await advance(500);
    expect(capture).not.toHaveBeenCalled();
    release();
    await advance(1);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][1].duration_ms).toBeGreaterThanOrEqual(600);
  });

  it('waits for in-flight queries, then emits exactly once despite query churn', async () => {
    const client = new QueryClient();
    const release = pending(client, 'slow');
    mount(client);
    await advance(400);
    expect(capture).not.toHaveBeenCalled();
    release();
    await advance(1);
    for (let i = 0; i < 5; i++) await client.fetchQuery({ queryKey: ['churn', i], queryFn: async () => i });
    await advance(1000);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][1].timed_out).toBeUndefined();
  });

  it('never settles: sent with timed_out at the 15 s cap, once', async () => {
    const client = new QueryClient();
    pending(client, 'hung');
    mount(client);
    await advance(14_000);
    expect(capture).not.toHaveBeenCalled();
    await advance(1_500);
    await advance(20_000);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][1]).toMatchObject({ timed_out: true, duration_ms: 15_000 });
  });

  it('navigating away unsettled sends abandoned with elapsed ms; no double event on rapid navigation', async () => {
    const client = new QueryClient();
    pending(client, 'hung');
    mount(client);
    await advance(2_000);
    act(() => nav('/companies'));
    act(() => nav('/projects'));
    expect(capture).toHaveBeenCalledTimes(2);
    expect(capture.mock.calls[0][1]).toMatchObject({ route: '/projects/:projectId', abandoned: true, duration_ms: 2_000 });
    expect(capture.mock.calls[1][1]).toMatchObject({ route: '/companies', abandoned: true });
    await advance(20_000);
    // the hung read belongs to the first page: /projects counts it as left over and settles on its own reads
    expect(capture).toHaveBeenCalledTimes(3);
    expect(capture.mock.calls[2][1]).toMatchObject({ route: '/projects', reads_left_over: 1, reads_in_flight: 0 });
    expect(capture.mock.calls[2][1].timed_out).toBeUndefined();
  });

  it('settled navigation sends no abandoned event on leave', async () => {
    mount();
    await advance(400);
    act(() => nav('/companies'));
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it('does not rescan every query on each cache event (in-flight count is tracked incrementally)', async () => {
    const client = new QueryClient();
    const isFetching = vi.spyOn(client, 'isFetching');
    mount(client);
    for (let i = 0; i < 20; i++) await client.fetchQuery({ queryKey: ['churn', i], queryFn: async () => i });
    await advance(1000);
    expect(isFetching).not.toHaveBeenCalled();
    expect(capture).toHaveBeenCalledTimes(1);
  });

  // ── Slow / failed open attribution (owner ask, 1 Dec 2026) ────────────────────────────────
  // "we could not tell WHICH read was slow, whether a read failed or hung". Each case below is one
  // of those unknowns, asserted on the ONE event the hook already sends (no new event volume).

  it('a slow open names the slowest reads with their duration and outcome', async () => {
    const client = new QueryClient();
    mount(client);
    const releaseSlow = controllable(client, 'project-billing');
    await advance(100);
    const releaseFast = controllable(client, 'companies');
    releaseFast();
    await advance(3_900);
    releaseSlow();
    await advance(10);

    expect(capture).toHaveBeenCalledTimes(1);
    const props = capture.mock.calls[0][1];
    expect(props.reads_started).toBe(2);
    expect(props.reads_in_flight).toBe(0);
    expect(props.slowest_read_ms).toBeGreaterThanOrEqual(4_000);
    expect(props.slow_reads).toMatch(/^project-billing:\d+:(ok|cancelled),companies:\d+:(ok|cancelled)$/);
    expect(props.pending_reads).toBeUndefined();
    expect(props.failed_reads).toBeUndefined();
  });

  it('a timed-out open names the reads STILL pending at the 15 s cap', async () => {
    const client = new QueryClient();
    pending(client, 'work-order-sections');
    mount(client);
    await advance(15_000);

    const [name, props] = capture.mock.calls[0];
    expect(name).toBe('route_first_data');
    expect(props).toMatchObject({ timed_out: true });
    expect(props.reads_in_flight).toBe(1);
    expect(props.pending_reads).toMatch(/^work-order-sections:15000$/);
    expect(props.slow_reads).toMatch(/^work-order-sections:15000:pending$/);
  });

  it('a failed read is named with its error class, so a failed open is not reported as hung', async () => {
    const client = failing();
    mount(client);
    await advance(100);
    void client.fetchQuery({
      queryKey: ['procurement-item-eligibility', 'org-1'],
      queryFn: () => Promise.reject(Object.assign(new Error('permission denied for table items'), { code: '42501' })),
    }).catch(() => {});
    await advance(400);

    const props = capture.mock.calls[0][1];
    expect(props.failed_reads).toBe('procurement-item-eligibility:rls');
    expect(props.reads_in_flight).toBe(0);
    expect(props.pending_reads).toBeUndefined();
  });

  it('carries the ambient context: hidden tab, effective network, and app boot to first data', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const connection = { effectiveType: '3g' };
    vi.stubGlobal('navigator', { ...navigator, connection });
    try {
      mount();
      await advance(400);
      const props = capture.mock.calls[0][1];
      expect(props.tab_hidden).toBe(true);
      expect(props.network).toBe('3g');
      expect(props.since_boot_ms).toBeGreaterThanOrEqual(300);
    } finally {
      visibility.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('the attribution payload stays bounded and PII-free on a heavy open', async () => {
    const client = new QueryClient();
    for (let i = 0; i < 40; i++) pending(client, `read-number-${i}`);
    mount(client);
    await advance(15_000);

    const props = capture.mock.calls[0][1];
    expect(props.pending_reads.split(',')).toHaveLength(6);
    expect(JSON.stringify(props).length).toBeLessThan(1_200);
    expect(JSON.stringify(props)).not.toMatch(/9f1c2e3a|secret|token|@/);
  });

  // ── The page hierarchy on the event (owner ruling, 1 Dec 2026; map #3277) ──────────────────
  it('carries the module the route map names, without inventing a second vocabulary', async () => {
    mount();
    await advance(400);
    expect(capture.mock.calls[0][1]).toMatchObject({ route: '/projects/:projectId', module: 'projects' });
  });

  it('publishes nav group, page type and section exactly as the map names them (a tab is a section)', async () => {
    routeOverride.value = {
      route: '/work-orders/:id/:section',
      module: 'work-orders',
      nav_group: 'Delivery',
      page_type: 'record',
      tab_id: 'claims',
    };
    try {
      mount();
      await advance(400);
      expect(capture.mock.calls[0][1]).toMatchObject({
        route: '/work-orders/:id/:section',
        nav_group: 'delivery',
        module: 'work-orders',
        page_type: 'record',
        section: 'claims',
      });
    } finally {
      routeOverride.value = null;
    }
  });

  it('drops a name outside the agreed vocabulary instead of creating a new PostHog category', async () => {
    routeOverride.value = {
      route: '/unknown',
      module: 'd0000000-0000-0000-0000-000000000001',
      nav_group: 'Operations',
      page_type: 'detail',
      section: 'alice@acme.test',
    };
    try {
      mount();
      await advance(400);
      const props = capture.mock.calls[0][1];
      expect(props).not.toHaveProperty('nav_group');
      expect(props).not.toHaveProperty('page_type');
      expect(props).not.toHaveProperty('section');
      expect(props).not.toHaveProperty('module');
      expect(JSON.stringify(props)).not.toMatch(/d0000000|@|Operations/);
    } finally {
      routeOverride.value = null;
    }
  });

  // ── AC-MC-006 & FR-MC-009: offline pre-paused, StrictMode double-mount, mid-open logout ────
  it('FR-MC-009: a query already paused (offline) at navigation start does not settle at 300 ms', async () => {
    const client = new QueryClient();
    // Simulate a query already paused offline in the cache before the route mounts.
    const cache = client.getQueryCache();
    const q = cache.build(client, { queryKey: ['offline-work-orders'], queryFn: () => new Promise(() => {}) });
    q.setState({ ...q.state, fetchStatus: 'paused', status: 'pending' });

    mount(client);
    await advance(400);
    expect(capture).not.toHaveBeenCalled();

    await advance(15_000);
    expect(capture).toHaveBeenCalledTimes(1);
    const props = capture.mock.calls[0][1];
    expect(props).toMatchObject({ timed_out: true, reads_in_flight: 1 });
    expect(props.pending_reads).toMatch(/^offline-work-orders:15000$/);
  });

  it('AC-MC-006: React StrictMode double-mount emits exactly one cold event and no synthetic abandoned event', async () => {
    const client = new QueryClient();
    render(
      <React.StrictMode>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={['/projects/9f1c2e3a-1111-2222-3333-444455556666']}>
            <Probe />
          </MemoryRouter>
        </QueryClientProvider>
      </React.StrictMode>,
    );
    await advance(400);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][1]).toMatchObject({
      route: '/projects/:projectId',
      temperature: 'cold',
    });
    expect(capture.mock.calls[0][1].abandoned).toBeUndefined();
  });

  it('AC-MC-006: mid-open logout (unmount while unsettled) emits one abandoned event with elapsed ms', async () => {
    const client = new QueryClient();
    pending(client, 'work-order-sections');
    const view = mount(client);
    await advance(1_200);
    act(() => view.unmount());
    await advance(10);

    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][1]).toMatchObject({
      route: '/projects/:projectId',
      abandoned: true,
      duration_ms: 1_200,
    });
  });

  it('E01-REQ-10: records content time when the first-content marker shows, not when the last read ends', async () => {
    const client = new QueryClient();
    const marker = document.createElement('main');
    marker.innerHTML = '<h1 data-first-content="pending">Project</h1>';
    document.body.appendChild(marker);
    try {
      mount(client);
      const release = controllable(client, 'slow-side-read');
      await advance(250);
      act(() => { marker.querySelector('h1')!.setAttribute('data-first-content', 'ready'); });
      await advance(750);
      act(() => release());
      await advance(50);
      expect(capture).toHaveBeenCalledTimes(1);
      const props = capture.mock.calls[0][1];
      expect(props.content_ms).toBe(250);
      expect(props.duration_ms).toBeGreaterThanOrEqual(1_000);
    } finally {
      marker.remove();
    }
  });

  it.each(['display:none', 'visibility:hidden'])('E01-REQ-10: ignores a ready copy inside %s until revealed', async (style) => {
    const root = document.createElement('main');
    root.innerHTML = `<div style="${style}"><h1 data-first-content="ready">Desktop</h1></div>
      <div data-first-content="pending">Phone</div>`;
    document.body.appendChild(root);
    try {
      mount();
      await advance(600);
      expect(capture).not.toHaveBeenCalled();
      act(() => { root.firstElementChild!.removeAttribute('style'); });
      await advance(10);
      expect(capture).toHaveBeenCalledTimes(1);
      expect(capture.mock.calls[0][1].content_ms).toBe(600);
    } finally {
      root.remove();
    }
  });

  it('E01-REQ-10: a pending marker holds the event until it shows, even after reads settle', async () => {
    const marker = document.createElement('main');
    marker.innerHTML = '<h1 data-first-content="pending">Project</h1>';
    document.body.appendChild(marker);
    try {
      mount();
      await advance(600);
      expect(capture).not.toHaveBeenCalled();
      act(() => { marker.querySelector('h1')!.setAttribute('data-first-content', 'ready'); });
      await advance(10);
      expect(capture).toHaveBeenCalledTimes(1);
      expect(capture.mock.calls[0][1].content_ms).toBe(600);
    } finally {
      marker.remove();
    }
  });

  it('E01-REQ-11: a read the previous page left running is counted only in the left-over field', async () => {
    const client = new QueryClient();
    mount(client);
    await advance(400);
    expect(capture).toHaveBeenCalledTimes(1);
    controllable(client, 'previous-page-read');
    act(() => nav('/companies'));
    await advance(400);
    expect(capture).toHaveBeenCalledTimes(2);
    const props = capture.mock.calls[1][1];
    expect(props.route).toBe('/companies');
    expect(props.reads_left_over).toBe(1);
    expect(props.reads_started).toBe(0);
    expect(props.reads_in_flight).toBe(0);
    expect(props.pending_reads).toBeUndefined();
  });

  it('E01-REQ-10: an error result on the marker counts as content shown', async () => {
    const marker = document.createElement('main');
    marker.innerHTML = '<section data-first-content="error">Could not load</section>';
    document.body.appendChild(marker);
    try {
      mount();
      await advance(400);
      expect(capture).toHaveBeenCalledTimes(1);
      expect(capture.mock.calls[0][1].content_ms).toBe(0);
    } finally {
      marker.remove();
    }
  });

  it('#3757: the first open counts the wait for sign-in data, instead of settling at 300 ms behind the start-up screen', async () => {
    const auth = (loading: boolean) => ({ session: { user: { id: 'u' } }, currentUser: loading ? null : { id: 'u', org_id: 'o' }, role: loading ? null : 'Admin', loading, profileError: null }) as never;
    const client = new QueryClient();
    const tree = (loading: boolean) => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/projects']}>
          <Probe />
          <AuthContext.Provider value={auth(loading)}><Routes><Route element={<RequireAuth />}><Route path="*" element={<h1 data-first-content="ready">Projects</h1>} /></Route></Routes></AuthContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>
    );
    const { rerender } = render(tree(true));
    await advance(9_000);
    expect(capture).not.toHaveBeenCalled();
    rerender(tree(false));
    await advance(400);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][1].duration_ms).toBeGreaterThanOrEqual(9_000);
  });
});

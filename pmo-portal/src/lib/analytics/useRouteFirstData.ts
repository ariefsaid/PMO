import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { analyticsClient } from './client';
import { routeAnalyticsForPath } from './route';
import { safeTrack } from './safeTrack';
import { OpenReadTracker, readOpenEnvironment } from './openAttribution';
import { pageContextProperties } from './pageContext';

const IDLE_MS = 300; // a route that fetches nothing (or whose chunk is still loading) settles after this
const CAP_MS = 15_000; // slow pages are counted, never dropped

/**
 * One `route_first_data` per navigation, router-level (no page wires it). Sends the route PATTERN
 * only (never the URL/query); consent is enforced inside `analyticsClient.capture`.
 * Rule: settle when no query is in flight AND (a fetch has been seen since the navigation, or
 * IDLE_MS passed with nothing fetching). So a lazy chunk / auth gate that has not started its
 * queries yet is not reported as ~0 ms. Still unsettled after CAP_MS: sent with `timed_out: true`
 * (duration = cap). Navigating away unsettled: sent with `abandoned: true` and the elapsed ms.
 * `temperature` is `cold` for the first navigation of a page load, `warm` afterwards.
 *
 * Attribution (owner ask, 1 Dec 2026 — "pinpoint and attribute failure points"): the same event
 * also answers WHICH read was slow and WHETHER it failed, so a slow open does not need a second
 * code-reading session to explain itself. Names are stable query-key names (no ids, no record
 * values, no URLs — see openAttribution.ts), plus the ambient context (hidden tab, effective
 * network, app boot to first data) and one bounded list each for the slowest, still-pending and
 * failed reads. All of it rides the existing event: no new event per read.
 * ponytail: global isFetching also counts carried-over/polling queries (the cap bounds that) and a
 * waterfall reports its first quiet moment. Per-route marks only if the aggregate proves too coarse.
 */
export function useRouteFirstData(): void {
  const { pathname } = useLocation();
  const queryClient = useQueryClient();
  const navigations = useRef(0);
  // Holds an unsettled cleanup's abandon callback across a single microtask so React StrictMode's
  // synchronous mount -> cleanup -> remount on the SAME pathname cancels the synthetic abandon
  // instead of emitting a duplicate event (AC-MC-006), while a real navigation or unmount flushes it.
  const pendingAbandon = useRef<{
    pathname: string;
    flush: () => void;
    cancelled: boolean;
  } | null>(null);
  // Reads still running when the previous page was left (E01-REQ-11). They belong to that page, so
  // the next open counts them in `reads_left_over` only, never in its own reads or its settle.
  const leftOver = useRef<{ pathname: string; hashes: Set<string> } | null>(null);

  useEffect(() => {
    const prior = pendingAbandon.current;
    if (prior) {
      prior.cancelled = true;
      pendingAbandon.current = null;
      if (prior.pathname !== pathname) prior.flush();
    }

    const start = performance.now();
    const temperature = navigations.current === 0 ? 'cold' : 'warm';
    const page = routeAnalyticsForPath(pathname);
    const { route } = page;
    // The page hierarchy in the owner's own words (map #3277): nav group, module, page type,
    // section. The route map is the single source of these names (pageContext.ts publishes them).
    const context = pageContextProperties(page);
    const tracker = new OpenReadTracker();
    let done = false;
    let sawFetch = false;
    let quiet = false;
    // Content time (E01-REQ-10): when the page's visible first-content marker first shows `ready`.
    let contentAt: number | undefined;
    const checkContent = () => {
      if (contentAt === undefined && contentState() === 'ready') contentAt = performance.now();
    };
    const send = (extra: { timed_out?: true; abandoned?: true } = {}, at = performance.now()) => {
      if (done) return;
      done = true;
      navigations.current += 1;
      unsubscribe();
      markers.disconnect();
      clearTimeout(idle);
      clearTimeout(cap);
      safeTrack(() => analyticsClient.startLoad());
      const reads = tracker.summary(at);
      const { tab_hidden, network } = readOpenEnvironment();
      safeTrack(() => analyticsClient.capture('route_first_data', {
        route,
        ...context,
        duration_ms: Math.round(at - start),
        ...(contentAt !== undefined ? { content_ms: Math.round(contentAt - start) } : {}),
        temperature,
        ...extra,
        // Ambient context of THIS open — a background tab or a 3G phone explains a slow open.
        tab_hidden,
        ...(network ? { network } : {}),
        since_boot_ms: Math.round(at),
        reads_started: reads.reads_started,
        reads_in_flight: reads.reads_in_flight,
        reads_left_over: carriedCount,
        ...(reads.slowest_read_ms > 0 ? { slowest_read_ms: reads.slowest_read_ms } : {}),
        // Empty lists are omitted: a fast open stays small.
        ...(reads.slow_reads ? { slow_reads: reads.slow_reads } : {}),
        ...(reads.pending_reads ? { pending_reads: reads.pending_reads } : {}),
        ...(reads.failed_reads ? { failed_reads: reads.failed_reads } : {}),
      }));
    };
    // In-flight queries are tracked from cache events (one Set operation per event) instead of
    // rescanning every query with `isFetching()` on each event. Seeded once with every non-idle
    // query — including `paused` (offline) queries so an offline open never settles at 300 ms
    // (FR-MC-009 / TM-6).
    const cache = queryClient.getQueryCache();
    const inFlight = new Set<string>();
    const prev = leftOver.current;
    leftOver.current = null;
    const carried = prev && prev.pathname !== pathname ? prev.hashes : new Set<string>();
    let carriedCount = 0;
    for (const query of cache.getAll()) {
      if (carried.has(query.queryHash)) {
        if (query.state.fetchStatus !== 'idle') carriedCount += 1;
        else carried.delete(query.queryHash);
        continue;
      }
      if (query.state.fetchStatus !== 'idle') {
        inFlight.add(query.queryHash);
        safeTrack(() => tracker.seed(query.queryHash, observed(query), start));
      }
    }
    const settle = (idleElapsed = false) => {
      if (done) return;
      if (inFlight.size > 0) { sawFetch = true; return; }
      if (!(sawFetch || idleElapsed || quiet)) return;
      quiet = true;
      // ponytail: a marked page waits for its marker to show; the 15 s cap bounds a marker that never does.
      if (contentAt === undefined && contentState() === 'pending') return;
      send();
    };
    const markers = new MutationObserver((changes) => {
      // Ignore unrelated class and style churn while waiting for a responsive layout to appear.
      if (!changes.some(({ type, target, attributeName }) =>
        type === 'childList' || attributeName === 'data-first-content' ||
        (target instanceof Element && (target.matches('[data-first-content]') || target.querySelector('[data-first-content]')))
      )) return;
      checkContent();
      settle();
    });
    markers.observe(document.body, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['data-first-content', 'hidden', 'inert', 'aria-hidden', 'class', 'style'],
    });
    checkContent();
    const unsubscribe = cache.subscribe((event) => {
      if (carried.has(event.query.queryHash)) {
        // A left-over read finishing frees its key: a later fetch of it is this page's own read.
        if (event.type === 'removed' || event.query.state.fetchStatus === 'idle') carried.delete(event.query.queryHash);
        return;
      }
      if (event.type === 'removed') {
        inFlight.delete(event.query.queryHash);
        safeTrack(() => tracker.removed(event.query.queryHash, performance.now()));
      } else if (event.type === 'updated') {
        if (event.query.state.fetchStatus !== 'idle') inFlight.add(event.query.queryHash);
        else inFlight.delete(event.query.queryHash);
        safeTrack(() => tracker.observe(event.query.queryHash, observed(event.query), performance.now()));
      }
      settle();
    });
    const idle = setTimeout(() => settle(true), IDLE_MS);
    const cap = setTimeout(() => { if (!done) send({ timed_out: true }); }, CAP_MS);
    return () => {
      unsubscribe();
      markers.disconnect();
      leftOver.current = {
        pathname,
        hashes: new Set(cache.getAll().filter((q) => q.state.fetchStatus !== 'idle').map((q) => q.queryHash)),
      };
      clearTimeout(idle);
      clearTimeout(cap);
      if (!done) {
        const abandonedAt = performance.now();
        const entry = {
          pathname,
          cancelled: false,
          flush: () => send({ abandoned: true }, abandonedAt),
        };
        pendingAbandon.current = entry;
        queueMicrotask(() => {
          if (entry.cancelled) return;
          if (pendingAbandon.current === entry) pendingAbandon.current = null;
          entry.flush();
        });
      }
    };
  }, [pathname, queryClient]);
}

function markerVisible(el: Element): boolean {
  if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  if (typeof el.checkVisibility === 'function') return el.checkVisibility({ visibilityProperty: true });
  // Older engines lack checkVisibility. An ancestor with display:none suppresses the entire subtree.
  if (getComputedStyle(el).visibility !== 'visible') return false;
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

/**
 * The page's visible first-content markers: `ready` once any shows its result (`ready`, or an error the
 * person can act on), `pending` while all still load, `none` on an unmarked page.
 */
function contentState(): 'ready' | 'pending' | 'none' {
  const markers = Array.from(document.querySelectorAll('[data-first-content]'))
    .filter(markerVisible);
  if (markers.some((el) => el.getAttribute('data-first-content') !== 'pending')) return 'ready';
  return markers.length > 0 ? 'pending' : 'none';
}

/** The narrow slice of a cache entry the tracker reads (never the data, only the state). */
function observed(query: { queryKey: readonly unknown[]; state: { fetchStatus: 'fetching' | 'paused' | 'idle'; status: 'pending' | 'error' | 'success'; error: unknown } }) {
  return {
    queryKey: query.queryKey,
    fetchStatus: query.state.fetchStatus,
    status: query.state.status,
    error: query.state.error,
  } as const;
}

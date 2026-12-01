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
    const send = (extra: { timed_out?: true; abandoned?: true } = {}, at = performance.now()) => {
      if (done) return;
      done = true;
      navigations.current += 1;
      unsubscribe();
      clearTimeout(idle);
      clearTimeout(cap);
      safeTrack(() => analyticsClient.startLoad());
      const reads = tracker.summary(at);
      const { tab_hidden, network } = readOpenEnvironment();
      safeTrack(() => analyticsClient.capture('route_first_data', {
        route,
        ...context,
        duration_ms: Math.round(at - start),
        temperature,
        ...extra,
        // Ambient context of THIS open — a background tab or a 3G phone explains a slow open.
        tab_hidden,
        ...(network ? { network } : {}),
        since_boot_ms: Math.round(at),
        reads_started: reads.reads_started,
        reads_in_flight: reads.reads_in_flight,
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
    for (const query of cache.getAll()) {
      if (query.state.fetchStatus !== 'idle') {
        inFlight.add(query.queryHash);
        safeTrack(() => tracker.seed(query.queryHash, observed(query), start));
      }
    }
    const settle = (idleElapsed = false) => {
      if (done) return;
      if (inFlight.size > 0) { sawFetch = true; return; }
      if (sawFetch || idleElapsed) send();
    };
    const unsubscribe = cache.subscribe((event) => {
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

/** The narrow slice of a cache entry the tracker reads (never the data, only the state). */
function observed(query: { queryKey: readonly unknown[]; state: { fetchStatus: 'fetching' | 'paused' | 'idle'; status: 'pending' | 'error' | 'success'; error: unknown } }) {
  return {
    queryKey: query.queryKey,
    fetchStatus: query.state.fetchStatus,
    status: query.state.status,
    error: query.state.error,
  } as const;
}

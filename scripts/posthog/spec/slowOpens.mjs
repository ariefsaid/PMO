// Slow / failed open attribution (owner ask, 1 Dec 2026). Nobody else edits this file.
//
// Two things live here:
//   1. the dashboard tiles that answer "which page, on which release, because of which read";
//   2. the ALERT that fires when opens over 10 s exceed a threshold in an hour — the "react
//      promptly" half. PostHog alerts hang off an INSIGHT (`POST /api/projects/:id/alerts/` with
//      the insight id), so the alert's basis is the first tile below.
//
// Names follow the page hierarchy agreed on 1 Dec 2026 (map #3277): nav group > module > page >
// section. The values come from the route map (route.ts) through `pageContext.ts` — never invented
// here — so a tile groups by what the app actually calls the page.
//
// Duration stats follow docs/specs/measurement-contract.spec.md (TM-3, CP-2, CP-6, FR-MC-010,
// AC-MC-009): completed opens only, with sample counts, and timed-out / abandoned shown separately.
//
// The tile events are `route_first_data` (producer: AnalyticsProvider — see eventCallSites.ts),
// which scripts/check-dashboard-tiles.mjs verifies has a real producer. Properties come from
// useRouteFirstData.ts / openAttribution.ts / pageContext.ts: route, nav_group, module, page_type,
// section, release (super property), duration_ms, temperature, timed_out, abandoned, tab_hidden,
// network, reads_started, pending_reads, slow_reads, failed_reads.
import { hogql, NS } from '../queryBuilders.mjs';
import {
  ABANDONED,
  COMPLETED,
  DURATION_MS,
  MIN_PERCENTILE_SAMPLES,
  OVER_10S,
  TAB_HIDDEN,
  TIMED_OUT,
} from '../slowOpens.mjs';

/**
 * Alert definition, ready to POST once the insight exists (the provision script's `--dry-run`
 * prints it; the Director creates it in production, never an agent):
 *
 *   POST /api/projects/<project>/alerts/
 *   { "insight": <id of "[PMO] Opens over 10 s per hour">,
 *     "name": "[PMO] Slow opens over 10 s (hourly)",
 *     "subscribed": true,
 *     "threshold": 5, "condition": "above",
 *     "check_interval": "hourly",
 *     "calculation": "total" }
 *
 * Five opens over 10 s in an hour is already abnormal: the 1 Dec 2026 evidence was 7 in ~2 h, and
 * the perf map's field-device target is main content within 2.5 s.
 */
export const ALERT = {
  name: `${NS} Slow opens over 10 s (hourly)`,
  insight: `${NS} Opens over 10 s per hour`,
  threshold: 5,
  condition: 'above',
  check_interval: 'hourly',
  calculation: 'total',
};

export default [
  {
    dashboard: `${NS} Slow opens · attribution`,
    description:
      'Which page open was slow or failed, on which release, and which data read caused it. ' +
      'Source: route_first_data (one event per navigation). Feeds scripts/posthog/slow-opens.mjs.',
    insights: [
      {
        // The alert's basis: one row per hour, so the threshold reads off the chart directly.
        name: `${NS} Opens over 10 s per hour`,
        query: hogql(`select
  toStartOfHour(timestamp) as hour,
  count() as opens_over_10s
from events
where event = 'route_first_data' and ${OVER_10S}
group by hour
order by hour`),
      },
      {
        name: `${NS} Slow opens by release, module and page type`,
        query: hogql(`select
  coalesce(nullIf(properties.release, ''), '(none)') as release,
  coalesce(nullIf(properties.nav_group, ''), '—') as nav_group,
  coalesce(nullIf(properties.module, ''), '—') as module,
  coalesce(nullIf(properties.page_type, ''), '—') as page_type,
  coalesce(nullIf(properties.route, ''), '—') as route,
  coalesce(nullIf(properties.temperature, ''), '—') as temperature,
  ${TAB_HIDDEN} as tab_hidden,
  coalesce(nullIf(properties.network, ''), '—') as network,
  count() as opens,
  countIf(${COMPLETED}) as completed,
  countIf(${OVER_10S}) as over_10s,
  countIf(${TIMED_OUT}) as timeouts,
  countIf(${ABANDONED}) as abandoned,
  if(countIf(${COMPLETED}) >= ${MIN_PERCENTILE_SAMPLES}, round(quantileIf(0.9)(${DURATION_MS}, ${COMPLETED})), null) as p90_ms
from events
where event = 'route_first_data'
group by release, nav_group, module, page_type, route, temperature, tab_hidden, network
order by over_10s desc, opens desc
limit 200`),
      },
      {
        // "Which read" — the pending list is the hung-read signal (present only at the 15 s cap).
        name: `${NS} Reads still pending at the cap`,
        query: hogql(`select
  arrayJoin(splitByString(',', coalesce(properties.pending_reads, ''))) as read,
  count() as opens
from events
where event = 'route_first_data'
  and ${TIMED_OUT}
group by read
having read != ''
order by opens desc
limit 25`),
      },
      {
        name: `${NS} Failed reads by class`,
        query: hogql(`select
  arrayJoin(splitByString(',', coalesce(properties.failed_reads, ''))) as read_class,
  count() as opens
from events
where event = 'route_first_data'
  and coalesce(properties.failed_reads, '') != ''
group by read_class
order by opens desc
limit 25`),
      },
      {
        // Ambient context: completed open timings by effective network, with sample counts and
        // timeouts/abandonments kept separate (FR-MC-010 / CP-2 / CP-6).
        name: `${NS} Completed open duration by network`,
        query: hogql(`select
  coalesce(nullIf(properties.network, ''), '(unknown)') as network,
  count() as opens,
  countIf(${COMPLETED}) as completed,
  countIf(${TIMED_OUT}) as timeouts,
  countIf(${ABANDONED}) as abandoned,
  if(countIf(${COMPLETED}) > 0, round(avgIf(${DURATION_MS}, ${COMPLETED})), null) as avg_ms,
  if(countIf(${COMPLETED}) >= ${MIN_PERCENTILE_SAMPLES}, round(quantileIf(0.9)(${DURATION_MS}, ${COMPLETED})), null) as p90_ms
from events
where event = 'route_first_data'
group by network
order by opens desc`),
      },
    ],
  },
];

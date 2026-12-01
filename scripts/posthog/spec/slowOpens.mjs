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
// The tile events are `route_first_data` (producer: AnalyticsProvider — see eventCallSites.ts),
// which scripts/check-dashboard-tiles.mjs verifies has a real producer. Properties come from
// useRouteFirstData.ts / openAttribution.ts / pageContext.ts: route, nav_group, module, page_type,
// section, release (super property), duration_ms, timed_out, abandoned, tab_hidden, network,
// reads_started, pending_reads, slow_reads, failed_reads.
import { hogql, trend, NS } from '../queryBuilders.mjs';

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

const OVER_10S = `toFloatOrZero(coalesce(properties.duration_ms, '0')) >= 10000`;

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
  count() as opens,
  countIf(${OVER_10S}) as over_10s,
  countIf(toString(coalesce(properties.timed_out, 'false')) = 'true') as timeouts,
  round(quantile(0.9)(toFloatOrZero(coalesce(properties.duration_ms, '0')))) as p90_ms
from events
where event = 'route_first_data'
group by release, nav_group, module, page_type, route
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
  and toString(coalesce(properties.timed_out, 'false')) = 'true'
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
        // Ambient context: a slow open on a hidden tab or a 3G phone is not a defect to chase.
        name: `${NS} Open duration by network — avg ms`,
        query: trend(
          [{ event: 'route_first_data', label: 'avg ms', math: 'avg', mathProperty: 'duration_ms' }],
          { breakdown: 'network', interval: 'day' },
        ),
      },
    ],
  },
];

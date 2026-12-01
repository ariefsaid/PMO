// Dashboard fragment + alert definitions owned by the error-ops slice (#1532 S2 round 2, #3299).
// Nobody else edits this file. Spec: docs/specs/posthog-error-ops.spec.md (FR-PHO-100..109).
//
// Grouping by release and service: every $exception (browser and edge) now carries `service`
// ('pmo-portal' / 'pmo-portal-edge') and `release` (7-char sha; the edge's comes from the
// DEPLOY_VERSION stamp). The alert-source SQL groups on PostHog's own `$exception_fingerprint`
// (verified: posthog/posthog products/error_tracking/backend/facade/query_utils.py reads exactly
// this flat property) — no fragile HogQL array indexing into $exception_list.
//
// The two native error-tracking alerts (new issue, spike) are DEFINITIONS only: the Director
// provisions them via scripts/posthog/provision-error-alerts.mjs (default dry-run; a builder/CI
// run never provisions — FR-PHO-103). The two SQL tiles are the insight-based fallback and the
// daily-glance sources; enabling them as real insight alerts spends the 5-alert free budget
// (https://posthog.com/docs/alerts), whose five slots the #3298 ledger already commits.
import { trend, hogql, NS } from '../queryBuilders.mjs';

export const SERVICE_WEB = 'pmo-portal';
export const SERVICE_EDGE = 'pmo-portal-edge';

// RC-4/RC-5 — the noise rules as code: a single burst never pages (sustained needs every window
// above the floor), and a redeployed old error is not "new" (30-day look-back). Change the
// constant, change the query — the definitions are code, not dead data (AC-PHO-102d).
export const SUSTAINED_FLOOR = 10; // events per hourly bucket, per fingerprint
export const SUSTAINED_WINDOWS = 3; // consecutive hourly buckets that must all breach
export const NEW_ERROR_LOOKBACK_DAYS = 30; // "new" = unseen in this many days
export const NEW_ERROR_RECENT_HOURS = 24; // ...and first seen within this many hours

const FP = 'properties.$exception_fingerprint';

/** New-error alert source: fingerprints first seen in the last recentHours with no
 * occurrence in the prior lookbackDays. A row per new fingerprint; alert on any row.
 * The overrides exist so a test can prove the SQL is derived from the constants (AC-PHO-102d);
 * production always calls it with none. */
export function buildNewErrorQuery({ recentHours = NEW_ERROR_RECENT_HOURS, lookbackDays = NEW_ERROR_LOOKBACK_DAYS } = {}) {
  return hogql(`SELECT
  properties.service AS service,
  ${FP} AS fingerprint,
  min(timestamp) AS first_seen,
  count() AS events
FROM events
WHERE event = '$exception'
  AND timestamp > now() - INTERVAL ${recentHours} HOUR
  AND ${FP} IS NOT NULL
  AND ${FP} NOT IN (
    SELECT DISTINCT ${FP}
    FROM events
    WHERE event = '$exception'
      AND timestamp <= now() - INTERVAL ${recentHours} HOUR
      AND timestamp > now() - INTERVAL ${recentHours} HOUR - INTERVAL ${lookbackDays} DAY
  )
GROUP BY service, fingerprint
ORDER BY first_seen DESC
LIMIT 50`);
}

/** Sustained-rate alert source: fingerprints with >= floor events in EACH of the last windows
 * consecutive hourly buckets. A row exists only while the breach holds, so the row disappearing
 * IS the recovery signal (FR-PHO-106b; the receiver auto-resolves). */
export function buildSustainedRateQuery({ floor = SUSTAINED_FLOOR, windows = SUSTAINED_WINDOWS } = {}) {
  const buckets = Array.from({ length: windows }, (_, i) => {
    const from = i === 0 ? 'now()' : `now() - INTERVAL ${i} HOUR`;
    return `  countIf(timestamp < ${from} AND timestamp >= now() - INTERVAL ${i + 1} HOUR) AS h${i}`;
  });
  const having = Array.from({ length: windows }, (_, i) => `h${i} >= ${floor}`).join('\n  AND ');
  return hogql(`SELECT
  properties.service AS service,
  ${FP} AS fingerprint,
${buckets.join('\n')},
  count() AS total
FROM events
WHERE event = '$exception'
  AND timestamp >= now() - INTERVAL ${SUSTAINED_WINDOWS} HOUR
  AND ${FP} IS NOT NULL
GROUP BY service, fingerprint
HAVING
  ${having}
LIMIT 50`);
}

export default [
  {
    dashboard: `${NS} Errors`,
    description:
      'Error operations: exception volume grouped by service (browser pmo-portal vs edge pmo-portal-edge) '
      + 'and by release, plus the two alert-source queries. Source: $exception (browser captureException + '
      + 'edge capturePosthogException), no user-controlled content. Triage lives in PostHog Error tracking; '
      + 'error_events (Postgres) stays the record.',
    insights: [
      {
        name: `${NS} Errors — exceptions by service`,
        query: trend([{ event: '$exception', label: 'exceptions' }], { breakdown: 'service' }),
      },
      {
        name: `${NS} Errors — exceptions by release`,
        query: trend([{ event: '$exception', label: 'exceptions' }], { breakdown: 'release' }),
      },
      {
        name: `${NS} Errors — exceptions by edge function`,
        query: trend([{ event: '$exception', label: 'exceptions' }],
          { breakdown: 'fn', display: 'ActionsBarValue', properties: [{ key: 'service', value: SERVICE_EDGE, operator: 'exact', type: 'event' }] }),
      },
      {
        name: `${NS} Errors — new in the last ${NEW_ERROR_RECENT_HOURS}h (alert source)`,
        query: buildNewErrorQuery(),
      },
      {
        name: `${NS} Errors — sustained-rate breaches (alert source, floor ${SUSTAINED_FLOOR} × ${SUSTAINED_WINDOWS}h)`,
        query: buildSustainedRateQuery(),
      },
    ],
  },
];

/**
 * The native error-tracking alert definitions the Director provisions (never a builder/CI run).
 * Shape follows POST/PATCH /api/projects/:id/error_tracking/alerts/ (verified 2026-12-01,
 * https://posthog.com/docs/api/error-tracking): name, triggers, filters, throttle_seconds,
 * destinations. Spike *detection* (thresholds below) is the project-level error-tracking setting
 * from https://posthog.com/docs/error-tracking/spikes — proposed values (RC-6), tuned at provisioning.
 */
export const ALERTS = [
  {
    name: `${NS} Errors — new error issue`,
    kind: 'error_tracking_alert',
    triggers: ['issue_created'],
    filters: {}, // all issues; narrow by properties.service at provisioning if the channel splits
    throttle_seconds: 3600,
    destination: 'operator webhook (OQ-1) — the Director fills the real destination at provisioning',
    noise: 'issue-level throttle: a reopened/flapping issue re-notifies at most once per hour (throttle_seconds)',
    recovery: 'issue lifecycle: a resolved issue alerts again only when reopened',
    source: 'https://posthog.com/docs/error-tracking/alerts',
  },
  {
    name: `${NS} Errors — volume spike`,
    kind: 'error_tracking_spike',
    triggers: ['spike'],
    proposed_detection: { min_threshold_5min_bucket: 5, multiplier: 10, snooze_minutes: 60 },
    destination: 'operator webhook (OQ-1) — same destination as the new-issue alert',
    noise: 'minimum threshold keeps low-volume issues quiet; the multiplier demands a real baseline deviation',
    recovery: 'snooze duration spaces repeat notifications during one sustained incident',
    source: 'https://posthog.com/docs/error-tracking/spikes',
  },
];

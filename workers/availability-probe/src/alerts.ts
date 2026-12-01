/**
 * alerts.ts — canonical HogQL alert query for the availability probe (#3306) and pure boundary
 * evaluators that mirror its exact semantics so every window boundary is unit-tested and the
 * spec + runbook SQL cannot drift from the tested contract.
 *
 * Window math (15-minute Cloudflare Worker cron):
 *  - Stale alarm (`probe_stale_no_run_in_30m`): `count() < 1` over `INTERVAL 35 MINUTE`.
 *    At a 15-min cadence, a healthy probe emits ≥2 runs in 35 min; a single missed Cloudflare
 *    invocation or up to 5 min of ingestion lag still leaves ≥1 run (no false positive). Two
 *    consecutive missed ticks (>35 min with zero runs) flips `fire = 1`.
 *  - 3-consecutive-failures alarm (`probe_failed_3_consecutive_runs`): inspects the latest 3
 *    aggregate `check = 'run'` events (`ORDER BY timestamp DESC LIMIT 3`, bounded to 24 h for
 *    partition pruning) and fires iff `count() = 3 AND countIf(ok = false) = 3`. Unlike a
 *    time-window `ok_runs = 0` check, a prior green run within the hour cannot suppress 3
 *    consecutive failures.
 */

export const STALE_WINDOW_MINUTES = 35;
export const CONSECUTIVE_FAILURE_THRESHOLD = 3;
export const FAILURE_LOOKBACK_HOURS = 24;

export const STALE_ALERT_LABEL = 'probe_stale_no_run_in_30m';
export const FAILURE_ALERT_LABEL = 'probe_failed_3_consecutive_runs';

export const COMPOSITE_ALERT_HOGQL = `SELECT '${STALE_ALERT_LABEL}' AS label,
       if(runs < 1, 1, 0) AS fire
FROM (SELECT count() AS runs FROM events
      WHERE event = 'probe_run' AND properties.check = 'run'
        AND timestamp > now() - INTERVAL ${STALE_WINDOW_MINUTES} MINUTE)
UNION ALL
SELECT '${FAILURE_ALERT_LABEL}' AS label,
       if(recent_runs = ${CONSECUTIVE_FAILURE_THRESHOLD} AND failed_runs = ${CONSECUTIVE_FAILURE_THRESHOLD}, 1, 0) AS fire
FROM (SELECT count() AS recent_runs,
             countIf(ok = false) AS failed_runs
      FROM (SELECT properties.ok AS ok
            FROM events
            WHERE event = 'probe_run' AND properties.check = 'run'
              AND timestamp > now() - INTERVAL ${FAILURE_LOOKBACK_HOURS} HOUR
            ORDER BY timestamp DESC
            LIMIT ${CONSECUTIVE_FAILURE_THRESHOLD}))`;

export interface ProbeEventRow {
  event?: string;
  check: string;
  ok: boolean;
  /** Event timestamp in epoch milliseconds. */
  timestampMs: number;
}

export interface AlertRow {
  label: string;
  fire: 0 | 1;
}

function isAggregateProbeEvent(row: ProbeEventRow): boolean {
  return (row.event ?? 'probe_run') === 'probe_run' && row.check === 'run';
}

/** Evaluates `probe_stale_no_run_in_30m`: fires (1) when zero aggregate runs arrived in `(now - 35m, now]`. */
export function evaluateStaleAlert(rows: readonly ProbeEventRow[], nowMs: number): 0 | 1 {
  const cutoff = nowMs - STALE_WINDOW_MINUTES * 60_000;
  let runs = 0;
  for (const row of rows) {
    if (isAggregateProbeEvent(row) && row.timestampMs > cutoff) {
      runs += 1;
    }
  }
  return runs < 1 ? 1 : 0;
}

/**
 * Evaluates `probe_failed_3_consecutive_runs`: takes the latest 3 aggregate runs within the
 * lookback window (`ORDER BY timestamp DESC LIMIT 3`) and fires (1) iff all 3 exist and have `ok === false`.
 */
export function evaluateConsecutiveFailureAlert(rows: readonly ProbeEventRow[], nowMs: number): 0 | 1 {
  const cutoff = nowMs - FAILURE_LOOKBACK_HOURS * 3_600_000;
  const recent = rows
    .filter((row) => isAggregateProbeEvent(row) && row.timestampMs > cutoff)
    .sort((a, b) => b.timestampMs - a.timestampMs)
    .slice(0, CONSECUTIVE_FAILURE_THRESHOLD);
  const failedRuns = recent.filter((row) => row.ok === false).length;
  return recent.length === CONSECUTIVE_FAILURE_THRESHOLD && failedRuns === CONSECUTIVE_FAILURE_THRESHOLD ? 1 : 0;
}

/** Evaluates both rows of `COMPOSITE_ALERT_HOGQL`. */
export function evaluateCompositeAlert(rows: readonly ProbeEventRow[], nowMs: number): AlertRow[] {
  return [
    { label: STALE_ALERT_LABEL, fire: evaluateStaleAlert(rows, nowMs) },
    { label: FAILURE_ALERT_LABEL, fire: evaluateConsecutiveFailureAlert(rows, nowMs) },
  ];
}

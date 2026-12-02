#!/usr/bin/env node
/**
 * check-stored-metrics — the ONLY accepted delivery proof for the ops-metrics relay (#3304,
 * FR-OMR-016). PostHog's metrics endpoint returns `200` even for an UNKNOWN project token
 * (https://posthog.com/docs/metrics), so an HTTP success proves nothing. This script queries the
 * STORED samples (`posthog.metrics`) through the read-only Query API and requires a fresh sample
 * for every allowlisted series.
 *
 * Env (same pattern as query.mjs / check-quota.mjs; never printed):
 *   POSTHOG_API_KEY     personal API key with query:read
 *   POSTHOG_PROJECT_ID  numeric project id
 *   POSTHOG_HOST        default https://us.i.posthog.com
 *   STORED_WINDOW_MIN   freshness window in minutes (default 30; the relay ticks every minute)
 *   --dump              print only { series: [[name, last_seen, samples]] } reviewed fields, exit 0
 *                       (capture a live fixture for the tests; docs/runbooks/posthog-operations.md)
 *
 * Exit codes (mirroring check-quota's contract):
 *   0 = every allowlisted series has a fresh stored sample
 *   1 = a real gap: one or more series missing or stale (named on stderr)
 *   2 = the check could not run: setup/transport/permission, or an UNRECOGNISED response shape
 *       (fail closed — a shape this script does not understand is never "all fresh")
 */
import { evaluateStoredSamples, validateStoredEnv } from './storedMetrics.mjs';

const HOST = (process.env.POSTHOG_HOST || 'https://us.i.posthog.com').replace(/\/$/, '');
const KEY = process.env.POSTHOG_API_KEY;
const PID = process.env.POSTHOG_PROJECT_ID;
const WINDOW_MIN = Number(process.env.STORED_WINDOW_MIN ?? '30');

const envErrors = validateStoredEnv(HOST, PID, WINDOW_MIN);
if (envErrors.length > 0) {
  for (const e of envErrors) console.error(e);
  process.exit(2);
}

const SQL = `SELECT metric_name, max(timestamp) AS last_seen, count() AS samples
FROM posthog.metrics
WHERE timestamp > now() - INTERVAL ${WINDOW_MIN} minute
GROUP BY metric_name`;

let payload;
try {
  const res = await fetch(new URL(`/api/projects/${PID}/query/`, HOST), {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query: SQL } }),
  });
  if (!res.ok) {
    console.error(`query -> ${res.status} (${errClass(res.status)})`);
    process.exit(2);
  }
  payload = await res.json();
} catch (err) {
  // Never interpolate the error itself — it can carry the request URL, and the key is in this env.
  console.error(`query request failed (${err?.name ?? 'Error'}) — the check did not run.`);
  process.exit(2);
}

const rows = Array.isArray(payload?.results) ? payload.results : null;
if (rows === null) {
  console.error('unrecognised response shape (no results array) — treating as NOT FRESH, never ok.');
  process.exit(2);
}

if (process.argv.includes('--dump')) {
  console.log(JSON.stringify({ series: rows, windowMin: WINDOW_MIN }, null, 2));
  process.exit(0);
}

const { exitCode, lines, fresh } = evaluateStoredSamples(rows, WINDOW_MIN, Date.now());
for (const line of lines) console.error(line);
if (exitCode === 0) console.log(`✓ stored samples fresh for all ${fresh}/${fresh} allowlisted series (window ${WINDOW_MIN}m)`);
process.exit(exitCode);

function errClass(status) {
  return status === 401 || status === 403 ? 'permission denied — check the key scopes' : 'transport/setup error';
}

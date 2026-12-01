/**
 * storedMetrics — the pure core of check-stored-metrics.mjs (importable by node:test).
 *
 * OPS_SERIES must stay in LOCKSTEP with `OPS_METRICS_ALLOWLIST` in
 * supabase/functions/ops-metrics/allowlist.ts — the Deno allowlist is the relay's export set and
 * this list is the acceptance set; scripts/posthog/spec/capacity.test.mjs asserts the lockstep by
 * reading both sources, so an allowlist change that skips this file fails a test.
 */

// Keep in lockstep with supabase/functions/ops-metrics/allowlist.ts (12 series).
export const OPS_SERIES = [
  'pg_up',
  'node_load1',
  'node_load5',
  'node_memory_MemAvailable_bytes',
  'pg_stat_database_num_backends',
  'pgbouncer_pools_client_waiting_connections',
  'node_filesystem_avail_bytes',
  'node_disk_io_time_seconds_total',
  'pg_stat_database_xact_commit_total',
  'pg_stat_database_xact_rollback_total',
  'pg_stat_statements_total_time_seconds',
  'pg_database_size_mb',
];

export function validateStoredEnv(host, pid, windowMin) {
  const errors = [];
  if (!host.startsWith('https://')) errors.push(`POSTHOG_HOST must be https (got ${host.replace(/[^htps:/.]/g, '*')})`);
  if (!/^\d+$/.test(String(pid ?? ''))) errors.push('POSTHOG_PROJECT_ID must be the numeric project id');
  if (!Number.isFinite(windowMin) || windowMin <= 0 || windowMin > 1440) {
    errors.push('STORED_WINDOW_MIN must be a number between 1 and 1440');
  }
  return errors;
}

/**
 * rows: Query API `results` — [metric_name, last_seen, samples] triples.
 * Returns { exitCode, lines, fresh } — 0 all fresh, 1 missing/stale named, 2 unrecognised row shape.
 */
export function evaluateStoredSamples(rows, windowMin, nowMs = Date.now()) {
  if (!Array.isArray(rows)) {
    return { exitCode: 2, lines: ['unrecognised response shape (results is not an array)'], fresh: 0 };
  }
  const seen = new Map();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 3 || typeof row[0] !== 'string') {
      return { exitCode: 2, lines: ['unrecognised row shape — expected [name, last_seen, samples]'], fresh: 0 };
    }
    seen.set(row[0], { lastSeen: row[1], samples: row[2] });
  }
  const missing = [];
  const stale = [];
  for (const name of OPS_SERIES) {
    const s = seen.get(name);
    if (!s) { missing.push(name); continue; }
    const t = Date.parse(s.lastSeen);
    if (!Number.isFinite(t)) { stale.push(`${name} (unreadable timestamp)`); continue; }
    const ageMin = (nowMs - t) / 60_000;
    if (ageMin > windowMin) stale.push(`${name} (last sample ${Math.round(ageMin)}m ago)`);
  }
  const lines = [
    ...missing.map((n) => `missing series: ${n}`),
    ...stale.map((n) => `stale series: ${n}`),
  ];
  const fresh = OPS_SERIES.length - missing.length - stale.length;
  if (missing.length || stale.length) {
    lines.unshift(`${OPS_SERIES.length - fresh}/${OPS_SERIES.length} allowlisted series are not freshly stored:`);
    return { exitCode: 1, lines, fresh };
  }
  return { exitCode: 0, lines, fresh };
}

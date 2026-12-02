/**
 * allowlist — the ONLY Supabase provider series the ops-metrics relay may export (#3304, AC-OMR-001/004).
 *
 * The Supabase Metrics API exposes ~200 Prometheus series (beta; names and labels may evolve —
 * https://supabase.com/docs/guides/telemetry/metrics). The relay exports exactly the entries below,
 * collapsed to ONE series per entry (low cardinality, FR-OMR-002): multi-sample entries are
 * disambiguated by an optional label `select` or a deterministic `pick` reducer; anything still
 * ambiguous is MISSING (fail loud, never chart a zero — FR-OMR-004).
 *
 * Labels are dropped at parse: the export carries NO attributes beyond `service.name`
 * (no datname/mountpoint/device values, no project ref, no host — AC-OMR-009).
 *
 * Tuning note (spec §2/§4-R2): the `select`/`pick` values below are best-guess until the T-3304-1
 * read-only scrape shows the labels our project actually exports; adjust HERE only.
 */
export interface SeriesRule {
  /** Verbatim Supabase series name (spec §4-R1: never renamed, so the mapping stays 1:1). */
  name: string;
  kind: 'gauge' | 'counter';
  concern: 'liveness' | 'cpu' | 'memory' | 'connections' | 'storage' | 'io' | 'query' | 'size';
  description?: string;
  /** Prometheus unit string when the series carries one. */
  unit?: string;
  /** Label equality the sample must match exactly (e.g. the app database). */
  select?: Record<string, string>;
  /** Deterministic reducer when several samples match after `select`. Absent => ambiguity is MISSING. */
  pick?: 'min' | 'max' | 'sum';
}

export const OPS_SERVICE_NAME_DEFAULT = 'supabase';

export const OPS_METRICS_ALLOWLIST: readonly SeriesRule[] = [
  // Liveness of the source itself: 0 or absent means the database endpoint is gone.
  { name: 'pg_up', kind: 'gauge', concern: 'liveness', description: 'Supabase database scrapeable (1) or not (0)' },
  // CPU: load averages (busy-rate from node_cpu_seconds_total needs per-core labels — deferred to
  // the alert SQL side once the live scrape shows the label shape; load1/5 carry the same alarm).
  { name: 'node_load1', kind: 'gauge', concern: 'cpu', description: '1-minute load average' },
  { name: 'node_load5', kind: 'gauge', concern: 'cpu', description: '5-minute load average' },
  // Memory: available bytes (min across NUMA nodes if the exporter splits them).
  { name: 'node_memory_MemAvailable_bytes', kind: 'gauge', concern: 'memory', unit: 'By', pick: 'min', description: 'Memory available (worst sample)' },
  // Connections: backends of the application database; pooler queue pressure summed across pools.
  { name: 'pg_stat_database_num_backends', kind: 'gauge', concern: 'connections', select: { datname: 'postgres' }, description: 'Backends of the app database' },
  { name: 'pgbouncer_pools_client_waiting_connections', kind: 'gauge', concern: 'connections', pick: 'sum', description: 'Pooler clients waiting (sum across pools)' },
  // Storage: free bytes on the worst mountpoint (a paired avail/total ratio needs the real
  // mountpoint labels — spec §4-R2; v1 alerts on the byte floor instead of a percentage).
  { name: 'node_filesystem_avail_bytes', kind: 'gauge', concern: 'storage', unit: 'By', pick: 'min', description: 'Free bytes, worst mountpoint' },
  // I/O: busy seconds across devices; the alert SQL derives the 30-minute busy rate.
  { name: 'node_disk_io_time_seconds_total', kind: 'counter', concern: 'io', unit: 's', pick: 'sum', description: 'Disk busy seconds (sum across devices)' },
  // Query pressure: commit/rollback of the app database (rollback ratio in the alert SQL).
  { name: 'pg_stat_database_xact_commit_total', kind: 'counter', concern: 'query', select: { datname: 'postgres' }, description: 'Committed transactions (app db)' },
  { name: 'pg_stat_database_xact_rollback_total', kind: 'counter', concern: 'query', select: { datname: 'postgres' }, description: 'Rolled-back transactions (app db)' },
  { name: 'pg_stat_statements_total_time_seconds', kind: 'counter', concern: 'query', unit: 's', pick: 'sum', description: 'Total statement time (pg_stat_statements)' },
  // DB size vs the plan ceiling (alert SQL constant).
  { name: 'pg_database_size_mb', kind: 'gauge', concern: 'size', unit: 'MB', select: { datname: 'postgres' }, description: 'App database size (MB)' },
] as const;

export const ALLOWLIST_NAMES: readonly string[] = OPS_METRICS_ALLOWLIST.map((r) => r.name);

export function ruleFor(name: string): SeriesRule | undefined {
  return OPS_METRICS_ALLOWLIST.find((r) => r.name === name);
}

/**
 * Dashboard fragment owned by the #3304 capacity slice (ops-metrics relay). Nobody else edits this
 * file. Provisioned by `provision-dashboards.mjs` (idempotent, upsert-by-name); the ALERT on the
 * alert-source insight is created by the OWNER in the PostHog UI (G-C) — click-path in
 * docs/posthog-dashboards.md § Capacity. Provisioning is free-tier sized: ONE insight + ONE alert
 * slot (https://posthog.com/docs/alerts — free tier: 5 alerts total; hourly checks on Free).
 *
 * Schema note (spec §2, ASSUMED): the `posthog.metrics` column names below (`timestamp`,
 * `metric_name`, `value`) follow the SQL-tab surface of the Metrics alpha — VERIFY them (and the
 * `dateDiff` spelling) in the SQL tab at provision time; the alpha may change them. `interval 30
 * minute` follows the spelling query.mjs already uses against the live API. The relay exports NO
 * labels, so bare series names identify rows (spec §4-R2).
 *
 * Alert semantics baked into the SQL (verified against https://posthog.com/docs/alerts, fetched
 * 2026-12-01): insight alerts are checked HOURLY on the Free plan and never send a resolve
 * payload, so "sustained" is expressed INSIDE the query (30-minute averages/rates — FR-OMR-012)
 * and "recovery" is receiver-side (auto-resolve timeout — FR-OMR-014). Freshness is a query row
 * (FR-OMR-013): a relay quiet for > 10 minutes — or pg_up < 1 — yields a row and fires the same
 * alert. Every row carries a normalized `breach_margin` (0 = at threshold, > 0 = breached), so
 * ONE fixed bound (`breach_margin > 0`) covers all concerns under any-row evaluation.
 *
 * Thresholds are the named constants in `bounds` — conservative defaults, tuned after 7 days of
 * data (FR-OMR-015). Queue age is deliberately absent: the provider endpoint does not export it;
 * queue health rides job_run / erp_push_outcome (docs/analytics-events.md S3/S4) and the future
 * queue_snapshot event (server-telemetry slice).
 */
import { hogql, NS } from '../queryBuilders.mjs';

const CAPACITY_SERIES_SQL = `'pg_up', 'node_load1', 'node_load5', 'node_memory_MemAvailable_bytes',
      'pg_stat_database_num_backends', 'pgbouncer_pools_client_waiting_connections',
      'node_filesystem_avail_bytes', 'node_disk_io_time_seconds_total',
      'pg_stat_database_xact_commit_total', 'pg_stat_database_xact_rollback_total',
      'pg_stat_statements_total_time_seconds', 'pg_database_size_mb'`;

const CAPACITY_SQL = `
-- One row per BREACHED concern; the alert checks breach_margin > 0 (any-row mode).
with bounds as (
  select
    2.0    as cpu_load1_max,        -- ~2x vCPU sustained (tune to the plan's vCPU count)
    2.5    as cpu_load5_max,
    3221225472.0 as mem_avail_min_bytes, -- 3 GiB available floor (ratio needs MemTotal: see note)
    200    as backends_max,         -- num_backends ceiling (tune to the plan's max_connections)
    5.0    as pooler_waiting_max,   -- pooler queue depth
    2147483648.0 as disk_free_min_bytes, -- 2 GiB free floor (ratio needs real mountpoint labels)
    0.8    as io_busy_rate_max,     -- disk busy-seconds rate over the window (tune to device count)
    0.05   as rollback_ratio_max,   -- rollbacks / commits over the window
    6553.6 as db_size_max_mb,       -- ~80% of the plan's included 8 GiB
    600    as freshness_max_age_s   -- relay quiet for > 10 minutes
),
win as (
  select
    metric_name,
    min(value) as v_min,
    max(value) as v_max,
    avg(value) as v_avg,
    max(timestamp) as last_seen
  from posthog.metrics
  where timestamp > now() - interval 30 minute
    and metric_name in (${CAPACITY_SERIES_SQL})
  group by metric_name
),
piv as (
  select
    (select v_avg from win where metric_name = 'node_load1') as load1_avg,
    (select v_avg from win where metric_name = 'node_load5') as load5_avg,
    (select v_min from win where metric_name = 'node_memory_MemAvailable_bytes') as mem_avail_min,
    (select v_max from win where metric_name = 'pg_stat_database_num_backends') as backends,
    (select v_avg from win where metric_name = 'pgbouncer_pools_client_waiting_connections') as pooler_waiting_avg,
    (select v_min from win where metric_name = 'node_filesystem_avail_bytes') as disk_free_min,
    (select v_max from win where metric_name = 'node_disk_io_time_seconds_total') as io_max,
    (select v_min from win where metric_name = 'node_disk_io_time_seconds_total') as io_min,
    (select v_max from win where metric_name = 'pg_stat_database_xact_commit_total') as commit_max,
    (select v_min from win where metric_name = 'pg_stat_database_xact_commit_total') as commit_min,
    (select v_max from win where metric_name = 'pg_stat_database_xact_rollback_total') as rollback_max,
    (select v_min from win where metric_name = 'pg_stat_database_xact_rollback_total') as rollback_min,
    (select v_max from win where metric_name = 'pg_database_size_mb') as db_size_mb,
    (select v_min from win where metric_name = 'pg_up') as pg_up_min,
    dateDiff('second', (select max(last_seen) from win), now()) as relay_age_s
),
rows as (
  select 'freshness' as concern,
    greatest(
      case when pg_up_min is not null and pg_up_min < 1 then 1.0 else 0.0 end,
      case when relay_age_s > freshness_max_age_s then 1.0 else 0.0 end
    ) as breach_margin,
    concat('pg_up ', coalesce(cast(pg_up_min as varchar), 'absent'), ', last sample ', round(relay_age_s / 60.0, 1), ' min ago') as detail
  from piv, bounds
  where pg_up_min is not null or relay_age_s is not null
  union all
  select 'cpu',
    greatest(greatest(coalesce(load1_avg - cpu_load1_max, -1.0), coalesce(load5_avg - cpu_load5_max, -1.0)) / cpu_load1_max, 0.0),
    concat('load1 avg ', round(load1_avg, 2), ', load5 avg ', round(load5_avg, 2), ' (bounds ', cast(cpu_load1_max as varchar), '/', cast(cpu_load5_max as varchar), ')')
  from piv, bounds
  where load1_avg is not null or load5_avg is not null
  union all
  select 'memory',
    case when mem_avail_min < mem_avail_min_bytes then (mem_avail_min_bytes - mem_avail_min) / mem_avail_min_bytes else 0.0 end,
    concat('available min ', round(mem_avail_min / 1048576.0), ' MiB, floor ', round(mem_avail_min_bytes / 1048576.0), ' MiB') as detail
  from piv, bounds
  where mem_avail_min is not null
  union all
  select 'connections',
    greatest(
      case when backends > backends_max then (backends - backends_max) / backends_max else 0.0 end,
      case when pooler_waiting_avg > pooler_waiting_max then (pooler_waiting_avg - pooler_waiting_max) / pooler_waiting_max else 0.0 end
    ),
    concat('backends ', round(backends, 0), '/', cast(backends_max as varchar), ', pooler waiting avg ', round(pooler_waiting_avg, 1))
  from piv, bounds
  where backends is not null or pooler_waiting_avg is not null
  union all
  select 'storage',
    case when disk_free_min < disk_free_min_bytes then (disk_free_min_bytes - disk_free_min) / disk_free_min_bytes else 0.0 end,
    concat('free min ', round(disk_free_min / 1048576.0), ' MiB, floor ', round(disk_free_min_bytes / 1048576.0), ' MiB')
  from piv, bounds
  where disk_free_min is not null
  union all
  select 'io',
    case when (io_max - io_min) / 1800.0 > io_busy_rate_max
         then ((io_max - io_min) / 1800.0 - io_busy_rate_max) / io_busy_rate_max else 0.0 end,
    concat('30-min busy rate ', round((io_max - io_min) / 1800.0, 3), ', max ', cast(io_busy_rate_max as varchar))
  from piv, bounds
  where io_max is not null and io_min is not null
  union all
  select 'query',
    case when commit_max > commit_min
              and (rollback_max - rollback_min) / greatest(commit_max - commit_min, 1.0) > rollback_ratio_max
         then ((rollback_max - rollback_min) / greatest(commit_max - commit_min, 1.0) - rollback_ratio_max) / rollback_ratio_max
         else 0.0 end,
    concat('rollback ratio ', round((rollback_max - rollback_min) / greatest(commit_max - commit_min, 1.0), 4), ', max ', cast(rollback_ratio_max as varchar))
  from piv, bounds
  where commit_max is not null and rollback_max is not null
  union all
  select 'size',
    case when db_size_mb > db_size_max_mb then (db_size_mb - db_size_max_mb) / db_size_max_mb else 0.0 end,
    concat('db size ', round(db_size_mb, 0), ' MB, max ', round(db_size_max_mb, 0), ' MB')
  from piv, bounds
  where db_size_mb is not null
)
select concern, breach_margin, detail from rows where breach_margin > 0
`;

// NOTE: the memory row uses a byte floor because node_memory_MemTotal_bytes is NOT in the relay
// allowlist; to switch to a 15%-of-total ratio (mem_avail_min_ratio), add MemTotal to BOTH
// supabase/functions/ops-metrics/allowlist.ts and scripts/posthog/storedMetrics.mjs (lockstep is
// test-enforced), then bound on mem_avail_min / mem_total < 0.15.

export default [
  {
    dashboard: `${NS} Capacity`,
    description:
      'Database & capacity signals from the ops-metrics relay (#3304): Supabase provider metrics exported to PostHog Application Metrics on a one-minute schedule, allowlist only, no labels. ALERT SOURCE: the breached-thresholds insight (any row, breach_margin > 0, hourly check — the free cadence; the receiver auto-resolves because insight alerts never send a resolve). ALPHA: metrics data is kept 30 days, the endpoint/schema may change before GA, and no price is published — see docs/posthog-dashboards.md § Capacity.',
    insights: [
      {
        name: `${NS} Capacity — breached thresholds (alert source)`,
        query: hogql(CAPACITY_SQL),
      },
      {
        name: `${NS} Capacity — relay freshness (sample age per series)`,
        query: hogql(
          `SELECT metric_name, dateDiff('second', max(timestamp), now()) / 60.0 AS age_minutes ` +
            `FROM posthog.metrics WHERE timestamp > now() - interval 24 hour ` +
            `AND metric_name IN (${CAPACITY_SERIES_SQL.split('\n').map((s) => s.trim()).join(' ')}) ` +
            `GROUP BY metric_name ORDER BY age_minutes DESC`,
        ),
      },
      {
        name: `${NS} Capacity — load average (30 days)`,
        query: hogql(
          `SELECT timestamp, value AS load1 FROM posthog.metrics WHERE metric_name = 'node_load1' ` +
            `AND timestamp > now() - interval 30 day ORDER BY timestamp ASC`,
        ),
      },
      {
        name: `${NS} Capacity — database connections (30 days)`,
        query: hogql(
          `SELECT timestamp, value AS backends FROM posthog.metrics WHERE metric_name = 'pg_stat_database_num_backends' ` +
            `AND timestamp > now() - interval 30 day ORDER BY timestamp ASC`,
        ),
      },
      {
        name: `${NS} Capacity — database size MB (30 days)`,
        query: hogql(
          `SELECT timestamp, value AS size_mb FROM posthog.metrics WHERE metric_name = 'pg_database_size_mb' ` +
            `AND timestamp > now() - interval 30 day ORDER BY timestamp ASC`,
        ),
      },
    ],
  },
];

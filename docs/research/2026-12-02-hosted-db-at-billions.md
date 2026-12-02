# What the hosted database offers at billions of rows (2026-12-02)

Ticket #3318. Question: for a hosted Postgres app expecting billions of ledger/report rows and
50-100 concurrent users reading through PostgREST, what does the platform offer today?

Sources: the platform's own current documentation only (docs fetched 2026-12-02; the site's
single-file docs dump was grepped for anything a page fetch did not show). No prices appear in
this file by design. Already covered, not repeated:
`docs/research/2026-11-03-future-performance-risks.md` FPR-13 (connection and compute ceilings
per project) and the filed partitioning/summary-table direction (#1746). Where a fact is absent
from the docs this file says "not documented".

## 1. Read replicas

| Question | Docs say | Source |
|---|---|---|
| Plans | Available for all projects on Pro, Team and Enterprise. | /docs/guides/platform/read-replicas ("Getting started") |
| Prerequisites | Project on AWS; at least the Small compute size; Postgres 15+; not on legacy logical backups (PITR implies physical backups). | same |
| Compute size | Replicas run on the same compute size as the primary and inherit it. Up to 2 replicas below XL; up to 5 on XL or larger. | same; /docs/guides/platform/manage-your-usage/read-replicas |
| Set up | Dashboard: Settings > Infrastructure; or Management API (marked beta) `read-replicas/setup` with a region. | same |
| Deploy time | Built from a physical backup, then catches up via archived WAL plus streaming. Time depends on database size and primary write activity; dashboard shows estimates. | same |
| Replication | Asynchronous. Hybrid of streaming replication (fast) and file-based log shipping from archived WAL (fallback, higher lag). | same |
| Lag | "There is a delay"; no typical value or bound is documented. Historical lag in seconds is charted per replica on the Database Reports page. A replica that cannot keep up (too small, degraded, heavy read load) can be dropped from streaming once WAL passes `wal_keep_size`. | same |
| Disk | Each replica has its own disk, sized at 1.25x the primary's. | manage-your-usage/read-replicas |
| Reads via PostgREST | Yes, with limits. Each replica has its own API endpoint. A load balancer endpoint routes `GET` to the closest database (geo-routing since 2025-04-04; was round-robin) and routes non-`GET` to the primary. Only `GET` is served by replicas; read-only RPC needs `get: true`. | read-replicas page |
| Not routed | Auth always goes to the primary. Storage and Realtime cannot use replicas. Custom domains bypass the load balancer (use the dedicated replica endpoints). | same |
| Pooler | Each replica gets a shared-pooler connection string. | same |
| Blocked operations | Project upgrades and data restores require all replicas to be removed first. | same |
| Also relevant | Config changes that need a restart restart replicas too; mismatched restarts can fail a replica. | /docs/guides/database/custom-postgres-config |

Fit for a report-heavy ledger: reads can be pushed off the primary, but the app must tolerate
lag (a user who writes then reads through the load balancer may read stale data) and the
`get: true`/GET-only rule means any read done as a POST RPC stays on the primary. The docs'
own guidance is to optimise queries and indexes first, scale compute while CPU is sustained
above 70%, and treat replicas as the next step mainly when the workload is 80%+ reads or at the
largest compute size.

## 2. Compute sizes, connection and pooler limits

Docs table (/docs/guides/platform/compute-and-disk). "Direct" = default max connections
(documented as recommended values, changeable via `max_connections`); "Pooler" = max pooler
clients.

| Size | CPU | RAM | Direct | Pooler | Disk IOPS base / max | Recommended max DB size |
|---|---|---|---|---|---|---|
| Nano | shared | up to 0.5 GB | 60 | 200 | 250 / 11,800 | 500 MB |
| Micro | shared | 1 GB | 60 | 200 | 500 / 11,800 | 10 GB |
| Small | shared | 2 GB | 90 | 400 | 1,000 / 11,800 | 50 GB |
| Medium | shared | 4 GB | 120 | 600 | 2,000 / 11,800 | 100 GB |
| Large | 2 dedicated | 8 GB | 160 | 800 | 3,600 / 20,000 | 200 GB |
| XL | 4 dedicated | 16 GB | 240 | 1,000 | 6,000 / 20,000 | 500 GB |
| 2XL | 8 dedicated | 32 GB | 380 | 1,500 | 12,000 / 20,000 | 1 TB |
| 4XL | 16 dedicated | 64 GB | 480 | 3,000 | 20,000 / 20,000 | 2 TB |
| 8XL | 32 dedicated | 128 GB | 490 | 6,000 | 40,000 / 40,000 | 4 TB |
| 12XL | 48 dedicated | 192 GB | 500 | 9,000 | 50,000 / 50,000 | 6 TB |
| 16XL | 64 dedicated | 256 GB | 500 | 12,000 | 80,000 / 80,000 | 10 TB |

- Larger variants (24XL, 48XL, optimized-CPU/memory/high-memory) appear only in the disk tables;
  their CPU/RAM/connection values are not in the compute table.
- Max disk size: 64 TB (gp3) or 60 TB (io2); can grow, never shrink. Recommended DB sizes are
  recommendations, not hard limits.
- Replication slots / WAL senders: 5 (Nano-Medium), 8 (Large), 24 (XL), 80 (2XL and up).
- Poolers (/docs/guides/database/connecting-to-postgres/pooling-and-limits): shared pooler
  (session and transaction mode) on all plans; a dedicated pooler (transaction mode only) on
  Pro and above, on the database machine. Pool size (backend connections) is a separate,
  adjustable setting from the client-connection ceiling in the table.
- API role timeouts (/docs/guides/database/postgres/timeouts): `anon` 3 s, `authenticated`
  8 s; dashboard and client-library queries can be raised to at most 60 s; longer work must use
  a pooler or direct connection.
- 50-100 concurrent users over PostgREST sit far under every row above (HTTP in front;
  consumers of direct connections are cron, workers, migrations). Size choice is driven by
  CPU/RAM/IOPS for the working set, not connection counts.

## 3. Declarative partitioning

- Supported: Postgres native range, list and hash partitioning, documented with examples
  (/docs/guides/database/partitions). Queries on the parent are pruned to relevant partitions.
- Documented limits: the partition key must be in every unique index (so primary keys become
  composite); hash partitions cannot be looked up by a specific value directly; docs advise
  against partitioning without need ("Partitions introduce complexity").
- RLS with partitioned tables: not documented on the partitions page or anywhere else found.
- PostgREST with partitioned tables: not documented.
- `pg_partman`: has its own extension page (/docs/guides/database/extensions/pg_partman).
  Enable in a dedicated schema; parent must already be declared partitioned; `create_parent()`
  takes a brief ACCESS EXCLUSIVE lock; time- or integer-based; maintenance must be scheduled
  with `pg_cron` or future partitions are not pre-created and retention is not applied.
  Plan/region availability: not stated.
- Docs call native partitioning "generally thought to have better performance" than the other
  tools, and point TimescaleDB hypertable users to native partitioning with `pg_partman`.
- Because RLS/PostgREST behaviour on partitions is not in the docs, treat it as "must be proven
  locally" (pgTAP + an e2e read) before relying on it. That is a repo proof task, not a
  docs finding.

## 4. Column-store and analytics options

| Item | Docs status |
|---|---|
| `timescaledb` | Has a page. Apache-2 edition only (community-edition features not available). Deprecated on Postgres 17 projects; still supported on Postgres 15 but must be dropped before upgrading to 17. |
| `pg_duckdb`, `pg_mooncake`, columnar/Hydra, `pg_parquet`, `pg_lakehouse` | Not documented (no extension page; names absent from the docs). |
| Full extension list | The overview page links to the dashboard list rather than printing it ("over 50 extensions"); extension requests go through a public discussion. Only extensions with their own page can be confirmed from docs. |
| OrioleDB | Alternative storage engine, public beta; chosen at project creation, cannot be added to or removed from an existing project. Row-oriented, not a column store. |
| Foreign data wrappers (Wrappers) | Documented for BigQuery and ClickHouse (read and write; select/insert/update/delete; truncate not supported; WHERE/ORDER BY/LIMIT and common aggregates pushed down; full result sets transfer into Postgres memory; materialized views on foreign tables may fail in logical backups; ClickHouse native-protocol ports only). DuckDB wrapper is documented as read-only (reads files/object storage and catalogs, including Iceberg). Snowflake and others also listed in the Wrappers set. No maturity label is given on the BigQuery/ClickHouse pages. |
| Foreign tables and RLS | FDWs do not provide RLS; docs say to keep them in a private schema. `postgres_fdw` has its own page. |
| Supabase Pipelines (change-data-capture to a warehouse) | Public alpha. Destinations: BigQuery, ClickHouse, DuckLake, Snowflake (all public alpha). Initial sync and ongoing replication still use resources on the source database. Manual logical replication to third-party tools is also documented. |
| High availability (Multigres) | Private alpha, not covered by the uptime SLA; not for production workloads at this stage. Not an analytics feature, listed so it is not mistaken for one. |

Take-away: for billions of rows the documented paths are (a) native partitioning plus
`pg_partman` inside the database, (b) a read replica for report reads, (c) pipelines or
wrappers to an external analytics store. Pipelines are alpha; no in-database column store is
documented.

## 5. Bulk load limits and guidance

From /docs/guides/database/import-data and /docs/guides/database/tables ("Bulk data loading"):
- Use `COPY` (text, CSV, binary), e.g. psql `\COPY`, through a direct connection string for
  large loads. `pg_dump` and `psql` are the recommended route between Postgres databases;
  `pgloader` for other engines.
- Dashboard CSV import: 100 MB limit; not recommended for very large datasets.
- Do not bulk-import through the REST API ("to avoid disruptions").
- Very large imports, as advised: back up first; raise statement timeouts only if needed;
  disable triggers during the load (`alter table ... disable trigger all`) and re-enable after;
  build indexes after the load; make sure disk is large enough (disk can be raised manually).
- The `pgloader` example sets `statement_timeout = 0`, large `wal_buffers` and `work_mem`
  and `max_wal_senders = 0` for the session.
- No row-count or throughput limit is documented. Load throughput is bounded by the disk
  IOPS/throughput of the chosen compute size (section 2). WAL generated by a load is retained
  for replicas and replication slots, so watch disk during a big load on a project that has
  either.
- Interaction with this repo: per-row triggers (org stamping, change capture) multiply load
  cost (FPR-05). The docs' "disable triggers" advice conflicts with those triggers being the
  tenancy and audit mechanism, so a billion-row backfill needs a deliberate loader design
  (stamp `org_id` in the load, write provenance once per batch), not a blanket trigger disable.

## Open items this research could not settle from the docs

1. Typical or maximum replication lag: not documented.
2. RLS and PostgREST behaviour on partitioned tables: not documented; prove locally.
3. Plan/region availability of `pg_partman`: not stated on its page.
4. Whether any in-database column store is offered: none documented; the extension list is
   only in the dashboard.
5. Throughput/row limits for COPY: not documented.

# Spec: ops-metrics relay — Supabase provider metrics → PostHog Application Metrics (#3304)

Status: built on branch `feat/1202-ph-db-metrics` (non-production). Production deploy + enabling the
schedule in production is the remaining owner gate. Design decision of record: **Option B** of
`docs/private/build-1215/overnight-1129/OBS-decisions-draft.md` §3 — a small in-stack relay on a
one-minute `pg_cron` schedule, sending an allowlist of ~12 series to PostHog Application Metrics
(open alpha) over OTLP/HTTP. No new vendor, no Grafana, no always-on scraping host.

## 1. Scope

**In:** the relay edge function (`supabase/functions/ops-metrics/`), the series allowlist with low
label cardinality, the reversible schedule migration (+ rollback), freshness / sustained / recovery
alert **definitions** (one SQL insight + one alert, owner-provisioned), a stored-sample acceptance
script, unit/deno + pgTAP proof.

**Out (and why):**

- **Queue age is NOT relayed** — the provider metrics endpoint does not export it. The app's real
  queues are rows (money outbox, cron history); they belong to events, not a scrape. The server
  telemetry slice (#3304 T-3304-5, branch `feat/1202-ph-server-telemetry`) owns the future
  `queue_snapshot` event; the money-push alarms (`erp_push_outcome`) already cover the operational
  half. Capacity alerts consume **zero** additional alert slots for queue age.
- PostHog **log alerts** (5-minute cadence) are #3305's lane. Metric-insight alerts on the Free plan
  check hourly (15-minute checks need Boost $250/mo, real-time needs Scale) — verified
  <https://posthog.com/docs/alerts> (fetched 2026-12-01). This slice's alert definitions are sized
  to the free hourly cadence.
- The browser analytics seams (`pmo-portal/src/lib/analytics/route.ts`, `useRouteFirstData.ts`,
  `events.ts`) belong to other workers — untouched.

## 2. Verified vs assumed (official docs, fetched 2026-12-01)

| Claim | Status | Source |
|---|---|---|
| Application Metrics is **open alpha**; any project can enable it; **30-day retention**; setup details **including the ingestion endpoint may change** before GA | **Verified** | <https://posthog.com/docs/metrics> |
| Ingestion: OTLP/HTTP `POST /i/v1/metrics`, `Authorization: Bearer <phc_… project token>` (query-param token also documented); **no token → 401**; **unknown token also returns 200** — a `200` alone proves nothing | **Verified** | <https://posthog.com/docs/metrics> |
| OTLP **JSON** (as opposed to protobuf) accepted on `/i/v1/metrics` | **Assumed** — docs point any "standard OpenTelemetry library or Collector" at the endpoint; the OTLP/HTTP JSON encoding is part of the OTLP spec. Proven for us only by the stored-sample acceptance (`scripts/posthog/check-stored-metrics.mjs`), never by a `200` | <https://posthog.com/docs/metrics> |
| Cumulative-temporality sums (Prometheus `_total` counters relayed verbatim) are chartable | **Assumed** — "Counter (sum)" type is verified; **temporality is not stated** in the docs. Reversible: the allowlist/encoder can switch to delta | <https://posthog.com/docs/metrics> |
| Metric identity = **name + type + attributes**; keep attribute values low-cardinality | **Verified** | <https://posthog.com/docs/metrics> |
| Metrics Overview shows per-service metric count / active series / **last seen** (a quiet exporter is flagged) | **Verified** | <https://posthog.com/docs/metrics/explore> |
| Alerting on a metric = save the chart as an insight, alert on the insight; SQL insights support **"any row"** evaluation (fixed thresholds only, label column names the row) | **Verified** | <https://posthog.com/docs/metrics/explore>, <https://posthog.com/docs/alerts> |
| Free tier: **5 alerts total** per org; hourly/daily checks on Free; 15-min needs Boost; real-time needs Scale/Enterprise | **Verified** | <https://posthog.com/docs/alerts> |
| **Insight alerts never send a resolve payload**; a receiver needs an auto-resolve timeout. Max 5 destinations per alert; webhook = Alertmanager v2 JSON over https | **Verified** | <https://posthog.com/docs/alerts> |
| **No published price for Application Metrics** (absent from the pricing product list); nothing states alpha usage is free | **Verified absence** | <https://posthog.com/pricing> |
| Supabase exposes ~200 Prometheus series at `https://<ref>.supabase.co/customer/v1/privileged/metrics`; **scrape once per minute**; HTTP Basic `service_role` + **Secret API key** (`sb_secret_…`); beta — names/labels may evolve; not self-hosted | **Verified** | <https://supabase.com/docs/guides/telemetry/metrics> |
| Which credential our project's endpoint accepts (an `sb_secret_` key vs the legacy `service_role` JWT already in the function env) | **Unverified** — prove once with a read-only scrape before enabling production (the relay accepts either via env, see §4 R3) | Supabase doc only documents the Secret key |
| The exact column names of `posthog.metrics` in HogQL | **Assumed** (`timestamp`, `metric_name`, `value`) — the docs show only `SELECT * FROM posthog.metrics`; the capacity SQL names its columns in one place and must be verified in the SQL tab at provision time (alpha schema may change) | <https://posthog.com/docs/metrics/explore> |
| Which filesystem/disk labels our project actually exports (`mountpoint`/`device` values) | **Unverified** — needs the T-3304-1 read-only scrape; the allowlist's `pick` reducers and the alert thresholds are tuned on that evidence | Supabase dashboard JSON (names only) |

## 3. Requirements (EARS)

### Ingestion relay

- **FR-OMR-001 (Ubiquitous):** The system SHALL relay, once per minute, exactly the allowlisted
  Supabase provider series to PostHog Application Metrics over OTLP/HTTP JSON.
- **FR-OMR-002 (Ubiquitous):** The system SHALL cap series cardinality: at most one exported series
  per allowlist entry, with **no attributes** other than `service.name` — no project ref, host,
  user/org id, or query text ever leaves in a label.
- **FR-OMR-003 (Event-driven):** When the source scrape fails (non-2xx, auth rejection, deadline,
  oversized body, unparsable text), the system SHALL return a stable failure code (`SCRAPE_FAILED`,
  `SOURCE_AUTH_FAILED`), never throw, and retry on the next tick.
- **FR-OMR-004 (Event-driven):** When an allowlisted series is absent (or ambiguous — several
  samples and no selector/pick resolves it), the system SHALL fail the run loudly
  (`MISSING_SERIES`) and name the missing series in the response body only — never chart a zero.
- **FR-OMR-005 (Event-driven):** When the PostHog export fails or exceeds its deadline, the system
  SHALL return `EXPORT_FAILED`, never throw; the source scrape is retried on the next tick.
- **FR-OMR-006 (State-driven):** While the PostHog project key or a source credential is unset, the
  system SHALL report `skipped` (not failed) and perform no fetches — the relay is off, not broken.
- **FR-OMR-007 (Ubiquitous):** The system SHALL bound every outbound body read (source ≤ 2 MiB) and
  the export deadline (≤ 5 s), so a hung endpoint or a huge payload cannot pin the worker.
- **FR-OMR-008 (Ubiquitous):** The system SHALL authenticate the cron tick with a dedicated bearer
  secret (constant-time compare); a wrong secret is a 401 and is not a run.
- **FR-OMR-009 (Ubiquitous):** Each completed run SHALL emit exactly one `job_run` event (the S3
  freshness contract): `items_processed` = exported data points, stable `error_code` on failure,
  `skipped` when disabled. Response and business behaviour never depend on the emit.
- **FR-OMR-010 (Ubiquitous):** The relay SHALL be reversible: the migration unschedules + drops its
  helper via the rollback file; disabling the Vault entries (or unsetting the function env) turns
  the relay into a documented no-op without code changes.

### Alerts (definitions shipped; provisioning is the owner's G-C step)

- **FR-OMR-011 (Ubiquitous):** Capacity alerting SHALL use **one** insight + **one** alert slot: a
  single SQL insight over `posthog.metrics` whose rows are one per breached concern (any-row
  evaluation, fixed thresholds, label column = concern), checked hourly on the Free plan.
- **FR-OMR-012 (Ubiquitous):** "Sustained" SHALL be expressed inside the query window (30-minute
  averages / rates computed in the SQL), not by counting repeated alert checks — PostHog insight
  alerts send on every check while firing and never send a resolve.
- **FR-OMR-013 (Ubiquitous):** Freshness SHALL be a query row: when the relay's service has no
  stored sample newer than 10 minutes, the insight yields a `freshness` row and the same alert
  fires (PostHog's Overview last-seen is the manual cross-check).
- **FR-OMR-014 (Ubiquitous):** "Recovery" SHALL be receiver-side: the alert definition specifies an
  auto-resolve timeout on the receiving webhook because insight alerts never send a resolved
  payload. Recovery-to-green is also visible in the insight itself (rows disappear).
- **FR-OMR-015 (Ubiquitous):** Alert thresholds SHALL live as named constants at the top of the
  insight SQL (vCPU count, memory floor, connection ceiling, disk floor, I/O busy rate, rollback
  ratio, DB-size headroom), each defaulted conservatively and tuned after 7 days of data.

### Acceptance (stored samples, not HTTP codes)

- **FR-OMR-016 (Ubiquitous):** Delivery acceptance SHALL be a stored-sample check
  (`scripts/posthog/check-stored-metrics.mjs`): query `posthog.metrics` via the read-only Query API
  and require a fresh sample for every allowlisted series. An HTTP 200 from the ingestion endpoint
  is never acceptance evidence (unknown tokens also 200 — verified).

## 4. Reversible choices made here (owner can overturn cheaply)

- **R1 — Series names verbatim** (`pg_stat_database_num_backends`, …). Not renamed to PostHog's
  dot-style: verbatim keeps 1:1 mapping with Supabase's docs/dashboard and the beta's own naming.
  The allowlist is the single place to rename later.
- **R2 — One label set per metric, zero attributes** beyond `service.name`. Multi-sample series
  (per-database, per-mountpoint, per-device) collapse via a per-entry `select` (e.g.
  `datname=postgres`) or a deterministic `pick` reducer (`min` worst-case for free bytes, `sum` for
  device counters). A paired avail/total **ratio** is deferred until the live scrape shows the real
  mountpoint labels; v1 alerts on a byte floor instead of a percentage (constants in the SQL).
- **R3 — Source credential seam:** the relay uses `SUPABASE_METRICS_API_KEY` (an `sb_secret_…`
  Secret API key) if set, else falls back to the legacy `SUPABASE_SERVICE_ROLE_KEY` JWT already in
  every function env. Which one the endpoint accepts is unverified (§2); the seam means either
  works without a code change, and the choice is an env value, not code.
- **R4 — `service.name` = `OPS_METRICS_SERVICE_NAME` env, default `supabase`** (fixed per
  deployment, not derived from the project URL — no ref in labels).
- **R5 — Cumulative sums** relayed verbatim for `_total` counters (no relay-side rate state); rates
  are computed in the alert SQL over the stored window.
- **R6 — The tick is registered as a house job** (`JOB_NAMES`/`JOB_FUNCTIONS` += `ops-metrics`) so
  the existing S3 job-freshness contract and dashboard cover it instead of a bespoke heartbeat.
- **R7 — Snapshot on a 200-but-empty series list:** a source response that parses to zero samples
  is `SCRAPE_FAILED` (fail loud), not an empty export.

## 5. Acceptance criteria (each owned by one test at the lowest layer)

| AC | Given | When | Then | Owning test |
|---|---|---|---|---|
| AC-OMR-001 | handler with correct bearer, both env credentials set, a captured Prometheus payload with extra unlisted series | POST `{}` | exactly one export POST to `<host>/i/v1/metrics` with `Authorization: Bearer <key>`; body is OTLP JSON whose metric names ⊆ allowlist; response 200 `{status:"ok", …}` | `ops-metrics/opsMetrics.test.ts` (deno, mocked fetch, real handler) |
| AC-OMR-002 | wrong bearer | POST | 401; zero outbound fetches; no `job_run` (401 is not a run) | same |
| AC-OMR-003 | `POSTHOG_PROJECT_KEY` unset | POST with valid bearer | 200 `{status:"skipped"}`; zero fetches; `job_run` status `skipped` | same |
| AC-OMR-004 | payload with unlisted series only | POST | nothing exported; run fails `MISSING_SERIES`; no non-allowlist name ever in the export body | same |
| AC-OMR-005 | payload missing one allowlisted series | POST | 200, `job_run` failed `MISSING_SERIES`, response body names the missing series, export still sent for the rest | same |
| AC-OMR-006 | source 500 / deadline / oversized / unparsable | POST | handler never throws; `job_run` failed `SCRAPE_FAILED`; no export attempted | same |
| AC-OMR-007 | source ok, export rejects / exceeds 5 s | POST | handler never throws; `job_run` failed `EXPORT_FAILED` | same |
| AC-OMR-008 | valid run | POST | exactly one `job_run` with `items_processed` = points and `duration_ms`; `OPTIONS` preflight emits nothing | same |
| AC-OMR-009 | any run | inspect export body | attributes are exactly `service.name`; no org/user/record values in any key or value | same |
| AC-OMR-010 | captured-style Prometheus text (HELP/TYPE, labels, escapes, timestamps); oversized body; two samples without selector/pick | parse | values parsed per selectors; >cap refused; ambiguous entry counts missing | `ops-metrics/promText.test.ts` |
| AC-OMR-011 | allowlist entries (gauges + counters) | encode | OTLP JSON: `resourceMetrics[].resource.attributes` = `service.name` only; gauges → `gauge`; counters → `sum` cumulative monotonic; integer-ns `timeUnixNano` | `ops-metrics/otlpMetrics.test.ts` |
| AC-OMR-012 | migrated database | inspect schedule | `ops-metrics-tick` scheduled `* * * * *`, active, exactly one row, command runs `public.ops_metrics_tick()`; helper is SECURITY DEFINER, revoked from `public`, `search_path` ends `pg_temp`; with no Vault rows it queues no HTTP request | `supabase/tests/2955_ops_metrics_relay_cron.test.sql` (pgTAP, test box) |
| AC-OMR-013 | Query API fixture responses (good / empty / shape-shifted) | run `check-stored-metrics.mjs` with fixture | good → exit 0 listing 12/12 series fresh; empty → exit 1 naming missing series; unknown response shape → exit 2 fail-closed (never "ok" on a shape it doesn't understand) | `scripts/posthog/check-stored-metrics.test.mjs` (node) |
| AC-OMR-014 | capacity spec fragment | validate | one `[PMO]`-prefixed dashboard + one SQL alert-source insight + viewer tiles; unique names (idempotent upsert precondition); thresholds are named constants in the SQL; no record ids/emails in any query text | `scripts/posthog/spec/capacity.test.mjs` (node) |

**Volume & budget notes (recorded, owner-visible):** ~44k `job_run` events/month (third minute job;
the S3 quota lever — thin the zero-work `ok` runs — is the documented follow-up if the quota check
flags it) + ~17k metric points/month (12 series × 1440/day, 30-day alpha retention). Application
Metrics has no published price (§2) — enabling it in production is an owner-acknowledged cost risk,
recorded in the runbook.

## 6. Remaining gate (NOT done by this branch)

1. Owner enables **Metrics** in the PostHog project (G-C) and acknowledges the alpha/no-published-price risk.
2. Director runs the T-3304-1 read-only scrape; tunes `select`/`pick` and the §5-R2 constants on the real labels (G-B).
3. Deploy the function (G-D: `supabase functions deploy ops-metrics`) + set env `OPS_METRICS_SECRET` (+ optionally `SUPABASE_METRICS_API_KEY`, `OPS_METRICS_SERVICE_NAME`), create Vault rows `ops_metrics_fn_url` / `ops_metrics_fn_secret`, then enable the schedule by inserting those rows (the migration is already applied by then; the tick no-ops until the Vault rows exist — same fail-safe as 0102).
4. Director runs `scripts/posthog/check-stored-metrics.mjs` — stored samples, not a 200 (G-B).
5. Owner provisions the `[PMO] Capacity` insight + the single alert (G-C) and drills it once in non-production; receiver sets the auto-resolve timeout (FR-OMR-014).

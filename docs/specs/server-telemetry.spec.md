# Server telemetry: jobs, ERP outcomes, money actions, OTLP logs and spans (#1532 S3/S4/S7, #3307, #3305)

Slice: one shared server telemetry wrapper under `supabase/functions/_shared` extending the EXISTING
producers (`jobRun.ts`, `erpPushOutcome.ts`, `posthogServer.ts`), not a second pipeline. Branch
`feat/1202-ph-server-telemetry`.

## Problem

`job_run` covers 5 of 6 scheduled edge jobs (`odoo-sweep` has no wrapper — no freshness signal at all).
`job_run` carries no correlation id, so a PostHog trace/log chain cannot be joined to the run it
belongs to. PostHog Logs and Tracing (OTLP ingestion) receive nothing from the server, so a failure has
no context beyond the platform's short log retention and no per-run waterfall for the sweep's outbox
recovery pass.

`m365-pkce-sweep` is NOT an edge function: it is a pure SQL cron (`0112_m365_db_hardening.sql`,
`delete from m365_pkce_states where expires_at < now()`), so it cannot be wrapped in `withJobRun`. Its
freshness record is Postgres's own `cron.job_run_details`. Emitting a `job_run` for it would need a
pg_net bridge into a function — a production deploy (owner gate), deliberately not built here.

## Decisions (made by the builder, reversible)

1. **OTLP/JSON wire format, hand-rolled encoder.** The OTel JS SDK was rejected for this slice: it is
   a heavy npm dependency on every wrapped invocation (the ERP sweep runs every minute — cold-start
   cost), and "OTel SDK runs in Supabase Edge Functions" is unproven here (OBS-decisions-draft
   §4.5/T-3305-0 spikes it separately). The JSON encoding is the OpenTelemetry proto3-JSON mapping
   (int64s as strings, hex ids, `{key, value:{stringValue}}` attributes). The encoder is ONE pure
   function pair (`toOtlpLogsRequest` / `toOtlpTracesRequest`) so it can be swapped for protobuf or
   the SDK without touching any caller. ⚑ **Assumed, not verified:** that PostHog's `/i/v1/logs` and
   `/i/v1/traces` accept `application/json` OTLP. The official docs point every language at an OTLP
   SDK/exporter (typically `http/protobuf`) and never show a raw JSON body; the ingestion endpoint
   also returns `200` even for an unknown project token (https://posthog.com/docs/distributed-tracing/installation/nodejs,
   fetched 2026-12-02). **A `200` proves nothing; the remaining gate is a stored-record check.**
2. **Endpoints + auth (verified 2026-12-02):** `<ph_client_api_host>/i/v1/logs` and
   `<ph_client_api_host>/i/v1/traces`, `Authorization: Bearer <ph_project_token>` (the same `phc_`
   project token the events pipeline uses) — https://posthog.com/docs/logs/installation,
   https://posthog.com/docs/distributed-tracing/installation/nodejs.
3. **Correlation id: one id everywhere.** `beginServerRun()` mints a 16-byte hex `traceId`; the same
   value rides the `job_run` event as `run_id`, every buffered log record's `traceId`, and the root
   span's `traceId`. A run is findable from its event and vice versa with one string.
4. **No global run context.** Edge isolates serve concurrent requests, so a module-level "current
   trace" could parent one run's spans onto another's trace. The trace is created per invocation
   inside `withJobRun` and handed to the handler as its second argument; the sweep passes it
   into the outbox-recovery deps. No mutable shared state.
5. **Spans ride the existing outcome seam.** The sweep's pass (1) outbox recovery drives each candidate
   through `createDbMoneyOutboxDeps`; when a run trace is supplied, `emitErpPushOutcome` records a
   `money.push` completed span (claim→transition, the duration the event already carries) plus an
   ERROR log for non-confirmed outcomes on that trace. Foreground `adapter-dispatch` pushes keep
   events only this slice — threading a trace through `AdapterSelectContext` touches five money-path
   files for no new information over the existing `erp_push_outcome` event; recorded as a follow-up,
   not silently skipped. The other sweep backstops (passes 5–7b) likewise keep events only.
6. **Sampling knob, failures exempt.** `SERVER_TELEMETRY_SAMPLE` (percent of OK runs exported,
   default 100; deterministic per runId). A run that ends `failed` exports even when sampled out.
   Freshness NEVER depends on the chain: `job_run` is always emitted unsampled.
7. **Volume bound.** 6 jobs ≈ 75k runs/month ≈ 2 logs + 1 span per run ≈ low single-digit MB/month
   against the shared 10 GB/month logs+traces meter (free allowance, https://posthog.com/docs/logs/pricing,
   fetched 2026-12-02 — matches OBS-decisions-draft §1.3).
8. **Privacy contract identical to `posthogServer.ts`:** per-log/per-span attribute allowlists are the
   enforcement point — a key not listed is dropped on the edge and THROWN under Vitest (strict);
   strings ≤ 64 chars; never amounts, record contents, emails, names, prompts, ERP error text or URLs.
   `org_id`/`outbox_id` are the already-shipped opaque ids (`SERVER_EVENT_ALLOWLIST` COMMON). Resource
   attributes: `service.name = pmo-edge`, `deployment.environment` (env `ENVIRONMENT`, default
   `unknown`; set via `supabase secrets set` at enablement — owner gate), `release` (the baked
   `DEPLOY_VERSION` sha).
9. **Money behaviour untouched:** the trace parameter is additive and optional at every seam; the
   existing `adapter-dispatch` and `erpnext-sweep` suites must pass unmodified; a mutation witness
   (`scripts/ph-money-telemetry-mutation.mjs`) proves disabling the money telemetry signal turns its
   tests red (same pattern as `scripts/odoo-replay-auth-mutation.mjs`).

## Requirements (EARS)

- **FR-SET-001:** When a scheduled job wrapped in `withJobRun` handles a request, the system SHALL emit
  exactly one `job_run` event carrying `run_id` (the run's trace id) in addition to its existing
  properties.
- **FR-SET-002:** When `odoo-sweep` (cron `odoo-sweep-tick`, */5, migration 0421) handles a
  correctly-authenticated tick, the system SHALL emit one `job_run` with `job='odoo-sweep'`,
  `org_count`, `items_processed` (orgs swept) and `org_error_count`.
- **FR-SET-003:** When `odoo-sweep` returns 200 with zero bound orgs, the system SHALL report
  `status='skipped'` (empty success: a run happened, freshness is satisfied) and never `failed`
  (ADR-0094 precedent, `summarizeErpSweep`).
- **FR-SET-004:** When every org in an `odoo-sweep` result carries an `error`, the system SHALL report
  `status='failed'` with `error_code='ODOO_SWEEP_FAILED'`; a partial failure SHALL stay `ok` with
  `org_error_count > 0` (the sustained-count alert source, same rule as `erpnext-sweep`).
- **FR-SET-005:** When a run starts, the system SHALL buffer an INFO log `job.start`; when the run
  ends it SHALL buffer a `job.finish` log at severity INFO (ok/skipped) or ERROR (failed) carrying the
  same allowlisted fields as the `job_run` event.
- **FR-SET-006:** When a money transition is reported while a run trace is active, the system SHALL
  record a `money.push` span on that trace; when the outcome is not `confirmed`, it SHALL additionally
  buffer an ERROR `money.push` log with the stable `error_code`.
- **FR-SET-007:** The system SHALL export buffered logs and spans as OTLP/JSON to
  `<POSTHOG_HOST>/i/v1/logs` and `/i/v1/traces` with `Authorization: Bearer $POSTHOG_PROJECT_KEY`
  before the wrapped function returns, under a bounded deadline (default 2 s), and SHALL register the
  in-flight export with `EdgeRuntime.waitUntil`.
- **FR-SET-008:** While `POSTHOG_PROJECT_KEY` is unset, the system SHALL perform no telemetry fetch
  (hard no-op) and leave `job_run`/response behaviour unchanged.
- **FR-SET-009:** When the exporter rejects, throws, hangs or returns any status, the system SHALL
  swallow the fault: the business response, the rethrow and the `job_run` event are unchanged.
- **FR-SET-010:** The system SHALL reject (strict) or drop (edge) any log/span attribute key outside
  the per-name allowlist and any string value longer than 64 characters.
- **FR-SET-011:** While `SERVER_TELEMETRY_SAMPLE` < 100, the system SHALL export the chain for the
  sampled-out share of OK runs only if the run ended `failed`.
- **FR-SET-012:** Where a wrapped job reports schedule freshness, a tick that never reached the
  function SHALL produce no event at all (no-run), which the existing missing-run alert distinguishes
  from FR-SET-003's empty success.

## Acceptance criteria

- **AC-SET-001 [D]** Given the real `odoo-sweep` handler behind its shipped `jobHandler` wrapper, when
  a tick with one bound org returns 200, then exactly one `job_run` is emitted with `status='ok'`,
  `run_id`, `org_count=1`, `items_processed` equal to the orgs whose sweep actually ran (a legitimately
  skipped org is no work and no error), and `org_error_count=0`. The items aggregation itself (a swept
  org counts, a skipped one does not) is asserted on the summarize at the same layer.
- **AC-SET-002 [D]** Given a wrong bearer or an OPTIONS preflight, when the request completes, then no
  `job_run` and no telemetry export fetch happen at all (no-run).
- **AC-SET-003 [D]** Given zero Odoo-bound orgs, when the tick returns `{orgs:0}`, then the `job_run`
  reports `status='skipped'` with no `error_code` (empty success, never failed).
- **AC-SET-004 [D]** Given one healthy and one erroring org, the run reports `ok` with
  `org_error_count=1`; given all orgs erroring, it reports `failed` with `error_code='ODOO_SWEEP_FAILED'`.
- **AC-SET-005 [D]** Given a successful run, when the OTLP logs export is captured, then the chain
  contains `job.start` and `job.finish` records sharing one `traceId`, equal to the `job_run` event's
  `run_id`, and the traces export contains a root span with the same `traceId`.
- **AC-SET-006 [D]** Given a handler that throws, when the wrapper finishes, then `job.finish` is
  severity ERROR with `error_code='UNHANDLED_EXCEPTION'`, the root span status is ERROR, and the
  original throw still propagates (reportEdgeError still sees it).
- **AC-SET-007 [D]** Given the exporter rejecting, throwing synchronously or hanging, when a run
  completes, then the response body/status, the rethrow and the emitted `job_run` are unchanged.
- **AC-SET-008 [D]** Given no `POSTHOG_PROJECT_KEY`, when a run completes, then zero telemetry fetches
  happen (logs, traces and events) and the response is unchanged.
- **AC-SET-009 [D]** Given an attribute key outside the allowlist (or a >64-char string), under Vitest
  (strict) the buffer call throws; on the edge path it is dropped without throwing.
- **AC-SET-010 [D]** Given a sweep-recovery transition (`quarantined`) while a run trace is active,
  when the run flushes, then the traces export carries a `money.push` child span (parented to the run
  root) with tier/domain/outcome/error_code/attempt_count/outbox_id/org_id, and the logs export
  carries an ERROR `money.push` record; a `confirmed` transition records the span but no failure log.
- **AC-SET-011 [G]** Given the mutation witness script, when the money telemetry signal is disabled at
  its anchor, then the money-span tests go red (exact count), and the restored source is green.
- **AC-SET-012 [D]** Given the five already-wrapped jobs' existing suites, when the wrapper gains the
  trace, then all existing assertions pass unmodified (`run_id` is additive).
- **AC-SET-013 [G]** Given `scripts/posthog/spec/jobs.mjs` and the new alert definitions fragment,
  when the tile/self-test runs, then the odoo-sweep freshness tile and every alert definition only
  reference allowlisted fields with no free text.
- **AC-SET-014 [O]** Owner gate (the exact remaining one): with `POSTHOG_PROJECT_KEY` and
  `ENVIRONMENT` set on a NON-PRODUCTION function environment, run one tick of a wrapped job and
  confirm in PostHog (Logs and Tracing, filtered `service.name = pmo-edge`) that the correlated chain
  is STORED — never inferred from a `200`, which an unknown token also returns. Then set
  `SERVER_TELEMETRY_SAMPLE` to taste and record the drill in the runbook evidence table.

## Statement freshness and durable outcome (#3307 follow-up; coordinator scope, 2 Dec)

The ERP sweep diagnosis (private `docs/private/build-1215/overnight-1129/OBS-erp-sweep-findings.md`)
showed the hourly native statement pass failing for 19 days with the error code living ONLY in the
tick's response body, which the pg_net 5 s response wait discards on exactly the 25 s full ticks that
fail. Observability-only additions (nothing about what the statement pass computes or publishes
changes; the DB full-run marker keeps its deliberate 0642 behaviour — statements have their OWN
freshness marker):

- **FR-SET-013:** When a tick runs the native statement pass, the system SHALL report on the SAME
  `job_run` event: `statement_status` (aggregate failed > progress > published > skipped > not-due),
  `statement_error_code` (the stable code from the `native-statement:<code>` error), and
  `statement_hours_since_publish` (max org age since the newest published snapshot; absent when an org
  never published). A field is emitted only when a tick that RAN the pass produced it — a money-only
  tick, or a tick whose statement module is switched off, claims nothing (the response body's
  `perOrg[].statement` cadence vocabulary is unchanged; the event is what stays silent).
- **FR-SET-014:** When any org errors, the system SHALL emit `org_error_codes`: the deduped, validated
  (≤ 40-char token) LEADING tokens of the per-org error strings — never the free text after the token.
- **FR-SET-015:** When the newest published snapshot for an org is older than 26 hours
  (`STALE_STATEMENT_PUBLISH_HOURS`) or the org has never published, the tick SHALL raise the DEDUPED
  operator action `erp-statements-not-publishing` (the database-durable record;
  `surfaceActionRequired` dedupes against an unread row for the same reason), and a publishing tick
  SHALL raise nothing further (the action clears by staying un-re-raised; the raised row waits for its
  reader). The freshness read MUST ignore NULL `published_at` rows (a legacy row must never read as
  never-published), the check SHALL run only for organisations whose financial-statements module is
  on, and a READ failure SHALL surface only as the stable `statement-freshness` token in
  `org_error_codes` — never as an org error, a `failed` tick, or a deferred hourly run.
- **FR-SET-016:** When the sweep's outbox recovery pass reports a money transition, the system SHALL
  record a `money.push` span on the run's trace and, for a non-confirmed outcome, an ERROR log; a
  foreground push (no trace) SHALL keep emitting the event only.

**AC-SET-015 [D]** fail: a statement-failed full tick reports `failed`/`ORG_SWEEP_FAILED` with
`statement_status='failed'`, `statement_error_code`, and `org_error_codes` containing
`native-statement`; free ERP text never rides the event. **AC-SET-016 [D]** no-run: a money-only tick
emits no statement fields at all (absence is distinguishable from failure) — owned by a test on the
SHIPPED cycle's own body (real `runErpSweepCycle` output through the real summarizer + wrapper), not
a hand-built shape. **AC-SET-017 [D]** recovery: a publishing tick clears the failure fields, carries
a small age, and the live freshness read raises nothing — including after a stale tick raised the
action; the age is the max across orgs and an age of 0 survives; a legacy NULL `published_at` row
never reads as never-published. **AC-SET-018 [D]** the live freshness read raises the deduped action
once for a stale (or never-published) org and reports the age; tests in
`supabase/functions/erpnext-sweep/jobRun.test.ts`. AC-SET-013's owning test is the fragment self-test
itself (fields allowlisted, the six jobs' windows present, the 26 h threshold equal to the shipped
constant) — one criterion, one id.

Reversible decision recorded: the durable counter/findings' F2 ("2 consecutive full ticks") is
implemented as the simpler stateless "publication older than 26 h" check — same intent, zero new
schema, deduped by `surfaceActionRequired`, and the SAME number backs the PostHog alert so the two
signals cannot drift.

## Traceability

| AC | Layer | Test |
|---|---|---|
| AC-SET-001..004 | Deno served test (real handler + mocked fetch) | `supabase/functions/odoo-sweep/jobRun.test.ts` |
| AC-SET-005..009 | Deno unit | `supabase/functions/_shared/jobRun.test.ts` (chain cases), `_shared/serverTelemetry.test.ts` |
| AC-SET-010 | Deno unit | `supabase/functions/_shared/serverTelemetry.test.ts` + `adapter-dispatch/moneyOutboxDeps.pushOutcome.test.ts` |
| AC-SET-011 | Mutation witness | `scripts/ph-money-telemetry-mutation.mjs` |
| AC-SET-012 | Deno (existing suites, unmodified) | CI deno-test-edge-fns.sh |
| AC-SET-013 | Script self-test | `scripts/posthog/spec/alerts.test.mjs`, executed by `scripts/run-script-tests.mjs` (CI "Repository script tests"; in the runner's NESTED list) |
| AC-SET-014 | Operator | `docs/runbooks/posthog-operations.md` S7 evidence row |
| AC-SET-015..018 | Deno | `supabase/functions/erpnext-sweep/jobRun.test.ts` |
| AC-SET-011 (sweep→deps wire) | Deno | `supabase/functions/erpnext-sweep/jobRun.test.ts` (real `buildErpSweepCycleDeps` wiring → one transition → span) |

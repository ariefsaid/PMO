# PostHog operations runbook

Operating the service through PostHog: AI traces, error alerts, job health, ERP push outcomes, observed use, demo funnels (issue #1532, [spec](../specs/posthog-operations.spec.md), [plan](../plans/2026-10-31-posthog-operations.md), [ADR-0096](../adr/0096-server-operational-telemetry-vs-consent-gated-analytics.md)).

This repo is public. Evidence lives in `docs/private/` or the Director's memory; write the location here, never a screenshot of customer-identifying data, a key, a hostname or an organisation id.

## Access and live verification

Use the current private operator access note for the management credential and target project.
Keep credential item names, vault names and account coordinates out of this public runbook.
Retrieve secrets into the command environment or process memory; never print them or save them
in evidence. The app's ingestion token cannot query analytics or inspect alert configuration.

If a documented lookup fails, list matching 1Password **item metadata** in accessible vaults,
then inspect field labels before retrieving the appropriate management credential. A failed
lookup does not establish that access is unavailable. Do not print item values while discovering it.

Verify permissions per operation: a key that can query events or list dashboards may be unable
to list alerts. Preserve the HTTP status and a sanitized error classification privately. A 403
is not an empty alert list; distinguish a scope denial from a feature-unavailable response.

For a read-only inspection:

1. Query event counts and latest timestamps over an explicit window. Separate browser analytics
   from server operational events, and identify the environment and traffic cohort privately.
2. List every dashboard, following pagination. Treat the dashboard recipes in this runbook as
   provisioning instructions; verify the corresponding objects exist in the live project.
3. List metric alerts, error-tracking alerts and notification functions, following pagination.
   Inspect enabled state, conditions, evaluation windows and destination configuration. Record
   successful empty responses separately from denied or unavailable endpoints.
4. Check quota response shape before calculating headroom. Only explicit usage and allowance
   values support a percentage; a successful response or billing flag alone does not.
5. Verify delivery separately with a controlled non-production drill. Record the trigger,
   evaluation time, delivery result and recipient acknowledgement privately. Configuration
   inspection alone does not prove delivery; a read-only inspection sends no test messages.

Live inspection on **2026-12-01** confirmed analytics ingestion. Operational acceptance and
account-specific findings are retained privately; this entry does not certify notification delivery.
The follow-up is indexed by [Performance and reliability observability — verified signals and alarms](https://github.com/ariefsaid/PMO/issues/3298).

### Interpreting performance and availability

`route_first_data` measures query settling after navigation, not paint or guaranteed usable
content. `cold` means the first navigation in a page load, not an empty browser cache. The
measurement has a 15-second timeout and records abandoned navigations. Report completed timings,
timeouts and abandonments separately; never treat a capped or abandoned open as a successful load.

Compare releases by route, device/network cohort and cold/warm navigation, with sample counts
and p50/p95. Check route identity and release coverage first, including null properties; mixed
or unattributed observations cannot establish that a particular release improved performance.
Job failure rates need all observed runs as the denominator and stable error-code breakdowns.
A missing job event needs comparison with the active integration and live schedule before it
is classified as an incident.

The edge health endpoint establishes runtime liveness. Database readiness, sign-in and critical
journey availability need their own checks. Infrastructure saturation requires provider metrics
or explicit instrumentation; browser event counts alone do not establish capacity or uptime.

## Capacity: Supabase provider metrics → PostHog Application Metrics (#3304)

What exists: the `ops-metrics` edge function (spec `docs/specs/ops-metrics-relay.spec.md`, branch `feat/1202-ph-db-metrics`) runs every minute (migration 2955; Vault-guarded tick, reversible via `rollback/2955_ops_metrics_relay_cron_down.sql`) and relays an ALLOWLIST of ~12 Supabase provider series to PostHog Application Metrics over OTLP/HTTP. No new vendor, no Grafana. Every run emits one `job_run` (S3 freshness contract); failures carry stable codes (`SOURCE_AUTH_FAILED`, `SCRAPE_FAILED`, `EXPORT_FAILED`, `MISSING_SERIES`) and never throw.

**Alpha risk (verified 2026-12-01 against https://posthog.com/docs/metrics):** Metrics is an open alpha — **data is kept 30 days**, setup details **including the ingestion endpoint may change** before GA, and **no price is published** (the product is absent from https://posthog.com/pricing). Enabling it is an owner-acknowledged cost risk. A `200` from the ingestion endpoint proves nothing (an unknown project token also returns `200` — same doc): acceptance is a stored-sample check.

**Acceptance (stored samples, not HTTP codes):** `node scripts/posthog/check-stored-metrics.mjs` (operator key with `query:read`, same env pattern as `check-quota.mjs`) queries `posthog.metrics` and requires a fresh sample for every allowlisted series. Exit 1 names missing/stale series; exit 2 = could-not-run (unrecognised shape fails closed). Run it after enabling the schedule in any environment.

**Alerts:** ONE insight + ONE alert slot — `[PMO] Capacity — breached thresholds (alert source)`, any-row evaluation on `breach_margin > 0`, hourly check (the free cadence; 15-min needs Boost). Sustained = 30-minute averages/rates inside the SQL; recovery = receiver auto-resolve (insight alerts never send a resolve); freshness = a query row when the relay is quiet > 10 minutes. Click-path + drill: `docs/posthog-dashboards.md` § Capacity.

**Fail-loud contract:** an allowlisted series that disappears (Supabase's beta "names and labels might evolve") turns the run `failed MISSING_SERIES` — never a charted zero. The fix is allowlist/selector tuning (`supabase/functions/ops-metrics/allowlist.ts`, lockstep-tested against `scripts/posthog/storedMetrics.mjs`), then re-deploy.

**Remaining gate (owner/Director, not a builder):** ① owner enables Metrics (acknowledging the alpha/no-price risk); ② one read-only scrape of the privileged metrics endpoint to tune `select`/`pick` + thresholds on the real labels; ③ deploy the function + set env (`OPS_METRICS_SECRET`, optionally `SUPABASE_METRICS_API_KEY`, `OPS_METRICS_SERVICE_NAME`), create Vault rows `ops_metrics_fn_url` / `ops_metrics_fn_secret` — the tick no-ops until they exist; ④ run the stored-sample check; ⑤ provision the insight + alert and drill it once. Record evidence in the table below.

## Evidence table

| AC | What was run | Date | Evidence location |
|---|---|---|---|
| AC-PHO-007 | | | |
| AC-PHO-010 | | | |
| AC-PHO-023 | | | |
| AC-PHO-051 | | | |
| AC-SET-014 (stored log chain + span, non-production) | | | |

## S1 AI

_Owned by slice S1._

### Verified against live docs (2026-10-31; event shape and cost rules re-verified 2026-12-02)

Source: PostHog "manual capture" reference for LLM analytics, and https://posthog.com/docs/ai-observability/calculating-costs + https://posthog.com/docs/ai-observability/installation/manual-capture (fetched 2026-12-02).

**Retry and cost rules added 2026-12-02 (spec `posthog-ai-retries-cost.spec.md`):**

- Every failed transport attempt of a model call emits its own error `$ai_generation` (`attempt` ordinal, `error_code` `RATE_LIMITED`/`UPSTREAM_ERROR`/`NETWORK`, `$ai_http_status` when the provider answered, `$ai_latency`), textless and tokenless, under the run's `$ai_trace_id`; the final generation carries `attempt` = the successful ordinal, and a burned budget emits one event per attempt with no extra terminal event. Retried calls = `attempt = 2` (dashboard tile; `> 1` would count one call several times).
- `$ai_total_cost_usd` is present ONLY when the provider reported a price (then `$ai_cost_passthrough: true`); a missing price is omitted so PostHog computes cost from tokens + its pricing (OpenRouter data first) and stamps `$ai_cost_model_source`. An operator reading the cost tiles should treat computed-vs-reported as visible via `$ai_cost_model_source`, and a model PostHog cannot price contributes nothing rather than 0.

| Event | Property | Type |
|---|---|---|
| `$ai_generation` | `$ai_trace_id` (required), `$ai_session_id`, `$ai_span_id`, `$ai_parent_id`, `$ai_model`, `$ai_provider` | string |
| `$ai_generation` | `$ai_input_tokens`, `$ai_output_tokens`, `$ai_http_status` | number |
| `$ai_generation` | `$ai_latency` (seconds), `$ai_total_cost_usd` (USD) | number |
| `$ai_generation` | `$ai_is_error` | boolean |
| `$ai_generation` | `$ai_input`, `$ai_output_choices` | array of `{role, content}` (demo org only here) |
| `$ai_span` | `$ai_trace_id`, `$ai_span_id`, `$ai_parent_id`, `$ai_span_name` | string |
| `$ai_span` | `$ai_latency`, `$ai_is_error`; `$ai_input_state` / `$ai_output_state` (demo org only here) | number, boolean, JSON |
| `$ai_trace` | `$ai_trace_id`, `$ai_session_id`, `$ai_latency`, `$ai_is_error`; `$ai_input_state` / `$ai_output_state` | as above |

Not documented by PostHog, so defined by us: the eval-result event (`ai_eval`, our own name; the docs name no external-capture event for evaluation results) and the extra keys `action`, `cached_tokens`, `reasoning_tokens`, `error_code`, `org_id`, `user_id`. Thumbs feedback in PostHog's own shape is a `survey sent` event carrying `$ai_trace_id`; that belongs to the surveys slice (S9). Until then `agent_feedback_rated` carries `run_id` and `$ai_trace_id`.

### AC-PHO-007: operator check of one live run

1. In a non-production session send one Assistant message that makes it call a tool.
2. Open [PMO] AI · Cost & Quality (and LLM analytics > Traces). Expect one trace with 1 or more generations and the tool span; model, tokens, cost, latency present; **no prompt or reply text** for a non-demo org.
3. Record date, org kind and result in the Evidence table above. Put any screenshot under `docs/private/`, never in the repo.

### AC-PHO-090 and 092: demo-org text and consent checks

1. Demo session, analytics on: the generation shows prompt and reply; the session replay link works; `user_id` set.
2. Same demo session after opting out on `/privacy`: new Assistant turns carry no text, no `user_id`, no `$session_id`.
3. A non-demo org with analytics on: `user_id` and `$session_id` set, still no text.

### Alerts

Cost per day and errored runs per day: see `docs/posthog-dashboards.md` S1 click-path 1. Thresholds are set after 7 days of data. Before relying on either alert, fire it once (lower the threshold temporarily) and confirm the destination receives it (an alert never proven to fire is a silent false signal).

### Online-eval notes

The judge runs inside `agent-chat` after the run completes, using the deployed (non-Claude) model, and costs one small model call per judged run (demo org: every run; other orgs: 1 in 4). It is not metered into `agent_usage` or credits; its spend is reported to PostHog as a `$ai_generation` with `action = eval` (tile "AI judge (eval) cost per day"). If that tile shows it matters, change `REAL_ORG_SAMPLE_MOD` in `agent-chat/aiJudge.ts`. The judge asks for no model fallbacks and drops any verdict from a Claude model.

## S2 Alerts and source maps

**Verified 2026-11-01** against PostHog's Error tracking docs (alerts; source-map upload CLI); re-verified **2026-12-01** (alerts REST API, spike detection, releases). Spec round 2: `docs/specs/posthog-error-ops.spec.md` (FR-PHO-100..109).

- **Issue alerts** (error tracking > Configuration > **Alerting** > **New notification**): "issue created or reopened" and spike. Destinations: Slack, Discord, Teams, **HTTP webhook**. Email exists only for trend alerts. So the webhook route to the Telegram send call (OQ-1) is supported; if the Telegram call rejects the webhook body shape, fall back to email via a trend alert on `$exception` count. The alerts are also REST-manageable (`/api/projects/:id/error_tracking/alerts/`, scopes `error_tracking:read`/`write`, per https://posthog.com/docs/api/error-tracking) — the earlier live inventory read a 403 from this endpoint; the Director first re-reads it with the operator key (G-B) before treating the native surface as unavailable.
- **Spike detection** (https://posthog.com/docs/error-tracking/spikes, verified 2026-12-01): per-issue rolling baseline over 5-minute buckets; configurable **minimum threshold** (noise floor for low-volume issues), **multiplier** and **snooze duration** (anti-fatigue spacing). Proposed starting values are recorded in the definitions; tune them at provisioning from 7 days of live data.
- **CLI**: `@posthog/cli`, pinned `0.19.0` in `scripts/upload-sourcemaps.mjs`. Steps: `sourcemap inject --directory <dist>`, then `sourcemap upload --directory <dist> --release-name <name> --release-version <sha7>`. It reads `POSTHOG_CLI_API_KEY` (personal key, scopes: error tracking write + organization read), `POSTHOG_CLI_PROJECT_ID`, optional `POSTHOG_CLI_HOST`. No other variables. (Latest CLI is 0.20.2 as of 2026-12-01; the pin stays 0.19.0 until the deploy rehearsal below proves a bump on the real upload path.)
- **How it joins up**: PostHog symbolicates by the chunk ids that `inject` writes into the JS (each served chunk carries `//# chunkId=…`; the SDK reads them and stamps `chunk_id` on captured frames), so the injected files must be what is served. The release metadata attaches to each stored exception at ingestion (`$exception_release`), and the `release` property (the 7-char commit id, registered in the browser and baked into edge bundles via `DEPLOY_VERSION`) filters issues by release.
- **Grouping by release and service** (FR-PHO-100..102): browser `$exception` carries `service = 'pmo-portal'`; edge `$exception` carries `service = 'pmo-portal-edge'` plus `release` = the deploy-stamped `DEPLOY_VERSION` (`scripts/stamp-edge-fns.sh` bakes it; `'dev'` unstamped). The `[PMO] Errors` dashboard tiles (`scripts/posthog/spec/errors.mjs`) chart exceptions by service, release and edge function.

### Alert definitions and provisioning (Director only; spec FR-PHO-103)

The definitions live as data in `scripts/posthog/spec/errors.mjs` (`ALERTS`): a **new-error issue alert** (`issue_created`, `throttle_seconds: 3600` — a flapping issue re-notifies at most hourly) and a **volume spike** (project-level detection config, proposed minimum threshold 5 / multiplier 10 / snooze 60 min). Noise and recovery semantics are recorded on each definition; the insight-alert budget is NOT spent (errors ride the native surface; the 5-slot ledger of #3298 stands).

Provision (never a builder/CI run):

1. `node scripts/posthog/provision-error-alerts.mjs` — dry-run plan, no network. Without `POSTHOG_API_KEY` it prints a clear skip and exits 0.
2. `node scripts/posthog/provision-error-alerts.mjs --apply` — upserts BY NAME (an existing alert is patched only when triggers/throttle differ; nothing is disabled or deleted). Idempotent; safe to re-run.
3. The spike detection config and the alert destinations stay UI steps: set the spike values in error tracking configuration, attach the OQ-1 operator webhook to both alerts, **Test function**, **Create & enable**.
4. An alert without a proven delivery is not operational: fire the drill below once and record the receipt privately.

### How the build behaves

`npm run build` runs `postbuild` (`scripts/upload-sourcemaps.mjs`). Only a Cloudflare Pages **production** build is a deploy build: it writes hidden maps, injects, uploads, then deletes every `.map` from `dist`. Any other build (CI `verify`, forks, local) prints `sourcemaps skipped: not a deploy build` and exits 0. A deploy build never fails on this step: a missing credential, no maps, or a failed inject or upload logs `sourcemaps WARNING: <reason>`, exits 0, and every `.map` is still deleted, so no map is served.

### Owner steps (PostHog / Cloudflare accounts; nothing is stored in the repo)

1. Cloudflare Pages > project settings > **Production** environment variables: add `POSTHOG_CLI_API_KEY` (secret) and `POSTHOG_CLI_PROJECT_ID`. Not Preview.
2. PostHog > error tracking > Configuration > **Alerting**: create "issue created or reopened" and a spike notification; destination per OQ-1 (webhook to the operator bot, or email); **Test function**; **Create & enable**.
3. Confirm exception rate limits and suppression rules (FR-PHG-032) exist; keep the screenshot under `docs/private/`.
4. Exception sources the alerts must cover: browser (`AnalyticsProvider` > `captureException`) and edge functions (`capturePosthogException`).

### Deploy rehearsal (Director, needs the credential)

In a scratch checkout: `CF_PAGES=1 CF_PAGES_BRANCH=production CF_PAGES_COMMIT_SHA=<sha> POSTHOG_CLI_API_KEY=… POSTHOG_CLI_PROJECT_ID=… npm run build` (from `pmo-portal`). Confirm `dist` has no `.map` and the maps appear under the release in PostHog. Then `node scripts/posthog/error-drill.mjs check-dist --dist <path-to-dist>` must print `check-dist ok` (no `.map` survived, every chunk carries the chunk-id reference). Record in the Evidence table.

### Fire-drill (AC-PHO-010 / AC-PHO-104)

No non-production deploy has source maps (Cloudflare previews are off). In a scratch checkout:

1. Add an uncommitted `throw new Error('fire-drill')` in a real route component's render path (a console-thrown error has no app frames and proves nothing).
2. Build with the rehearsal environment above and a real hex sha: `CF_PAGES_COMMIT_SHA=$(git rev-parse HEAD)`. The build bakes and the upload registers exactly its first 7 hex chars (the 7-char slice, `vite.config.ts` / `upload-sourcemaps.mjs`), and `verify` accepts only `[0-9a-f]{7,40}` — so a `fire-drill-<date>` style value can never match: `verify` would reject it, and even a longer value would not be what the stored events carry. Check the build log: no `sourcemaps WARNING` line, and `uploaded N maps`.
3. `node scripts/posthog/error-drill.mjs preflight` reports which steps can run where; `check-dist --dist <dist>` judges the build output (runs anywhere; no key needed).
4. `npx vite preview`, load the route.
5. `node scripts/posthog/error-drill.mjs verify --release $(git rev-parse HEAD | cut -c1-7)` (the 7-char slice the build baked; needs the read key `POSTHOG_API_KEY`, G-B): asserts the stored `$exception` carries the ingestion release stamp, chunk-id frames, and a frame resolving toward a source path with a line number. It skips with a message where the key is absent.
6. Confirm in PostHog by eye: the issue shows original file names and lines, and (after step 3 of provisioning) the alert arrived on the chosen channel.
7. Discard the checkout, resolve the drill issue, fill the AC-PHO-010 row of the Evidence table (evidence path in `docs/private/`).

## S3 Jobs

What exists: every scheduled job emits one `job_run` per run (see `docs/analytics-events.md` S3); the `[PMO] Jobs` dashboard recipe charts them once provisioned; a CI check fails a registered job that lacks the wrapper (`scripts/check-edge-fn-error-reporting.mjs`, `JOB_FUNCTIONS`).

**Cadences** (from the cron migrations at build time; confirm against the live schedule before setting alert windows): `erpnext-sweep` every minute, `clickup-webhook-worker` every 5 minutes (migration 0563 — an earlier "every minute" row here was stale), `clickup-sweep` every 5 minutes, `odoo-sweep` every 5 minutes (migration 0421), `agent-dispatch` hourly, `telegram-notify` hourly, `error-events-purge` daily. `m365-pkce-sweep` (0112) is a pure SQL cron with no edge function: no `job_run`, freshness from Postgres's own `cron.job_run_details`.

**Alerts** (click-path in `docs/posthog-dashboards.md` S3; definitions in `scripts/posthog/spec/alerts.mjs`): a missing-run trend alert per job on `job_run` count by `job` "less than 1" over 3x its cadence (minute jobs 5 min, 5-minute jobs 20 min, hourly jobs 3 h), plus one `status = failed` alert, plus `erpnext-sweep`'s `org_error_count > 0` (partial org failure) and the statement-freshness alert (`max statement_hours_since_publish > 26`). The absence alert is the point: it fires when the tick never reaches the function.

**Statuses.** `failed` carries a stable `error_code`; a job that returns 200 but skipped its work (missing Telegram secrets) is `failed`. A job with nothing to do by design (zero ERP- or Odoo-bound orgs, i.e. standalone, ADR-0094) is `skipped`, never `failed`. That distinction is the freshness contract (spec `server-telemetry.spec.md`): **no event at all** = the tick never ran (the missing-run alarm's job); **`skipped`** = an empty success (a run happened, nothing to do). Do not create the `erpnext-sweep` absence alert on an environment without an ERP binding.

**Why the code survives the response loss (#3307).** The cron posts through pg_net with a 5 s response wait while a full tick can take 25 s, so the tick body (with its per-org error text) is discarded on exactly the runs that fail. The durable signals are therefore ON THE EVENT AND IN THE DATABASE, not the body: `org_error_codes` (stable step tokens), `statement_error_code` (the native statement pass's stable code), `statement_hours_since_publish` (max org age since the newest published snapshot) on `job_run`, and a deduped `erp-statements-not-publishing` operator action raised from the tick once no snapshot has published for 26 h (`STALE_STATEMENT_PUBLISH_HOURS`, `statementPublishAgeHoursLive`). Diagnosis detail: `docs/private/build-1215/overnight-1129/OBS-erp-sweep-findings.md` (private).

**Positive control (AC-PHO-023, owner or Director, non-production):** an alert never proven to fire is a silent false signal. Disable one job's cron (a database write, run by the owner or Director, not a builder), wait past that job's window, confirm the alert arrives, re-enable the cron. Record the date and the evidence location in the Evidence table row AC-PHO-023.

**Quota check:** after one day of live emission, read the `job_run` count in PostHog and compare it with the sizing in the spec (~97k/month with `erpnext-sweep` and `clickup-webhook-worker` every minute). If it is on course to exceed that, apply the first lever (emit `ok` with zero items once per N runs on the two minute jobs, never thin failures) as a follow-up issue.

**Overhead.** Each run adds one bounded `fetch` (awaited up to 3 s) and one `res.clone().json()` of the already-small response body; PostHog down changes neither the response nor the rethrow (Deno test `jobRun.test.ts`).

## S4 Push outcomes

What exists: every fenced outbox transition (confirmed, failed, held, quarantined) emits one `erp_push_outcome` (see `docs/analytics-events.md` S4), from both the user's push and the sweep's recovery; the `[PMO] Money pushes` dashboard recipe charts them once provisioned.

**Alerts** (click-path in `docs/posthog-dashboards.md` S4): A = any `failed` outcome in `budget`, `revenue`, `procurement`, `expenses` within 15 minutes; B = any `needs_human = true` (a held command), whatever its attempt count; C = any `quarantined` outcome in those four domains (an ERP outage: unreachable pushes are quarantined by the sweep, never `failed`). Other domains are charted, not alerted. Only on environments with an ERP binding.

**Triage.** The event names the outbox row (`outbox_id`) and a stable `error_code`; the ERP text lives only on the row's `last_error`. Open the row before acting. A held command is resolved only through the Admin-only, audited `release_outbox_hold` RPC (held → failed), never by re-pushing.

**Guarantees (Deno `adapter-dispatch/moneyOutboxDeps.pushOutcome.test.ts`):** emitted only when the write-back reports this call transitioned the row (a retry or superseded finalize emits nothing); PostHog rejecting, throwing or hanging changes no write-back result; no amounts, names or ERP text leave. The existing `adapter-dispatch` and `erpnext-sweep` suites run unmodified.

**Positive control (owner or Director, non-production):** two steps, one per path. (1) Alert A: push one budget that the ERP rejects (a validation reject on a non-production binding); confirm alert A arrives with `error_code = commit-rejected`. (2) Alert C: point the binding at an unreachable host, push one budget, wait past the claim lease and one sweep run; confirm alert C arrives with `outcome = quarantined`, `error_code = committing-lease-expired` (an unreachable ERP never produces `failed`). Restore the binding. Record the date and evidence location on a line below this paragraph.

## S4b Availability probe

_Owned by the #3306 slice. Spec: `docs/specs/ph-availability-probe.spec.md`; code: `workers/availability-probe/` (deploy runbook in its README)._ A Cloudflare Worker on a 15-minute cron (owner ruling — not GitHub Actions) checks frontend reachability, edge `health` liveness and a read-only sign-in/read journey as a least-privilege probe identity (role `Engineer`), and ingests four `probe_run` events per run (see `docs/analytics-events.md` § S4b). Events report every run; the ALARMS are the two conditions below, computed in the query so a single blip never pages. PostHog-down is covered independently (the probe itself calls Telegram when a configured ingestion fails) — recording "PostHog down" is never attempted through PostHog.

### Alert click-path (owner account; one of the five free alert slots)

Free tier: 5 alerts org-wide, finest check interval hourly (15-minute checks need Boost — verified https://posthog.com/docs/alerts, 2026-12-02). ONE composite alert covers both alarms:

1. Create a **SQL insight** (New insight > SQL) with:

```sql
SELECT 'probe_stale_no_run_in_30m' AS label,
       if(runs < 1, 1, 0) AS fire
FROM (SELECT count() AS runs FROM events
      WHERE event = 'probe_run' AND properties.check = 'run'
        AND timestamp > now() - INTERVAL 35 MINUTE)
UNION ALL
SELECT 'probe_failed_3_consecutive_runs' AS label,
       if(recent_runs = 3 AND failed_runs = 3, 1, 0) AS fire
FROM (SELECT count() AS recent_runs,
             countIf(ok = false) AS failed_runs
      FROM (SELECT properties.ok AS ok
            FROM events
            WHERE event = 'probe_run' AND properties.check = 'run'
              AND timestamp > now() - INTERVAL 24 HOUR
            ORDER BY timestamp DESC
            LIMIT 3))
```

   Verify the preview shows `fire = 0` for both rows (a healthy probe at 15-min cadence has ≥1 aggregate event in any 35-minute window — tolerating a single missed tick or ingestion lag — and <3 consecutive failed latest runs) BEFORE saving.
2. On the saved insight: **Monitor > Alerts > New alert**. Condition: **has value**, **more than 0**. Result to check: **any row** (the composite's any-row mode fires when either labelled row crosses — the label names which). Check frequency: **hourly** (the free ceiling; Boost makes it 15-minute). Destination: the operator channel (same as S2/S3; webhook destination is Alertmanager-v2 JSON, https only).
3. Fallback if any-row misbehaves on the union: save the two sub-selects as two separate SQL insights and alert them separately (stale `count()` over `INTERVAL 35 MINUTE` "less than 1"; 3-consecutive-fail subquery "more than 0") — costs a second slot.
4. Insight alerts send on every check while firing, never a resolve, and AUTO-DISABLE when the insight changes shape (verified) — after any edit to this insight, re-check the alert's enabled state on Monitor > Alerts.

### Drills (positive controls; an alert never proven to fire is a silent false signal)

Record date + evidence location in the Evidence table below. Non-production first.

1. **Stale alarm (AC-12):** pause the worker's cron (Cloudflare dashboard > Workers > pmo-availability-probe > Triggers) for 30+ minutes; the `probe_stale_no_run_in_30m` row must flip; then re-enable. (A cheaper partial: point `FRONTEND_URL` of a scratch deploy at a dead host — that exercises the failure alarm instead.)
2. **Failure alarm (AC-13):** point a scratch deploy's `FRONTEND_URL` at a dead host for 3 consecutive runs (45 min) and confirm `probe_failed_3_consecutive_runs` fires; restore. A single deliberately broken run must NOT fire it (the blip-proof).
3. **PostHog-down path (AC-14):** set `POSTHOG_HOST` to an unreachable host on the scratch deploy; after one run the operator chat receives the fixed-format Telegram message; restore. (Requires `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID` Worker secrets — the same bot + chat as `telegram-notify`.)
4. **Identity permission proof (AC-15):** once, at identity creation: with the probe identity's token, attempt one write (e.g. `POST /rest/v1/companies`) and confirm RLS refuses it (403/`42501`); record role, environment, date. The journey itself stays read-only by construction (GET-only after the auth grant).

### Triage and recovery

| Signal | First look | Recovery |
|---|---|---|
| `probe_stale_no_run_in_30m` | Cloudflare > Workers > pmo-availability-probe > Logs (is the cron firing at all?) | cron misconfigured → fix Triggers; deploy missing → `npx wrangler deploy`; account-level pause/billing → owner |
| `probe_failed_3_consecutive_runs` with `fe` failing | is the Pages deployment up? | redeploy the SPA; check Pages build logs |
| `api` failing (`HTTP_5xx`, `TIMEOUT`) | open `/functions/v1/health` in a browser — version string tells the deployed fn age | redeploy edge functions (`supabase functions deploy health`); Supabase status page if platform-wide |
| `journey` failing `AUTH_REJECTED` | probe identity password rotated or account disabled | rotate `PROBE_PASSWORD` secret (`wrangler secret put`); re-invite the identity if deleted — never a real user's account |
| `journey` failing `HTTP_4xx` on the read | RLS/policy change landed | check the policies on `companies`; the probe identity's org membership |
| `NOT_CONFIGURED` journey | probe identity secrets unset at deploy | set `PROBE_EMAIL`/`PROBE_PASSWORD`; create alerts only after a green day |
| Telegram messages (PostHog delivery failing) | PostHog status + ingestion host reachability | restore ingestion; the probe needs no action — it keeps reporting on schedule |

Alert thresholds are reviewed against the first 7 days of live data (a healthy run is 4 events / 15 min; ~11.6k events/month, quota-trivial). The manual drill trigger is `GET https://<worker>/__probe/run` with `Authorization: Bearer <TRIGGER_SECRET>` (401 when unset) — it runs the identical path as the cron.

## S5 Business events

_Owned by slice S5._

## S6 Demo funnels

### Funnel filter shape (S6-T1)

Not read against the live project (no key in a builder's hands). The shape follows PostHog's `FunnelsQuery`
schema and the shipped builder: `source.properties = [{ type: 'event', key: 'demo_audience', operator: 'exact',
value: ['prospect'] }]` and `breakdownFilter = { breakdown: 'demo_account', breakdown_type: 'event' }`.
**Operator check (owner or Director, once, after provisioning):** open the funnel; with a prospect-labelled
session recorded, the breakdown must list that session's `demo_account` and nothing else. If it is empty or
unfiltered, the filter belongs elsewhere (cohort or `filterTestAccounts`): change `demo.mjs`, do not guess.

### Heatmap and replay recipe (FR-PHO-052)

No code: `capture_heatmaps` is on for everyone, replay runs for the prospect demo only (`demo_audience = prospect`,
ADR-0022). Demo screens to review:

1. Projects list
2. A project's Budget tab
3. Procurement board
4. Receivables

For each: open the demo app on that route, open the PostHog toolbar (Toolbar, Heatmaps, set the URL to that
route), pick Clicks, then Rageclicks. Replays: Session replay, filter `demo_audience = prospect`, watch sessions
that visited the same route. Heatmaps are not billed against events (`client.ts`, comment at `capture_heatmaps`).
Heatmaps and replays exist only for demo sessions; do not point the toolbar at a real organisation.

### Role limits (FR-PHO-051)

Budget activation, purchase approval and invoice approval are role- and separation-of-duties-gated
(`src/auth/policy.ts`; the database is the authority). No single demo persona completes all four steps. The
funnel therefore reads as "furthest step reached per account"; a drop at a step can be a role limit, not a
usability problem. Read it with the persona chosen (`Demo personas chosen` tile) before drawing conclusions.

### Quota check (NFR-PHO-QUOTA-001)

Not run by the builder (needs the operator's key). Operator: run `node scripts/posthog/check-quota.mjs` exactly as
in `docs/analytics-events.md` § Quota safety, and write `recordings` and `events` as a percentage of the allowance
in the line below. Only `recordings` is at risk from this slice; the funnel adds no events.

- Quota read: not yet run (date, `recordings` %, `events` %).

### AC-PHO-051 (owner verification)

Scripted pass as the demo personas through project, budget, purchase and invoice; open the funnel and record
the reached steps in the Evidence table above (evidence location in `docs/private/`). Not automatable against a
third-party SaaS.

## S7 Logs and traces (server telemetry)

The seam is built (`_shared/serverTelemetry.ts`; spec `server-telemetry.spec.md`, doc
`docs/analytics-events.md` § S7). Nothing flows until `POSTHOG_PROJECT_KEY` exists on the functions
environment; until then every export is a no-op and this section is the remaining gate, owned by the
owner (G-C/G-D):

1. **Enable:** `supabase secrets set ENVIRONMENT=staging` on the non-production environment (the
   `deployment.environment` resource attribute; `release` is the baked per-bundle sha). The events
   token enables the chain on the next tick.
2. **Prove storage, not delivery:** filter PostHog Logs by `service.name = pmo-edge` and confirm a
   `job.start` → `job.finish` chain sharing one trace id with that tick's `job_run.run_id`, then one
   trace waterfall (root `job.<job>`) in Tracing. A `200` from the endpoints proves nothing — an
   unknown project token also returns `200`, and OTLP/JSON acceptance is an assumption this build
   states explicitly (the fix, if needed, is contained to the two encoders in `serverTelemetry.ts`).
3. **Log alerts:** create the two definitions in `scripts/posthog/spec/alerts.mjs` (job-finish ERROR,
   money.push ERROR; 15-minute rolling window). Log alerts resolve automatically; confirm the
   five-alert budget interaction before adding more.
4. **Volume check:** one day after enablement, compare the Logs+Traces GB meter against the sizing in
   the spec (low single-digit MB/month at the default sample of 100). Tune `SERVER_TELEMETRY_SAMPLE`
   down before paying anything.
5. **Evidence:** record the drill date, environment and the stored chain (private, `docs/private/`)
   on the AC-SET-014 row of the Evidence table.

**Overhead.** Per run: two bounded POSTs (≤ 2 s deadline, awaited, also `EdgeRuntime.waitUntil`-ed);
exporter faults change no response, no rethrow and no event (Deno tests `serverTelemetry.test.ts`,
`jobRun.test.ts`). The money path's transitions additionally report a `money.push` span on the sweep's
run trace; the mutation witness `scripts/ph-money-telemetry-mutation.mjs` proves that disabling the
signal turns the span tests red while every write-back stays green.

## S9 Feedback and surveys

_Owned by slice S9._ Operator checks (the survey definitions are in `docs/posthog-dashboards.md` § S9).

1. **Published?** Header shows a Feedback button for a signed-in user; if not, the survey `[PMO] Feedback` is not launched or analytics is off for that browser.
2. **Never in a form.** Open any "New ..." page and an edit dialog, wait two minutes after the first core flow: no survey appears until the form is closed.
3. **One in 30 days.** After answering a prompted survey, reload in the same browser: no prompted survey for 30 days (the Feedback button still works). Another browser can show one: see the ceiling in `docs/analytics-events.md` § S9.
4. **Switch.** As an org Admin turn Feedback and surveys off (Administration > Organization integrations): the button disappears after the next page load. As any other role the row is read-only.
5. **Quota.** Survey answers count against the `survey_responses` resource in the quota check (`node scripts/posthog/check-quota.mjs`); a prompted survey every 30 days per user is far below any plan.

## Q Quota fixture capture (slice Q, needs the operator's key)

Why: the quota check fails closed on shape, and its fixture must come from the live API, not from docs (the
earlier invented fixture passed against a shape the API never returned). Slice Q's remaining tasks
(unrecognised-resource guard, 85% cases for `events`, `exceptions`, `recordings`) start only from this capture.

1. Run the check exactly as in `docs/analytics-events.md` § Quota safety (same key fetch, same project id), adding `--dump`:
   `node scripts/posthog/check-quota.mjs --dump > /tmp/quota.live.json`
2. Verify the live response supplies per-resource usage and allowance numbers before preparing a fixture. Do not invent missing values or interpret a billing flag as headroom. Keep the raw response private; any fixture must contain only reviewed resource names, booleans and numbers, with no account coordinates.
3. Save it as `pmo-portal/src/lib/analytics/quota.live.fixture.json` and tell the builder. Then: tests first in `quota.test.ts`
   (fixture exits 0; `events`, `exceptions`, `recordings` at 85% exit 1 naming the resource; an extra unknown resource exits 2 naming it),
   then `KNOWN_RESOURCES` in `quota.mjs` as a literal list with a "captured from a live response <date>" comment.
4. Residual risk, stated: a resource PostHog adds later turns the daily workflow red (exit 2, "could not run") until its name is added. That is the chosen fail-closed behaviour.

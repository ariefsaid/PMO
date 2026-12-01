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

**Verified 2026-11-01** against PostHog's Error tracking docs (alerts; source-map upload CLI).

- **Issue alerts** (error tracking > Configuration > **Alerting** > **New notification**): "issue created or reopened" and spike. Destinations: Slack, Discord, Teams, **HTTP webhook**. Email exists only for trend alerts. So the webhook route to the Telegram send call (OQ-1) is supported; if the Telegram call rejects the webhook body shape, fall back to email via a trend alert on `$exception` count.
- **CLI**: `@posthog/cli`, pinned `0.19.0` in `scripts/upload-sourcemaps.mjs`. Steps: `sourcemap inject --directory <dist>`, then `sourcemap upload --directory <dist> --release-name <name> --release-version <sha7>`. It reads `POSTHOG_CLI_API_KEY` (personal key, scopes: error tracking write + organization read), `POSTHOG_CLI_PROJECT_ID`, optional `POSTHOG_CLI_HOST`. No other variables.
- **How it joins up**: PostHog symbolicates by the chunk ids that `inject` writes into the JS, so the injected files must be what is served. The `release` property on browser exceptions (the 7-char commit id, `src/lib/analytics/client.ts`) only filters issues by release.

### How the build behaves

`npm run build` runs `postbuild` (`scripts/upload-sourcemaps.mjs`). Only a Cloudflare Pages **production** build is a deploy build: it writes hidden maps, injects, uploads, then deletes every `.map` from `dist`. Any other build (CI `verify`, forks, local) prints `sourcemaps skipped: not a deploy build` and exits 0. A deploy build never fails on this step: a missing credential, no maps, or a failed inject or upload logs `sourcemaps WARNING: <reason>`, exits 0, and every `.map` is still deleted, so no map is served.

### Owner steps (PostHog / Cloudflare accounts; nothing is stored in the repo)

1. Cloudflare Pages > project settings > **Production** environment variables: add `POSTHOG_CLI_API_KEY` (secret) and `POSTHOG_CLI_PROJECT_ID`. Not Preview.
2. PostHog > error tracking > Configuration > **Alerting**: create "issue created or reopened" and a spike notification; destination per OQ-1 (webhook to the operator bot, or email); **Test function**; **Create & enable**.
3. Confirm exception rate limits and suppression rules (FR-PHG-032) exist; keep the screenshot under `docs/private/`.
4. Exception sources the alerts must cover: browser (`AnalyticsProvider` > `captureException`) and edge functions (`capturePosthogException`).

### Deploy rehearsal (Director, needs the credential)

In a scratch checkout: `CF_PAGES=1 CF_PAGES_BRANCH=production CF_PAGES_COMMIT_SHA=<sha> POSTHOG_CLI_API_KEY=… POSTHOG_CLI_PROJECT_ID=… npm run build` (from `pmo-portal`). Confirm `dist` has no `.map` and the maps appear under the release in PostHog. Record in the Evidence table.

### Fire-drill (AC-PHO-010)

No non-production deploy has source maps (Cloudflare previews are off). In a scratch checkout:

1. Add an uncommitted `throw new Error('fire-drill')` in a real route component's render path (a console-thrown error has no app frames and proves nothing).
2. Build with the rehearsal environment above and `CF_PAGES_COMMIT_SHA=fire-drill-<date>` style sha (any 7+ chars). Check the build log: no `sourcemaps WARNING` line, and `uploaded N maps`.
3. `npx vite preview`, load the route.
4. Confirm in PostHog: (a) the issue shows original file names and lines, (b) the alert arrived on the chosen channel.
5. Discard the checkout, resolve the drill issue, fill the AC-PHO-010 row of the Evidence table (evidence path in `docs/private/`).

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

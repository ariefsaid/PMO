# PostHog product-analytics dashboards (as code)

The app's product analytics are provisioned **as code** by
[`scripts/posthog/provision-dashboards.mjs`](../scripts/posthog/provision-dashboards.mjs) — a single,
idempotent script that creates the dashboards + insights from the app's typed event catalog
([`pmo-portal/src/lib/analytics/events.ts`](../pmo-portal/src/lib/analytics/events.ts)). Closes the
IG-audit P2 "PostHog dashboards deferred" gap (2026-07-10).

## What it builds — 3 dashboards / 19 insights

| Dashboard | Tiles |
|---|---|
| **Agent · Adoption & Reliability** | panel opens · runs started/completed/errored · errors by `error_code` · approval funnel (shown→decided) · approval decisions · avg `duration_ms` · avg `tool_round_count` · feedback by `rating` · threads resumed |
| **Auth · Login Health** | logins success vs failed · failures by `reason_code` · logouts |
| **Product · Usage & Friction** | top routes (`route`) · detail opens (project/procurement) · search & filter · empty states by `module` · save failures by `reason_code` · permission-denied by `surface` · form-validation failures by `module` |

Every event/property referenced is one the app actually fires (the script is grounded in the typed
catalog — no invented events). Objects are prefixed `[PMO]` so they're greppable and upsert-keyed.

## Run it

The script never hard-codes secrets — it reads a **PostHog personal API key** (needs
`dashboard:write` + `insight:write` scope) and the project id from env. Fetch the key from 1Password
so it never touches disk:

```sh
export POSTHOG_API_KEY=$(op-get.sh "<management-item>" "<vault>" "<field>")
export POSTHOG_PROJECT_ID=465502              # the target project/team id
export POSTHOG_HOST=https://us.i.posthog.com  # default; override for EU
node scripts/posthog/provision-dashboards.mjs
unset POSTHOG_API_KEY
```

**Idempotent** — dashboards + insights are upserted **by name**, so re-running never duplicates
(a second run reports `+0 / =all`). To force a rebuild of one tile, delete that insight in the
PostHog UI and re-run.

> Resolve the placeholder arguments from the private operator access note. Management API
> permissions are operation-specific; verify the required scopes rather than inferring them
> from the item name. The app ingestion token cannot drive this API. See the
> [access and live verification procedure](runbooks/posthog-operations.md#access-and-live-verification).

## Ceiling (ponytail)

Upsert-by-name skips existing insights — it does **not** re-push an edited query onto an insight that
already exists. That's the right trade for provisioning; edit-in-place would fight manual UI tweaks.
Add a `--force` re-push flag only if the spec starts changing often.

---

# Operations dashboards, alerts and click-paths (#1532)

Dashboard fragments live in `scripts/posthog/spec/{ai,jobs,pushes,usage,demo}.mjs`, one owner each. Settings that need the owner's PostHog login (alert destinations, survey publishing) are written here as click-paths, not done from code. Each slice edits only its own section below.

## S1 AI

_Owned by slice S1 (#1532)._ Dashboard **[PMO] AI · Cost & Quality** (`scripts/posthog/spec/ai.mjs`, provisioned by `provision-dashboards.mjs`).

| Tile | Source |
|---|---|
| AI cost per org per day / per day (alert source) | `$ai_generation` sum `$ai_total_cost_usd`, breakdown `org_id` |
| AI cost per user per day (consenting users only) | same, breakdown `user_id` (set only when the user's analytics is on) |
| AI tokens by model, cost by model, generations by model | `$ai_generation`, breakdown `$ai_model` |
| AI tool calls / tool errors by tool | `$ai_span` by `$ai_span_name`; errors filter `$ai_is_error = true` |
| AI slowest tools (p95 seconds) | `$ai_span` p95 of `$ai_latency` |
| AI runs per day, run errors per day (alert source), errors by code | `$ai_trace` |
| AI model-call retries per day (calls that needed more than one transport attempt) | `$ai_generation` filter `attempt` equals 2 |
| AI feedback by rating | `agent_feedback_rated` by `rating` |
| AI thumbs-down rate by model | SQL insight: `agent_feedback_rated` joined to the run's latest non-judge `$ai_generation` on `$ai_trace_id` |
| AI judge (eval) cost per day | `$ai_generation` sum `$ai_total_cost_usd`, filter `action = eval` (the online-eval judge's own calls; also included in every cost tile above, so tiles match the provider bill) |
| AI online-eval verdicts / failures by name | `ai_eval` by `eval_name`; failures filter `eval_pass = false` |

**Thumbs-down rate by model** is a SQL insight (a cross-event join is not expressible in a `TrendsQuery`). The answering model is the run's latest non-judge generation, so a run that fell back to another model counts under the model that finally answered.

**Cost provenance on the tiles.** `$ai_total_cost_usd` exists on an event only when the provider reported the price (then `$ai_cost_passthrough` is also true); otherwise PostHog computes the cost from tokens and its model pricing and stamps `$ai_cost_model_source` on the event. An event for a model PostHog cannot price and whose provider reported nothing contributes no cost — the tiles read "provider-reported or PostHog-computed"; a flat 0 is never sent for a missing price.

**Owner click-paths (need the owner's PostHog login; not done from code):**

1. **Cost and error alerts.** Open insight "AI cost per day (alert source)" > Alerts > New alert: condition "value above", threshold set after 7 days of data (do not guess a number now), check daily. Repeat on "AI run errors per day (alert source)" (condition above, small threshold, check hourly). Destination per the S2 alert-channel setup.
2. **PostHog-native judge for the demo org (optional, only where text exists).** LLM analytics > Evaluations > New: type LLM judge, filter `org_id` equals the demo org's id (or event property `$ai_input` is set), run on every generation. Judge provider key: a non-Claude model (owner rule: no Claude via OpenRouter). Real-org traces carry no text, so this evaluator would have nothing to score there: their verdicts come from the in-function `ai_eval` events.
3. **Replay link.** On a demo-org generation open LLM analytics > the generation; the session link opens the replay when `$session_id` is set (consenting demo sessions).

## S2 Alerts and source maps

Dashboard `[PMO] Errors` (tiles in `scripts/posthog/spec/errors.mjs`, source `$exception`): exceptions by service (browser `pmo-portal` vs edge `pmo-portal-edge`), by release, by edge function, plus the two alert-source SQL queries (new errors in 24 h after a 30-day quiet look-back; sustained-rate breaches = floor 10 events in each of the last 3 hourly buckets). Run `node scripts/posthog/provision-dashboards.mjs` to create it (idempotent). The two alert DEFINITIONS (new-issue alert with a 1-hour throttle; spike detection with proposed minimum threshold 5 / multiplier 10 / snooze 60 min) live beside the tiles in `errors.mjs`; the Director provisions them with `node scripts/posthog/provision-error-alerts.mjs` (dry-run by default, `--apply` performs, skips with a message without `POSTHOG_API_KEY`; the spike config and alert destinations stay UI steps). Exceptions carry a `release` property (7-char commit id) on both browser and edge; filter issues by it after a deploy.

Alert click-path, source-map upload and the fire-drill are in `docs/runbooks/posthog-operations.md` § S2.

## S3 Jobs

Dashboard `[PMO] Jobs` (tiles in `scripts/posthog/spec/jobs.mjs`, source `job_run`): runs by job, runs per hour, failure rate (all runs vs failed), failed runs by job and by error code, items processed, duration p95. Run `node scripts/posthog/provision-dashboards.mjs` to create it (idempotent).

### Alert click-path (owner account; not done by the build)

Alerts and destinations need the owner's PostHog account.

1. Open the `[PMO] Jobs` dashboard, then the tile `Jobs — runs per hour`. Insight menu, **Alerts**, **New alert**.
2. **Missing run** (one per job): series `job_run`, add a filter `job = <job>`, interval hour (minute jobs: use the tile's finest interval). Condition: value **is less than 1**, check **every hour**. Window per job (3x its cadence): `erpnext-sweep` 5 min, `clickup-webhook-worker` 5 min, `clickup-sweep` 20 min, `odoo-sweep` 20 min, `agent-dispatch` 3 h, `telegram-notify` 3 h. Use the finest check interval the alert offers; if it cannot go below an hour, the minute jobs' absence is caught within that hour, which is acceptable. (`clickup-webhook-worker` is every 5 minutes since migration 0563 — an earlier "every minute" row here was stale; `odoo-sweep` is every 5 minutes per migration 0421.)
3. **Failed run**: tile `Jobs — failed runs by job`. Condition: value **is greater than 0**, check hourly.
4. Destination: the operator channel configured for error alerts (same as S2). Subscribers only; no customer addresses.
5. The missing-run alert counts every `job_run` of the job whatever its status, so a `skipped` or `failed` run satisfies it: an environment with no ERP-bound org (job reports `skipped`) stays quiet, and failures are the failed-run alert's job (step 3), not this one's.
6. **Partial ERP org failure** (`erpnext-sweep` reports `failed` only when every bound org errors): on the same dashboard add an alert on `job_run` filtered `job = erpnext-sweep`, math sum of `org_error_count`, condition **is greater than 0**, check hourly. A single failing org then surfaces without a failed run.
7. **Statements not publishing** (#3307): tile `Jobs — runs per hour`, filter `job = erpnext-sweep`, math **max of `statement_hours_since_publish`**, condition **is greater than 26**, check hourly. This binds to the user-visible outcome — a published snapshot older than a day — and is the alarm that catches the failure class where the tick is `ok` but the native statement pass never publishes. The same number (`STALE_STATEMENT_PUBLISH_HOURS = 26`) also raises a deduped in-app operator action from the tick, so the two signals cannot silently drift. Definitions (machine-readable, self-tested): `scripts/posthog/spec/alerts.mjs`.

## S4 Push outcomes

Dashboard `[PMO] Money pushes` (tiles in `scripts/posthog/spec/pushes.mjs`, source `erp_push_outcome`): outcomes per domain per day, outcomes by kind, failure rate per day, top error codes (not confirmed), held or quarantined in the last 7 days, quarantined per domain per day (alert C), push duration p95. Held/quarantined counts transitions, not what is held now: the outbox row is the record. Empty when PMO is standalone (no external tier), by design (ADR-0094). Run `node scripts/posthog/provision-dashboards.mjs` to create it (idempotent).

### Alert click-path (owner account; not done by the build)

1. Open `[PMO] Money pushes`, tile `Money pushes — outcomes per domain per day`. Insight menu, **Alerts**, **New alert**.
2. **Alert A, money push failed:** series `erp_push_outcome`, filters `outcome = failed` and `domain` in `budget`, `revenue`, `procurement`, `expenses`. Condition: value **is greater than 0** (≥ 1), check every 15 minutes (or the finest interval offered).
3. **Alert B, a command needs a person:** series `erp_push_outcome`, filter `needs_human = true`, any domain, any attempt count. Condition **is greater than 0**, same check interval.
4. **Alert C, ERP outage (quarantined):** tile `Money pushes — quarantined per domain per day`; filter `domain` in `budget`, `revenue`, `procurement`, `expenses`. Condition **is greater than 0** over the check window (15 minutes or the finest interval offered). An unreachable ERP marks no `failed` row: the claim goes stale and the sweep quarantines it, so this is the alert that fires in an outage.
5. Destination: the operator channel used for error alerts (S2). Subscribers only; no customer addresses.
6. Other domains (`timesheets`, `companies`, …) are emitted and charted but not alerted.
7. Create all three only on an environment with an ERP binding; a standalone deployment never emits the event.

## S5 Business events

`[PMO] Usage per org (observed use)` (`scripts/posthog/spec/usage.mjs`): one table tile, the four business
events (budgets activated, invoices issued, payments recorded, purchases approved) per week, broken down by
`org_id`. The dashboard description reads: "Observed use — browser events, best effort (ad blockers, opt-out).
Not a record; nothing commercial reads from it." No PostHog-side setting is needed; `node scripts/check-dashboard-tiles.mjs`
fails if any of the four events loses its call site.

## S6 Demo funnels

The funnel sits on the existing `[PMO] Demo · Prospect Funnel` dashboard (persona → login → module, unchanged).
Run the provisioning script as usual; it adds the tile and leaves the other four alone (second run is
`+0 / =all`).

**Dashboard note (FR-PHO-051).** The funnel shows the furthest step each demo account reaches. A persona whose
role cannot perform a step (budget activation, purchase approval and invoice approval are role- and
separation-of-duties-gated, `src/auth/policy.ts`) stops there; no event is invented for a step nobody did. The
new description is applied when the dashboard is first created. On an environment where the dashboard already
exists, add the sentence by hand: Dashboards, open the Demo dashboard, Edit, Description.

## S7 Logs and traces

_Owned by the server-telemetry slice (spec `server-telemetry.spec.md`). The seam is BUILT:
`supabase/functions/_shared/serverTelemetry.ts` — every `withJobRun` job buffers an OTLP log chain +
root span per run and exports them (OTLP/JSON) to `/i/v1/logs` and `/i/v1/traces` before the function
returns. It is a hard no-op until `POSTHOG_PROJECT_KEY` reaches the functions environment; no env
switch, no deploy, and no alert exists yet — everything below is the owner's part (gate G-C/G-D)._

**Owner click-path (needs the owner's PostHog login; not done from code).** In the live project:
1. **Allowance + retention** (Settings > Billing > the Logs/Traces row): logs and traces share one
   10 GB/month free meter with 14-day default retention (docs verified 2026-12-02). Record the live
   numbers privately.
2. **Enablement (production change, owner-gated):** set `ENVIRONMENT` (e.g. `staging`) via
   `supabase secrets set` on the target environment. `POSTHOG_PROJECT_KEY` is already the events
   pipeline's token — when it lands on the functions environment, the chain starts flowing with the
   next tick. Tune volume with `SERVER_TELEMETRY_SAMPLE` (percent of OK runs; failed runs always
   export).
3. **Acceptance = a stored chain, never a 200.** Filter Logs (or Tracing) by `service.name = pmo-edge`,
   confirm `job.start` → `job.finish` records sharing one trace id, and that the id equals that tick's
   `job_run.run_id` in Product analytics. ⚑ The ingestion endpoint returns `200` even for an unknown
   project token, and PostHog's documented examples all use an OTLP SDK (protobuf) — that OTLP/**JSON**
   is accepted is an ASSUMPTION this build makes explicit; if the stored-record check fails, the fix is
   contained to the two pure encoders (`toOtlp*` in `serverTelemetry.ts`), no caller changes.
4. **Log alerts** (the free 5-minute path; definitions in `scripts/posthog/spec/alerts.mjs`): Logs >
   Alerts > New alert. (a) `job.finish` at severity ERROR, count > 0 in a rolling 15-minute window;
   (b) `money.push` at severity ERROR, same window. Both resolve automatically (log alerts send a
   resolve — verified against https://posthog.com/docs/logs/alerts, 2026-12-02). Confirm whether log
   alerts draw on the same five-alert free budget before adding a sixth.

**Decide (unchanged from the earlier draft):** if the billing numbers or the stored-record check fail
and no fix is approved, the pipeline stays dark (no key ⇒ zero fetches) — nothing else in the app
changes, and that decision is written here, not silently assumed.

## S9 Feedback and surveys

_Owned by slice S9 (#1532)._ Dashboard **[PMO] Feedback & Surveys** (`scripts/posthog/spec/feedback.mjs`): shown / answered / dismissed per survey, NPS and first-core-flow answer distributions, feedback by module, answers by org, "what went wrong" per day. It sits beside "[PMO] Usage per org" and "[PMO] AI · Cost & Quality".

**Owner click-path: create and publish the four surveys (needs the owner's PostHog login; not done from code).** Surveys > New survey. For every one: **Type: API** (the app decides when to open it), **Targeting: all users**, leave "Display conditions" empty except where stated, appearance: PostHog's default light theme, thank-you message on.

| Name (exact, including the prefix) | Questions | Specific settings |
|---|---|---|
| `[PMO] Feedback` | 1. Open text, required: "What's on your mind? Please don't include customer names or amounts." | repeatable: yes; wait period: none (the user asked) |
| `[PMO] Assistant: what went wrong?` | 1. Open text, **optional**: "What went wrong? (optional)" | repeatable: yes; wait period: none |
| `[PMO] First core flow` | 1. Rating 1-5 (number scale), required: "How easy was that?" 2. Open text, optional: "Anything we should change?" | repeatable: no; **Wait period: 30 days** ("Don't show to users who have seen any survey in the last 30 days") |
| `[PMO] NPS` | 1. Rating 0-10 (NPS), required: "How likely are you to recommend this product to a colleague?" 2. Open text, optional: "What is the main reason?" | repeatable: yes, **every 90 days** (survey schedule); **Wait period: 30 days** |

Then press **Launch** on each. Until a survey is launched the app simply shows nothing for it (the Feedback button stays hidden). The names are matched exactly; renaming one hides it.

Checks after launching: in a normal session the Feedback button appears in the header; clicking it opens the survey beside the button; submitting adds a `survey sent` event with `module` and `route`. Opt out on /privacy and reload: the button disappears and no survey loads. Administration > Organization integrations > Feedback and surveys off: the same.

## Capacity (database & provider metrics, #3304)

Dashboard `[PMO] Capacity` (`scripts/posthog/spec/capacity.mjs`, provisioned by `provision-dashboards.mjs`, idempotent). Source: **not an event** — the ops-metrics edge function (migration 2955, every minute) relays an allowlist of ~12 Supabase provider series into PostHog Application Metrics; tiles read `posthog.metrics` in the SQL tab. Spec: `docs/specs/ops-metrics-relay.spec.md`; runbook: `docs/runbooks/posthog-operations.md` § Capacity.

| Tile | Source |
|---|---|
| breached thresholds (**alert source**) | SQL: one row per breached concern (`freshness`, `cpu`, `memory`, `connections`, `storage`, `io`, `query`, `size`), each with a normalized `breach_margin` > 0 |
| relay freshness (sample age per series) | SQL: `max(timestamp)` age per series |
| load average (30 days) | `node_load1` |
| database connections (30 days) | `pg_stat_database_num_backends` |
| database size MB (30 days) | `pg_database_size_mb` |

**Sustained and recovery are inside the query, not the alert settings.** Insight alerts on the Free plan check hourly (15-minute checks need Boost, real-time needs Scale — https://posthog.com/docs/alerts) and never send a resolve payload. So the SQL itself computes 30-minute averages/rates ("sustained"), and the receiving webhook must auto-resolve after ~2 quiet hours ("recovery"). Thresholds are named constants at the top of the SQL (`bounds` CTE), conservative defaults tuned after 7 days of data.

**Freshness** is a query row: the relay quiet for > 10 minutes, or `pg_up < 1`, yields a `freshness` row and fires the same alert. Queue age is deliberately not a provider metric; queue health rides `job_run` / `erp_push_outcome` (S3/S4).

**Owner click-path — one alert (needs the owner's PostHog login; not done by the build; consumes 1 of the 5 free alert slots):**

1. Enable Metrics for the project: Metrics > **Enable metrics** (open alpha; data kept 30 days; no published price — acknowledge before enabling).
2. Run `node scripts/posthog/provision-dashboards.mjs` to create `[PMO] Capacity`.
3. Open insight `[PMO] Capacity — breached thresholds (alert source)` > Actions > **Alerts** > New alert. Condition: `breach_margin` **more than** `0`, evaluation on **any row**, check **every hour**. Name it `[PMO] Capacity thresholds breached`.
4. Destination: the operator webhook used by S2/S3 (Alertmanager v2 JSON, https only). On the receiver, set the auto-resolve timeout to ~2 hours — insight alerts never send a resolved payload.
5. Verify column names first: open the Metrics SQL tab and run `SELECT * FROM posthog.metrics LIMIT 10`; the alpha's column names (`timestamp`, `metric_name`, `value`) and HogQL spellings must match the insight SQL — adjust the fragment if the alpha moved them, then re-provision.
6. **Delivery acceptance is a stored-sample check, never a 200** (an unknown project token also returns 200): run `node scripts/posthog/check-stored-metrics.mjs` (operator key, `query:read`) and require `✓ stored samples fresh for all 12/12`.
7. **Drill (positive control):** an alert never proven to fire is a silent false signal. Temporarily lower one `bounds` constant (e.g. `cpu_load1_max` to 0), re-provision that insight (delete + re-run), wait for the hourly check, confirm the alert arrives on the destination, then restore the constant and re-provision. Record the date + evidence location under `docs/private/` and in the runbook evidence table.

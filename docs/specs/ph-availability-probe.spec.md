# Spec: PostHog — Cloudflare Worker availability probe (#3306)

An independent, outside-in availability probe for a deployed PMO Portal environment: a Cloudflare
Worker on a **cron trigger every 15 minutes** (owner ruling 2026-12-01 — **NOT** GitHub Actions,
overriding the OBS-decisions-draft §5 recommendation) that checks (a) frontend reachability,
(b) API health, and (c) a read-only synthetic sign-in + read journey, then ingests one `probe_run`
event per check into PostHog so the existing alert budget (free tier = 5, verified
https://posthog.com/docs/alerts) can alarm on **no run in 30 minutes** and **three consecutive
failed runs**. PostHog going down must not silence the probe: an **independent notification path**
(Telegram, existing approved bot per ADR-0047/docs/environments.md) is packaged, off until the
owner configures its secrets.

- **Grounds:** `docs/private/build-1215/overnight-1129/OBS-decisions-draft.md` §5 (probe contract:
  checks, cadence, timeout, repeated-failure policy, stale detection, PostHog-down path — runner
  swapped to Cloudflare Worker by owner ruling) · `gh issue view 3306 3298 1532 3295` ·
  `docs/runbooks/posthog-operations.md` (ingestion + alert posture, evidence discipline) ·
  `docs/analytics-events.md` (safe properties; never ids/contents/URLs/credentials) ·
  `supabase/functions/_shared/posthogServer.ts` (the allowlist + synthetic-distinct-id discipline
  this worker mirrors; the worker does NOT import it — Deno-only) · `supabase/functions/health/`
  (`ok`/`service`/`version` body the API check asserts) · `supabase/migrations/0002_rls.sql`
  (`companies_select`: read-in-org for all authenticated) · `pmo-portal/src/auth/coarseRoles.ts`
  (`Engineer` = least-privilege of the five roles) · `supabase/seed.sql` (local identity fixture
  pattern) · `scripts/prior-art.sh availability probe` (#3306/#3298/#3300 — no prior worker).
- **Owner-ruled, not re-opened:** Cloudflare Worker + cron `*/15 * * * *`; never a privileged real
  user; no business writes; no production deploy/setting/notification from the builder.
- **Gates (unchanged):** production identity (G-F), Cloudflare deploy + Worker secrets (G-E),
  PostHog alert creation (G-C), one delivery drill (G-F). All are the **remaining gate**, packaged
  but not executed here.

## Verified vs assumed (external facts, checked 2026-12-02)

| Claim | Status | Source |
|---|---|---|
| PostHog capture API: `POST {host}/i/v0/e/` with `api_key` (project token), `event`, `distinct_id`, `properties`, optional `timestamp`; POST-only public endpoint | **Verified** | https://posthog.com/docs/api/capture |
| Free tier: max 5 insight alerts org-wide; finest free check interval = hourly (15-min checks need Boost, real-time needs Scale+) | **Verified** | https://posthog.com/docs/alerts |
| Alerts run on trends, funnels (steps/trends views) and **SQL (HogQL) insights**; SQL alert selects a numeric value column (+ optional label column); last/first/**any row** modes; any-row supports fixed thresholds only | **Verified** | https://posthog.com/docs/alerts |
| Insight alerts notify in-app + email/Slack/Discord/Teams/webhook (Alertmanager v2, https, ≤5 per alert); payload on every check while firing, **never a resolve** | **Verified** | https://posthog.com/docs/alerts (+ OBS-decisions-draft §1.1) |
| Alerts auto-disable on insight incompatibility and email subscribers | **Verified** | https://posthog.com/docs/alerts |
| Cloudflare Cron Triggers: `scheduled()` handler + `[triggers] crons` in wrangler config; UTC; config propagation "up to 15 minutes"; **scheduled invocations can be missed** | **Verified** | https://developers.cloudflare.com/workers/configuration/cron-triggers/ |
| Workers Free plan: 100k requests/day, no duration charge, 10 ms CPU/invocation; cron invocations count as requests | **Verified** | https://developers.cloudflare.com/workers/platform/pricing/ |
| `/cdn-cgi/local/scheduled` invokes a Worker's scheduled handler against a local dev server (drill path) | **Verified** | https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/ |
| Supabase Auth password grant `POST /auth/v1/token?grant_type=password` (apikey header) returns `access_token`; PostgREST `GET /rest/v1/<table>?select=…` with anon apikey + bearer JWT applies RLS | **Assumed** (standard GoTrue/PostgREST; proven against the local stack in the acceptance run) | stack run |
| HogQL `countIf`, `if`, `INTERVAL n MINUTE`, and the composite two-row SQL shape alert correctly on the live project | **Assumed** (syntax follows repo-proven HogQL; the click-path verifies the preview before saving — no key in a builder's hands) | click-path |
| Telegram Bot API `POST /api.telegram.org/bot<token>/sendMessage` | **Assumed** (the same bot already serves `telegram-notify`; sender is unit-tested against a mock fetch and never executed live) | code |

## The probe contract

| Element | Decision |
|---|---|
| Runner | Cloudflare Worker, `workers/availability-probe/`, wrangler config, cron `*/15 * * * *` (UTC) |
| Check 1 `fe` | `GET {FRONTEND_URL}` → 200 and the served HTML contains the SPA mount marker (`id="root"`). `release` unset (the SPA HTML carries no version string) |
| Check 2 `api` | `GET {SUPABASE_URL}/functions/v1/health` → 200, body `ok === true`, `service === "pmo-edge"`; `release` = the body's `version` (baked at deploy — `scripts/stamp-edge-fns.sh`) |
| Check 3 `journey` | `POST {SUPABASE_URL}/auth/v1/token?grant_type=password` (anon apikey header, probe identity credentials from secrets) → `access_token`; then `GET {SUPABASE_URL}/rest/v1/companies?select=id&limit=1` (anon apikey + bearer) → 200 + JSON array. Read-only: after the auth grant the journey issues **GET requests only**; no business write exists in the code path |
| Identity | A dedicated, documented probe identity, role `Engineer` (least-privilege of the five; read-in-org only, `0002_rls.sql`), created by the owner in the target environment (G-F). Credentials live only in Worker secrets. The account is documented as a probe identity so it is never counted as a customer. Local/box runs use the equivalent local fixture identity; never a privileged real user |
| Timeouts | 10 s per outbound request (bounded fetch via `AbortController`); the whole run is bounded by 3 checks × 10 s + ingestion 3 s ×3 + notify 5 s |
| Ingestion | One `probe_run` event per check per run (3 events) **plus one aggregate event per run** (`check = "run"`, `ok` = all checks ok, `failed_checks` = count) via `POST {POSTHOG_HOST}/i/v0/e/`, project token (`phc_…`) as Worker secret. `distinct_id = "probe:availability"` (synthetic, no person profile: `$process_person_profile: false`) |
| Event properties (strict allowlist) | `check` (`fe`\|`api`\|`journey`\|`run`), `ok` (bool), `duration_ms` (number), `status_code` (number, optional), `release` (string ≤64, optional), `location` (`cloudflare-worker`\|`test-box`\|`local`), `error_code` (string ≤64, optional), `environment` (`local`\|`box`\|`prod`\|`dev`), `failed_checks` (aggregate only, 0–3), `run_id` (opaque random id correlating one invocation's 4 events). **Never**: URLs, query strings, record ids, record contents, emails, names, page text, credentials |
| Stale detection | PostHog alert: `probe_run` `check = "run"` count **< 1 in the last 35 minutes** (2 missed 15-min cron periods + 5-min ingestion-lag margin) → the probe (or its ingestion) is dead. Tolerates Cloudflare's documented missed invocations/propagation without false-firing on a healthy probe. The absence alarm is the most important one: a dead probe otherwise reads as "all healthy" |
| Repeated failure | Report every run (an event per run whatever the outcome); alarm only on **3 consecutive failed runs** — computed in the PostHog query over the aggregate events so a single blip never pages. "Failed run" = the aggregate's `ok = false` (any check failed) |
| PostHog-down path | If a configured ingestion endpoint fails (non-2xx or transport error) the worker calls the independent notification path directly — Telegram `sendMessage` with the existing approved bot (bot token + operator chat id as Worker secrets, reused from `telegram-notify`'s seam, ADR-0047). **Never** through PostHog. Unconfigured = no-op (packaged, off). Every-run cadence (≤4 msgs/hour) accepted for v1; a KV cooldown is a deploy-time option, recorded not built |
| Missing-key posture | `POSTHOG_PROJECT_KEY` unset → ingestion skipped (reported in the run log as `ingest: skipped`), **no** Telegram spam: an unconfigured deployment is a deploy defect, not an outage; the stale alarm cannot exist yet either |
| Recovery | Documented runbook section: triage per failing check, re-deploy (`npx wrangler deploy`), rotate the probe identity password (secrets update), drill procedure (`/cdn-cgi/local/scheduled` or the guarded `GET /__probe/run` with `Authorization: Bearer {TRIGGER_SECRET}`), re-enable alerts after insight edits (they auto-disable) |

## Reversible choices made here (recorded, cheap to change)

1. Aggregate 4th event (`check = "run"`) added to the draft's 3 per-check events — makes both
   alerts (stale + 3-consecutive) single-series SQL without window functions; +96 events/day,
   ~2.9k/month, quota-trivial.
2. Frontend marker = `id="root"` (stable SPA mount in `pmo-portal/index.html`) — if the markup
   changes, only `FRONTEND_MARKER` (env var, default above) changes.
3. Journey reads `companies` (`select=id&limit=1`) — the reference slice, read-in-org for every
   role; swapping the table is an env var (`JOURNEY_TABLE`, default `companies`) + re-proof.
4. Notification = direct Telegram from the Worker (not via the `telegram-notify` edge fn) so the
   shout survives a Supabase outage; reusing the same bot + chat keeps it approved infrastructure.
5. Composite alert = one SQL insight, any-row mode, two labelled rows (stale / 3-fail) → **one**
   of the five free alert slots (the ledger's slot 3); two standalone SQL insights are also
   written down as the fallback if any-row evaluation misbehaves.
6. A guarded manual-trigger endpoint (`GET /__probe/run`, bearer = `TRIGGER_SECRET`, 401 when
   unset) exists for drills without touching cron; disable by not setting the secret.

## Requirements (EARS)

- **FR-1** — The system shall, on each cron tick, run three availability checks (frontend, API
  health, read-only journey) against the configured environment.
- **FR-2** — The system shall bound every outbound request to 10 s and classify a timeout as a
  check failure with a stable `error_code`, never as a crash.
- **FR-3** — The system shall perform the journey with a least-privilege probe identity and issue
  no business write of any kind.
- **FR-4** — The system shall emit exactly four `probe_run` events per run (fe, api, journey,
  aggregate) whose properties are drawn from the strict allowlist, with a synthetic distinct id
  and `$process_person_profile: false`.
- **FR-5** — The system shall refuse (drop or reject) any event property outside the allowlist and
  any string value longer than 64 characters, so record ids, contents, emails, names, URLs,
  queries and credentials cannot reach PostHog even on a coding mistake.
- **FR-6** — When ingestion is configured and fails, the system shall call the independent
  Telegram notification path once per run with a fixed-format message carrying no secret, no URL
  and no credential; when unconfigured it shall make no notification request at all.
- **FR-7** — When `POSTHOG_PROJECT_KEY` is unset, the system shall skip ingestion and send no
  notification, and still emit nothing to PostHog.
- **FR-8** — The system shall expose a manual trigger (`GET /__probe/run`) guarded by a secret,
  disabled (401) when the secret is unset, running the identical probe path.
- **FR-9** — The wrangler config shall declare the `*/15 * * * *` cron trigger and commit no
  secret value.

## Alert definitions (owner click-paths — G-C/G-F, not executable by the builder)

Free tier: 5 alerts org-wide, finest interval hourly (verified). Both alarms share **one** slot
via a composite SQL insight (any-row mode). Save the SQL insight first, then Monitor → Alerts →

1. Composite probe alarm insight (HogQL):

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

   Alert: **any row**, value column `fire`, label column `label`, condition "has value" **more
   than 0**, check **hourly** (15-min checks need Boost — owner decision), destination = the
   operator channel (same as S2; webhook/Telegram per the existing alert-channel setup).
   Verify the preview shows `fire = 0` on both rows before saving.
2. Fallback (if any-row misbehaves): two SQL insights — `SELECT count() FROM events WHERE event =
   'probe_run' AND properties.check = 'run' AND timestamp > now() - INTERVAL 35 MINUTE` alerted
   "less than 1", and `SELECT if(count() = 3 AND countIf(ok = false) = 3, 1, 0) FROM (SELECT
   properties.ok AS ok FROM events WHERE event = 'probe_run' AND properties.check = 'run' AND
   timestamp > now() - INTERVAL 24 HOUR ORDER BY timestamp DESC LIMIT 3)` alerted "more than 0".
   Two slots.
3. Because insight alerts **never resolve** and **auto-disable** on insight edits, the runbook's
   drill must re-check alert enabled-state after any re-provisioning.

## Acceptance criteria (each owned by one test at the lowest layer)

All worker ACs are owned by `node --test` unit tests (`workers/availability-probe/test/`, plain
node with `--experimental-strip-types`, zero dependencies, handler + modules exercised with an
injected `fetch`). Live-environment proof: one acceptance run against the test-box stack.

- **AC-1 (FR-4/FR-5, owner: `probeResult.test.ts`)** — Given a check outcome with extra or
  forbidden keys (`url`, `email`, `password`, `token`, `body`, `name`), When an event is built,
  Then only allowlisted properties survive, strings are ≤64 chars, `ok` derives from the outcome,
  and under strict mode an unknown key rejects (the coding-mistake tripwire).
- **AC-2 (FR-1, owner: `checks.test.ts`)** — Given a frontend serving 200 HTML with the mount
  marker, When the `fe` check runs, Then it is `ok` with `status_code` 200; Given 200 without the
  marker / non-200 / timeout, Then `ok` is false with `MARKER_MISSING` / `HTTP_<status>` /
  `TIMEOUT`.
- **AC-3 (FR-1, owner: `checks.test.ts`)** — Given a health endpoint returning
  `{ok:true,service:"pmo-edge",version:"v"}`, When the `api` check runs, Then it is `ok` and
  `release` = `v`; Given a wrong shape or non-200, Then `ok` is false with `SHAPE` / `HTTP_<status>`.
- **AC-4 (FR-3, owner: `checks.test.ts`)** — Given probe identity credentials and a working auth +
  PostgREST endpoint, When the journey runs, Then it signs in, reads `{JOURNEY_TABLE}` (default
  `companies`) `select=id&limit=1`, and every request after the auth grant is a **GET** (a
  recorded-methods fake fetch asserts no POST/PATCH/PUT/DELETE is ever issued); Given a 400 auth
  response, Then `ok` is false with `AUTH_REJECTED` and no credential text appears in any produced
  event.
- **AC-5 (FR-2, owner: `checks.test.ts`)** — Given a fetch that never settles within the deadline,
  When any check runs, Then it resolves as a failure with `error_code = TIMEOUT` inside the 10 s
  bound (fake timers/short deadline) and the run continues to the next check.
- **AC-6 (FR-4, owner: `posthog.test.ts`)** — Given a configured project key and a 2xx receiver,
  When the run's events are ingested, Then each POST hits `/i/v0/e/` with `api_key`, `event =
  "probe_run"`, `distinct_id = "probe:availability"`, `properties.$process_person_profile = false`,
  the same `run_id` on all four events, and no property outside the allowlist.
- **AC-7 (FR-6, owner: `notify.test.ts` + `run.test.ts`)** — Given a receiver that rejects the
  ingest (non-2xx or throws), When the run completes, Then the Telegram path is called once with a
  fixed-format message containing no URL, no token and no credential; Given the notification
  secrets unset, Then no notification fetch is made at all.
- **AC-8 (FR-7, owner: `run.test.ts`)** — Given `POSTHOG_PROJECT_KEY` unset, When the run
  completes, Then zero ingestion requests are made, zero notification requests are made, and the
  summary reports `ingest: skipped`.
- **AC-9 (FR-8, owner: `run.test.ts`)** — Given `GET /__probe/run` without/with a wrong bearer and
  `TRIGGER_SECRET` unset or mismatched, Then the response is 401 and no probe runs; given the
  correct bearer, the identical probe path executes once.
- **AC-10 (FR-9, owner: `wranglerConfig.test.mjs`)** — Given the committed `wrangler.toml`, Then
  the cron is exactly `*/15 * * * *`, and the file contains no credential-shaped assignment
  (`password`, `token = "…"`, `secret` literal values), and every referenced source file exists.
- **AC-11 (FR-1..FR-4 live, owner: box-stack acceptance run, scripted `probe-local.ts`)** — Given
  the test-box local stack (migrations + seed + a dedicated `role='Engineer'` probe identity +
  served health fn + served SPA), When the probe runs in `location = test-box` mode, Then all
  three checks pass, four `probe_run` events are captured by a local receiver with the allowlisted
  shape, and the transcript shows the journey issued exactly one auth POST and one GET.

Alert ACs (owner-side, not automatable by the builder; carried in the runbook, evidence after the
drill): **AC-12** stale alarm fires in a drill (probe disabled 30+ min → alert arrives → restore);
**AC-13** failure alarm fires in a drill (3 consecutive broken runs → alert → restore);
**AC-14** the PostHog-down drill: ingestion blocked → the Telegram message arrives (proves the
independent path); **AC-15** probe identity permission proof: the identity's write is refused by
RLS (a denied write asserted once at identity creation, G-F).

## Traceability

| AC | Test / proof | Layer |
|---|---|---|
| AC-1..AC-10 | `workers/availability-probe/test/*.test.(ts\|mjs)` via `node --test --experimental-strip-types` | unit (worker handler + pure modules) |
| AC-11 | box acceptance run transcript (this slice's findings file) | integration (test-box stack) |
| AC-12..AC-15 | owner drills after deploy (click-paths in `docs/runbooks/posthog-operations.md` § Probe) | operational |

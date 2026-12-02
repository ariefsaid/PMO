# Spec: PostHog error operations — release/service grouping, alert definitions, fire-drill packaging

Slice: **#1532 S2 round 2** (error ops) + **#3299** (verified signals / release coverage of error events).
Branch `feat/1202-ph-error-ops` off `origin/dev` @ `cfbd1f03f`. Status: **Draft — builder round, 2026-12-01.**
Prefix: continues the `PHO` family in `docs/specs/posthog-operations.spec.md`, in a fresh `1xx` range
(`FR-PHO-1xx`, `AC-PHO-1xx`) so the original S2 numbering (`FR-PHO-010..015`, `AC-PHO-010..012`) is untouched.

> Builds on what already shipped: source-map upload at deploy time (`scripts/upload-sourcemaps.mjs`,
> `scripts/sourcemapPolicy.mjs`, `postbuild`, FR-PHO-011..013 — the warn-not-fail posture is the
> owner-reviewed ruling from `7b95cf779`), the shared error wrapper (ADR-0066:
> `serveWithErrorReporting` → `reportEdgeError` → `logStructuredError` → `capturePosthogException`),
> and the browser facade (`client.ts` `captureException` + `before_send` redaction). This round adds
> **grouping by release and service**, **new-error and sustained-rate alert definitions** in
> `scripts/posthog/spec`, and **drill packaging** for the acceptance proof. Consent, redaction and
> sampling are unchanged and re-proven by test.

---

## 1. Current error signals (inspected 2026-12-01, `cfbd1f03f`)

| Surface | Path | Reaches PostHog as | Carries release | Carries service |
|---|---|---|---|---|
| Browser | `window.onerror`/`unhandledrejection` + ErrorBoundary → `analyticsClient.captureException` → `ph.captureException(err)` (`client.ts`) | `$exception` with `$exception_list` (typed entries + frames), redacted via `before_send` (`redactExceptionProperties`) | **Yes** — super property `release` = `__GIT_SHA__` (7-char sha, `ph.register` at init; AC-PHO-012) | **No** |
| Edge | handler throw → `serveWithErrorReporting(fn)` → `reportEdgeError` → `logStructuredError` → `capturePosthogException` (`posthogError.ts`) | `$exception` with a synthetic `$exception_list` entry keyed by the stable error code, `fn`, `error_code`, optional `context_id`/`org_id`, distinct id `edge:<fn>` | **No** — although `DEPLOY_VERSION` (the deploy-stamped sha, `_shared/version.ts` via `scripts/stamp-edge-fns.sh`) already exists in every bundle | **No** — only `fn` |
| Source maps | `postbuild` → `planSourcemapUpload` → `@posthog/cli@0.19.0` `sourcemap inject` + `upload --release-name pmo-portal --release-version <sha7>`; maps deleted from `dist` either way | Release artefacts (symbol sets) + the `//# chunkId=` comments in served JS | Release name/version = the same sha the browser registers | n/a |
| Alerts | none provisioned | — | — | — |

Verified symbolication mechanics (for the drill's design):

- The CLI `inject` step writes a `//# chunkId=<uuid>` reference into each served JS file; the SDK
  reads those chunk ids (`globalThis._posthogChunkIds` → `getFilenameToChunkIdMap` in `@posthog/core`
  1.39.6 `error-tracking/chunk-ids.js`) and stamps `chunk_id` on each captured frame. PostHog joins
  `chunk_id` to the uploaded maps (indexed per release). The injected files must be what is served.
  Source: https://posthog.com/docs/error-tracking/upload-source-maps (Vite page: "They should include
  a source map reference comment: `//# chunkId=…`"), **verified 2026-12-01**, and the SDK source above.
- Upload creates/updates a **release** ("Release information is automatically created when you upload
  sourcemaps using posthog-cli sourcemap upload"; `--release-name`/`--release-version` respected;
  artefacts locked to their release). Source: https://posthog.com/docs/error-tracking/releases,
  **verified 2026-12-01**.
- Ingestion attaches release metadata to each `$exception` ("PostHog attaches the release, project,
  and Git metadata to each exception captured as we capture it"); PostHog's own query layer reads flat
  event properties `properties.$exception_release`, `properties.$exception_fingerprint`,
  `properties.$exception_types` (source: `posthog/posthog` `products/error_tracking/backend/facade/query_utils.py`,
  fetched 2026-12-01; MCP prompt `query-error-tracking-issue-events.md` lists `$exception_fingerprint`
  as normalized onto events). **Verified.** The `release` *super property we register* remains the
  filterable-by-release dimension on issues; `$exception_release` is ingestion's own stamp.

## 2. Alerting surfaces (verified against current docs, 2026-12-01)

| Surface | What it gives | Where defined | API | Budget |
|---|---|---|---|---|
| **Error-tracking issue alerts** (primary) | "issue created or reopened" notification to Slack/Discord/Teams/**HTTP webhook**; per-alert property filters; **`throttle_seconds`** (re-notify suppression = noise rule) | https://posthog.com/docs/error-tracking/alerts | `GET/POST/PATCH /api/projects/:id/error_tracking/alerts/` — `name`, `triggers` (e.g. `["issue_created"]`), `filters`, `throttle_seconds`, `destinations`; scopes `error_tracking:read`/`write` (https://posthog.com/docs/api/error-tracking) | **Not** an insight-alert slot (separate product surface) |
| **Spike detection** (primary, sustained) | Baseline-deviation alarm per issue: rolling baseline, 5-min buckets, `minimum threshold` (noise floor), `multiplier`, `snooze duration` (anti-fatigue = recovery spacing); notification via the same alerts tab | https://posthog.com/docs/error-tracking/spikes | Spike *detection* config is project settings (UI); the alert is an error-tracking alert | Same surface as above |
| **Insight alerts on `$exception`** (fallback) | Trend/SQL-insight alerts; **SQL insights support "any row" evaluation**; free tier = **5 alerts org-wide**; hourly cadence on free; fires per check while firing, no resolve payload | https://posthog.com/docs/alerts | `/api/projects/:id/alerts/` (`alert:read`/`write`) | **Consumes the 5-slot budget** — slots 1–5 are already committed by the #3298 ledger (jobs, money, probe, capacity, #3295 slow-open). Errors use this surface **only if** the Director finds the native surface unavailable |

Plan caveat carried forward from the Director's private live check (1 Dec): the error-tracking alerts
endpoint returned 403 "feature not available" on the live project during the read-only inventory.
The docs describe the feature without a plan gate; whether the 403 was scope (the key lacked
`error_tracking:read`) or plan gating is **unverified** — resolving it is the Director's first
provisioning step (G-B read, then G-C write). This spec's definitions are written for the native
surface first and keep the insight sources as tested fallback tiles either way.

## 3. Reversible choices made by this builder (no owner input needed; each is one-line reversible)

| # | Choice | Why | Revert by |
|---|---|---|---|
| RC-1 | `service` values: `pmo-portal` (browser) and `pmo-portal-edge` (edge); the edge function stays on the existing `fn` property | Coarse deployment-unit grouping with low cardinality; `fn` already carries the fine dimension; matches how PostHog Logs groups by service | Rename the two constants (`client.ts`, `posthogError.ts`) |
| RC-2 | Edge `release` = `DEPLOY_VERSION` (the stamp `scripts/stamp-edge-fns.sh` bakes; `'dev'` locally/unstamped) | The seam exists; zero new plumbing; aligns edge errors with `health`'s version line and browser `release` | Delete the property |
| RC-3 | Alert-source grouping uses `properties.$exception_fingerprint` (PostHog's own grouping id) + `properties.service` | PostHog already computes the fingerprint; no fragile HogQL array indexing into `$exception_list` | Swap the grouping expression in `scripts/posthog/spec/errors.mjs` |
| RC-4 | Sustained-rate rule = the same fingerprint with **≥ `SUSTAINED_FLOOR` (10) events in each of the last `SUSTAINED_WINDOWS` (3) consecutive hourly buckets** | A single blip (one bucket) never pages; matches "sustained" honestly; constants tunable in one file | Change the constants |
| RC-5 | New-error rule = a fingerprint with **no occurrence in the prior 30 days** (`NEW_ERROR_LOOKBACK_DAYS` = 30) appearing in the last 24 h. **Known gap (stated 2026-12-02):** the native `issue_created` alert cannot express this rule — PostHog issue creation has no prior-occurrence condition — so the 30-day look-back exists **only in the fallback SQL tile** (`buildNewErrorQuery`), which is the authoritative "new-error" signal. The native alert pages on ANY issue creation, including a redeployed old error that PostHog groups under a new fingerprint (changed message/type) — the exact case RC-5 says must not page — bounded only by its hourly throttle. The Director may narrow the native alert with property filters or park it in favour of the tile (which spends a 5-alert budget slot) at provisioning | "New" means new to the system, not just to this release — a redeployed old error must not page as new | Change the constant / window |
| RC-6 | Definitions carry a **proposed** spike config (min threshold 5 / multiplier 10 / snooze 60 min) and `throttle_seconds: 3600` on the new-issue alert | Docs do not publish defaults; these are stated starting points for the Director to tune, not facts | Edit `ALERTS` metadata |
| RC-7 | One dashboard `[PMO] Errors` whose last two tiles are the alert-source SQL insights; the native alerts ride PostHog's error-tracking config, not tiles | Errors need a daily-glance surface (by service/release) plus alert sources; matches the fragment convention (`jobs.mjs`, `pushes.mjs`) | Edit/remove the fragment |

## 4. Functional requirements (EARS)

### Grouping by release and service

- **FR-PHO-100** — When the browser captures an exception, the system shall attach `service = 'pmo-portal'`
  to that `$exception` event (via `captureException(err, { service })`; the SDK merges additional
  properties into the event — verified in `posthog-js` 1.396.6 `captureException(error,
  additionalProperties)`). The existing `release` super property, `before_send` redaction, opt-out and
  DNT gates are unchanged.
- **FR-PHO-101** — When an edge function reports an error, `capturePosthogException` shall attach
  `release = DEPLOY_VERSION` and `service = 'pmo-portal-edge'` to the `$exception` event it sends, in
  addition to the existing `fn`, `error_code`, optional `context_id`/`org_id`. No other property is
  added; the payload remains the fixed object literal it is today (no user-controlled content).
- **FR-PHO-102** — When any new error property is defined, the key set of the edge `$exception` payload
  shall stay exactly `{ $exception_list, fn, error_code, release, service, context_id?, org_id? }` —
  an allowlist by construction; nothing user-supplied may join it.

### Alert definitions in `scripts/posthog/spec` (provisioned only by the Director)

- **FR-PHO-103** — The repo shall carry declarative definitions for the two error alerts in
  `scripts/posthog/spec/errors.mjs` as data (names, triggers, filters, destinations, noise and
  recovery metadata), and a Director-run provisioning script that upserts them **by name** against the
  error-tracking alerts API. The script shall default to dry-run, shall run only where its API key
  exists, and shall skip with a clear message elsewhere (same posture as the source-map step). No
  builder or CI run provisions.
- **FR-PHO-104** — The **new-error alert** definition shall trigger on issue creation
  (`triggers: ['issue_created']`), carry `throttle_seconds` ≥ 3600 (a reopened/flapping issue cannot
  re-notify more than once an hour — noise rule), and a destination recorded as a named placeholder
  (the operator webhook per OQ-1) that the Director fills at provisioning. The native trigger cannot
  carry RC-5's 30-day look-back (see §3); the rule is enforced by the fallback SQL tile, not by this
  alert.
- **FR-PHO-105** — The **sustained-rate rule** shall require `SUSTAINED_FLOOR` (10) events of the same
  `$exception_fingerprint` in **each** of the last `SUSTAINED_WINDOWS` (3) consecutive hourly buckets
  (noise rule: a single burst or a one-off never qualifies). Its insight-source query shall express the
  sustained requirement **inside the query**, because insight alerts evaluate per check and the
  condition must survive a firing state (https://posthog.com/docs/alerts).
- **FR-PHO-106** — The **recovery semantics** shall be stated per definition: (a) native issue alerts
  clear when the issue is resolved in PostHog (issue lifecycle) and `throttle_seconds` spaces repeats;
  spike alerts space repeats by the snooze duration; (b) insight alerts send no resolve payload — the
  receiver must auto-resolve after the source tile returns empty for two consecutive checks, and the
  definitions shall say so in their metadata.
- **FR-PHO-107** — The `[PMO] Errors` dashboard fragment shall chart exceptions **by service** and
  **by release** (the grouping requirement), exceptions by edge function, and the two alert-source
  insights (new errors, sustained-rate breaches). Every tile event must satisfy the tile/producer gate
  (`scripts/check-dashboard-tiles.mjs`).

### Fire drill (acceptance packaging)

- **FR-PHO-108** — `scripts/posthog/error-drill.mjs` shall package the controlled non-production fault
  proof in three subcommands: `preflight` (report which steps will run or be skipped, and why),
  `check-dist --dist <dir>` (judge a dist **built elsewhere** — the Mac never builds: no `.map` may
  survive in `dist`, and **every** JS chunk must carry the injected `//# chunkId=` reference; a
  partly-injected dist is a failure, because a missed chunk's frames can never symbolicate), and
  `verify --release <sha7>` (query the stored `$exception` for the drill release and assert the
  symbolication evidence: ingestion attached the release, frames carry `chunk_id`, and a frame
  resolves to a source-style file path with a line number). Steps needing credentials shall say so
  and exit 0 with a clear message when they are absent.
- **FR-PHO-109** — Consent, redaction and sampling shall be unchanged: the browser opt-out/DNT gates,
  the `before_send` redaction hook and its key scope, and every existing test that proves them shall
  pass unmodified.

## 5. Non-functional requirements

- **NFR-PHO-100-PRIV** — `service` and `release` are constants (deployment metadata, not user data);
  the edge payload gains no new free-text surface; the browser additions ride the SDK path already
  covered by `property_denylist` + `before_send`. No record ids, record contents, emails or names in
  any event (the existing `error_code`/`fn` discipline is untouched).
- **NFR-PHO-100-REL** — No emitter changes shape: `capturePosthogException` stays fire-and-forget,
  bounded (`fetchBounded`), self-swallowing; the added properties cost one constant each.
- **NFR-PHO-100-QUOTA** — No new events: `$exception` volume is unchanged; two properties are free.
  The alert-source insights are server-side evaluations (checks, not events). Spike/issue alerts add
  no ingestion.
- **NFR-PHO-100-GATE** — Provisioning remains Director-only (G-C); the 5-insight-alert budget is not
  spent by this slice (the ledger's five slots stand; errors ride the native surface or explicitly
  displace a slot by the Director's decision, never by a builder's).

## 6. Acceptance criteria

Layer per ADR-0010: **V** = Vitest unit, **D** = Deno unit (real shipped module + mocked fetch),
**G** = CI gate/script test (node:test), **O** = operator/Director verification in PostHog with
recorded evidence.

- **AC-PHO-100 [V]** Given a live analytics session, when `captureException({name, message})` is
  called, then `ph.captureException` receives the error and `{ service: 'pmo-portal' }`; and given the
  same init, the `before_send` hook still redacts `$exception_message` (positive control inside the
  same test). *(FR-PHO-100, FR-PHO-109)*
- **AC-PHO-101 [D]** Given `POSTHOG_PROJECT_KEY` set and `fetch` mocked, when
  `capturePosthogException` runs, then the sent event is `$exception` with exactly the allowlisted
  keys including `release` and `service: 'pmo-portal-edge'` and no user-controlled keys; when the key
  is unset, no fetch happens; when fetch rejects, the caller's promise still resolves. Mutation
  check: deleting the `release` property from the emitter turns the key-set assertion red.
  *(FR-PHO-101, FR-PHO-102)*
- **AC-PHO-102 [G]** Given the definitions module, when it is imported and its builders run, then
  (a) the fragment's tiles group by `service` and `release`; (b) the sustained-rate SQL contains the
  consecutive-window rule with the shipped constants; (c) the new-error SQL contains the 30-day
  look-back; (d) changing a constant changes the generated SQL (definitions are code, not dead data);
  (e) `$exception` tiles pass the tile/producer gate helpers (registered producer with a real call
  site). *(FR-PHO-103, FR-PHO-105, FR-PHO-107)*
- **AC-PHO-103 [G]** Given the Director provisioning script, when run with a fake `io`, then an
  existing alert with the same name is patched (not duplicated), a missing one is created, dry-run
  (the default) sends nothing and prints what it would do, and missing credentials exit 0 with a
  clear skip message. *(FR-PHO-103, FR-PHO-104)*
- **AC-PHO-104 [G + O]** Given the drill script, when its pure verification logic runs against a
  fixture event, then a symbolicated event (ingestion release stamp matching, a `chunk_id` frame, a
  source-path frame with a line number) passes and a minified-only event fails with an explicit
  message; and when `check-dist` judges fixture dists, then a surviving `.map`, a dist with no
  chunk-id reference, and a **partly-injected dist** (1 of 2 chunks carries the reference) each fail
  with an explicit message. The **stored-event proof itself** (a real controlled fault resolving to source file and
  line) is the remaining **O** gate: the Director's fire-drill (runbook § S2) with the upload secret
  and a read/write key. *(FR-PHO-108)*
- **AC-PHO-105 [O]** The Director provisions the two native alerts (new-issue with throttle, spike
  config + notification) after confirming endpoint access, and proves delivery once with the
  fire-drill (a drill receipt, recorded privately; never a message to a real person beyond the
  operator channel). *(FR-PHO-104, FR-PHO-106)*

## 7. Traceability

| AC | Layer | Owning test |
|---|---|---|
| AC-PHO-100 | Vitest | `pmo-portal/src/lib/analytics/client.test.ts` (extends AC-PHO-012's describe block) |
| AC-PHO-101 | Deno | `supabase/functions/_shared/posthogError.test.ts` (new; imports the shipped emitter, mocks `globalThis.fetch`) |
| AC-PHO-102, 103 [G] | node:test | `scripts/posthog-error-alerts.test.mjs` (definitions + planner + the CLI dry-run default) |
| AC-PHO-104 [G] | node:test | `scripts/posthog-error-drill.test.mjs` |
| AC-PHO-104 [O], 105 | Operator/Director | `docs/runbooks/posthog-operations.md` § S2 (evidence table rows) |

## 8. Out of scope here

Changing `route.ts` or the slow-open event (other workers' seams — no change needed). Exception rate
limits/suppression rules (FR-PHG-032, owner project settings). Insight-alert budget reallocation
(#3298 ledger). Any live provisioning, live query, or drill execution by a builder.

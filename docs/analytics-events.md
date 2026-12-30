# Analytics Events

PMO Portal uses PostHog for a thin analytics foundation and deployed prospect-demo instrumentation.
Application code must go through `pmo-portal/src/lib/analytics/*`; direct `posthog-js` imports are
allowed only in `pmo-portal/src/lib/analytics/client.ts`.

## Runtime Modes

Analytics initializes only when `VITE_DEMO_MODE=true` or `VITE_ANALYTICS_ENABLED=true`.

| Mode | Route events | Explicit events | Replay | Autocapture |
|---|---:|---:|---:|---:|
| Local/default | No | No | No | No |
| Analytics enabled | Yes | Yes | No | No |
| Internal deployed demo (`?da=internal`) | Yes | Yes | No | No |
| Prospect deployed demo (`?da=prospect` or `?da=<slug>`) | Yes | Yes | Yes | Click-only links/buttons |

`demo_audience` and `demo_account` are safe session labels. They are not tenant boundaries, auth
inputs, or PostHog Group Analytics. Supabase RLS remains the tenant boundary.

## Safe Properties

Allowed event properties are low-cardinality metadata: route pattern, page hierarchy names (nav
group, module, page type, section), role, org id, demo audience/account, method, reason code, tab id,
filter id, state id, form id, operation, entity type, and counts.

Never send:

- email, person name, company name, project name, procurement title, notes, comments, file names, or
  free-text search query content
- raw UUID path segments or URL query strings
- contract value, budget amount, spend amount, or other business values
- passwords, auth tokens, refresh tokens, headers, request bodies, or response bodies

`buildEventProperties()` rejects forbidden keys in development/test and drops them in production.

## Common Context (Super Properties)

Every event automatically includes these properties via `posthog.register()`:

| Property | Meaning |
|---|---|
| `environment` | `local`, `demo`, `prod`, or equivalent from app env/config |
| `demo_audience` | `prospect`, `internal`, or omitted outside demo mode |
| `demo_account` | Safe slug such as `default`, `local`, `comp1`; never real company name |
| `role` | Auth/profile role when available |

These are registered once at init and re-registered after identity reset. They do not need to be
passed explicitly per-event.

## First-Slice Events

`role` on most rows below is not a per-call argument — it rides the `role` super-property already
registered by `AnalyticsProvider` at `identify()` (see Common Context above) and is attached to every
event automatically. Facade helpers only take an explicit `role` where the underlying event builder was
already defined with one (`empty_state_seen`).

### Wired (calling the facade from a real UI boundary — 2026-07-13, `wire-engagement-friction-events plan (2026-07-13, in git history)`)

| Event | Purpose | Boundary | Safe properties |
|---|---|---|---|
| `demo_persona_selected` | Demo persona interest | `LoginPage` | `persona_role`, `demo_audience`, `demo_account` |
| `app_route_viewed` | Navigation interest | `AnalyticsProvider` (every route change) | `route` (pattern), `nav_group`, `module`, `page_type`, `section`, `panel_context` (`page` \| `panel`; every navigation carries it, per the measurement contract MR-2/MR-4), `role` |
| `route_first_data` | Real-user page speed and the reads behind it | `AnalyticsProvider` (`useRouteFirstData`, once per navigation) | page hierarchy from the route map — `route` (address pattern), `nav_group` (`delivery`\|`sales`\|`finance`\|`my-work`\|`hr`\|`administration`\|`auth`), `module`, `page_type` (`list`\|`record`\|`form`\|`dashboard`), `section` (a tab is a section with its own address); `release` (super property); `duration_ms`, `temperature` (`cold` first load / `warm`), `timed_out` (true: still loading at the 15 s cap, duration = cap), `abandoned` (true: left before settling, duration = elapsed), `tab_hidden`, `network` (`4g`\|`3g`\|`2g`\|`slow-2g`), `since_boot_ms`, `reads_started`, `reads_in_flight`, `slowest_read_ms`, `slow_reads` / `pending_reads` / `failed_reads` (query-key names only, bounded) |
| `read_repeat_held` | Warning: one read kept repeating and the shared query client held it back | `readRepeatGuard` (once per query key and page load) | `read_name` (query-key name only, `unknown` when no safe name exists) |
| `auth_login_succeeded` | Activation / session start | `AuthProvider` / `LoginPage` / `UpdatePasswordPage` | `method` |
| `auth_login_failed` | Demo / auth friction | same as above | `method`, `reason_code` |
| `auth_logout_succeeded` | Session end | `AuthProvider.signOut` | *(none — role rides the super-property)* |
| `project_detail_opened` | Project interest | `pages/Projects.tsx` (table/cards/kanban/calendar) | `route` (pattern), `source` (`list`\|`card`) |
| `project_tab_viewed` | Feature interest | `pages/project-detail/ProjectDetail.tsx` `setTab` | `tab_id` (SAFE_TAB_ID-normalized) |
| `procurement_detail_opened` | Procurement interest | `pages/Procurement.tsx` (board) + `ProcurementListRow` (table) | `route` (pattern), `source` |
| `filter_applied` | Workflow behavior | Companies / Projects (status, customer, PM) / Procurement / Incidents status filters | `filter_id`, `option_count`, `module` |
| `search_used` | Discovery behavior | `SearchMini` (`src/components/ui/DataTable.tsx`), debounced 500ms/Enter | `search_surface`, `result_count` (integer 0–100,000; `null` means unavailable or outside the bound), `module` |
| `coming_soon_clicked` | Demand signal | `VendorQuotesTab` (Attach file) + `ExecutiveDashboard` (Board pack) | `feature_id`, `module` |
| `form_validation_failed` | UX friction | `useEntityForm.handleSubmit` (validation-fail branch) | `form_id`, `field_count`, `reason_code`, `module` |
| `empty_state_seen` | Adoption / data gaps | `ListState` (`variant="empty"`, on mount) — instrumented on Companies, Projects, Procurement, Incidents, Contacts (the primary directory/list index pages; not every `ListState` empty render — see note) | `state_id`, `role`, `module` |

### Search and form outcome vocabulary (R8, facade defined)

These typed events use only stable surface/module slugs, fixed outcome values and a bounded result
count. Search surface/module pairs, form surfaces and modules are checked against finite app
identifier lists; an unrecognized value suppresses the event. They never accept a query, selection
value, form field, record, amount or record id. They are available through the analytics facade;
the non-search-used UI producers are still pending central integration.

| Event | Purpose | Properties |
|---|---|---|
| `search_outcome` | Distinguish results, zero matches, unavailable counts and failures | `search_surface`, `module`, `result_state` (`matches`\|`no_matches`\|`unknown_count`\|`failed`), `result_count` only when known (0 for no matches, 1–100,000 for matches) |
| `search_result_selected` | Count chosen results without identifying which result | `search_surface`, `module` |
| `search_retried` | Count each repeated lookup attempt | `search_surface`, `module` |
| `form_outcome` | Distinguish draft saves, cancellation, recovery, completion and unexplained exit | `form_surface`, `module`, `outcome` (`started`\|`draft_saved`\|`cancelled`\|`recovered`\|`completed`\|`unexplained_exit`) |
| `form_retried` | Count each repeated save or send after a shown failure | `form_surface`, `module` |

`search_used` remains the existing debounced intent signal and event/property names are unchanged.
`result_count: 0` means a known zero-result lookup; `result_count: null` means the caller has no count or the count is outside the safe bound.
The binding accepts only reviewed search surface/module pairs. It still does not observe lookup
failures or result selection; the new outcome events are not yet emitted by UI call sites.
`useEntityForm` currently observes validation but cannot reliably tell saved drafts, cancellations,
recovery, successful completion or unexplained exits because those transitions are handled by the
owning page/modal callbacks. Central verification must wire these boundaries before requesting
PostHog receipt. No dashboard tile is provisioned for these events yet.

**Reading them (#3584).** `node scripts/posthog/friction-signals.mjs --since 7d --from <release> --to <release>`
prints search and form outcomes per release and cohort (synthetic, demo, customer, unattributed), with
sample sizes. A rate under 30 events is `unknown`. A flag means "investigate", never "confused": a
repeat search that ends in a selection is deliberation. `form_outcome` has no start event, so form
rates divide by `form_outcome` `started`, which `EntityFormModal` sends once when a dialog with reviewed ids opens. It sends `unexplained_exit` when the dialog goes away and no ending outcome (`completed`, `cancelled`, `draft_saved`) was reported. A form that is not a modal sends neither.

**`empty_state_seen` coverage note (FIX 1, 2026-07-13):** the shared boundary lives in `ListState.tsx`
and is opt-in (`stateId`/`role`/`module` all required to fire). It is currently wired only at the 5
primary "no records at all" empty states listed above — `companies-empty`, `projects-empty`,
`procurement-empty`, `incidents-empty`, `contacts-empty`. It is **not** wired at every `ListState
variant="empty"` render in the app: DataTable's own internal "no results match your filters" empty
render, and secondary list pages (SalesPipeline, MyTasks, Timesheets/ApprovalsQueue, AdminUsers, etc.)
are still dark. Each is the same 3-line addition (`stateId`/`role={realRole}`/`module`) as a fast-follow.

### Friction (central) — ADR-0067

| Event | Purpose | Boundary | Safe properties |
|---|---|---|---|
| `save_failed` | Reliability / UX friction, ONE per user-visible mutation error | `classifyMutationError` (`pmo-portal/src/lib/classifyMutationError.ts`) — the single point where "a classified mutation error was shown to the user" is reliably knowable | `failure_class` (the classification slug — `illegal_transition`, `permission_denied`, `duplicate`, `in_use`, `timeout`, `override`, or `unclassified`; renamed from `entity_type` 2026-07-27 — the property never carried an entity type), `operation`, `reason_code` (the Postgres/PostgREST code, e.g. `42501` — **bounded**, see note below), `module` |
| `bulk_import_failed` | Reliability / UX friction for a BULK COMMIT RUN (an import wizard or procurement-cycle commit), aggregated PER CLASSIFICATION | `trackBatchSaveFailed` (`classifyMutationError.ts`), called once after a per-row/per-record loop | `module`, `failure_class`, `failed_count` (how many rows/records in THIS run landed in this classification bucket) |

⚑ **`module`/`operation` are constants (`unknown`/`classify`), not yet real dimensions.** No
current call site threads a real `module`/`operation` into `classifyMutationError`'s context —
every `save_failed`/`bulk_import_failed` event today carries `module: 'unknown'` (or the bulk
caller's own module id) and `operation: 'classify'` until callers are threaded to pass real
values. **Do not break down a PostHog explorer view by `module` or `operation` yet** — you will
see ~100% `unknown`/`classify` and it is easy to misread that as "nobody uses any other module",
which is a fact about instrumentation coverage, not product usage.

**`reason_code` is bounded, not passed through (SECURITY finding, 2026-07-27).** `.code` is typed
`string | undefined` and at least one real path (`src/lib/db/adminUsers.ts:103`) reads it straight
from an external/edge-fn response body, which can carry arbitrary text. `boundReasonCode` (in
`classifyMutationError.ts`) only lets a reviewed allowlist of known codes, or a shape structurally
too short to hold free text (a genuine Postgres SQLSTATE, an HTTP status, a PostgREST error code),
through verbatim; anything else — including a raw external error message — collapses to the
literal string `'other'`. A new custom application error code must be added to
`KNOWN_REASON_CODES` explicitly; it does not flow through by default.

**`save_failed` was previously wired at `useEntityForm.handleSubmit` and was INERT there for two years**:
no caller ever passed `entityType`, and every form's `onValid` swallows its own error without
rethrowing, so the hook's catch never ran. The obvious fix (thread the missing prop) would still have
produced zero events, since the rejection never reaches the hook. Moved instead (2026-07-25, ADR-0067)
to `classifyMutationError`, which has 40+ call sites versus 17 entity forms, already extracts the error
`.code`, and is by construction "the errors the user was actually shown" — the friction signal itself.
The old `useEntityForm` producer was deleted; there is exactly one producer of `save_failed` now.

**`bulk_import_failed` is a DISTINCT event from `save_failed`, not a `failed_count` bolted onto it
(code-quality review, 2026-07-27).** `save_failed`'s "Save failures by reason" tile counts EVENTS —
a lump `failed_count` under `save_failed` would make a 5,000-row import failure contribute exactly
1 to whichever bucket it landed in, indistinguishable from a single real failure, and would discard
the per-row reason distribution entirely (you could no longer tell whether a wholesale import
failure was RLS-denied vs duplicate-keyed). `bulk_import_failed` fires ONE event PER NON-ZERO
CLASSIFICATION BUCKET per commit run instead — at most 7 events (the friction classification has 7
values), which stays quota-safe *and* keeps the reason distribution answerable. Loop call sites
(`useImportWizard.commit`, `procurementCycle/commit.ts`'s `commitGroups`) suppress their own
per-row `save_failed` capture (`{ suppressCapture: true }`) and tally the classification instead.

**`permission_denied_seen` was removed (2026-07-25, ADR-0067)** — it had zero call sites (never wired to
a UI boundary) yet had a provisioned dashboard tile, which renders a permanently-empty chart that reads
as a product fact ("nobody hits this") rather than the broken measurement it actually was. Its signal is
answerable from the `save_failed` breakdown filtered to `reason_code = 42501`.

Allowed values: enums, route patterns, role names, module ids, safe slugs, bounded counts/durations,
status/reason codes, booleans.

Forbidden values: raw user-entered strings, raw UUID paths, raw query strings, raw DB rows, names,
emails, phone numbers, addresses, company/project/procurement names, monetary values, notes, comments,
file names, file contents, request/response bodies, and auth tokens.

### ⚑ PostHog's built-in path/URL views are empty by design (2026-07-27 SECURITY finding)

posthog-js attaches `$current_url`, `$pathname`, `$initial_current_url`, `$session_entry_url`, and
`$session_entry_pathname` to **every** captured event automatically, straight from
`window.location` — independent of whatever properties the app passes. Every one of these carries
the **raw, unparameterized** path (e.g. `/projects/550e8400-e29b-41d4-a716-446655440000`, not
`/projects/:projectId`), which is a raw record UUID and forbidden by this doc's own rule above.
All five are denylisted (`FORBIDDEN_PROPERTY_KEYS` in `src/lib/analytics/events.ts`, verified
against the real, unmocked SDK in `client.currentUrlLeak.realSdk.test.ts` — not a config-only
assertion, which is exactly the class of check that missed the earlier `capture_dead_clicks` leak).

**This is a deliberate, real trade-off, not just an implementation detail:** PostHog's built-in
**Web Analytics** dashboard and the **Paths**/**$pageview**-style explorer views are populated
FROM these exact properties. With them stripped, those built-in views will read **empty** for
this project — permanently, by design. Route-level navigation signal is still fully available via
our own `app_route_viewed` event's `route` property (the parameterized pattern,
`routeAnalyticsForPath`), and that is the intended replacement — it is just not the same UI
surface as PostHog's out-of-the-box Web Analytics tab.

## Demo funnel (FR-PHG-020/021)

The prospect-demo funnel — land → persona selected → login → first module opened → last module before
exit — is answerable end-to-end from existing events, provisioned as `[PMO] Demo · Prospect Funnel`
(`scripts/posthog/provision-dashboards.mjs`): a `demo_persona_selected → auth_login_succeeded →
app_route_viewed` funnel, plus breakdowns of `demo_persona_selected` (by `persona_role`),
`app_route_viewed` (by `route`), and `coming_soon_clicked` (by `feature_id`) — the latter two already
fired with **no tile** before this slice, i.e. free signal that was being collected and never looked at.

**"Last module before exit" is deliberately not a dashboard tile** — PostHog trends cannot express
"session-final event" without a HogQL insight, and a wrong tile is worse than none. Run it directly via
`scripts/posthog/query.mjs`:

```sql
-- Last module a demo session viewed before exiting (FR-PHG-020)
SELECT argMax(properties.route, timestamp) AS last_route, count() AS sessions
FROM events
WHERE event = 'app_route_viewed' AND properties.demo_audience = 'prospect'
  AND timestamp > now() - INTERVAL 30 DAY
GROUP BY $session_id
```

## Quota safety (FR-PHG-030/031)

Exceeding a PostHog free allowance is **destructive, not billed** — ingestion stops and the excess data
is lost forever, which would flatten every chart and look indistinguishable from "nobody used the
product". `scripts/posthog/check-quota.mjs` alarms (non-zero exit) when any resource passes 80% of its
free allowance, reading `GET /api/projects/:project_id/quota_limits/`:

```bash
POSTHOG_API_KEY=$(op-get.sh "<management-item>" "<vault>" "<field>") \
POSTHOG_PROJECT_ID=465502 \
node scripts/posthog/check-quota.mjs
```

A malformed response (a renamed field, a schema change, an error-shaped 200) hard-fails
(`exitCode 2`, "unrecognised quota payload") rather than being read as zero rows / all-clear — a
quota alarm that fails open is worse than no alarm. `POSTHOG_HOST`/`POSTHOG_PROJECT_ID` are
validated (https-only host, numeric-only project id) before the API key is sent anywhere.

**Scheduled run:** `.github/workflows/posthog-quota.yml` (daily + manual dispatch — never a
per-PR gate). ⚑ **Requires two GitHub repo secrets not yet configured (owner action):**
`POSTHOG_API_KEY` (personal, `project:read`) and `POSTHOG_PROJECT_ID`. Until both are set, the
scheduled run fails loudly (the exact "don't fail open" posture above) rather than silently
reporting nothing was checked.

Error-tracking rate limits and suppression rules (bounding exception ingestion below the 100k/month
free allowance) are an **owner settings action in PostHog project settings, not code** (FR-PHG-032) —
not covered by this script.

## Consent posture (ADR-0067)

Analytics ships on a **disclosure + opt-out** posture, not a blocking consent banner: `respect_dnt:
true` is passed to `posthog.init` (a user's OS/browser Do Not Track signal suppresses capture
entirely), the collection is disclosed on `/privacy`, and an in-app opt-out toggle there calls
`analyticsOptOut()` / `analyticsOptIn()` (`src/lib/analytics/index.ts`), persisted client-side under the
`pmo.analyticsOptOut` `localStorage` key and checked on every capture via `hasAnalyticsOptedOut()`.

## Session Replay Privacy

Replay and click autocapture are enabled **only** for deployed prospect demo sessions (all three:
`VITE_DEMO_MODE=true`, `DEV=false`, `demo_audience=prospect`). All other modes disable replay and
autocapture entirely.

### Input masking (global)

All `<input>`, `<textarea>`, and `<select>` elements are globally masked via `maskAllInputs: true`.
User-entered text in form fields is never visible in replays.

### Network capture (disabled)

- `recordHeaders: false` — request and response headers are never captured.
- `recordBody: false` — request and response bodies are never captured.
- `maskCapturedNetworkRequestFn` strips query strings from URLs and deletes any residual header/body
  fields.

### Marking non-input sensitive surfaces

Non-input elements that display sensitive content (profile cards, notification text, data tables with
PII, file previews, etc.) must be explicitly annotated by engineering when adding those surfaces:

| Selector | Effect | Use when |
|---|---|---|
| `.ph-no-capture` or `data-ph-no-capture="true"` | **Blocks** — the entire element and children are excluded from recording | The surface contains data that must never appear in any recording (auth tokens, secrets, full PII) |
| `.ph-mask` or `data-ph-mask="true"` | **Masks** — text content is replaced with asterisks; layout is preserved | The surface contains PII that should be obscured but the layout/interaction is useful for UX analysis |

These are configured via `maskTextSelector` and `blockSelector` in the PostHog init options in
`client.ts`.

**Rule of thumb:** inputs are already masked globally. Only non-input surfaces that render user data
need explicit annotation. When in doubt, use `ph-no-capture` (block) over `ph-mask` (mask) to be
conservative.

## Job events

Two events mark when a person starts and finishes a job of `docs/jtbd.md` §6. They give a completion rate per job. They go through `analyticsClient.capture`, so the consent and opt-out rules apply unchanged.

| Event | Fires when | Properties |
|---|---|---|
| `user_job_started` | the job's start boundary happens | `job_id` |
| `user_job_done` | the job's done boundary happens after a start | `job_id`, `duration_ms` |

- `job_id` is a §6 id such as `ENG-1`. `duration_ms` is the time from the open start to the done, never negative.
- Any other property is dropped. The server event `job_run` is a different event and is not related.
- The job engine and the registry are in `pmo-portal/src/lib/analytics/jobs/`. One row per §6 id sits in three lane files: `field.ts`, `managers.ts` and `finance.ts`. A lane story edits only its own file.
- A row is `wired` (it sends, and its `start` and `done` text names the boundaries), `partly` (the job has no saved outcome, so it never sends), `pending` (a lane story wires it later) or `waiting` (the guide marks it waiting). A `waiting`, `partly` or `pending` job sends nothing, and an id outside the registry sends nothing.
- A done sends only after an open start, and it closes that start. Two starts and two dones send two starts and one done. A bulk approval sends one done.
- A row with `form: '<surface>'` starts and finishes in the same call as `trackFormOutcome` for that surface (`started`, `completed`).
- A wired row may carry `partly: true`. Its done is the first use of a control, or the guide marks the job partly.
- One boundary can send several ids: `trackJobStarted('ENG-10', 'CF-FC-5', 'CF-EQ-4')`. Each id keeps its own row and its own events.
- Wired today: the field lane (`field.ts`) except waiting jobs, and the manager lane rows of `managers.ts` that have a saved outcome, such as `PM-2` (first timesheet or purchase decision that saves).

## Adding Events

1. Add or extend the event in `pmo-portal/src/lib/analytics/events.ts`.
2. Add a unit test in `pmo-portal/src/lib/analytics/events.test.ts`.
3. Use helper builders for repeated event shapes instead of ad hoc component strings.
4. Capture from the nearest UI or data boundary through the typed facade in
   `src/lib/analytics/index.ts`.
5. Run:

```bash
cd pmo-portal
npm test -- events.test.ts
npm run typecheck
```

## Dashboards

Dashboards shipped in #303 (`scripts/posthog/provision-dashboards.mjs`) — dashboards-as-code, idempotent
(upserted by name), grounded in the typed event catalog above. It provisions four PostHog dashboards
(`[PMO] Agent · Adoption & Reliability`, `[PMO] Auth · Login Health`, `[PMO] Product · Usage & Friction`,
`[PMO] Demo · Prospect Funnel`) covering the funnels/friction breakdowns this doc previously listed as
deferred, and force-refreshes every provisioned insight (`?refresh=blocking`) after upsert so a
freshly-provisioned dashboard never renders blank. Run it via `op-get.sh` (never hard-code the personal
API key):

```bash
POSTHOG_API_KEY=$(op-get.sh "<management-item>" "<vault>" "<field>") \
POSTHOG_PROJECT_ID=465502 \
node scripts/posthog/provision-dashboards.mjs
```

For ad-hoc HogQL analysis outside the provisioned dashboards, use `scripts/posthog/query.mjs`.
Resolve credential placeholders from the private operator access note and follow the
[access and live verification procedure](runbooks/posthog-operations.md#access-and-live-verification).

`scripts/check-dashboard-tiles.mjs` (wired into `npm run verify`, FR-PHG-013) fails the build if any
provisioned tile depends on an event with no real call site (see `src/lib/analytics/eventCallSites.ts`)
— the CI gate that generalises the two friction-event fixes above (ADR-0067).

Do not add PostHog management API tokens or paid Group Analytics beyond what's already provisioned.

---

# Operational (server) events and business events (#1532)

Server-emitted operational events follow [ADR-0096](adr/0096-server-operational-telemetry-vs-consent-gated-analytics.md): `emitServerEvent`, per-event key allowlist (`supabase/functions/_shared/posthogServer.ts`), synthetic `edge:<fn>` distinct id, no user id. Business events are browser facade events (`src/lib/analytics/business.ts`). Each slice fills its own section below and edits no other.

## S1 AI

_Owned by slice S1 (#1532)._ Emitted by `agent-chat` (`agent-chat/aiTelemetry.ts`) and `compose-view`, through `_shared/posthogAi.ts`. Server events, person-less (`$process_person_profile: false`), distinct id `edge:<fn>`.

| Event | Properties (allowlist, `posthogServer.ts`) |
|---|---|
| `$ai_generation` | `$ai_trace_id` (= run id), `$ai_session_id` (= thread id), `$ai_span_id`, `$ai_model`, `$ai_provider`, `$ai_input_tokens`, `$ai_output_tokens`, `$ai_total_cost_usd`, `$ai_latency` (seconds), `$ai_is_error`, `$ai_http_status`, `action` (`chat`/`compose`/`automation`; `eval` = the online-eval judge's own call, never any text), `cached_tokens`, `reasoning_tokens`, `error_code`, `catalog_version`, `tool_mode`, `org_id` |
| `$ai_generation` (retries) | `attempt` (1-based transport-attempt ordinal; `2` marks a call that needed at least one retry), `repair_attempts` (compose validation repairs consumed), `$ai_cost_passthrough` (the provider itself reported the cost) — all generation-only keys |
| `$ai_span` | `$ai_trace_id`, `$ai_span_id`, `$ai_parent_id` (the requesting generation), `$ai_span_name` (tool name), `$ai_latency`, `$ai_is_error`, `org_id` |
| `$ai_trace` | `$ai_trace_id`, `$ai_session_id`, `$ai_latency`, `$ai_is_error`, `error_code`, `action`, `org_id` |
| `ai_eval` | `$ai_trace_id`, `$ai_session_id`, `eval_name` (`right_tool`, `answered_question`), `eval_pass`, `judge_model` (the model that actually answered), `action`, `org_id` |
| `agent_feedback_rated` (browser) | adds `run_id` and `$ai_trace_id` (same uuid): the rating joins its trace |

**Two privacy tiers, enforced by the emitter allowlist (a key not listed is dropped on the edge and thrown under Vitest):**

1. **Everyone (real orgs, test orgs, unknown):** numbers, booleans and short codes only. Never a prompt, reply, tool argument or result, provider message or title.
2. **Link keys `$session_id` (browser replay session) and `user_id` (opaque auth uuid):** added only when the user's browser sent the analytics-consent flag (`analytics` on the agent-chat request; present only while analytics is active: not opted out, no Do Not Track). Drives cost per user and replay linking.
3. **Text keys (`$ai_input`, `$ai_output_choices`, `$ai_input_state`, `$ai_output_state`):** added only when BOTH the org's `organizations.lifecycle_state` is exactly `demo` (read under the caller's JWT; any error, NULL, `live` or `test` means no text) AND the consent flag is present. Truncated to 4000 characters per message; system prompt never included.

**Online evals.** After a run completes, a judge (the deployed non-Claude model; a Claude model id is refused) scores `right_tool` and `answered_question` from the question, tool list and final answer held in memory. Only the two booleans are sent. Sampling: the demo org always; other orgs 1 run in 4, chosen deterministically from the run id. No judge call or lookup happens when no PostHog key is configured.

**Retries in one trace** (spec `posthog-ai-retries-cost.spec.md`, verified against https://posthog.com/docs/ai-observability/installation/manual-capture 2026-12-02). The shared model client retries transient transport failures (network, 429, 5xx; up to 3 attempts) inside one model call. Every failed attempt is emitted as its own error `$ai_generation` under the run's `$ai_trace_id` — `error_code` is a stable coarse token (`RATE_LIMITED` / `UPSTREAM_ERROR` / `NETWORK`), `$ai_http_status` the provider's status (the property is absent when there was no HTTP answer — never a synthetic 0), `attempt` the 1-based ordinal, `$ai_latency` that attempt's wasted time, and NO tokens or cost (a failed attempt's spend is unknown; it is never zero-claimed). The final generation carries `attempt` = the successful ordinal. A burned retry budget emits exactly one event per attempt and no extra terminal event. Because each failed attempt is its own event, the retries tile counts `attempt = 2` — exactly one event per model call that entered a retry, whether it recovered or burned the budget.

**Cost: missing price is omitted, never 0.** `$ai_total_cost_usd` is set only when the provider reported a cost, together with `$ai_cost_passthrough: true` (PostHog then keeps the reported total instead of recomputing input/output costs — manual-capture docs, 2026-12-02). When the provider reports no price the property is omitted entirely, so PostHog computes cost from the tokens and its OpenRouter-sourced model pricing (https://posthog.com/docs/ai-observability/calculating-costs, 2026-12-02). The database record (`agent_usage.cost`) is unchanged and keeps the FR-AUC-001 default; PostHog stays the analysis view.

**Not sent:** the judge's reasoning text, `compose_view` prompt text (numbers only for that function), tool arguments for real orgs.

## S2 Alerts and source maps

Super property `release` (7-char commit id, same as `__GIT_SHA__`) is registered at init and rides every browser event, including `$exception`. Browser `$exception` also carries `service = 'pmo-portal'`; edge `$exception` carries `service = 'pmo-portal-edge'` and `release` = the deploy-stamped `DEPLOY_VERSION` — so PostHog groups errors by service (browser vs edge) and by release. Neither property carries user data. Nothing else about the edge exception payload changed: the key set stays `$exception_list`, `fn`, `error_code`, `release`, `service`, optional `context_id`/`org_id`.

Spec for this slice: `docs/specs/posthog-error-ops.spec.md` (FR-PHO-100..109).

## S3 Jobs

`job_run`, server event, one per scheduled run, emitted by `withJobRun` (`supabase/functions/_shared/jobRun.ts`) around the handler of the six jobs. No user id; distinct id `edge:<job>`. A wrong-secret request (401) and `OPTIONS` are not runs; a manual maintenance request to `erpnext-sweep` is not a run.

| Property | Meaning |
|---|---|
| `job` | `erpnext-sweep`, `clickup-sweep`, `clickup-webhook-worker`, `agent-dispatch`, `telegram-notify`, `odoo-sweep`, `ops-metrics` |
| `status` | `ok`, `failed`, or `skipped` (nothing to do by design: no ERP/ClickUp/Odoo bound org, e.g. standalone; `ops-metrics` when its env is unset — relay off, not broken) |
| `items_processed` | work done this run (rows, orgs' applied changes, notifications, orgs swept; `ops-metrics`: data points exported) |
| `duration_ms` | handler time |
| `error_code` | when `failed`: a stable upper-case code (`MISCONFIGURED`, `UNHANDLED_EXCEPTION`, `HTTP_<status>`, `ROWS_FAILED`, `ORG_SWEEP_FAILED`, `ODOO_SWEEP_FAILED`, `SEND_FAILED`, `SECRETS_UNSET`; `ops-metrics`: `SOURCE_AUTH_FAILED`, `SCRAPE_FAILED`, `EXPORT_FAILED`, `MISSING_SERIES`) |
| `org_count` | orgs looped (`erpnext-sweep`, `clickup-sweep`, `odoo-sweep`) |
| `recovered`, `reconcile_errors`, `org_error_count` | `erpnext-sweep` only: outbox commands recovered, reconcile errors, orgs with an error |
| `run_id` | the run's correlation id — the SAME value is the trace id of the run's OTLP log chain and root span (`_shared/serverTelemetry.ts`), so one string joins the event, its logs and its spans |
| `org_error_codes` | `erpnext-sweep` only, when any org errored: comma-joined STABLE leading tokens of the per-org error strings (`reconcile`, `native-statement`, `sweep`, …). Never the free text after the token (an error message can carry ERP text) |
| `statement_status`, `statement_error_code`, `statement_hours_since_publish` | `erpnext-sweep` only, when the tick ran the native statement pass: the aggregate outcome (failed > progress > published > skipped > not-due), the stable code behind a failure (`native-context-unavailable`, `native-batch-invalid-response`, …), and the max org age in hours since the newest published snapshot (#3307: statements were 19 days stale while every status signal looked green) |

Held and quarantined counts are not here; they come from the `erp_push_outcome` stream (S4). `agent-dispatch` reports `items_processed: 0` (the tick returns no counts).

### ops-metrics (#3304)

`ops-metrics` (migration 2955, every minute) relays an allowlist of ~12 Supabase provider series to PostHog Application Metrics (open alpha) — these are **metrics, not events**; they live in `posthog.metrics`, not this catalog. Its `job_run` row is the freshness + failure signal: `skipped` = relay not configured; `SOURCE_AUTH_FAILED` = the source rejected the credentials; `SCRAPE_FAILED` = unreachable / oversized / unparsable / zero samples; `EXPORT_FAILED` = PostHog rejected or the 5 s deadline passed; `MISSING_SERIES` = an allowlisted series was absent or ambiguous (named in the response body only — the allowlist, not the event, is the contract; spec `docs/specs/ops-metrics-relay.spec.md`). No record ids, no org/user values, no query text ever leave in a label. Queue age is deliberately NOT here: the provider endpoint does not export it (queue health rides this stream and S4).

Cadences (from the cron migrations at build time; confirm against the live schedule before setting alert windows): `erpnext-sweep` every minute, `clickup-webhook-worker` every 5 minutes (migration 0563), `clickup-sweep` every 5 minutes, `odoo-sweep` every 5 minutes (migration 0421), `agent-dispatch` and `telegram-notify` hourly, `error-events-purge` daily. `m365-pkce-sweep` (migration 0112) is a pure SQL cron (an expired-state DELETE) with NO edge function, so it cannot emit `job_run`; its freshness record is Postgres's own `cron.job_run_details` — wiring it into this stream would need a pg_net bridge (owner-gated production deploy, deliberately not built).

## S4 Push outcomes

`erp_push_outcome`, server event, one per outbox transition that the write-back itself made, emitted by `emitErpPushOutcome` (`supabase/functions/_shared/erpPushOutcome.ts`) from the four fenced write-backs in `adapter-dispatch/moneyOutboxDeps.ts`. That factory serves both `adapter-dispatch` (the user's push) and `erpnext-sweep` (recovery), so both paths report through one distinct id, `edge:money-outbox`. No user id. A write-back that changed nothing (superseded, already confirmed) emits nothing, so a retry never double-counts. Fire-and-forget after the write returned: PostHog down, slow or throwing never changes the push.

| Property | Meaning |
|---|---|
| `outcome` | `confirmed`, `failed`, `held` (an operator must decide), `quarantined` (a stale claim fenced; the sweep resolves it after its window) |
| `domain` | outbox domain (`budget`, `revenue`, `procurement`, `expenses`, `timesheets`, `companies`, …) |
| `tier`, `operation` | external tier (`erpnext`) and `create` / `update` / `transition` |
| `error_code` | `failed` / `held` / `quarantined` only: the leading code token of the outbox reason (`commit-rejected`, `recovery-inconclusive-absence`, `committing-lease-expired`, …; only a known code, else `unclassified`). An unreachable ERP (`external-unreachable`) marks nothing: it arrives later as `quarantined` / `committing-lease-expired`. Never the ERP error text |
| `attempt_count` | the claim's attempt number (also on a sweep `quarantined`, read from the row; a sweep `confirmed` carries none) |
| `duration_ms` | claim to transition (also on a sweep `quarantined`, from the row's claim time) |
| `needs_human` | `true` exactly when `outcome = held` |
| `org_id`, `outbox_id` | opaque ids; the outbox row is the record to open |

No amounts, party names or ERP document ids, for any org.

**Trace correlation (#3305):** when a transition is reported by the sweep's outbox recovery pass, the same
props are ALSO recorded as a `money.push` child span (claim→transition) on that run's trace, plus an ERROR
log for a non-confirmed outcome — so a recovery waterfall shows which outbox row was slow or failed inside
the tick. A foreground `adapter-dispatch` push emits the event only (no trace crosses that seam yet; a
follow-up threads the request's trace through the dispatch context).

## S4b Availability probe

`probe_run`, server event, emitted by the Cloudflare Worker availability probe (`workers/availability-probe/`, #3306) — NOT by an edge function: the probe runs outside the platform on a 15-minute cron so a platform outage cannot stop it. Four events per run: one per check (`check` = `fe`, `api`, `journey`) plus one aggregate (`check` = `run`, `ok` = every check green, `failed_checks` = how many failed, 0–3). Synthetic distinct id `probe:availability`; no user id; `$process_person_profile: false` (no person profile). The worker enforces its own strict property allowlist (`src/probeResult.ts` — the same discipline as `posthogServer.ts`, which it cannot import: Deno-only). PostHog is a REPORTER here, never the availability oracle.

| Property | Meaning |
|---|---|
| `check` | `fe` (frontend 200 + SPA mount marker), `api` (edge `health` 200 + body shape), `journey` (probe-identity sign-in + one RLS-scoped read), `run` (aggregate) |
| `ok` | the check passed; on `run`: all three checks passed |
| `duration_ms` | check/request duration; on `run`: the slowest check |
| `status_code` | the HTTP status when a response arrived |
| `release` | `api` only: the deployed health fn's baked `version` |
| `error_code` | stable codes only: `TIMEOUT`, `NETWORK`, `HTTP_<status>`, `MARKER_MISSING`, `SHAPE`, `AUTH_REJECTED`, `AUTH_NO_TOKEN`, `READ_SHAPE`, `NOT_CONFIGURED` |
| `location` | where the probe ran: `cloudflare-worker` (prod), `test-box` / `local` (acceptance runs) |
| `environment` | which deployment the probe watches (`prod`, `box`, `local`, …) |
| `run_id` | opaque random id correlating one invocation's four events (ours, never a record id) |
| `failed_checks` | aggregate only: 0–3 |

The journey reads `companies` (`select=id&limit=1`) as the least-privilege `Engineer` probe identity created by the owner; no business write exists on the path, and no record id, content, email, name, URL or query string is ever a property. A run whose ingestion fails surfaces through the probe's own independent Telegram path, not through PostHog (that is the point).

## S5 Business events

Four browser events record **observed use** (FR-PHO-040..045): best effort, never a record, and nothing
commercial reads from them. They go through the consent-gated browser facade, so an opted-out user or an
ad blocker sends nothing (AC-PHO-042). Properties are `module` and `role` only; `org_id` rides along as the
plain super property registered at identify. No amounts, ids, names or free text; no Group Analytics.

| Event | Fires when | `module` | Boundary hook |
|---|---|---|---|
| `budget_activated` | a budget version is activated | `budget` | `useBudgetMutations().activate` `onSuccess` |
| `invoice_issued` | a sales invoice is submitted (ERP submit or native approve); a draft is not counted | `revenue` | `useRevenueMutations().submitInvoice` `onSuccess` |
| `payment_recorded` | an incoming payment is saved | `revenue` | `useRevenueMutations().createPayment` `onSuccess` |
| `purchase_approved` | a procurement transition to `Approved` succeeds | `procurement` | `useProcurementMutations().transition` and `ProcurementBlock` `transition` `onSuccess` |

- `role` is the **real** role (`useEffectiveRole().realRole`); impersonation is view-only, so the real role is the actor.
- Each call sits inside `onSuccess` and is wrapped in `safeTrack`. A refused or failed write fires nothing (AC-PHO-041).
- A bulk approve in the procurement list fires once per approved row.
- Builders: `src/lib/analytics/events.business.ts`; facade: `src/lib/analytics/business.ts`. Dashboard: `[PMO] Usage per org (observed use)`.
- **Submission, not confirmation:** for an organisation on an external ERP tier, `invoice_issued` and `payment_recorded` fire when the write is accepted and queued for the ERP, not when the ERP confirms it; a push that fails later is still counted (the dashboard is "observed use", FR-PHO-045). Push outcomes are the `erp_push_outcome` stream (S4).
- **Coverage gap, by design:** a purchase approved by the Assistant (an agent action) or by a direct API call fires no browser event. These events count what people do in the screens, not what the database holds.

## S6 Demo funnels

`[PMO] Demo · Money path (project → budget → purchase → invoice)` is a funnel over four existing events,
no new event: `project_detail_opened` → `budget_activated` → `purchase_approved` → `invoice_issued`. It is filtered
to the event property `demo_audience = prospect` and broken down by `demo_account` (both are super properties
registered on every event in demo mode, see `AnalyticsProvider.tsx`). Defined in `scripts/posthog/spec/demo.mjs`;
`node scripts/check-dashboard-tiles.mjs` fails if any of the four events loses its call site.

## S7 Logs and traces (server telemetry)

_Owned by the server-telemetry slice (spec `server-telemetry.spec.md`). One seam:
`supabase/functions/_shared/serverTelemetry.ts`._

Every `withJobRun` job buffers, per run, an OTLP log chain (`job.start` INFO → `job.finish` INFO or
ERROR, plus one ERROR `money.push` record per non-confirmed sweep-recovery transition) and a
root span `job.<job>` with `money.push` child spans. Exported as OTLP/JSON **before the function
returns** (bounded 2 s, awaited, additionally registered with `EdgeRuntime.waitUntil`) to:

- `<POSTHOG_HOST>/i/v1/logs` and `<POSTHOG_HOST>/i/v1/traces` (verified against
  https://posthog.com/docs/logs/installation and
  https://posthog.com/docs/distributed-tracing/installation/nodejs, 2026-12-02),
  `Authorization: Bearer $POSTHOG_PROJECT_KEY` — the same `phc_` project token the events pipeline uses.
- ⚑ **Assumed, not verifiable from a build:** that PostHog accepts OTLP/**JSON** on those endpoints
  (their docs point every language at an OTLP SDK/exporter, typically protobuf) and that the wire
  format survives ingestion. The endpoint also returns `200` for an UNKNOWN token, so **a `200`
  proves nothing** — the only acceptance is a stored-record check (see the runbook S7 gate).

Privacy (enforced by `SERVER_TELEMETRY_ALLOWLIST`, same contract as `posthogServer.ts`): a log/span
attribute key outside the per-name allowlist is dropped on the edge and THROWN under Vitest; strings
are capped at 64 characters. Codes, counts, durations and the already-shipped opaque ids (`org_id`,
`outbox_id`) only — never amounts, record contents, names, emails, ERP error text, URLs, prompts or
responses. Resource attributes: `service.name = pmo-edge`, `deployment.environment` (env `ENVIRONMENT`,
`unknown` until set via secrets at enablement), `release` (the baked per-bundle `DEPLOY_VERSION` sha).

Correlation: one id everywhere — `job_run.run_id` == the OTLP `traceId` of the run's chain. A run is
findable from its event and vice versa.

Knobs (env, all optional): `POSTHOG_PROJECT_KEY` unset ⇒ pure no-op (no fetch of any kind);
`SERVER_TELEMETRY_SAMPLE` (percent of OK runs exported, default 100, deterministic per run; a FAILED run
exports even when sampled out) — freshness never depends on the chain, `job_run` is always emitted;
`POSTHOG_HOST` (the events pipeline's host override). Exporter faults (reject, throw, hang, any status)
are swallowed: the response, the rethrow and the event are unchanged.

## S9 Feedback and surveys

_Owned by slice S9 (#1532)._ Four PostHog surveys, all type API (PostHog never opens one by itself; the SDK is initialised with `disable_surveys_automatic_display: true`). The app opens each as PostHog's own popover, so the events below are the **SDK's**, not `track*` helpers, and carry spaces in their names:

| Event | When | Properties we rely on |
|---|---|---|
| `survey shown` | the popover opened | `$survey_name`, `$survey_id`, `module`, `route`; `run_id` / `$ai_trace_id` in the assistant |
| `survey sent` | an answer was submitted | the same, plus `$survey_response` (rating, NPS, or text) |
| `survey dismissed` | closed without answering | the same |

| Survey (exact name) | Opened by | Gate |
|---|---|---|
| `[PMO] Feedback` | the header Feedback button (user-initiated) | org switch on, analytics live, published |
| `[PMO] Assistant: what went wrong?` | picking a thumbs-down reason | the above, and past the user's first week |
| `[PMO] First core flow` (1-5) | first budget / invoice / payment / purchase success | prompted: the above + safe moment + PostHog eligibility |
| `[PMO] NPS` (0-10, quarterly) | a minute into a session of an active user | prompted: the same |

- **Prompted** means: past the first week (`profiles.created_at`), org switch on, analytics live (not opted out, no Do Not Track), a safe moment (no open dialog, no focused field, no save in flight, not on a create / edit / import route, three quiet seconds), PostHog says eligible (`canRenderSurvey`: running, targeting, wait period, not already seen), and at most one per session. **Active** = seen on three distinct days of the last fourteen (this browser).
- **Context keys** attached to the answer: `module`, `route` (template, never a raw path) and in the assistant `run_id` and `$ai_trace_id`. Free-text answers are scrubbed by `before_send` (emails, tokens, long ids, query strings) and are the only user-typed text we send; the survey copy says not to include customer or financial detail.
- **Who sees it.** Demo deployment: always. Real org: on unless its Admin switched **Feedback and surveys** off (Administration > Organization integrations, `org_features.feedback_surveys`, migration 0419; absence of a row means on). The switch hides the button and stops every prompt.
- **Ceiling.** The SDK's "any survey in the last N days" wait period is stored in this browser, so across devices one person can see one prompted survey per device per 30 days. A survey that is not repeatable is once per person (PostHog person property). A cross-device cap would need a per-user row (not built).
- **Gate.** The tile gate (`scripts/check-dashboard-tiles.mjs`) reads names made of `[a-z0-9_$]`; the survey events have spaces, so `src/lib/analytics/feedbackSpec.test.ts` owns the dashboard tiles instead.

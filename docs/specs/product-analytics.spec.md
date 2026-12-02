# Spec: PostHog product analytics — observed use, funnels, feature usage, demo journeys, surveys

Inventory what PostHog already tells us about how organisations actually use PMO, name every real
gap, and specify the bounded builds that close them. This is the product-analytics half of #1532
(items 7–10); the operations half (errors, jobs, AI, logs, pushes) stays in
`docs/specs/posthog-operations.spec.md`, and flags/provisioning live in
`docs/specs/posthog-flags-and-provisioning.spec.md` — this spec invents no new producer outside
its task list and moves nothing already owned by another slice.

- **Grounds:** #1532 (items 7–10), `docs/analytics-events.md` (the shipped catalog: S5 business
  events, S6 demo funnels, S9 surveys), `docs/specs/posthog-operations.spec.md` (S5/S6/S9 built
  slices), `pmo-portal/src/lib/analytics/*` read on 2 Dec 2026 (`business.ts`, `events.business.ts`,
  `surveys.ts`, `surveyPolicy.ts`, `feedbackSpec.test.ts`), #3277 (page hierarchy / list block for
  feature usage), #3275 (People & Materials master data — usage to observe), PostHog docs verified
  2 Dec 2026 (surveys: https://posthog.com/docs/surveys/creating-surveys; alerts/funnels:
  https://posthog.com/docs/alerts).

## 1. Problem and job story

The events arrive, but the product picture is partial: four money-path producers exist and tasks —
a core module — is invisible; most secondary lists never report an empty state; `save_failed`
cannot be split by module because no call site threads one; real (non-demo) organisations have no
funnel; and the four surveys are defined but never launched. The job story: **an owner or PM
asking "do organisations actually run budgets, purchases, invoices, payments and tasks through
PMO — and where do they stall?" gets the answer from provisioned dashboards, per organisation,
without querying raw events.**

## 2. Producer inventory (what exists, 2 Dec 2026)

Browser facade events (`src/lib/analytics/*`), consent-gated (ADR-0067); server events are out of
scope here except where they feed the same tiles (ADR-0096).

| Flow / surface | Event | Boundary | Dashboard tile | Status |
|---|---|---|---|---|
| Budget activated | `budget_activated` | `useBudgetMutations().activate` onSuccess | `[PMO] Usage per org` | **shipped** |
| Purchase approved | `purchase_approved` | procurement `transition` + `ProcurementBlock` onSuccess | same | **shipped** |
| Invoice issued | `invoice_issued` | `submitInvoice` onSuccess (submission, not ERP confirm) | same | **shipped** |
| Payment recorded | `payment_recorded` | `createPayment` onSuccess | same | **shipped** |
| **Task flow** | — | — | — | **GAP-PA-001: no producer at all** |
| Demo persona → login → first module | `demo_persona_selected` → `auth_login_succeeded` → `app_route_viewed` | LoginPage / AuthProvider / router | `[PMO] Demo · Prospect Funnel` | **shipped** (demo filter) |
| Demo money path funnel | the four business events | as above | `[PMO] Demo · Money path` (S6) | **shipped** (prospect-filtered) |
| Heatmaps + replay | SDK-owned | demo prospect sessions only (ADR-0022) | manual recipe (runbook S6) | **shipped, operator-run** |
| Detail opens / tabs | `project_detail_opened`, `project_tab_viewed`, `procurement_detail_opened` | pages | Product · Usage & Friction | **shipped** (projects+procurement only) |
| Search | `search_used` | shared `SearchMini` (TableControls), debounced | Product tile | **shipped** (table-search surfaces only) |
| Filters | `filter_applied` | 4 modules' filter controls | Product tile | **shipped** (not the list block) |
| Empty states | `empty_state_seen` | `ListState` opt-in | Product tile | **partially wired** — 5 primary pages; secondary lists dark (documented FIX 1) |
| Save failures | `save_failed`, `bulk_import_failed` | `classifyMutationError` | Product tiles | **shipped but `module` is `unknown` on all general call sites** (documented) |
| Coming-soon demand | `coming_soon_clicked` | 2 call sites | Funnel dashboard tile | **shipped** |
| Surveys | SDK `survey shown/sent/dismissed` | `surveys.ts` + `surveyPolicy.ts` (four API-type surveys, moment policy, org switch, consent) | `[PMO] Feedback & Surveys` | **machinery shipped; surveys not launched in PostHog** (owner click-path pending) |
| Route coverage | `app_route_viewed` + `route_first_data` | router | slow-opens / usage | owned by **measurement-contract.spec.md** |

## 3. Real gaps (each one evidenced, each one a bounded build or an explicit non-build)

- **GAP-PA-001 — Task flow has no producer.** Tasks are a core module (`CORE_FEATURES`); budgets,
  purchases, invoices and payments each fire one browser event on success, tasks fire nothing, so
  "usage per org" cannot answer the most common delivery question. *Build:* one
  `task_completed` facade event (module `tasks`) at the task-completion mutation's `onSuccess`,
  same shape as the four business events (`module`, `role`; `org_id` rides the super property).
  Not a money event: no SoD tier, no server emitter.
- **GAP-PA-002 — Empty-state coverage is 5 of ~32 collection lists.** `empty_state_seen` requires
  `stateId`/`role`/`module` and is wired only at companies, projects, procurement, incidents,
  contacts; every secondary list page (SalesPipeline, MyTasks, Timesheets, approvals queues, the
  Stock/Equipment/finance lists…) is dark, so "orgs have no data in X" reads as "nobody uses X".
  *Build:* wire the three props at each primary collection list that renders `ListState`
  variant="empty"; keep DataTable's "no results match your filters" render dark **by decision**
  (it answers "filters too narrow", a different question from a true empty) and record that in
  the event doc. *Exclusion justified:* wiring every render would fire on transient states.
- **GAP-PA-003 — `save_failed` cannot be split by module.** Every general call site carries
  `module: 'unknown'` (documented in `docs/analytics-events.md`); the friction breakdown is
  unanswerable per module. *Build:* thread the real `module` token from `classifyMutationError`
  call sites (bounded: the token comes from the route registry's module list,
  measurement-contract §4 — never a new free string).
- **GAP-PA-004 — Real organisations have no funnel.** Both shipped funnels filter
  `demo_audience = prospect`. There is no activation/usage funnel for live orgs (e.g.
  budget activated → purchase approved → invoice issued per org), so observed-use per org has
  counts but no flow. *Build:* one provisioned `[PMO] Product · Core flow (per org)` funnel over
  the four business events (+ `task_completed` once GAP-PA-001 lands), broken down by `org_id`,
  **no demo filter**; description carries the role-limit caveat (a drop can be SoD, not
  friction — the runbook's FR-PHO-051 note). Events are anonymous-with-org — no new capture.
- **GAP-PA-005 — List-block feature usage is unmeasured.** #3277's list block adds layout
  switches, grouping, columns, saved views; `filter_applied`/`search_used` cover only the old
  per-table controls, and none of them travel with the new block. *Build:* one new event
  `collection_control_used` (`control` ∈ `search|filter|group|columns|layout|view|export|import`,
  plus `module`, `route`), wired **inside the shared list block only** (one seam, every
  collection inherits it). The list block is the #3278 worker's seam — this spec defines the
  event; the wiring lands there, not per page.
- **GAP-PA-006 — Feature usage beyond routes is projects/procurement only.** `*_detail_opened`
  and `project_tab_viewed` cover two modules; the route registry (measurement-contract §4/§5)
  already makes every route and section nameable via `app_route_viewed`, so per-module *page*
  usage is answered there. *Build:* **none beyond the registry** — record as a deliberate
  non-build (no `*_detail_opened` per module); the route + section dimensions are the intended
  replacement, per the documented trade-off that PostHog's built-in path views read empty.
- **GAP-PA-007 — Surveys are built but never launched.** The four API-type surveys
  (`[PMO] Feedback`, `[PMO] Assistant: what went wrong?`, `[PMO] First core flow`, `[PMO] NPS`)
  have full machinery: moment policy (`surveyPolicy.ts`), org switch (`org_features.feedback_surveys`,
  migration 0419), consent gate, SDK events, tile gate, dashboard spec. Nothing shows until the
  owner launches them in PostHog (click-path in `docs/posthog-dashboards.md` § S9). *Build:*
  **none in code**; owner action, tracked here so it is not mistaken for done. Frequency/consent/
  throttling acceptance exists as shipped tests (`surveyPolicy.test.ts`, `client.surveys.*`).
  Verified against current docs: wait period ("seen any survey in the last X days"), repeat
  schedule and person-property targeting are PostHog display conditions
  (https://posthog.com/docs/surveys/creating-surveys), matching the shipped click-path.
- **GAP-PA-008 — No observed-use retention/stickiness view.** PostHog ships retention and
  stickiness insights; no tile answers "do orgs that activated a budget come back next week?".
  *Build:* one retention insight on the business events broken down by `org_id`, added to
  `[PMO] Usage per org` (provisioned as code; no new events).
- **GAP-PA-009 — Demo journeys: no new build.** Persona→login→module and the money-path funnel
  are provisioned; heatmaps and replay are demo-only with a runbook recipe. *Record as
  non-build;* the remaining work is operator execution (AC-PHO-051 scripted pass), already
  owned by the runbook.

**Gap list for the roadmap:** 001, 002, 003, 004, 005, 008 are builds; 006, 007, 009 are
decisions/owner actions recorded to prevent re-derivation. Survey-related quota (`survey_responses`
resource) is covered by the fail-closed quota check once slice Q captures the live fixture
(`docs/runbooks/posthog-operations.md` § Q) — not this spec.

## 4. Scope

**IN:** the six builds above; the inventory and non-build decisions (§2–3); acceptance for
frequency/consent/throttling of surveys as currently shipped.
**OUT:** server operational events (#1532 S1–S4, ADR-0096); flags (companion spec); route/first-open
measurement (measurement-contract spec); cross-device survey ceilings (documented decision: needs a
per-user row — not built); Group Analytics-based org analytics (paid add-on — verified
https://posthog.com/docs/product-analytics/group-analytics; excluded on the free tier); heatmaps
beyond the demo recipe; any paid survey capability (multi-question surveys require a paid
subscription — verified, https://posthog.com/docs/surveys/creating-surveys § Steps; the shipped
one-question surveys stay).

## 5. Locked decisions

- **LD-PA-001:** observed use is **browser, consent-gated, best effort** — ad blockers and opt-outs
  send nothing; nothing commercial reads it (existing S5 posture, unchanged).
- **LD-PA-002:** task completion is measured **client-side like the other four flows**, not via a
  server emitter; a task completed by the Assistant or API fires nothing (same documented coverage
  gap as purchases-approved-by-agent — accepted).
- **LD-PA-003:** real-org funnel uses **no demo filter** and breaks down by `org_id` (already a
  safe super property); no Group Analytics.
- **LD-PA-004:** filtered-empty (DataTable "no results") stays dark; true-empty coverage only.
- **LD-PA-005:** one list-block control event, one seam (the list block), never per-page wiring.

## 6. Functional requirements (EARS)

- **FR-PA-001** — When a task-completion mutation succeeds in a screen, the system shall capture
  `task_completed` with `module='tasks'` and the actor's real role, inside `safeTrack`, and no
  refused or failed write shall capture anything.
- **FR-PA-002** — When a primary collection list renders its true-empty state, the system shall
  capture `empty_state_seen` with `state_id`, the real role and the route's `module` token; where
  a render is a filtered no-results state, the system shall capture nothing.
- **FR-PA-003** — When a mutation error is classified for the user, the event shall carry the
  call site's real `module` token from the registry vocabulary, and `unknown` shall mean only
  "no call-site module could be derived" — never a default.
- **FR-PA-004** — When a user operates a list-block control (search, filter, group, columns,
  layout, view switch, export, import), the system shall capture `collection_control_used` once
  per interaction with `control`, `module`, `route` (pattern), and no filter values, view names
  or record contents.
- **FR-PA-005** — When the product funnel dashboard is provisioned, it shall chart the business
  events (+ `task_completed`) per `org_id` with no demo filter, and its description shall state
  the role-limit reading rule.
- **FR-PA-006** — Where a prompted survey is eligible, the system shall show it only through the
  shipped gates (consent active, past first week, org switch on, safe moment, PostHog eligibility,
  at most one per session) — the existing `surveyPolicy`/`surveys` behaviour restated as contract;
  an opted-out or DNT browser shall never load a survey.
- **FR-PA-007** — When any tile is provisioned on these events, the tile gate
  (`check-dashboard-tiles.mjs` / `feedbackSpec.test.ts` for spaced survey names) shall find a real
  call site or fail the build.

## 7. Acceptance criteria

**V** = Vitest unit, **G** = CI gate/script, **O** = owner/operator verification. (No e2e: none of
these cross a stack boundary beyond an `onSuccess` callback — unit at the facade/mutation seam is
the lowest sufficient layer, ADR-0010.)

- **AC-PA-001 [V]** Given a task-completion success, when the mutation's `onSuccess` runs, then
  exactly one `task_completed` is captured with `module='tasks'`; given a refused write
  (SoD/RLS rejection), nothing is captured. Mutation check: breaking the success guard turns the
  test red. *(FR-PA-001, GAP-PA-001)*
- **AC-PA-002 [V]** Given the wired collection lists (the §3 GAP-PA-002 set, asserted by list),
  when each renders its true-empty `ListState`, then one `empty_state_seen` with the right
  `state_id`/`role`/`module` fires; when DataTable renders "no results match your filters",
  nothing fires. *(FR-PA-002, LD-PA-004)*
- **AC-PA-003 [V]** Given a `save_failed` produced by a companies-page mutation, when the event
  is built, then `module='companies'` (not `'unknown'`); given a call site with no module
  context, `unknown` is still bounded to that case. *(FR-PA-003, GAP-PA-003)*
- **AC-PA-004 [V]** Given each list-block control interaction, when it happens, then
  `collection_control_used` fires with the control token, `module` and route pattern, and no
  property carries a filter value, saved-view name or record id; a property-key denylist test
  proves the negative. *(FR-PA-004, GAP-PA-005)*
- **AC-PA-005 [G]** Given the dashboard specs, when the tile gate runs, then every event in
  §2 (including `task_completed` and `collection_control_used`) resolves to a real call site and
  every funnel tile's series exists; deleting a producer turns it red. *(FR-PA-007)*
- **AC-PA-006 [O]** Given the provisioned `[PMO] Product · Core flow (per org)` funnel and
  `[PMO] Usage per org` retention tile, when the operator inspects a live window, then real-org
  orgs appear per step with counts, and the funnel description carries the role-limit caveat.
  Evidence recorded privately (runbook Evidence table row). *(FR-PA-005, GAP-PA-004/008)*
- **AC-PA-007 [O]** Given the four launched surveys, when the scripted checks of the runbook
  § S9 execute (button, never-in-a-form, 30-day wait, org switch, quota read), then each passes
  and the evidence row is filled. *(FR-PA-006, GAP-PA-007 — owner click-path, not code)*
- **AC-PA-008 [V]** Given a browser with analytics opted out or DNT set, when any survey path is
  evaluated, then `surveysLive()` is false and no survey loads or renders — re-proving the
  shipped consent gate against the new event only where it touches survey triggers (task flow
  added to first-core-flow eligibility: optional, same gates; if taken, it is its own one-test
  follow-up, not a silent change). *(FR-PA-006)*

## 8. Bounded builds

| Task | Size | Touches | Seam note |
|---|---|---|---|
| PA-T1 `task_completed` producer + facade + dashboard tile | S | `events.ts`/`events.business.ts`/`business.ts`, task mutation `onSuccess`, `usage.mjs` | task mutation hook owner is upstream of this one-line call |
| PA-T2 Empty-state wiring batch (GAP-PA-002 list) | M | one 3-prop addition per list page | mechanical; no behaviour change |
| PA-T3 Thread real `module` into `classifyMutationError` call sites | M | call-site args + `classifyMutationError.ts` context | classification seam stays single (ADR-0067) |
| PA-T4 `collection_control_used` in the shared list block | S | list block component (#3278 seam) | **lands with/after the list-block worker**, one seam |
| PA-T5 Real-org funnel + retention tile (as code) | S | `scripts/posthog/spec/usage.mjs` (+ `provision-dashboards.mjs` run) | operator runs provisioning |
| PA-T6 Survey launch is owner-only — no task; this spec tracks it | — | — | click-path in `docs/posthog-dashboards.md` § S9 |

Each build updates `docs/analytics-events.md` and re-runs the tile gate; docs-only changes push
direct to `dev`.

## 9. Traceability

| Requirement | Source |
|---|---|
| FR-PA-001/AC-PA-001 | #1532 item 8 ("budget, purchase, invoice, payment" + task per task brief), S5 pattern |
| FR-PA-002/AC-PA-002 | `docs/analytics-events.md` FIX 1 coverage note; #3277 collection inventory |
| FR-PA-003/AC-PA-003 | `docs/analytics-events.md` ⚑ module/operation note (2026-07-27) |
| FR-PA-004/AC-PA-004 | #1532 item 8 feature usage; #3277 list-block parts |
| FR-PA-005/AC-PA-006 | #1532 item 7–8 funnels for real flows; FR-PHO-051 caveat |
| FR-PA-006/AC-PA-007/008 | #1532 item 10 surveys; S9 built slice; https://posthog.com/docs/surveys/creating-surveys (display conditions, wait period, paid multi-question) |
| FR-PA-007/AC-PA-005 | FR-PHG-013 tile gate (existing) |

## 10. Risks

- **Empty-state batch can double-fire** if a list mounts twice (tabs, panels) — the `ListState`
  mount-scoped boundary already handles it; the batch must not move the capture point.
- **Funnel misreads (role limits):** without the description caveat, a SoD drop looks like
  churn; AC-PA-006 pins the caveat.
- **Task events from bulk flows** (imports) should follow the `bulk_import_failed` precedent —
  one event per run-bucket, not per row — if a bulk task path appears; not built now.

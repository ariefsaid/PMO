# Spec: PostHog feature flags and provisioning — applicability, reconciliation, operator handover

How PostHog feature flags are used **without moving the entitlement authority**, and how every
PostHog product (flags included) is provisioned, reconciled against drift, kept inside the free
allowances, and handed to the operator — so v0.50 can say what is configured, what it costs,
and who owns each knob.

- **Grounds:** #1532 (item 9 — "move the env-only feature switches to PostHog flags for per-org
  rollout"; the S8 stub `FR-PHO-070/071` this spec supersedes), #3299 (read-only live inventory —
  completed 1 Dec 2026, evidence private; this spec makes it repeatable), #3300 (five alert slots
  within the free budget), #3301 (service commitments — **owner-only**, nothing here speaks for
  the owner), `pmo-portal/src/lib/features.ts` (the two flag systems and their ruling comments),
  migrations 0532/0533 (the entitlement resolver: global → override → plan), ADR-0067 (consent),
  `scripts/posthog/*` (the dashboards-as-code and fail-closed quota patterns this spec extends).
- **PostHog capabilities verified 2 Dec 2026** (current official docs):
  - Flags: boolean/multivariate/remote-config types; **max 2,000 non-deleted flags per project**,
    filter ≤ 512 KB — https://posthog.com/docs/feature-flags/creating-feature-flags
  - Flag targeting matches **person properties and group properties**; person-property conditions
    include % rollouts — https://posthog.com/docs/feature-flags/creating-feature-flags,
    https://posthog.com/docs/feature-flags/user-and-group-targeting
  - Group targeting exists but **requires group analytics, a paid add-on** (which, once enabled,
    bills all identified events) — https://posthog.com/docs/feature-flags/targeting-groups,
    https://posthog.com/docs/product-analytics/group-analytics
  - Flags REST API: `GET/POST /api/projects/:project_id/feature_flags/`,
    `GET/PATCH/DELETE /api/projects/:project_id/feature_flags/:id/`, scopes `feature_flag:read/write`
    — https://posthog.com/docs/api/feature-flags
  - Bootstrapping hands known flag values to `posthog.init`, so the first render evaluates flags
    without waiting on the network — https://posthog.com/docs/feature-flags/bootstrapping
  - **Free tier: up to 5 insight alerts total**; insight alerts send no "resolved" payload; invalid
    alerts are auto-disabled and must be re-enabled by hand — https://posthog.com/docs/alerts
  - Billing: a billing limit **stops ingestion and the excess data is lost forever**; the org
    owner is emailed at 80% and 100% of each limit **and of each free allowance**; the free plan
    includes one project (all usage org-wide shares one allowance) —
    https://posthog.com/docs/billing/limits-alerts, https://posthog.com/docs/billing/estimating-usage-costs
  - Events retention: **free plan keeps events 1 year** (default and max) —
    https://posthog.com/docs/data/events-retention; replay/AI/logs retention are separate pages.
  - Quota headroom is read from `GET /api/projects/:id/quota_limits/` — verified against a live
    response 2026-07-28 (`scripts/posthog/quota.mjs`), **not documented in PostHog's current docs**;
    the fail-closed parser is the contract until a documented shape supersedes it.

## 1. Problem and job story

#1532 asks for per-org flag rollout, but the app already has a ruling entitlement system
(`org_features`, plans, `ENV_FEATURE_GATES` kill switches) and a public free-tier budget with hard
edges (5 alerts, one project, ingestion stops at the allowance). Without a written contract the
next builder either re-derives entitlement in PostHog (split-brain: the server says no, the flag
says yes) or provisions a sixth alert and silently breaks alarms. The job story: **a builder adds
a UI feature that needs a gradual per-org rollout; it reads one flag through one facade, the
server entitlement stays authoritative, the flag is provisioned as code with a dry run, and the
operator can prove at any time what PostHog products are live, what they cost, and that the five
alerts still fit.**

## 2. Scope

**IN:** the applicability ruling (§3) and its justified exclusions; per-org targeting without paid
group analytics (§4); flags-as-code provisioning with dry run, drift check, idempotent
re-runs, rollback, secrets handling (§5); the all-products inventory/reconcile script covering
quota, retention and the alert allowance (§6); the fallback contract when PostHog fails (§7); the
operator handover runbook section and the #3301 boundary (§8).
**OUT:** any server-side entitlement change (the resolver, plans, RLS — untouched and
authoritative); moving `incidents`/`userViews`/`aiComposer`/`agentAssistant` env flags to PostHog
(recorded as excluded, §3); experiments/A-B testing (unpriced decision, not build approval);
Group Analytics (paid add-on — excluded on the free tier); surveys' PostHog-side definitions
(already click-pathed in `docs/posthog-dashboards.md` § S9); error-alert destinations (owner
account actions, already click-pathed); any #3301 customer-facing commitment text.

## 3. Flag applicability (the reconciliation)

**FA-1 (authority).** Server-side entitlement **stays the source of truth** for what an
organisation may do: `org_features` (global → override → plan, migrations 0532/0533), core
modules, RLS and the security-definer RPCs. A PostHog flag **never grants, revokes or substitutes**
an entitlement; it is a **progressive-delivery and kill-switch** layer over UI surfaces whose
server side is already entitlement-gated or entitlement-free. Where server-enforced access and a
flag disagree, the server wins everywhere (API, RLS, RPC) and the flag only ever narrows what the
UI offers.

**FA-2 (eligible).** A PostHog flag may gate, by default off:
- a **new, not-yet-entitled UI capability** rolled out gradually (preview/cohort → percentage →
  all) whose back end exists and is already gated or safe to expose;
- a **deployment-side kill switch** for a risky UI surface, faster than a deploy (the role
  `ENV_FEATURE_GATES` plays today, moved from "needs a rebuild" to "needs a flag flip");
- **demo-only variation** of screens (never entitlement-shaped; demo data is synthetic, ADR-0022).

**FA-3 (exclusions, justified — never flag-gated):**
| Surface | Why not a PostHog flag |
|---|---|
| Money paths (budget activation, invoice, payment, procurement transitions), SoD, approvals | Server-enforced (ADR-0019); a client flag cannot be the authority, and gating a write path on a third-party evaluation adds a failure mode to the money path. |
| Auth, impersonation, RLS-visible data | Security surface; flag evaluation must not be a reachability factor. |
| Existing `OrgFeatureKey` entitlements (all 25 keys in `FEATURE_KEYS`) | Already resolved by the DB resolver with a UI, audit trail and plan defaults; moving them would split the authority the 0532 ruling created. |
| Interim env flags `incidents`/`userViews`/`aiComposer`/`agentAssistant` | Their effective gates are env-driven today by explicit ruling (`features.ts`); folding them into entitlements is a recorded future issue — not a PostHog migration. PostHog flags may *observe* them (a `feature_flag_called`-shaped adoption signal) but not *replace* them. |
| Server jobs, ERP/ClickUp bindings, outbox behaviour | Server-side (#1532 S3/S4, ADR-0094/0096); edge functions never evaluate PostHog flags. |
| Anything shown to a customer as a **commitment** (#3301) | Owner-only by ruling; no flag description, payload or rollout note may promise availability. |

**FA-4 (facade only).** Flag reads go through the analytics facade (`src/lib/analytics/*`), which
is the only `posthog-js` importer; components never call the SDK. When analytics is off, opted
out, DNT, or the SDK cannot evaluate, the flag reads its **local default (off)** — the S8 stub's
rule (`FR-PHO-071`), now with bootstrapping (verified) so a consented session's first paint does
not flash the off state.

## 4. Per-org targeting without paid group analytics

**TG-1.** Group targeting requires the paid Group Analytics add-on (verified; and enabling it
bills all identified events) — **excluded**. Per-org targeting uses **person properties**: the
client already identifies users (`identify(userId, { role })`); a bounded build adds `org_id` as
a person property at identify (opaque id, already an allowed analytics property as an event super
property). Flag conditions then filter on `org_id` (cohort/allow/deny) with % rollout for
coarse per-org stages.

**TG-2 (consistency window).** Person properties propagate when the identified session syncs;
flags evaluated before that use the bootstrap payload. Acceptance: the flag's condition engine —
not app code — decides per-org membership, and a user's evaluation is stable within a session
(the SDK's documented stability guarantee; verify exact stickiness behaviour at build against
https://posthog.com/docs/feature-flags/keeping-flag-evaluations-stable and record it).

**TG-3 (leak rule).** `org_id`/`role` person properties are identifiers the events already carry;
no new personal property (email, name, plan price, record counts) may be added to make a flag
work. A targeting need beyond `org_id`/`role`/`environment`/`demo_audience` is a spec change, not
a flag-setting change.

## 5. Flags as code (provision, dry run, drift, rollback, secrets)

**PC-1 (pattern).** Flags follow the dashboards-as-code pattern: a spec file
(`scripts/posthog/spec/flags.mjs`) is upserted by a pure provisioner (`scripts/posthog/flags-provision.mjs`)
unit-tested with a fake `io` exactly like `provision()`. Idempotent by **key**:
absent → `POST /feature_flags/`; present and identical → skip; present and drifted → **skip and
report** by default (never clobber a manual UI change silently), or update only under `--force`.

**PC-2 (dry run).** `--dry-run` prints every planned create/skip/drift and exits 0 without any
write — the operator reviews the plan before the run, and CI/manual checks can execute it with
read-only credentials.

**PC-3 (drift).** `--check` compares live flags against the spec (key set, `active`, `filters`,
rollout %) and exits non-zero naming each drifted flag — the same fail-loud posture as the quota
check. Drift is expected after an emergency UI kill switch; the runbook's reconciliation step
folds the manual change back into the spec (git commit), so the spec is the record.

**PC-4 (naming + description).** Keys are prefixed `pmo-`; every flag's description names the
owning issue and the exclusion tier (§3), so a flag that outlives its rollout is findable.
Stale flags (shipped rollouts) get `archived: true` via the API, keeping the project under the
2,000-flag limit with room for years.

**PC-5 (rollback).** Rollback is two moves, both documented in the runbook: (1) runtime — set the
flag inactive via the API/UI (`active: false`), which every client reads within its evaluation
window; (2) code — revert the spec file and re-run provisioning (`--force` where the live flag
must be pushed back). A rollback never deletes history: the API's activity log (verified endpoint)
is the audit trail; the git spec is the intended state.

**PC-6 (secrets).** Provisioning reads a personal API key with `feature_flag:read`/`feature_flag:write`
from the environment via `op-get.sh` (1Password), exactly like the dashboard provisioner — never
hard-coded, never written to disk, never echoed in CI logs; the app's ingestion token cannot
provision and is never used for management API calls. `POSTHOG_HOST`/`POSTHOG_PROJECT_ID` are
validated before the key is sent (same validator as `quota.mjs`).

**PC-7 (limits).** The provisioner refuses to push the project past 2,000 non-deleted flags or a
> 512 KB filter set (verified limits), reporting the numbers rather than shipping an API error.

## 6. All-products inventory, quota, retention, alert allowance

**IN-1 (one read-only script).** `scripts/posthog/inventory.mjs` prints a point-in-time inventory
of the project: enabled products and their visible usage, dashboards/insights (count vs
provisioned spec), flags (live vs spec, drift), surveys (published/unpublished),
error-tracking notification count, alert count, quota usage per resource from `quota_limits/`,
and the retention figures recorded for the project. Read-only credentials suffice
(`project:read` + `feature_flag:read`); it changes nothing. This is #3299's one-off inventory,
made repeatable; the private evidence (sample counts, freshness, release coverage) keeps going to
`docs/private/`, and the public output carries counts only.

**IN-2 (quota).** The daily fail-closed quota workflow remains the standing guard; its
`KNOWN_RESOURCES` set grows only from a live capture (runbook § Q). Products added to the project
(error tracking already; logs and any flag-request resource when enabled) must appear in that
capture before any slice relies on their headroom.

**IN-3 (retention).** Free plan: events kept 1 year (verified); replay and AI-event retention are
separate pages and must be re-read at build; logs retention is the S7 open decision. The
inventory records the project's actual retention settings; **no retention upgrade, custom log
retention, or any paid add-on (group analytics, multi-question surveys) may be provisioned by a
builder** — each is an owner gate (billing), listed in the handover (§8).

**IN-4 (alert allowance).** Free tier: 5 insight alerts total (verified); all five slots are
hourly — 15-minute checks require the paid Boost tier, real-time requires Scale (owner gates),
per the decision draft's ledger (`docs/private/build-1215/overnight-1129/OBS-decisions-draft.md`
§7). The inventory counts live alerts and fails (non-zero) when a provisioning step would exceed
5, naming the five slots of the measurement contract (`measurement-contract.spec.md` §12).
Error-tracking issue/spike notifications are a separate product surface whose plan limits are
**unverified** (the 1 Dec live check returned "feature not available"), so they are provisionally
counted outside the 5 and relied on for nothing; **log alerts** (if the Logs pipeline is adopted)
are likewise separate — 5-minute checks, N-of-M windows, they do resolve — riding the 10 GB/month
shared logs+traces meter. Record both verifications in the runbook ledger before anything counts
on them.

**IN-5 (no silent products).** Enabling a PostHog product (logs, data warehouse, workflows…) is a
spec decision with a quota line first — the inventory script reports unexpected products as drift,
so "PostHog turned something on" is visible in the same check.

## 7. Fallback when PostHog fails

**FB-1 (app runtime).** The app runs identically with PostHog unreachable or slow: capture is
already fire-and-forget (existing suites prove money/jobs/pushes unchanged); flag reads resolve
to the local default (off) without blocking render; the deferred SDK load (`startLoad`) and its
ceiling stay. No screen may require a flag value to render usable content.
**FB-2 (operator scripts).** Provisioning/inventory/quota scripts **fail loudly with exit codes**
(no all-clear on a bad payload) and never leak the key in the error path (validated env, redacted
messages).
**FB-3 (drills).** The fallback is proven, not assumed: one unit test blocks the flags request
(network reject + hang) and asserts the facade returns the local default and the UI renders; the
runbook adds one manual drill (kill the key, load the app) before the first production flag ships.

## 8. Operator handover and the #3301 boundary

**OH-1 (runbook section).** `docs/runbooks/posthog-operations.md` gains a **Flags and
provisioning** section: credential location (by reference, private), the provision/dry-run/drift
commands, the rollback two-step, the inventory command, the five alert slots and their
fire-drill status, what only the owner can do (billing settings and limits, alert destinations,
survey launch, any paid add-on, `POSTHOG_CLI_API_KEY` class credentials), and the verified/assumed
table of PostHog facts this spec cites. Owner actions use the observability map's gate vocabulary
(G-A…G-F, `OBS-decisions-draft.md` §0) so every step names exactly who may run it.

**OH-2 (#3301 boundary).** Nothing in flags, provisioning or inventory **may be shown or promised
to customers**: no availability percentage, response time or support commitment may be derived
from probe events, alert delivery or inventory output. Internal measurement and proven alert
delivery are the current scope; contractual SLAs, paid services and round-the-clock promises are
owner decisions (#3301). Any doc sentence that reads like a customer commitment is a defect
against this section. Private evidence (delivery proofs, inventory details) stays in
`docs/private/` per the runbook's evidence rules.

**OH-3 (handover is a deliverable).** The flags slice is not done until the runbook section
exists and a non-owner-role reader (the Director) can execute provision → inventory → drift →
rollback from it without asking a builder.

## 9. Functional requirements (EARS)

- **FR-PF-001** — Where a UI capability is gated by a PostHog flag, when the server entitlement
  resolves differently, the system shall enforce the entitlement server-side regardless of the
  flag (RLS/RPC remain the authority; the flag only narrows UI affordances).
- **FR-PF-002** — When the SDK cannot evaluate a flag (analytics off, opted out, DNT, network
  failure, timeout), the system shall return the flag's local default (off) without blocking
  render or retrying synchronously.
- **FR-PF-003** — When a user is identified, the system shall register `org_id` (and the existing
  `role`) as person properties, carrying no new personal property beyond `TG-3`'s vocabulary.
- **FR-PF-004** — When the flags provisioner runs, it shall be idempotent by key, skip-and-report
  drift by default, update only under `--force`, change nothing under `--dry-run`, and exit
  non-zero past the 2,000-flag or 512 KB-filter limits naming the numbers.
- **FR-PF-005** — When the drift check runs against live flags, it shall exit 0 only on exact
  conformance to the spec and otherwise name every drifted flag (key, field, live vs spec).
- **FR-PF-006** — When provisioning or inventory runs, the system shall read credentials from the
  environment via the 1Password fetch path only, validate host/project id first, and never print
  or persist the key.
- **FR-PF-007** — When the inventory script runs, it shall report products, dashboards/insights,
  flags-vs-spec drift, surveys, error-notification count, alert count vs the 5-slot allowance,
  quota per resource and retention figures, read-only, and exit non-zero when an allowance would
  be exceeded or an unexpected product is live.
- **FR-PF-008** — Where any spec sentence or provisioned description could read as a customer
  commitment (#3301), the build shall treat it as a defect; availability/SLA wording is
  owner-authored or absent.
- **FR-PF-009** — When PostHog is unreachable during the flags request, the app shall render and
  behave identically to the control run (unit-proven), and management scripts shall fail loudly
  without leaking credentials.

## 10. Acceptance criteria

**V** = Vitest unit, **G** = CI gate/script test, **O** = owner/operator verification. No pgTAP
(no DB change), no e2e (no cross-stack journey beyond the facade — unit is the lowest sufficient
layer, ADR-0010).

- **AC-PF-001 [V]** Given a screen gated by flag `pmo-x` whose server entitlement is off, when
  the flag evaluates true, then the write still fails server-side and the pgTAP/RLS suite is
  unchanged; the flag changes only whether the affordance renders. *(FR-PF-001, FA-1 — proven by
  an existing RLS/pgTAP suite staying green plus the facade unit)*
- **AC-PF-002 [V]** Given the flags request rejected or hanging, when the facade reads a flag,
  then it returns the local default within the SDK timeout and the consuming component renders
  its off state; the control run is byte-identical otherwise. *(FR-PF-002/009, FB-1)*
- **AC-PF-003 [V]** Given identify, when it runs, then person properties are exactly
  `{ role, org_id }` plus existing consented keys, and adding any other key fails the test
  (mutation check). *(FR-PF-003, TG-3)*
- **AC-PF-004 [V]** Given the fake-io provisioner and a spec of three flags, when it runs twice,
  then the first run creates three and the second reports `+0 / =all`; a drifted live flag is
  reported and not updated without `--force`; `--dry-run` performs no writes at all; a fourth
  flag past the configured limit exits non-zero with the counts. *(FR-PF-004)*
- **AC-PF-005 [G]** Given live flags that diverge from the spec (fixture: one renamed condition,
  one inactive), when `--check` runs against the fake API, then exit is non-zero naming both
  flags; on exact conformance exit is 0. *(FR-PF-005)*
- **AC-PF-006 [G]** Given the inventory script's fixture (6 alerts, unknown product enabled),
  when it runs, then it exits non-zero naming `alerts: 6 > 5` and the unexpected product; with
  5 alerts and known products it exits 0 printing counts. *(FR-PF-007, IN-4/5)*
- **AC-PF-007 [G]** Given the repo tree, when the secrets guard runs (grep gate or the script's
  self-test), then no flag key, token or credential literal exists in `scripts/posthog/*` or docs,
  and env reads go through the shared validated fetch path. *(FR-PF-006)*
- **AC-PF-008 [O]** Given a non-production flag `pmo-demo-*`, when the operator provisions,
  evaluates in a demo session, flips it off (rollback step 1), and re-checks drift, then each
  step's result matches the runbook and the evidence row is recorded — and **no** inventory or
  flag output contains commitment language. *(FR-PF-008, OH-1/2 — first live pass per #3299
  posture, evidence private)*
- **AC-PF-009 [O]** Given the runbook section, when the Director executes provision → inventory
  → drift → rollback from it alone, then every command works as printed; gaps found are fixed
  before the slice closes. *(OH-3)*

## 11. Bounded builds

| Task | Size | Touches | Seam note |
|---|---|---|---|
| PF-T1 Facade flag reader: `isFlagEnabled(key, default=false)` + bootstrap passthrough + failure default | S | `src/lib/analytics/client.ts` (sole SDK importer), facade, unit tests | extends the S8 stub; no call-site changes |
| PF-T2 `org_id` person property at identify | S | `client.ts` identify, `client.personProps.*.test.ts` | one line + mutation test |
| PF-T3 Flags-as-code: spec + pure provisioner + fake-io tests (dry run/force/idempotence/limits) | M | `scripts/posthog/spec/flags.mjs`, `flags-provision.mjs` | mirrors `provision()` exactly |
| PF-T4 Drift check (`--check`) + fixture tests | S | same provisioner | mirrors quota fail-closed posture |
| PF-T5 Inventory script (products, alerts count vs 5, quota, retention, drift summary) | M | `scripts/posthog/inventory.mjs` + fixture tests | read-only API; private evidence stays private |
| PF-T6 Runbook § Flags and provisioning + verified/assumed table | S | `docs/runbooks/posthog-operations.md`, this spec's § verification | docs push direct to dev |
| PF-T7 First flag pilot (`pmo-demo-*` or the first eligible §3 candidate) end-to-end incl. AC-PF-008 | S | one call site + the above | Director approves the candidate |

Rules: every build's new script carries a `--self-test`-able fixture path; docs-only changes push
direct to `dev`; no production PostHog change happens without the operator, and no alert exists
beyond the five slots.

## 12. Traceability

| Requirement | Source |
|---|---|
| FR-PF-001/AC-PF-001 | #1532 item 9; `features.ts` two-system ruling; migrations 0532/0533; FA-1 |
| FR-PF-002/AC-PF-002 | S8 stub FR-PHO-071; bootstrapping docs (verified URL in § Grounds) |
| FR-PF-003/AC-PF-003 | §4 targeting docs (person-property conditions verified); existing identify shape |
| FR-PF-004/005/AC-PF-004/005 | dashboards-as-code pattern (`provision.mjs`), verified flags API + limits |
| FR-PF-006/AC-PF-007 | runbook credential rules; `quota.mjs` validator |
| FR-PF-007/AC-PF-006 | #3299 inventory; 5-alert cap (verified); quota fail-closed posture |
| FR-PF-008/AC-PF-008 | #3301 owner-only ruling |
| FR-PF-009 | existing fire-and-forget suites (jobRun, pushOutcome); FB-1/2/3 |

## 13. Risks and open verifications

- **Alert-cap arithmetic (error notifications + log alerts):** both are separate PostHog surfaces
  with **unverified** plan treatment; they are provisionally outside the 5 and nothing may count
  on them until verified (IN-4). If PostHog later counts them within the cap, slots 1–5 do not
  all fit — resolve by taking the displacement decision to the Director, never by silently
  over-provisioning.
- **Flag/person-property propagation lag:** a fresh org may evaluate a per-org condition late in
  its first session; acceptable for rollout flags (default off), disqualifying for anything
  user-critical — which FA-3 already excludes.
- **`quota_limits` is undocumented:** shape changes are possible; the fail-closed parser plus the
  live-capture discipline (IN-2) contain it.
- **PostHog pricing/terms change:** every verified number in this spec carries its URL and date;
  the runbook's verified/assumed table is where re-verification lands (OH-1), and a changed
  number invalidates the affected FR, not just the table row.

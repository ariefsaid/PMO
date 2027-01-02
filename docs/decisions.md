# Decisions Log — owner (`OD-`) and Director (`DD-`)

> **Read this first (2026-12-06).** Product and business rulings here stand. Rulings about how
> agents are organised (a Director, role agents, workers, lanes, model choice, review batteries)
> are retired: `CLAUDE.md` is the only process rule. "The Director" in an older entry means the
> agent session doing the work.

> **Two prefixes, one file (2026-08-18).** `OD-` = **owner-locked**; changing one needs the owner.
> `DD-` = **Director decision** — binding on agents exactly like an OD until revised, but **the owner
> may revisit any `DD-` at any time without ceremony.** Decision rights (which questions are the
> owner's at all) live in [`docs/factory-workflow.md`](factory-workflow.md) § Decision rights.
>
> **Historical note — Director calls filed under `OD-`.** The `DD-` prefix did not exist before
> 2026-08-18, so several Director-made rulings carry `OD-` ids. They are **not renamed** (specs cite
> those ids), but they are listed here so the owner can find what was decided *for* them:
> `OD-PROC-7` · `OD-TS-4` · `OD-PR` (all "Director-ratified, mode A", 2026-06-04) ·
> `OD-W5-C2-*` · `OD-W5-C3-*` · `OD-W4-*` (all "Director-adopted", 2026-06-10) ·
> `OD-ENA-ITEMS-INSERT` (Director ruling, 2026-07-13) · `OD-CR-4` (Director default, 2026-07-22 —
> **promoted to owner-settled 2026-08-18 by OD-CR-9**) · the ADR-0033 prefix extension
> (Director-ratified, 2026-06-19). Treat every one of these as revisitable on request.

Durable record of resolved `[OWNER-DECISION]` (OD) items — the business-rule answers that unblock
write features. Each entry is locked by the owner in conversation, recorded here, then consumed by the
feature's spec at build time (one issue at a time). This file is the source of truth for "what did the
owner decide and why"; the per-feature specs cite it. THE WALL section of `docs/backlog.md` tracks
which OD items remain open.

---

## OD-PROC — Procurement lifecycle (LOCKED 2026-06-04)

Feature: procurement write/transition module (procure-to-pay). Status enum already exists:
`Draft → Requested → Approved | Rejected → Vendor Quoted → Quote Selected → Ordered → Received →
Vendor Invoiced → Paid`, plus `Cancelled`.

### OD-PROC-1 — Approval authorization matrix (flat, MVP)
Flat role-based (NO dollar thresholds for MVP). Separation-of-duties enforced on the two sensitive spots.
Admin = break-glass (may do anything). Matrix:

| Transition | Allowed roles |
|---|---|
| Draft → Requested (submit) | requester (any member, incl. Engineer) |
| Requested → Approved / Rejected | Project Manager, Finance, Executive — **NOT the requester** (SoD) |
| Rejected → Draft (rework) | requester |
| Approved → Vendor Quoted → Quote Selected (sourcing) | Project Manager, Finance |
| Quote Selected → Ordered (issue PO) | Project Manager, Finance |
| Ordered → Received (goods/service receipt) | requester or Project Manager |
| Received → Vendor Invoiced → Paid | **Finance only** (segregated from approval) |
| any non-terminal → Cancelled | requester (early) or PM / Finance / Executive (later) |

SoD rules: (a) requester ≠ approver of the same procurement; (b) approver ≠ payer.

### OD-PROC-2 — ERP document audit trail (in MVP scope)
> **⚑ REVISED by ADR-0033 (2026-06-19, owner-signed).** The column-based shape below (PR#/PO# as columns
> on `procurements`; GR/VI as header tables) was the *original* MVP cut. ADR-0033 promotes procurement to
> a **case folder over ERP-canonical record tables** — PR, RFQ, Quotation, PO, GR, Invoice, Payment each
> their own 1:N table with a **dual identity** (minted system number + external reference) + file upload.
> Read ADR-0033 as the current authority; the text below is retained for history.

Full PR → VQ → PO → GR → VI reference capture. Schema deltas from current (`procurements` + children
`procurement_items` / `procurement_quotations` / `procurement_documents`):
- `procurements`: add `pr_number`, `po_number`, plus `approval_notes` / `rejection_notes`.
- `procurement_quotations`: add `vq_number` (VQ per quote row; one is selected).
- **NEW `procurement_receipts`** (goods/service receipt): `gr_number`, date, status `Partial | Complete`.
- **NEW `procurement_invoices`** (vendor invoice): `vi_number`, date, status `Received | Scheduled | Paid`.
- GR/VI are **header records** (number + status) for MVP; per-line quantity matching (received 3 of 5)
  deferred post-MVP.

### OD-PROC-3 — Auto-generated reference numbers
Format `{PREFIX}-YYMMDD####` where `YYMMDD` = creation date, `####` = that doc type's count **for that
day**, zero-padded, **daily-reset**, **per-org**. Prefixes: `PR-`, `VQ-`, `PO-`, `GR-`, `VI-`.
Generated **server-side** in the transition RPC (gap-tolerant, collision-free). Example: first PO created
on 2026-06-04 → `PO-2606040001`.
> **Extended by ADR-0033 (Director-ratified 2026-06-19):** two new prefixes `RFQ-` and `PAY-` join the
> list (for the RFQ and Payment record types the owner approved). Same minter (`next_procurement_doc_number`),
> same format — a forward extension of the mechanism, not a new one. The `VQ-` prefix is retained for the
> record now UI-labelled "Quotation" (do NOT rename to `QT-` — would orphan existing `VQ-…` numbers).

### OD-PROC-4 — State machine: centralized, permissive, skippable
Transition rules defined as **data** (a transition map) in a single `transition_procurement()` RPC — NOT
scattered across UI/RLS. Optional stages are **skippable** (e.g. `Approved → Ordered` directly when there
is no formal sourcing step). One fixed superset flow for MVP; per-org pipeline customization deferred (see
OD-PROC-6).

### OD-PROC-5 — Petty cash / reimbursement = SEPARATE, deferred
Expense/reimbursement is its own flow (post-spend, employee-paid, manager-approved, no vendor/PO/GR) and
must NOT be modeled inside `procurements`. Future `expense_claims` module sharing only the approve →
Finance → paid tail. Out of MVP scope.

### OD-PROC-6 — Configurability engine = seamed, NOT built now
No per-org config tables, pipeline on/off toggles, role×stage matrix UI, dollar thresholds, or custom
roles for MVP (would violate "minimal for one client"). Cheap forward-compat seams instead:
1. All transition authorization centralized in the one RPC + transition map → later swappable for a
   config-driven version reading a per-org config table.
2. Role checks route through `auth_role()` → single choke point for custom roles later.
This bridge is crossed alongside the `org_id` → true multi-tenant push (second client with a different
process is the trigger), with its own ADR then.

### OD-PROC-8 — Admin = break-glass EXCEPT SoD (LOCKED 2026-06-09)
Admin may override role gates (break-glass) but may NOT self-approve or self-pay. Migration 0018
moves SoD-a (requester≠approver) and SoD-b (approver≠payer) OUTSIDE the `if not v_is_admin` block
in `transition_procurement` so both checks run for every actor including Admin. The role×transition
matrix skip (break-glass for role) remains inside the Admin block. This matches the timesheet rule
(OD-TS-4-D: SoD ordered before the role/manager check and cannot be defeated by break-glass). A
genuine Admin override requires reassigning the requester first so the approver is a different person.
GR-creation authority is simultaneously tightened to requester-OR-PM (matching Ordered→Received; Finance
and Executive removed). The Finance timesheet-entry RLS hole is closed (role gate added to
`timesheet_entries_write`, excluding Finance from server-side entry authoring). Proved by pgTAP 0055.

### OD-PROC-7 — Build-time resolutions (Director-ratified 2026-06-04, mode A)
Defaults resolved while speccing/planning issue #2 (within locked OD-PROC, not new business rules):
- **A** — add `approved_by_id` to `procurements` (stamped on →Approved) so SoD-b (approver ≠ payer) is
  checkable without a status-history table.
- **B** — Cancel cut: *early* = {Draft, Requested} (requester may cancel); *later* = any other non-terminal
  (PM/Finance/Exec). Admin = break-glass throughout.
- **C** — Reference-number minting = a single shared `next_procurement_doc_number(org, prefix)` security-
  definer helper backed by `procurement_doc_counters(org_id, prefix, doc_date, last_seq)` using
  `insert … on conflict do update set last_seq = last_seq+1 returning` (atomic, collision-free, daily reset
  via `doc_date` in PK, **gap-tolerant** — a rolled-back txn advances the seq; gapless audit numbering is a
  separate future design if Finance ever requires it). See ADR-0012.
- **D** — creating a GR/VI does NOT force the matching status transition (permissive; OD-PROC-4).

---

## OD-TS — Timesheet approval (LOCKED 2026-06-04)

Feature: timesheet submit/approve. Current model: weekly per user (`unique(user_id, week_start_date)`,
Monday-start), single `status` (Draft/Submitted/Approved/Rejected) + `submitted_at` / `approved_by` /
`approved_at`; entries are per-project-per-day under one weekly sheet.

### OD-TS-1 — Approver = line manager, whole-timesheet (Option A)
Timesheets are **payroll/utilization-flavored** for this client, not per-project billing. So:
- **Granularity: whole weekly timesheet** — one approval signs off the whole week (NOT per project/entry).
  Keeps the existing single-`status` / single-`approved_by` schema; no per-entry approval state.
- **Approver = the employee's line manager.** Add `manager_id uuid references profiles(id)` (nullable,
  self-referencing) to `profiles`.
- **Fallback / break-glass:** Admin may approve any submitted timesheet; if `manager_id` is null,
  Admin or Executive approves.
- **SoD:** an employee can **never** approve their own timesheet (even an Admin approving their own week
  is blocked — approver `user_id` ≠ timesheet `user_id`).

### OD-TS-2 — Flow & transitions
`Draft → Submitted → Approved | Rejected`. `Rejected → Draft` (employee edits + resubmits). Entries are
editable only while `Draft` (RLS already gates `update_own` on `status = 'Draft'`). Approve/reject sets
`approved_by` + `approved_at`; submit sets `submitted_at`.

### OD-TS-3 — Per-project PM approval = deferred
Per-project approval (each project's PM signs off hours booked to their project; ties hours → project
cost/billing) is **not** in MVP. It's the natural upgrade if/when timesheets must drive client billing or
project actuals — pairs with the budget-actuals work (see OD-BUDGET). Same config/multi-tenant bridge as
OD-PROC-6.

### OD-TS-4 — Build-time resolutions (Director-ratified 2026-06-04, mode A)
Defaults resolved while speccing/planning issue #3 (within locked OD-TS, not new business rules):
- **A** — on Rejected→Draft rework, do NOT clear `submitted_at`/`approved_by`/`approved_at` stamps (audit trail of the last cycle); they're overwritten on the next submit/approve.
- **B** — entry-edit lock reuses the existing `timesheets_update_own` Draft gate (no new mechanism).
- **C** — an approver's queue = `Submitted` timesheets where `user_id <> self`, RLS-scoped.
- **D** — a non-null `manager_id` is exclusive (that manager approves); Admin/Exec fallback applies ONLY when `manager_id` is null; Admin is break-glass throughout EXCEPT cannot self-approve (SoD wins over break-glass — the `actor = owner` check runs before the role/manager check).
- **RLS read-widening (FR-TS-008):** `timesheets_select` gains `or exists(select 1 from profiles p where p.id = timesheets.user_id and p.manager_id = auth.uid())` so an Engineer-role line-manager can see their reports' submitted sheets. The issue's only RLS change. Approval authz follows the ADR-0012 security-definer transition pattern (no new ADR).

---

## OD-BUDGET — Budget authority & spend derivation (LOCKED 2026-06-04)

Feature: budget editing + accurate dashboard spend/margin. Schema has BOTH header scalars on `projects`
(`contract_value`, `budget`, `spent`) AND versioned detail (`budget_versions` Draft/Active/Archived →
`budget_line_items` category/`budgeted_amount`/`actual_amount`).

### OD-BUDGET-1 — Budget authority = Active budget version line-items (Option B)
`budget` is authoritative as **Σ `budgeted_amount` of the project's Active `budget_version`**. Header
`projects.budget` becomes a **cache/derived**, no longer the source of truth.
- **Consequence (accepted):** the budget-versioning module becomes **MVP-load-bearing** — MVP must let a
  user create a version, add line-items, and mark exactly one **Active** per project.
- **No Active version ⇒ budget = 0.** Dashboard already guards `budget > 0`, so a project with no Active
  version is silently excluded from margin/at-risk. Therefore **seed data and project creation must
  produce an Active budget version**, else the project drops off the KPIs. Spec must enforce this.

### OD-BUDGET-2 — Spent = derived from procurement actuals, Committed basis
`spent` is **NOT stored/hand-maintained** — it is derived in SQL. Definition:
`spent = Σ procurements.total_value WHERE project_id = <project> AND status IN
('Ordered','Received','Vendor Invoiced','Paid')` — i.e. **Committed basis** (counts from PO issuance
onward). Explicitly **excludes** `Draft/Requested/Approved/Vendor Quoted/Quote Selected` (not yet
committed), `Rejected`, and `Cancelled`.
- **Labor excluded** (consistent with OD-TS — timesheets are payroll/utilization, not project cost).
- **AMENDMENT (2026-12-30, owner — labour joins project cost).** Where pay does not come from a connected accounting
  system, and the organisation counts labour, project cost includes approved hours times rate from the start date the
  organisation set. Hours without a rate and hours before that date are shown beside the cost and never added to it
  (ADR-0120, point 2). Everywhere else the exclusion above stands.
- **Project-level total** for MVP. Per-category roll-up into `budget_line_items.actual_amount` (mapping
  procurement spend → budget category) is a later refinement, not MVP.
- Before the procurement-write module ships, `spent` reads 0/seed for a project with no committed
  procurements.
- **AMENDMENT (2026-06-21, ADR-0034 — Reserved layer).** This Committed basis is **UNCHANGED** — `spent`
  and every dashboard/Finance surface still count only `Ordered..Paid`. ADR-0034 adds a **distinct,
  presentation-only `Reserved`** figure (Σ `total_value` of `Approved/Vendor Quoted/Quote Selected` — the
  approved-but-not-ordered demand) used **only** in the procurement decision-support panel, where
  `Available = Budget − Committed − Reserved`. Reserved never enters the committed basis (no dashboard
  ripple); it makes the approval decision honest about concurrent approved demand. UI term: "Reserved"
  (never "encumbered").

### OD-BUDGET-3 — Who may edit budget
Coarse write-gate for MVP: Admin / Executive / Project Manager / Finance may create/edit budget versions
and line-items (same role set as other procurement/project writes). Fine-grained (e.g. only Finance may
mark Active) deferred to the config bridge (OD-PROC-6).

### OD-BUDGET-4 — Budget categories (LOCKED 2026-06-04)
Keep the existing 7-value `budget_category` enum **as-is**: `Labor, Materials, Subcontractors, Equipment,
Permits & Fees, Overheads, Contingency`. (Mapping: "manpower" = Labor; "procurement spend" splits across
Materials/Subcontractors/Equipment.) **No generic `Other`** for MVP — misc *indirect* spend goes to
`Overheads`; **`Contingency` is reserved for the risk/unforeseen buffer only** (NOT a catch-all — keeping
it clean preserves the reserve figure for margin/at-risk reporting).
- **Fixed enum for MVP; seamed configurable later.** Making categories admin-editable (enum → seeded
  org-scoped lookup table, like `pipeline_stage_config` in OD-SP-2) is deferred to the admin-settings /
  config bridge (OD-PROC-6). The future procurement→budget per-category spend roll-up (OD-BUDGET-2
  deferred portion) will map procurement spend onto these categories.

### OD-BUDGET-5 — Spec defaults ratified + sign-off (LOCKED 2026-06-04)
`docs/specs/budget-versioning.spec.md` **signed off** by owner. The four assumed defaults flagged in the
spec are **ratified as-is**:
- **A** — Active version is read-only; revise via clone → edit Draft → re-activate.
- **B** — archiving the Active with no successor is allowed but **warns** (project → budget 0).
- **C** — Draft versions are hard-deletable; Archived versions are never deleted (version history preserved).
- **D** — line-item delete is a hard delete (no per-line audit in MVP).
Version-level history IS kept (Archived chain); per-line-item change history is the deferred bigger feature.

---

## OD-MARGIN — Dual-lens value & margin (LOCKED 2026-06-04)

Supersedes the mislabeled dashboard metric: today's `avg_gross_margin = avg((budget-spent)/budget)` is
**budget-burn headroom, NOT gross margin** (budget is cost, not revenue). Replaced by two lenses, both
**value-weighted** (not unweighted average-of-ratios).

### OD-MARGIN-1 — Two lenses by project stage
Margin means different things pre-win vs post-win, so the dashboard carries BOTH:

| Lens | Project statuses | Value basis | Margin formula |
|---|---|---|---|
| **Pipeline** (pre-win) | Leads, PQ Submitted, Quotation Submitted, Tender Submitted, Negotiation | weighted = Σ(`contract_value` × stage win-prob) | *projected*: Σ(value − Active-version budget) / Σ(value) |
| **On hand** (won/active) | Won Pending KoM, Ongoing Project, On Hold, Close Out | actual `contract_value` | *actual, weighted*: Σ(`contract_value` − `spent`) / Σ(`contract_value`) |
| **Excluded** | Loss Tender (→ win-rate denom), Internal Project (non-revenue) | — | — |

- `spent` per OD-BUDGET-2 (committed procurement). Budget per OD-BUDGET-1 (Active version) — **same budget
  mechanism applies in pipeline AND on-hand**; pipeline projects may hold multiple budget versions, latest
  Active carries through to the won project.
- **Exec Dashboard requirement:** show on-hand actual weighted margin **and** pipeline weighted value +
  projected margin (two tiles / a toggle). The SalesPipeline screen drills into the pipeline lens.

### OD-MARGIN-2 — contract_value single field + future variance seam
MVP: one `contract_value` field = best estimate at the current stage (proposal value pre-win, firms to
actual on win). **Deferred (wanted, seam-don't-build):** a value-change history/audit + a separate
`proposed_value` so proposed-vs-final (post-negotiation) variance analysis is possible later. No extra
columns/tables for MVP beyond what's needed.

---

## OD-SP — Sales pipeline (resolves held PR #12 blockers OD-SP-1/2; OD-SP-3 still open)

### OD-SP-1 — Pipeline membership (LOCKED 2026-06-04)
**Pipeline** = `Leads, PQ Submitted, Quotation Submitted, Tender Submitted, Negotiation`.
**On hand** = `Won Pending KoM, Ongoing Project, On Hold, Close Out`.
**Excluded from both** = `Loss Tender` (lost — feeds win-rate denominator) and `Internal Project`
(non-revenue / special).

### OD-SP-2 — Stage win-probabilities (LOCKED 2026-06-04, admin-configurable seam)
Defaults (owner anchored Tender = 50%, delegated the ramp; monotonic increasing):

| Stage | Win prob |
|---|---|
| Leads | 0.10 |
| PQ Submitted | 0.25 |
| Quotation Submitted | 0.40 |
| Tender Submitted | 0.50 |
| Negotiation | 0.75 |

**Storage = a seeded, org-scoped config lookup table** (e.g. `pipeline_stage_config(org_id, status,
win_probability)`), NOT hard-coded constants — so the future admin-settings UI edits rows with no
migration/code change. This is a justified cheap config table (a status→number map), distinct from the
deferred workflow-config engine (OD-PROC-6). Weighted pipeline value reads these.

### OD-SP-3 — Win-rate definition (LOCKED 2026-06-04)
Base: `wins / (wins + losses)`, **in-pipeline deals excluded** (only *decided* deals count).
Wins = {Won Pending KoM, Ongoing Project, On Hold, Close Out}; Losses = {Loss Tender}.
- **Both weightings, UI-toggleable:** count-weighted (`#won / #(won+lost)`) AND value-weighted
  (`Σ won contract_value / Σ (won+lost) contract_value`). Compute both; user toggles.
- **Time-frame filter (user-selectable period)** over the decision date — so win-rate is scoped to a
  chosen range (e.g. YTD / last quarter / trailing 12mo / all-time / custom). Query/RPC takes a date range.
- **Decision date = the Customer Contract / PO date.** New first-class fields on `projects`:
  `customer_contract_ref` (the CLIENT's contract/PO number issued **to us** — **manually entered**, it's
  theirs, not auto-generated) + `contract_date`. This inbound revenue-side award document is the mirror of
  our outbound vendor PO (OD-PROC-3, cost-side); capturing the customer PO **is** the win.
- **`decided_at timestamptz` on `projects`** (the field win-rate's time filter queries):
  - **Won** → `decided_at = contract_date` (customer PO/contract date).
  - **Lost** (Loss Tender) → no customer PO, so stamped at the loss transition (or a manual loss date).
  - Nullable; null = still in pipeline / undecided. Doubles as the seed of the deferred status-history
    (OD-MARGIN-2).

### PR #12 (SalesPipeline) — re-evaluation note
PR #12 was built BEFORE OD-MARGIN/OD-SP and computes margin the old (mislabeled) way with no win-prob
config table, no `decided_at`, no dual win-rate, no time filter, and no projected-margin/pipeline-value
on the Exec Dashboard. It is therefore **superseded, not merely polish-away from merge**. Recommended:
treat the pipeline + dashboard-margin work as a fresh issue built on the budget + procurement foundations
(see build-order note in backlog), and close/redo PR #12 rather than force-fit it.

### OD-PR — Projects revenue/transitions build-time resolutions (Director-ratified 2026-06-04, mode A, issue #4)
- **A** — `pipeline_stage_config` write gate = coarse 4-role (Admin/Exec/PM/Finance), consistent with
  `projects_write`/`budget_versions_write`; Admin-only tightening deferred to the OD-PROC-6 config bridge.
- **B** — permissive `transition_project` legal map: win reachable from late pipeline (Quotation/Tender/
  Negotiation); free on-hand interconversion (Ongoing/On Hold/Close Out); `Loss Tender→Negotiation` and
  `Close Out→Ongoing` re-open allowed; `Internal Project` reachable only from Leads.
- **C** — win-capture (require `customer_contract_ref`+`contract_date`, stamp `decided_at=contract_date`)
  fires only on FIRST reach of `Won, Pending KoM` from a pipeline stage; on-hand re-entry doesn't re-stamp.
- **D** — `decided_at = contract_date::timestamptz` (midnight) on win; `= now()` on `Loss Tender`.
- Transition = `transition_project` security-definer RPC (ADR-0012 pattern; no new ADR). UI mounts on the
  live-backed `pages/Projects.tsx` (the mock `ProjectDetails` prototype stays out — separate decomposition issue).

## OD-UX — UX-naturalness program (LOCKED 2026-06-08, owner-decided)
From the IxD + IA audits (`review/ixd-master.md`, `review/ia-navigation.md`) → Wave-1 plan (`docs/plans/2026-06-08-ux-naturalness-wave1.md`) + ADR-0020.
### OD-UX-1 — Write-confirm policy SUPERSEDES "confirm before every write"
The UI-polish-round directive "confirm before every DB write" is **superseded**: confirm only **consequential/destructive** actions (Approve, Reject, Cancel, Mark-Paid, Mark-Lost, every delete/archive); **routine reversible** forward steps (procurement Advance, pipeline stage-advance) become **single-click + a toast**. (IxD SP-1; better serves the original intent — clear feedback — without a modal on every click.)
### OD-UX-2 — Lifecycle = ONE canonical record (Model B, ADR-0020)
One `projects` record; one `/projects/:id` detail page with a stage-adaptive lens (pipeline lens pre-win, delivery tabs once won); `/sales/:id` redirects. Pipeline and Projects = disjoint stage partitions. **Lost deals stay in the Pipeline** (kanban terminal "Lost" column + "Lost" filter), excluded only from the active Projects (delivery) list. Model A (separate `opportunities` table + convert-at-Won) deferred as the cleaner end-state.
### OD-UX-3 — Board pack = disabled "coming soon"
The no-op Board-pack CTA becomes a visibly-disabled "coming soon" affordance (no fake success); a real export lands with the Reports module.

## OD-W2 — UX-naturalness Wave 2 (RBAC view-gating + IxD) (LOCKED 2026-06-09, owner-decided)
Plan: `ux-naturalness-wave2 plan (2026-06-09, in git history)`. Enforces ADR-0016 (`can()` FE gating; RLS stays the authority).
### OD-W2-1 — Engineer procurement = own-scoped
Engineer sees `/procurement` scoped to their OWN requests and may "Raise request"; no approve/edit/manage on others' PRs (rbac-visibility §A/§E + the existing RLS scoping).
### OD-W2-2 — Engineer approval = OFF at the FE for now; configurable role-access DEFERRED to a future admin-settings / config engine (the OD-PROC-6 bridge)
`policy.ts` keeps denying Engineers any approve/return affordance (incl. manager-Engineers); ApprovalsQueue gating excludes Engineer. **The `transition_timesheet` RPC stays UNCHANGED** — it authorizes timesheet approve by `manager_id` (role-agnostic) + SoD (≠ own) + a null-manager Admin/Exec fallback, so a manager-Engineer's server capability is **dormant/unreachable via the UI**, NOT a hole (`manager_id` is admin-set only, SoD-gated, scoped to the actual report). This is the sanctioned ADR-0016 "FE stricter than RLS" pattern; **no RLS/RPC migration**. Re-enabling later = a one-line FE-policy/config change when the admin config engine ships. Owner intent: that engine will let an admin add/define roles + access; until then Engineer-approval is hard-off at the FE.
### OD-W2-3 — Finance pre-win `contract_value` = as-is (ratified)
Pre-win editing stays Admin/Exec/PM; Finance only at the won-SoD boundary. Flag-only, no build task.
### OD-W2-4 — Executive Tasks = via the project Tasks tab; no top-level `/tasks` console (ratified).
### OD-W2-5 — Dead/no-op affordances = honest-disabled / removed (OD-UX-3 precedent)
`/reports` = honest "coming soon" stub; the notification **bell is REMOVED** (no destination); the Sales **"Export" → disabled "arrives with Reports"**.

## OD-W3 — UX-naturalness Wave 3 task-flow decisions (LOCKED 2026-06-09, owner-decided; from the new IxD task-flow audits)
### OD-W3-1 — Timesheet **Submit auto-saves first** = BUILD (Wave 3)
Keep both Save + Submit buttons (per the owner's original Wave-1 ask), but **Submit no longer requires a prior Save click**: it saves any valid dirty rows, then submits, then the final confirm. Submit-readiness must read the edit buffer, not only persisted entries. The owner's originally-flagged timesheet flow; pairs with F5.
### OD-W3-2 — Procurement create = KEEP the two-step (no change)
"Raise request" stays modal (title/project/vendor) → Draft → detail page for line items. A Draft PR is a legitimate, editable, cancellable state; the cohesive-composer rework is not worth it.
### OD-W3-3 — Vendor-Invoice capture = CO-LOCATE with the transition = BUILD (Wave 3)
Entering the invoice details becomes part of the **Mark-Vendor-Invoiced** action (one step), mirroring the Mark-won inline contract-ref/date capture — evidence-with-state, no "invoiced before the invoice". Touches `ProcurementDetails.tsx`; pairs with N1.
### OD-W3-4 — Inline pipeline stage-change = KEEP / DEFER (no change)
No drag-and-drop / row-dropdown stage change on the board; the detail page (PipelineLens) stays the single place to advance a deal. DnD kanban is a sizeable build — revisit only if pipeline grooming becomes a real pain.

## Wave 5 — Approval Experience (OD-W5-*, locked 2026-06-09; plan `wave5-approval-experience plan (2026-06-09, in git history)`)
### OD-W5-1 — Approvals inbox = PROMOTE the existing `/approvals` route
One canonical role-aware inbox (NOT a new `/inbox`): lists everything awaiting the viewer's decision — procurement PRs (link to the decision screen) + timesheet weeks (embedded queue) — gated by `may('transition', entity)` (Engineer → no access; Finance → procurement; PM/Exec → both). UX-only; RLS is authority. Dashboard "Awaiting your approval" KPI-as-link routes here (N15). For timesheets, the later and more specific OD-TS-5 applies: a viewer of any role sees the timesheet section when they have eligible pending or correction records; Admin break-glass and Executive unmanaged fallback remain subject to separation of duties. The procurement and invoice gates are unchanged.
### OD-W5-2 — Approved stage = BOTH forward paths stay, skip-able (one VISUAL primary, both reachable)
The state machine already allows `Approved → Vendor Quoted` (quote-first) OR `Approved → Ordered` (skip-to-PO). Do NOT force one. Keep both actions; give ONE a visual `primary` and the other `outline` so no stage emits two blue primaries (resolves D7), but the user can choose either path as the situation needs (sole-source → straight to PO; competitive → quotes first). Supersedes the plan's "Request Vendor Quotes is THE primary" — it's the default emphasis, not the only path.
### OD-W5-3 — Bulk approve = BOTH timesheets AND procurement, but EVIDENCE-BASED
Bulk-approve for both queues, with one `ConfirmDialog` per batch + aggregate toast; SoD always skips rows the viewer can't approve. "Evidence-based" = a reviewer must be able to see the per-record evidence (timesheet per-project/day breakdown N11; PR line-items/quote/budget-impact) before bulk-approving — bulk is a convenience over reviewed rows, never blind. Supersedes the plan's "timesheets only in v1".
### OD-W5-4 — Budget-impact figure = COMMITTED basis (include open POs)
The decision-support panel's "spent/remaining" uses the existing **OD-BUDGET-2 committed basis** (`spent` = Σ procurement `total_value` in `Ordered..Paid`), already derived in SQL (`0009`). Label honestly as commitment-vs-budget. Over-budget = non-blocking advisory.
### OD-W5-5 — PO-commitment approval gate + cashflow = DEFERRED to their own feature track (NOT this IxD wave)
Owner insight: the **PO/commitment** approval is the business-critical gate (actual order commitment vs budget AND cashflow), more so than the request approval. But (a) a *server-enforced PO-commitment approval gate* (a distinct authority signs off the PO before it's placed) is a new state-machine state + RPC + ADR, and (b) **no cashflow / cash-position data exists** in the system at all. BOTH are new features, NOT IxD. Decision: ship Cluster-1 IxD now (make the PO decision evidence-rich with the budget/committed data we already have), and spin the PO-commitment-approval gate + a cash-position data domain into a **separate spec/ADR feature track** (see backlog "Deferred feature track"). Cluster-1 IxD must NOT change the procurement state machine / RPCs.

## Wave 5 — Cluster 2: Dashboard drill-through + finance-console (OD-W5-C2-*, Director-adopted 2026-06-10; plan `wave5-dashboard-console plan (2026-06-10, in git history)`)
Owner mandate "proceed until wave 5 & wave 4 completion" → Director adopts the design-architect's recommendations (all within the signed Wave-5 direction + the locked honest-dashboard rule):
### OD-W5-C2-A — "at-risk" = the existing `spent/budget ≥ 0.9` (one shared constant)
Reuse the canonical threshold already in `get_executive_dashboard`/BvACard/PMDashboard. No schedule/aging signal (would need a data domain that doesn't exist). Pin it as one shared constant consumed by the at-risk filter + PM risk-sort.

### DD-RISK-1 — at-risk population = active delivery set (Director, 2026-10-14, #986)
Count projects whose spend can still grow against budget: `Ongoing Project`, `Won, Pending KoM`, `On Hold`, and `Internal Project`; exclude `Close Out`. The Executive dashboard RPC aligns its membership with the existing frontend `ACTIVE_PROJECT_STATUSES` rule. The `>= 0.9` threshold and committed-spend budget basis remain unchanged, as do rankings and all other dashboard figures.
### OD-W5-C2-B — J4 finance-console = RESTRAINED reframe
Tabular-nums, right-aligned money, variance-first framing, existing tokens only — NOT a redesign (a bigger one risks DESIGN.md-banned chrome). No new DESIGN.md token.
### OD-W5-C2-C — N16 invoice-ready in BOTH places
A `Vendor Invoiced` segment/filter on the Procurement list (the destination) + a Finance "Ready to pay" dashboard table (the doorway → routes to the PR's Mark-as-Paid).
### OD-W5-C2-D — 4 KPI tiles stay PLAIN (honest-doorway rule)
Revenue-on-hand, Pipeline-forecast-margin, and the on-hand/contract-value tiles do NOT drill (no honest filtered destination exists — `/sales` has no margin lens). Only drill where a real filtered view exists. Fix the Exec "Total contract value" `vs` copy ("active+closed-out" → Ongoing-only).
### OD-W5-C2-E — N17 variance ranking = HONEST-LABELLED FE-resort NOW + backend RPC tracked
The `top_projects` RPC is `LIMIT 5 by contract_value`, so an FE variance re-sort only re-orders those 5 — the worst bleeder could be the 6th-largest and never fetched. Per the honest-dashboard rule we do NOT present it as "the most over-budget projects". Ship now: FE-resort the available set with an **honest label** ("Top contracts by variance" / scoped wording) so it's not misrepresented; track a backend `get_finance_budget_review()` (rank ALL projects by variance) as a follow-up feature. **Owner may override to fund the backend slice into this cluster** (flagged in the report + backlog).

## Wave 5 — Cluster 3: Project/record detail legibility (OD-W5-C3-*, Director-adopted 2026-06-10; plan `wave5-detail-legibility plan (2026-06-10, in git history)`)
Adopt the design-architect recommendations (within OD-W3-4 / OD-UX-1 / role-shaping):
### OD-W5-C3-A — D15 finance-chrome demotion = MOVE-BELOW (not hide), Engineer default tab = Tasks
For delivery-forward roles (Engineer) the header finance StatTiles + contract-value SoD row MOVE into an Overview "Financial summary" card (reachable + labelled, read-only lock — never DELETED, RLS-permitted data stays visible), the header leads with delivery meta, and the default tab is Tasks. Finance-forward roles (Admin·Exec·Finance·PM — PM owns the budget) keep the finance-forward header unchanged. FE-only on `realRole`; FE never shows less than RLS forbids, just reprioritizes.
### OD-W5-C3-B — N10 post-transition = INLINE affordance (not auto-navigate)
A persistent quiet "Back to Sales Pipeline" link in the Next-actions area + focus moved to the updated card (Advance/Lost) or the header h1 (Won → page becomes delivery layout); toast unchanged (OD-UX-1). Respects OD-W3-4 (the detail page stays the place to advance; a PM advancing wants to stay on the deal, not be yanked away).
### OD-W5-C3-C — D9 lifecycle = FULL-WORD labels + accessible name (not hover-only)
Stepper nodes show full words (Purchase Request / Vendor Quote / Purchase Order / Goods Receipt / Vendor Invoice / Paid); the mono acronym stays as the ref; `title`/`aria-label` per node. Pipeline "PQ" → "Pre-Qualification". Full word always visible (legible without hover).

## OD-W5-C6 — Cluster 6: D13 only; D11/D12 detail drawers DEFERRED (owner 2026-06-10)
Cluster 6 plan (`wave5-detail-drawers plan (2026-06-10, in git history)`) needed a NET-NEW quick-view Drawer primitive for D11/D12 (company/document detail + inline status). Owner chose: **skip the drawers, ship only D13, go straight to Wave 4 (mobile — the bigger flagged item).** D11/D12 (company + document quick-view drawer + inline status; the design-plan + the Drawer-primitive sketch are ready to pick up) are **deferred** to a later polish pass. **D13 DONE:** removed the dead disabled "Attach file (coming soon)" button on the Documents register (honest-affordance rule OD-W2-5) — the Storage deferral is signposted by the register subtitle copy, not a fake control. (The exec-dashboard Board-pack "coming soon" is a DIFFERENT, legitimate honest-disabled signpost with a future Reports route — unchanged.)

## Wave 4 — Mobile responsiveness (OD-W4-*, Director-adopted 2026-06-10; plan `wave4-mobile plan (2026-06-10, in git history)`)
The app was MORE mobile-ready than "desktop-only" implied (rail→drawer ≤920px, `.touch-target` ≥44px utility, StatTiles scroll-snap, LifecycleStepper/Funnel/kanban overflow-x, TimesheetGrid sticky-col all already shipped). The ONE structural gap = the shared `DataTable` has no stacked-card reflow. Adopt the design-architect recommendations (standard mobile patterns, low-risk):
### OD-W4-1 — Shell mobile nav = KEEP the DRAWER (not bottom-nav)
The grouped role-nav exceeds the 5-item bottom-nav ceiling; the rail→drawer at ≤920px already works. Harden it (focus-trap/Esc/close, safe-area) rather than replace.
### OD-W4-2 — Kanban mobile = scroll-snap + a sticky stage-progress indicator (not a stage-picker)
The Table view (now card-reflowed) is the dense single-column alternative.
### OD-W4-3 — Timesheet mobile = KEEP the 7-day matrix (horizontal-scroll + sticky project/Total columns), not a per-day list
Preserves the editable grid mental model; the sticky cols + scroll-fade make it usable at 375px.
### OD-W4-4 — Adopt `md` (768px) as the table→card reflow breakpoint, a DESIGN.md standard; keep TWO breakpoints (920px rail-collapse / 768px table-reflow)
The shared `DataTable` dual-renders: `<table hidden md:block>` + a `md:hidden` stacked-card list reusing the existing `Column.header/cell/rowLabel/rowMenu/state` API — zero consumer churn, desktop byte-unchanged (can't regress), every list inherits it. The only DESIGN.md addition is documenting the 768px reflow breakpoint (no new color/type/spacing token). Build + 375px rendered design-review per PR (not mockup-first — the owner steered straight to mobile; the rendered review catches reads-wrong). PR order: PR-1 DataTable→card + touch-target sweep (highest reach, lowest risk) → PR-2 shell hardening → PR-3 detail surfaces (tabs strip, header, kanban scroll-snap, timesheet/stepper hardening).

## OD-DEL — Delivery backbone: milestones + task grouping (LOCKED 2026-06-11)

Feature: spine 3 — delivery execution state on the canonical `/projects/:id` detail page
(ADR-0021). No new nav module.

### OD-DEL-1 — Location: canonical project detail, no new nav module
Delivery state lives entirely on the existing `/projects/:id` page (ADR-0021): a milestone
strip in the header area, milestone grouping on the Tasks tab, and delivery-% rollup chips on
the Projects list and dashboards. No standalone `/delivery` route or separate delivery module.
Every lifecycle stage can display milestones (a pre-win deal can be planned) — consistent with
ADR-0021's "tabs at every stage" rule.

### OD-DEL-2 — Milestones are free-form per project (no org-level taxonomy in MVP)
Milestones are created freely by the PM per project — there is no org-level template or
taxonomy. Forward seam: an org template (following the `pipeline_stage_config` pattern) may
later pre-fill per-project rows; because the per-project shape is identical either way, nothing
would need to be unwound. Owner chose simplicity over portfolio phase-comparability; overall
project-% stays comparable across projects regardless.

### OD-DEL-3 — Two-level hierarchy only: milestone → tasks (nullable milestone_id)
Milestones group tasks via a nullable `milestone_id` on `tasks`. Tasks without a `milestone_id`
are ungrouped. No sub-milestones, sub-tasks, or WBS nesting beyond this two-level structure.
Deeper nesting is deferred until a real customer need justifies it; it is additive (a
`parent_id` on tasks) with no rework required.

### OD-DEL-4 — Two-column progress: calculated + input (no override machinery)
Milestone progress is two columns, both always visible:
- **Calculated %** — read-only, derived from the milestone's tasks: `Done tasks / total tasks`
  (expressed as a %). Empty (null) when the milestone has no tasks.
- **Input %** — nullable, typed by the PM.
- **Effective %** = `input_pct` when non-null; else `calculated_pct`; else `0`.

Both columns render side by side so any divergence between the PM's figure and task-derived
progress is self-evident. Blanking the input field returns authority to the calculated value.
(Owner refined this from earlier "manual + hint" and "override-flag" variants discussed in the
same session.)

### OD-DEL-5 — Project delivery % = weight-weighted average of milestones' effective %
`delivery_pct = Σ(milestone.weight × milestone.effective_pct) / Σ(milestone.weight)`.
PM assigns weights; default = equal weights (each milestone's share = 1/N). Null milestones
with no effective % contribute 0. A project with no milestones has no delivery %. Budget-
value-weighted variant (weight = milestone budget allocation) is deferred to the cost-code
track.

**Worked example.** 3 milestones, weights 20/30/50, effective % 100/40/0:
`(20×100 + 30×40 + 50×0) / (20+30+50) = (2000+1200+0)/100 = 3200/100 = 32%`.

### OD-DEL-6 — No stage-gates in MVP
Milestones are ordered and dated but nothing blocks progression between them. No gate
enforcement: a later milestone may be marked in progress even if an earlier one is incomplete.
Revisit gate enforcement with the progress-billing track — payment milestones naturally demand
gated sign-off before a payment application can be raised.

### OD-DEL-7 — Write authorization: PM + Admin (milestone CRUD, input-%, weights)
Milestone create/edit/delete, input-% updates, and weight edits are gated to Project Manager
and Admin roles (`can()` UX + RLS authority per ADR-0016/0019 patterns). Engineers influence
the calculated % only through their own task statuses, governed by the existing
migration-0016 task-status RLS (no change). Finance and Executive are read-only on milestones
(no write affordance).

### OD-DEL-8 — O&M = spine 9, distinct from Delivery
Delivery is finite: it ends at handover/commissioning. O&M is a recurring post-handover
contract (maintenance schedules, SLAs, asset care). Conflating them would force the milestone
model to represent both a one-time project lifecycle and an ongoing maintenance cycle — two
incompatible time shapes. The handover gate is the explicit birth event of an O&M contract and
its installed-asset record. Spine 9 therefore has a hard dependency on spine 4 (recurring
billing) and spine 8 (asset registry) and is sequenced after them. Defined in
`docs/roadmap-spines.md` and `docs/glossary.md`.

---

## OD-ARCH-1 — REST-first reads; RPCs reserved for SoD + aggregation + atomic minting (owner-affirmed 2026-06-10)
(Re-recorded — an earlier commit of this was lost.) Owner asked "why not REST?" during Wave-5 C5 (after migration 0020 extended the `get_sales_pipeline` RPC). Confirmed principle (the app already follows it): data reads/writes go through **PostgREST `.from().select()`** via the repository/DAL seam (ADR-0017) — 17 DAL files, embedded joins, the portable/BE-swappable path. **`.rpc()` is reserved** for what REST can't/shouldn't do: (a) server-enforced **SoD / state machines** (`transition_*`, `set_project_contract_value`, `select_procurement_quote` — the authority must be a security function), (b) server-side **aggregation** (`get_executive_dashboard`, `get_sales_pipeline`, `get_win_rate`, `get_project_budget` — grouped rollups REST can't express in one call), (c) **atomic number-minting creates** (`create_procurement_receipt/invoice/quotation`). RPCs add Postgres coupling, justified only for these. **Owner chose to EXTEND the existing RPC** (Wave-5 C5 / migration 0020 added `last_update`+owner to `get_sales_pipeline`) for one-call/one-source cohesion rather than a second REST round-trip — accepting the modest coupling. Going forward: lean REST for simple per-row reads; extend/author an RPC only when the funnel/SoD already lives there.

---

## OD-DOC — Document file storage (grill-with-docs session, owner-locked 2026-06-12)

First issue of the KANNA gap-closing series (a competitor review, kept private). Grilled per the
new playbook §2 step-1b gate.

### OD-DOC-1 — Issue scope: infra + Documents tab only; procurement next; photos out
Issue #1 = Storage re-enable (local config + prod buckets) + private org-scoped bucket +
storage RLS + upload/preview/download on `project_documents` end-to-end. **Issue #2 =
procurement attachments** (quotation files + GR/VI) reusing the shared upload component —
sequenced immediately after #1 and **before S-curve/Gantt** (daily approver pain beats
visualization). **Site photos are explicitly OUT** — field capture/gallery is a different
domain concept (future field-reporting track), not a register entry.

### OD-DOC-2 — One file per document; Draft-only replacement
A document row carries at most one file. The file may be uploaded/replaced only while the
document is **Draft**. Once it leaves Draft (Issued+) the file is immutable — content changes
require a new revision (OD-DOC-3). Free file replacement on approved documents would gut the
approval workflow's meaning.

### OD-DOC-3 — Revisions via explicit "New revision" action; auto-Superseded through the link
Rev B is created *from* Rev A by an explicit **"New revision"** action (visible primary
affordance on Issued/Approved documents — NOT buried in an overflow menu; owner-specified to
reduce bypass risk). It copies code/title/category, bumps the revision mark, and stores an
explicit parent link. When the newer revision is Approved, the parent flips to a new terminal
status **`Superseded`** automatically — through the link only, never by code/title matching
(heuristic misfires corrupt the register; manual-bypass merely degrades to today's behavior).
Old revisions stay readable forever.

### OD-DOC-4 — File read access = register row access; category-gating deferred to Admin settings
Whoever can read the document row can download its file (org-scoped, all roles) — consistent
with the real security model (`can()` is UX; RLS is authority; finance-hiding for ICs is UX
chrome). **Deferred seam (owner-directed):** per-category access control lands with the
Admin-settings / RBAC-config-engine track (OD-PROC-6) — document categories become managed
entities there, each carrying a who-can-access rule. Until then: don't upload what the whole
org may not read (same rule as today's metadata).

### OD-DOC-5 — File constraints: 5 MB cap (bumpable), strict type allowlist
Cap is **5 MB for now** (testing) — implemented as a single bumpable knob (bucket limit + one
shared constant), not scattered literals. Allowlist: pdf · png/jpg/webp · docx/xlsx/pptx ·
dwg/dxf · csv/txt. **No zip, no executables** until a real user asks — every allowlist
exception is forever.

## OD-DATE — Date math via date-fns (graduation note, ADR-0030 Discover→Graduate→Cover; 2026-06-16)
date-fns vendored for date parsing/arithmetic (pinned exact, MIT) so no one hand-rolls
timezone-stable date parsing again.

### ENG-A2-1 — AssistantPanel dual-mode contract requires both-mode coverage (2026-06-30)

The AssistantPanel has two fundamentally different a11y modes (D-A2-1):
- **Desktop (≥1024px):** `role="complementary"`, NON-modal, no focus-trap, no scrim, background NOT inert.
- **Mobile (<1024px):** `role="dialog" aria-modal`, full focus-trap, scrim, background inert.

**Rule:** Both modes MUST have automated test coverage. jsdom's `matchMedia` default returns `true` for
all `min-width` queries, so standard tests only exercise the desktop branch. Any test file exercising
the mobile branch MUST stub `matchMedia` to return `false` (via `vi.stubGlobal`). Failing to cover
both modes means a regression in the focus-trap or background-inert logic would ship green.

**Canonical coverage file:** `src/components/panel/AssistantPanel.mobile.test.tsx` stubs mobile
viewport and asserts role/aria-modal, scrim click-close, #main inert on open, scroll-lock, axe.

**Graduated from:** design-review Discover finding, Blocker 10 (2026-06-30 A2 review).

---

### ENG-A2-2 — agent runtime getJwt must read session via ref, never a memo-captured value (2026-06-30)

Supabase silently refreshes access tokens every ~55 minutes via `onAuthStateChange`. If `getJwt` is
constructed inside a `useMemo([])` closure capturing the `session` React state value, it will return the
stale token from the first render for the entire session lifetime — every agent-chat POST after the first
token refresh gets a 401.

**Fix pattern (binding):** keep a `useRef` updated on every render:
```tsx
const sessionRef = useRef(session);
sessionRef.current = session; // runs every render, no dep-array lint issue
// inside useMemo:
getJwt: () => sessionRef.current?.access_token ?? ''
```

This is the standard React pattern for stable callbacks that need the latest state — same as
`runIdRef.current` in `useAssistantPanel.ts`. The `eslint-disable-next-line react-hooks/exhaustive-deps`
comment is not needed when using this pattern (the ref is stable).

**Canonical test:** `AgentRuntimeProvider.test.tsx` — the "stale JWT closure" test re-renders with a
new session object and asserts `getJwt()` returns the updated token.

**Graduated from:** design-review Discover finding, Blockers 3/7/8 (2026-06-30 A2 review).

---

### OD-DATE-1 — Date math uses date-fns (UTC-stable); never hand-roll T00:00:00Z parsing
All date parsing/arithmetic uses **date-fns** (`parseISO`), pinned exact (MIT). Two conventions,
both preserved: **UTC-midnight** — `parseISO('${iso}T00:00:00Z')` — for time-axis coordinates /
day-diffs (sCurve, ganttLayout); and **LOCAL-tz** — `parseISO('YYYY-MM-DD')` = local midnight —
for the calendar grid + xlsx cells (monthMatrix, `toWorkbookBuffer`). Do NOT hand-roll
`new Date(\`${iso}T00:00:00Z\`)` / manual `getUTC*` / `getFullYear` string-building. Two
intentional native exceptions stay (would need `date-fns-tz`, not worth a 2nd dep):
`formatDocNumber` (UTC parts) and `formatSCurveAxisDate` (Intl UTC formatter).

---

## OD-A3 — Agent write-actions (A3) design decisions (graduated from Discover pass, 2026-06-30)

### OD-A3-CHIP — Approval chip state MUST be keyed by `pendingId`, not a single global atom

**Decision (structural correctness):** `ChipStateMap = Record<string, ApprovalChipState>` replaces the former single `approvalChipState` atom in `useAssistantPanel`. Each chip looks up its own state by `pendingId`.

**Why:** A single global resets to `pending` when the second proposal arrives, which re-enables Approve/Deny on any earlier resolved chip — allowing the user to double-approve a write action or approve an action the agent has moved past. This is a UX correctness failure, not cosmetic. The per-`pendingId` map isolates each chip's lifecycle: once `approved` or `denied`, it stays resolved even as new proposals arrive.

**Enforced by:** `AssistantPanel.test.tsx` — "two sequential needs-approval events: first chip shows Approved after approval even when second chip is pending."

**Canonical implementation:** `src/hooks/useAssistantPanel.ts` exports `ChipStateMap`; threaded via `Transcript` → `TranscriptItem` → `ApprovalChip`. The active `pendingId` is tracked with a `useRef` so `approve()` / `deny()` update only the current chip.

**See also:** DESIGN.md §5 ApprovalChip — "Per-chip state keyed by pendingId" note.

---

## OD-A4 — Agent compose-view (A4) design decisions (graduated from Discover pass, 2026-06-30)

### OD-A4-SAVED-TOKEN — Blocker-6 success-text token rule extends to ArtifactSlot "Saved" label

**Decision:** Any future success-green text in the AssistantPanel or its child components MUST use
`text-[hsl(var(--success-text))]` (the AA-darkened `--success-text: 142 64% 28%` token), NEVER a raw
Tailwind literal such as `text-green-600`. This rule, already enforced on `ApprovalChip`'s "Approved ✓"
label (DESIGN.md §5 Blocker-6), extends to every success-state label in the panel — including
`ArtifactSlot`'s "Saved" label.

**Why:** `text-green-600` bypasses the token pipeline (different L value), fails AA contrast on tinted
fills, and breaks dark-mode. The `--success-text` token is explicitly designed for AA compliance.

**Enforced by:** `ArtifactSlot.test.tsx` — "Blocker-1 Saved label does NOT use raw text-green-600 class."

### OD-A4-CONTROL-HEIGHT — Blocker-9 control height rule applies to ArtifactSlot Save + Open-view controls

**Decision:** `ArtifactSlot`'s Save button and Open-view link chip MUST be `h-8` (32px), matching the
app-wide control height rule (DESIGN.md §5 Buttons "32px tall"). Using `py-1.5` or `py-1` alone yields
~28-30px and violates the rule. The `h-8` height class is authoritative; `py-0` prevents override.

**Why:** Parity with every other panel control (ApprovalChip Approve/Deny are `h-8`). Consistent target
size across the panel interaction surface.

**Enforced by:** `ArtifactSlot.test.tsx` — "Blocker-2 Save button has h-8 class" and "Blocker-2 Open-view
link chip has h-8 class."

### OD-A4-RETRY — Per-panel onRetry parity with I3 UserViewRenderer (FR-VR-038)

**Decision:** `ArtifactSlot` per-panel error states carry `onRetry` parity with the I3 `UserViewRenderer`
(FR-VR-038). A transient `executeCompiledQuery` failure (RLS hiccup, network blip) in a composed-view
panel MUST show a Retry button — composed-view panels are never a dead doorway. The per-panel retry
re-fires `executeCompiledQuery` for only that panel index and updates `panelStates[idx]`.

**Why:** The agent-assistant compose job (jtbd §81) and the view-render honest-states job (§82, "no dead
doorway") both demand recoverable error states. The artifact slot is the one place a freshly-composed live
view is most likely to be re-checked; it must not leave the user needing to burn another model call to
recover from a transient error.

**Enforced by:** `ArtifactSlot.test.tsx` — "Blocker-3 per-panel error state shows a Retry button that
re-fires the query."

### OD-A4-RENAME — CV-OD-002 "rename on Save" is a real affordance, not just rationale

**Decision:** `ArtifactSlot` exposes an editable name `<input>` pre-filled with `payload.title`
(the CV-OD-002-derived prompt-truncation title) before Save. The user MUST be able to edit the name
before committing. `save(name)` receives the edited string — never `payload.title` directly. Default
scope is `'private'` (CV-OD-005).

**Why:** CV-OD-002 rationale explicitly says "the user can rename on Save" as the honest fallback for
choosing prompt-truncation over a model-supplied title. Without an editable name field, a user composing
"Show me active projects by status" commits a view literally named that fragment, with no chance to
rename it before it lands in My Views. The inline input (option a from the Discover recommendation)
keeps the stay-in-panel mental model consistent with the I4 builder's name-before-save flow.

**Enforced by:** `ArtifactSlot.test.tsx` — "Blocker-4 ArtifactSlot renders an editable name input
pre-filled with payload.title" and "Blocker-4 Save calls create.mutateAsync with the EDITED name."

**Spec note:** FR-CV-018 ("save(name)") is fulfilled; this decision closes the CV-OD-002 honest-fallback
gap.

## OD-ATC-PENDING — Transcript pending-interaction UI (review-remediation round, 2026-07-04)

### OD-ATC-PENDING-BLUE — Pending-family blue rule: blue commits writes, question submit is neutral

**Decision (locked this round):** `--primary`/`bg-primary` in the pending-interaction family is reserved
for the write-COMMITTING action (`ApprovalChip`'s Approve). The free-text `QuestionChips` Submit button
does not commit a write — it uses the neutral/outline confirm idiom (same classes as Deny/option chips),
never `bg-primary`.

### OD-ATC-PENDING-DEFERRED — Noted for later: dual-input mental model + feedback-control affordance polish

**Noted, not built this round (F6/F7 deferred):** (a) the free-text question input and the main Composer
present two separate text-entry surfaces at once, a dual-input mental model worth revisiting; (b) the
FeedbackControl (thumbs) affordance could use a polish pass. Both are tracked here for a future round, not
in scope of the review-remediation items actually shipped (items 1-7).

## OD-ONB — Client onboarding tooling (GTM item 6, spec review 2026-07-04)

### OD-ONB-1 — Historical import carries a dual reference (`reference_number` + `import_key`), not a fictional `external_ref`

**Decision (locked this round):** the historical-import CSV contract's legacy/external identifier lands
in the record tables' **real** `reference_number` column (migrations 0035/0040/0041) — there is no
`external_ref` column anywhere in the schema, and none is added. The legacy number serves **two**
independent purposes, kept conceptually distinct: (1) it is stamped into `reference_number` so a human
or a future ERPNext adapter (ADR-0048) can reconcile the record against the source system it came from;
(2) when present, it is *also* the source material for that record's stable `import_key` (the
re-run-idempotency fingerprint from Deliverable 2). A case header has no `reference_number` column at
all (`procurements` carries only the system-minted `code`) — the case's `import_key` is derived from the
CSV's `case_ref` grouping column instead, never persisted as a reference number.

**Why:** the spec's first draft invented `external_ref` and mis-cited OD-PROC-3 ("Auto-generated
reference numbers" — the system-minted `PR-YYMMDD####` format) as its authority, which is the *opposite*
concept (system-assigned, not external/legacy). The real reconciliation need — letting a future ERPNext
adapter match a PMO record back to the legacy/source document it was imported from — is exactly the
seam ADR-0048 names for the ERPNext integration leg. Naming the real column and the real ADR keeps the
CSV contract implementable and keeps the idempotency key derivation (which also needs a stable source
field) honest about reusing the same input rather than inventing a second identity for it.

**Enforced by:** the `procurement_cases.csv` contract (record rows use `reference_number`, not
`external_ref`); FR-HIST-015 (ERPNext seam) cites ADR-0048, not OD-PROC-3; FR-IDEM-002's `import_key`
fallback chain documents `reference_number` as its preferred stable source.

## OD-SECTION-HEADER — Section-header molecule (ops-admin Discover round, 2026-07-06)

**Decision:** `/administration`'s Users/Credits/Usage/Features sections previously had inconsistent
header markup (Usage/Features had a parent-rendered bare `<h2>`; Credits rolled its own internal
`<h2>` + Grant-button row). Hoisted to one shared molecule, `SectionHeader`
(`pmo-portal/src/components/ui/SectionHeader.tsx`): an `<h2>` title + an optional trailing action
slot. Credits passes its "Grant credits" button into the action slot; Usage/Features pass none.

## OD-EAS-LABELS — External tier/domain display labels deferred to P1 (Discover finding M4, 2026-07-10)

**Noted, not built this round:** `IntegrationsView` renders the raw `externalTier`/`domain` slugs
(e.g. `reference`) verbatim — acceptable in P0 because the only populated data is the synthetic
`reference` domain from the reference adapter (ADR-0055 P0 scope). **P1 must add a display-label
mapping (title-cased human-readable names) for external tier + domain slugs at the view boundary**
before any real adapter (ClickUp/ERPNext/Odoo, ADR-0048) ships slugs like `erpnext`/`accounting` to
end users.

## OD-CUA — ClickUp adapter review fix-round (graduation notes, 2026-07-11)

Three durable rules graduated from the 4-reviewer battery on the ClickUp adapter P1 (branch
`feat/clickup-adapter-p1`). These are binding on future adapter/surface work, not one-off fixes.

### OD-CUA-PUSH-BREADTH — Pending-push state surfaces on EVERY write-origin view (FR-CUA-070)

**Decision (binding):** the per-task pending-push badge (`TaskPushBadge`, ADR-0056) MUST render on
every view whose control can ORIGINATE an externally-routed write — not only the Board. Today that is
the List status cell (a status `<select>`/pill that fires `updateStatus`) and the edit modal (whose
save fires `update`); both carry pending-push wiring in `useTaskMutations`. The Timeline view does NOT
originate a write (its `onActivateTask` opens the edit modal — already covered), so it carries no badge.

**Why:** a user who triggers a push from the List (or the edit modal) and then looks back at that row
must see the same `pushing → pushed | push-failed` feedback a Board user sees. Limiting the badge to
the Board left the most common surface (the List) without feedback — a real regression in the job
("tell me my write reached the external system"). `idle` renders nothing, so PMO-owned orgs and
non-pushing rows stay byte-for-byte (AC-CUA-061).

**Enforced by:** `TasksTab.pendingPush.listBreadth.test.tsx` (List row shows the badge when
`pendingPushByTask` carries a non-idle state; no badge when idle). The edit-modal surface + the
`update` mutation's pending-push wiring are covered by the existing `TasksTab.pendingPush.test.tsx`
shape. Every future write-origin control added to a task surface MUST thread `pendingPushByTask` +
render `TaskPushBadge`, or it regresses this rule.

### OD-CUA-VOCAB — Two-classifier vocabulary: one headline per event; network → external-unreachable

**Decision (binding):** there are exactly TWO error classifiers for task writes, selected by route:
- **PMO-owned writes** → `classifyMutationError` (Postgres/PostgREST codes: P0001/42501/23505/23503).
- **Externally-routed writes** → `classifyExternalError` (adapter codes: `external-unreachable` /
  `commit-rejected`; generic `Push failed`).

The toast and the push badge for an externally-routed write MUST classify through `classifyExternalError`
(the SAME vocabulary) so the two never disagree on one event ("one headline for one event"). And a
network failure — a `FunctionsFetchError` (DNS / connection refused; NO HTTP `Response` on
`.context`) — is classified `external-unreachable` with a GENERIC message, NEVER the raw fetch string
("name resolution failed", "Failed to send a request…").

**Why:** the raw fetch string is unreadable and alarming; surfacing it as the toast headline / badge
detail betrays that the system is leaking transport noise to the user. And a divergent toast vs badge
("Update failed" vs "external system unreachable — try again") for the SAME failed write is dishonest.
The shared vocabulary keeps one event → one human headline. The classification lives in
`dispatchClient.ts` (`classifyDispatchError`, pure + tested: known-code > network > http-no-code) and
`pendingPush.ts` (`classifyExternalError`, the friendly-copy map).

**Enforced by:** `dispatchClient.test.ts` (no-code network path → `external-unreachable` + generic msg;
raw fetch strings never surfaced; pure `classifyDispatchError` precedence) + `pendingPush.clickup.test.ts`
(shared vocabulary: structured + network `external-unreachable` render the same headline; raw strings
never headline).

### OD-CUA-AA — Tinted-status micro-text MUST use the AA-darkened label tokens (systemic)

**Decision (binding, systemic):** any status/badge TEXT that sits on a tinted fill (`bg-*-/10`-style)
at small sizes (≤ ~13px, or bold ≤ ~14px) MUST use the AA-darkened tinted-status LABEL tokens —
`hsl(var(--status-won-text))` for success, `hsl(var(--status-lost-text))` for destructive,
`hsl(var(--status-open-text))`/`--status-violet-text)` for their hues, `text-warning-foreground` for
amber, `text-muted-foreground` for grey — applied via inline `style={{ color: … }}` exactly as
`StatusPill` does (the canonical idiom). NEVER the raw `text-success` / `text-destructive` / `--success`
/ `--destructive` tokens at those sizes: those fail WCAG AA on tinted fills (e.g. the push-failed badge
was 4.17:1 — under the 4.5:1 bar for small bold text).

**Why:** the raw `--success`/`--destructive` tokens are tuned for DOT/icon saturation, not text-on-tint
legibility; their lightness fails AA once they become small text on a 10%-opacity fill of themselves.
The `--status-*-text` tokens are explicitly the AA-darkened variants (e.g. `--status-lost-text: 0 72%
44%`, `--status-won-text: 142 64% 27%`, ≥6:1 on the canvas in both themes). This is systemic because
EVERY tinted-status molecule (StatusPill, TaskPushBadge, future ones) shares the trap; the fix is "use
the same AA token idiom StatusPill established", not a one-off darken.

**Enforced by:** `StatusPill.test.tsx` (lost → `--status-lost-text`, won → `--status-won-text`, inline
style) + `TaskPushBadge.test.tsx` (push-failed → `--status-lost-text`, pushed → `--status-won-text`,
no raw `text-destructive`/`text-success`). The Layer-1 a11y/visual gate assertion was extended to cover
the badge. Any new tinted-status text MUST follow the same token or it regresses AA.

## OD-ENA — ERPNext adapter P2 final consolidated fix round (2026-07-13)

Four durable notes graduated from the final quality/spec/Discover fix round on the ERPNext adapter P2
(branch `feat/erpnext-adapter-p2`).

### OD-ENA-E2E-CLEANUP — The erpnext e2e cleanup deletes `external_domain_ownership`/`external_org_bindings`
rows for `tier='erpnext'` (ops note)

**Note (operational, not a code change):** the erpnext served-fn e2e suite's cleanup hook deletes its
own `external_domain_ownership` + `external_org_bindings` rows scoped to `external_tier = 'erpnext'`
after each run, on the SHARED local Docker DB (`docs/environments.md`'s parallel-agent hygiene). This
is correct for the suite's own fixtures, but it means a MANUAL flip fixture an engineer seeds by hand
(e.g. `setDomainOwnership`/a direct row insert for local exploratory testing) on `tier='erpnext'` gets
silently un-flipped the next time the e2e suite runs on the same DB. **Operational implication:** don't
rely on a hand-seeded erpnext flip surviving an e2e run on the shared stack — reseed it after, or use a
dedicated org id the e2e suite doesn't touch.

### OD-ENA-ITEMS-INSERT — `procurement_items` INSERT stays open on a flipped org BY DESIGN (Director ruling, 2026-07-13)

**Decision (binding):** while `procurement` is externally-owned, user-JWT `INSERT` on
`procurement_items` (the PR line-item table) is **NOT** RLS-denied, unlike the seven record tables'
native/mirrored fields (FR-ENA-170). This is intentional, not a gap: line items are **drafted PMO-side
before a PR is pushed** (the requester builds the item list authoring a Purchase Request in the PMO
UI — `item_code`/`qty`/`rate`/`schedule_date`), and only that drafted set is read at dispatch time to
build the ERP command body (FR-ENA-110's `{items:[...]}`). The **pushed** state is what the flip
protects: once a PR/RFQ/PO/etc. is dispatched, the money doctypes' own native/mirrored fields (§7) are
machine-written-only — `procurement_items` rows already used in a pushed command are not retroactively
locked, but the record tables that carry the ERP truth are. A blanket `procurement_items` INSERT deny
would break authoring entirely (no org could ever draft a new PR once flipped), so this is a deliberate
scope boundary, not an oversight.

**Why:** treating "flipped" as "every table under the `procurement` domain is machine-only" conflates
the draft-authoring surface with the ERP-truth surface. The spec's own model is: PMO owns
case-aggregate + draft state, ERP owns the seven money doctypes once submitted (FR-ENA-101).

### OD-ENA-CONTACTS-DEFERRED — Contacts inbound-adopt is NOT wired; companies-domain inbound mints companies only

**Noted, deferred:** the `companies` domain's inbound change-feed (webhook + sweep) mints/updates PMO
`companies` rows from ERPNext `Supplier`/`Customer` documents, but there is **no `contact` kind in the
feed registry** — an ERPNext `Contact` document arriving inbound is never adopted into PMO `contacts`.
This was the reason `_shared/erpnextMirrorDeps.ts` (a contacts-table-writer fork with zero production
consumers) existed and has now been removed (dead code, task FIX-4) rather than wired in. **Deferred
to a future issue:** contacts inbound-adopt needs its own doctype-registry entry + ambiguous-match
resolution (mirroring the companies pull-adopt path) — out of scope for this consolidated round.

### OD-ENA-CREDS-REDACT — M-4 RESOLVED

Credential-resolution failures now return a generic client-safe message and log only the specific configuration names server-side.

### OD-ENA-VAULT-SEAM — secret_ref resolution stays confined to credentials.ts (owner heads-up 2026-07-14)

**Binding coordination note:** the `secret_ref`/`webhook_secret_ref` backend will move from
function-secret env vars to **Vault** later (admin self-serve). All ref→secret derivation MUST stay
confined to `erpnext/credentials.ts` (`resolveErpCredentials(secretRef, getEnv)` — the getter is
injected at every call site) so the swap is a one-function change. Do not derive env names from a
ref anywhere else; the webhook's `webhook_secret_ref` lookup follows the same single-injected-getter
rule.

### OD-ENA-SHARED-BINDINGS — external_org_bindings is the shared per-org connection table (owner heads-up 2026-07-14)

`external_org_bindings` (migration 0096, `unique (org_id, external_tier)`, tier-generic columns:
site_url/secret_ref/webhook_secret_ref/version_major/config/activated_at) is the ONE per-org
external-connection table for ALL tiers. **ClickUp will adopt it** (post-#315: add a
`tier='clickup'` row; today P1 ClickUp uses env-based global creds + `external_project_bindings`
for containers only). New tiers add rows, never new tables.

---

## OD-INT — External-system admin-connect layer (LOCKED 2026-07-14)

The self-serve UI for connecting an external system (ClickUp P1, ERPNext P2/#315) to an org. The sync
engines already exist (`adapter-dispatch`/`clickup-webhook`/`clickup-sweep`; `erpnext-onboard`/`erpnext-
sweep`); this is the operator/admin **connection** layer on top. Full scope + phases + #315 alignment:
`clickup-admin-integration-flow plan (2026-07-13, in git history)`. Backlog: the "EXTERNAL-SYSTEM ADMIN-CONNECT"
section. Depends on ADR-0055 (external adapters), ADR-0016/0019 (can()+RLS/RPC authority), ADR-0057
(`verifyCallerJwt`). Sequenced **after #315 merges**.

### OD-INT-1 — Admin self-serve
Org **Admin** connects the integration from the app (not operator-only). Platform Operator retains the
existing service-role CLI path (`clickup-onboard`/`erpnext-onboard`) as the fallback/bulk path.

### OD-INT-2 — Personal token / API-key, v1
Credential entry is a **paste-a-token** flow: ClickUp **personal API token** (from a Workspace
owner/admin — user-scoped, sees the whole workspace) · ERPNext **`apiKey:apiSecret`** (Frappe token,
from a System Manager). ClickUp **OAuth** app is a later UX upgrade, explicitly out of v1.

### OD-INT-3 — Vault-backed `secret_ref` (the enabler for self-serve)
The secret backend for BOTH tiers is **Supabase Vault**, not function secrets. Admin enters the
credential once → a role-gated server endpoint calls `vault.create_secret(value, name)` → the DB stores
only a `secret_ref` (the Vault name) on the binding row; the value is **write-only, never returned**.
Rationale: function secrets (`supabase secrets set`) can only be set by an operator via CLI/dashboard —
Vault can be written from a role-gated app endpoint, which is what makes admin self-serve possible.
Precedent: mig `0082` (automation dispatch), `0094` (ClickUp sweep). Edge fns resolve the per-org
credential from Vault via `secret_ref` at request time (locked-down security-definer reader).

### OD-INT-4 — One tier-generic layer, not per-tier forks
Shared across tiers: **`external_org_bindings`** (#315's table: `org_id, external_tier, site URL,
secret_ref, webhook_secret_ref`) + Vault `secret_ref` + one Connect endpoint + one admin UI card.
Tier-specific (thin): credential shape, the validation call, and link granularity (ClickUp → **List**
per project · ERPNext → **Company/module** per org). **Alignment work:** (a) #315 swaps its credential
resolution from `Deno.env` → a Vault reader (contained — already behind the `credentials.ts` seam);
(b) ClickUp adopts `external_org_bindings` for the org connection (today it uses
`external_domain_ownership` + `external_project_bindings` + a single global `CLICKUP_API_TOKEN`).

**Forward-note (2026-07-16, architect + adversarial review — OD-INT-4 STANDS AS WRITTEN).** An
architecture pass proposed amending the granularity to add an *optional ERPNext **Project** per PMO
project*. The ADR basis is **accurate** — `docs/adr/0055-*.md:138-140` ownership map literally reads
`| Projects (header) | PMO, reference pushed down | ERP needs Project as accounting dimension |`, so a
per-project ERP reference **is** the ADR-endorsed direction. It is **deferred, not rejected** — it is
**premature**, because the prerequisites do not exist:
1. **The read-model cannot express it.** `erp_gl_entry_mirror` carries only ERP `project` (text);
   `erp_payment_ledger_mirror` has none; neither has a PMO `project_id`. `actualsSnapshot.ts` filters
   only `org_id`/`fiscalYear` → **project-scoped ERP actuals are structurally impossible today**, so the
   link would deliver nothing it exists for.
2. **No rename reconciliation.** ERPNext `Project.name` is a *renameable* Frappe PK; storing it as
   `external_container_id` rots the binding on rename, and no reconciliation exists anywhere.
3. **Nothing shipped needs it** — procurement stamps `company` (`bodies/materialRequest.ts`), not
   project; snapshots/aging are org-scoped. Charter is "minimal for 1 client".
**Phase-2 prerequisites before revisiting:** mirror tables gain a PMO `project_id` (or a join key) ·
snapshot refresh supports project scope · an ERP Project rename/archive reconciliation design.
`external_project_bindings` is already tier-generic, so adding it later costs no migration pain.

### OD-INT-5 — Sequenced after #315 merges
Build on the **merged** `external_org_bindings` foundation, not the unmerged/conflicting `#315` branch.
The in-flight #315 implementer agent is NOT handed this layer — it finishes ERPNext P2 sync hardening
and lands #315 as-is (operator-provisioned/function-secret is fine for that scope). It receives only
two coordination notes: keep the `credentials.ts` resolver seam clean (Vault swap comes later); confirm
`external_org_bindings` is the shared per-org connection table. The Director orchestrates this layer as
its own spec → eng-planner plan → PRs afterward (security-auditor mandatory on the token path).

### OD-SAR-GATES — PMO is the flexible layer; process gates are org-config, default permissive (owner ruling 2026-07-14)

**Binding product architecture:** the PMO caters to field reality; the ERP is strict. Chain/process
gating (require-SO-before-SI, require-BAST-before-SI, require-project-on-SI, procurement chain-entry
restrictions, …) is **org-level configuration** (`process_gates`), **default OFF/permissive**, flipped
ON only when an org's accounting demands it — and flipped back when an edge case becomes the norm.
Doctypes must be representable without their gate being mandatory. First shipped seam: P3a revenue
gates (inert, default-off). Fast-follow issue: SO + BAST (Indonesian services handover — DN-doctype vs
document+milestone-acceptance needs its own ruling). **P2 retrofit (backlog): flexible procurement
chain entry** (direct-to-PO, payment-first) under the same philosophy.

### OD-SAR-PMO-IS-THE-UI — the accountant's UI is PMO; ERPNext is the headless audit/ledger engine (owner ruling 2026-07-14)

Accountants work IN PMO (authoring, corrections — hence SI cancel/amend in-app); the ERPNext bench
exists for audit and as the ledger engine. **ERP-grade financial reporting belongs on the PMO
backlog** (a reporting track over the mirrored ledger/read-models), not in the Desk. Sharpens
ADR-0055 §product-frame and [[product-vision-operational-layer]]; every future money issue assumes
no user is ever required to open the ERPNext Desk.

### OD-SAR-DRAFT-SUBMIT — revenue SI create leaves a DRAFT; submit is the SoD-gated approver step (owner ruling 2026-07-15)

The signed-off SoD (approver≠author on SI submit, OD-SAR §14) is only real if create and submit are
SEPARATE actors. The initial build did **atomic create+submit** (spike "two-step insert→submit" →
docstatus 1 on create), which BYPASSED SoD at create (author submits their own invoice). **Binding
correction:** a revenue **Sales Invoice** create leaves an ERP **draft (docstatus 0)**; **submit** is
the separate, SoD-gated transition performed by a DIFFERENT approver (PM drafts → Finance approves +
submits). Procurement PI/PE stay atomic create+submit (no SoD there). Mirror status: 'Draft' after
create, 'Unpaid' after the approver submit. Surfaced by the post-Luna e2e re-run (sod-self-approval
403 on single-user create+submit). Implemented via a registry `submitOnCreate:false` for sales-invoice.
### OD-INT-6 — ERPNext Company is selected at the ORG level, not per project (owner-approved 2026-07-16)
**Supersedes plan tasks 3.3 + 3.5's ERPNext-in-the-project-modal.** ERPNext **Company** is a legal
entity — org-scoped by nature (OD-INT-4), and the shipped ERP code depends on it: `binding.ts`
activation resolves Company defaults from `external_org_bindings.config.company`,
`bodies/materialRequest.ts` sends `company: ctx.config.company`, and `ledgerFetch.ts` scopes every
ledger read by `company`. Therefore Company selection lives in the **org Integrations card** (the P2
connect surface), NOT the per-project card — the per-project ERPNext UI built in P3 was broken (empty
combobox, read the wrong table) *and* contradicted OD-INT-4, and was removed.
**Consequence — an explicit `connected-but-not-activated` state:** credential validated + stored, but
no Company yet ⇒ the binding is connected and **not activated**; ERP sync must not run. This is a
**runtime** gate (activation fails without Company), NOT a schema constraint — deliberately, so the
"connected, pick your Company" UX state remains representable. ⚑ Related hardening: if `config.company`
is ever absent at sweep time, `ledgerFetch` filters `['company','=',null]` and returns **zero rows
silently** — it must fail loud instead.

### OD-INT-8 — The cloud ClickUp workspace + local DB are TEST fixtures; do not spam the API (owner 2026-07-20)
Both the **cloud ClickUp workspace** (token: 1Password `clickup-api` / vault `AS` / field `credential`)
and the **local Supabase DB** are testing environments — shared, disposable-but-not-abusable.
- **Mocks are the default.** The fetch-mocked suites test behaviour; the live API is used ONLY to verify
  a *wire shape* or an end-to-end journey mocks cannot prove (the shapes are `PROVISIONAL` in-source —
  see `docs/spikes/2026-07-17-clickup-live-smoke.md`).
- **No polling / no spam.** Call ClickUp only for a verification whose result you are about to read. No
  polling loops, no warm-up calls, no repeat runs to watch output. Limit is **100 req/min per token**,
  shared with anything else on that token; `x-ratelimit-remaining` is in every response — respect it.
- **Always clean up in the same session.** Tasks, lists, and webhook registrations created for a test
  MUST be deleted afterwards; leave the workspace as found. If a run dies mid-way, the next session's
  first job is removing the orphans.
- **Never print the token.** Pipe it straight from `op-get.sh` into the consumer — never echo, never to
  a file, never in argv (visible in `ps`) or a URL. Reduce responses to key names/counts before printing
  so workspace content (task titles, emails) never reaches a transcript.
  `scripts/clickup-live-smoke.sh` is the worked example.
- **Local DB:** wrap every DB-touching command in `scripts/with-db-lock.sh` (one shared Docker Postgres;
  concurrent `db reset`/`test db`/e2e corrupt each other).

### OD-INT-7 — Project↔List linking is PROJECT-SCOPED to the owning PM (owner-approved 2026-07-16)
Applies to **ClickUp only** (ERPNext has no per-project link — OD-INT-4/OD-INT-6).
- **Org connect/disconnect** (the credential = the trust boundary): **Admin ∨ Operator** only. Unchanged.
- **Project↔List link/unlink**: **Admin ∨ platform Operator ∨ that project's `projects.project_manager_id`
  — and that PM's `profiles.status` must be `active`**. Routine project configuration belongs to the PM
  who owns the project; requiring an Admin per link makes Admin a bottleneck.
- **Project-scoped, NOT role-scoped.** "Any user with the Project Manager role" would let the PM of
  project A link project B — a cross-project hole. The server loads the project, requires
  `project.org_id = caller.org_id`, then applies the rule above. `project_manager_id` is **nullable**
  (`0001_init_schema.sql:76`) ⇒ when NULL, only Admin/Operator may link.
- ⚑ **`policy.ts` has NO project-scoped integration primitive.** `can('edit','project')` is an
  **org-wide** hint (DELIVERY roles), so the FE gate is necessarily looser than the server: a PM of a
  *different* project sees the control and is rejected **server-side** with 403. This is consistent with
  ADR-0016 (`can()` is UX-only; the server is the authority). Adding a project-scoped primitive is a
  possible later refinement, not a correctness requirement.

## OD-INT-9 — PMO task model gains description, priority, subtasks and archive (2026-07-20, owner)

**Decision.** Extend `public.tasks` with four nullable additions, in ONE migration:
`description text`, `priority` (new nullable enum `task_priority` = `Urgent|High|Normal|Low`),
`parent_task_id uuid null references tasks(id)` (a real subtask model, owner's call over
flatten-or-ignore), and `archived_at timestamptz null`.

**Why priority is a PMO enum, not ClickUp's raw 1–4.** ADR-0055 keeps PMO vendor-neutral and the
codebase already confines vendor vocabulary to `clickup/**` (FR-CUA-012); ERPNext needs the same
column. The PMO↔ClickUp priority map is a **fixed 4-value constant** in `clickup/mapping.ts`, not
per-List config — so it cannot rot the way the per-List status map did (see OD-INT-10).

**Subtask rollup rule (binding).** Only tasks with `parent_task_id is null` participate in milestone
counts, `delivery_pct`, the S-curve and Gantt bars. Subtasks render nested under their parent and do
not independently move any percentage. Without this rule a parent and its children double-count and
delivery reporting silently inflates.

**Archive is distinct from tombstone.** `archived_at` mirrors ClickUp archive (a reversible hide);
`tombstoned_at` stays for upstream deletes. This also lights up the `task.archive` permission that
`policy.ts:154-159` already declares but nothing implements.

**Applies to:** `description`/`priority`/`archived_at` sync bidirectionally; `parent_task_id` maps to
ClickUp `parent`. All four are optional in ClickUp (only `name` is required on create).

## OD-INT-10 — one shared status/member map builder; a binding must cover every PMO status (2026-07-20)

**Decision.** `external-link` and `clickup-onboard` MUST build binding config through a single shared
function. A binding whose `pmoToClickUp` does not cover **all four** PMO `task_status` values is
rejected at link time, not discovered at first push.

**Why.** The two link paths drifted: `external-link` shipped `statusMap: {}` while `toClickUpStatus`
throws on unmapped — every outbound write would have failed, and every inbound task would have landed
as `To Do`, corrupting `delivery_pct` / milestone % / S-curve. The map builder must key on ClickUp
status **`type`** (`open|custom|closed|done`), not name, and must map all four PMO statuses.
Evidence: `docs/spikes/2026-07-20-clickup-tasks-divergence.md` §2.1.

## OD-INT-11 — webhook ingress: verify → 200 → enqueue → re-GET (2026-07-20, verified live)

**Decision.** The ClickUp webhook payload is a **delta, not a task**. Ingress MUST: verify `X-Signature`
(HMAC-SHA256 over the **raw** body) → respond 200 immediately → enqueue `{event, task_id, team_id}` →
a worker re-`GET`s the task and applies it. Resolve the org/project binding from the **re-GET'd
`task.list.id`**, never from the payload (there is no `list_id` in it — the current adopt tier is
unreachable). Subscribe to `taskCreated`/`taskUpdated`/`taskDeleted` only; `taskStatusUpdated` is a
duplicate delivery of the same change.

**Why 200-first is mandatory:** ClickUp marks a webhook *Failing* if the endpoint errors **or takes
>7s**, retries 5× then **drops the event permanently**, and *Suspends* at 100 failures with **no
notification**. Verified envelope + fixtures:
`supabase/functions/_shared/testing/fixtures/clickup-webhook/`.

## OD-INT-12 — the agent's task-status action routes through adapter-dispatch (2026-07-20, owner)

**Decision.** `agent-chat`'s `update_task_status` must go through `adapter-dispatch` like every other
task write, rather than writing `tasks.status` directly under the caller's JWT.

**Why.** Under external ownership the column-pin trigger (`0093:97-139`) pins all roles to enhancement
columns, so the direct write raises a raw `42501` — the assistant would break exactly on the projects
with the most tasks. Routing keeps the capability and keeps ClickUp authoritative.

---

## OD-INT-13 — status map round 3: pmo-only outcomes with Blocked defaulting to pmo-only (2026-07-21, owner)

**Decision.** The strict pairwise-distinctness rule for PMO→ClickUp status mapping was reverted as
unshippable. ClickUp ships **three** statuses by default (`to do` / `in progress` / `complete`) — the
real probed workspace has exactly that — so the rule rejected it and would have forced customers to
restructure their ClickUp Space before linking, inverting ADR-0055 (the external system owns its
domain). Distinctness was not even sufficient: `Blocked → complete` passed while being semantically
wrong.

Every PMO status must still resolve to an explicit recorded outcome, but **"no ClickUp counterpart"**
is now a valid one:

```
{ kind: 'clickup', status } | { kind: 'pmo-only' }
```

- `pmo-only` statuses are never pushed outbound (the task's other fields still sync) and are never
  overwritten by an inbound sync.
- **`Blocked` defaults to `pmo-only`** when no distinct ClickUp status is available — it is a PMO
  management signal (escalation/dependency) with no equivalent in ClickUp's default vocabulary;
  collapsing it onto `In Progress` destroyed the state in both directions.
- A collapse is still permitted but only when **explicitly recorded**, never produced silently by
  auto-derivation. Where a collapse is recorded, inbound must not downgrade the more specific PMO
  status.
- Storage is `pmoOnlyStatuses?: string[]` on the existing binding `config` jsonb — optional, so
  bindings persisted before this change stay valid byte-for-byte. **No migration.**
- Validation keeps its teeth: a PMO status with no recorded resolution is still rejected at link time.
- Implemented on `fix/status-map-round3`. A named test asserts the real 3-status List links
  successfully with `Blocked` resolving `pmo-only`.

## OD-INT-14 — ClickUp sync targets SINGLE-ORG; per-org webhook secret is DEFERRED (2026-07-21, owner goal)

**Decision.** The ClickUp integration is completed for the app's **current single-tenant direction**
(CLAUDE.md: "single-tenant with a forward-compatible `org_id` seam"; ADR-0047: the multi-org RLS proof
is deferred "until two unrelated clients deliberately" exist).

**Consequences:**
- **Per-org webhook secret is NOT built.** `external_org_bindings.webhook_secret_ref` stays an unused
  column; `clickup-webhook` verifies with the global `CLICKUP_WEBHOOK_SECRET`. This is *correct* for
  single-org — a global secret is a real control when there is one org. It only becomes a gap at the
  multi-org boundary, which ADR-0047 defers. Building an org-in-URL callback + per-org secret now would
  be speculative work against a deferred direction. When the second client lands, this is the first
  thing the multi-org RLS-seam proof must close (recorded here so it is not forgotten).
- **The org-resolution paths added for the webhook worker (`team_id` → binding) already work per-org**,
  so nothing about single-org bakes in a rewrite — the seam stays forward-compatible.

**Remaining for this decision's scope:** the binding-map UI is read-only and does not yet expose or
allow override of per-status resolution (OD-INT-13). The integration-enablement spec also records the
remaining test-layer corrections for `AC-IEM-004` and `AC-IEM-007`, while per-org webhook secrets remain
deferred under this single-org decision.

---

## OD-CR-1..6 — RIS-parity + CRM-v2 candidate program (owner grill 2026-07-22)

Candidate program, **not scheduled**. Analysis: (a competitor review, kept private).
Full decision text (batches A–D + the resulting sequence) lives in the **CANDIDATE PROGRAM** section of
[`docs/backlog.md`](backlog.md) — indexed here so `OD-CR-*` resolves by id:

- **OD-CR-1** — order = S-effort quick wins (D3 weighted forecast · D4 win/loss · A2 rejection comments ·
  A3 bulk procurement approve) → Batch D CRM v2 as the main track → A/B remainder + C.
- **OD-CR-2** — D1 M365 capture v1 = **manual log-to-CRM** (user picks an email/meeting to log against a
  contact/deal). No background auto-sync in v1; model it so auto-sync ships later as a per-org opt-in flag.
- **OD-CR-3** — localization = **full id-ID in this program** (i18n framework + Bahasa + IDR first-class).
  Sequencing: the i18n seam + locale/currency formatting land **early**, translation content lands last.
- **OD-CR-4** — locale model = **per-org default language + per-user override** (Director default,
  revisable at the spec grill).
- **OD-CR-5** — currency = **single currency per org in v1, architected for multi-currency** (owner-revised
  2026-07-22): `currency` column on every money table (trigger-defaulted like `org_id`), formatting keyed
  off the record's currency never a global constant, rollups group-or-convert by currency. **The ERPNext
  adapter carries the same seam in v1:** every money doc written through (SI/PE/PO/PI/quotes) sets
  `currency` explicitly from the PMO record — never the ERPNext company default — and read-backs preserve
  the source doc's currency. v1 still pins org currency == ERPNext company currency at connect.
- **OD-CR-6** — parked set confirmed parked: in-house chat/video (Cicle turf, stays Big-track), field
  photos/forms (KANNA turf), offline/native mobile.

---

## OD-FORM-A11Y — Entity-form focus + rejected-save evidence (graduated from the 2026-07-28 Discover pass)

The rendered Discover pass (ADR-0030 step 6) over `EntityFormModal` — the shared primitive behind every
entity form — found two **WCAG Level A** defects and one product-copy defect. All three are pre-existing;
they shipped because no rendered pass had ever been run over these forms. Recorded here because there is
no `crud-components` spec in `docs/specs/` to own the new AC ids (the design doc is
`docs/design/crud-components.md`, which is not an AC register).

### OD-FORM-A11Y-1 — blur-surfaced errors must NEVER drive focus; only submit-surfaced ones do
`useEntityForm` surfaces a field error on **blur**. `EntityFormModal` moved focus to the first invalid
field whenever an error summary was present. The two composed into a keyboard trap (WCAG 2.1.2): Tab →
blur → error surfaces → summary appears → focus yanked back to the field you just left. On Contacts it was
**unescapable** — the next required field (`company_id`) trapped identically, so a keyboard-only user could
never reach Cancel or Save. **The intent (focus the first invalid field on SUBMIT) is correct and is
retained**; the rule is that only a submit-surfaced summary may move focus. Implemented as a submit
generation counter inside the modal (`submitSeq`), so no consumer has to opt in and no future form can
forget to.
Owning tests: `src/components/ui/__tests__/EntityFormModal.focus.test.tsx` (`AC-A11Y-FORM-001`) +
`e2e/AC-A11Y-FORM-002-form-keyboard-path.spec.ts` (`AC-A11Y-FORM-002`, the Contacts pair).

### OD-FORM-A11Y-2 — the error summary is a POST-SUBMIT verdict
Corollary, decided at the rendered check: "Fix 2 fields before saving" appeared on the first Tab-out,
before any save attempt, restating the same messages already shown inline on the fields. A summary is a
"you cannot save yet" verdict; before a save is attempted there is no verdict. The summary now renders only
after a submit attempt. **Inline field errors still appear on blur** — the pre-submit feedback is unchanged
and stays adjacent to the field it is about.

### OD-FORM-A11Y-3 — a mutation failure inside a dialog gets a PERSISTENT in-dialog error region
On a rejected save the only feedback was a toast ~700px away that self-dismissed after ~4s, after which the
modal was indistinguishable from a pristine form with data in it — a user who glanced away could not tell
whether the write landed. Worse, `document.activeElement` was left on `BODY` and Tab then walked *behind*
the dialog. Now: a persistent `role="alert"` region inside the dialog (headline + human detail + "Nothing
was saved — your entries are still here"), focus returned to that region (not to the submit button — that
risks an accidental re-submit on the next Enter), and the modal clears it when the user submits again.
**The toast is kept**: it is the app-wide convention for mutation failures on non-modal surfaces
(archive/delete), and the dialog region is additive — the persistent authority, not a replacement. The
duplication while both are on screen is accepted for now; unifying it is an app-wide call for the
design-architect, not a two-form change.
Owning tests: `EntityFormModal.focus.test.tsx` (`AC-ERR-001`) +
`e2e/AC-A11Y-MODAL-001-focus-containment.spec.ts` (`AC-A11Y-MODAL-001`, driven with an intercepted 403).

### OD-FORM-A11Y-4 — the background goes `inert` while a modal dialog is open (chosen over Tab re-entry)
`aria-modal="true"` is **advisory**: it does not remove the background from the tab order, and the modal's
own trap only wraps at the first/last focusable — so focus that starts *outside* the dialog escapes
entirely. Two fixes were available; `inert` on the app-shell root (`[data-app-shell="root"]`, set by
`AppShell`) was chosen over a Tab re-entry handler because it is the platform-native modal semantic and
fixes the whole class in one attribute — tab order, the a11y tree **and** pointer events — whereas a
re-entry handler only patches the keyboard symptom and leaves the background readable by a screen reader
and clickable by mouse. It is refcounted (stacked dialogs) and scoped to the shell root, so the toast host
and other body-level portals stay announceable. `aria-hidden` is deliberately NOT also applied: `inert`
already removes the subtree from the a11y tree, and doubling up is a known AT-confusion source.

### OD-FORM-A11Y-5 — raw Postgres text is not product copy (`AC-ERR-002`)
`classifyMutationError`'s `detail` was the verbatim backend message, so users read
`new row violates row-level security policy for table "companies"` — internal table names and RLS
mechanics. The families **Postgres writes itself** (42501 / 23505 / 23503) are now mapped to human
sentences. The families **we** write (P0001 `RAISE EXCEPTION`, `REQUEST_TIMEOUT`, `AppError`, `overrides`)
pass through unchanged — they are already human copy and replacing them would destroy the only specific
information the user has. The verbatim text is always returned as `rawDetail` and logged to the console in
DEV: diagnostics, never UI. Owning test: `src/lib/classifyMutationError.test.ts` (`AC-ERR-002`).

| AC id | Owning layer | File |
|---|---|---|
| `AC-A11Y-FORM-001` | Unit (Vitest/RTL) | `src/components/ui/__tests__/EntityFormModal.focus.test.tsx` |
| `AC-A11Y-FORM-002` | E2E (Playwright) | `e2e/AC-A11Y-FORM-002-form-keyboard-path.spec.ts` |
| `AC-ERR-001` | Unit (Vitest/RTL) | `src/components/ui/__tests__/EntityFormModal.focus.test.tsx` |
| `AC-A11Y-MODAL-001` | E2E (Playwright) | `e2e/AC-A11Y-MODAL-001-focus-containment.spec.ts` |
| `AC-ERR-002` | Unit (Vitest) | `src/lib/classifyMutationError.test.ts` |
## OD-CON-3 — the `/privacy` consent surface is THREE-STATE, not boolean (Discover-pass fix, 2026-07-28)

**Decision.** `hasAnalyticsOptedOut()`/the opt-out checkbox is not enough to answer "is this browser's
usage actually being sent" — a rendered Discover pass found the control could show **unchecked**
("sending") on a browser with Do Not Track set, directly beneath the sentence "We honour your
browser's Do Not Track setting," while the SDK-init guard (`doInit`, `client.ts`) had in fact never
called `posthog.init` at all. The checkbox was answering a different, narrower question than the one
next to it.

**The surface now resolves one of four states** (`getConsentState`, `client.ts`, exported via
`src/lib/analytics/index.ts`), in the SAME priority order the SDK-init guard itself checks, so the UI
can never show a state the guard disagrees with:
1. `disabled` — this deployment has no valid PostHog key / analytics off entirely. Nothing sends
   regardless of DNT or the stored preference.
2. `dnt` — the browser's Do Not Track signal is on. This OVERRIDES a not-yet-opted-out stored
   preference — nothing the user does in this browser turns analytics back on while DNT is set.
3. `opted-out` — the user explicitly opted out (and neither of the above already suppressed it).
4. `active` — analytics is genuinely running: enabled, no DNT, not opted out.

`disabled` and `dnt` render the checkbox checked (accurately reflecting "not sending") but
non-interactive (`aria-disabled`, `tabIndex=-1`) with copy explaining WHY — toggling in either state
would be a no-op against what's actually happening, and pretending otherwise would repeat the same
false-affordance class of bug. Only `opted-out`/`active` are interactive.

**Consequences:** any future consent-adjacent UI (a settings page, an admin view of a user's
tracking status, etc.) must call `getConsentState`, not `hasAnalyticsOptedOut()` alone, or it will
reintroduce the same "the box says one thing, the SDK does another" defect.

**Also fixed in the same pass (Discover, IMPORTANT-4/5/7):** the visible label sentence is now the
control's accessible name (`Checkbox`'s new `labelledBy` prop) and its click target — see the
Checkbox `labelledBy` note in `DESIGN.md` §Inputs/Fields; Inter is now self-hosted
(`public/fonts/`, `index.css` `@font-face`) so `/privacy` makes zero requests to Google Fonts,
closing the last uncontrolled third-party contact on the consent page itself (`AC-CON-012`); and
dark `--input` was raised 30%→42% L to clear WCAG 1.4.11's 3:1 non-text floor as a standalone
control boundary (`AC-A11Y-CHECKBOX-001`) — see `DESIGN.md`'s Accessibility posture section.

## OD-WO-1..3 · OD-LS-1 · OD-CR-13 — the commitment/work-order model and the RIS day-1 cut (owner grill, 2026-08-19)

Resolved the owner frontier of the route map (#459) and the RIS delivery map (#450): the sub-projects
ticket (#470), the launch-scope ticket (#453), and a narrowing of the reseller task (#464).

**[OD-WO-1] A project IS the client's commitment; contract is 1:1 with project; there is NO separate
Contract record.** The project row already carries `contract_value`, `customer_contract_ref` and
`contract_date` — enrich it rather than building a second entity that shadows it. This supersedes the
open half of #471 ("is a contract 1:1 with a project, or does one contract carry several projects?"):
it is 1:1, without exception in this business. The SoD-gated setter on `contract_value` stays where it
is; no data migration is required, which is the point.

**[OD-WO-2] A Work Order is a REVENUE-side scope grant — the client's PO for a scoped activity within
the committed project value.** It is not procurement. The commitment is a ceiling and work orders draw
down against it; **maximising that drawdown is a core part of the PM's job**, so
`sum(work_orders) / project.contract_value` is a first-class number the app must show, not a report
someone assembles. Consequences: the existing procurement/cost surface is untouched; billing hangs off
the work order, not off the project directly; the "drawdown and utilisation" question in #471 resolves
to work-order totals rather than to an ERP read-back.

**[OD-WO-3] Sub-projects / multi-package project structure is PARKED, not killed — revisit trigger is
RIS being live.** Flat projects plus the commitment/work-order model above express what a package needs
without a hierarchy, and a project tree would cost us in every query, RLS policy and rollup permanently.
Recorded in the route map's *Not yet specified* with the trigger, so it stops resurfacing unresolved as
it has since June.

**[OD-LS-1] RIS day-1 cut = the locked sequence and nothing added silently.** The quick wins
(D3 weighted forecast · D4 win/loss · A2 rejection comments · A3 bulk procurement approve) run alongside
but are **not go-live gates** — they ship if they land before the Bahasa pass and go-live does not wait.
**No committed go-live date exists**; go-live is gated on the sequence completing, per the owner's
standing acceptance of a later date for a better product. Beyond meetings and Indonesian, the client
named nothing else as day-one.

**[OD-CR-13] The sequence is amended to carry Work Order before go-live**, positioned after the meeting
module:

> i18n + currency seam (#468) → first-class tasks (#462) → meeting module (#463) → **work orders (#471)**
> → Bahasa translation pass → RIS go-live

Rationale: the PM manages by the drawdown number, so shipping without work orders means RIS tracks their
core metric in Excel beside the app. Landing it before the translation pass also means it is translated
once rather than twice. This is the largest slip in the sequence to date and was taken as an explicit
owner call.

**Reseller arm (#464) narrowed, not resolved.** The partner conversation is scheduled without a date and
nothing waits on it. Of everything that ticket asks, **only "what do they need in order to demo" can
create product scope** (a self-driven sandbox org, Indonesian sample data); commission shape, who
invoices, collateral and what would make them decline are commercial and gate no build. Support already
sits with us. Pricing (#466) stays blocked on it.

## OD-SEED-1..3 · OD-ERP-1..2 — RIS seeding, and ERPNext as an immediate follow (owner grill, 2026-08-19)

Second half of the same grill. Resolved the RIS data ticket (#455) and surfaced an unclaimed delivery
dependency plus a gap in the integration architecture.

**[OD-SEED-1] Source is spreadsheets only.** Everything RIS runs on today is Excel. The earlier
ERPNext-based portal never went live and is not treated as an authoritative source.

**[OD-SEED-2] Path is the shipped import wizard (ADR-0027), self-service — not one-time scripts.** It is
generic over a per-entity `ImportDescriptor`: xlsx in, columns auto-mapped, every row validated
client-side with zero writes, one explicit confirm, rows created through the entity's real create
repository so RLS stamps `org_id` and the role gate holds. Companies, Contacts, Projects and Procurement
already ship live Import buttons; **budgets are the one day-1 dataset with no descriptor** (#473). Scripts
only where an entity has no create path. **One named owner at RIS** prepares every sheet — split
ownership across departments is how a migration stalls.

**[OD-SEED-3] Scope is from January 2025, and money history lands in ERPNext, not PMO.** RIS has been
active only since 2025 at low transaction volume, so January 2025 captures everything since they
digitized. Invoices, payments and purchases go into **ERPNext** (the system of record) via its **native
Data Import**, never through our adapter and never into PMO. PMO surfaces them through the adapter
read-models that already ship (AR aging, actuals). This reconciles the owner's full-history requirement
with the rule that nothing writes governed money records around PMO's SoD and outbox path: the history is
complete, and no record bypasses anything. All transaction types, not a subset — at this volume,
selecting which kinds to bring costs more deliberation than bringing everything.

**[OD-ERP-1] ERPNext is NOT a go-live gate. RIS goes live on PMO standalone; ERPNext follows
immediately, with a two-way historical sync.** ADR-0055 already provides that PMO runs fully standalone
with every domain PMO-owned, so this is a supported topology rather than a compromise. The day-1 sequence
was already carrying i18n, tasks, meetings, work orders and a translation pass; adding a second system's
provisioning and a historical load to it would put the go-live out of reach.

**[OD-ERP-2] We self-host ERPNext for RIS, alongside their PMO deployment.** Not the distribution partner
(despite ERPNext hosting being their business), not RIS. Today no hosted ERPNext exists anywhere — only
the local Docker dev bed (`docs/environments.md` §ERPNext v15 dev bed). Provisioning, company setup,
credentials and the historical load are charted in #474. *(Fact superseded 2026-09-02: `DD-OPS-10` — a v16 test instance now exists; the ruling itself stands.)*

**[OD-ERP-3] ERPNext is not user-facing for RIS (owner, 2026-10-07).** No RIS user — accountant
included — logs in to ERPNext; every workflow, accounting and audit included, runs in PMO. ERPNext is the
headless ledger only. Sharpens `OD-SAR-PMO-IS-THE-UI` (which still allowed the Desk for audit): a need an
ERPNext screen would meet is a **PMO gap**, filed as a PMO issue — never answered with an ERPNext login.
ERPNext setup and data fixes are operator work (us), not RIS's.

**[OD-ERP-4] What `OD-ERP-3` adds to PMO, and when (owner, 2026-10-07).** Go-live: vendor withholding (#876)
and the e-Faktur number/date on invoices and bills (#893). First month-end (≈ early November): manual journal
entries with maker ≠ approver, **built first** (#895) → bank book + reconciliation (#896), financial statements
with the audit pack folded in (#897), tax registers (#898). Year-end: fixed-asset register (#899), year-end close
with period lock and foreign-currency revaluation (#900). Map: "Month-end and year-end close in PMO when the ERP
is headless" (#894). ERP setup (items, tax templates, accounts, asset categories, custom fields) stays operator
work, not a PMO gap.

**[DD-NAR-1..17] PMO-native customer invoicing when no ERP owns revenue (#784, Director 2026-10-07).** Recorded in
full in `docs/specs/no-erp-revenue.spec.md` §3: PMO owns revenue when no ERP row says otherwise; same tables with a
`pmo_native` marker written only by four RPCs; no new status (Partly paid is display); Paid stamped from a recomputed
balance; approver ≠ author, role + membership read at approval time; Admin/Finance only (DD-NAR-15, owner ruling);
project required, tax from the project; corrections by cancelling; at connect the `OD-XING-1` flip applies (PMO rows
frozen, never pushed); at connect each open PMO invoice is stamped with the amount carried into the ERP opening entry
(DD-NAR-16); a receipt may be short or over — over marks Paid and records `overpaid_amount` (DD-NAR-17). Owner
rulings: OD-NAR-1. ADR-0055 addendum 2026-10-07 makes §5A defer to `OD-XING-1`.

**[DD-EFK-1] e-Faktur number and date are PMO-owned facts (Director, 2026-10-07).** Store these values only
on the PMO sales-invoice and vendor-bill rows; never push them to ERPNext. ERPNext is headless for client users
(OD-ERP-3), the reference is not a ledger fact and is usually assigned after invoice issuance, and changing a
submitted ERP document would require `commitAmend`'s cancel-and-amend path — re-issuing an invoice just to attach
a reference is wrong. The tax registers in #898 read the values from PMO. This excludes ERP custom fields, ERP
mappings, onboarding changes, and outbox commands for e-Faktur; the ERP mirror writers (outbound read-model and
inbound feed) never overwrite or null the two columns. Admin/Finance set them through one setter RPC per table,
at any status except cancelled.

**[DD-EFK-2] e-Faktur number and date: both or neither (Director, 2026-10-07).** A number without its date
falls out of the monthly VAT register (#898 groups by the e-Faktur date), and a date without its number names no
tax invoice. So a save carrying only one of the two is refused — inline in the e-Faktur dialog, by both setter
RPCs (SQLSTATE 23514, DETAIL `efaktur-incomplete`), and by a table CHECK on `sales_invoices` and
`procurement_invoices` so no other writer can split the pair. Clearing both stays valid (a non-VAT document).

**[DD-PDF-1..11] The client invoice PDF is the ERP's own print, proxied on demand (#912, Director 2026-10-07).**
Recorded in full in `docs/specs/invoice-pdf.spec.md` and ADR-0083: Admin/Finance only; submitted invoices only (PMO
row AND the ERP's live status); document name from the machine-written link table, doctype fixed in code; the ERP's
default print format; nothing stored in PMO; fixed error messages, never ERP text; no migration.


**⚑ Consequence — an architecture gap, not just plumbing (#475).** Between go-live and ERPNext landing,
PMO is the only system and writes real projects, budgets, invoices and payments. At connect, the domains
ERPNext natively owns flip from PMO-owned to externally-owned — but the PMO rows already there are the
*only* copy, so they cannot simply become a read-model. **ADR-0055 has no account of a client crossing
between standalone and connected while live**, which is precisely what RIS will do and what any standalone
client adopting an ERP later would do. The part that binds *before* go-live: if PMO records must
eventually push into ERPNext, they must already carry whatever ERPNext will require — customer
references, tax fields, account codes, naming series, currency. Discovering a missing required field
after months of live client data is expensive and possibly unrecoverable. **The transition is designed
before go-live and built after.**

## DD-I18N-1..6 — the locale and formatting seam, fully specified (Director, 2026-08-19)

Resolves the wayfinder ticket [Locale and formatting seam](https://github.com/ariefsaid/PMO/issues/468),
first in milestone 1's build sequence. These are **`DD-`**: library choice, schema shape, migration order
and test strategy are Director calls inside the owner-settled frame (`OD-CR-3`/`OD-CR-4`/`OD-CR-5` and the
2026-08-18 ruling that Bahasa is a market precondition). Revisable by the owner at any time.

Every ruling below is grounded in a count taken from the tree — and **two of the counts changed the
answer**, which is the reason to write them down: `parseMoneyInput` has **6 call sites in 5 files**, while
**~45 sites in ~28 files** format numbers or dates with a hardcoded locale outside `src/lib/format.ts`,
and **48 unit test files plus 11 e2e specs** assert `$`-prefixed en-US output today. The display side is
the big job, not the parser.

**[DD-I18N-1] react-i18next, for message strings ONLY. `Intl` keeps money, dates and numbers.**
No `i18next-icu`, no formatting plugins — `src/lib/format.ts` stays the single formatting source and **the
money path acquires no plugin dependency**. Pluralization via `Intl.PluralRules`, and it barely matters:
Bahasa has no grammatical plural, so the two English forms are the whole requirement.
*Rejected `Intl` + a hand-rolled catalogue* (~40 lines, and the right call at 100 strings): at ~800–1200
strings across 197 `.tsx` files handed to an outside translator, key extraction, a missing-key report and a
fallback policy are the actual work, and `i18next-parser` supplies them as a CI gate. *Rejected Lingui*
despite a smaller runtime and source-text-as-key macros — it needs a babel/swc macro inside the Vite build,
a version-coupling risk against Vite 8 / React 19 that buys nothing a convention cannot. **The bundle
argument does not survive the dependency list:** this PWA already ships recharts and posthog eagerly and
lazy-loads exceljs, so a ~15kB gz runtime is noise. Bundle was the wrong axis; tooling was the right one.

**[DD-I18N-2] Preferences are columns, and NULL means inherit.** `organizations`:
`default_locale text not null default 'en'` · `default_number_locale text` (NULL = derive from language) ·
`default_timezone text not null default 'Asia/Jakarta'`. `profiles`: `locale` · `number_locale` ·
`timezone`, **all nullable**. A preferences table buys a join, an RLS policy and a row-exists branch for
three fixed 1:1 values. The nullability answers "reset to org default" vs "happens to match it": reset
writes NULL, an explicit choice writes the value — so a user who picks English while the org is English
**stays** English when the org flips to `id`, which is the entire point of an override and which a
copy-the-default-down-at-insert design silently breaks. **Binding on the build:** resolution lives in one
`resolveLocale(profile, org)` helper, never as scattered `?? org.x` at call sites.

**[DD-I18N-3] The masked money input replaces every money field in ONE pass**, and `parseMoneyInput`
becomes locale-aware in the same commit. Six call sites (`ProjectFormModal`, `BudgetProjection`,
`ProjectBudget`, `VendorQuotesTab`, `LineItemsSection`) — the "large diff" premise was wrong, so the trade
never arises. **Guard-rail:** a masked field makes it tempting to let the component hold the number and
drop the parse. Do not. `parseMoneyInput` stays the single parse behind both validation and persistence
(the Wave 3 invariant documented in the helper); the component owns display grouping, the parse stays the
boundary. `pages/project-detail/ProjectDetailHeader.tsx:67` already hand-rolls grouping via
`toLocaleString('en-US')` — extract that, don't rewrite it.

**[DD-I18N-4] Exports need no change, and that is the ruling.** `src/lib/export/toWorkbookBuffer.ts`
already writes **typed cells** — real numbers with `numFmt '#,##0.##'`, real dates with `'yyyy-mm-dd'`.
Excel format codes are locale-independent in the file and rendered in the **reader's** locale, so one
identical file shows `1.234.567` to an Indonesian recipient and `1,234,567` to an American. No punctuation
is stored, so there is no punctuation decision to get wrong. **CSV is neutral always** (`.` decimal, no
grouping, ISO dates) — a locale-formatted CSV is exactly the thousandfold corruption this work exists to
prevent, since Indonesian `1.234` parsed as en-US is `1.234` with no error raised. API payloads, logs and
filenames stay ISO 8601 and raw numbers; screen and print are the only locale-formatted surfaces.
**Standing prohibition:** no export value passes through `formatCurrency`, `formatDate` or `t()`.

**[DD-I18N-5] Catalogues are JSON in the repo; a missing key renders English and fails CI.**
Feature-namespaced keys at `public/locales/{en,id}/<ns>.json`, generated by `i18next-parser`. **No TMS** —
Crowdin/Lokalise for two languages is a subscription and an integration in place of editing a JSON file;
revisit at language three. A missing key renders **the English source string** — never the raw key, never
a visible marker, because a client must not be shown `project.header.title`. And a missing key **fails
CI** via the parser's completeness check. Those two only work as a pair: the forgiving runtime is
affordable *because* the gate makes gaps unshippable. Who translates is resourcing, not product, and does
not gate the seam — it ships with `en` complete and `id` partial.

**[DD-I18N-6] The proof.** (1) Round-trip per locale over a value table, including the named live risk —
`'1.234'` is **1234** under `id-ID` and **1.234** under `en-US`: one string, two correct answers, a factor
of a thousand apart. (2) A **mutation check** on the money path (mandatory): break the separator handling
and the money tests must go red. (3) Catalogue completeness as a CI gate — missing *and* orphaned keys.
(4) One curated Playwright journey: switch language, assert money and a date in Indonesian convention.
(5) An export guard asserting a *number* reaches `cell.value`.
**⚑ The largest risk in the build:** the 48 unit files and 11 e2e specs asserting en-US output must each
pin an **explicit** locale, not inherit the runner's or the browser's. Left implicit they either go red for
the wrong reason or — worse — stay green while proving nothing, because the runner happens to default to
`en-US` here and in CI. That is a suite certifying a locale nobody chose. Not optional cleanup.

**Graduated build work:** the ~45 hardcoded-locale display sites are a separate, mechanical issue
([#477](https://github.com/ariefsaid/PMO/issues/477)) — folded into the seam's diff they make a change
that touches the money parser unreviewable. Shape 3 of that sweep (bare `toLocaleDateString()`) is already
a latent bug independent of i18n: two users in one org see different date formats today.

## DD-XING-1..6 — the standalone → connected crossing is Posture B, not a flip-and-backfill (Director, 2026-08-19)

Resolves the wayfinder ticket [Standalone → connected](https://github.com/ariefsaid/PMO/issues/475).
RIS goes live on PMO standalone with ERPNext as an immediate follow (`OD-ERP-1`/`OD-ERP-2`), so PMO is
the only system for a period, writing real projects, budgets, invoices and payments. **`DD-`** —
revisable by the owner at any time.

**Two premise corrections first.** ADR-0055 is *not* unaware of the crossing: its Consequences say
*"Flipping a domain to externally-owned for an existing client requires a backfill/promote runbook
(push existing Supabase rows into the external system, then flip ownership)"* and call the flip *"a
per-domain, reversible flip."* The gap is **named but undesigned** — and the named answer is *the more
expensive of the two now available*, because it was written before ADR-0059 existed, when Posture A was
the only posture. ADR-0059 §7 also already amended ADR-0055 §5's ownership map once (adding a posture
column), which is why the crossing rule belongs in that same table.

**[DD-XING-1] For a client crossing while live, the process domains do not flip — they take ADR-0059
Posture B (PMO-SoT + external side-mirror).** ADR-0059 §2's rule sorts them unchanged: Posture B iff PMO
owns a process whose outcome the external system must record. Procurement chain, sales invoices,
payments, timesheets and budgets are **B** (PMO ran the SoD, approvals and outbox). Party master
(Companies/Contacts) is **A with adopt** — ADR-0059 §5 explicitly exempts reference/master data, and the
party-adopt path ships. Accounting/GL is **A natively**; PMO never held it, so nothing crosses.
Three properties make this right rather than merely cheap: (a) Posture B leaves PMO tables *"unflipped,
user-writable, untouched"*, so the opening problem — records that cannot become a read-model because
they are the only copy — **stops existing** instead of being worked around; (b) invariant 7 makes the
crossing reversible by `drop table <side_mirror>` with zero PMO data loss, so a disconnecting client
keeps working; (c) **no new ownership state machine is needed** — `external_domain_ownership` (`0087`)
is stateless (presence = owned, no "crossing in progress"), and a Posture-B domain gets no row at all
(`0137`: *"POSTURE B — PMO IS SoT. There is deliberately NO RLS FLIP here."*). Under Posture A that
stateless switch would have needed an intermediate state to hold a half-finished backfill.
⚑ **Reversibility is a Posture-B property only.** A Posture-A reversal *"leaves PMO holding stale
ex-read-model rows"*, so ADR-0055's unqualified "reversible" overstates Posture A and gets corrected.

**[DD-XING-2] The epoch boundary — one date reconciles "never adopt" with showing pre-go-live history.**
Posture B invariant 5 forbids adopting an inbound external document with no `external_refs` mapping
(adoption *"would mint a PMO record that never passed PMO's process"*), yet RIS's January-2025 history
loads natively into ERPNext (`OD-SEED-3`) and must be visible in PMO. A domain therefore holds **two
record classes**, split by whether PMO's process ever ran: **before the org's PMO go-live**, history is a
Posture-A **read-only read-model** — surfaced through the shipped snapshot read-models, never adopted,
never editable in PMO; **from go-live onward**, records are PMO-SoT, Posture B, side-mirrored. Invariant
5 stands unweakened: nothing pre-epoch is *adopted*, it is *read*. One nullable
`organizations.pmo_epoch_at` carries it — the only genuinely new concept the crossing needs.

⛔ **[DD-XING-3] SUPERSEDED 2026-08-21 by `OD-XING-1`** — falsified by #523; the mechanism it describes does not exist and is deliberately disabled. Read `OD-XING-1` instead.

**[DD-XING-3] The catch-up is the ordinary Posture-B push run over records with no side-mirror row. No
backfill machinery, no second implementation of the money path.** It is safely re-runnable **by
construction**: an ADR-0059 §4 key is *derived, not minted* (`'<prefix>:' || <pmo_record_id> || ':' ||
<state_stamp>`), so a re-run derives the same key, the outbox single-use constraint (`0134`) rejects the
duplicate, and no invoice is written twice. `external_refs` needs nothing new —
`unique (org_id, domain, pmo_record_id)` already carries the linkage, and `0093` added the
reverse-direction constraint for adopt-mode dedupe.
⚑ **CORRECTION 2026-08-20 — the headline example below is STALE and was already fixed.**
`budget_versions.activated_at` **exists**: `0139_budget_version_activated_at.sql:55` adds it and
`:98` sets it on activation, owner-ratified 2026-07-20. So OQ-BUD-2's specific instance is closed;
what remains is the *general* audit of every Posture-B kind's stamp, which still stands. Both #479
and this record asserted the column was missing — found by an investigation agent asked to falsify
premises rather than implement them. The lesson is the same one that keeps recurring: **a claim about
the tree, written once, does not stay true.**

**⛔ Prerequisite, not optional: audit every Posture-B kind's state stamp before any crossing**
([#479](https://github.com/ariefsaid/PMO/issues/479)). `0137` documents a live failure of exactly this
(OQ-BUD-2): `budget_versions` has no `activated_at`, so re-activating a rolled-back version derives a key
**identical to the original push** ⇒ 23505 ⇒ *silently suppressed* ⇒ ERP enforces the wrong version. A
weak stamp inverts the guarantee — instead of preventing a duplicate it **suppresses a needed write with
no error anywhere** — and a catch-up over months of accumulated records is the workload that turns one
weak stamp into plural silent data loss.

**[DD-XING-4] What a record must carry is far less than feared — except two things, and both are missing
today.** Most of the ERPNext requirement list is **org-level config set at connect, not per-record
data**: account codes are a mapping table (`budget_category_account_map` already ships as an org-scoped
Admin-only bijection), naming series and tax templates are connect-time settings, company is a constant.
None needs to exist at go-live. Two are genuinely per-record and absent:
(1) **currency — ruled but not built.** `OD-CR-5` requires `currency` on every money table; the only
`currency` columns in the schema are on the two ERP snapshot read-models (`0101`, `0150`). It rides with
the i18n/currency seam (`DD-I18N-*`) — but a four-week-old ruling is still unimplemented, so the seam's
plan must be checked to actually land it.
(2) **⛔ tax — absent entirely, and this is the go-live blocker.** No tax column exists anywhere.
`sales_invoices` (`0123`) carries `amount numeric(14,2)` — no currency, no rate, no tax amount, no line
items — and its insert policy (`not domain_externally_owned(org,'revenue')`) means **a standalone org
authors invoices natively into it**, which is what RIS does from go-live until ERPNext lands. An
Indonesian invoice carries PPN and an ERPNext Sales Invoice requires a tax treatment; a single
undifferentiated `amount` **cannot be reconstructed** into one, because whether it is tax-inclusive or
tax-exclusive is recorded nowhere and no later inference recovers it. Cheap now, unrecoverable after the
first real invoice — the one item on the crossing with a deadline rather than an ordering
([#478](https://github.com/ariefsaid/PMO/issues/478)).

**[DD-XING-5] Prove the crossing against the ERPNext dev bed before go-live**
([#481](https://github.com/ariefsaid/PMO/issues/481)), driven from seed data, over a deliberate *gap*
(seed, skip the push, then catch up — a dry-run against already-pushed records proves nothing).
Assertions: every seeded record pushes to a valid ERPNext document; a re-run writes nothing; a pre-epoch
ERPNext document mints no PMO process record; `drop table` on the side mirror loses no PMO data.
⚑ **Director-dispatched, never factory** — a backfill that writes invoices is money-shaped.

**[DD-XING-6] An addendum to ADR-0055 §5, no new ADR**
([#480](https://github.com/ariefsaid/PMO/issues/480)). ADR-0059 holds the mechanism and ADR-0055 §5's map
is where a reader asks "what happens to domain X"; a third ADR restating both is ceremony. The addendum
adds the crossing column, the epoch rule, the catch-up rule with its state-stamp precondition, and the
reversibility correction.

## DD-FMT-1 — negative money renders `-$1,234.50`, not `$-1,234.50` (Director, 2026-08-19)

Surfaced by the #477 review (`477-locale-drift-sweep review (2026-08-19, in git history)`). The swept money
formatters disagreed with each other: `formatCurrencyCents`/`formatCurrencyFine` used `Intl`
`style: 'currency'` and rendered `-$1,234.50`, while `formatCurrencyAuto` welded a `$` onto a plain
number and rendered `$-1,234.5`. `RevenueByProject` renders **both on one screen** — KPI tiles and
table cells — so a negative open AR (reachable on an overpayment or a credit note) showed the minus
in two different places.

**Ruling: all money uses `style: 'currency'`; the sign goes before the symbol.** The old welded form
put the sign inside the symbol, which is non-standard, and consistency between sibling formatters
matters more than preserving it. `formatCurrencyAuto` keeps `min 0 / max 3` fraction digits so every
**positive** stays byte-identical to the welded output — verified across the range — and only
negatives change.

⚑ The lesson generalises past this fix: **each formatter was correct read on its own, and the full
suite was green with the inconsistency in it.** It was only visible reading the siblings *against each
other*. When a change introduces a family of near-identical helpers, review the family, not the
members.

## DD-ORG-1..3 · DD-DEPLOY-1 · DD-RPT-1 — multi-org operations batch (Director, 2026-08-19)

Resolves five wayfinder tickets on the multi-org map (#439): #440, #441, #444, #460, #465. All `DD-`
— revisitable by the owner at any time.

**[DD-ORG-1] Org creation is a guarded security-definer RPC, Operator-only, invoked by script — no
UI** (#440 → build #484). The tenancy ruling decides it: unrelated paying clients get their own
Supabase project, so only RIS + Gordi + Demo share a deployment and org creation happens **~3 times
in a deployment's life** — less often than a schema migration. A UI for that is a surface to build,
secure, test and maintain for nothing. Revisit only if shared multi-tenancy arrives (gated on the
isolation proof, #461). The RPC mirrors the shipped `operator_set_domain_ownership`
(`0087`) — do not invent a new authz shape. It must create the org **and** its companions atomically:
the first Admin membership (an org nobody can administer is not created), the locale defaults
(`DD-I18N-2`), and `pmo_epoch_at` (`DD-XING-2` — free at creation, guesswork to reconstruct after an
ERP arrives). ⚑ That growing companion list is the actual reason to build it: every hand-written
`insert` is a chance to miss one. Interim operator SQL stays acceptable but must be written down in
`docs/environments.md` and set the same rows.

**[DD-ORG-2] A user in the wrong org is handled by offboard + reinvite. Reassignment is ruled out —
on tenancy-integrity grounds, not UX** (#441 → guard #485). The ticket frames it as a policy choice;
it is not. `profiles.org_id` is the tenancy anchor, so mutating it retroactively rewrites which org
every record that user ever authored belongs to. Three things break together: historical rows in org
A become authored by a profile in org B (a cross-tenancy reference no RLS policy anticipates); it
lands squarely on the **known-weak SoD surface** — the recorded root cause of the create-path class is
that SoD asks who set a value and never validates that person's *current* standing, and a cross-org
move is that defect with a new trigger, introduced deliberately into the money path; and it would
**silently carry org-scoped integration connections across the boundary**, since offboard
cascade-deletes them by design and a bare `update` has no such step. That last point inverts the
ticket's own question: the cascade is not something a move should *mirror*, it is a reason to prefer
offboard, which already does it right. Offboard + reinvite preserves authorship integrity (the old
profile stays in org A) and costs only identity continuity across orgs — which is correct, since the
user **was a different principal in each org**. This decision removes scope; the only build is making
`profiles.org_id` immutable so nobody later writes the obvious-looking `update`.
**Enforced by `supabase/migrations/0190_profiles_org_id_immutable.sql`** (trigger
`profiles_org_id_immutable`, proof `supabase/tests/profiles_org_id_immutable.test.sql`): an `UPDATE`
that changes `org_id` raises `23514` naming this decision and pointing at offboard + reinvite;
`INSERT` still sets it freely. ⛔ It binds **every** role including `service_role` and the table
owner — an integrity invariant, not an authorization rule, so there is deliberately no exemption
hook. It is `AFTER`, not `BEFORE`, so the RLS `org_id` pin underneath stays independently
observable.

**[DD-ORG-3] Org lifecycle marker `live`/`demo`/`test`, with a DEFAULT-DENY destructive guard, `live`
terminal, enforced at two layers** (#460 → build #489). ⛔ The polarity is the decision. Written the
obvious way ("refuse when state = `live`") it fails open on exactly the rows that matter most:
**every org that exists today has no marker**, so NULL-is-destroyable would leave the real client
unprotected on day one — the precise scenario the ticket was raised about — and any state added later
(`archived`, `suspended`) would silently become destroyable. So: refuse **unless** the state is
explicitly in a destroyable allowlist (`demo`, `test`); `NULL`, unrecognised, and `live` are all
protected. This repo has shipped inverted guards twice. **`live` → anything is refused outright** —
demoting a live org is not maintenance, it is removing protection from real client data, and it is the
move that would immediately precede a destructive command. Two layers (DB function = authority,
script check = fail-fast ergonomics) because defence in depth needs a test per layer. Scope is
org-**wholesale** operations; per-record deletes stay with RLS + soft-archive (ADR-0018).

**[DD-DEPLOY-1] Expand-then-contract is the rule; the observed failure gets a mechanical guard;
version handshake rejected** (#444 → build #486). The ticket offers deploy-order SOP, version
handshake, or coupled promote. **No fixed order is safe in both directions** — a function redirecting
to a new route needs the frontend first, a frontend calling a new function needs the function first —
which is why "deploy in the documented order" did not save us. So the rule is expand-then-contract:
every cross-boundary change ships with both sides tolerating old *and* new before a later promote
removes the old, which makes **order irrelevant** — the only property that survives a deploy done
wrong under pressure. A version handshake adds a permanent runtime coupling and a new failure mode to
solve a release-discipline problem: rejected. Discipline that lives only in a doc is what just failed,
so the observed case gets `scripts/check-redirect-targets.mjs` (edge-function redirect targets must
resolve to real frontend routes), running in CI on PR→`main` — the gate immediately before the owner
is asked to authorize a production promote. A coupled promote script adds **no safety** over this and
should never be mistaken for the safety mechanism.

**[DD-RPT-1] `/reports` leaves the navigation now; the fixed report set is not day-1** (#465 → build
#488, owner question parked at #487). A nav entry leading to a placeholder advertises an unfinished
product to exactly the audience a demo is meant to persuade, and it is a one-line fix. The report set
is deferred on **sequence**, not data: the locked go-live order (i18n → tasks → meetings → work orders
→ Bahasa → go-live) does not contain reports. ⚑ Worth recording because it cuts the other way — the
convenient argument that reports are blocked on ERPNext is **false**: in standalone mode PMO owns
`sales_invoices` and the procurement chain natively, so AR and AP aging are computable at go-live. A
report *builder* remains out of scope. Whether RIS needs a named report at day-1 is a client fact only
the owner holds and is parked, blocking nothing.

## DD-TEN-1 · DD-OPS-1 · DD-ORG-4 · DD-ENTRA-1 · DD-TASK-1..5 (Director, 2026-08-19, second batch)

Resolves #461, #442, #443, #452, #462. All `DD-`.

**[DD-TEN-1] The cross-org isolation proof must run against PRODUCTION-PARITY GRANTS, be adversarial,
enumerate its denominator, and become a standing gate** (#461 → build #490). ⛔ The grant requirement
is the decision: `0173`'s sweep was green in CI and false in prod because hosted Supabase grants
`EXECUTE` to `anon`/`authenticated` on every `public` function and local Docker does not (23 definer
writers unauthenticated-callable; closed by `0185`). This proof is that shape with the blast radius
multiplied — a grant difference would certify tenant isolation that does not hold, for every tenant at
once. Pass bar: no cross-org read/write **reachable** by any authenticated principal (not "policies
present"); **mutation-verified** — delete an `org_id = auth_org_id()` predicate and the tests go red;
**enumerated** — every org-scoped table, definer, edge function and storage bucket proven or explicitly
excepted. Surface order by risk, not by ease: **edge functions first** (run as `service_role`, bypass
RLS, invisible to pgTAP), then definers (must take org from the JWT, never a caller parameter), storage,
the agent surface (has a natural attacker in prompt injection), the view compiler, and tables **last** —
the instinct to start where the tests already are is backwards. Standing, not one-time: a guard that
fails the build when a new org-scoped surface has no proof. **Disqualifying outcome:** if that guard
cannot be written, shared multi-tenancy is ruled out — the failure mode is silent cross-tenant
disclosure and "we were careful" is not a control. Fallback ladder: schema-per-tenant (Director), then
minimum price / thinner margin (owner, parked *then*).

**[DD-OPS-1] No operator console. A boundary rule, a runbook, and a named revisit trigger** (#442 →
#491). The only routine operator power (feature toggles) **already has a UI**; everything else is rare,
and one of them was just ruled not to get a UI (`DD-ORG-1`) — building a console now would contradict
that within the same batch. "Scattered" is a **discoverability** problem: one runbook page solves it at
~1% of the cost. Boundary: **operator = cross-org, platform-level, rare → guarded RPC + runbook;
org-admin = within-org, routine → UI.** Revisit when orgs exceed a handful, i.e. when shared
multi-tenancy lands.

**[DD-ORG-4] Shared deployment: RIS `live`, Gordi `live`, Demo `demo`. No vendor org. The cleanup that
matters is PII** (#443 → #492, states ride with #489). ⚑ **Gordi is `live`** — the temptation is `test`
because it is ours and it is the isolation-proof subject, but it holds real data and a guard treating
it as disposable is wrong in the one direction that cannot be undone. Owner-controlled means a failure
costs us, not that the data is expendable. The demo org **keeps** staff membership: demo data is
hand-maintained and impersonation is view-only (ADR-0016), so "reach it only by impersonation" sounds
cleaner and does not work — bound the membership instead. The real exposure is not layout: the demo org
is **shown to prospects** and has accumulated whatever was convenient to type, so auditing it for real
names/emails/phones is the item with a real-world consequence. Also flagged: the shared project is
described as staging/demo in one place and as production for the first client in another; the lifecycle
backfill is where that ambiguity stops being harmless.

**[DD-ENTRA-1] RIS gets Option B — the Entra app registered in the client's own tenant** (#452 → #494).
ADR-0064 defaulted to Option C on the economics of doing publisher verification once; that premise is
gone (owner, 2026-08-16). Without verification, C and A both show the unverified-publisher warning and
some tenant policies block unverified apps outright — discovered with the client's admin mid-ceremony,
the worst possible moment. B needs no verification, shows no warning, cannot be consent-phished
cross-tenant (automatic tenant lock, matching the deployment's `tid` binding), and their admin is
already in the room. Cost accepted: registration lives in their tenant, so secret rotation is
coordinated with their IT. Revisit C **only** if publisher verification ever happens. ⚑ This had sat as
"owner ruling needed" since 2026-08-18; under the same day's decision-rights directive it is
architecture and therefore a Director call — converting it rather than letting it block. Whether their
IT will host the registration is a client-relationship fact, discovered in the ceremony, escalated then.

**[DD-TASK-1..5] First-class tasks** (#462; authorization detail stays private per the public-repo
rule). **[DD-TASK-1]** v1 references are **project and meeting only**, not mutually exclusive, with an
invariant that a task and its meeting cannot name different projects (mirror
`check_tasks_parent_same_project`, `0140`). Every extra nullable parent multiplies the policy-branch
matrix, which is the delicate part. **[DD-TASK-2]** ⚑ `meeting_id` does **not** land in the same migration:
nullable `project_id` is the dangerous change and ships **alone**, so it is reviewed on its own diff
with only pgTAP as its consumer. New oracles are written **first, red**, because their job is to fail
if the authorization surface is got wrong — written afterwards they get written to match whatever
shipped. The write surface is reconciled **atomically** (the bug is the disagreement *between* its
parts, so a partial change is the failure mode, not progress). The trigger failures share **one root
cause** — external-ownership resolved via the task's project rather than its own org — so fix the root,
not four symptoms. Mutation-test the **neighbours**, per the July lesson. **[DD-TASK-3]** `OD-2`
(`requiredFilter: 'project_id'`) is **repealed** and replaced by a **row cap + explicit ordering**, not
an alternative required filter: `OD-2`'s purpose was boundedness, and RLS already supplies the security
bound. **[DD-TASK-4]** v1 surfaces are **"My tasks"** (assignee-scoped, reaches project-less tasks free) plus a
stable `/tasks/:id` deep link; an org-wide task browser is out. **[DD-TASK-5]** `timesheet_entries.project_id`
**stays `not null`** — a project-less task cannot be timed. Time is costed and pushed to ERPNext where
project is the accounting dimension; relaxing it would drag this migration into the money path for a
rare case. Attach the task to a project first: a legible workflow, not a workaround.

## DD-IMP-1 — budget import descriptor (Director, 2026-08-19)

Resolves #473 → build #495. Effort S, and the last day-1 dataset without an importer.

**Fields.** Version header: project (ref), name, fiscal year. Line items: `category`, `description`,
`budgeted_amount`. `version` and `status` are derived, never supplied.

⛔ **`actual_amount` is NOT importable.** It sits on `budget_line_items` and an importer would
naturally include it. Actuals come from the ERP read-model; a spreadsheet writing them produces a
figure **PMO computed rather than read**, breaking the ledger-sourced display rule (ADR-0048/0055) —
silently, because the number looks correct.

**Shape.** One row = one line item, parent version resolved by reference and **matched-or-created** as
Draft on `(project, fiscal_year)`; requiring a manual pre-step per project defeats a bulk importer at
the one moment it runs at volume. A **fiscal-year column per row** is required, not optional: budget
identity is year-qualified (`0154`), so the year cannot be implicit — and a wizard-level
"one year at a time" mode could not express the multi-year plan a real budget sheet is.
Re-run safety uses the **shipped** import provenance (`0072`); a descriptor-local dedupe scheme is how
two mechanisms end up disagreeing.

**Draft-only is achieved by omission** — `budget_versions.status` defaults to `'Draft'`, so the
descriptor simply does not expose it. **Activation is reachable only via `activate_budget_version`,
never an import**; bulk-creating activated budgets routes around the approval path, the class this
repo has already paid for four times. Precedent one descriptor over: `projectDescriptor` constrains
status because "a won/on-hand status is reachable only via the transition RPC, never an import." Test
it and **mutation-check it** — adding `status` to the descriptor must turn a test red.

⚑ **AMENDED 2026-08-20 — the effort estimate was wrong, and so was one of its premises.** `DD-IMP-1`
said "the work is a descriptor plus wiring an `<ImportButton>`" and called it effort **S**, on the
assumption that the shipped import provenance (`0072`) was generic. **It is not.** `0072` adds
`import_batch_id`/`imported_at`/`import_key` **per table** and covers only the procurement chain
(`procurements`, `purchase_requests`, `rfqs`, `procurement_quotations`, `procurement_receipts`,
`procurement_invoices`, `purchase_orders`, `payments`) — **no budget coverage at all**. So #495 is
**migration + descriptor**, not descriptor alone: the budget tables need the same three columns and
the DB-enforced partial unique index. A dispatched builder found this by refusing a brief that told it
to use provenance that did not exist while also forbidding a local dedupe scheme — it could satisfy
neither, and escalating was correct. The general lesson: **"reuse the shipped X" is a claim about the
tree, and it needs checking before it goes into a brief.**

⚑ **Sequencing correction.** The ticket instructs the descriptor to set `currency` explicitly. **There
is no `currency` column to set** — the only ones in the schema are on the ERP snapshot read-models
(`0101`, `0150`); `OD-CR-5` is ruled and unbuilt (also under `DD-XING-4`). So #495 is **blocked on
#478**. Both are pre-go-live and seeding runs once, so building the importer first means building it
twice, the second pass touching a money-shaped path for no gain. This does not make the importer less
day-1 — it orders two day-1 items that were being treated as independent.

## DD-WO-1..6 — the Work Order record (Director, 2026-08-19)

Resolves #471 → build #498 (blocked on #478); owner ground-truth parked at #496. Every precedent cited
was verified against the tree.

**[DD-WO-1] One table, no children, `project_id NOT NULL`.** A work order with no commitment has no
ceiling to draw against — deliberately unlike tasks, where nullable was the point. No `client_id`
(derive from `projects.client_id`), no line items in v1, no `contracts` table (`OD-WO-1`). Mint
`wo_number` with the **existing** `next_procurement_doc_number(org, prefix)` at prefix `'WO'` —
already atomic per-(org, prefix, day) and already revoked from `authenticated`; the
procurement-flavoured name is cosmetic. Do not write a second minter.

**[DD-WO-2] Drawdown is a DERIVED sum (`security invoker`), and over-ceiling is allowed, warned and
ATTRIBUTED.** Copy `get_project_budget` (`0005:15`), which carries an explicit "do NOT add security
definer" comment. Not a stored balance: `projects.spent` was added in `0001:79` marked
`-- DEFERRED: stored vs derived`, is still unmaintained, and the UI derives instead — stored rollups
rot in this schema. **Not a hard cap**, and the reason is about people: `contract_value` is
Exec/Finance-gated once a project is won (`0014`), so a cap would stop a PM **recording a real client
PO** until someone a role away raised the ceiling — a control that blocks recording reality. Instead
the issue RPC computes the sum under the parent lock and, on exceed, requires an explicit
`p_over_commit_ack` it **refuses to default** (fail closed), stamping who acknowledged. Without it
there is no record anywhere of who chose to over-commit. Committed = `Issued + Closed`; **Draft
excluded** or the PM's headline number is polluted by drafts.

**[DD-WO-3] `Draft → Issued → Closed` + `Cancelled`; SoD on issue.** Deliberately NOT states: worked,
delivered, invoiced, paid — paid-ness already has an oracle on the invoice
(`sales_invoices.erp_outstanding_amount`), and a second copy would disagree. SoD copies the shipped
`projects` pattern: `set_work_order_value` as sole writer, witness ≠ caller, **fail closed on NULL
witness**, witness must be an **active** member (reuse `0180`/`0183` — witness=winner, offboarded and
demoted are the three recorded variants), origination guard on INSERT. ⚑ Two mechanical traps:
**revoke the table UPDATE grant and re-grant the column list minus `order_value`** (a column-level
REVOKE on top of a table grant is a **silent no-op**), and **add `work_orders` explicitly to
`0171_sod_class_completeness.test.sql`** — that test names its tables, so a new money table is not
automatically in the denominator.

**[DD-WO-4] `sales_invoices.work_order_id`, nullable in schema, required by the UI path.** Nullable is
**forced**: the table doubles as the machine-written mirror when revenue flips externally-owned, so an
adopted ERP-originated invoice has no PMO work order and `not null` would break adoption; pre-epoch
history has none either. Constrained by a same-project trigger (precedent
`check_tasks_parent_same_project`, `0140`). ⚑ **Mandatory paired edit:** add it to
`sales_invoices_native_mirror_guard` (`0123:117`), which enumerates every native field — omitting it
leaves the column user-writable while revenue is externally owned, the exact "closed one path, left
the other open" shape that produced SoD slices 2–6.

**[DD-WO-5] Posture B at the ERPNext crossing, and post-issue value edits are FORBIDDEN.** ADR-0059
§2's test answers B on all four counts, including "never adopt" — a natively-created ERPNext Sales
Order never passed the issue gate. ⚑ Two collisions needing an addendum line, not a redesign:
ADR-0055 §5 lists Sales Order as ERP-owned, so **a builder pattern-matching that row will build
Posture A** — §5A must state that PMO owns the client's *inbound* PO, for which ERPNext has no native
record, and the ERPNext Sales Order is its mirror; and **no `salesOrder.ts` body builder exists**
(verified against `src/lib/adapterSeam/erpnext/bodies/`) — new work, not reuse. **Forbidding
post-issue value edits** is the ruling that removes the weak-stamp class: otherwise `issued_at` stops
moving when pushable content moves, a re-push derives an identical key, and the write is **silently
suppressed** leaving ERPNext holding the wrong value (the OQ-BUD-2 failure, `0137`/#479). An amended
PO is Cancel + re-issue — which is also how ERPNext amends.

**[DD-WO-6] Out of v1:** the push itself · `tasks.work_order_id` (**must not ride along** — `tasks.
project_id` is still `not null`, so #462 hasn't landed) · change orders as a distinct record ·
retention/advances/milestone billing · its own Delivered/Invoiced/Paid status · any procurement link.
**Reusing `purchase_orders` would be wrong**: it is a child of a procurement case and an *outbound*
vendor order; authorization routes through the procurement parent, its ERP posture is the opposite
direction, and the drawdown sum would **silently mix our vendor commitments with the client's grants**
— the worst defect available here. The similarity is that both are called "PO".

## DD-OPS-2..5 — self-hosting ERPNext for RIS (Director, 2026-08-19)

Resolves #474 → build #499; commercial questions parked at #497.

**[DD-OPS-2] One VPS in Jakarta, `compose.yaml` (not `pwd.yml`), image pinned to `v15.94.3`.**
⛔ The dev bed **cannot be promoted** — it runs `pwd.yml` (`docs/environments.md:401`), which upstream
labels a disposable non-production demo. Floor: 4 vCPU / 8 GB / 80 GB for ≤25 users (9 long-running
containers). ~$55–70/mo all-in. Hetzner at ~$9 is the tempting option to refuse: 180–250 ms to Jakarta
plus cross-border transfer of a client's financial records to save ~$45. Frappe Cloud is ruled out by
`OD-ERP-2` and has no Indonesia region. **Pin to the tag the adapter contract was proven against** —
a minor bump invalidates the version-handshake proof. ⚑ **IP-allowlisting is unavailable**: the sweep
dials `site_url` outbound from Edge Functions (`erpnext-sweep/index.ts:605-636`), which have no stable
egress IP, so token + TLS + rate-limiting **are** the whole perimeter.

**[DD-OPS-3] We do everything mechanical; RIS owns accounting judgment.** Us: host, stack, TLS, DNS,
backups, monitoring, site, API user + token, Connect binding, naming series, account map,
`pmo_epoch_at`, and **execution** of the import. RIS (same single named owner as `OD-SEED-2`): chart of
accounts (**their codes win**; ERPNext's bundled Indonesian COA is community-contributed and rough — a
template at most), fiscal-year convention, **PPN templates**, real historical document numbers, the
sheets. ⚑ The PPN encoding is an accountant's call: 12% on an 11/12 DPP gives an effective 11%, and
**two ERPNext encodings of that print different invoices**. The partner has nothing on the critical
path. ⚑ **Connect waits for the currency seam** — `OD-CR-5` pins org currency to the ERPNext company
currency at connect and there is no PMO-side currency column to pin against yet.

**[DD-OPS-4] Rehearse the historical load on a clone, then run it ONCE.** After go-live, before
Connect, with `pmo_epoch_at` set **first** so the load reads as pre-epoch Posture-A history and is
never adopted (`DD-XING-2`). Prerequisites: company/IDR/abbr frozen · the **final** COA (renumbering
after GL entries orphans the ledger and the account-map bijection) · **Fiscal Years covering 2025 and
2026** · cost centers and a `Project` on every document · tax templates · naming series. ⚑ The
fiscal-year prerequisite fails **silently**: a GL row whose fiscal year ERPNext never stated is stored
but selectable under no year the UI can offer — money in the database, invisible in PMO, no error
anywhere. One shot matters because submitted ERPNext documents are **immutable** (reversal is
Cancel + Amend, leaving cancelled documents in the ledger permanently) and native Data Import is **not
idempotent** — the derived-key protection covers the *adapter* path only, so a re-run doubles the GL.

**[DD-OPS-5] Nightly logical dump offsite, rehearsed restore, RPO 24h stated not assumed.**
`bench backup --with-files` to a different provider/region, encrypted, key in 1Password, never on the
box; provider snapshots as the fast path but **not** a substitute. **Restore rehearsal before go-live,
then quarterly** — an untested backup is not a backup. Skip PITR at this volume. ⚑ **Do not use
Frappe's built-in S3 Backup Settings doctype** — present in v15, removed from its usual place in v16;
cron + `bench backup` + rclone survives the upgrade.

**What self-hosting signs us up for**, recorded because it was chosen over the partner hosting it:
~2–4 h/month steady state; **one major upgrade inside this client relationship** (v15 EOL end-2027)
which also invalidates the pinned version-handshake proof, so the adapter battery re-runs with it; and
the real cost — **someone answers when it is down**, on RIS's books, with ERPNext headless so **RIS
cannot even log in to look**, and no partner escalation path. That absence is what the ~$50/mo saving
buys. Commit to an explicit business-hours WIB window. ⚑ Breakeven against managed hosting is ~2–3
self-hosted instances — revisit `OD-ERP-2` the moment a second appears. ⛔ The demo org does not share
a MariaDB with a paying client's books.

## DD-MTG-1..5 — the meeting module (Director, 2026-08-19)

Resolves #463, the last decision ticket on the frontier. Depends on #462 shipping first.

**[DD-MTG-1] One typed block in v1: the action item.** Not Decision, not Risk, not Attendee mention.
Each typed block costs a schema, a renderer, a slash item, a backing table **and a sync contract** —
and the sync contract is the expensive part. Action item earns it because a task already exists as a
first-class entity with consumers outside the meeting; Decision and Risk have no backing table, no
outside consumer, and nobody has asked. **The durable test, so this is not re-argued per block: a
block earns being *typed* only when something OUTSIDE its meeting must query, assign or filter it —
otherwise it is formatting.** Attendee mention fails it twice: attendees are already a first-class
field, so a mention would be a second, drifting copy. Nothing is lost by waiting — notes are JSON, so
a block can become typed later without a migration penalty.

**[DD-MTG-2] The row is SoT; the block stores the task id and nothing else. There is no sync.**
The spike was explicit that it proved none of this, and this is the decision it was run to inform.
Block-authoritative breaks the point (a task edited in the task list would be silently overwritten by
the document); two-way sync is a distributed-systems problem with paste, undo and offline all
producing conflicts. Storing only the reference **removes** the problem rather than managing it, and
every awkward case answers itself: a task edited elsewhere is reflected immediately (it was never a
copy); **deleting the block removes the reference and never deletes the task** — deleting assigned
work must not be a side effect of tidying a note; a task deleted elsewhere renders a **tombstone**,
never a crash or a silent vanish; paste yields two references and **no write** (a paste that silently
creates a task is worse than one that doesn't); undo after `/action` leaves the task, which is legal
under `DD-TASK-1` and surfaces in "My tasks" — untidy, never lossy. ⚑ `tasks.meeting_id` is the second
nullable parent and needs its **own** migration after nullable `project_id` lands alone (`DD-TASK-2`).

**[DD-MTG-3] Attendees are staff, contacts, or a free-typed name** — a `meeting_attendees` join with
three mutually-exclusive nullable columns, exactly one set (explicit columns, not polymorphic — same
ruling as `DD-TASK-1`). ⚑ The free-text shape is not a shortcut: notes are taken **live, during a
meeting**, and forcing every attendee to be an existing row means stopping mid-meeting to create a CRM
contact for someone who attended once. The reliable outcome of that friction is that attendees stop
being recorded at all. Promote to a contact later, when someone cares.

**[DD-MTG-4] One optional `project_id`. NO separate contact field** — a deliberate deviation from the
charter's "project and contact both optional", flagged rather than slipped in. A meeting's contact
**is** an attendee, so a separate `contact_id` is a second copy of the same fact that drifts the first
time someone edits one and not the other. CRM filtering survives: "every meeting with Acme" resolves
through attendees → contacts → company, a join needed anyway. Revisit only if a real case appears
where the counterparty did not attend.

**[DD-MTG-5] Reverse-chronological list, project filter, and search over notes as the primary find
mechanism** — people look for "the meeting about X sometime last week". ⚑ Concrete consequence:
BlockNote notes are JSON and Postgres FTS cannot search that directly, so **maintain a plain-text
projection alongside the JSON** and index it. Cheap designed in now; a migration over live client
notes if bolted on later — and this client treats meetings as day-one, so the notes will exist.
Templates unchanged: a meeting flagged as a template, copied on create. No template engine.

**Carry into the plan** the two spike findings that enlarge the estimate: the scoped-CSS seam must
override **heading scale** (BlockNote's own scale is not ours), and the surface needs an explicit
mobile-overflow proof under `AC-MOBILE-OVERFLOW-001`.

## DD-RIS-1..4 · DD-OPS-6..8 — RIS provisioning and the go-live ops contract (Director, 2026-08-19)

Resolves #454 and #457. Both are shaped by #451: RIS runs on the **shared deployment**, so their
production *is* our shared project and every promote and outage is client-affecting by construction.

**[DD-RIS-1] ⛔ The destructive guard lands BEFORE the RIS org exists.** #451's own resolution says the
shared project stops being resettable the moment real data lands, and that the rule is "only
enforceable with a machine-checkable marker". Order: **#489 ships** → existing orgs backfilled (Demo
`demo`, Gordi `live`) → **then** the RIS org, stamped **`live` at creation**. Stamping at creation
matters because `DD-ORG-3` made the guard default-deny: an unmarked org is already protected, so
creating RIS unmarked is *safe* but leaves the real client's protection resting on a default instead of
a decision — and `live` is terminal, so creation is the only moment it is free.

**[DD-RIS-2] We create the org and exactly one Admin; RIS invites everyone else.** Operator creates the
org plus its non-optional companions (`DD-ORG-1`): first Admin = the org's own named data owner
(`OD-SEED-2`, the same person who prepares every import sheet — splitting those two roles is how a
migration stalls); locale defaults `id` / Indonesian number format / `Asia/Jakarta` (`DD-I18N-2`);
`pmo_epoch_at` = the go-live date (`DD-XING-2`). **Their Admin invites the rest** — we do not decide who
at the client gets which role, it is their org chart. It also makes their first interaction *using* the
product rather than watching us configure it, and exercises the invite path they will use forever on
day one while we are watching.

**[DD-RIS-3] RIS test accounts in the demo org are OFFBOARDED, not moved** (`DD-ORG-2`). Fresh profiles
in the RIS org; their demo-org history stays in the demo org, because it was demo activity, not real
work, and must not follow them into the client's data. ⚑ This is simultaneously a **#492** finding: a
real RIS person's name and email in a **prospect-facing** demo org is exactly the PII exposure that
issue exists to remove. Do both together.

**[DD-RIS-4] The runbook lives with the operator runbook (#491), not as a separate artifact** — an
operator following one procedure should not have to know a second document exists. End-to-end order:
guard → backfill → create RIS `live` with companions → invite the Admin → Admin invites the team →
offboard the demo duplicates → verify. ⚑ The verification people skip: **prove the destructive guard
refuses a wipe of the real RIS org, before the data goes in.** A guard never observed refusing is not a
guard. *Parked (owner):* who at RIS is the Admin and who else is invited — the runbook is written
against roles, names filled in at execution.

**[DD-OPS-6] Promote policy: no unannounced promotes once RIS is live.** `main`→`production` stays
separate, explicit and per-instance owner-gated — unchanged. What changes: promote in a **stated
window**, announced beforehand (not because deploys are risky, but because a client surprised by a
change stops trusting the product even when the change is good), and **never during their
close/billing crunch**, when approvals and invoicing cluster and a regression costs most. `dev`→`main`
is unchanged and stays the Director's within-scope call. ⚑ A promote now also hits the demo org and
Gordi — one deployment, three orgs — so **check the demo org after every promote**; it is the surface a
prospect sees.

**[DD-OPS-7] Monitoring: reuse the floor; treat ANY deployment alert as client-affecting.** BetterStack
+ Telegram + PostHog, not a per-client monitoring story for one client on a shared project.
⚑ **Deliberately do NOT split "demo down" from "client down"** — they share a deployment, so a per-org
alerting split is a fiction that delays response while someone works out whose problem it is. One
deployment, one alarm. The genuinely new item is a **quota alarm on the shared project**: shared limits
mean demo activity or a runaway job can degrade the client. (Constraint: scheduled workflows fire only
from the default branch, so it cannot run until the workflow reaches `main`.)

**[DD-OPS-8] Support loop: one named channel, triaged by us, filed WITHOUT their PII.** RIS cannot file
issues here — public repo, and they are a client. One inbound channel only (two means an issue lands on
the one nobody watches); we triage into GitHub issues with the existing labels. ⛔ **A client-reported
issue is filed without their data** — no personal names, emails, invoice or project numbers, no
screenshots of real records. Describe the *defect*, not the *record it happened to*. This is the
public-repo rule applied to the one input stream that arrives **pre-loaded with client PII**, which is
what makes it easy to get wrong. Acknowledge and resolve **into the channel** — a client should not
have to read a public tracker to learn whether their problem is fixed. The contractual
availability/support commitment stays pooled at #497.

## DD-CUR-1..5 — implementation rulings from the currency + tax build (Director, 2026-08-19)

Settled while building #478 (`a0f48957`). Recorded because a future agent would otherwise re-derive
them — or, worse, "fix" them.

**[DD-CUR-1] `currency` goes on money *document* tables only — 12 of them — not on everything with a
`numeric` column.** Enumerated from the live schema, not from the issue body. Deliberately excluded,
each with the reason in the migration header:

- **Child line tables** (`procurement_items`, `budget_line_items`) — currency belongs to the header,
  which is ERPNext's own model. A per-line column that nothing keeps equal to its parent *invents* a
  "USD line under an IDR document" ambiguity that does not exist today.
- **Platform AI billing** (`agent_usage.cost`, `credits.amount`, `credit_reservations.amount`) — USD,
  and never an ERP document. Stamping org currency would **re-denominate a USD credit grant as IDR**.
- **ERP read-models** (`erp_*_snapshot`, `erp_gl_entry_mirror`, `timesheet_erp_mirror`) — machine-written.
- Non-money numerics (`timesheet_entries.hours`, milestone weights, win probability).

**[DD-CUR-2] ⚑ The stamping trigger is named `<tbl>_zz_stamp_currency` because BEFORE triggers fire in
NAME ORDER.** It must run *after* `<tbl>_stamp_org_id`, or a non-seed-org insert resolves its currency
against the **seed** org. Anyone renaming these triggers alphabetically-tidier will reintroduce that
silently. The default is `'XXX'` — ISO-4217's own "no currency" — with the trigger overriding
null-or-`'XXX'` and a CHECK forbidding `'XXX'` from surviving, so an unstamped row cannot persist.

**[DD-CUR-3] `tax_treatment` is TEXT with a CHECK, not a boolean, and has NO DEFAULT.** A boolean lets
an omitted or falsy value silently become `'exclusive'` — which is exactly the silent-wrong-answer this
whole issue exists to prevent. Text with no default makes omission a hard `23502`/`23514`. A "plausible"
default was mutation-tested: adding `default 'exclusive'` turns four assertions red, by design.

**[DD-CUR-4] ⚑ Column-level INSERT grants invert the usual trap.** Several money tables carry
**column-level** INSERT grants, so a newly added column is **not insertable unless explicitly granted** —
the opposite of the familiar "a column REVOKE cannot subtract from a table grant" failure. `currency` is
granted INSERT (never UPDATE) on the five such tables. `DD-IMP-1`'s import descriptor must state it
explicitly or imports will fail on a column nobody remembers exists.
**One honest exception, documented in `0187` §4:** `budget_projections` holds *table-level* INSERT/UPDATE,
so its `currency` **is** client-updatable and a column REVOKE there would be a silent no-op. Fixing it
means revoking the table grant and re-granting the column list minus `currency` (the `DD-WO-3` mechanic).
Not done: it is a PMO-authored forward estimate that mints no ERP document. Flagged rather than hidden.

**[DD-CUR-5] Mirror guards are pinned, but NOT by re-creating triggers.** `0189` adds the new columns to
the **six** `*_native_mirror_guard` functions that enumerate their fields. `purchase_requests`/`rfqs` are
deliberately untouched — their guards are **blanket denials**, so enumerating fields there would *weaken*
them. ⚑ And no trigger is dropped-and-recreated: live trigger names are **not uniform**
(`procurement_quotations_zz_native_mirror_guard` vs `..._trg`), so `0125`'s drop-and-recreate habit would
leave a **duplicate trigger under a new name**.

**Still owed, both flagged not fixed:** `siToBody` does not yet send `currency` explicitly, which
`OD-CR-5` requires on the push side (its contract is spike-frozen and unverifiable without a live bench);
and `database.types.ts` is stale on `dev` by ~215 lines unrelated to this change, so only the
currency/tax hunks were applied to keep the diff reviewable.

**Vendor invoices need the same treatment** — `procurement_invoices.amount` (added in `0040`) carries the
identical ambiguity. Scoped out deliberately because it needs a definer-RPC signature change with
PostgREST overload risk and multiple callers. **#505**, same deadline class as #478.

## DD-VI-1..2 — vendor-invoice tax: the two questions #505 could not settle (Director, 2026-08-20)

Surfaced by the #505 investigation, which correctly refused to guess them.

**[DD-VI-1] A vendor invoice with NO amount carries NO tax marker — enforced by a PAIRED check, not
by making the marker unconditional.** `procurement_invoices.amount` is nullable (`0040:27`) and the
shipped importer explicitly allows amount-less VI rows
(`src/lib/import/procurementCycle/validate.ts:138-143`). A `NOT NULL tax_treatment` would therefore
demand a tax treatment for a figure that does not exist, and would break a shipped path. The honest
constraint is `(amount is null) = (tax_amount is null)`: **either you have a figure and its
treatment, or you have neither.** A marker without an amount is not conservative, it is noise — and
noise in a money column is how the next person mis-reads it.

**[DD-VI-2] An import row with no tax column is REJECTED, not defaulted.** `0188` forbids a DB
default; it does not forbid an importer-side ruling, and the investigation was right that this was
open. Ruling: reject. Applying an org-wide default at import is exactly the silent-wrong-value this
whole class exists to prevent — and it would be applied to *historical* rows, where nobody is
watching. The cost of rejecting is low by construction: the wizard validates **client-side with zero
writes** (`OD-SEED-2`), so a rejected sheet is a message, not a cleanup. RIS adds a tax column before
import, and the answer gets stated per invoice, which is the point.

⚑ Carried from the investigation: **do not copy `0188`'s last line.** It ends with
`grant insert (...) on public.sales_invoices to authenticated`; `procurement_invoices` does not have
the same grant shape, and importing that step unexamined would widen a surface nobody asked to widen.

## DD-BRIEF-1 — cite where a definition LIVES, not where it was introduced (Director, 2026-08-20)

Five briefs on 2026-08-19/20 asserted something about the tree that was false. One class dominates and
it is mechanical, so it is worth a rule rather than more care.

**The failure.** I briefed #498 to add `work_order_id` to `sales_invoices_native_mirror_guard`
"(~`0123:117`)". `0123` *introduced* that function. It has since been **replaced twice** — `0125`
added `author_user_id`, `0189` added `currency` and the four tax columns. With `create or replace`,
**the last redefinition is the live one**, and `0189`'s body enumerates 22 columns.

Had the agent copied `0123`'s body as instructed, it would have **silently unpinned six columns** —
leaving them user-writable while revenue is externally owned. That is the exact "closed the path in
hand, left the other one open" shape behind SoD slices 2–6. The agent checked instead, copied from
`0189`, and said so.

**The rule.** Before citing a `file:line` for a function, policy, trigger or grant in a brief:

```
grep -ln '<name>' supabase/migrations/*.sql     # every migration that touches it
```

and cite the **highest-numbered** one. A first-introduction reference is right about history and
wrong about the tree — and for anything created with `create or replace`, wrong in the direction that
silently drops whatever was added since.

⚑ The same rule caught the sibling errors: `budget_versions.activated_at` was reported missing when
`0139` had added it; `npm run verify` was documented as 8 gates when `package.json` chained 13; the
retained-definer count was cited as 50 against a list of 51 and as "23 writers" against a record of 18.
**A claim about the tree, written once, does not stay true — and a brief is exactly where a stale one
does the most damage**, because the agent has been told not to second-guess it.

## DD-EVID-1 — a task notification's "exit code" is the WRAPPER's, not the command's (Director, 2026-08-20)

Caught by the #498 build agent, and it invalidates a reading I had been relying on all session.

A background shell task reported **"completed (exit code 0)"** for a `verify` run that had actually
failed with two red tests. The zero was the **wrapper shell's** status, not `npm run verify`'s. Any
pipeline, any trailing `echo`, any `| tail` — and the wrapper exits 0 regardless of what happened
inside.

**The rule: never read a completion notification's exit code as the command's verdict.** Append an
explicit marker and read that:

```bash
npm run verify:locked > verify.log 2>&1; echo "VERIFY_EXIT=$?"
```

`VERIFY_EXIT=` is the only trustworthy reading. Same for `supabase test db` — grep `Result: PASS`,
not the task status.

⚑ **Compounding hazard, same incident.** That failing run's two failures (`AssistantPanel`,
`Administration.a11y`) were **contention, not regression** — 1994ms/17673ms in files that take
38–47s, while another worktree ran concurrently; both passed in isolation and the clean re-run was
6994/6994. So the two failure modes point opposite ways and must not be conflated:

| Signal | Means |
|---|---|
| Notification says exit 0 | says **nothing** — check the marker |
| Red test, duration ≈ the file's normal runtime | likely real |
| Red test, duration wildly short or long vs normal | likely **contention** — re-run in isolation before believing it |

The recorded rule stands and now has a second leg: **read the failure DURATION**, and read the
marker, never the wrapper.

## DD-WO-7..10 — implementation rulings from the work_orders build (Director, 2026-08-20)

Argued in `0193`'s header by the build agent; recorded here so they are durable and revisiting one is
a visible edit rather than a quiet drift.

**[DD-WO-7] Both null-witness shapes fail closed** — a deliberate deviation from `transition_project`,
which permits a non-NULL `_set_at` beside a NULL `_set_by` (server-side authority, pinned by
`0170 AC-PMS-019`). `projects` had un-backfillable legacy rows and a live importer; `work_orders` has
**neither**, so permitting the same shape would be a hole **created** rather than inherited. Pinned by
`AC-WO-041`, so reverting it turns a test red.

**[DD-WO-8] The post-issue freeze covers the WHOLE body, with no `actor_bypasses_rls()` exemption.**
Every frozen column is pushable content, so freezing only `order_value` would leave the state stamp
able to drift under it — the OQ-BUD-2 class. ⚑ And the exemption is refused on purpose: **a definer
RPC runs as the owner**, so exempting the owner would exempt precisely the writer the freeze exists to
stop. Pinned by `AC-WO-072/073/074/075`.

**[DD-WO-9] A work order's currency is pinned to its project's.** A drawdown that sums mixed
currencies against one ceiling is arithmetic nobody can defend, and the failure would be silent —
the number still renders. Pinned by `AC-WO-005`.

**[DD-WO-10] An over-commit acknowledgement is REFUSED when there is nothing to acknowledge.** Not
ignored — refused. A client that always sends `ack: true` is then **visibly broken** rather than
quietly sloppy, and the acknowledgement keeps meaning what `DD-WO-2` says it means: a person decided
to exceed the ceiling *on this occasion*. Pinned by `AC-WO-051/052/053`.

⚑ Also recorded, because it is the kind of thing a later reader would "tidy": `get_project_drawdown`
is deliberately **absent** from `0178`'s client-callable list. It is `security invoker`, and listing an
invoker function there blinds the sweep if someone later flips it to definer.

## DD-BIMP-1..3 — three false premises in the budget-import spec (Director, 2026-08-20)

`docs/specs/budget-import.spec.md` was written to close #495's planning gap and shipped three
confident claims that the schema on `dev` contradicts. Recorded individually because each would have
produced a different defect, and because all three are the same failure: **the spec cited the ticket
and the rulings, never the migration that defines the thing** (`DD-BRIEF-1`).

**[DD-BIMP-1] The match key is the project, not `(project, fiscal_year)`.** `budget_versions` has no
`fiscal_year` column — `0153` put `fiscal_year` on `budget_line_items`, nullable and deliberately
un-backfilled, because the value is *ERPNext's* calendar name and PMO may not invent one. Keying
match-or-create on a column that does not exist would have been caught at compile time; keying it on
the line-item column would have matched NULL against NULL on every legacy row, which would not.

**[DD-BIMP-2] The import supplies no `currency`.** `DD-IMP-1` §5 and `OD-CR-5` predate `0187`, which
shipped the currency seam as a BEFORE-INSERT trigger filling `currency` from
`organizations.default_currency`. `0187`'s own header names a client hand-carrying a currency as the
thing the trigger exists to prevent — the same argument as `org_id`. A per-row `Currency` column is a
real multi-currency feature for the day a cross-currency sheet exists, not this ticket.

**[DD-BIMP-3] The idempotency key excludes `import_batch_id`.** This is the one that mattered.
`0072`'s index and skip query are keyed on `(import_key, import_batch_id)`, and
`useProcurementCycleImport` mints `crypto.randomUUID()` per mount — so a re-import **in a new
session** misses the skip and inserts duplicates. The only cross-batch layer that exists today is
`findCrossBatchCollision`, which produces a dry-run *report*, not a skip. The spec asserted the
opposite ("the skip query… is what makes a re-run a no-op") and would have yielded an importer that
passes its own tests and duplicates every budget on the second run — a green suite that cannot fail.

`0195` was amended in place while it lived on `dev` only (`supabase db reset` was that phase's rollback per ADR-0006; ⚑ it has been on `main` and on the cloud DB since 2026-09-07 — it is now IMMUTABLE, any further change is a new forward migration) to key on `import_key` alone: `(org_id, import_key)` on
`budget_versions`, `(budget_version_id, import_key)` on `budget_line_items`. Still two layers, not
three — the DB is now the authority for the **re-run** as well as the race.

⚑ **Pinned, and mutation-checked**: `supabase/tests/0195_budget_import_provenance.test.sql` asserts a
duplicate `import_key` is rejected under a *different* batch id. Restoring `import_batch_id` to the
index turns exactly that assertion red — verified, not assumed. The old test asserted only
`has_index` on a name, which would have survived the wrong key silently.

⚑ **The procurement path keeps its batch-scoped key.** It is a shipped importer with live data;
re-keying it is its own decision with its own backfill question, not a drive-by. That asymmetry is
deliberate and is why `0195` carries the argument in its header rather than pointing at `0072`.

**[DD-BIMP-4] The budget `<ImportButton>` goes on the Projects list page, not a "budgets page".**
There is no budgets list route — budget lives at `/projects/:id/budget`, a tab (`appRouteConfig`).
The sheet is cross-project by construction (its first column is a project ref), so a per-project tab
is the wrong host, and building a list page to hold a button is building a page to hold a button.
`ImportButton` gains a `label` prop, because two buttons both reading "Import" is not a toolbar.

**[DD-BIMP-5] Budget versions carry provenance stamps but NO `import_key`.** A version's identity is
"this project's open `Draft`", not a row in a sheet. Key it and the second legitimate import for a
project — after the first was activated — is blocked forever by a row that is no longer `Draft`.
Idempotency lives on the line items, scoped to `budget_version_id`; that scoping is precisely what
lets a post-activation re-import land its lines in a fresh Draft rather than silently producing an
empty one. Pinned by `AC-BIMP-007` in the pgTAP file: restore `import_batch_id` to the child index
and both the re-run oracle and the per-parent oracle go red.

## DD-BIMP-6..8 — the three gaps the planner refused to invent (Director, 2026-08-20)

The #495 planner stopped before writing a plan and named three behaviours the brief left undefined.
All three were real, and one of them (`OQ-BIMP-2`) is a fact about the schema I asserted wrongly.
Recorded rather than answered in a brief, because a build agent should be able to read the rule
without reading the dispatch that produced it.

**[DD-BIMP-6] The descriptor has NO `Version name` field.** A created version is named `Imported`.
The optional-name shape generated four sub-questions — empty-cell fallback, whitespace-only,
conflicting names across rows of one project, and whether an incoming name overwrites an existing
Draft's — for a value whose only job is to be recognisable in a version dropdown, which `Imported`
does. One fewer column in the operator's sheet is worth more than a label they can edit afterwards.
⚑ If a sheet-supplied name is ever wanted, it arrives **required, first-row-wins** — optional is what
produced the four questions.

**[DD-BIMP-7] When a project has several Drafts, the import attaches to the HIGHEST `version` one —
because that is what the app already does.** The schema permits multiple Drafts (`0001` constrains
`unique (project_id, version)` and uniqueness only for `status = 'Active'`), which the brief missed.
`pages/ProjectBudget.tsx`'s selector already resolves `explicit pick → Active → highest Draft →
highest Archived → first`, so "the highest Draft" is *the version the operator is looking at* when
they click Import. Inventing a second rule — reject, or lowest — would make the importer disagree
with the screen it was launched from. Harm if it is ever wrong is bounded and visible: the projection
reads only the **Active** version (`0149`/`0153`), so a misfiled line changes no money figure until
somebody activates it, and it is on screen before then.

**[DD-BIMP-8] `ImportResult` gains `skipped`, and the wizard reports it.** The generic contract has
only `created`/`failed` (`src/lib/import/types.ts`), and `useImportWizard` counts every resolved
`create()` as created — so a re-run that correctly writes nothing would report "42 created". That is
the silent-false-signal class this repo has paid for repeatedly, and it defeats the one thing the
feature exists to demonstrate. A descriptor signals a no-op by resolving to the exported
`IMPORT_SKIPPED` sentinel; the wizard counts it separately and the result screen says so. Additive:
no existing descriptor returns it, so every current importer's counts are unchanged.

## DD-PB-1 — the budget account-map gap is recorded, not fixed (Director, 2026-08-20)

Surfaced by #479's Posture-B state-stamp audit (`posture-b-state-stamps review (2026-08-20, in git history)`).

**The gap.** The pushed budget `accounts[]` is built from `budget_category_account_map` (Admin-writable
`FOR ALL`, `0137:129-133`) and the overspend `action_if_*` fields from binding config
(`bodies/budget.ts:26-46`). Neither is in the ADR-0059 §4 derived key, and **neither has any
originator**. An Admin re-mapping a category after a push leaves ERPNext enforcing the old account,
with nothing to detect it and nothing to re-drive it.

**The ruling: record it, do not build it.** A fix means re-pushing an ERP `Budget` because a
configuration row changed — a money write, triggered by something that is not a money action, with no
owner ruling behind it. `0137:129-133` makes that map Admin-only *precisely because* it is accounting
config: the person who edits it is exercising an accounting judgement, and deciding that their edit
should silently re-enforce a budget in someone's ERP is not a decision the build has standing to make.

⚑ **And the failure class is not the one #479 was filed about**, which is why it needed separating
rather than absorbing. #479 is about a needed write being **suppressed** (a weak stamp derives a
duplicate key ⇒ 23505 ⇒ silence). This is **no write ever being attempted**. Same silence, opposite
mechanism — and conflating them would have produced a "fix" for the wrong shape.

**What would settle it:** an owner ruling on whether an account-map edit is a re-push trigger at all.
If it is, the map needs an originator column and the key needs to include the mapping's version; if it
is not, the honest answer is a surfaced warning that the ERP holds a stale mapping, and no automatic
write. Both are real designs; neither is a detail.

## DD-CUR-6 — a mixed-currency total is a per-currency breakdown, never a converted figure (Director, 2026-08-21)

**Question (#530 item 3).** A procurement board's stage total sums across rows that may carry different
currencies. Today it labels the sum with the **first row's** currency, which is silently wrong the moment
a stage holds two. Convert, or break down?

**Ruling: break down, one subtotal per currency. Never convert.** PMO holds no exchange rates and
acquiring them is a commercial decision with an ongoing cost, a staleness policy, and an "as of when"
question attached to every rendered figure. A converted total is also *lossier than the inputs* — it
turns two exact numbers into one approximate one, and the reader cannot recover the parts. A breakdown
is exact, needs nothing PMO does not already hold, and degrades to today's single line in the
single-currency case that is every org right now.

⚑ **This was Director-decidable and should not have been parked for the owner.** It is not commercial
(the commercial question is *buying rate data*, which this ruling declines), not irreversible, and not a
fact only the owner holds. Parking it would have spent an owner slot to be told the only honest option.

**Consequence for the build.** The affected surface renders `n` subtotal lines where `n` is the number of
distinct currencies present. Its test must put **two currencies in one stage** — a single-currency
fixture cannot tell a breakdown from the old first-row behaviour, which is the same blind spot that made
#529's mutation survive.

**Revisit when** an org genuinely needs a consolidated figure across currencies. At that point the
question is "which rate source, at what staleness, priced how" — an `OD-`, not this.

---

## DD-FX-1 — JISDOR is stored for labelled display equivalents, not consolidated accounting (owner #1012, 2026-10-14)

**Context.** DD-CUR-6 declined acquiring rates until an organization genuinely needed a home-currency view. The owner has now selected BI's manually uploaded USD/IDR JISDOR publications and ruled the date/source semantics.

**Decision.** PMO stores org-scoped JISDOR history and shows an approximate rupiah equivalent **beside**, never instead of, the exact contract/invoice amount. Dated documents use the latest publication at or before their own date; open balances use the latest available publication as of the organization day. Missing rate/date and unsupported pair remain explicitly unavailable. Finance/Admin upload; Admin has the single-day correction UX. No automatic feed or accounting conversion is introduced.

**Consequences.** Supersedes only DD-CUR-6's “PMO holds no exchange rates” and its blanket ban on **display-only equivalents**. Its exact per-currency procurement/revenue breakdown ruling remains in force. Stored original currencies/amounts, tax basis, exports, money transitions and margins remain unchanged. Changing a reference rate can change a labelled display approximation on a later read, never a document or ledger. Schema/API rationale is recorded in ADR-0085.

---

## OD-XING-1 · OD-TAX-1 · OD-TASK-1 · OD-MTG-1..2 · OD-I18N-1 · OD-SEED-4 — the go-live owner batch (owner grill, 2026-08-21)

Drained from the wayfinder owner frontier on [RIS goes live: first-client delivery route](https://github.com/ariefsaid/PMO/issues/450): #527 (nine rulings), #523 (the crossing), #518 (PPN), #499 (provisioning). Director calls made in the same session are `DD-` entries below.

### OD-XING-1 — the standalone → connected crossing is a connect-time choice, defaulting to "start at connect"; RIS's history is loaded straight into ERPNext

`DD-XING-3` claimed the crossing needed no bespoke backfill. **It is falsified** (#523, evidence in `posture-b-state-stamps review (2026-08-20, in git history)`): `erpnext-sweep/index.ts:1491-1494,1503,1511` refuses pre-binding hours *by design*, and `:1180-1182` writes no budget mirror row before dispatch — so "records whose mirror row is missing" does not select the set `DD-XING-3` means. **`DD-XING-3` is superseded by this entry.**

**The policy (owner):** the crossing is a **per-client choice at connect time**, from four options — (1) replay everything from the beginning · (2) push nothing pre-binding, the ERP starts at connect · (3) a summarised opening entry · (4) ask, i.e. the chooser itself. **Default is (2).** (1) and (3) remain available for a client who asks.

**What is built now: nothing.** (2) is exactly what the tree already does, so the chooser is recorded and deferred. It lands when a client actually refuses (2); RIS is not that client — see `OD-SEED-4`.

⚑ **This unblocks [#481](https://github.com/ariefsaid/PMO/issues/481).** Its dev-bed proof can now be written honestly against real behaviour ("nothing pre-binding is pushed") instead of asserting a mechanism the tree deliberately refuses. That assertion would have gone green against a mock and proved nothing.

### OD-SEED-4 — RIS's 2025 historicals load directly into ERPNext, from spreadsheets, by the Director

RIS needs 2025 history. It **does not travel through PMO**. Extends `OD-SEED-1..3` / `DD-RIS-*`: money history goes to ERPNext, never PMO — and the load is ERPNext's own import path, which takes a historical batch as ordinary data entry.

**Why not through PMO:** PMO's push path is an outbox with SoD gates, single-use derived keys (`0134`) and a pre-binding refusal. Replaying a year through it means building machinery to defeat controls built on purpose. Loading direct gives RIS a complete ERP on day one *and* leaves PMO pushing from connect forward, which is `OD-XING-1`'s default.

**Form:** spreadsheets, like the rest of the seed. A template-mapping job, not a migration with reconciliation. **Director work, not a build ticket.**

### OD-TAX-1 — both tax bases are supported everywhere, with an org-wide default and a visible label on every figure

Answers #518. The owner declined to pick one: **the system caters to either.** There is no single Indonesian convention to encode — commercial contracts, quotations and vendor agreements are normally quoted **exclusive** ("harga belum termasuk PPN"), while government/SOE tender contracts are normally **inclusive**, the contract value being the all-in ceiling with PPN carved out of it. A contractor working both sides needs both.

1. **Org-wide `default_tax_treatment`** (`inclusive` | `exclusive`), seeded `exclusive`. It **pre-selects only.** The stored per-row value is authoritative and is never inferred from the setting at read time — that inference is exactly the ambiguity `#478` established cannot be recovered later.
2. **Every money figure carrying a treatment renders its label** — "excl. PPN" / "incl. PPN" — on contract value, work order value, budget line and invoice. **No bare number anywhere the treatment exists.**
3. **Per-record override always available.** The drawdown normalises both sides to one basis before comparing (a tax-exclusive work order measured against a tax-inclusive ceiling under-detects over-commitment — the control `#513` exists to provide).

### OD-TASK-1 — PMO owns tasks at go-live; ClickUp is not used at RIS

Answers #527 item 8. ClickUp is not in play at RIS, so `tasks_insert`'s ClickUp-ownership denial does not bind for their org and a meeting's `/action` can create a task as specced.

### OD-MTG-1 — writing minutes is ordinary RBAC; **reading them is attendance, not role**

Answers #527 items 6–7, corrected by the owner in round 3.

- **Write:** every role, **Engineer included**, can create and minute meetings. Nothing special; the Engineer role widens accordingly.
- **Read:** you can read a minute if **you were in the meeting or you wrote it.** Admin reads all. ⛔ **The RLS policy keys on the attendee join, not on the role** — the owner's principle is explicit: an Engineer must not read a peer's minute from a meeting they were not present at.

### OD-MTG-2 — minutes are shareable after the fact, to named users

Read set is **attendee ∪ author ∪ explicit grant ∪ Admin**. The grant is a plain join row (`meeting_id`, `user_id`, `granted_by`, `granted_at`), added or removed from a share panel on the minute; anyone who can already read a minute can share it; revoking removes the row. **Grants are audit-logged** — who opened a minute to whom is precisely the thing that needs a trail.

**Deliberately thin:** view-only grants, named users only. **No permission tiers, no share links, no expiry.** Add those when asked twice.

### OD-I18N-1 — English stays selectable; the Bahasa gate covers launch-scope routes; the app terminology is agent-translated, the seeds are not

Answers #527 items 2–3 (and the resourcing question behind item 3).

1. **English remains selectable inside RIS's org.** It is free — the strings are the source.
2. **The CI completeness gate is scoped to the routes in the launch scope**, not the whole app. Silent English fallback is acceptable outside it. A 100%-everywhere gate holds go-live hostage to admin screens nobody at RIS opens.
3. **The Director/agent writes the app terminology translations. Seed data is not translated.**
4. ⚑ **House style, binding on the translation pass:** prefer the **common borrowed English term** over formal or unusual Indonesian where that is what Indonesian apps actually use. Write this into `docs/specs/i18n-framework.spec.md` as a glossary rule. No RIS-side reviewer sits on the critical path.

---

## DD-I18N-7..8 · DD-TASK-6..7 · DD-MTG-6..7 · DD-CUR-7 · DD-OPS-9 — Director calls from the same batch (Director, 2026-08-21)

These were sorted out of #527 as Director-resolvable and decided rather than asked. Revisitable without ceremony.

**[DD-I18N-7] `i18next` + `react-i18next` go in (dev: `i18next-parser`).** `DD-I18N-1` already ruled the library; adding the dependency is mechanical. ⚑ **Via `scripts/relock.sh`, never `npm install` on macOS** — the lock is not reproducible from a Mac (`@emnapi/*` pruning).

**[DD-I18N-8] The translation content pass runs in parallel from step 2, not in slot 6.** Measured at ~1,940 call sites / ~1,170 distinct strings. It depends on strings existing, not on tasks/meetings/work-orders shipping, so slot 6 serialises weeks of work behind things it does not need. **Amends the sequence on #450.**

**[DD-TASK-6] Project hard-delete keeps `on delete cascade`.** Answers #527 item 4. Orphan tasks sitting in My Tasks with no project are worse than tasks that are gone; a mis-deleted project is a restore problem, not a task-model problem.

⛔ **[DD-TASK-7] RETRACTED same day (2026-08-21), before anything was built on it.** It said a project-less task may not have subtasks, inheriting `docs/specs/first-class-tasks.spec.md`'s stated default. The owner challenged it — *"spec is written by LLM so can be inherent assumption without basis"* — and the challenge was correct. **The shipped behaviour stands: two project-less tasks may be parent and child.**

Checked before retracting, and nothing broke:
- **The rule is satisfied, not evaded.** Two project-less tasks *are* in the same non-project; `null is distinct from null` → false is the correct reading of "parent must be in the same project", not a gap in it.
- **No visibility widening.** `0199`'s select policy admits `project_id is null` **or** any project in the caller's org — org-wide either way.
- **No effect on any computed figure.** Since `0141`, a task with a parent is excluded from milestone counts, `delivery_pct`, S-curve and Gantt.
- **No dangling rows.** `parent_task_id` is `on delete cascade` (`0140:38`).

⚑ **The lesson worth keeping: a spec default is not evidence.** This one was recorded as a ruling and turned into a build ticket on the strength of the migration header agreeing with the spec — both written by the same kind of author, neither citing a consequence. The question "what actually breaks?" was not asked until the owner asked it.

⚑ **What the check DID surface, unrelated to NULL and pre-existing:** nothing revalidates *children* when a **parent** changes project. `tasks_check_parent_same_project` is `before insert or update` on the row carrying `parent_task_id`, so moving a parent from project A to project B leaves its children in A — the invariant the trigger exists to hold, broken through a path it never fires on. True for ordinary project tasks since `0140`.

**[DD-MTG-6] The `crm_activities` `'Meeting'` kind survives, re-scoped.** Answers #527 item 9. It becomes the **lightweight touchpoint log** — call, email, site visit. The meeting module owns anything with attendees and minutes. The Contacts page stops advertising "log a meeting" and links across instead. Retiring the kind would delete real history for a distinction users do want.

**[DD-MTG-7] A PM gets no automatic read across their project's meetings.** The share panel **pre-suggests the project's PM** as a one-click add. A blanket project-scope grant re-opens exactly what `OD-MTG-1` closes — the peer's minute becomes readable by a PM who was not there — and project scope is a much wider net than it sounds. One-click sharing makes inclusion a decision someone made rather than a default nobody noticed. ⚑ The owner may widen this; it is the one direction that stays cheap.

**[DD-CUR-7] Demo/staging rows backfill `tax_treatment` as `exclusive`.** ⚑ **CORRECTED 2026-08-25 — this entry misquoted `OD-TAX-1` and the misquote was live for four days.** It said the value is required per row *"with no form pre-selection"*. `OD-TAX-1` §1 says the opposite: the org-wide `default_tax_treatment` **PRE-SELECTS ONLY** — it may fill the control when composing a NEW row, while the stored per-row value stays authoritative and is never re-derived at read time. The requirement is that a row *states* its basis, not that a human types it from scratch every time. #548 was built against this entry and the stale wording had to be corrected mid-build.

The backfill itself stands: the existing demo rows needed a value, and `exclusive` is the common Indonesian B2B quoting shape, so screenshots seed a plausible example rather than a claim about a real contract.

**[DD-OPS-9] #499 reduces to its documentation half.** Owner ruling: hosting spend approval and the WIB support-window staffing are **not route decisions and are not planned on this map**. The Director delivers the system requirements, the credential-rotation runbook, the backup/restore procedure and the `docs/environments.md` production section; provisioning and commercials are the owner's and are dropped from the map.

---

## OD-TASK-2 — a subtask follows its parent between projects (owner, 2026-08-21)

Raised by the owner while retracting `DD-TASK-7`: *"when parent task gets transferred, from a 'default'
project to 'actual' project, children task should also transfer right?"* **Yes.**

**A subtask has no independent project identity** — it exists only in relation to its parent. And
refusing the move instead would fail the ordinary "file this `My Tasks` item into a project" workflow
for a reason the user cannot act on. So a `project_id` change **cascades down the subtree**.

⚑ **Not implemented, and pre-existing rather than introduced by `0199`.**
`check_tasks_parent_same_project` is `before insert or update ... for each row` bound to the row
*carrying* `parent_task_id` (`0140:66`, body replaced at `0199:251`) — it fires on the child, never on
the parent. Moving a parent from project A to project B silently leaves its children in A, and has done
since `0140`. Low severity (org-wide reads either way; `0141` excludes subtasks from every rollup; the
org floor holds), tracked as [#550](https://github.com/ariefsaid/PMO/issues/550).

---

## Batch re-check — every ruling of 2026-08-21 held to "what actually breaks?" (Director, 2026-08-21)

The owner directed that the `DD-TASK-7` test be applied to the rest of the batch. Each claim was
checked against code rather than against the document that asserted it. **Two claims were wrong and one
collision was missed.** The rulings' outcomes all stand; two of their *reasons* do not.

**[VERIFIED] `OD-XING-1`'s falsification of `DD-XING-3` is grounded in code, not in a spec.**
`erpnext-sweep/index.ts` scopes timesheet candidates to `approved_at >= activated_at` and states in
comment that *"Hours approved BEFORE the org connected ERPNext are deliberately out of scope"*; the
budget path confirms *"Nothing writes a `budget_version_erp_mirror` row before the dispatch"*. Both
claims read as written. This is the one ruling in the batch that cited running code from the start.

**[CORRECTED] `DD-MTG-6`'s stated reason was false.** It was justified on #527 as *"retiring it would
delete real history"*. There is no real history: the only `'Meeting'`-kind rows in the tree are **8 rows
in `supabase/seed.sql`**, and no client is live. **The ruling stands on a different reason** — a logged
touchpoint and a minuted meeting are different records with different lifecycles, and collapsing them
forces every one-line "called Acme" into a document with an attendee list. Corrected in
`docs/specs/meeting-module.spec.md` §8.1.

**[DOWNGRADED] `DD-TASK-6` is a preference, not a forced move.** Verified that **nothing in the schema
references `tasks` except `tasks.parent_task_id` itself** (`0140:38`), so `on delete set null` would not
dangle anything either — both options work cleanly. Cascade stays because a project-less task should
mean "never had a project", never "outlived one". Project hard-delete is Admin-only restrictive
(`0052:27-30`) and soft-archive is the normal path (ADR-0018), so the ruling governs a rare path.

**[CORRECTED] #527 item 8's premise was overstated.** It claimed `tasks_insert` *"denies INSERT
outright"* while ClickUp owns the domain. `task_domain_externally_owned(NULL)` returns `false` by
construction (`0199:77-78`), so a **project-less** task is insertable regardless; the denial binds only
on tasks carrying a project. `OD-TASK-1`'s outcome is unchanged — ClickUp is not used at RIS — but the
reasoning must not be reused.

**[NEW — a collision the batch created and did not notice] An `Engineer` cannot create a task.**
`tasks_insert` (`0199:116-121`) lists only `Admin`/`Executive`/`Project Manager`/`Finance`. `OD-MTG-1`
rules every role including `Engineer` may minute meetings, and a meeting's `/action` creates a task —
so **an Engineer minuting a site meeting cannot create its action items**, and the day-1 feature fails
for the day-1 author. #527 item 6 was framed as the *CRM* surface and nobody joined the two policies.
Tracked as [#551](https://github.com/ariefsaid/PMO/issues/551); the recommendation there is to widen
only through the meeting path (a task carrying a `meeting_id` the caller attended), not to add
`Engineer` to the role list wholesale.

**[VERIFIED] `DD-I18N-7`** — `pmo-portal/package.json` has no i18n package of any kind. **`DD-I18N-8`'s
size figures** rest on a stated, reproducible method (spec §3) and survived an independent narrower
recount.

⚑ **The class this exercise is guarding against.** Four of the batch's rulings were argued from a
document — a spec default, a migration header, a ticket's restatement of a spec — and one of those
documents *contradicted itself* (`first-class-tasks.spec.md` FR-FCT-022 said "allow", its §8 said
"default to forbid"). **Two documents agreeing is not a second source when the same kind of author wrote
both.** Before a stated default becomes a ruling: name the consequence, and read the code that produces
it.

---

## DD-TASK-8 — an Engineer may create and edit tasks; `tasks.created_by` is added to make it coherent (Director, 2026-08-21)

**Question.** Why can an `Engineer` not create a task? Raised by the owner on reading #551: *"they should be able to from RBAC perspective, right?"*

### There is no reason on record. It is inherited boilerplate.

Traced: the role list `('Admin','Executive','Project Manager','Finance')` originates in
**`0002_rls.sql:93-97`** — the original RLS bootstrap's `tasks_write` policy, `FOR ALL`. `0093:69`
split it per-command for the ClickUp flip and **carried the list verbatim** (its comment describes the
split and the external-ownership guard, never the roles); `0146:42` states *"task RLS gates (re-created,
never edited in 0093)"*; `0199:116` copied it forward again.

**No `OD-` or `DD-` has ever justified it.** Every recorded `Engineer` ruling covers something else —
procurement scoping (`OD-W2-1/2`), timesheet approval (`OD-W2-2`), the finance-chrome demotion whose
own text sets the **Engineer default tab to Tasks** (`OD-W5-C3-A`). The FE is narrower still:
`policy.ts:90,185` allows `task.create` to `Admin`/`Executive`/`Project Manager` only.

⚑ **This is the `DD-TASK-7` class again, one layer down.** There, a spec default was mistaken for a
ruling. Here, four migrations agreeing with each other was mistaken for a decision — and #551's first
recommendation ("widen only through the meeting path") was a design built *around* a restriction whose
provenance had not been checked.

### Ruling: widen it.

**An `Engineer` may create tasks, and may edit tasks they created or are assigned.**

**The one substantive objection, and why it fails.** A **top-level, unarchived task carrying a
`milestone_id`** moves `delivery_pct`, milestone counts, the S-curve and Gantt (`0141:43,77`,
`0145:43,78` — subtasks and archived tasks are excluded, and the rollup joins on `milestone_id`, not on
`project_id`). So Engineer-created tasks can move the PM's number. **But if the delivery percentage only
counts tasks that privileged roles typed, it measures administrative attention rather than delivery.**
An engineer recording real work *should* move it. The control that belongs here is attribution and
visibility, not a write ban.

### Two consequences that make this more than a role-list edit

1. **`tasks_update` must widen with `tasks_insert`.** An `Engineer`'s only update path today is
   `tasks_update_own_status` (`0199:140-144`) — status, on a task assigned to them. Widening insert
   alone produces a user who can create a task and then not rename it. Incoherent; they widen together.
2. ⛔ **`tasks` has no `created_by` column.** Only `assignee_id`. So "a task you created" is not
   expressible, and an `Engineer` creating a task assigned to someone else would lose write access the
   instant they saved. **Add `created_by uuid references profiles(id)`, stamped by a `BEFORE INSERT`
   trigger from `auth.uid()`, never accepted from the client** — the same shape as the `org_id` stamp.

### What stays narrow

- **Delete stays with the existing roles.** Destructive, ADR-0019, and nobody asked for it.
- **The FE may remain stricter than RLS** where a surface wants it (ADR-0016) — but `policy.ts`'s
  `task.create`/`task.edit` should widen to match, or the affordance is invisible to the role the
  ruling exists for.
- **External ownership still denies.** `not task_domain_externally_owned(project_id)` is unchanged;
  this ruling does not touch the ClickUp guard.

### Test note

⚑ **Mutation-check the attribution, not just the allow.** A fixture where the Engineer is both creator
and assignee **cannot tell `created_by` from `assignee_id`**. Every case needs an Engineer-created task
assigned to *someone else*, and an Engineer-assigned task created by *someone else*, with both asserted
writable — then break each disjunct and confirm the matching case reddens.

**Supersedes** #551's original narrow recommendation. Related: `OD-MTG-1` (the collision that surfaced
it), `OD-W5-C3-A`, ADR-0016.

---

## DD-I18N-9 — the completeness gate ships in TWO stages, and the route list is additive (Director, 2026-08-24)

**Owner ruled option 1**, on the SSSF planner's blocker for #547. The planner refused to build and was
right to: `FR-L10N-042` / `AC-L10N-041` require a key present in `en` and absent from `id` to fail
`npm run verify`, while spec §1 ships this slice with **`id` empty by design**. Every key is missing
by construction, so "verify green" and "Bahasa out of scope" cannot both hold. **Both demands were in
the Director's brief** — the contradiction was authored here, not discovered in the spec.

### The ruling

**Stage 1 — ships with #547.** The gate checks the **`en`** side only: every string the UI renders is
extracted, and no orphaned key survives pointing at text that no longer exists. Green on day one, and
a real check — orphan drift is the failure that makes a catalogue quietly lie about its own coverage.

**Stage 2 — ships with the Bahasa content, not before.** The `id`-completeness check becomes
merge-blocking **in the change that populates `id`**, so it is green the moment it exists. Until then
`FR-L10N-041`'s English runtime fallback carries a missing key, which `OD-I18N-1` already permits.

⚑ **Why not simply relax the gate:** `FR-L10N-042`'s own text says the forgiving runtime is affordable
*only because* the gate makes gaps unshippable — "the two rulings work as a pair or not at all." A gate
switched off indefinitely breaks that pair silently. Staging keeps the pair intact by making each half
arrive with the thing it guards.

### The route list — the second blocker, settled the same way

`OD-I18N-1` requires the gate to read an **explicit route list**, not a glob. The launch scope on map
#450 is a list of **features** (i18n · tasks · meetings · work orders), and the meetings and
work-order screens **do not exist yet**, so their routes cannot be named. Picking a subset of today's
routes would silently narrow the owner-set scope; inventing future paths would create a contract
nobody owns.

**Ruling: the list is a file a person can read, it starts as the launch-scope screens that EXIST
today, and every new launch-scope feature ADDS its own route as it ships.** Additive and owned, never
guessed. ⚑ The obligation lands on each feature's slice — a launch-scope screen that ships without
adding its route has silently shrunk the gate, so its own PR must add the line.

**Amends** spec §1 / `FR-L10N-042` / `AC-L10N-041` / §6 traceability / §8.2. Revisit if the Bahasa
pass finishes before the framework, which would make staging pointless.


---

## DD-TASK-9 — Engineer-created tasks moving `delivery_pct` is accepted, on the strength of enforced attribution (Director, 2026-08-24)

The #551 security audit proved an Engineer can move any project's reported completion by creating
tasks on its milestones and marking them Done — unbounded, not scoped to their own work. **Ruling:
accepted as the intended consequence of `DD-TASK-8`** ("a percentage that only counts tasks
privileged roles typed measures administrative attention, not delivery"), **because the compensating
control the ruling named is now real**: `created_by` is trigger-stamped, immutable on UPDATE for
every actor including `service_role` (`0204` §1b), so every task that moves the number carries an
unforgeable author. Revisit if abused in practice — the fix then is visibility (surface author on the
rollup) or a milestone-membership bound, not a write ban.

---

## DD-MTG-8 · DD-MTG-9 — two rulings the #526 spec review forced into the open (Director, 2026-08-24)

**[DD-MTG-8] `/action` is an informed authoring act, never a silent copy.** The review's sharpest
find: the first build copied the minute line verbatim into `tasks.name`, and `tasks_select` is
org-wide — so text protected by the attendance-keyed read model leaked into a column the excluded
peer and the excluded PM can read, at write time, irreversibly. **Ruling: `/action` opens the
standard task-create modal, prefilled from the line and fully editable.** The author consciously
publishes exactly the text they choose into the org-visible task system — identical in kind to typing
a task name by hand, which no ruling restricts. The alternative (placeholder-only names, FR-MTG-017
read literally) makes My Tasks a wall of "Action item" and was rejected; FR-MTG-017's placeholder
remains the empty-line fallback. ⚑ The privacy boundary is the HUMAN's choice at the modal, and the
modal is what makes the choice real.

**[DD-MTG-9] The v1 scope reduction is recorded HERE, not in a code comment.** Shipped v1: action
items are discovered by `tasks.meeting_id` (the relational seam), the notes body is flat typed-text
blocks, templates are a flag + list filter. **Structurally out of v1, spec amended to match:** the
`actionItem` document block and everything downstream of it — FR-MTG-003/004/006's `props.taskId`
shape, FR-MTG-018..021 (block-delete vs task-delete, tombstone rendering, paste = two refs, template
copy-on-create with emptied `taskId`) and AC-MTG-001..008. These are not deferred polish; with no
block in the document they are structurally moot. Revisit only if a ruling brings the in-document
block back, and then as a fresh design — DD-MTG-2 (no task-state copies in the note) still binds it.
Copy-on-create for templates is deferred WITH the block. ⚑ A scope cut that lives only in a code
comment is invisible to the next spec reader; this entry plus the spec amendment is the fix for that.

---

## DD-MTG-10 — the BlockNote minutes editor and the `actionItem` block are IN (Director, 2026-10-06, #805)

**Reverses the editor half of `DD-MTG-9`.** #526 shipped a line-per-block editor "as scoped by the brief"
with no ruling behind the cut; the owner filed #805 to build what the spec said. Minutes are taken live,
and a line editor (no headings, lists, slash menu or paste-from-docs) sends people to take notes elsewhere.
Built on the `DD-MTG-9` terms — *a fresh design under `DD-MTG-2`*:

- **`meetings.notes` v2 = BlockNote `Block[]` verbatim**; `notes_schema_version` is **derived by the
  trigger from the document's shape** (2 when the array is empty or any element carries `children`, else 1)
  — still server-written, never client-set (FR-MTG-005). Migration `0254` also makes `notes_text` collect every
  text run once from both shapes (`strict $.**.text`, FR-MTG-008).
- **v1 notes upgrade one-way on load** (`upgradeNotes`): each line becomes a paragraph with the same text; the
  next Save writes v2. No data migration over live rows.
- **The `actionItem` block is atomic** (`content:'none'`, `props:{taskId}` only — the spike's `content:'inline'`
  copy of task state is exactly what `DD-MTG-2` forbids). It renders the live `tasks` row, tombstones when it
  no longer resolves, and deleting/pasting it never writes. `DD-MTG-8` stands: `/action` opens the prefilled
  task-create modal and the block is inserted with the created task's id; the item is hidden when tasks are
  externally owned (§8.5).
- **Palette without media** (FR-MTG-022): image/video/audio/file blocks are omitted from the schema, and
  `updateMeeting` refuses any `data:` URI as a backstop.
- **Still out:** template copy-on-create (FR-MTG-021, deferred with templates), attachments, autosave.
- **Bundle:** the editor is a lazy chunk (`React.lazy` in `MeetingDetail`); its Tailwind utilities ship in
  that chunk's CSS rather than `index.css`, so the initial route bundle is unchanged (measured in #805).
  BlockNote ships no Bahasa dictionary, so `src/components/meetings/minutesDictionary.ts` is the `id` one.
- **No check list; "Action item" is the first palette entry (Director, 2026-10-06, rendered review of #863):** the check-list block is withheld from the slash menu and the block-type picker — it looks like a to-do but never becomes a task; `/action` on a line that has text REPLACES that line with the block (the modal is prefilled from it), so the minutes never show the same words twice.

---

## DD-TAX-2 — the contract-value SoD editor keeps its empty treatment, deliberately (Director, 2026-08-25)

**Question raised by #548's build.** `OD-TAX-1` pre-selects on NEW rows and shows the stored value when
editing an existing one. The contract-value SoD editor edits an existing project — so should it seed
the treatment from the row? `#513` deliberately refuses to, and its test pins that.

**Ruling: keep it empty. #513's reason survives `OD-TAX-1`, and this is the one surface where it
matters most.** `0197`'s backfill wrote `'exclusive'` onto **every** existing project — so a stored
marker on an old row may be an artifact nobody chose, not a decision anyone made. Seeding the editor
from it would launder that artifact into a re-confirmed answer at the exact moment someone is
changing a contract value under separation of duties.

⚑ The asymmetry is the point, and it is narrow: **pre-select where there is no prior answer** (a new
row — the org default is a genuine starting point); **re-ask where the prior answer may be an
artifact and the write is a money-SoD act.** Everywhere else, editing shows the stored value.

Revisit when the backfilled rows are gone — at that point a stored treatment is always a real choice
and the asymmetry stops earning its keep.


---

## DD-TAX-3 — `OD-TAX-1` §2's reach, stated: a figure states its basis only where the row HAS one (Director, 2026-08-25)

`OD-TAX-1` §2 says every money figure carries `incl./excl. PPN`. #548's build met that everywhere a
row actually carries a treatment, and the spec review correctly refused to let the three exceptions
pass as silent omissions. Recording them so the next reader does not re-derive the question:

**1. Budget lines — the ruling over-reaches; no column exists.** `tax_treatment` lives on
`sales_invoices`, `procurement_invoices`, `projects` and `work_orders`. No budget table has one, so
there is nothing to state. **Not a gap to fill by inference** — a budget line's basis would have to
be *recorded*, which is a schema change and a separate decision about whether budgets are even
quoted on a tax basis. Until someone asks, budget figures stay unlabelled.

**2. Work-order values — deferred with their UI, not skipped.** `work_orders.tax_treatment` is
`not null`, so the row always has one; the surface that renders `order_value` shipped in #566 and
already labels it. Nothing outstanding.

**3. The sales-pipeline LIST — was blocked; CLOSED by #578 (migration `0208`).** `get_sales_pipeline()`
did not project the column, so the FE had nothing to render. ⛔ Deriving the label from the org default
there is exactly what §1 forbids — a bare number is honest; a guessed label is a confident lie about
someone's contract — so the fix was to carry the basis in the projection, not to infer it. `0208` adds
`tax_treatment` per row (no stage aggregate gains one: a cross-deal total has no single basis, the same
reasoning `0201` applied to `currency`), and the list, kanban and Lost column now label from the row.
The pipeline **lens**
is different — its row does carry the treatment (`OPPORTUNITY_COLUMNS` includes it) — and #548
labels it, including the "Booking … to contract value on win" sentence, because that is the figure
that becomes the drawdown ceiling.

⚑ **The general rule this settles:** §2 binds wherever the row carries a treatment, and nowhere else.
Where it does not, the honest render is nothing at all — never a value inferred from a setting.

---

## OD-MTG-3 — the author may archive their own minute; hard delete stays Admin-only (owner, 2026-09-02)

Raised as [#572](https://github.com/ariefsaid/PMO/issues/572) from the #526 quality review: the FE gated
archive **and** delete to Admin (`policy.ts` `meeting.archive`), while RLS (`0205` §3) already lets the
author stamp `archived_at`. Owner's call: **option 1 — the author may archive their own minute; Admin may
archive any.**

**Why:** `FR-MTG-016` makes soft-archive *the normal path* for retiring a meeting, and `OD-MTG-1` makes
minuting everyone's job — so the person who wrote the minute must be able to retire it without finding an
Admin. Nothing breaks: archive is reversible (ADR-0018), RLS already permits exactly this write, and the
FE merely stops being stricter than the server for no reason.

**Unchanged:** `meeting.delete` stays `allow(ADMIN)` — hard delete is destructive and Admin-only
everywhere (ADR-0019). The FE `archive` gate becomes the same author-or-Admin predicate as `edit`.

---

## DD-OPS-10 — a v16 ERPNext TEST instance exists for RIS; v16 is the target major, conditional on the dry-run (Director, 2026-09-02)

**Fact:** on 2026-09-02 the owner provisioned a free-tier Oracle ARM VM (1 OCPU / 6 GB; coordinates
owner-held, deliberately not in this repo) and the Director installed **ERPNext v16.33.0** on it —
frappe_docker `pwd.yml`, Caddy + Let's Encrypt in front, app port bound to localhost, 4 GB swap. It
is reachable and the Administrator login works. Owner memory holds the runbook.

**What it is:** a **test instance**, not the production one `DD-OPS-2` describes. It is `pwd.yml`
(upstream: non-production), one OCPU under the 4-vCPU floor, no offsite backups, and a stand-in
hostname. It is enough to prove the adapter against and to let RIS's accountant shape a company.

**Rulings:**
1. **RIS targets v16, not the `v15.94.3` pin.** `DD-OPS-5` priced in "one major upgrade inside this
   client relationship" because v15 reaches EOL end-2027; starting RIS on 16 removes that upgrade
   and its re-proof. **Conditional:** the crossing dry-run ([#481](https://github.com/ariefsaid/PMO/issues/481))
   run against this instance *is* the v16 re-proof of the adapter contract. A v16 break the adapter
   cannot absorb in a small change → reinstall at `v15.94.3` (an hour) and `DD-OPS-2`'s pin stands.
   The dev bed's pin moves with whatever this decides.
2. **`DD-OPS-2`'s production bar is unchanged** — `compose.yaml` layout, nightly offsite dump with a
   rehearsed restore, the rotation runbook. This box becomes RIS's production only after being rebuilt
   that way; whether the free-tier box itself is acceptable for a client's books is the owner's ops
   call (`DD-OPS-9`), not a route decision.
3. ⚑ **Nothing in shipped code refuses a major.** `external_org_bindings.version_major` is stamped
   and reported, never compared against a supported set — the "version-handshake proof" in
   `docs/environments.md` is a *manual* test, not a runtime gate. Do not assume the seam will stop a
   wrong version; the dry-run is the only check.

**Next on the route:** make the instance Connect-ready and run the dry-run against it — ticketed on the
RIS map. RIS's own contribution is the accountant's inputs (`DD-OPS-3`): account codes, fiscal-year
convention, the PPN encoding, and the 2025 sheets for [#546](https://github.com/ariefsaid/PMO/issues/546).

---

## OD-TS-5 — the approvals queue shows only what the viewer can actually approve (owner, 2026-09-02)

Raised as [#558](https://github.com/ariefsaid/PMO/issues/558): `listTimesheetsAwaitingApproval` lists
every `Submitted` sheet except the viewer's own, while `transition_timesheet` authorises a narrower
population — so a viewer is offered an Approve the server refuses. Owner's call: **the server is right;
the queue filters to it.** Signing off hours is the line manager's act; an Admin reassigning
`manager_id` covers an absent manager.

⚑ **Correction to the ticket's premise, so the build does not strip a right:** the approve arm
(`0164` §approve) is **assigned manager ∪ Admin on any sheet (the `OD-TS-4-D` break-glass) ∪ Executive
only when the sheet's owner has no manager**, SoD first. The mismatch is therefore only an Executive
viewing a managed sheet, and a Manager who is not the assignee. The queue predicate is exactly that
population; `OD-TS-1`'s Admin break-glass stays. Server unchanged.

---

## OD-TS-6 — bulk-approve returns to the main approvals view (owner, 2026-09-02)

Raised as [#557](https://github.com/ariefsaid/PMO/issues/557): the split-inbox redesign of
`pages/Approvals.tsx` approves one sheet at a time on a large screen; Select + "Approve N" survived only
in the small-screen `ApprovalsQueue` fallback (behaviour still proven by
`ApprovalsQueue.expand-bulk.test.tsx`). Owner's call: **it fell out of the redesign, it was not
decided — restore it on the desktop view.** A manager's approval round is a batch job; one-at-a-time
is the *review* path, not the default. The preview pane stays for reading a sheet; the list gains the
same Select toggle / checkboxes / "Approve N" the fallback has. Bulk respects `OD-TS-5`: only sheets
the viewer can approve are listed, so a bulk action never includes a row the server would refuse.

---

## OD-RIS-1 — the first RIS users (owner, 2026-09-09)

Raised as [#624](https://github.com/ariefsaid/PMO/issues/624). Twelve people: **8 Engineer, 2 Project
Manager, 1 line-of-business manager (Executive), 1 project admin / secretary** — the secretary maps to
**Finance** in the current five-role model (the coordination + paperwork seat: timesheets, procurement
records, meeting minutes), not Admin; the Admin seat stays with the org's first Admin. **Every workflow
is touched from day one** — no reduced first cut. Consequence for the readiness map (#618): the
second-org walk (#622) and the second-org e2e run (#621) cover the whole portfolio, not a launch subset,
and the Engineer path (timesheets, tasks, minutes as attendee) carries the most seats.

## OD-RIS-2 — invites ride Supabase's built-in relay for now (owner, 2026-09-09)

Raised as [#625](https://github.com/ariefsaid/PMO/issues/625). Owner: "ride the Supabase first." No
custom SMTP or sender domain before RIS's users come in; the built-in relay (rate-limited, generic
sender) carries the twelve invites, spaced to its limit. A branded sender is a later, separate step.

## DD-OPS-11 — ERPNext v16 is confirmed for the RIS target; the adapter contract holds on v16.33 (Director, 2026-09-14)

**[DD-OPS-11]** `DD-OPS-10` provisioned a v16.33 test instance and `#590` asked for the v16 re-proof of the adapter
contract before committing to it. The proof ran 2026-09-14: the shipped connect path (`external-connect` →
`external-set-company`, served locally from `dev`) activated a binding against the v16 site with `version_major = 16`,
and the crossing dry-run (`#481`: `AC-TSP-022` ×5 + `AC-XING-001/002/003`, 18 served assertions) passed against it
with no v16 break. Consequences: `SUPPORTED_VERSION_MAJORS = [15, 16]` (shipped in `#650`) is the ruling — 16 is the
RIS target, 15 stays supported for the local dev bed until it is re-provisioned (a chore, not a gate). The v16-only
delta observed: the Company doctype no longer carries `default_bank_account` (activation maps it to "no default";
the payment-entry body falls back to the cash account). `DD-OPS-2`'s v15 pin is superseded for the target.

## DD-I18N-10 — a spreadsheet's binary float noise imports as its cent value; a third decimal is still refused (Director, 2026-09-28)

**[DD-I18N-10]** Raised in #684. The neutral import parser (`parseNeutralMoneyInputAtScale`, used by the
budget, project and procurement-cycle imports and by imported tax facts) refuses a value its scale-2 target
cannot store, so a `1.234` cell never silently becomes `1.23`. But a spreadsheet **formula** cell reaches the
importer as the shortest round-trip string of a binary double: `=1234.5+0.06` arrives as `1234.5600000000002`.
That tail is float arithmetic, not a digit anyone typed, and refusing it made an ordinary summed sheet fail
to import with a precision error the user cannot see in their own cell.

**The rule.** An imported value that does not fit the target scale exactly is accepted **only** when it lies
within `max(1e-9, 5e-16 × |value|)` of a value at that scale, and it is then **normalised to that value** — the
written number is `1234.56`, never the noisy double. Anything further away is still refused before any write.

- **Why a relative arm, not a flat 1e-9.** One formula's noise grows with magnitude: `=10000000.1*3` is
  `30000000.299999997`, 3.7e-9 from 30000000.30 — past any flat bound small enough to be safe. `5e-16 × |value|`
  is about 2.25 machine epsilons (2–4.5 units in the last place), enough for a short formula's accumulated
  rounding; a sheet whose noise exceeds it (a very long running sum) is refused, which is the fail-closed side.
- **What is guaranteed: a third decimal is refused.** Every money column is `numeric(14,2)`, so |value| < 1e12
  and the tolerance stays below 5e-4, while a genuine third decimal sits at least ~0.00088 from its nearest cent
  even after double rounding at that ceiling. `1234.567` and `999999999999.991` are both still refused.
- **What is not guaranteed: a fourth or later decimal.** The tolerance is the same size as those digits, so they
  are refused only while they exceed it. A digit within the absolute arm (10th decimal onward, e.g.
  `1234.5600000001`) is absorbed at any magnitude, and a fourth decimal is absorbed once `5e-16 × |value|`
  reaches it — `300000000000.0001` imports as `300000000000.00`, while `100000000000.0001` and `1234.5601` are
  refused. At that magnitude a double cannot resolve a fourth decimal reliably anyway (its spacing near 1e12 is
  ~1.2e-4), so the snapped cent value is the closest faithful reading of the cell.
- **Imports only.** On-screen money entry keeps exact-scale validation (DD-I18N-3/6): there every digit is one the
  user typed, so `1234.5600000000002` typed into a form is refused.

Proof: `src/lib/format.moneyPrecision.test.ts` (noise snapped under both viewer locales; genuine precision
refused across the range) and the budget import test (the written line item carries `1234.56`). Mutation-checked:
widening the absolute bound to 0.01, or raising the relative bound to 1e-14, turns the refusal tests red; setting
the relative bound to 0 turns the large-magnitude noise test red.

## DD-API-1 — the existing REST + RPC surface is PMO's API; MCP is a thin adapter over it (Director, 2026-09-29)

Resolves #722 on map #720. The app already reaches the database only through Supabase REST and RPCs under the
signed-in user's session, and row-level security plus the security-definer RPCs are the enforcement authority
(ADR-0016/0019). A reading of the seed entities (companies, contacts, projects, milestones, tasks, meetings,
activities) found no rule the browser alone enforces that matters for integrity — org, role, money, status and
delete rules all hold in the database; only cosmetic form checks (blank name, email format, date order) are
browser-only, and database checks for them can come later. So there is **no new action layer**: the public API is
a documented allow-list of existing tables and RPCs, called with the user's own token; an MCP server, when built,
wraps that same surface under the caller's token. The assistant's tools stay as they are. Revisit if a second,
untrusted caller class appears.

## DD-API-2 — outside callers sign in through Supabase's own OAuth 2.1 server, as themselves (Director, 2026-09-29)

Resolves #723. A pre-registered public client with PKCE and a loopback redirect; the access token is an ordinary
user session token, so row-level security treats a script exactly like the user's browser. PMO stores no tokens
and holds no signing key. Offboarding and demotion bite immediately because role and org are read live from
`profiles` (`auth_role()`/`auth_org_id()`, 0002) and every policy checks active membership including bans (0095).
Personal access tokens were rejected: they need a service-role mint or a signing key that could forge any user.
Dynamic client registration stays off until an MCP client needs it. Caveats: the Supabase OAuth server is beta and
has identity scopes only (restriction, if ever needed, comes from RLS on the token's `client_id`). **Enabling it on
the hosted project is an owner-gated infrastructure change.**

## DD-API-3 — what outside callers may write first, and how RIS is seeded (Director, 2026-09-29)

Resolves #724. Open first: projects (Lead/Internal), milestones, tasks, meetings, CRM activities, and contacts and
companies while no ERP is connected; budget lines last and into Draft versions only. Stay closed to outside
callers: deletes, `contract_value`, project and work-order transitions, budget activation, and the money RPCs.
No extra server-side approval step for a user acting as themselves — the database rules are the authority; an MCP
client prompts its own human for AI-initiated calls. No rate limit for one trusted owner; add a per-user limit if
an edge proxy is ever built. Seeding runs as an owner-run script under the owner's own token with a dry-run first,
matching existing rows by name and skipping them (only budget lines carry an import key today) — never the
service-role historical loader, which bypasses RLS. **Order matters:** once ERPNext is connected, company and
contact names mirror ERPNext and are read-only in PMO (0097), and once ClickUp is connected the same holds for tasks
(0093) — so seed those before connecting, or let the connection bring them in.

## OD-ID-1 — PMO mints its own record numbers; a client's own codes and the ERP's IDs are separate fields (owner, 2026-10-05)

A client organisation is a tenant of PMO, so its internal numbering (a project-code standard, a group's
order numbers) is **its** data, not PMO's identifier. PMO mints its own human-readable number for each
record; the client may bring its own code, stored and shown alongside; an external ERP mints its own ID,
held in `external_refs`. None of the three is derived from another. For projects this re-scopes #771:
PMO generates the project number; `projects.code` stays the organisation's own code (free text, unique
per org). The same rule already holds for parties (ERPNext `C-######` vs the PMO company).

## OD-REEL-1 — the showreel stays as cut; the product catches up (owner, 2026-10-05)

The showreel is not edited to match today's product. Its unmet promises are built instead, sequenced
around the first client's go-live (map: "RIS go-live and the showreel promise"):
- **Customer invoicing without an ERP** (#784) — build; after the first client is live. PMO must be able
  to run with no ERP.
- **Billing milestones** (#785, with down payment / progress billing #766) — build; after go-live.
- **Assistant reach into invoices** (#787) — build it to work reliably. **The deployed model may be changed
  to one that is strong at tool calling** if the eval harness (ADR-0052) shows the current one can't do
  it; the eval result decides, not preference. This relaxes the earlier binding model choice for this
  purpose.

## OD-SEED-5 — historical projects load at their real stage under the owner; bids load as submitted (owner, 2026-10-05)

For the first client's starting data: won projects load directly (stage, contract value, dates, budget
total) as a one-off Director-run load attributed to the owner — an owner-approved exception to DD-API-3's
"never the service-role loader". Open bids load at their submitted stage, and the owner judges each one
inside PMO's pipeline rather than in the spreadsheet. Budgets come from each project's own budget
workbook. Work orders are left for the client's users to create. Client, end customer and prospect are
**roles** a company plays on a project, not separate kinds of record — in PMO (client / end customer on
the project) and in ERPNext (one Customer record each). A follow-up widens the CLI so these loads stop
needing the Director (#796).

## DD-RCPT-1 — a receipt with tax withheld mirrors ERPNext's own Payment Entry shape (Director, 2026-10-06)

For a same-currency receipt where the client withheld income tax (#762), ERPNext's Payment Entry carries
the **cash** in both header amounts (`paid_amount` = `received_amount` = cash), the withheld tax as a
**deduction** row, and the **gross** as the invoice allocation; the invoice ends Paid with nothing
outstanding. ERPNext forces `received_amount = paid_amount` when the account currencies match, so a test
expecting the gross in `paid_amount` asserts something ERPNext never produces. PMO keeps its own three
facts unchanged — settled amount (gross), cash received, tax withheld — and the journey's goal is
unchanged: invoice settled in full, cash and withholding both recorded. Only the raw ERP read-back
assertion and the synthetic mapper fixture change to ERPNext's real shape; the mapper derives the gross
only from an explicitly marked withholding deduction, leaving other deductions alone.

**DD-DUE-1 (Director, 2026-10-06, #767) — the received date lives in PMO; ERP keeps its own due date.**
ERPNext v16 forbids changing `due_date` or the payment schedule on a submitted Sales Invoice (no
`allow_on_submit`; `base_document.py` refuses it), and refuses a due date past the customer's terms
template even at create. Receipt is learned after submission, so PMO records the received date and shows
due date = received date + terms on the Sales Invoices list and export; it never sends `due_date`. The
value travels to ERP only as `custom_received_date` (created by onboarding, editable after submit) when
an invoice is created or amended. ERP's own AR aging keeps ERP's due date — ADR-0048 keeps ERPNext the
accounting truth, so PMO does not re-derive aging. Known limit: if ERP already carries a received date,
a later sync of that invoice stores ERP's value over a newer one recorded in PMO; revisit with a
field-only update route if it bites.

## DD-MONEY-1..4 — one money language on every surface (Director, 2026-10-16)

The 2026-10-16 trace found six meanings of "spent" and five of "margin" across the project header, Overview,
projects list, Budget tab and dashboards. For an org whose books run in ERPNext, every surface except Project
finances read 0 cost and a 100% margin, and the margin looked healthy. The newest rule (project-finances spec
FR-PFIN-014/017) was applied to its own section only. Owner direction: PMO displays what ERPNext calculates;
unknown is never zero (PRODUCT.md).
- **DD-MONEY-1 — Actual is one figure.** Where the org reads its ledger from ERPNext, a project's Actual is its
  mapped ledger cost (the `project_mapped_actuals` basis, the same as Project finances). Otherwise it's
  `OD-BUDGET-2`'s committed POs. Header, Overview, projects list, dashboards, Budget tab and PM dashboard all
  read that one figure. The never-written `projects.spent` and `budget_line_items.actual_amount` are no longer
  read. This ends `OD-BUDGET-2`'s interim "reads 0 before the procurement module" for ERP-run orgs; its
  committed basis still defines **Committed**.
  *Clarified 2026-10-16 (Director):* "reads its ledger from ERPNext" means the org has an **active ERPNext
  binding** (`external_org_bindings`, tier `erpnext`, status `active`), read through one server helper that
  every surface uses. It is not a domain-ownership row: no `ledger::gl_entries` domain is ever assigned, so
  keying on one silently sent every org, ERP-run ones included, to the committed-PO basis.
- **DD-MONEY-2 — margin means profit.** "Margin" is billed-work revenue less Actual (FR-PFIN-017).
  `OD-MARGIN-1`'s on-hand lens keeps its formula fed by DD-MONEY-1's Actual, but it's labelled as contract
  remaining after cost so far, never "realized margin", because early in a project it isn't profit.
- **DD-MONEY-3 — Committed with ERP purchasing.** When ERPNext owns the org's procurement domain, Committed
  reads "not tracked in PMO yet", never 0, until PMO reads ERP's open purchase orders (follow-up).
- **DD-MONEY-4 — drafts don't drive risk.** `OD-BUDGET-1` stands. A Draft budget never drives spend %,
  utilization, at-risk or pipeline margin; those read "no active budget" instead of 0% or 100%.
Owner may veto any of these; they apply the owner's display-only direction and the signed project-finances spec.

## DD-SETUP-1 — budget categories match cost-of-sales accounts (Director, 2026-10-16)

Each budget category's push account is a cost-of-sales (direct-cost group) account in the client's chart.
Where the chart has none for a category, an account is added in ERPNext rather than borrowing an overhead
account. Overhead-group accounts that the client tags to projects on purpose may join a category as count-only
accounts, so existing project costs still show. One account belongs to one category (FR-BV16-003). At setup,
PMO proposes this from the chart's own grouping and the user confirms once (#1043). First applied by hand for
the first client on 2026-10-16.

## DD-UX-1..10 — declutter audit decisions (2026-10-16)

From the 2026-10-16 declutter audit § Owner decisions (audit since deleted; the decisions live here). 1 and 2 were agreed by the owner; 3–10 are
Director decisions within PRODUCT.md's principles.
1. The dashboard spend bar is renamed "Spending vs contract" now. A budget-usage bar follows once budgets are active.
2. Each project shows one money summary (contract, spent, billed, received), drilling into spending, forecast
   and billing. Missing data says why, never 0.
3. Sales keeps its place in navigation, and Approvals becomes reachable from every screen before any destination
   is removed.
4. Integration setup is guided inside PMO: proposed matches, reviewed by the user, recoverable by an operator.
   Clients never need ERPNext access.
5. No silent identity or account reassignment. The first consequential match is reviewed; unchanged links
   maintain themselves, and only ambiguity or new exceptions resurface.
6. "Send an invoice" means the approved-PDF handoff with delivery and received states. Integrated email
   delivery is a new capability and needs owner sign-off when proposed.
7. Project billing starts from one entry with a business-labelled method choice. Contract, work-order and
   quantity billing stay underneath.
8. Phone gets daily parity: check money, approve, record time and receipts. Bulk configuration stays
   desktop-first but never dead-ends a phone user.
9. Plain business labels on screen, with accounting and source detail on demand. Actual, Committed and Margin
   follow DD-MONEY-1..4.
10. An expense claim starts from the receipt or first line, with the same approval route and evidence rules.

## DD-OPS-12 — RIS stays on ERPNext v16; the budget push is rebuilt for v16 (owner, 2026-10-15)

**[DD-OPS-12]** `DD-OPS-11`'s re-proof never exercised the budget push. On 2026-10-15 the production sweep's
Material Request 417 (#1034) led to a full v16 check: every PMO push body, built by the shipped `toBody` builders,
inserted and submitted on a v16.33 copy site inside a rolled-back transaction. **15 of 16 kinds pass; only `Budget`
breaks** — v16 stores one Budget per account (header `account` + `budget_amount`), replaces `fiscal_year` with
required `from_fiscal_year`/`to_fiscal_year`, and adds a required `distribution_frequency` (#1033). By `DD-OPS-10`'s
condition this break is not small, so the owner chose between reinstalling at v15 and rebuilding the push.
**Ruling: stay on v16 and rebuild the budget push** — the break is contained to one doctype, the 2025 books stay
where they are, and the v15 end-of-life upgrade is avoided. Until it ships, an org on v16 cannot activate a budget
(activation awaits the push). The rebuild keeps v15 working for the local dev bed (`SUPPORTED_VERSION_MAJORS`
unchanged). Lesson: a version re-proof must run every push body, not only the crossing journeys.

## DD-ERP-SITE-1 — one ERP site serves one PMO org (Director, 2026-10-06)

PMO assumes an ERPNext site is connected to at most one PMO org. Customers, Suppliers and their Contacts
are site-wide masters in ERPNext, so two orgs sharing a site would each adopt the other's parties and the
contacts' personal details. Adoption is fail-closed per org (a contact is adopted only when every link
resolves to this org), but that does not stop shared masters reaching both. Until a second org needs a
shared site, connecting a site already bound to another org is unsupported; revisit with a site-ownership
rule if that case appears.

## DD-APR-1 / DD-APR-2 — spend approval routing defaults (Director, 2026-10-06)

For approval routing by budget (#803; spec `docs/specs/approval-routing-by-budget.spec.md`, ADR-0075):
- **DD-APR-1 — either one approves.** When a request routes to the senior approver set (overhead, or over the
  project's budget line), one signature from any member of the set is enough. Revisit if the client wants both.
- **DD-APR-2 — one line, all years.** "Within budget" compares against the project's active budget line for the
  category across all fiscal years combined, the same basis spend is already counted on.

## DD-MMP-1..6 — monthly management pack (Director, 2026-10-06)

Accepted as proposed in `docs/specs/monthly-management-pack.spec.md` §3 (#765, ADR-0076): recognition on the
billing basis with an optional month-end percent complete (DD-MMP-1); planned revenue = net contract value
straight-line by calendar day between start and end (DD-MMP-2); unbilled is a running balance, backlog per
month, neither clamped (DD-MMP-3); read by the existing revenue read set (DD-MMP-4); every figure net of tax
in the contract's own currency, totals per currency, never converted (DD-MMP-5); the pack is a management
estimate and never writes to the ERP (DD-MMP-6).

## DD-APR-3..5 — approval routing closes its own escape hatches (Director, 2026-10-06)

Refines the #803 routing (ADR-0075) so the inputs that decide a route cannot be steered by the person the
route favours:
- **DD-APR-3 — a budget you just changed doesn't route to you.** When the project's active budget version was
  activated by the person deciding, or after the request was submitted, the request goes to the senior set.
- **DD-APR-4 — a configured senior set that nobody can act on means Admin, not everyone.** The flat role matrix
  is the fallback only when no senior set is configured at all; once one exists but has no eligible member,
  only an Admin may decide (break-glass, audited).
- **DD-APR-5 — amounts route up, never down.** A negative header or line amount sends the request to the senior
  set, and a request never counts below zero in the budget-used sum; NULL amount or route defaults to senior.

**DD-BAM-1..6 (Director, 2026-10-06, #768) — several ERP accounts per budget category.** Ruled as proposed in
`docs/specs/budget-account-map-multi.spec.md` §0: keep the eight categories (travel, accommodation and field
accounts map under an existing category; adding categories waits for an owner call) · a push-target flag on the
existing map, at most one per category, an account still in at most one category · a category with accounts but
no push account blocks the push like an unmapped one · moving the push account never re-pushes an existing
budget · actuals already sum every mapped account, no RPC change · ERPNext's overspend warning watches only the
push account (accepted; the default is warn, not block).

**DD-AIN-1..9 (Director, 2026-10-06, #787) — the assistant's invoice reach.** Ruled as proposed in
`docs/specs/assistant-invoice-reach.spec.md` and ADR-0079: one coarse tool per journey (`whats_overdue`,
`draft_invoice`) resolved on the server before the approval card · overdue = past due today in the user's
zone · visibility follows existing RLS roles (Engineer own tasks; PM their projects; Admin/Executive/Finance
the org; invoices only with Revenue on) · only Finance and Admin may draft through the assistant, the same rule
as the form, Draft only, never submitted · Issued/Closed work orders invoice at their pre-tax value, milestones
need a stated amount · one invoice line · what the user approves is what is saved · the overdue list is
server-written · reminders to others are out · eval bar 9 of 10 runs per journey, with a server switch to turn
drafting off. The live eval needs an owner-approved deploy of the agent functions.

**DD-EXP-1..11 (Director, 2026-10-06, #775) — expense claims and cash advances, phase A (PMO-only).** Ruled as
proposed in `docs/specs/expense-claims.spec.md` and ADR-0078: one record, kind claim|advance; approval calls the
shipped spend routing (0243) — approved/paid claims count against the budget line, advances never do · four
server-enforced separations even for an Admin (approver≠claimant, payer≠approver, payer≠claimant, advance-return
recorder≠claimant) · visible to the claimant and PM and above · the claimant is always the signed-in person · at
payment the outstanding advance settles first, outstanding is computed, never stored · aging in org-zone days,
0–30/31–60/61–90/90+ · "Special expenses" is the existing category, no extra workflow (name the owner in the
senior set to review them) · the later ERP path (phase B) uses core Journal/Payment Entry with an Employee party,
never HRMS doctypes; it waits for a bench test · content frozen after submit · one currency per claim.

**DD-PBL-1..11 (Director, 2026-10-06, #766; owner ruling folded in) — down payment, progress assessment, billing
claims.** Ruled as proposed in `docs/specs/progress-billing.spec.md` and ADR-0077. Owner ruling: a PM's progress
claim is an operational, subjective assessment and never an invoice; billing needs administrative evidence. So:
the down payment and each claim post as ERPNext invoice lines on an advance-account item (recovery = a negative
line) · a PROGRESS ASSESSMENT (PM or Finance+, per month, quantities against the BoQ) extends the management
pack's progress table and never invoices · a BILLING CLAIM (Admin/Finance) is immutable, becomes the invoice
record, and the database refuses to raise it without an Issued/Approved evidence document with a file from the
project register · scope = project lines or one Issued/Closed work order · one live down payment per project,
recovery % capped at what is left · amounts exclude tax · one shared billed-work view (down payments excluded,
recoveries added back) feeds this feature and the pack · over-measuring/over-claiming is shown, not blocked ·
retention out of scope. Task 0 (ERP accepts the negative line and the liability income account) gates the
adapter slice.

**DD-PBL-12 (Director, 2026-10-06, #766) — ERP prerequisites proven by the Task 0 spike.** On ERPNext v15.94 the
advance-item mechanism (ADR-0077) holds: the down payment books to the liability, and a claim's negative recovery
line nets it with tax on the reduced base. Two requirements follow: ERP setup must turn on Selling Settings "Allow
Negative rates for Items" (site-wide, off by default — the claim is refused at submit otherwise), and the invoice
body must send tax rows explicitly (naming a taxes template alone yields none). Re-check on v16 before enabling.
Evidence: `progress-billing-erp-spike review (2026-10-06, in git history)`.

**DD-PBL-13 (Director, 2026-10-06, #856) — every sales invoice and claim sends explicit tax rows, gated by the project's VAT flag (OD-TAX-4).**
One helper (`resolveSalesTaxRows`) serves ordinary invoice creates and claim/down-payment invoices: rate and account come from
the ERP default template, scaled by the project's reduced-base fraction (0227; 12% on 11/12 = 11% effective). The gate is
`projects.subject_to_vat` (migration 0253, default on), read server-side in the dispatch: off → no rows and no template read;
a caller's `taxes` is always dropped. Rows are part of the command, so the outbox payload and digest cover them; sweep
recovery of an already-sent invoice still re-reads the template (#858). Edits and amends send none.

**OD-TAX-4 (owner, 2026-10-06) — a project says whether it is subject to VAT; every invoice follows it.**
Owner proposal, Director timing: projects carry a "Subject to VAT (PPN)" flag, default on. It is set where the
contract value is recorded (at the win) by the same Finance/Admin value-setter, editable by Finance/Admin until the
project's first invoice exists, then locked (to change it, cancel the invoices first). Every sales invoice and every
progress/down-payment claim on the project follows it: on → explicit tax rows from the org's sales-tax setup (PPN
12% on a reduced base of 11/12, i.e. 11% effective; the full 12% rate is not in use); off → no tax rows. Resolves
the #855 review item M-3 (a VAT-free contract got the template VAT) and governs #856.

**DD-TAX-4a (Director, 2026-10-06, #856, under OD-TAX-4) — a cancelled invoice still locks the project's VAT flag; a VAT-on invoice is never sent untaxed.**
ERPNext keeps the taxed history of a cancelled invoice, so the flag stays locked once the project has any invoice (cancelled
included) or a sales-invoice create still in flight in the outbox (otherwise recovery would see a changed payload digest). When
the flag is on and ERPNext has no enabled default Sales Taxes and Charges template for the company, the dispatch is refused with
`config-rejected` and the setup action, for ordinary, progress-claim and down-payment invoices alike.

**DD-TAX-4b (Director, 2026-10-08, #956, amends DD-TAX-4a) — the VAT flag unlocks once every invoice on the project is cancelled.** Finance or Admin may change `projects.subject_to_vat` when every sales invoice on the project — ERP-path and PMO-native, including progress-claim and down-payment invoices — is Cancelled, AND no revenue command for any of the project's invoices (create, cancel, amend) is pending in the outbox. The cancelled invoices keep their taxed history (ERPNext retains it; PMO's mirror is unchanged); the next invoice follows the new flag. The change is server-enforced (the existing lock trigger/RPC, not a hidden button) and recorded in the project's change history. Rationale: DD-TAX-4a's two reasons are a payload-digest mismatch on recovery (covered by the no-pending-command condition) and keeping taxed history (unaffected) — neither applies once everything is cancelled and nothing is in flight.

**OD-TAX-4c (owner-confirmed 2026-10-08: "keep cancel for now"; Director proposal, #956) — changing an issued invoice is cancel and re-issue; no in-app amend now.** To change an invoice that already carried PPN, Finance cancels it in PMO and raises a new invoice for the corrected amount through the normal create (and approval) path. The new invoice gets freshly computed tax rows from DD-PBL-13's create path, so PPN is correct by construction; the cancelled invoice keeps its taxed history. PMO does not build an amend affordance now — it would add a second approval path and an unproven ERP tax-copy behaviour for no capability the owner lacks. Revisit only if the owner asks for ERPNext's amended-from link. The replacement e-Faktur in Coretax stays manual (#956 out of scope); PMO records the new invoice's e-Faktur number (#893).

**DD-MTG-11 (Director, 2026-10-06, #864) — the unsaved-minutes guard is scoped; no data-router migration for it.**
The app mounts under `<BrowserRouter>`, where `useBlocker` throws, so migrating the whole route tree to a data router
(an ADR-level change) is not justified by one page. While minutes are dirty, `MeetingDetail` registers a
`beforeunload` handler and a capture-phase click listener on same-origin in-app links that opens the shared
`ConfirmDialog` (`useUnsavedChangesGuard`; the mobile Back bar goes through the same guard). Browser Back/Forward stays unguarded (known boundary). Exits that are not same-origin anchors — notification bell items, assistant deep links, sign-out — are also unguarded, out of scope for v1. Revisit if the app ever adopts a data router.
Spec: `meeting-module.spec.md` §10 (FR-MTG-040, AC-MTG-300..302).


**DD-VI-3 (cloud builder, 2026-10-06, #520) — on a flipped org the vendor-invoice author may choose the ERPNext purchase tax template; the default is no choice.**
The issue left the default and the chooser open; the most conservative reading was taken. Default: "ERPNext default" — nothing
is sent and ERPNext applies the supplier's or company's own default, exactly the pre-#520 behaviour. Chooser: whoever may record
the vendor invoice (no new role; the choice is part of authoring the invoice, and submit keeps its own approval). The list is read
live from ERPNext (`external-items`, purpose `purchase-tax-templates`: enabled templates of the binding's company), not stored on
the binding, so it cannot go stale. Mechanism mirrors DD-PBL-13: the dispatch re-checks the chosen name server-side (enabled, the
binding's company, at least one row; otherwise `config-rejected`), sends `taxes_and_charges` with explicit `On Net Total` rows
read from that template (rate verbatim; no project reduced-base scaling, which is a sales-contract fact), drops any caller `taxes`,
and writes the rows into the command before the outbox snapshot, so a sweep replay sends the persisted rows with no ERPNext read.
Edits and amends send none. Only the "Record vendor invoice" form offers the picker; the inline "Mark Vendor Invoiced" capture
writes through the PMO-only atomic RPC and does not dispatch, so it is not offered there (asking and discarding is #505's defect).
The sales side is unchanged: DD-PBL-13 (project VAT flag + default template) already sends explicit rows. Plan:
`purchase-tax-template plan (2026-10-06, in git history)`.
- **DD-VI-3a (Director, 2026-10-06, #520 review):** a template with any `Deduct` row or negative rate (withholding, e.g. PPh) is
  refused before any ERP write (`config-rejected`, "This template withholds tax (e.g. PPh), which PMO cannot record yet — choose a
  template without withholding."): the vendor-invoice mirror allows a negative tax only on a negative amount (0196), so the ERP
  document would land and its mirror fail on every sweep replay. Rows are copied with `included_in_print_rate` (and `cost_center`
  when set) so an inclusive template is not applied on top. Revisit when PMO records withholding.
  - **Superseded in part (2026-10-07, #876):** well-formed withholding templates are now sent — see DD-VWH-4.

**DD-ENA-15a (Director, 2026-10-06, #654, under FR-ENA-015's #651 carve-out) — the external-integrations kill switch applies to ERPNext onboarding too.**
`erpnext-onboard` resolves its credential through the shared `_shared/erpAuthPair.ts` (kill switch → Vault → env pair → refuse; an unreadable store refuses, never falls back), so a disabled integration cannot be onboarded. Behaviour delta from the pre-#651 path: onboarding with the switch off now fails `config-rejected` (422) instead of reading the env pair. A credential miss logs the failure class only (ADR-0072). Tests: AC-ENA-091, AC-ENA-090.

## OD-CHG-1 — record change history open questions accepted at their defaults (owner, 2026-10-06)
#719: owner said go, accepting Q1 first set only · Q3 no export · Q4 no DELETE capture · Q5 read-side audit merge for audit readers · Q6 indefinite retention · Q7 project History includes child events with kind filters (Q2 already resolved: contact email/phone `flag` only); `record-change-history.spec.md`.

## DD-CHG-1 — accept the shipped in-memory whole-row diff (Director, 2026-10-06, #874)
Keep the shipped `record_change_capture()` approach: an exact no-op returns before JSON materialization; changed rows build whole-row JSONB in memory, but only classified captured values and flag markers persist. The History-tab issue owns the production-shaped `EXPLAIN (ANALYZE, BUFFERS)` review for own-record and project-with-children reads, including audit-union volume, before D5 ships; reassess scan cost and indexes there. No trigger change is required.

**DD-UI-CSS-1 (Director, 2026-10-07, #864/#805) — a lazily-loaded stylesheet never joins the app's `utilities` layer.**
The minutes editor's chunk re-emitted BlockNote's Tailwind utilities into `utilities`; loading after `index.css`, its `.hidden` beat the app's `max-[920px]:block` (same layer, same specificity, later wins) and hid the phone Back bar app-wide until reload. `index.css` now fixes the order `theme, base, components, minutes-editor, utilities` before the Tailwind import, and the editor CSS imports into `layer(minutes-editor)`. Any future lazy CSS gets its own layer below `utilities`. Guard: `minutesTailwind.css.test.ts`; journey: AC-LRC-008 waits for the editor before the phone Back click.

**OD-BILL-1 (owner, 2026-10-07, #785/#786) — clients are billed by their PO/SO (the work order), never by tracker milestones.**
Project-tracker milestones stay progress-only; they carry no amount and no invoice points at them. Billing hangs off the work order (the client's PO/SO): per-WO invoiced / paid / remaining, "Invoice this work order" (Draft, pre-filled with the remaining amount; partial allowed; the server refuses invoicing beyond the WO's value), the WO shows Paid when its invoices are fully paid. A milestone may optionally reference a work order when a project is tracked by PO — display only, the two stay separate records. Supersedes #785's milestone-amount design; #786's "still to invoice" reads the same per-WO remaining.

**DD-BWO-1..12 (Director, 2026-10-07, #785/#786, under OD-BILL-1) — billing by work order.** Ruled as written in
`docs/specs/progress-billing.spec.md` §7.1 and ADR-0080: a work order's billed total is its linked non-cancelled
invoices at their billed work (DD-PBL-9; a down payment counts zero) plus its live unraised claims at gross; invoiced =
submitted, not yet submitted = drafts + unraised claims, still to invoice = value excl. tax − both (DD-BWO-1) · Paid =
billed work of Paid invoices, withheld tax counts as settled; the WO is Paid when nothing is left, nothing is in draft
and every submitted invoice is Paid — derived, never stored (DD-BWO-2) · excl. tax in the WO's currency; an invoice
with no amount or another currency makes the WO "can't total" and the refusal fails closed (DD-BWO-3) · one helper
refuses (SQLSTATE BW001, HTTP 422) from a BEFORE INSERT trigger on the outbox (before any ERP write), a trigger on
`sales_invoices` for every writer except the service-role mirror and a no-JWT load, and `create_progress_claim`; the
mirror is never refused, an ERP-side overage shows as over-invoiced (DD-BWO-4) · a per-WO advisory xact lock, taken
before reading, serialises billing writes; in-flight ERP commands count until mirrored; not a row lock because the
claim RPC locks the project first (DD-BWO-5) · Admin/Finance, SoD unchanged (DD-BWO-6) · Closed WOs can be invoiced
(DD-BWO-7) · an ordinary invoice create may name its WO (create only), PO reference from the WO (DD-BWO-8) · the
assistant links the WO and defaults to what is left (amends DD-AIN-4) (DD-BWO-9) · shown on the Work orders tab and
the Executive/Finance dashboards (DD-BWO-10) · invoices without a WO stay legal, project-level (DD-BWO-11) · the
milestone→WO display link is a follow-up (DD-BWO-12). Plan: `docs/plans/2026-10-07-billing-by-work-order.md`.

**DD-BWO-13 (Director, 2026-10-07, #785 rendered review)** — the Billing tab's "Claims raised, not yet submitted" (claims only, AC-PB-007/008) and the Work orders tab's "Not yet submitted" (drafts + unraised claims, DD-BWO-1) are different measures and carry different labels; they are not reconciled into one figure. A WO with nothing left but a draft outstanding reads "Awaiting submission", never "Fully invoiced".

**OD-ROLE-1 (owner, 2026-10-07) — user-defined roles and permissions.**
(1) The organisation's system Admin creates and edits roles and their permission matrix in the app (for the first client, the owner). (2) Granularity = module × action (view / create / edit / request / approve / delete / export) **with a scope per permission** (assigned projects only vs the whole organisation); field-level permissions (e.g. see cost but not margin) are an aspirational later step, charted as fog. (3) Not a go-live blocker — built after go-live; until then a requester-only user takes the closest built-in role and is not named as a project's PM (so no routed approval reaches them). Director defaults stated alongside: SoD (requester ≠ approver, value-setter rules) stays hard-wired whatever a role says; the built-in roles become editable presets; every permission is enforced server-side (RLS/RPC), the FE only mirrors it.

**OD-ROLE-2 (owner, 2026-10-07, #904)** — "assigned projects" (the narrower permission scope under OD-ROLE-1) means projects whose **team list** includes the user. Each project has an explicit team list maintained on the project; the named project manager is always a member.

**DD-VWH-1..9 (Director, 2026-10-07, #876, under OD-ERP-3/OD-ERP-4) — vendor withholding on ERP-owned bills.**
Ruled as written in `docs/specs/vendor-withholding.spec.md` §2 and ADR-0082: a new `procurement_invoices.withheld_amount`
(not null, default 0, sign-matched to `amount`, never larger); `amount` stays the gross bill and `tax_amount` stays VAT,
net payable = gross − withheld, derived (DD-VWH-1) · read back from the ERPNext header: gross = grand_total + deducted,
VAT = total taxes + deducted, withheld = deducted, outstanding verbatim; a payload without the field leaves withholding
unknown (DD-VWH-2) · Paid = ERPNext outstanding zero, i.e. the net paid; withheld tax is owed to the tax office
(DD-VWH-3) · DD-VI-3a is lifted for well-formed withholding templates; refused: any negative rate, any rate above 100%,
a Deduct row not counted in the Total only, included in the item price, or on a non-liability account, Deduct rates
summing to 100% or more (DD-VWH-4) · a mirrored bill's money and status refresh from any feed change carrying the whole
money header — FR-ENA-116's paid-detection, built (DD-VWH-5) · the ledger shows VAT, Tax withheld (PPh) and Net payable
under a withholding bill, nothing else changes (DD-VWH-6) · the column default is a fact for PMO-native bills; the
mirror always states the value (DD-VWH-7) · no cost, actual, commitment or budget figure is reduced by withholding;
never map a PPh payable account into a budget category (DD-VWH-8) · sales symmetry: client withholding stays on the
receipt, and a negative sales tax row is refused (DD-VWH-9). Plan: `vendor-withholding plan (2026-10-07, in git history)`.

**OD-VWH-1 (owner, 2026-10-07, #876)** — vendor tax is set up **in PMO**: each vendor company carries a default tax treatment (VAT rate; withholding type PPh 23 / PPh 4(2) and rate; or none). A vendor bill starts from that default and its tax amounts are **editable**, so the bill can capture exactly what the vendor's own invoice shows (including invoices made outside PMO and the ERP). For an ERP-connected org PMO sends those amounts to ERPNext as fixed tax rows, so no ERPNext tax template is required (templates stay optional). PMO never recomputes ERP-calculated figures, so PMO and the ERP cannot disagree by rounding.

**OD-INV-PDF-1 (owner, 2026-10-07)** — producing the client-facing invoice PDF from PMO is a **go-live** item: for ERP-connected orgs PMO fetches the ERP's own print-format PDF of the submitted invoice (so it matches the books); a PMO-generated PDF for no-ERP orgs follows.

**OD-NAR-1 (owner, 2026-10-07, #784) — no-ERP invoicing rulings.**
(1) When a no-ERP org later connects an ERP, its open PMO invoices freeze read-only and the accountant loads the open balance into the ERP as one opening entry — **and PMO keeps a per-invoice tally of which invoices are recorded in the ERP and which are not** (e.g. carried in the opening balance vs pushed individually), so the two can always be reconciled. (2) No second person confirms a receipt: Finance/accounting records it as paid, capturing the **payment date** and, optionally, the **amount received when it differs from the amount invoiced** (short or over payment). (3) No senior-approver routing for large invoices — Admin/Finance approve any amount. (4) A VAT project with no recorded rate refuses the invoice until Finance records the rate. (5) "Invoice this work order" for no-ERP orgs is a follow-up after #784.

**OD-NAR-2 (owner, 2026-10-07, #784) — invoicing menus on by default without an ERP.** In an org where no ERP owns revenue, Sales Invoices and Incoming Payments are visible in the navigation by default (no operator switch needed); billing is the point of PMO-native invoicing. Supersedes DD-NAR-14 for navigation. ERP-connected orgs are unchanged.

**DD-EXP-12..22 + ADR-0081 ratified (Director, 2026-10-07, #775 phase B)** — as written in `docs/specs/expense-claims.spec.md` §10 and `docs/adr/0081-expense-postings-single-originator.md`: one originator (the PMO transition writes a posting intent; only the ERPNext sweep turns it into an ERP document; no client dispatch route), enabling the `expenses` domain is also the cut-off (nothing before it posts), JE anchored on `user_remark` (re-stamped on amend), Employee Payment Entries anchored on `reference_no` with paid_from/paid_to always sent and the approval JE referenced, an Admin account map refusing `Creditors` and untyped advance accounts, cancel only an approval JE after it posted. Also accepted: procurement/revenue Payment Entry polls stop reading party-type Employee entries (otherwise an employee's cash return could be adopted as a customer receipt); postings land within one sweep interval. The Admin enable switch lands only after #901. Plan: `docs/plans/2026-10-07-expense-claims-phase-b*.md`.

**DD-VWH-10..14 (Director, 2026-10-07, #876 slice 2, under OD-VWH-1)** — (10) standalone (no-ERP) bills may also carry withholding: the create functions take a withheld amount; the slice-1 "standalone records zero" rule is amended with its test. (11) The vendor default tax treatment is three company columns (VAT rate; PPh type pph23 / pph4_2; PPh rate), editable only through a role-checked SECURITY DEFINER function (Admin/Finance), outside the companies ERP mirror guard. (12) Org account settings: input-VAT account, PPh 23 payable account, PPh 4(2) payable account — organisations columns on the `tax_prepaid_account` precedent (column grant, Admin only, audited), liability check on send. (13) The server builds ERPNext `Actual` tax rows from the bill's entered amounts and the org accounts; client-supplied tax rows are never passed through; a bill naming both a template and amounts is refused. (14) On an ERP-connected org the bill form asks for tax again (reverses #505's connected-org hiding for vendor bills): items carry the net, tax rows carry the entered amounts.

**DD-VWH-15..22 ratified (Director, 2026-10-07, #876 slice 2)** — as proposed in `docs/specs/vendor-withholding.spec.md` slice-2 decisions and ADR-0084, with two Director calls on its open questions: **OQ-VWH-6** — the PPh type IS stored on every bill that withholds, standalone included, so a later no-ERP tax register can tell PPh 23 from PPh 4(2); **OQ-VWH-8** — the unused "Amount (optional)" field is hidden on ERP-connected bills (it was never sent). If plan Task 0 shows ERPNext applying a default template over an empty one, the build stops and comes back.

**OD-BUDGET-6 (owner, 2026-10-07)** — the person who drafted a budget version cannot activate it; a second person activates (activation also pushes the budget to the ERP). PMO records who drafted each version (created on insert and on clone); a version with no recorded drafter (older or seeded) can be activated by Admin or Finance only.

**OD-BUDGET-6 amendment — sole-operator exception (owner, 2026-10-16)** — While an org has exactly ONE active member, that member may activate a budget version they drafted or edited. The exception switches itself off as soon as a second active member exists; nobody sets or clears it. Activation asks for an explicit extra confirmation, and the version history records the activation as drafter-activated (sole operator). Every other OD-BUDGET-6 / DD-BUDGET-7 rule is unchanged, and Admin break-glass still never defeats SoD when there are two or more members (OD-PROC-8). Why: the first client has one operator today, and the strict rule blocked every budget. A personal per-user exemption was rejected because it would outlive the team's arrival. Note: an invited member counts as active from the moment of invitation (invites stamp the profile active), so the exception ends when the colleague is invited, not when they first sign in. That's the safe direction.

**DD-BUDGET-7 (Director)** — “Drafter” for activation separation of duties means every human who created a version or inserted, updated, or deleted any of its line items. None of those users may activate that version, regardless of role. Current client-writable budget-version header fields contain no money values; client UPDATE is limited to status, so no header-money editor tracking is needed. The version creator is retained in the editor set; clone creation records the cloner on the clone only. With no recorded editor, the existing OD-BUDGET-6 rule remains: only Admin or Finance may activate. Editor evidence is append-only and client-readable only within the version’s org; the activation RPC remains authoritative.

**OD-EXP-PB-1 (owner, 2026-10-07, #775 phase B)** — (1) assume the client ERP has no HRMS; anything an HR module would provide that phase B needs is built in PMO (core doctypes only, DD-EXP-9). (2) Accounts come from the client's own 2025 chart of accounts (client-specific; mapping held privately and entered by the Admin/operator at setup); where the chart has no fitting account (employee payable; a staff-only advance account) the operator adds one with the client's accountant before posting is enabled; claims tagged to a project post to the direct-cost account, untagged claims to the overhead account for their type. (3) claims approved before posting is enabled are not posted retroactively (opening balance covers them). (4) an entry whose recorded approver/payer has left is held with an action-required notice, never posted under them. (5) staff are paid from the company default cash account, else its default bank account. **Confirmed by the owner 2026-10-23:** item (2) is built as written — a claim on a delivery project debits the direct-cost account; an Internal Project or untagged claim debits the overhead account for its type (spec §10.8, FR-EXP-119..122).

## DD-TOAST-1 — warning/error persistence and readable toast timing (Director, #926)

Warning and error toasts persist until dismissed because they carry remedies a user must be able to
read or copy. Info and success toasts auto-dismiss after `max(4 seconds, 60 ms × displayed characters)`,
capped at 10 seconds. Keyboard-focusing a toast (alt+T lifts and pins the stack; Escape releases it)
pauses its timer; a pointer no longer does — see DD-TOAST-2. Every toast has a visible,
keyboard-reachable dismiss control. The provider keeps one polite `role="status"` region and one
assertive `role="alert"` region mounted empty, then inserts each message into the appropriate region;
creating the live region and populated text together is not reliable for screen-reader announcements.
Existing toast callers remain compatible; `error` is added as a kind alongside info/success/warning.

## DD-TOAST-2 — a notice never takes the control it covers (Director, 2026-11-20, #2502)

Notice placement is unchanged (bottom-right on desktop, top-center on phone, the safe top edge over a
dialog or below a drawer header). The new rule is about the **pointer, not the pixel**: the notice
stack and every notice card are pointer-transparent, so a click anywhere but a notice's own buttons
hit-tests through to whatever is underneath — a table's last visible row, a row's actions menu, a
docked action bar. Only the dismiss control (and any future action button) receives the pointer.

Why: at 1280 × 720 the bottom-right notice landed on the last visible row's status control and, because
a resting pointer paused its clock, kept it for as long as the person needed that control. Placement
cannot settle this in general — on a list screen every free-looking corner is a control — so the notice
stops competing for the pointer instead. The alternative (a reserved strip that reflows the page) was
rejected: it moves the row the person just used and reshapes every screen's scroll height for a notice
that carries no action.

Consequences, accepted:
- A resting pointer can no longer freeze a notice's lifetime; routine notices run their DD-TOAST-1
  clock (`max(4s, 60ms × characters)`, capped at 10s). Reading time stays a keyboard affordance
  (alt+T pins, Escape releases).
- Swipe-to-dismiss is gone (the card is not a pointer target); the dismiss button remains on every
  notice at every width.
- Notice text is not mouse-selectable. Warnings and errors persist until dismissed, so a remedy stays
  on screen to be read; it is copied from the screen that raised it, not from the notice.

Covered by `pmo-portal/e2e/notice-never-blocks-the-control.spec.ts` — the task list, the purchases list
and a budget line, each at 1280 × 720 and 390 × 844, hit-testing the raised control while the notice
shows — and the pointer contract in `pmo-portal/src/components/ui/__tests__/Toast.pointer.test.tsx`.

## DD-VOCAB-1 — users see "Phase", the model keeps "milestone" (Director, 2026-10-14, UXS-034)

The delivery work-chunk is shown to users as **Phase** (en) / **Fase** (id) everywhere; `project_milestones`,
`milestone_id`, code and specs keep "milestone" internally. Why: most screens already said "phase"
(planner, empty states, slice 3), and in contracting "milestone" reads as a *payment* milestone — the very
thing OD-BILL-1 rejected (billing is by work order, not tracker milestones). One visible noun removes that
ambiguity. `docs/glossary.md` carries the same note. Owner may override.

## UXS-031 — Tax-evidence recognition (graduation notes, 2026-10-14)

- **AC-UXT-001** — External recognition and immutable linkage are separate. Owner: `pmo-portal/pages/procurement/VendorWithholdingSlipModal.test.tsx`; cell: `/procurement/:id/documents` candidates × job-fit Finance + a11y labels.
- **AC-UXT-002** — Labels/page arrival cannot change selection. Owner: `pmo-portal/pages/procurement/VendorWithholdingSlipModal.test.tsx`; cell: `/procurement/:id/documents` slip capture × state-coverage/data-correctness.
- **AC-UXT-003** — Picker labels carry reference/context; values stay IDs. Owner: `pmo-portal/pages/procurement/__tests__/RecordCaptureForm.payment.test.tsx`; cell: `/procurement/:id/documents` payment picker × cross-screen consistency.
- **AC-UXT-004** — The recognizable bill keeps its canonical destination. Owner: `pmo-portal/pages/procurement/VendorWithholdingSlipDetails.test.tsx`; cell: `/procurement/:id/documents` linked bills × action-completeness.
- **AC-UXT-005** — Vendor tax evidence uses the same identity block. Owner: `pmo-portal/pages/procurement/ProcurementLedger.labels.test.tsx`; cell: `/procurement/:id/documents` e-Faktur × job-fit Finance.
- **AC-UXT-006** — Retain the human draft fallback; no UUID-only subtitle. Owner: `pmo-portal/pages/__tests__/SalesInvoices.efaktur.test.tsx`; cell: `/sales-invoices/:invoiceId` × state-coverage/recognition.
- **AC-UXT-007** — Resolve context in batches through the repository/cache seam. Owner: `pmo-portal/src/hooks/useVendorWithholdingSlips.context.test.tsx`; cell: candidate source for `/procurement/:id/documents` × data-correctness.

### A1 — Bahasa dashboard localization retention (implementation contract, 2026-10-14)

- Dashboard role copy includes headings, help, accessible names, and existing loading/empty/error states; user-authored names, notes, codes, values, and stored status enums remain data.
- Engineer day/week/status and spoken hour labels share the active locale; number formatting and values remain unchanged.
- The `/` launch scope includes delegated Executive widgets alongside PM and Engineer dashboards.
- Approval copy uses neutral `dashboard.kpi.awaitingApproval.*` keys; unavailable remains an em dash/unavailable state, not zero, and explicit label overrides remain verbatim.
- `Faktur Penjualan` is the shared Sales Invoices noun; rail and Finance breadcrumbs resolve through the shell key, aligned with the page's existing finance-copy key.

## Compatibility-redirect test retention (Discover #1073, 2026-10-18)

Prove compatibility redirects through the exported `AppRoutes` at their actual entry and assert the mounted canonical destination (including fragment focus where applicable). A leaf mounted directly at a path the router redirects elsewhere is not route coverage.

---

## OD-FS-023 — v0.23 displays saved ERPNext standard reports (owner 2026-10-18)

The owner changes v0.23's
financial-statement source from PMO's independent mirrored-ledger calculations to the actual
ERPNext standard report API outputs. PMO remains the accountant's UI under OD-SAR-PMO-IS-THE-UI
and OD-ERP-3/4; ERPNext remains the accounting/report engine.

1. The existing ERP sweep reads standard Trial Balance, Profit and Loss Statement, Balance Sheet
   and explicitly mapped native-project P&L for each current/prior period. It saves complete native
   outputs; PMO preserves financial values and native row/profit presentation, without GL arithmetic,
   rebuilding financial statements, independently calculated net or an unassigned remainder.
2. Reuse the approved metadata, snapshot/privacy/publisher/read and UI work. Native detail is an
   explicit per-side pair, not forced into the old computed-row model. Restricted raw_reports holds
   the two original UTF8 financial responses on detail rows only; totals raw_reports stays NULL.
   Project totals copy native P&L report_summary Income/Expense/Net values, never sum/subtract rows.
3. One bounded resumable pass runs on existing sweep ticks and the existing org lease. Keep the
   last complete publication until all required native report/period/project/current-prior outputs
   are collected; then atomically replace the complete catalogue. Preserve each acquiredAt and the
   generation startedAt/completedAt window. Recheck binding/Company/version/calendar/map before
   final publication. Ordinary financial changes between native calls belong to that capture
   window; this is not an ERP-wide transactional snapshot. No full second pass, GL source/replay
   completeness or ACB-vs-local-calculation gate is introduced for native display.
4. Month/quarter/FY selection, active-member/org/project privacy, both locales, approved accessible
   UI and honest unavailable/empty/delayed/error states remain. Native absent rows are not guessed
   zeros. No v0.23 unassigned option or company-minus-projects residual is added.
5. Independent calculation/B2/T7/T3-recompute, no-ERP accounting, calculator fixture/130k/ACB
   equivalence and derived remainder work is **parked after v0.23.0 and preserved**, not deleted or
   claimed complete. Their existing branches/artifacts do not gate this source change.

This explicitly amends financial-statements FR002–005/NFR001–002 and AC001/005 mechanism, and
supersedes ADR-0088's mirrored-GL producer/aggregation mechanism for v0.23. It does not weaken
privacy, complete atomic publication or real Finance display acceptance. RIS-specific AC002 stays
pending genuine isolated RIS-equivalent execution; synthetic/sample proof is labeled as such.

Implementation/release targets dev only. Owner production approval remains separate. No CI workflow
change is part of this decision. Director applies the amended spec and existing plan filename, then
runs the bounded code slices without another owner-spec checkpoint for this authorized amendment.


## OD-FS-024 — refresh native statements incrementally, retain the complete catalogue (owner 2026-10-18)

After the initial complete acquisition, refresh the current and previous reporting period routinely;
refresh older native reports when the mirrored ledger records a relevant dated change. The owner
also approved refreshing later historical Trial Balance and Balance Sheet reports affected by a
backdated entry, so their opening or accumulated balances cannot remain stale. ERPNext remains the
only source of statement monetary values; the mirror is an invalidation signal, not an accounting
calculation input. This extends OD-FS-023 without resuming the parked PMO-side aggregation work.

Each publication still exposes one complete company/project/current-prior catalogue atomically.
Compatible unchanged historical pairs retain their exact raw responses, digests, filters and original
acquisition times; generation/publication metadata must not imply those reports were newly fetched.
Preserve genuine native context, runtime bounds, lease fences, role/tenant boundaries and failure
rollback. Record/acknowledge dirty revisions durably so failed batches and concurrent later changes
cannot lose required refresh work.

**DD-FS-REFRESH-1 (Director):** “current and previous” means the two sides of one supplied comparison
pair per month/quarter/fiscal year, consistent with existing selection controls. Select the latest
supplied pair whose current start has begun in the organisation-local date; do not invent fiscal
periods or choose a future start. Pin that date when admitting the batch. Invalidation follows the
actual native report's dependency horizon, including both old and new dates/scopes for moved entries. The
native-report stage runs before the mirror refresh in a sweep tick. A change first observed by that
later stage is consumed on the next tick; its durable invalidation marker remains until a successful
complete publication acknowledges it.


## OD-FS-025 — native display capability, rehearsal and release checks (owner 2026-10-18)

Native statement display requires standard report access and readable report/Company/Currency
context. It must work without System Settings access or System Manager. ERPNext owns accounting
precision and rounding; PMO takes presentation precision from Currency or report metadata and
preserves native financial values. A System Settings403 cannot block a valid sweep publication.
This is the native display disposition of #1068's blank-precision item.

The approved rehearsal is a separate site in the existing local ERPNext v16 stack, reconstructed
from locally held input files. Preserve other fixtures; no new infrastructure or off-device
production data transfer. Acquisition uses serial bounded requests and segment sizing/cadence
based on measured per-call cost with host-capacity headroom; keep existing runtime deadlines.

Both Sol and Claude Opus whole-release security reviews run before any dev-to-main PR. Notify
Claude when the release candidate is ready on dev. Dev remains the current authorized ceiling.


## OD-V023-THROUGHPUT — parallel lanes and closing browser checks (owner 2026-10-18)

Run billing/collections (S-15, S-16, S-36, S-39), purchasing/tax/integration setup (S-09, S-11,
S-19, S-21), and history/phone/capture/employee/search (S-23, S-24, S-29, S-30, S-40) as three
parallel native Codex Luna xhigh lanes. Keep their worktrees isolated, preserve file ownership and
rebase translation edits before each PR. S-27 remains Director-dispatched; S-35 follows the statement
views. Start #1089 when a build lane frees. Statements retain priority over shared resources.

Each slice PR requires fast CI (four unit shards, pgTAP and verify). Browser integration runs on the
lane-closing PR or a completed statement/money piece, with any resulting fix kept in that PR. Allow
up to two concurrent browser dispatches through the logged shared wrapper and two heavy local runs.
The owner requests continuous overnight progress toward the full dev queue by the following morning;
this target does not waive tests, reviews, privacy or the dev-only release ceiling.

## UXS-023 — business-first record history (2026-10-18, #1137)

History leads with a localized business event, followed by the actor, exact time and recognizable
affected record. Captured changes remain available in a keyboard-operated disclosure; events
without field or insert details keep their summary without an empty control. Only consecutive
system inserts with the same kind and exact timestamp on the same loaded page may form a counted
group. Preserve every event and its order; grouping neither crosses pages nor infers a transaction.

UX-046 graduates to AC-S23-001–004 in the history renderer/helper tests and the existing AC-CHG-019
project-edit journey, whose original values must be visible after opening details. Rendered review
uses rich project and procurement history at phone/desktop sizes, both locales and both themes.

## UXS-024 — one phone pipeline stage list (2026-10-18, #1139)

Below 768px, the board presentation uses one URL-backed stage selector and a vertical project
list. Full project and customer names, source-currency value and applicable tax basis stay visible;
weighting and secondary references are available in a native disclosure. A selected-stage group
may omit repeated stage labels because the existing result filter intersects every row with that
stage. Preserve Lost/Declined recovery, search, canonical record activation and desktop funnel/board.

AC-S24-001/002 own working-set and card behavior in the page/board tests. AC-S24-004 owns rendered
phone/desktop geometry and recovery in both locales and themes. The Sales page uses the existing
`shell.nav.sales` destination label; the statement-host integration retains the route-metadata tail
without a concurrent route file edit.


### UXS-030 — deliberate employee identity confirmation (2026-10-18)

An employee proposal remains a suggestion. Admin reviews both identities and explicitly selects an eligible destination before the existing audited confirmation. Selection or profile refresh alone never rewrites attribution. A failed save retains the dialog and selection for retry; missing identity or a stale choice withholds confirmation. Keep these renderer, read-model and host/cache regressions with the approvals route in the QA portfolio.

### UXS-021 — deliberate task-list setup (2026-10-19)

Project task work stays ahead of compact integration status. Admin reviews the exact list identity and explicitly chooses the initial task source before confirming a link. A saved link is retained when list details fail or disappear; initial transfer remains unconfirmed until independently proved. Exact-name proposals never write a link by themselves.


### UXP-1145 — retained account drafts explain unavailable choices (2026-10-19)

An unsaved account omitted by a successful chart refresh remains selected. Its field explains
why Save is unavailable and offers correction or explicit clearing. A missing saved value keeps
its established saved-value wording, visible beside the vendor-tax field even when its picker
is collapsed. Pending and failed chart reads keep their existing recovery states. Exact setters,
eligible account rules and Finance read-only behavior remain unchanged.

The v0.24.0 slice remains held from dev until the v0.23.0 release branch transition is authorized
and completed. AC-V24P-001–003 own draft retention, exact save arguments and state distinctions.


### UXS-036 — customer collections through exact identity (2026-10-19)

Finance opens a customer aging position through its canonical Customer mapping to the company’s
collections section, then uses the customer-filtered invoice register. Ambiguous mappings do not
assign an aging amount to a company. Keep the source currency, report date, aging basis and range
labels visible; missing balances or currency remain unavailable rather than becoming zero or
inheriting another currency. The invoice amount retains its explicit source currency.

A collections deep link moves focus to its heading after the company loads. Preserve this path’s
ordinary Finance journey, role gating, unavailable/error recovery and exact-customer filtering.


### OD-ERP-023 — hourly ERPNext reconciliation (2026-10-19)

The final owner amendment (15:45 WIB, eligibility clarified at 16:15 WIB), with the bounded release-review refinement in PR #1212, is: Keep the five-minute cron trigger. The whole ERPNext sweep runs during UTC minutes 0–4. Between those windows, a statement-eligible binding without a matching first publication may keep five-minute progress while its matching native report batch opened within six hours or acquired a report within the last six hours; (Director, under owner instruction to fix the stalled first load, 2026-10-20). Match the existing collector eligibility and the current company, binding identity, activation instant, version and project map. A future activation timestamp does not extend either window. Older connections start collection on an ordinary hourly attempt; once that attempt opens a validated batch, its bounded five-minute continuation can finish the initial catalogue (normally about one hour after collection starts). Expired or unconfirmed batch windows follow the hourly cadence. Other ticks make no ERP calls or domain writes. Immediate dispatch and ClickUp cadence remain unchanged; statement report requests allow 25 seconds, the statement stage 75 seconds, and the sweep tick 100 seconds (relying on the conservative 150-second Edge wall-clock ceiling); the ordinary ledger client is unchanged. No schedule migration or statement-only gate applies. This supersedes the earlier statement-only gate and hourly cron migration proposals.

## OD-MONEY-FMT — full amounts in tables, short on KPI cards (owner 2026-10-20)

Owner: "full amounts on table, short on KPI cards". Table and list cells show the exact amount in its currency (zero fraction suppressed, non-zero fraction kept). KPI cards/tiles show the short locale form from `formatCompactCurrency` (e.g. "IDR 1.25 bn" / "Rp 1,25 M"); the exact amount stays available as the tile's `title` and screen-reader text. Mixed currencies are never summed in either form. Funnel and chart labels are not KPI cards and keep their existing rule. Answers design pass §3.1 (`docs/ux/2026-10-19-real-data-design-pass.md`).

## OD-CI-SHARD — two-runner browser fanout approved (Director/Root, 2026-10-20, #1188)

Root's shared runner-capacity decision required by `docs/specs/browser-test-sharding.spec.md` before workflow fanout: approve the **two-runner** candidate for the integration job (two default-lane shards plus the existing tail runner for serial, consent and served smoke). Capacity: standard GitHub-hosted runners on a public repository (no paid service, no new infra); the account's concurrent-job limit is shared with MOS, and the existing ceiling of two concurrent integration workflow runs bounds this lane at six jobs. Per-branch/daily dispatch approvals and the two-run ceiling are unchanged; fanout does not authorize extra dispatches. Exclusive workflow ownership for this change is handed to the #1188 lane. Runner count stays provisional until the first permitted full run reports shard wall times.

**Owner amendment (2026-11-10, #2161 part 2):** the release workflow now uses three balanced Chromium shards (`max-parallel: 3`) while `integration-lanes` starts from `scope` alone; the required `integration` aggregate waits for both producers and checks their evidence and outcomes. That is at most four concurrent runner jobs per integration workflow, or eight across the existing two-run ceiling; the aggregate starts after the producers complete. The two-run ceiling and per-branch/daily dispatch approvals remain unchanged. The ≤15-minute PR→main wall time is a target to measure on the next authorized run, not a measured result.

## OD-UX-DISCOVER-BATCH — rendered Discover review batched per lane (owner 2026-10-20)

Owner: "ok batch it, go ahead". The ADR-0030 rendered Discover pass (`design-reviewer` on the running app, every finding graduated) runs once per closed UI lane or slice group, not per PR — e.g. once after RD-S2–S4, once after RD-S6–S7, once per table-migration batch. RD-S1 gets its own pass because it ships the fixture and geometry gate the later passes reuse. Layer-1 gate-tests (geometry, money, a11y, visual) still run on every PR. Every Discover and UI build uses `impeccable` (including `impeccable detect` URL scans at 1440 and 390 on the rendered routes), `taste` and `ui-ux-pro-max` (its `search.py` domain checks) to the full extent of their scripts. Supplements `docs/qa-portfolio.md`; the per-PR Discover wording there is superseded for batching only.

## OD-REDESIGN-SCOPE — #806 is an IA/IxD restructure, not a visual redesign (owner 2026-10-20)

Owner: "I don't need the redesign to change colors or font. I want the IA and IxD to be structured better, logically and intuitively… better usability and UX is much more useful than fancy colors or fonts… we have a lot to cover as an app, but we don't necessarily need to make it visually complex." The current visual language (DESIGN.md tokens, Inter, PMO blue, ADR-0068) stays. #806 covers information architecture (navigation grouped by job, where each task lives, page structure) and interaction design (one obvious next action per screen, plain labels, progressive disclosure, consistent flows for list → detail → act, explicit empty/unknown states). Visual complexity is kept low: fewer blocks, not new styling. The three visual directions of 2026-10-20 are not adopted as visual languages; their structural ideas (answer-first headline, one primary action, missing data said once with a visible reason, exact amounts as visible text) carry into the IA/IxD work.

## OD-CI-UNIT2 — two unit shards per push (owner 2026-10-20)

Owner: "cut the PMO to 2 shards". The Vitest unit job runs as 2 shards instead of 4 to cut GitHub Actions runner-minutes (PMO used ~19k Linux minutes Oct 1–20). Each shard takes longer; total minutes per push drop by the per-shard setup overhead. Supersedes the "four unit shards" wording in OD-CI-SHARD-era rulings; browser integration sharding (two shards) is unchanged.

## OD-CQ-1 — earning basis per contract line (owner 2026-10-21)

Unit-rate lines earn quantity done × rate. Lump-sum lines are 1 lot and earn PM-assessed percent ×
line amount, reaching 100% at client acceptance (BAST). Default basis from unit: lot / LS / lump sum,
case-insensitive → lump sum; otherwise unit rate, editable. Service list without rates defaults to
one lump-sum line. Project WIP = summed line earned − DD-PBL-9 billed work (DP excluded). Replace
latest percent × net contract for projects with lines; no-line projects retain the percent method.
Spec `docs/specs/progress-billing.spec.md` §8; ADR-0091.

## OD-CQ-2 — work orders order quantities; BAST closes them (owner 2026-10-21)

Full or partial WO quantities draw against contract lines; show not-yet-ordered balance and
permitted over/under ordering. First-class WO BAST carries date, line quantities, signed-document
register link and final flag. PM/Finance prepares, Finance/Admin confirms; preparer differs from
confirmer except exactly the budget sole-operator exception (0298 / OD-BUDGET-6 amendment).
Multiple stage/monthly BASTs are legal; confirmed final closes Issued → Closed.

## OD-CQ-3 — closing value is separate from the frozen PO (owner 2026-10-21)

DD-WO-5 stands. Final confirmation stamps net closing value = Σ round(final qty × rate, 2), never
edits order value. Billing caps, still-to-invoice, drawdown and WIP follow the closing outcome.
Unused quantity returns to balance: generic contract 1,900 km, ordered 1,000, final 997 →903 available.
DP held on close is flagged and must be explicitly recovered with the next claim's “recover the
rest” or refunded, never silently lost. DP remains per project/contract.

## OD-CQ-4 — guarded CLI load, not in-app import (owner 2026-10-21)

Operator uses `pmo load` from the budget workbook's price sheet (description, unit rate, estimated
quantity, unit), or SPK without a workbook, with the same guarded surface and dry run as draft
budgets. In-app import is deferred to #1278. No allocation/BAST load in this slice.

## DD-CQ-1 — explicit basis and import identity (Director 2026-10-21)

Add BoQ earning_basis (unit_rate default / lump_sum), nullable line_no and import_key with unique
(project_id, import_key). Lump-sum contract quantity must be exactly 1 (23514); assessment/BAST
quantity is fraction 0–1, entered/displayed as percent with ≤1 decimal, stored ≤3 dp. FE defaults
from unit per OD-CQ-1. Full contract: progress-billing spec §8.2.

## DD-CQ-2 — allocations replace boq_items.work_order_id (Director 2026-10-21)

New work_order_lines: id, org, WO, BoQ line, positive numeric(14,3) quantity, created_at, unique
WO/line; same-project trigger 23514. Backfill existing non-null links at full quantity, then DROP
old column; rollback restores links only where exactly one allocation exists. FORCE RLS, active
membership, org stamp. Admin/Executive/PM/Finance directly write Draft/Issued allocations;
Closed/Cancelled frozen (42501). Confirmed quantities prevent deletion or reduction below latest
confirmed quantity (23514). Over/under contract allocation remains visible, never blocked.

## DD-CQ-3 — cumulative BAST records and three audited RPCs (Director 2026-10-21)

Headers/lines per spec §8.2 are client-SELECT-only, with Draft/Confirmed/Withdrawn lifecycle.
prepare_work_order_acceptance creates/replaces Draft fields+lines on an Issued WO under
may_record_project_progress; allocated lines only, no repeats, finite nonnegative ≤3-dp quantities,
lump sum ≤1, final covers every allocation. Optional document same project. Draft withdrawal is
preparer or Admin/Finance. Confirm is Admin/Finance, distinct from preparer unless 0298 sole active
member, stamped standard/sole_operator, with Issued/Approved same-project document carrying a file.
Confirmed header/lines immutable; at most one confirmed final per WO.

Final confirmation takes billing advisory lock before WO row lock, stamps Σ rounded line amounts
and closes atomically; BW001 above original order net or below billed+pending, naming figures.
Returns closing_value and project dp_held and audits. BAST register document uses ordinary claim
evidence attachment; no new evidence path.

## DD-CQ-4 — server-only closing money and effective net (Director 2026-10-21)

Add nullable work_orders.closing_value numeric(14,2) and closing_acceptance_id. Withhold client
writes; narrow confirm-only flag (0252 pattern) and immutable-once-set trigger. Effective net is
coalesce(closing_value, original order value excl. tax). Replace operational order-net expressions
in work_order_billing, assert_work_order_invoiceable, get_project_drawdown and transition_work_order's
issue committed sum. Original PO display and final upper-bound check retain original order net.
ADR-0091 records the field and alternatives.

## DD-CQ-5 — quantity-earned project billing (Director 2026-10-21)

For each line: A = latest assessed qty (0 absent); closed_alloc = allocations on Closed WOs with
confirmed final; closed_final = their final accepted quantities; open_cap=max(contract qty−closed_final,0).
Earned qty = closed_final + clamp(A−closed_alloc,0,open_cap); earned value = round(qty×rate,2).
Stage BAST is evidence/pre-fill, not an earning override. Same formula for lump-sum fractions.

get_project_billing adds earned_value; per-line basis, line_no, ordered (Issued+Closed), accepted
(latest confirmed BAST per WO), closed_final, earned qty, contract balance (contract−Issued
allocations−closed_final), and allocations with WO/BoQ ids, allocated/claimed/accepted quantities
and final flag. summarizeBilling uses earned_value with lines, otherwise pctOf; WIP=earned−work_billed.
Management-pack pct_complete unchanged; recognition alignment is a follow-up to #765.

## DD-CQ-6 — allocation scope and BAST pre-fill for claims (Director 2026-10-21)

WO claims require allocated lines; no-WO claims require lines with no allocation anywhere. Evidence,
immutability, DP recovery and SoD unchanged; DD-BWO-4 cap now effective net. WO pre-fill uses latest
confirmed BAST minus live claimed on that WO, else min(assessed−all live claimed, allocation−claimed
on WO); omit ≤0. Replaces single-link scope in DD-PBL-4 / FR-PB-002 / FR-PB-007, not claim/invoice
work-order fields. Pre-fill remains editable, not a new quantity cap.

## DD-CQ-7 — contract_lines in pmo load (Director 2026-10-21)

Per-project contract_lines entries contain key, optional line_no, required ERP item_code,
description, unit, quantity, rate and optional basis. Default basis from unit; POST boq_items with
import_key=key; existing project/key or 23505 is skipped, never updated. Validate whole input and
resolve every reference before writes; dry run reports all problems or valid plan. Add boq_items to
CLI LOAD_TABLES and guard admin_write_tables together in migration 0337, preserving active-Admin
GET/POST-only tier. Update CLI spec §2 and runbook §4; corrections stay in app.

## DD-CQ-8 — line, allocation and acceptance authority (Director 2026-10-21)

Lines/basis and allocations use unchanged BoQ writers Admin/Executive/PM/Finance. BAST prepare
uses project's PM or Finance rank+ (may_record_project_progress); confirm Admin/Finance with
DD-CQ-3 SoD and sole-operator exception. Claims unchanged. Full ACs and owning layers live in
progress-billing spec §8; sequential lanes in `docs/plans/2026-10-21-contract-quantities.md`.

## DD-CQ-9 — a work order with contract lines closes only by its final BAST (Director 2026-10-21)

`transition_work_order` refuses Issued → Closed for a work order that has allocations; its confirmed
final BAST closes it (DD-CQ-3). Work orders with no allocations keep the manual close. Already-Closed
work orders are not migrated (none has allocations; no closing value means they read at order net).
Management-pack earned-value recognition is follow-up #1279.

**OD-TASK-FIN-1 (owner, 2026-10-23)** — Finance works tasks exactly like an Engineer: creates tasks (incl. meeting `/action`), edits tasks it created, changes status on tasks assigned to it, and gets the My Tasks doorway (rail + ⌘K); it does not edit, delete or archive other people's tasks. Supersedes the earlier Finance task scope where it differs. Enforced by migration 0355 (RLS + column guard) and the ClickUp task authorization; proof `AC-TASK-FIN-001`.

## OD-VISUAL-RESET — composition rulings are evidence, not locks; looks are judged rendered (owner 2026-10-25)

Owner, after the #806 slices still read as patched tiles: "I don't want a redesign of changing colors and font. But logical, intent and intuitiveness of UX, IA and IxD of this app needs to be so much more enhanced", and the skills (impeccable, taste, ui-ux-pro-max) should drive the result, not owner-raised findings. Mirrors gordi-mos OD-2026-10-11-VISUAL-RESET. Decided:

- Past rulings about layout, placement, page composition, molecules and "equal or simpler" (DESIGN.md §7, DD/OD layout notes, the subtraction rule as a veto) become **evidence** a design pass may overturn. Tokens, colour, type (ADR-0068), domain language, roles/RLS, money rules and accessibility stay binding.
- `DESIGN.md` is the token sheet only. Page composition authority is the owner's approval of **rendered screens**. No document pins where a block sits.
- A test asserts what a user can do, never how it looks. Look-pinning tests are deleted when the page they pin is recomposed; behaviour, a11y, money and role tests stay.
- UI work is done only with 390 and 1440 screenshots of **every state** (each toggle, period, empty, light/dark), an empty impeccable detector result and no serious axe findings on the touched routes. A figure keeps its form across its own controls: a toggle changes the numbers, never the chart type or layout.
- Redesign PRs get machine gates plus one security review only when auth, RLS or money files change. No spec or code-quality rounds on composition. Round cap: one review, one fix.
- Every owner screenshot becomes a GitHub issue the same day (label `ux-owner`), before anyone touches code.
- *Amended 2026-10-27 (owner):* the area-by-area #806 redesign (2026-10-25/26) was reverted from dev; the UX standard, area specs and route-job rules went with it (rules produced compliance, not design). Restart is one screen at a time, rendered, owner-approved before the next.

**OD-CI-REDESIGN-LANE (owner, 2026-10-25)** — CI on dev is allowed but must be worthwhile: a redesign-lane PR (`redesign/*` → dev) runs the local gates first (`npm run typecheck`, `npx eslint --max-warnings=0 <touched>`, `scripts/with-test-lock.sh … vitest run --changed origin/dev`, `scripts/ux-proof.sh` on touched routes), then is pushed **once** so CI's fast lane runs once; rebase only right before merge; no re-runs for timing-only failures; docs deliverables push direct to dev with no PR; small areas are batched into one PR. Main is never used to find out whether a branch is green: its CI runs once per release. *Superseded 2026-12-01 for timing-only reds: a timeout is a speed signal, see OD-CI-PROOF-1.*

### OD-CI-REDESIGN-LANE amendment (2026-10-26, owner: finish in hours, not days)
The local gate for redesign builds and fix rounds no longer includes `vitest --changed origin/dev` or any full suite: CI's unit shards are the full proof on the dev PR. Local gate = `check:guards`, typecheck, eslint on touched files, directly touched tests, touched e2e, `ux-proof` with real-shaped captures. Rendered reviews run in parallel across Sol, Argon and GLM (one PR each); fix rounds use Sol medium; merge on CI green plus the Director's P1 check, P2 leftovers filed as issues.

### OD-LOCAL-GATE-LIGHT (2026-10-26, owner) — no local full suite, CI shards are the proof
Standing rule for the whole project, not only the redesign lane: the local pre-PR gate is `check:guards`, typecheck, eslint on touched files, the directly touched test files, touched e2e, rendered captures for UI, touched pgTAP for DB. `vitest --changed origin/dev` and full local suites are dropped: CI's two unit shards + pgTAP are the full proof on every PR to dev. Reason: on a shared Mac with parallel builds, one near-full local run per build serialised everything behind the test lock for hours and drove builders to bypass the lock. Supersedes the local-gate wording in older plans and briefs.


### DD-ERP-PARTY-DRAFT — party creation and draft case authoring (Director, 2026-10-29)

When ERP owns companies, new parties use the supported Customer or Supplier flow; Internal remains an
own-organization marker. Creating a contact for an ERP-owned party requires a Customer or Supplier mapping.
Mirrored contact identity fields stay with ERP while PMO-only enhancements remain editable. Draft procurement
line values may be authored by an authorized requester or purchasing writer until a case command or ERP
reference establishes the external record; recovery uses the submitted case snapshot.

### DD-PROC-HEADER-REQUESTER — requester header editing (Director, 2026-10-29)

A requester or same-organization Admin may edit the existing procurement header fields while the case
is Draft or Rejected. The header command checks active membership, the procurement feature, referenced
records and case ownership, and leaves identity, lifecycle and accounting fields outside its input.

### DD-BKIND-1 — billing kinds on project invoices (Director, 2026-10-31)

A project invoice carries one billing kind, `contract` (default) or `other`, as a constrained column on
`sales_invoices`. Only Contract billing draws down the contract value; `get_project_finances` is the single
calculation authority and Other billing stays in revenue, settlement, outstanding and margin. When Contract
billing exceeds a known contract value the same payload carries the exact excess and every contributing
Contract invoice, so the list reconciles to the headline by construction and cannot be truncated. Kind is
written by three definer paths only (project assignment, a kind-only correction for any linked invoice, native
creation) plus the connected-creation mirror writer; an omitted kind keeps the stored one, so a classified
invoice is never silently flipped. It is PMO metadata and never reaches an ERP body. Rollback refuses while any
Other invoice exists, so no classification silently changes meaning.

### OD-ERP-ANYTIME-1 — PMO syncs with the ERP whenever the connection is made (owner, 2026-10-31)
PMO must sync with the ERP in all four cases: a new org whose ERP already holds data; a new org with no ERP (connected later); an operational org connecting to a new, empty ERP (PMO's data is pushed out); an operational org connecting to an ERP that already holds data (match both sides, no duplicates, no double count). Setup maps once with bulk-accepted auto-proposals. ERPNext and Odoo follow the same sync workflow through one adapter contract with one contract test suite; an ERPNext sync-workflow change is made in the shared seam or replicated to Odoo where the ERP allows. Spec: `docs/specs/erp-connect-anytime.spec.md`.

### DD-ODC-052 — who decides Odoo party review rows (Director, 2026-11-02; for owner review)
- The connect-anytime setup gate wins over FR-ODC-052's "Admin or Finance": party review rows are decided by an Admin, account rows by Finance, the same for every ERP. Reason: one setup screen and one gate for all tiers; the connect-anytime spec is the later owner-signed one.

### OD-GRILL-20261101 — owner rulings, grill of 2026-11-01
- **Specs signed:** connect-an-ERP-anytime (OQ-ECA-1..4 defaults, "for now"), subcontract acceptance #1513 (OQ-1..10 defaults), equipment usage #1519 (OQ-1..9 defaults).
- **Work orders are the project's billing milestones (#1592).** The project plan shows each work order as a milestone: dates, value, billing status (Planned / In progress / Invoiced / Paid), "Invoice this"; each work order shows days since its acceptance with no invoice yet. OD-BILL-1 stands (bill by the client's PO); this is the same record shown on the plan, no second entry. The showreel is a teaser and is **not re-cut**.
- **Reel differences (#1593):** build drag-and-drop on the Sales Pipeline board and the project Tasks board (same rules and confirms as the status menu; the menu stays for keyboard users); build the "Signed" pill with its date. Not built: an "In review" task status, the reel's sidebar names.
- **Pipeline dates (CRM-grade history):** every stage entry is kept (stage, date, who, when recorded), including going back for a re-tender or re-quote; a stage entry's date is the stage's key date ("Quoted", "Tender sent", "Signed" = contract date, "Lost"). Project admin and above, including PMs, may backdate or add a skipped stage; a new entry is never dated before the previous one; every change is audited. Issuing a quotation document proposes the Quoted date. The card shows one concise line for the latest entry ("Quoted 12 Oct · 20 d"); the full history is on the deal page; bulk import takes a date per stage.
- **Assistant reminders (#1594):** build a confirmed "Remind this person": the assistant proposes, the user confirms, the recipient gets an in-app notification; same org, active member, daily cap.
- **Evals (#1596):** run the two reel journeys 10 times each on the deployed model (DeepSeek 4.1 Flash); bar 9/10; only the scores are stored.

### DD-EQU-1 — equipment allocation drill-down: Project Managers see their share and non-payroll amounts only (Director, 2026-11-02)

In the equipment allocation drill-down (`list_equipment_allocations`), a Project Manager reads their share and the
amounts of non-Employee-party pools. The pool, its line count and the driver total are null for them on every row,
and so is the amount of any Employee-party row. Admin, Finance and Executive read every value. The ledger-read
ruling (0311, mirror rows for Admin/Finance/Executive) outranks FR-EQU-062 and FR-EQU-044, which are amended to
say so. Proven in `supabase/tests/equipment_actual_cost.test.sql` (one row per hidden field, PM null / Finance value).

## OD-SIGN-20261102 — three EPC-route specs signed with their defaults (owner 2026-11-02)
The owner signed `docs/specs/odoo-purchase-to-payment.spec.md` (#1505), `docs/specs/odoo-client-invoices.spec.md` (#1506) and `docs/specs/time-and-materials-claims.spec.md` (#1514), accepting every owner-decision default as written. This includes #1506's default that retention (holding part of a claim and releasing it later) stays out of scope; it remains tracked separately (#1572). Builds follow each spec's plan; money slices ship alone.

### DD-OPP-P9-OUTBOX — Odoo procurement money writes use the shared outbox (Director, 2026-11-04)
The shipped `adapter-dispatch` selects `resolveOdooMoneyOutboxDeps` for Odoo, and P6 is on `dev` (#1781).
The Odoo runbook describes the shared outbox, same-intent retries and bounded sweep recovery. Interruption
evidence is covered by the receipt bed (`odooReceipt.bed.test.ts`), the bill/payment bed
(`odooPayment.bed.test.ts`) and the AC-OPP-062 sweep case in `odooPurchase.bed.test.ts`: the sweep recovers
a lost bill-post response and a payment-create response lost after Odoo accepts it, and a second in-flight
payment intent for the same bill is refused. An edited bill anchor remains held. This sweep-bed evidence
covers bills and payments; order, receipt and revision recovery are covered by adapter and recovery unit
tests. Deno tests cover recorded-actor reauthorization, candidate reservation, PO-family ownership handling
and rejection of amount-only adoption. The browser journey proves replay after a lost browser response.
This records scoped implementation evidence only; release readiness remains the owner's decision.
**Update 2026-11-07:** the sweep-recovery condition on the four procurement declarations is met by #1901, so
`purchase.push`, `bill.push`, `vendor-payment.push` and `purchase-order.revise` are declared `supported` once the
shared push suites' link cases pass against the production resolver (Odoo procurement runs the shared link check before adapter selection).

## OD-OCI-C9-20261104 — honest #1506 workflow claims (implementation evidence)
The Odoo adapter declares `invoice.push` supported at the version exercised by its shared contract suite. `invoice.pair-existing` remains pending on #1506 (`receipt.read` became supported 2026-11-07: the harness classifies both payment directions through the production feeds); `cutover.revenue` stays pending on #1602 until its shared suite exists. C7 tax-document review remains on owner hold: `tax-document.read` stays pending on #1506; do not claim that Odoo-held tax-document facts are available until that review closes. `cutover.activation` is covered by the P9 production resolver contract. The recorded receipt journal must be a bank or cash journal with an inbound payment method. Client-withheld tax requires a company-currency current-asset or prepayment account configured in the Odoo setup checklist. Odoo money writes use the revenue outbox; this evidence does not make a release-readiness claim.
**Update 2026-11-07 (C7):** Odoo tax documents shipped without export per owner ruling (2026-11-07): FR-OCI-094 stands (write no ERP tax-document fields), capability `tax-document.read` is declared unavailable with a plain reason, hand-recorded e-Faktur remains PMO-owned, and migration slot 0514 is returned unused.

Verification after the final dev merge (#1872): adapter-seam and Odoo integration unit suites passed (212 files, 3,031 tests); the C9 bed composite passed 2/2 tests; the served AC-OCI-100 journey passed 1/1 Chromium spec with 10/10 auth setup checks. Changed-line coverage was 50/54 (92.6%), and the post-merge affected-e2e gate found no additional supported UI paths to run.

### OD-1530-COMMIT — PMO open commitment is the order total minus what is already paid (Director ruling, 2026-11-03)
For an org without an active ERP binding (#1530), budget actuals are PMO paid purchases, so a purchase's open
commitment is `total_value − pre-tax paid amount` (floor 0), the PMO analogue of ADR-0093 §2 (total minus what is
already spent). Rules: no amount counts twice — a disconnected org reads no ledger snapshot or attribution term
(0307), even when an old snapshot survives; paid amounts are compared at their pre-tax value, the basis of the
budget and the order total; sums are in the project currency, and an org-currency internal charge on a project in
another currency is unknown, not relabelled; an unusable paid amount keeps the full order total committed. Spec:
`procurement-flexible-entry.spec.md` FR-PFE-035/036, NFR-PFE-002, AC-PFE-005.

### DD-1739-SPLIT — one PMO position, two figures: spend and open commitment (applies OD-1530-COMMIT to the list and dashboards)
The Projects list and the dashboards read ONE PMO figure per project — the sum of every ordered..paid purchase total —
so a half-paid 1,000 purchase read 1,000 Actual on the list and 500 Spent / 500 Committed on the Budget tab (#1739).
The basis is now the same on every surface, because the position itself is two figures: `project_pmo_spent_position`
(pre-tax paid + the internal equipment charge — the Budget tab's Spent) and `project_pmo_commitment_position` (the open
commitment of FR-PFE-036 — the Budget tab's Committed). A surface that means recorded spend reads the spent figure; a
surface that means budget consumption (the list's Budget used, the at-risk rule) reads spent + committed.
- **Who sees what.** Finance, Executive, Admin and Project Manager at an org with no ERP binding: the list Actual, the
  executive and PM dashboards show spent (500 of the half-paid 1,000); Budget used and at-risk use spent + committed
  (1,000). The Finance home's budget review keeps its one purchase figure (Σ ordered..paid totals, purchases only) and
  labels it "Committed + spent" for such an org; a ledger org's column stays "Spent" (the ledger Actual).
  `get_finance_budget_review` rows carry `ledger_owned` for that label. ERP-ledger orgs keep their ledger basis.
- **Uncategorized paid purchase counts.** The Budget tab's per-category table goes unknown when a paid purchase has no
  `budget_category`; the project total has no category to misplace it into, so the spent position counts it. Before this
  change the list showed the order total for such a project; blanking it would have been a new regression. The Budget tab
  keeps its own coverage rule.
- **Exception to "spent + committed = the old ordered total".** The internal equipment hire charge is spend (the Budget
  tab counts it) and a payment on a cancelled order is cash already out (nothing stays committed). Spent + committed can
  therefore exceed the old total by those amounts, and a project can reach the at-risk line sooner. This is deliberate.
- **Delivery summary.** `get_projects_delivery.committed_spend` is not redefined; nothing renders it. It follows the
  commitment position (the open commitment).
Proven in `supabase/tests/0700_pmo_spend_split.test.sql` (500/500 for a half-paid 1,000 purchase against the real
collection and project-finances reads; uncategorized and cancelled-paid cases; a ledger org still reads its ledger
Actual) and `pmo-portal/pages/project-detail/budget/__tests__/pmoSpendSplit.test.ts` (client derivations on that payload).

### OD-VISION-ERP — PMO is an ERP; a client with no ERP is the floor (owner, 2026-11-03)
The product vision is **PMO as an ERP**. At minimum PMO covers, on its own, a client that runs **no ERP**: its books,
receivables and payables, bank, statements, tax and close all live in PMO. A connected ERPNext or Odoo stays optional;
when one is connected it owns the domains the ownership map gives it (ADR-0055 §5), the same switch native revenue
already uses (OD-NAR / #784). This supersedes, for orgs with no ERP, the "PMO has no ledger / no homegrown ledger" stance
in ADR-0048 and ADR-0055 §5. Building a native ledger **extends** the vision, it does not reverse a decision. Not
scheduled yet: the owner said record, don't build (2026-11-03). A future build takes a new ADR for the native ledger
and a roadmap map.

### DD-1418-ATTENTION — the dashboard's Delivery five is a true attention ranking, computed in the read model (Directive, 2026-11-07, #1418)
The executive dashboard's five project rows were the five largest contracts, re-sorted on the client by spend percentage — so
a small project with overdue work and a blown budget could never appear. The ranking now lives in the same
`get_executive_dashboard` payload as a second key, `attention_projects` (0732; `top_projects` is untouched for its other
readers; no new round trip, and the screen renders the returned order and never re-sorts): a project ranks first by the
number of DISTINCT signal kinds it carries — overdue work, over budget, waiting approvals (0–3) — then by more overdue items
(overdue open tasks + overdue milestones + overdue client invoices), then more waiting approvals (project-scoped Requested
procurements + Submitted expense claims), then a higher budget-consumption ratio, then contract value, then id — so ties are
deterministic. Each signal is an EXISTING definition reused, not a new one: overdue tasks follow the agent-chat
whats_overdue rule; an overdue milestone is the project-detail rule (target past, effective % under 100, started); an
overdue invoice is the AR due-date rule; "over budget" is the dashboard's own at-risk basis (spent + open commitment, ledger
Actual for an ERP-ledger org) past 100% of the Active budget, with the ratio null — never a false zero — when the basis
cannot be compared; "today" is the org-local day. Money size is deliberately not an ingredient of the ranking (that was
the defect); contract value only breaks a tie between equally pressing projects. The population is the active delivery set
(active_delivery_project_statuses(): Won Pending KoM, Ongoing, On Hold, Internal; Close Out is out), and tenancy and role visibility are exactly as before: the function is still SECURITY INVOKER so
every signal read runs under the caller's RLS, and the function adds no per-role filter of its own, so each viewer sees the
ranking over the projects and signals their role can read (as with top_projects); the role-aware queues stay on the "waiting for you" line. Proven in
`supabase/tests/0732_executive_attention_ranking.test.sql` (AC-1418-01..18) and
`pmo-portal/pages/ExecutiveDashboard.test.tsx` (F2/#1418, returned order rendered).

### DD-TMN-1 — A no-ERP org invoices a T&M claim through its own RPC; invoice id = claim id (#1817, 2026-11-06)
`create_native_tm_invoice(claim)` (migration 0704) is a new RPC, not a `p_id` argument on `create_native_sales_invoice`:
that function is pinned by signature in six pgTAP files, the function-ACL proof and the isolation manifest, and a
client-supplied id on a general creator would need the whole claim gate inside it anyway. The cost is VAT/currency drift
between the two creators, covered by a parity test (AC-TM-025). The invoice takes the claim's id, which is the
double-billing guard (primary key plus an explicit check that also blocks a cancelled invoice) and how the existing author
trigger finds the claim. The work-order fence refuses any insert that reuses a claim id; it now lets this RPC through
with a transaction-local marker that names the claim. Defaults taken from the plan (owner questions open): the approval
rule is unchanged (a sole-operator org cannot approve its own invoice); volume claims stay out of scope; one line per rate
line, no item code; no re-invoice after a cancel.

### DD-NCI-1 — A no-ERP org invoices a progress or down-payment claim through its own RPC (#2465, 2026-11-16)
`create_native_progress_claim_invoice(claim)` (migration 0924) is `create_native_tm_invoice` (DD-TMN-1) for the other two claim
kinds, with the same id-is-claim-id guard and approval rule. Its lines are the claim's own lines plus one negative line for the
down payment recovered, so the invoice total is the claim's net (the ERP raise builds the same figures, `canonicalProgressLines`).
Nothing in SQL ever refused creating, evidencing or withdrawing a claim without an ERP; only the Billing tab did, so the
change there is the gate. No reader changes: every money reader goes through `sales_invoice_work_billed` and counts the row once.
A down-payment claim needs an item, which is picked from the ERP's item list: with no ERP and no item set, the claim names one
fixed PMO item (`native_down_payment_item()`); an ERP-owned organisation with no item is refused as before, and the ERP raise
refuses a claim that names the PMO item, in plain words, rather than send it. A claim whose net is zero is not invoiced (nothing
to approve or pay). A claim with a cancelled native invoice cannot be withdrawn or re-raised, as with an ERP invoice today.

### DD-1413-RESUBMIT — any approver-role member may resubmit a returned budget draft (#1413)
Resubmit is open to every approver-role member, including the one who returned it. Nothing breaks: activation separation of duties still runs in full on the resubmitted draft.

### DD-TAX-4 — budget used reads budget lines as before-tax cost, interim (#2208)
Budget lines record no tax basis (DD-TAX-3) and spend against a budget is measured before tax. Until a budget carries its
own basis (#2208, defaulting from the organisation's default per OD-TAX-1), budget lines are read as before-tax cost,
consumption stays before tax, and every budget-used figure and its help text says "before tax". Pending owner
confirmation. What breaks under this interim: an organisation that budgets including recoverable tax sees budget used
understated by the tax rate.

### DD-FX-2 — rupiah equivalents read "≈ IDR … (using IDR … rate)"; the Budget tab shows a mixed-currency position in rupiah (owner, 2026-11-15, #2249; extends DD-FX-1)
Every approximate rupiah equivalent reads `≈ IDR 1,623,456 (using IDR 18,500 rate)` (Indonesian `≈ IDR 1.623.456 (kurs IDR 18.500)`); a total summed at each row's own date reads `(using IDR rate of each date)`. The publication date sits in the element's title and screen-reader text ("JISDOR rate of 2026-10-09"). A foreign-currency equivalent of a rupiah amount is never shown. A dated document uses the latest rate on or before its date; when none exists it uses the latest rate available as of the organisation day. With no rate ever uploaded the figure reads `—`: a person who may upload exchange rates sees "Upload an exchange rate" (to Administration → Exchange rates), everyone else "No exchange rate uploaded".
On a project's Budget tab, when the budget, spending and open orders are in different currencies, each exact figure stays in its own currency with its `≈ IDR` line beneath; **Budget used** (`≈ 42%`) and **Left after open orders** (`≈ IDR …`) are computed in rupiah at the latest rate on or before the organisation's today, each captioned "using IDR … rate". The tab has no hidden-figures row: a figure that cannot be shown reads `—` on its own card with one short caption, and the longer reason sits behind the card's help icon.
Display only: no stored amount, export, tax basis, margin, approval limit, approval routing or money transition reads an approximate figure, and `can()` never takes one.

### DD-2317-TYPECHECK — the app typecheck is four `tsc -b` projects (#2317)
`npm run typecheck` builds, as separate processes, `tsconfig.app.json` (what `index.tsx` reaches, composite), then
`tsconfig.server.json` (the remaining non-test code: adapter seams the edge functions run, build helpers, unimported
modules; composite), then `tsconfig.test.json` (unit tests) and `tsconfig.tooling.json` (e2e, evals, build/lint
configs). Later projects read earlier ones through declarations written to `<repo>/.tsbuild` (gitignored, outside
`pmo-portal/` so guard scripts never walk it). Each extends `tsconfig.json` unchanged, so every file is still checked
with the same options. The app/server file lists are derived from imports, never hand-edited: after a TS6307 (the app
now imports a server file, or a new file outside `pmo-portal/`), run `node test/tsconfigProjects.mjs --write`.
`test/tsconfigProjects.test.ts` keeps the lists exact and the partition complete. What breaks without the split: the
single program needed 4.4–4.6 GB of heap.

### OD-APPROVAL-LEFT — the approval panel's last figure is "Left after this purchase", over the whole budget (owner, 2026-11-16)
Amends OD-W5-4 and ADR-0034 §5. The panel's figure was budget − open orders − Reserved − this request: it left out recorded spending, so a project that had already spent most of its budget looked roomy. It is now **Left after this purchase = Active budget − recorded spending − open orders − Reserved − this purchase**, in exact cents, each amount counted once, in the one pure helper `computeBudgetSignal`.
- **Spending** is the project header's own reading (`useProjectBudgetPositions`, the same one Budget used divides): paid pre-tax on PMO, the ledger actual on ERP. No sum of its own in the page.
- **Open orders** are the order total less the part `spent` already holds. PMO: the same row of that reading (`openCommitment`, OD-1530-COMMIT). ERP: the per-order position `project_committed_spend` (ADR-0093 §2), because the reading carries none. A paid or ledger-held part is therefore in spending and never again in open orders.
- **Reserved stays subtracted** (FR-RB-010; subtracting it is what stopped two approvers spending the same headroom, ADR-0034). A request already inside Reserved, or already an order, is not subtracted again.
- **Unknown is never drawn as a number.** When spending or open orders are not known (failed read, no ledger reading, another currency, purchasing kept outside PMO) the Left tile says so, with no bar and no advisory. When **only spending** is unknown and open orders and Reserved are known in the project currency, the panel also states the figure without it, under its own label ("Without spending: {amount} left after orders, reserved and this purchase."; the tile itself reads "Not known"), visible without a click on the record page, the Purchases preview and the inbox row. That amount is never shown under the Left label, in the tile, or on the bar. If open orders are also unknown, only the reason is shown.
- The bar shows the same quantity: "Spent or committed, with this one: N%", the exact complement of the Left figure. The two over-budget advisories became one, shown when the figure is negative, naming the negative amount.
- The old purchasing-only tile ("Not yet committed to purchases") is gone: two "left" figures on different bases is the confusion this removes. The record header line for an ordered purchase uses the same helper ("Left in budget X") and no longer counts the order twice.
- Holding the panel until the reading and the purchasing ownership have loaded is accepted (the decision figure needs both, so it never flashes "not known").
- A payment now refreshes the budget positions as well as committed and reserved spend, so spending cannot lag behind open orders.
- **Approval routing** is decided in SQL (OD-APPROVER-BASIS), which reads this same project reading; the figure itself stays advisory (OD-W5-4).
- **Known ceiling (ERP, same as the project Budget tab):** a ledger cost not linked to its order is counted as both actual and open order: conservative. A held cost posted to an account not mapped to the project is in neither. Both come from ADR-0093's mapping; this slice adds no new double count or omission.

### OD-APPROVER-BASIS — who approves a spend is judged on recorded spending, open orders and reserved, then on the whole project budget (owner, 2026-11-16)
Amends DD-APR-2 and ADR-0075 §3 (migration 1016). `spend_approval_route` judges a request on two tests, in this order, and both send it to the senior set:
- **Line:** recorded spending on the line + open orders + reserved + approved claims not yet in recorded spending, plus the request, against the line budget (`exceeds_line`). Recorded spending is the Budget tab's by-category Actual (`project_finance_actuals`: the ledger actual with an accounting system, otherwise paid purchases before tax plus internal hire charges). Open orders are the order total less what recorded spending holds (`procurement_open_commitment`). Purchasing kept outside PMO does not change this: PMO's own order rows are counted. Each cost is counted once.
- **Project:** project budget − recorded spending − open orders − reserved − the request, below zero (`exceeds_project`), read from `project_budget_positions` (the approval panel's reading; nothing derived twice).
- **Reason order:** the role-free reasons, `spending_not_visible`, the unknowns (`spending_unknown`, `currency_mismatch`), `exceeds_line`, `exceeds_project`, `budget_changed`, `within_budget`.
- **Below approval rank** (an Engineer submitting, a requester reading): spending is not read; the reason is `spending_not_visible`, no figures are returned, and the route names the project's approvers and the senior set together, so a submit notifies the person who will decide.
- **Unknown spending** (no ledger reading, an unmapped category, an unusable amount) routes to the senior set.
- **No senior set:** the senior outcome (any reason) falls to the project's named approvers, never to everyone; the flat matrix applies only when the project has none either; nobody eligible among them leaves it to an Admin.
- **Shape:** the figures are read once per list by the two list RPCs and per call by `spend_approval_route`; one display-only logic function takes them and decides who may see them from the caller's real rank. All SECURITY INVOKER. Every decision, notification and eligibility check calls `spend_approval_route`.
- Known ceiling (ERP): a bill posted after the last ledger snapshot leaves open orders at once and reaches recorded spending at the next snapshot. Spending with no budget category counts in the project test only.

## DD-WPVA-1 — Work-order financial attribution (2026-11-20)

For #2519, project and contract totals use the existing project-finance basis; work orders divide that total without guessing document attribution. Shared costs use positive direct-cost weights, or a valid custom split; if neither exists they remain unassigned. Allocate cents by largest remainder, preserving the sign of a negative pool. Discipline figures cover planned and actual costs, with revenue and profit at work-order, project and contract levels. The detailed attribution, billing and rounding rules are in [the plan-versus-actual spec](specs/work-order-plan-vs-actual.spec.md); the discipline plan editor and work-order page integration follow separately.

## OD-SCOPE — contractor scope for the 15 December 2026 release (owner, 2026-11-21, map #2516)

Rulings from the scope review of the first contractor client's requirements. They replace the owner rule of 2026-11-20 on this map
("no new builds for 15 Dec", the February to Q2 ordering). The map's tickets carry the work; the roadmap carries the order.

### OD-SCOPE-1 — three buckets: live 15 Dec, Q1 2027, outside the proposal
Every need sits in one bucket: **live** on 15 December 2026 (in production, built and waiting for release, or built for the release),
**Q1 2027** (January to March), or **outside** the proposal. The earlier rule that nothing new is built for 15 December is withdrawn: the
builds and the finished branches both ship for 15 December, and nothing is held for the second quarter. A build at risk drops to January
rather than delaying the release.

### OD-SCOPE-2 — no client process in code
Every item is a setting or data the client fills in. No client's stage names, day counts, document names or step order are written
into PMO. A habit of one client ships only as a client-configured automation (Q1 2027).

### OD-SCOPE-3 — built-in roles grow from 5 to 28; custom roles are Q1
No custom roles on 15 December. The built-in set grows from 5 to 28 roles in three levels (manager, officer, field) across the
functions a contractor has. Each new role starts from one of today's five access levels, so nothing a current client can do changes.
Role names are renameable per client. Custom roles, custom approvals, automations and custom fields are Q1 2027 (roles map #902).
**What breaks without it:** a contractor's functions cannot be told apart, so access follows five blunt levels.

**Amendment (owner, 30 Nov 2026):** confirmed custom role access stays Q1 2027 (ADR-0103). For 15 December every built-in role that MP's process needs to differ from its starting access level gets its own rights now, with the existing held-only job-role grant pattern, each proven by an on-screen test as that role. Closing that gap is first priority.

**Amendment (Director, 30 Nov 2026) — crew hours and spending stand-ins (#2822, #3233):**
- Crew hours per work order (the no-money hours rows, migration 2909) go to the project's own Project Manager and its Deputy
  Project Manager only. The engineer read and other manager-level readers get nothing new: money per work order beside hours
  per work order would give a class rate.
- A stand-in decides spending only when the stand-in row is marked for spending (`covers_spending`, default off, so no existing
  material-request stand-in gains anything). Only on the project's own within-budget route, where the person away is the
  project's manager or deputy and is named on it; never on a senior, tiered, over-budget, unknown-figure or Admin-only route,
  nor where a default approver fills an Admin-only route. The person away marks it (for a stand-in at their access level or
  below), or an Admin does; each mark is audited. One hop, fail closed, never the requester or the purchase's requester; same
  organisation, active people.
- The stand-in carries the person away's separation of duties: none for a person away who activated the project's active budget
  or raised the purchase, and the person away never pays what was decided for them. A mark the person away set holds only while
  the stand-in stays at their access level or below (checked at each decision). A deputy's marked stand-in reads the project's
  money page.
- Every spending decision records `acting_for` (the person stood in for; empty when the decider is on the route in their own
  right). The purchase and claim screens and the record history show "<stand-in> for <person away>".
- Spec: `docs/specs/spend-stand-ins.spec.md`. **What breaks without it:** a stand-in set up for material requests would
  silently decide spending an Admin routed elsewhere, and the record would not say whose decision it was.

**DD (Director, 30 Nov 2026), Billing Officer:** the `billing_officer` job role does billing steps and raises the customer invoice. Every other Finance decision is refused for a person holding that key (held-only; a Finance person with no key keeps every right): approving, paying or cancelling an approved customer invoice; approving, returning or paying purchases, their amounts and variations; expense claims and advance returns; site cash top-ups, plans and float changes; subcontract certificates (approve, return, cancel once submitted, bill); journals; releasing a held accounting-system command; customer receipts and their withholding; supplier-side voids; budget activation. The refusal sits on the record each decision writes (migration 2895), so it holds on every PMO path; the accounting-system dispatch refuses a key holder every finance command (payments, receipts, bills, journals, expense and site cash postings, budgets, any sales-invoice command but raising one) while non-finance kinds (their own hours, customers, contacts and other master data, purchasing paperwork, equipment, stock, tasks) pass to their ordinary gates; an unknown kind is refused (fail closed); asking the same held-key test with the caller's token, and again for the stored actor on replay. Approval routes never name a Billing Officer. Customer receipts are closed by default (fail closed): if MP's process gives receipt recording to the Billing Officer, MP can ask for it back.

### OD-SCOPE-4 — light accounts: Foreman and Field user
Two roles are light accounts, counted as a separate, cheaper seat: **Foreman** and **Field user**. A light account has one phone home
screen showing only its own tasks (any project), clock-in at work orders where it is rostered (off-roster goes to the supervisor),
deliveries addressed to it (confirm with count and photo) and issues it reported. No project page, work-order page, list, dashboard,
price or budget. No cap on the number of projects: access follows roster and assignment. The Foreman also ticks their own crew's
roster. Neither enters the daily report on 15 December (Q1 2027, with offline capture). Price and seat counts remain the owner's (#2539).

### OD-SCOPE-5 — the five risk items are promised for 15 December
Labour cost in money, the wider role set, receiving at site with a count, clock-in at the work location, and email. Email goes through
Resend. Labour cost, the role set, light accounts, amount-tier approvals and every stock-ledger change ship alone. (Replaced on 2 January 2027: they join the batch after their own security review, see `CLAUDE.md`.)

### OD-SCOPE-6 — billing: one record, steps on the claim
One billing record, no task copies. Steps live on the claim (owner role, target date, documents, done mark). The board is a view: cards
are claims, columns are steps. A step waiting on a role shows in that person's needs-you list as a pointer and clears itself when the
step completes. Ordinary tasks can still be attached to a claim (#2587). The billing plan only shows candidates, because holding a claim
to the next month can be deliberate; the done-not-claimed reminder is information, off as an alert by default. Over-claim stays a
warning, not a block.

### OD-SCOPE-7 — the daily target is an entered figure
A figure entered per work order per day or per month, spread evenly over working days unless edited. PMO does not calculate it from
crews or productivity.

### OD-SCOPE-8 — material on a validated daily report posts a stock issue
On validation, the report's material lines post a stock issue from the work order's site location to the work order; a corrected
report reverses and re-posts; short stock is flagged, not blocked. Working material out from progress quantities is Q1 2027.

### OD-SCOPE-9 — reservations and borrowing
A reservation holds a quantity of an item at a location for a work order; nothing is physically locked. Stock reads "x free + y
reserved". A request that takes another work order's reserved stock is marked as borrowing and goes to an approval step; whether it
approves or only warns is a setting.

### OD-SCOPE-10 — handover can be confirmed in PMO
A handover is confirmed in PMO by the logged-in person (name, time, counted quantity, photo of the goods and of the receiver); someone
without an account signs on the screen of an account holder's phone with their name typed. This is an alternative to the photographed
signed paper; the client chooses which proof counts per stock tag.

### OD-SCOPE-11 — accounting package: export file only, Q1 2027
An export file of posted transactions. No direct connector in this proposal; one would be quoted separately.

### OD-SCOPE-12 — pulled forward into 15 December
Candidate tracking (a cleared-for-site checklist per person), leave and sick requests, the work-order close-out checklist with
material close-out, daily safety records, candidate work orders, scheduled email reports, the monthly equipment and service plan, a
rental extension step, vendor response time, task groups to a milestone, and stock at risk against site cover.

### OD-SCOPE-13 — terminology grows
The renameable terms grow from 6 to about 20, plus all 28 role names. A client renames any of them in settings; PMO's general word is
the default.

### OD-SCOPE-14 — outside the proposal; PMO is not a workflow engine
Outside: connections to a client's customer systems; a one-off in-house payment site; a workflow engine that runs a client's whole
chart; payroll, grades, contracts, assets, accommodation, sourcing and interviewing; weld-level detail; hardware; purchase-order
financing; a native Android app; source code handover; an uptime guarantee; print layouts identical to a client's own forms. PMO is
not a workflow engine on one condition: every step of a client's flow has a place to be captured (records, billing steps, tasks with
proof, approval chains, checklists; and from Q1 2027 custom approvals and automations).

### OD-SCOPE-15 — what stays Q1 2027
Custom roles, custom approvals with timed steps, automations, custom fields, offline capture with foreman phone entry, batch and lot
tracking, GPS import, the accounting export file, expected final value per contract item, phone push and messaging-app notifications,
material worked out from progress, a time-phased resource plan, a weekly work plan, export of every table, a usage forecast through the
assistant, inspection and test plan points, emergency release, release approved by a named role, and purchasing progress computed
from items bought.

### OD-SCOPE-16 — answers to the nine open owner questions on the map
- Source code (#2532): outside the proposal; terms follow the signed agreement.
- Document storage (#2533): the Microsoft 365 link, already shipped, switched on per client.
- Phone app (#2534): the installable web app on 15 December; offline capture Q1 2027; a native Android app is outside.
- Attendance (#2535): both. The roster tick stays; phone clock-in at the work location ships on 15 December through the light account.
- Workflow engine (#2536): no engine. Configurable stages and approval chains now; custom approvals and automations Q1 2027.
- Field readiness, weekly plans and resource allocation (#2537): the candidate work-order checklist, the close-out checklist and the
  monthly equipment plan on 15 December; the weekly work plan and resource-conflict detection Q1 2027.
- Batch and lot tracking and material close-out (#2538): batch and lot Q1 2027; material close-out with the close-out checklist on 15 December.
- User count and service terms (#2539): stays open; the light seat type is decided and counted separately, price and counts remain the owner's.
- Custom roles (#2540): the 28 built-in roles and light accounts on 15 December; custom roles Q1 2027.

## DD-DPR-1 — Revenue per discipline comes from the contract line (2026-11-21, #2669)

A discipline is set on the contract line (`boq_items.discipline_id`, from the organisation's own list) and validated progress reaches it through the work-order line. Revenue per discipline is the amount frozen at validation, so a later rate change never re-prices history. The headline margin is after shared cost, with the margin before shared cost beside it; cost is exactly what the plan-versus-actual tab already shows, joined and not re-summed. Revenue rows carry a `basis`, so another revenue basis can be added beside validated progress. The view is an organisation setting, off by default, written only by an Admin. Spec: [discipline-profit](specs/discipline-profit.spec.md). This closes the "discipline revenue is not apportioned" line of DD-WPVA-1.

## DD-EBR-1 — earned and billed revenue side by side (Director, 2026-11-21, #2733)

Ruled in `docs/specs/earned-billed-revenue.spec.md`: behind the existing `discipline_profit_enabled` setting (off by default, no
new setting) · earned is validated progress at the frozen rate, billed is claims and invoices excluding tax, never blended across
currencies · earned with no validated progress reads "not available", never zero, and a project with some work orders lacking it
reads "incomplete" with the count · per-discipline billed comes from claim lines, the rest is "Not itemised" · the management
pack's cost and billed are the project tab's own plan-versus-actual roll-up (computed in the app from the same function), so the pack
and the tab never disagree · a management view; statutory recognition and ledger posting are out.

- **DD-NEF-1 (#2734, 2026-11-21) Statements with no accounting system.** "No accounting system" is derived (no externally-owned domain, no active binding, both reads settled; unknown fails closed to today's screen), never stored. Such an organisation sees a Management profit and loss card on Statements and the hub tile linking to Reports instead of "set up accounting"; Admin also gets a pointer to the Profit per discipline setting, whose default is unchanged. No ledger statements in PMO.

### Design record: base levels of the 28 built-in roles (#2709, 2026-11-21)
A record of the design as built, not a new owner ruling; the owner's scope ruling is OD-SCOPE-3.
Managers sit at Project Manager rank or above (Finance Manager at Finance, Executive and Administrator at their own level); officers at Engineer, except Billing Officer and Finance Officer at Finance; Foreman and Field user at Engineer. Project Administrator is Engineer (requests, no approval). Deputy Project Manager is a manager; Site Supervisor an officer; medical documents are held by HR Manager, HR Officer and Administrator only. Assignment is gated by one organization setting, default off, enforced in the database. Full table: `docs/specs/builtin-role-set.spec.md` section 2.

## Director decisions from the 15 December build round (2026-11-22)

- **DD-R1215-1 (#2699) The price-visibility setting ships switched off and without its settings card.** The setting and its masked purchase list are built; the card an Admin would use to turn it on is held back (`HIDE_PRICES_SETTING_AVAILABLE = false`) until the follow-up work on #2699 lands. Reversible by flipping the constant; the ticket stays open.
- **DD-R1215-2 (#2678) The presenter of a toolbox talk is not a protected worker name.** The closing-time report may show who presented; a presenter is acting in a named site role, unlike a worker listed on attendance.
- **DD-R1215-3 (#2703) The former-staff filter control is visible by default.** The ticket named no setting; the default rows are unchanged (former staff hidden until the filter is used), so a setting would add a step with no gain.
- **DD-R1215-4 (#2710) A browser journey states a light account's landing explicitly.** The shared sign-in helper expects the home page; only a journey for a light account passes `{ home: '/my' }`. A full account landing on the phone home is a failure, so the helper must not accept both.
- **DD-R1215-5 (#2706) An unrecorded member-day counts against the attendance rate in every proof.** This restates OD-ATR-2 for tests: the journey expects 1 present of 3 expected = 33.33 %, not 1 of 2 recorded.
- **DD-R1215-6 One integration branch per round, proven as a batch.** A round's branches merge with `--no-ff` onto one branch; database, unit and one browser run prove the batch; a failure ledger is written before any fix worker starts. After a browser run the serial lane's own log is read, because the lane's job can report success while journeys fail (#2742). *Superseded 2026-12-01: one dispatched full CI run proves the batch, see OD-CI-PROOF-1.*

## Batch execution for current and future orchestrators (2026-11-23)

- **OD-R1123-1 Batch integration is the standing execution model.** The owner reaffirmed the
  parallel-build, batch-proof workflow for current and future orchestrators. The authoritative
  procedure and required brief/handoff table are in
  [Batches: many builds, one integration](burst.md).
  Existing acceptance, explicit safety stops and production approval requirements remain intact.

## Decisions for the 24 November management views round

- **DD-MV-1 Billing board column totals.** A billing-board column shows its open-claim count and exact total claim value grouped by currency. Each claim card continues to omit the amount. This supersedes the board-wide reading of OD-BBD-4 that amounts stay only on claims; it preserves OD-BBD-4's per-card rule. The board read remains limited to Finance, Executive and Admin at the database boundary (`docs/specs/billing-board.spec.md`, migrations 2283).

## Decisions from the 22 November fix round and gap round (2026-11-22)

Owner rulings (changing one needs the owner):
- **OD-R1122-1 New features are on for every organisation.** A feature no longer ships behind its own switch. Five module switches per organisation (people and crews, site day, stock, purchasing extras, billing extras) let an Admin turn a module off; a module starts off for an existing organisation only when it has no data in it. Settings that change who can see, approve or pay, or that change a money figure, stay individual and off (price visibility, labour cost, approval by amount, monthly equipment plan, site reports posting stock, email per event). The older per-feature switches are deleted in a later release (#2796).
- **OD-R1122-2 Price visibility is a promise the database keeps.** When the setting ships, a person who may not see prices reads none by any route. It covers purchases, orders, vendor bills, payments, stock values, quotations, request-for-quotation amounts, order changes, equipment rental rates, contract and rate-catalogue rates and subcontract certificate rates. Budgets, bills of quantity and revenue stay visible. The settings card stays held until then (#2699, #2788 to #2790).
- **OD-R1122-3 People documents.** The HR Manager and HR Officer see the status and dates of medical documents, in the app and by email, and read, add and renew every person's other documents. Everyone else is unchanged.
  - **Read with DD-R1124-15 (Director, 24 November; the owner may revisit it):** for a medical document type the person's direct manager
    also receives the expiry warning, as a plain notice that carries no access to the document. OD-R1122-3's own text is unchanged.
- **OD-R1122-4 Five role rights that nothing used are removed** (stock post, stock approve, crew time approve, billing-stage run, invoice raise). A right is added back with its rule when a ticket needs it.
- **OD-R1122-5 The gap round is built now** (map #2755, 26 items), including a manager's approval of a medical release in a minimal form, brought forward from the later-quarter list (#2770). Two items wait for a customer answer: who enters and validates a site report (#2756), and whether a crew may work several work orders in one day (#2757; OD-CRW-2 stands until then, #2767).

Director decisions (binding until revised):
- **DD-R1122-1 Final approval of a material request records the decision only.** Choosing the source warehouse and sending stock is the stock keeper's separate step, limited to a keeper of that location or an Admin; an approver who keeps a warehouse may still name it. The requester decides nothing on their own request.
- **DD-R1122-2 The Approvals menu entry is shown to anyone who can decide something** (an approver on a step, a keeper who confirms, a supervisor who decides check-ins) and stays when nothing is waiting. It never appears and disappears with the queue.
- **DD-R1122-3 Equipment manager.** May add and edit assets, rental terms and targets and end a rental period, and reads the invoice check. Users, roles and terminology stay with the Administrator.
- **DD-R1122-4 Clock-in.** A Foreman who leads a rostered crew counts as rostered when linked to a person. The check-in area form may read the browser's location once, on a tap (same header rule as the phone home).
- **DD-R1122-5 A migration that restates a function takes the body from the database at head**, never from an older file; `check:restated-functions` (enforced from migration 1490) fails a restatement that loses a line without a `-- drops:` reason (#2744).
- **DD-R1122-6 One writer per branch.** After an app restart, list live workers before starting a replacement; a worktree made from a non-`dev` base has its upstream unset, and every push names its branch. Temporary rule-breaking commits for mutation checks go to throwaway `mut/` branches.
- **DD-R1122-7 A browser journey is not deleted because its setup step went away.** It is re-aimed at its goal.
- **DD-R1122-8 Gap-round defaults, each a setting where a customer may differ:** over-claim is a warning, refusal is optional (#2775); the work order's billing checklist is advisory and the claim's own steps keep gating the invoice (#2774, pending the owner's reading of OD-SCOPE-6); a purchase line may name its work order, cost is not split per line (#2785, #2762); a Buyer orders only approved purchases (#2781); class rates price crew members with no login only (#2764).
- **DD-R1123-1 Review rulings on both rounds (23 November), all proven in the database:** a person's manager link is set by an Admin or the people team, and only an Admin names themselves; a medical document's expiry warning goes to holders of the medical right and the direct manager, excluding the worker before release approval (other document types keep their per-type person switch); nobody enters the second time record for, or decides the hours of, their own day; a Project Manager-level reader sees labour-class and head-count cost per work order and discipline, without class or quantity; a medical release can be withdrawn by an Admin or the people team and its decider reassigned by an Admin, and is refused at creation when its only decider would be its creator; equipment rights follow the Equipment Manager job role (a Project Manager with no job role keeps them); the browser location permission is site-wide; a billing step's owner is found by the one deciding function, so a person at the matching access level with no job role yet counts.
- **DD-R1123-2 A test count that changes because a rule deliberately changed is updated with the reason recorded;** its who-is-affected oracle stays.
- **DD-R1123-3 Task progress counts leaves (#2807):** a task counts toward milestone, delivery and dashboard figures when it has no live subtask; a parent shows a roll-up only. Regrouping never moves a figure; a project that already has subtasks sees its figure change once. A parent's own status and due date feed no overdue figure; a subtask with no phase or group takes its parent's; a group is its own named container and need not be a milestone.

## Owner rulings of 24 November: the 23 walk decisions, and the Director's calls of the same day (2026-11-24; map #2516)

The walks of 24 November did each 15 December story on screen as the job role the client gives it, and left 23 questions that only the
owner or the client could answer. The owner answered all 23 that morning; the number of each ruling below is the number of its question.
**Pending customer confirmation** means the owner passed the question to the customer in simpler words and the built default stands
until they answer. **Deferred** means after go-live. What a build made of a ruling is in the spec it names.

Owner rulings (changing one needs the owner):
- **OD-R1124-1 Leave is decided by the worker's own line manager.** The active manager on the person's record is the only decider, also
  when the worker has no login; a Project Manager who is not that manager does not decide it. With no manager set, or an inactive one,
  the request goes to the HR Manager, then to an Admin. The person and whoever entered the request never decide it, whatever their role,
  and the waiting list and the notices name the people who must act. The leave approver-role setting of the leave-requests spec is kept
  for compatibility only and takes no part in the decision (`docs/specs/people-approval-routing.spec.md`).
- **OD-R1124-2 A close-out checklist item may name the job role that owns it, and a document is required on every item.** The holder of
  that job role attaches the document and marks the item done, beside Finance, Admin and the project's manager; an item with no named
  owner keeps those three. The document is required whoever marks the item: the owner kept the rule and dropped the recommended exemption
  for items marked "no document needed". The owner job role is chosen on the checklist template and copied onto the work order when it
  is issued. Extends OD-WCO-6 (`docs/specs/work-order-closeout-checklist.spec.md`).
- **OD-R1124-3 The Quality Inspector may raise an inspection's purchase.** Its approval goes to the Quality Manager or an approver above
  them, never to the person who raised it (`docs/specs/people-approval-routing.spec.md`). A purchase raised for an inspection is money
  path and ships alone.
- **OD-R1124-4 Handover proof is two organisation settings, not a question put to the client.** (a) *Handover scope*: which stock
  movements need a signed handover document, transfers between locations only (the default) or also issues to a project or work order.
  (b) *Proof timing*: the document before posting, or it may follow, in which case the movement posts and stands on the "proof still
  owed" list until the paper is attached. Both are changed by an Admin only and sit together in Administration, Stock settings. Extends
  OD-SCOPE-10, which decides what counts as proof per stock tag (`docs/specs/stock-handover-scope.spec.md`).
- **OD-R1124-5 Material completion is a printable screen, not only an attached document.** One read-only page per work order: each
  material's issued, returned, moved in, moved out, counted difference and balance, with totals. Printed to PDF it is attached to the
  close-out item as its document; values show only to a reader with cost access. Built limit: a counted difference appears only for count
  documents that name the work order (`docs/specs/work-order-material-completion.spec.md`).
- **OD-R1124-6 An order carries one needed-by date and every line follows it.** Pending customer confirmation; built default is an
  organisation setting, off by default. When an Admin turns it on (Administration, Accounting), an order created from then on cannot be
  sent to the supplier (the move to Ordered) without its header date. The date fills every line, a line may carry its own where it
  differs, and the dates freeze once the order is sent (`docs/specs/order-needed-by.spec.md`).
- **OD-R1124-7 A quality check on goods received from a supplier waits for the customer.** Pending customer confirmation; not built.
  Built default: a supplier's goods enter stock in full as counted, as today. The rule put to the customer is the one a two-step transfer
  already has: the storekeeper records pass or fail with the accepted and rejected quantities, and only the accepted part enters stock.
- **OD-R1124-8 Goods are received against the purchase order.** Per order line the storekeeper records the quantity counted; it enters
  stock at the order line's cost, and the order shows received and outstanding per line. The storekeeper never types a price and does not
  see the ordered quantity (a blind receipt). An excess over the outstanding quantity needs a second person with purchasing rights to
  approve it. A per-organisation setting, off by default for existing organisations. It changes stock value and the purchase money path,
  so it ships alone (#2792, `docs/specs/receive-against-order.spec.md`).
- **OD-R1124-9 Stock issued to a work order is that work order's cost.** A posted issue counts at its stock-ledger value and a return
  takes it off. The bill of a purchase that was received into stock is then left out of work order and project cost, so nothing counts
  twice; a purchase delivered straight to a work order counts as before. A per-organisation setting with an effective date, set by an
  Admin under Administration, Accounting, off by default so history is never restated silently
  (`docs/specs/stock-issue-direct-cost.spec.md`).
- **OD-R1124-10 No company-wide list of late tasks.** Executives judge projects, not tasks: against budget, milestones and schedule. The
  executive home shows each active delivery project's spending against budget, its completed and late milestones and its planned against
  actual progress, worst first, each row opening the project; the per-project late filter stays. Behind the management views module switch,
  which is off until an Admin turns it on (`docs/specs/management-views-1124.spec.md`).
- **OD-R1124-11 A Project Manager sees work in hand for the projects they manage.** The company-wide total stays with Finance, Executive
  and Admin; the read is limited in the database. The owner's yes was to the question in general terms; limiting it to the manager's own
  projects is the Director's reading, stated to the owner. Changes the first default of #2663 (work in hand for Finance, Executive and
  Admin only).
- **OD-R1124-12 A daily site report can name its crew, or one person when no crew applies.** The link is optional, on create and edit,
  and shows on the report, in the list (filter by crew) and on the work order; a foreman's report starts with the crew they lead;
  existing reports stay valid without one. Targets per crew per day follow from the link and are built only if time allows before 15
  December; until then the daily target stays an entered figure per work order (OD-SCOPE-7,
  `docs/specs/site-report-crew-link.spec.md`).
- **OD-R1124-13 The Engineer may create the consumables plan; the Project Control Manager approves it.** A plan takes effect only when
  its current version is approved. The creator never approves their own plan, so one the Project Control Manager created is approved by
  an Admin or the project's Project Manager. Material requests are checked against the approved plan only.
- **OD-R1124-14 Rates per area are generic, never a client rule.** An organisation keeps its own list of areas, a work order may carry
  one, and a contract line may carry a rate per area. A daily report takes the rate of its own area when it names one, else of its work
  order's area, and may still be overridden as today; the rate freezes at validation. An organisation with no areas sees no change. Built
  narrow: an area rate sits on a hand-priced contract line and prices daily reports, not invoices or progress claims
  (`docs/specs/areas-and-area-rates.spec.md`).
- **OD-R1124-15 Opening balances load by the command line and show on a screen.** The command-line load stays (OD-CQ-4). Finance and
  Admin get a read-only screen of what was loaded, when and by whom, with totals to check against the source file, linked from the
  Finance hub; loading through the screen is not built this round. It shows the two kinds the command line loads: running work orders'
  certified and claimed figures, and stock per location and item. Behind the setup workflows switch, off by default
  (`docs/specs/opening-balances-screen.spec.md`).
- **OD-R1124-16 The Project Administrator records a guard head count; approval stays separate.** When recording a head count day, for
  guards or a crew, the recorder may attach a photo or document, and the approver sees it before approving; an approved line is final.
  Built with the file optional: a line with no file can still be approved (`docs/specs/headcount-evidence.spec.md`).
- **OD-R1124-17 Work orders import from a spreadsheet template, in the 15 December scope.** On a project, an Admin or its Project
  Manager downloads a template, fills one row per work order (scope lines on a second sheet), sees every row checked, and confirms once:
  every work order is created as a draft, or none. Issuing, and the number, follow the existing rules. Behind the setup workflows switch,
  off by default (`docs/specs/work-order-import.spec.md`).
- **OD-R1124-18 The work-order page stays one page, opened through a jump index.** The owner has not chosen between an index and tabs.
  The index of page groups is built; the owner judges the rendered page (OD-VISUAL-RESET) before anything else is built.
- **OD-R1124-19 Which figure is "progress" on a work order with monthly assessments and validated daily reports goes back to the
  customer, in simpler words.** Pending customer confirmation. Built default: the billing reconciliation takes progress from the latest
  monthly assessment and shows the claim figures beside it. Recommended to the customer: validated, approved daily reports are progress;
  the monthly figure is only a fallback for a work order with no daily reports; both are shown. Confirmed on the owner's side: a daily
  report counts only once it is validated and approved by the parties concerned.
- **OD-R1124-20 The billing plan shows two kinds of candidate, each labelled.** Progress not yet accepted by the client, and progress
  accepted but not yet claimed. Until now a candidate was accepted work only (OD-MBP-1). The new group is behind the management views
  module switch (`docs/specs/management-views-1124.spec.md`).
- **OD-R1124-21 Money appears on the billing board.** Each step column shows its count and its total claim value per currency, and the
  board stays Finance, Executive and Admin only. This replaces the earlier reading that the board carries no money (OD-BBD-4). DD-MV-1
  is the built form and keeps the amount off each claim card.
- **OD-R1124-22 One billing step list is deferred until after go-live.** Claim steps would start from the work order's billing checklist,
  giving one list with one owner vocabulary. The owner leaned to after 15 December; the Director's reading: a generic tidy-up, not
  client-custom, and not needed for 15 December. Until then the work order's checklist stays advisory and the claim's own steps gate
  the invoice, as DD-R1122-8 says; meanwhile an issued work order's own checklist can take an extra step, and a good list can be saved
  as a template, behind a per-organisation setting that is off by default (`docs/specs/wo-checklist-edit.spec.md`).
- **OD-R1124-23 Only the step's owner or an Admin completing a claim step is deferred until after go-live, with OD-R1124-22.** The owner
  sent the question back with 22, so nothing tightens now: a claim step with a named owner may be completed by that owner beside Admin,
  Finance and the project's Project Managers (DD-R1124-4), and the claim's creator is not refused.

Director decisions (binding until revised). One line each: the rule, the reason, and what is a setting.
- **DD-R1124-1 A job-role right is today's rule or "holds that job role".** Every right given to a named built-in role has one database
  gate (`actor_holds_job_role`) that the app's `can()` mirrors; a person with no job role keeps the access-level rule unchanged.
  Separation of duties stays on every right, with a "not your own" refusal where the holder could otherwise close their own work. Reason:
  the built-in roles started from five access levels and carried few rights of their own, so a job done as that role met an access-level
  refusal. The first set, each with a database proof (migrations 2040 to 2051): the Material Coordinator, at its officer level unchanged,
  posts a count difference or a loss someone else drafted, records the client's reservation and release, attaches and completes the
  close-out items it owns, and sees the stock-without-cover flag per location as yes or no, with no value; the Storekeeper keeps crew
  tools and tool-damage reports for crews at locations it keeps; the HR Officer creates and updates people, including by import, reads
  and ticks the cleared-for-site checklist (medical-tied items stay behind the medical right), files leave for a worker and reads every
  timesheet for review, and does not approve timesheets; the HR Manager sets document-expiry warning days and recipients; the Quantity
  Surveyor records a quantity survey and reads surveys and claims, and still cannot confirm one; the Buyer adds and selects supplier
  quotes on a purchase assigned for ordering and names the supplier on an approved purchase before ordering, and cannot approve or
  change an amount after approval; the Procurement Manager sets a vendor's supply-risk status; the Planner creates work-order sections
  and prepares revenue targets (DD-R1124-2); the Project Control Manager reads checkpoint days and the missed-checkpoint view on every work order; a document
  category can be hidden from named job roles (glossary: *Job-role right*, *Held job role*, *Hidden from job roles*).
- **DD-R1124-2 Project Control Manager reads revenue, plans and cost performance across the organisation and writes work-order revenue targets.** Planner writes monthly and daily targets and reads the work-order revenue plan only; general revenue and cost reads stay unchanged. These target writes use the existing organisation scope; project-role assignment is a later refinement. Contract-item edits retain their existing rule. Existing approval routes retain their accountable approver.
- **DD-R1124-3 Who validates a daily site report is a setting.** An Admin names the manager and officer job roles that may validate,
  return and correct another person's report (Administration, Project setup). Pending customer confirmation (#2756); built default: no
  job role holds it, so the validators are today's, Admin, Finance and the project's own Project Manager. The author never validates
  their own report (`docs/specs/daily-report-validate-roles.spec.md`).
- **DD-R1124-4 A claim billing step follows its owner.** A step with a named owner may be completed by that owner (its access-level
  owner role, or the holder of its owner job role, with the run-steps right) beside Admin, Finance and the project's Project Managers; a
  step with no owner keeps today's rule. The claim's creator is not refused (OD-R1124-23). Reason: the surveyor records surveys and
  completes their own steps without gaining a say on anyone else's.
- **DD-R1124-5 A Site Supervisor lends a worker between any two crews rostered today on a work order they are assigned to today,** as
  well as between crews they control. Both ends stay in the organisation and on current rosters, and the loan keeps its author. Reason:
  at a contractor the foreman runs the crew and the supervisor oversees work orders, so a right limited to crews the supervisor controls
  would miss most real loans.
- **DD-R1124-6 A Site Supervisor may raise a task from an issue** on a work order they are assigned to today, or a project-level issue
  when they are assigned to a work order of that project. Future and expired assignments do not count.
- **DD-R1124-7 The HR Officer and HR Manager may create, edit and archive a person's medical documents,** as they do a person's other
  documents. Made on the owner's people-documents ruling (OD-R1122-3), read on 24 November as covering medical documents too, as the
  built-in role design says. Reading, notices, storage and download rules for medical documents are unchanged. It is a change of who may
  write, not only of the form (migration 2360).
- **DD-R1124-8 The reporter of an issue may record its root cause and add follow-up tasks on that issue while it is open,** and gains
  no right to close it. Reason: whoever raised an issue knows what must be followed up; closing stays with the people already entitled.
- **DD-R1124-9 An Admin may correct the owner job role of an unfinished close-out item while its work order is issued.** Completed items
  and the template's own contents are kept, and the change is recorded. Reason: an issued checklist is a snapshot (OD-WCO-3), so an
  item that should have named a role is corrected on the work order, not by re-issuing it.
- **DD-R1124-10 A medical document's expiry warning reaches the holders of the medical right whether or not their access level is on
  the document type's notify list.** The worker is excluded before release approval; the direct manager receives a plain notice only (DD-R1124-15). Other document types retain the Admin-controlled person switch.
  Other document types keep their notify list.
- **DD-R1124-11 The project total labels Invoiced and Claimed apart.** Invoiced is submitted invoices; Claimed also counts live claims
  not yet invoiced, including billing not assigned to a work order. The wording for missing progress is distinct from the wording for
  work that is not rated, and no existing figure changes its meaning. Reason: one total was being read as two different things.
- **DD-R1124-12 The home "needs you" list keeps every item the person's roles entitle them to,** after its preferred items, so a step
  waiting on a role is never dropped from the list (DD-R1122-2).
- **DD-R1124-13 Receiving against an order: who does what.** Purchasing maps each order line to a stock item before the receipt, and
  the receiver never changes it; a line with no mapping keeps the service or direct-use path. The receipt's cost is the order line's
  rate converted at the receipt date, with the rate recorded on the receipt (ADR-0124); no rate for that day refuses the receipt. The
  switch is refused while a connected accounting system owns purchasing or inventory.
- **DD-R1124-14 Questions parked for the owner; the shipped rule stands and nothing is built until each is answered.** (a) Resolved: Planner prepares monthly and daily revenue targets under DD-R1124-2; other revenue and cost reads stay unchanged.
  (b) Whether the Quantity Surveyor may create a progress claim: today Admin, Finance and the project's Project Manager; the surveyor
  records surveys and reads claims, and widening would let the recorder of a survey author the claim built on it. (c) Whether the Buyer
  may prepare a subcontract certificate: today Finance, Admin and the owning Project Manager. (d) Material the client supplies itself:
  PMO records it as a pickup on the work order with the slip; whether stock Receive also offers that path. (e) A daily-rate money check
  that the customer assigns to the HR Officer, who reads no cost figures: another role for it, or that one figure for the HR Officer.
  (f) Two time records for one day are settled on the daily site report; whether timesheet approvals become a second doorway to that
  decision. (g) Resolved: Planner writes work-order crew placements, without worker membership rights. (h) Whether lost-time timestamps and checkpoint
  times also move into the daily report; today they live on the work order's checkpoints and crew punctuality. (i) Whether the Projects
  page also links to work in hand; today it is reached through Finance. (j) Resolved: Equipment Officer reads monthly availability and use figures, without cost rights. (k) A history of requested quantity revisions; until then a contract version records an
  accepted change only, never a saved request. The build-level limits of the same round are in the lanes' open lists under
  `docs/briefs/decisions-1124/`.
- **DD-R1124-15 For a medical document type the person's direct manager also receives the expiry warning, as a *plain notice*:** the
  person, the document type and the date only, with no link and no access to the document; reading the document stays behind the medical
  right (OD-R1122-3). This amends the notice rule of DD-R1123-1: the worker is excluded before release approval, holders of the
  medical right continue to receive it. Reason: the manager is warned early for every other document type and needs the date to plan work; a plain notice
  gives the date and nothing of the medical content. A Director decision of 24 November, not recorded as an owner ruling; the owner may
  revisit it.
- **DD-R1124-16 The Procurement Manager reads every purchase case in their own organisation, read only:** the case with its quotations,
  order, receipts and bill. The right adds no ordering, approval or edit authority; those stay with the roles that hold them today
  (DD-R1124-1). Reason: the role's job is to oversee buying across projects, so it must see every case and not only those of the projects
  it manages. Not a setting: it follows the job role.
- **DD-R1124-17 A stock count at a project location may name the work order it is counted for:** its posted difference then appears on
  that work order's material completion report (extending OD-R1124-5) and, when issued stock counts as work-order cost is switched on
  (OD-R1124-9), enters that work order's and project's cost at the stock ledger's valuation (`-value_delta`: a shortage adds cost, a gain
  reduces it). A count with no work order behaves unchanged, and count separation of duties (counter is not approver) is unchanged
  (`docs/specs/stock-count-work-order.spec.md`, migration 2590).
- **DD-R1124-23 Quality documents filed once against a work order are reused by every later claim of that work order, without re-upload.**
  Issued or approved documents attached to a work order's billing steps are automatically snapshotted into `progress_claim_evidence` when a
  claim is created or a time-and-materials claim is signed off for that work order, and propagated to existing open (un-withdrawn, un-invoiced) claims on new attachment, so every claim
  shows them and satisfies its invoice evidence gate without re-upload. Replacing a document on a slot or superseding a revision leaves
  earlier claims pointing at the document and revision they were submitted with, while later claims receive the replacement. No rights or
  money change. Only documents on designated steps of the claim's own work order are reused (migration 2600).

- **DD-R1124-24 An Admin designates which work-order billing steps supply claim evidence.** The designation is stored on a template step and copied to the issued work order; an Admin can also designate an existing work-order step. Unmarked steps default off, and only documents from designated steps of the claim's own work order are automatically reused. There is no separate organisation switch.

- **DD-R1124-17 Equipment Officer registers and edits assets in their own organisation:** existing editable asset fields only; deletion remains Admin-only. Rental-term and cost rights remain unchanged. The right follows the job role.
- **DD-R1124-18 Project Control Manager reads the rate catalogue across their own organisation:** items, locations, rates and stage weights, including projects managed by another person. Catalogue write rights, field-account restrictions and organisation isolation remain unchanged. The role already reads project cost performance.

- **DD-R1124-19 A Quantity Surveyor reads the priced progress of one validated daily site report in their organisation.** An Admin can turn this report-only read off in Administration; its default is on. The frozen quantity × contract rate keeps its meaning. Cost, work-order revenue totals, other revenue reads and all writes keep their existing gates.
- **DD-R1124-20 Equipment plan approval and rental purchase creation remain one operation.** Procurement orders the resulting purchases through the existing purchase approval and ordering path; the Buyer gains no plan approval or author impersonation right. Self-approval rules remain unchanged.
- **DD-R1124-21 The Buyer may submit a Draft purchase generated by an Approved equipment plan in their organisation.** The existing ordering-right setting decides who may do this. The plan author stays the requester; ordinary Draft submission and the normal approval route stay unchanged. The submitting Buyer is an interested party and cannot approve that request, including after a role change.
- **DD-R1125-1 Quoted buying follows the ordering right.** A person who may order purchases may start quotations for an approved request;
  approval routing and separation of duties remain unchanged. The order carries the winning quotation's amount.
  The supplier follows the price visibility setting.

- **DD-R1124-22 Hourly equipment rental checks.** A rental term may use an hourly rate. The equipment officer enters contracted hours for each period and dated broken hours; proven broken hours reduce billable hours, floored at zero. Calendar days and working hours never infer the contracted quantity. The officer compares supplier quantity, rate, deduction and evidence and records checked or disputed; Finance retains approval and payment. Existing daily and monthly bases retain their calculations. Saved checks link to the supplier invoice; disputed checks require an officer note and remain visible as nonblocking warnings to Finance on the purchase record.
- **DD-R1125-2 Work in hand and capacity-based months of work in hand sit under Projects (`/projects`, `/projects/work-in-hand`) and on the Management Dashboard, with monthly capacity configured by Admin in the organisation's currency.** Months of work in hand divides work in hand in the organisation's default currency by the Admin-set monthly capacity (`organizations.work_in_hand_monthly_capacity`), rather than completed-month billing; when no capacity is set, the months line states so. Work in hand in other currencies is shown beside it, labelled, and explicitly stated as not included in months with no currency conversion (`docs/specs/work-in-hand-capacity.spec.md`, migration 2530).
- **DD-R1125-4 Each work order gets its own cloud folder under its project's folder when a connected Microsoft 365 default library is present, and the Project Administrator job role creates and uploads Draft work-order documents only (`work_order_id` not null):** the work-order folder is created on first upload (or explicit create-folder action) nested inside the project's folder without altering project-level folder detection, and falls back to existing PMO private storage when no default library is connected (no new org setting). Project Administrator gains create, Draft own-author update/upload, storage upload, and work-order folder ensure/link rights strictly on readable projects and work orders in their active organisation, respecting document category visibility and hidden job roles, with zero delete, status approval/transition, project-level, or procurement rights (`docs/specs/work-order-cloud-folder.spec.md`, migration 2630).

## Owner rulings of 25 November: attendance default, clearance checklist and four kept rules (2026-11-25; map #2755)

Six questions left by the 25 November audit of the 15 December test cases. Rulings 3 to 6 are **for now**: the built rule stands and
the owner may revisit it after the client's tests.

- **OD-R1125-1 Nobody is present or absent by default.** A crew member with no attendance record for the day reads "Not yet present"
  ("Belum hadir") until someone marks them. The person themself or their direct supervisor marks present or absent. A recorder's
  attendance form no longer starts un-recorded members as present.
- **OD-R1125-2 The cleared-for-site checklist is the pre-start job for a selected person.** PMO keeps no applicant record; applicant
  tracking and interviews stay outside PMO. The HR Officer ticks the checklist on the person.
- **OD-R1125-3 (for now) A quantity change request is accepted by the roles the organisation lists, and the contract revision is
  written when the client's acceptance is recorded.** The version history shows the reason.
- **OD-R1125-4 (for now) Both material-use warning levels also fire on issued material, and the warning reaches the project's
  engineers as well as its manager.**
- **OD-R1125-5 (for now) The needed-by date is required when an order is sent to the supplier,** where the organisation switches the
  rule on; it stays optional on the request.
- **OD-R1125-6 (for now) A field account does not raise material requests.** A full role such as the Site Supervisor raises them.
- **DD-R1125-2 A Project Control Manager may create and manage scheduled reports for reports they can already read in their own organisation.** Each schedule records at creation who manages it (`admin` or the Project Control Manager role). That role lists and manages only the schedules it manages; Admin-managed schedules are not listed to it and its writes on them are refused. An Admin can switch the right off in Administration; the default is on. Recipients are checked at save, at re-enable and at queue time, and a schedule managed by the role never queues to a field account. Admin-managed schedules behave as before and the delivery step is unchanged (`docs/specs/scheduled-email-reports.spec.md`, migration 2580).

## Director decisions of the 25 November round, released in v0.45.0 (2026-11-26)

- **DD-R1125-5 The Equipment Officer may enter rental terms when registering a rented asset.** Terms on an owned asset are refused.
  Revisitable by the owner.
- **DD-R1125-6 A quality check on receipt is an item flag, off by default.** On a flagged item the receiver records passed and rejected
  quantities; only the passed quantity goes on hand, and an order counts only the passed quantity as received, so the rejected part
  stays outstanding.
- **DD-R1125-7 Material-use warnings go to the work order's responsible person and the project's manager,** never to a field account
  that cannot open the work order. Once per work order and item per level.
- **DD-R1125-8 "Direct supervisor" for attendance means the crew's recorder and the manager named on the person's record.** Either may
  mark that person present or absent.
- **DD-R1125-9 A client's order is captured as a Draft work order; there is no separate candidate assessment** (#2898). What several
  people must answer before issue is a check: a task with one owner and a due date, closed by its owner with a note and proof. An
  organisation keeps a standard list of checks, each naming a job role and a number of days; field-account roles are refused. A check
  never blocks Issue; the Issue confirm names the checks still open. Cancelling a work order requires a reason of 3 to 500 characters,
  kept in its history. Earlier candidate records stay readable.
- **DD-R1125-10 Skipping a work-order billing step requires a reason of 3 to 500 characters** (#2880).
- **DD-R1125-11 A screen's default day is the organisation's day, never the browser's** (#2910, #2912; remaining screens #2911). A
  person whose device is on another timezone sees the organisation's "today".
- **DD-R1125-12 A debounced write to a list's URL is dropped once the list's route has changed** (#2909): a search typed just before
  leaving a list is not written to the page left behind.
- **DD-R1125-13 Cost journeys for an organisation with no accounting connection run with the connection off.** They prove the native
  cost path, not the mirror.
- **DD-R1125-14 A Project Manager reads money for their own projects only** (owner ruling, 26 November 2026). One shared rule decides
  "own project" for every project-bound money read; roles that read organisation-wide money are unchanged. Money that is not
  bound to a project is outside this rule.
- **DD-R1125-15 A Deputy Project Manager reads money for their own projects only** (owner ruling, 26 November 2026). A deputy ranks
  below the Project Manager, so the deputy's money reads are never wider than the manager's. "Own project" for a deputy is a
  project that names them as its deputy; a project carries that link for this rule.
- **DD-R1125-16 A requester for whom prices are hidden enters item and quantity only** (owner ruling, 26 November 2026). The price
  on a purchase request line is an estimate and is optional for every requester; purchasing sets the price. With this settled, the
  hide-prices settings card may be released once its screens pass review (#2789, #2790).

## Director decisions of 27 November 2026

- **DD-R1127-1 A Project Manager who creates a project or deal is its manager unless another is chosen, so they keep its money view.**
- **DD-R1127-2 A route loads its own sections and repository implementations with the route; other routes remain lazy.** See ADR-0126.

- **DD-R1127-3 The purchasing Pay stage counts invoices and payments separately.** One invoice and one payment read as one invoice and one payment; recording a payment never increases the invoice count. The purchase still reaches Paid through the existing payment journey (fd538e6722d).

- **DD-R1127-4 A billing step list may name one invoice step; the invoice waits only for the steps before it** (ruling, 27 November 2026, #3022). The invoice step and the later steps stay open and completable after the invoice; nothing completes them automatically. A list with no invoice step keeps the full gate. Only Finance or an Admin sets or moves the mark (the same right that edits a list or removes a claim step); it is fixed once the claim has an invoice. Billing steps do not gate payment recording, before or after this ruling. Invoice approval and the other separation-of-duties rules are unchanged.

## OD-PERF-1 — Speed comes from the read refactor first, not a larger database (owner, 2026-11-29, map #3014)

The production database keeps its current size. Slow opens are fixed by making each screen do less work per open (#3180, then #3182 across the app; #3181 for background load). Revisit only with measured before-and-after numbers from those builds.

## OD-PERF-2 — Speed target: 2 s every open, 3.5 s the first open after a release, at 100 users (owner, 2026-11-29, map #3014)

Every route shows its content within 2 s on an old phone over 4G with 100 concurrent users. The first open right after a release, which pays the full first download, may take up to 3.5 s. Measured with the all-routes sweep (4x CPU, Fast 4G) and a 100-user load run on the large-organisation seed.

## OD-PERF-3 — Read budget: at most 8 data reads before a screen's first content, 15 per screen (owner, 2026-11-30, map #3014)

Every screen starts at most 8 data reads before its own first content shows and at most 15 in total once scrolled. A check measures every route and role and fails a change that raises a screen above its recorded ceiling; ceilings only go down, toward 8 and 15, as screens are fixed (`docs/perf/read-budget.json`, spec `PERF-BUDGET-001`). Reads are cut by doing less per open (shared queries, no unused reads, sections reading when near), not by bundling the same work into one call; one server read built for a screen's first content is allowed when it is cheaper than the reads it replaces and keeps every access rule.

## OD-PERF-4 — The last loaded data is kept on the device (owner, 2026-11-30, #3021)

A reopened screen shows the data it last showed at once and refreshes it in the background, on every screen. Data is kept per person and organisation, wiped on sign-out and session end, holds only what that person was already shown, is not shown when older than a day, and shows a refreshing state while newer data loads; edits and approvals use fresh data. Security review before it ships.

## DD-CLR-1 — A checklist item can wait; the client's reference and a proof file belong to the item (2026-11-30, #3120 #3119 #3159)

An item is open (no record), waiting (a record with an expected date or a reason, no done date) or done. Waiting is not done: it never makes a person cleared and stays on the due and overdue lists. The client's reference is its own field (100 characters) and the proof file hangs on the item, kept under the person in the documents bucket and readable by whoever reads the checklist. Several open items are recorded with one dialog (one date, expiry and note on each); a waiting item, a reference or a file is set one item at a time. Revisitable by the owner.

## OD-CI-PROOF-1 — One dispatched full CI run proves an integration branch; CI confirms, it does not discover (owner, 2026-12-01)

The pre-PR full-run requirement below is superseded by the 10–11 December CI policy and
OD-DEV-DELIVERY-20261216. Retain this entry as the historical ruling.

An integration branch is proven by one dispatched full, sharded CI run (`scripts/ci-e2e.sh <branch> --full`) before its PR to dev. CI confirms the proof already run; it does not discover a branch's state, and a push made to find out is the mistake. A timeout red is a speed signal: diagnose it from the trace and file the slowness, never widen a timeout to go green or merge a timing-only red. Cut CI minutes by removing duplicate work, not by testing on CI. Supersedes the timing-only wording in OD-CI-REDESIGN-LANE and the one-browser-run proof in DD-R1215-6.

## OD-DEV-DELIVERY-20261216 — The release agent merges CI-green dev work, then verifies integrated dev (owner, 2026-12-16)

After the fast proof and required CI pass on the exact PR head, the designated release agent
merges to dev without coordinator confirmation or a general box-browser gate. Pin the resulting
dev revision and run the integrated browser suite against its matching schema. Browser failures
are fixed in a later batch. Keep the first browser run for a new journey, protected-change
reviews, proof requirements, CI round limits and frozen batches. Diagnose a red from its actual
failure condition before another corrective push; an isolated pass does not waive a CI failure.

Dev delivery and main readiness are separate. The applicable browser, schema, UX and performance
acceptance evidence is still required for release, and merging to main still needs the owner's
authorization. Production requires separate explicit production authorization. This ruling
supersedes any earlier instruction requiring both CI and general box proof before a dev merge.

## OD-AWP-1 — An already won project starts as a delivery project, and its contract value may wait for a second person (owner, 2026-12-23, #3708)

A client contract that was signed before the organisation used PMO is recorded directly as Won, Pending KoM or Ongoing
Project. It needs the client contract reference and a contract date that is not in the future. It stays out of the win
rate and the sales pipeline.

A contract value that a Project Manager enters waits for confirmation. Invoices and work orders for the project wait too.
Planning and tasks stay open. Only an Admin, Executive or Finance who did not enter the value confirms it.

## OD-SAV-1 — A save that sends no opened copy is not checked (proposed, #3797)

A save that replaces a whole list or a whole record sends what the person opened. The database refuses it with a `..._STALE` or
`SAV_CHANGED` refusal when the record changed since. A caller that sends nothing keeps the earlier behaviour: its save replaces
the list or writes its fields, and nothing is refused. The CLI, the assistant catalog and the imports are such callers today.

The form screens always send what they opened. Only a form may be wrong about what the record looked like. A programme has no
opened copy, and a refusal would only stop it. This rule needs the owner's confirmation.

## OD-BST-2L — The work order's billing steps and the claim's billing stages stay two lists (coordinator, 2026-12-29, #3865)

The owner approved the drawing for #3865 in advance and has not ruled on the two lists. This entry holds until the owner says otherwise.

Both lists are kept, and nothing copies or synchronises progress between them.

| List | Belongs to | Holds the invoice |
|---|---|---|
| Billing stages (Tahap penagihan) | The progress claim | Yes |
| Billing steps (Langkah penagihan) | The work order | No. It is a guide |

The two Indonesian words stay different because they help tell the lists apart. The claim shows the work order's steps as
read-only text with a link. It says that this list does not hold the invoice. The work order shows no line about its claims.

## OD-DP-1 — Daily profit is a management figure with one server rule for each total (specification approved by the owner, 2026-12-30)

Daily profit is the validated revenue of a day minus the project cost of that day. It creates no accounting entry, bill or payment.
It changes no figure of a work order, a project or a statement.

| Rule | Detail |
|---|---|
| Who reads it | Admin, Finance, Executive, the Project Control Manager and the Operational Manager read every project. A Project Manager reads the projects they manage. The HR Officer reads no amount. |
| Pay stays private | Named people, the amount of unused capacity and the amount of a change show only to the readers of the labour cost page. Other readers get totals and counts. The file holds no person for any reader. |
| Totals | The server adds every total. The screen adds no money of its own. |
| Which days count | Best day, worst day, average, loss days and trend use complete days with a complete cost only. |
| A day without a report | It has no profit. Its cost is in the total of the period. |
| Another currency | The amount stands beside the profit with its rupiah equivalent and rate. It is never added. |
| Outside the profit | Unsettled advances and the cost that only the accounting system holds stand beside the profit. |
| Export | The file holds every day of the period and every cost group, whatever the view and the columns on screen. A hidden cell holds "Not shown". It has no total row. |

Two rules follow from the specification. The delivery team chose them on 2027-01-02, and the owner has not confirmed them yet:

| Rule | Detail |
|---|---|
| A day that fails to read | The totals of the period read "Not shown". They never show a partial sum. |
| People and machines not counted | The HR Officer sees only people whose home project is missing. That list never says who has no rate. |

## OD-DP-2 — Project cost and work order cost count a purchase and its linked claim once (owner, 2027-01-02)

The owner said: "use the same field in both costs". The field is the purchase on the line of an expense claim. Daily profit already
reads it. This is a separate change from daily profit, so OD-DP-1 stays as it is.

| Case | What counts |
|---|---|
| The purchase counts in the figure | The purchase. The claim line adds nothing. |
| The purchase does not count yet | The claim line, as before. |
| The claim is higher or lower than the purchase | The amount of the purchase. |
| The line names no purchase | The claim line, as before. |
| The purchase counts in a work order of the project | That work order holds the cost. The claim line adds nothing to any work order. |
| The purchase counts in no work order | The work order of the claim holds the line. Project cost still counts the spending once. |
| Budget used and left after open orders | The open order and its paid claim count once. The amount of the order counts. |
| The project reads the ledger of the accounting system | The ledger. The link changes nothing. |

Budget used and left after open orders add the spending and the open orders. An open order counts there, so a paid claim of that
order adds nothing. This holds for the project, for each budget category and for what is left after a purchase. The claim is taken
off in its own budget category. The database decides the amount, and the screens use it.

Each figure asks its own rule whether a purchase counts. One database function, `claim_line_purchases`, gives the link to all of them.
Who can read a figure does not change.

## OD-PAYREQ — Payment requests (owner, 2026-12-30 and 2027-01-02, #3945)

| Topic | Decision |
|---|---|
| Who pays | The requester does no approval, check or payment of their own request. The person who gave the Finance approval does not pay it |
| Direct bills and payments | Turning payment requests on removes no direct route. A Project Administrator keeps recording bills and payments with the same limits, as ruled in #1409 |
| Required documents | They follow three fixed kinds: goods, service and rental. The requester picks the kind. Purchase types have no effect on it |
| Rejection | A checker only returns a request. The requester can cancel it. Only the purchase approval can reject |
| Fast track | One check by an Executive or a Finance approver replaces the steps before the bill, and no check follows after it. It is off until an Admin turns it on. Without an approved order, only a person who may approve that purchase can do it |
| Payment list | The order of the rows is the priority. The sender and a requester of a bill or claim on the list do not decide that list. Finance can recall a sent list until the decision |
| History | Imported requests are records only. They add no cost, bill or payment |
| Connected accounting system | Payment requests stay off for an organisation whose ERPNext or Odoo owns the supplier bills, until the owner opens that route |

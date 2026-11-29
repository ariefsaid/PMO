# Plan: user-defined roles (ADR-0103), procurement slice first

**Design:** `docs/adr/0103-user-defined-roles.md` (Accepted 2026-11-29). **Spec:** `docs/specs/user-defined-roles.spec.md` (AC-001…AC-016).
**Issues:** #902 (map), #905, #906, #907, #2715 (build), #1407, #1409. **Rulings kept:** OD-ROLE-1, OD-ROLE-2 (team list, named PM always in),
ADR-0016 (`can()` is UX only), ADR-0019 (SoD and destructive deletes server-side), ADR-0070 (rank is its own axis), ADR-0075 (routing narrows).
**Tier:** auth and money path. Every slice is Director-dispatched, ships alone, dev is the ceiling. Production needs its own yes.
**Head this plan was read at:** `origin/dev` 4c8bab040; local database at migration 2836 (2837, the Lead Engineer role, is in the repo
and not yet applied locally). Counts below come from `pg_policies`, `pg_proc` and `information_schema.role_table_grants` at that head, read-only.
Each slice re-pins its own head before it starts (ADR-0103 step 1); these counts are not coverage targets.

Migration numbers are `NNNN` throughout: the Director assigns them.

---

## 0. What decides access at head

| Axis | Stored in | Read through | Notes |
|---|---|---|---|
| Access level (5) | `profiles.role user_role` | `auth_role()` (definer, reads `profiles` by `auth.uid()`) | Admin, Executive, Project Manager, Finance, Engineer |
| Job role (29 keys) | `profiles.built_in_role` → `built_in_roles(key, base_level, tier, …)` | `holds_job_role`, `actor_holds_job_role`, `actor_built_in_role`, `actor_has_role_capability` | 28 catalogue roles plus `lead_engineer` (2837). A person with no job role holds the job roles built on their level. |
| Capabilities (7) | `built_in_role_capabilities(role_key, capability)` | `actor_has_role_capability`, `actor_shown_prices` | `sees_prices`, `daily_report_*`, `people_documents_view`, `medical_documents_view`, `billing_steps_*` |
| Rank | `role_rank(user_role)`: 50/40/30/20/10 | `role_outranks`, profile administration, approval floors | Strict order per ADR-0070 |
| Money scope | `actor_money_scoped`, `actor_money_projects` | money reads | PM and deputy read money for projects they manage, are deputy on, or stand in for |
| Membership, light account, operator, prices | `is_active_member`, `actor_is_light`, operator tables, `actor_shown_prices` | restrictive policies | Independent of role; stay independent |
| Org settings naming roles | About 30 columns, e.g. `approval_chain_steps.job_role`, `purchase_order_settings.order_job_roles`, `document_categories.hidden_job_roles`, `organizations.*_roles`, `scheduled_reports.managed_by`, `email_event_settings.extra_roles` | each owning module's functions | Each converts in the slice that owns its module |

The JWT carries identity only: `supabase/config.toml` configures no access-token hook, and every server check resolves the role from
`profiles` inside the transaction. ADR-0103 keeps that. No project-team table exists yet.

## 1. Inventory: where a role decides access

Module totals at head. "Reachable" means `authenticated` holds the table grant for the policy's command (`role_table_grants`); a policy on a
command with no grant is never evaluated (writes there go through definer functions) and is classified *unreachable*, not converted as if live.
Function counts are candidates whose body names a level, a job role or a role helper; Task P0.2 classifies each as gate, helper, message-only.
The per-object list (every policy, function and trigger, with its reachability and EXECUTE grants) is in the private inventory the ADR asks
for; it names no path here.

| Module | RLS policies with a role check: reachable / unreachable / ALL | Functions: definer / invoker | Other consumers | Current role check |
|---|---|---|---|---|
| Procurement (purchases, items, quotations, RFQs, receipts, vendor bills, POs, files, spend approvers, order receiving) | 42 / 28 / 7 | 80 / 13 | `policy.ts` (12 entities), 7 pages and components, `_shared/moneyWriteRoles.ts` (`procurement`), `adapter-dispatch`, `purchase-capture`, agent `agentCan.ts`, CLI goods-receipt and purchase-document commands | level list {Admin, Exec, PM, Finance} on reads and record writes; transition matrix per step in `transition_procurement`; Admin bypass; job-role arms (`buyer` via `order_job_roles`, `equipment_officer` rental arm, `procurement_manager` supply risk); price visibility |
| Field operations, materials, equipment (work orders, crews, attendance, daily reports, stock, material requests, equipment) | 34 / 33 / 0 | 136 / 19 | `policy.ts`, edge `imprest-cash-account` | level lists, many held-only job-role arms (2040, 2822), approval chains naming job roles, rank ≥ 20 on stock master |
| Projects, budgets, cost (projects, budget versions, BOQ, quantity change, rate catalogue, closeout) | 28 / 8 / 7 | 45 / 23 | `policy.ts`, `ProjectStatusControl`, budget pages | DELIVERY / MASTER_DATA lists, `contract_value` SoD, budget activation editor SoD, money scope |
| Revenue, finance, ERP (sales invoices, payments, claims, journals, ledger mirrors, imprest, FX) | 51 / 9 / 0 | 86 / 21 | `moneyWriteRoles.ts` (revenue, budget, companies), `adapter-dispatch`, `external-*` | {Admin, Finance} write, {Admin, Exec, Finance} money read, billing-step capabilities |
| People, HR, timesheets | 12 / 8 / 1 | 23 / 11 | `m365-token-custody`, people import | rank (profile administration, ADR-0070), HR job roles, medical capability, line manager |
| CRM, meetings | 14 / 0 / 2 | 2 / 1 | `policy.ts` | MASTER_DATA lists, author rules |
| Tasks, incidents, documents | 19 / 7 / 1 | 19 / 3 | `policy.ts` | DELIVERY lists, assignee/creator, document category viewers |
| Org settings, admin, integrations, storage | 20 / 23 / 1 (+11 storage policies) | 121 / 18 | `operator-org`, `agent-chat`, `external-*`, `usePermission`, `useIsOperator` | Admin-only settings, operator, integration Admin/Finance split |

Totals: 344 role-checking table policies of 1,336 (220 reachable, 106 unreachable, 18 ALL), 11 storage policies, 510 definer and 109
invoker candidate functions, 42 triggers calling them, 15 edge functions plus shared helpers, `policy.ts` with 149 entities plus 79 app files that still name a level.

## 2. Characterization first (before any schema change)

Written against today's schema and green at head before Task F1 merges. Expectations are a committed table, each row carrying its evidence
(the policy or function line that decides it), filled once from observed head and reviewed. Nothing here calls the new evaluator.

| File | What it asserts |
|---|---|
| `supabase/tests/adr0103_procurement_expected.inc` | The shared expectation table: persona × surface × context → allow / refuse (errcode) / row count. Included by the four files below and by the parity file in P1. |
| `supabase/tests/adr0103_char_procurement_reads.test.sql` | Visible rows as each persona on `procurements`, `procurement_items`, `procurement_quotations`, `procurement_receipts`, `procurement_invoices`, `purchase_orders`, `purchase_requests`, `rfqs`, `procurement_documents` and the masked views: own versus others' purchases, rental versus not, ordering setting on and off, prices hidden on and off, second organisation, inactive member, light account. |
| `supabase/tests/adr0103_char_procurement_writes.test.sql` | Every reachable direct write: `procurement_items` insert / update / delete (requester while Draft, master-data level, after Draft), the file tables, `purchase_order_settings`, `spend_approvers`. Each UPDATE and DELETE reads the row back, so a silent zero-row denial counts as a refusal. `USING` and `WITH CHECK` both probed (move a row to another purchase or organisation). |
| `supabase/tests/adr0103_char_procurement_transitions.test.sql` | `transition_procurement` for every legal from → to × persona: allowed or 42501; requester ≠ approver, submitter cannot approve, approver ≠ payer, plan author cannot approve (1471), Admin bypass covers the role matrix and not SoD, ordering job roles setting named and empty, routing unconfigured plus one configured project approver. |
| `supabase/tests/adr0103_char_procurement_rpcs.test.sql` | Each other procurement definer `authenticated` may execute (list from P0.2): one allowed persona and one refused persona, with errcode, plus a second-organisation call. |
| `pmo-portal/src/auth/__tests__/adr0103.procurementBaseline.test.ts` | The FE baseline: `can()` for each persona × (action, entity) on `procurement`, `procItem`, `quotation`, `procDoc`, `procFile`, `procurementInvoice`, `orderReceiving`, `approvalChain`, `purchaseType`, `supplyRisk`, `vendorTaxDefault`, `billMatch`, as an explicit inline table. Rows where the FE is stricter than the server (e.g. Executive and quotations) are marked so they survive as UI keys. |

**Personas** (one profile each, built in the test, rolled back): the five levels with no job role; `administrator`, `executive`,
`project_manager`, `deputy_project_manager`, `procurement_manager`, `buyer` (in and out of the ordering setting), `project_administrator`,
`finance_manager`, `finance_officer`, `billing_officer`, `equipment_officer`, `storekeeper`, `site_supervisor`, `foreman`, `field_user`,
`lead_engineer`; a light account; an inactive Finance; an Admin of a second organisation. Existing files keep their role: `0014`, `0015`,
`0052`, `0350`, `0820`, `1471`, `2700`, `2711`, `roles_that_decide_purchasing`, `vendor_bill_job_roles` stay as they are and run in every slice.

**Mutation rule.** Each guard the slice converts carries a `-- mut:udr_<name>` marker. Removing the role, scope or SoD arm it marks must turn
a named characterization assertion red; the run's results go in the private build report.

## 3. Shadow evaluation

Three layers. None changes an outcome, and none ORs old and new in a production policy (ADR-0103 step 3).

1. **Parity proof (the gate).** `supabase/tests/adr0103_parity_procurement.test.sql` includes the same expectation table and asserts, for
   every persona × permission key × context, that `actor_has_permission(key)` (plus the unchanged independent predicates) gives the expected
   outcome. Characterization proves head = table; parity proves evaluator = table. A row with no key mapping fails the file.
2. **Runtime shadow, write functions only.** `perm_shadow(p_key text, p_legacy boolean, p_project uuid default null) returns boolean` returns
   `p_legacy` unchanged and, when the new evaluator disagrees, runs `raise log 'perm_shadow key=% legacy=% new=% actor=% org=%'`. A `LOG`
   line survives the rollback of a refused call and costs no table write. **Where the log lives:** local, `docker logs supabase_db_pmo-portal
   2>&1 | grep perm_shadow`; hosted, the Postgres log in the project's log explorer filtered on `perm_shadow` (production only after its own yes).
   Not used in RLS: a per-row call in a policy is the cost the P0 speed rule forbids.
3. **FE parity.** `pmo-portal/src/auth/__tests__/adr0103.procurementParity.test.ts` evaluates `can()` with the seeded projection for each
   preset and compares it with the baseline file's table.

**Exit rule to cut a module over** (all five):
1. characterization and parity files green on the slice branch merged with dev;
2. zero missing mappings: every reachable inventory row for the module names a key or is classified independent / unreachable;
3. zero `perm_shadow` lines across the round's browser run (`scripts/ci-e2e.sh <branch>`, the one manual run per round) on that branch;
4. procurement list timings within the owner-approved budget (P4);
5. the mutation run kills every `mut:udr_*` marker of the module.

## 4. Slices

Order per ADR-0103: **C** characterization → **F** foundation → **P** procurement → project modules → org-wide modules → money and routing →
administration → **Z** final cut-over. Custom role assignment stays refused until Z, so every slice before Z changes no outcome.

### Slice C: procurement characterization (no migration)

| # | Task | Paths | Verify |
|---|---|---|---|
| C1 | Write the persona builder block (profiles, job roles, second org) as a `\ir`-included setup | `supabase/tests/adr0103_procurement_personas.inc` | `scripts/with-db-lock.sh supabase test db supabase/tests/adr0103_char_procurement_reads.test.sql` runs the setup |
| C2 | Fill the expectation table from observed head, evidence column per row (policy or function name and line) | `supabase/tests/adr0103_procurement_expected.inc` | reviewed by the security-auditor role before C3 |
| C3 | Reads file | `supabase/tests/adr0103_char_procurement_reads.test.sql` | `scripts/with-db-lock.sh supabase test db supabase/tests/adr0103_char_procurement_reads.test.sql` |
| C4 | Writes file with read-back | `supabase/tests/adr0103_char_procurement_writes.test.sql` | same, that file |
| C5 | Transitions file | `supabase/tests/adr0103_char_procurement_transitions.test.sql` | same, that file |
| C6 | Other procurement functions file | `supabase/tests/adr0103_char_procurement_rpcs.test.sql` | same, that file |
| C7 | FE baseline | `pmo-portal/src/auth/__tests__/adr0103.procurementBaseline.test.ts` | `cd pmo-portal && npx vitest run src/auth/__tests__/adr0103.procurementBaseline.test.ts` |
| C8 | Mutation run on today's guards (remove each role arm, file goes red, restore) | private build report | listed per marker |

Rollback: none needed (tests only).

### Slice F: foundation (tables, seeds, backfill, evaluator, shadow; no authority change)

| # | Task | Paths | Verify |
|---|---|---|---|
| F1 | Tables: `roles(id, org_id, name, rank int check 0..100, preset_key, is_system, archived_at)` with unique live `(org_id, lower(name))` and unique `(org_id, id)`; `permission_catalogue(key pk, module, action, scope_kinds text[], surface 'server' or 'ui', added_in)`; `role_permissions(org_id, role_id, permission_key, scope)` unique `(org_id, role_id, permission_key)`, FK `(org_id, role_id) → roles(org_id, id)`; `project_team_members(org_id, project_id, profile_id, added_at, added_by)` unique `(org_id, project_id, profile_id)` with composite FKs to projects and profiles; `role_admin_audit(org_id, actor, at, entity, entity_id, old, new)`. FORCE RLS; SELECT to active members of the org; no INSERT / UPDATE / DELETE grant to `authenticated` or `anon` | `supabase/migrations/NNNN_roles_foundation.sql`, `supabase/migrations/rollback/NNNN_roles_foundation_down.sql` | `scripts/with-db-lock.sh bash -c 'supabase db reset && supabase test db supabase/tests/NNNN_roles_foundation.test.sql'` |
| F2 | Preset template: `preset_roles(preset_key, level, job_key, rank)`, one row per job role (29) and per level with no job role (5), rank = `role_rank(level)`; `preset_permissions(preset_key, permission_key, scope)` empty until each slice adds its keys | same migration | pgTAP: 34 presets, ranks equal `role_rank` |
| F3 | Seed every organisation's roles from the template; `administrator` and the level-only Admin are `is_system`; a trigger seeds a new organisation | same migration | pgTAP: per org 34 roles, two protected |
| F4 | `profiles.role_id` with FK `(org_id, role_id) → roles(org_id, id)`; backfill from `(role, built_in_role)`; a trigger keeps `role_id` equal to the preset of `(role, built_in_role)` on every profile write and refuses any other `role_id` while `custom_roles_cut_over()` (a constant `false` until Z) | same migration | pgTAP: no null `role_id` among active profiles; counts per org equal the `(role, built_in_role)` counts; a foreign-org `role_id` raises 23503 |
| F5 | Team invariant: the named PM and deputy are members of their project (insert and update of `projects`), removing them while named is refused; backfill | same migration | pgTAP AC-003 (team project allowed, other refused, PM included after a PM change) |
| F6 | Evaluator, all `stable security definer set search_path = pg_catalog, public, pg_temp`, EXECUTE revoked from `public` and `anon`: `actor_role_id()`; `actor_has_permission(p_key)` (active, non-light member, role in the caller's org, grant row with scope `organisation`); `actor_permission_on_project(p_key, p_project)` (organisation grant, or `assigned_projects` grant and a team row); `permission_state_for(p_org, p_profile, p_key)` for edge functions, service role only. Unknown key, null input, inactive or foreign org: false | `supabase/migrations/NNNN_roles_evaluator.sql` + rollback | pgTAP AC-004 (revoke, next transaction refused, no token change), AC-005 (foreign, inactive, unknown, null) |
| F7 | `perm_shadow` (section 3) | same migration | pgTAP: returns its input unchanged both ways; `raise log` seen in `docker logs` |
| F8 | Static guards: every `actor_has_permission` / `actor_permission_on_project` call in `pg_policies` sits inside a scalar subquery or takes a column argument; every key literal in `pg_policies` and `pg_proc` exists in `permission_catalogue` | `supabase/tests/NNNN_roles_static_guards.test.sql` | that file |
| F9 | `get_my_permissions()` (real actor: keys with scope, team project ids) and `get_role_permissions(role_id)` (Admin view-as, read only); FE hook `usePermissions` loads once per session and on role change; `PolicyContext.permissions?: ReadonlySet<string>`. No gate reads it yet | `supabase/migrations/NNNN_roles_projection.sql`, `pmo-portal/src/auth/usePermissions.ts`, `pmo-portal/src/auth/policy.ts` (type only) | `npm run typecheck`; vitest for the hook |
| F10 | Glossary terms: role, preset, permission key, scope, team member | `docs/glossary.md` | read |

Rollback: run the two down files (drop the trigger, column, functions and tables; no other object references them before P). Nothing has
read them, so no outcome changes either way.

### Slice P: procurement

Proposed keys (P1 finalises them from the C2 table; a key exists only if a consumer reads it, per the roles-that-decide rule):

| Key | Scope kinds | Today's server holders (seeded grants) | Read by |
|---|---|---|---|
| `procurement.read` | organisation, assigned_projects | Admin, Executive, PM, Finance levels; `buyer` while named in `order_job_roles` | read-scope restrictive policies on the nine tables and masked views |
| `procurement.read_rental` | organisation | `equipment_officer` | the rental arm of the same policies and bill reads |
| `procurement.request` | organisation | every preset | `procurements_insert` |
| `procurement.records_write` | organisation, assigned_projects | Admin, Executive, PM, Finance | items, documents, files, RFQs, requests, quotations, receipts write policies and their definers |
| `procurement.approve` | organisation, assigned_projects | Admin, Executive, PM, Finance | `transition_procurement` Requested → Approved / Rejected |
| `procurement.quote` | organisation | Admin, PM, Finance | Approved → Vendor Quoted |
| `procurement.order` | organisation | Admin, PM, Finance; `buyer` while named | → Ordered; `create_purchase_order` adds Executive (separate key `procurement.po_create` if C2 shows the split) |
| `procurement.receive` | organisation | Admin, PM, Finance | → Received, receipt functions |
| `procurement.bill` | organisation | Admin, Finance; `equipment_officer` on rentals | → Vendor Invoiced, `create_procurement_invoice` |
| `procurement.pay` | organisation | Admin, Finance | → Paid |
| `procurement.payment_channel` | organisation | Admin, Finance | `set_procurement_payment_channel` (the requester-while-Draft arm stays an ownership predicate) |
| `procurement.configure` | organisation | Admin | spend approvers, purchase types, order receiving and PO settings, gates, site-cash limit |
| `vendor.supply_status` | organisation | Admin, Finance, `procurement_manager` | `set_vendor_supply_status` |
| `vendor.tax_defaults` | organisation | Admin, Finance | `set_vendor_tax_defaults` |
| `ui.procurement.quotation_write` | — (surface `ui`) | Admin, PM, Finance | `policy.ts` only: the stricter FE baseline |

Stays independent and unchanged in P: requester and ownership rules, Draft-only item edits, every SoD check, routing (`spend_approval_route`,
ADR-0075), rank floors, active member, light account, price visibility, blind receiving, the ERP boundary, the ordering setting itself
(it names job roles; it converts to role ids in the administration slice). The protected Admin role holds every key, which is how today's Admin
bypass is expressed; SoD still binds it.

| # | Task | Paths | Verify |
|---|---|---|---|
| P0.1 | Re-pin head; re-run the inventory queries for procurement; update the private inventory | private inventory | queries in the appendix |
| P0.2 | Classify each procurement row: gate (key), independent, helper, message-only, unreachable | private inventory | every row classified |
| P1 | Catalogue rows and preset grants for the keys above | `supabase/migrations/NNNN_perm_procurement_catalogue.sql` + rollback | `scripts/with-db-lock.sh bash -c 'supabase db reset && supabase test db supabase/tests/adr0103_parity_procurement.test.sql'` |
| P2 | Parity file | `supabase/tests/adr0103_parity_procurement.test.sql` | same |
| P3 | Wrap each procurement definer's legacy role decision in `perm_shadow(key, legacy)`; bodies otherwise unchanged; each carries `-- mut:udr_<name>` | `supabase/migrations/NNNN_procurement_perm_shadow.sql` + rollback (prior bodies from `pg_get_functiondef`) | the four `adr0103_char_procurement_*` files and the ten existing files above stay green; `scripts/check-schema-registrations.sh`; `npm run migration-registers` |
| P4 | Speed baseline: `explain (analyze, buffers)` of the procurement list, detail, items, bills and POs reads as Finance, Engineer, buyer and PM, at seed size (5,024 purchases locally) and at 10× from a fixture; five runs each, median | `docs/private/adr0103/perf-baseline.md` | numbers recorded; owner approves the budget (question 3) |
| P5 | Shadow soak: browser run on the branch, then `docker logs supabase_db_pmo-portal 2>&1 \| grep -c perm_shadow` = 0 | — | `scripts/ci-e2e.sh <branch>` |
| P6 | Cut over policies: replace the level lists in procurement policies with `(select public.actor_has_permission('<key>'))` (or `actor_permission_on_project(key, project_id)` where a row's project decides); keep every other predicate byte-identical; revoke unneeded table grants found in P0.2 | `supabase/migrations/NNNN_procurement_policies_cutover.sql` + rollback (prior `pg_policies` text) | characterization, parity, `0820`, `2711`, static guards green |
| P7 | Cut over functions: `transition_procurement` matrix and the other definers read keys; `perm_shadow` removed where the legacy arm is gone; Admin bypass removed in favour of Admin's grants | `supabase/migrations/NNNN_procurement_functions_cutover.sql` + rollback | same files; mutation run on every `mut:udr_*` |
| P8 | Edge: `moneyWriteRoles.ts` keeps its other domains; `procurement` asks `permission_state_for` through the service client, user id from the verified token only | `supabase/functions/_shared/moneyWriteRoles.ts`, `supabase/functions/adapter-dispatch/authGuard.ts`, their tests importing the shipped handler with mocked `fetch` | `deno test supabase/functions/adapter-dispatch/`; `node scripts/check-edge-fn-test-binding.mjs` |
| P9 | FE: procurement entities in `policy.ts` read `ctx.permissions` (`ui.*` keys where the baseline is stricter); the seven procurement pages and components stop naming levels and go through `can()`; agent `agentCan.ts` procurement preflight reads the projection | `pmo-portal/src/auth/policy.ts`, `pmo-portal/pages/Procurement*.tsx`, `pmo-portal/pages/procurement/**`, `pmo-portal/components/ProcurementBoard.tsx`, `supabase/functions/agent-chat/agentCan.ts` | baseline and parity vitest files; `npm run check:guards`; `npm run typecheck`; `npx eslint --max-warnings=0 <touched>`; `node scripts/affected-e2e.mjs --run` |
| P10 | Speed after: P4 queries again; within budget or the slice stops | `docs/private/adr0103/perf-baseline.md` | numbers |
| P11 | Role-job test: a Buyer and a Procurement Manager each do their purchase job on screen | `pmo-portal/e2e/AC-001-procurement-role-parity.spec.ts` | `scripts/e2e-local.sh AC-001-procurement` |
| P12 | Reviews (spec, quality, security), ship alone | PR to dev | CI `verify`, `unit`, `pgtap` |

**Rollback (P).** Before Z no custom role can be assigned, so the down files of P7, P6, P3 and P1, applied in that order, restore the prior
bodies and policies exactly; the FE commit reverts on its own (merge commit). After Z, see the Z rollback.

### Later slices (same template, re-planned at their own head)

Each repeats C → P1–P12 for its module from the inventory table: characterization files `adr0103_char_<module>_*`, keys and grants, shadow,
cut-over of policies then functions, edge and FE, speed check where the module has a list. Order and what each adds:

1. **Project modules:** projects, budgets and cost; field operations, materials and equipment; tasks, incidents and documents. Adds the
   `assigned_projects` parity for money scope (PM and deputy through the team invariant; stand-ins stay an independent time-bound predicate),
   the held-only job-role arms (2040, 2822, 2837), approval-chain steps and document categories that name job roles (stored as role ids).
2. **Org-wide modules:** CRM and meetings, people and HR, org settings and integrations, storage policies.
3. **Money and routing:** revenue and finance keys; ADR-0075 routing reads keys for eligibility and the ADR-0103 matrix (AC-007…AC-009);
   rank moves from `role_rank(user_role)` to `roles.rank` with the same values; approval floors stay independent.
4. **Administration:** management functions (create, copy, rename, rank, grant, assign, archive) with audit, self-escalation and cross-org
   refusals, last-administrator and recovery invariants (AC-002, AC-010, AC-016); the role editor screen (#908 sketch-glance first; AC-011,
   AC-012, AC-015).

### Slice Z: final cut-over (one deploy)

| # | Task | Paths | Verify |
|---|---|---|---|
| Z1 | Gate script: zero unclassified consumers of `auth_role()`, `role_rank(user_role)`, `holds_job_role`, `built_in_role`, level literals in `pg_policies`, `pg_proc`, triggers, edge functions, CLI and `policy.ts` (allowlist with reasons); every parity file green; hosted grants read through `scripts/prod-read.sh`; speed report within budget | `scripts/roles-cutover-gate.sh` | the script exits 0 and prints its counts |
| Z2 | Capture a pre-cut-over snapshot of `roles`, `role_permissions`, `profiles(role, built_in_role, role_id)` | runbook step | file exists |
| Z3 | `custom_roles_cut_over()` returns true; the sync trigger stops forcing presets; enum and `built_in_role` readers removed | `supabase/migrations/NNNN_roles_cutover.sql` + rollback | full pgTAP in CI |

**Rollback (Z).** Before any custom role or edited preset exists: the down file. After: freeze role writes, restore the Z2 snapshot or an
explicitly reviewed reverse mapping; custom grants are never collapsed into a level silently.

## 5. The #1407 and #1409 stopgap roles as presets

Both are built now as built-in job roles, the way 2837 added `lead_engineer`: a `built_in_roles` row on an existing access level,
capability rows, and held-only arms through `actor_holds_job_role('<key>')`. No new `user_role` value. Each then maps with no special case:

- **Preset:** F2 adds a `preset_roles` row for its key; F4 backfills its holders.
- **Grants:** its base level's grants ∪ its capability grants ∪ every held-only arm naming its key (found by the inventory's grep on the key).
- **Rank:** today it can only carry its base level's rank (`role_rank` is per level). #1407 asks for "between Project Manager and Executive";
  the integer rank in `roles.rank` can express that (e.g. 30 ties Finance, or a value between 20 and 40) from the money-and-routing slice,
  with the owner's sign-off (ADR-0103).
- **#1407 Operational manager:** organisation-scope `procurement.read`, project margin read, budget activation key; no organisation finance
  or overhead keys; the editor-cannot-activate SoD stays independent. Its pgTAP joins the characterization set of each module it touches.
- **#1409 Project admin:** `procurement.request`, `procurement.records_write`, project record keys, no `approve` / `pay` keys. The catalogue
  already has `project_administrator` (Engineer level, officer); if the branch extends that key, the preset is that key; if it adds a new key,
  the same rules apply.

Asks of the two branches now, so they map cleanly: add data rows and `actor_holds_job_role` arms only; name each pgTAP
`role_<key>_*.test.sql`; mirror in `builtInRoles.ts` so `builtInRoles.test.ts` keeps both lists equal.

## 6. Risks

| Risk | What breaks if it goes wrong | Control in this plan |
|---|---|---|
| Tenancy (`org_id`) | A role, grant or team row of organisation A authorising a person of B, now that MP and RIS share one database | Composite FKs on every role table; evaluator compares the role's org with `auth_org_id()`; second-org persona in every characterization file; AC-005, AC-016 |
| SoD (ADR-0019) | A grant such as `procurement.approve` letting a requester approve their own purchase | SoD stays code, never a grant; transitions file pins every SoD refusal for every persona including Admin; `mut:udr_*` markers on SoD lines; AC-006 |
| JWT custody | Permissions that outlive a revocation, or a client-sent role or projection treated as authority | Token carries identity only (no hook configured, kept); per-transaction resolution, AC-004; the projection is read by the FE and never sent back; edge functions take the user id from the verified token |
| Speed (P0 rule) | Per-row role lookups making procurement lists slower, against the owner's refactor-first rule | `(select …)` initplans, one indexed lookup per key per statement (as `auth_role()` costs today); team checks by unique index; static guard F8; P4 baseline and P10 comparison against an approved budget; no cross-transaction cache. Indicative local single run as Finance at 5,024 purchases: newest 50 purchases 59 ms, item count 93 ms; P4 replaces this with medians |
| Coexistence drift | `role_id` and `(role, built_in_role)` disagreeing mid-migration | One sync trigger, direct `role_id` writes refused until Z; backfill counts pinned |
| Settings that name roles | About 30 columns name levels or job keys; a custom role could not be picked there | Converted with their owning module; Z1 lists any left |
| Unreachable policies | Converting a dead layer and ranking it above the live definer gate | `role_table_grants` classification in P0.2; only reachable rows get keys |

## 7. Open questions for the owner

1. **Presets: one per job role, not five.** ADR-0103 says "one protected Admin role and four presets", written for the five access levels.
   Head has 29 job roles on those levels, and their outcomes differ (capabilities, held-only rights). Recommended: one preset per job role plus
   one per level for people with no job role (34), merging any two whose characterized outcomes are identical. If approved, one line in ADR-0103
   changes; no new ADR.
2. **#1407 and #1409 rank and grants.** Recommended: Operational manager rank between Project Manager (20) and Executive (40), placed at 30
   (equal to Finance, so neither outranks the other); Project admin at Engineer level (10) with no approval keys. Exact grants as in section 5.
3. **Speed budget for procurement lists.** Recommended: median of each P4 query no more than 10% or 5 ms above its baseline, whichever is larger,
   at seed size and at 10×; over budget stops the slice.

## Appendix: inventory queries (read-only, local)

```sh
Q() { docker exec -i supabase_db_pmo-portal psql -U postgres -d postgres -AtF'|' -c "$1"; }
RX="(auth_role|role_rank|holds_job_role|actor_holds_job_role|built_in_role|role_has_capability|actor_money_scoped|actor_has_role_capability|actor_bill_job_role|actor_may_order|''Admin''|''Finance''|''Project Manager''|''Executive''|''Engineer'')"
# policies with reachability
Q "with g as (select table_name, privilege_type from information_schema.role_table_grants where grantee='authenticated' and table_schema='public')
   select p.tablename, p.policyname, p.cmd, p.permissive,
          case when p.cmd='ALL' then 'all' when exists(select 1 from g where g.table_name=p.tablename and g.privilege_type=p.cmd) then 'reachable' else 'no grant' end
     from pg_policies p where schemaname in ('public','storage') and (coalesce(qual,'')||coalesce(with_check,'')) ~* '$RX' order by 1,2"
# functions with EXECUTE grants
Q "select p.proname, p.prosecdef, has_function_privilege('authenticated',p.oid,'EXECUTE'), has_function_privilege('anon',p.oid,'EXECUTE')
     from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosrc ~* '$RX' order by 1"
# triggers
Q "select c.relname, t.tgname, p.proname from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid
     join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and not t.tgisinternal and p.prosrc ~* '$RX' order by 1"
```

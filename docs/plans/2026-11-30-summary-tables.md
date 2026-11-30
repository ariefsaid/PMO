# Stored project figures: S25 design and first-table implementation plan

**Status:** proposed design only; no schema or application change. Issue #3224, speed map #3014; coordinate shared approval calculations with #3239.

**Goal:** opening project money screens reads bounded project rows rather than repeatedly scanning documents, while a committed money write is immediately reflected in the writer's next read.

**Architecture:** transactionally maintained, organization-scoped project facts in Postgres; existing RPCs retain authorization and response shaping. ERP facts continue to come from published ERP snapshots. No separate analytics database and no new external money write path.

**Stack:** PostgreSQL triggers/functions, RLS, pgTAP, existing Supabase RPC/DAL seams and scripts/perf runners.

**Requirements basis:** #3224 and the S25 dispatch. The acceptance IDs below are local to S25, proposed for implementation sign-off; this document does not claim an existing signed spec. Implementation must adopt them into its spec before building.

## Evidence and ordering

Read: money-path-primer, ADR-0016 through ADR-0019, roadmap #1571, #3224, environments runbook, dispatch batch integration rules, and prior-art sweep for `summary`.

Source authorities at this design revision: `2822_job_role_step_rights.sql` contains the latest finance body found in migrations through 2892; `2789_project_budget_positions_scoped.sql` contains the budget-position reader and spend-route core. `2769_pm_money_scope_rule.sql` defines dynamic money scope. These are source evidence, not a claim about the deployed database definition. At build intake capture local head `pg_get_functiondef` and grants to pin the live parity oracle.

Production timing supplied in the brief is 0.5–1.5 seconds per heavy read, 7–8 seconds when several run concurrently. These are supplied observations, not measurements made by this design worker. Call-count ranking must use aggregate production telemetry; do not infer frequency from a function's source references. Project finances and budget positions are the first candidates because they are shared by project detail, project lists, approvals and home reads (budget-position callers include migrations 2839/2840 and 2850); eliminating their scans also benefits callers higher in the stack. This ordering is provisional until the aggregate count/cost capture below confirms it.

Production aggregate collection uses only `scripts/prod-read.sh`; never return document rows, user IDs, query text, parameter values or project names. Capture calls, total execution milliseconds and mean milliseconds for the six named functions from `pg_stat_user_functions`. SQL functions may be inlined and function tracking may be disabled, so absent/zero counts are inconclusive. Supplement with `pg_stat_statements` by matching the six fixed function names inside the query server-side, emitting only the matched function label and summed calls/total_exec_time; overlapping matches must be marked and not summed into a grand total. Capture the statistics reset time and take two samples over a representative business interval without resetting production statistics. Rank by interval calls × interval mean, separating nested calls from top-level RPC calls. Function stats do not measure client/network latency.

The 30 November aggregate function-statistics query returned **zero tracked function rows** for all six names; this does not establish zero production calls. #3239 independently records 15–25 ms per project per repeated approval computation in its home-timeout diagnosis; that is a different workload from the brief's concurrent production reads and must not be conflated with it.

The subsequent sanctioned production read of `extensions.pg_stat_statements`, matching fixed function labels server-side and returning aggregates only, produced this cumulative snapshot on 30 November:

| Function label | Calls | Total execution ms | Mean ms |
| --- | ---: | ---: | ---: |
| get_project_finances | 579 | 456859.0 | 789.05 |
| project_budget_positions | 316 | 302697.7 | 957.90 |
| get_management_pack | 404 | 406143.0 | 1005.30 |
| get_executive_dashboard | 615 | 301854.4 | 490.82 |
| my_waiting_decisions | 58 | 61622.7 | 1062.46 |
| spend_approval_project_figures | 3 | 8.6 | 2.86 |

These are name-matched statement aggregates, not isolated nested-function measurements; statements containing multiple labels can contribute to multiple rows. The statistics-reset interval was not captured, so these counts do not establish calls per day or a stable traffic rate. Finance is the largest matched cumulative cost; budget positions are another substantial cost and a shared dependency, supporting the selected pair. The very small spend-approval count does not measure its untracked nested calls. Validate the two-sample interval before implementation sizing; do not sum this table as independent CPU consumption.

First implement **project budget positions**, then project finances on the same maintenance machinery. Budget positions have a smaller stable return contract and a ready parity reference (`supabase/tests/2789_project_budget_positions_scoped.test.sql`). Defer management pack and executive dashboard until their project inputs are cheap; do not persist a whole role-dependent dashboard. Keep waiting decisions live because actor, routing and time change its answer; substitute the stored money inputs only. #3239 should consume the shared by-category facts once per route evaluation, not duplicate another summary engine.

## Grain, values and read contracts

1. `public.project_budget_summary`: primary key `(org_id, project_id)` with composite FK to the owning project. Store the role-neutral facts needed for the existing budget-position columns: basis, currencies, active budget amount, spent and its completeness, commitment and its completeness, source generation and source as-of. Preserve exact numeric precision and unknowns. Derive consumption, ratio, percent, variance, eligibility and risk with the existing formulas and rounding. Status/archive eligibility stays live against projects. A Draft fallback in finance must not replace the Active-only budget used here.
2. `public.project_finance_summary`: same key, selected Active/Draft budget facts, actuals by category, billing/settlement/receipt facts partitioned by currency, contract drawdown and all incompleteness/reason information required by the existing JSON response. Currency buckets can be bounded JSON aggregates; do not store document-level receipt allocations in a summary. Never turn unknown into zero, merge unlike currencies, or replace cash received with settled invoices. Preserve paired-invoice exclusion, down-payment/recovery, tax basis and withholding semantics.
3. Project+month facts are a second phase only for dated management-pack/forecast queries. Key `(org_id, project_id, month, currency, basis)`; monthly flows are additive, balances and distinct counts are not. Preserve organization timezone and report period boundaries. Arbitrary-day windows use boundary facts/live calculation until a dedicated daily grain is justified; never serve a monthly total for a partial month.
4. Work-order grain is deferred: `(org_id, project_id, work_order_id, currency)` plus an explicit unassigned bucket when implemented. Never allocate a project total to work orders by guesswork. Existing work-order cost masking and attribution continue through their current readers.

No cached row contains actor permissions. Keep the current RPC names, arguments, text-number/JSON shapes, errors and nulls, so ADR-0017's DAL seam needs no change for the first cut. A missing/not-ready summary falls back to the preserved live calculation, never an empty/zero fabricated result. A new formula version forces backfill before enabling its read path.

## Maintenance and consistency

**Synchronous first:** all facts used to authorize spending, display available budget, invoice/payment balances or project money update in the same transaction as their PMO source. Do not put money correctness on a timer. Trigger errors roll back the source write; never catch them and leave a successful write with old totals. This is exact relative to committed PMO data, not a promise that an ERP change has already synchronized.

Use statement transition tables to collect distinct affected `(org_id, project_id)` keys from OLD and NEW, including moved rows and deletion. Resolve child keys through the parent, not caller-supplied organization IDs. Insert keys into a private transactional worklist unique by transaction/key. A deferred constraint trigger drains each project's work once before commit. Order project locks by org/project for multi-project writes. The refresh worker takes the same per-project transaction advisory lock as normal writers and then re-reads the source under a fresh READ COMMITTED statement snapshot. A concurrent transaction waiting for that lock must see the first commit; test this with two connections. REPEATABLE READ/SERIALIZABLE writers must retry serialization conflicts, not publish an older snapshot. Own-write guarantees apply after commit; internal approval checks inside a transaction keep their live calculator until a tested explicit flush exists. Do not make a STABLE RPC mutate summaries.

For the initial version recompute a project's facts once per transaction, not once per row. This limits semantic risk but moves scan cost to writes. If measured write cost exceeds the gate below, add source-family contribution tables with numeric/unknown-count deltas before enabling reads; do not switch correctness to async merely to pass a latency goal. Rollbacks, retries and repeated ERP feed pages must remain idempotent.

| Write family | Invalidating writes and affected keys | Execution |
| --- | --- | --- |
| Budgets | version create/status/activation/archive/delete, lines/amount/category/currency changes; old and new project/version | synchronous project refresh |
| Sales invoices | amount, tax, currency, lifecycle/cancellation, pair/unpair, billing kind, work/recovery lines, external invoice identity changes | synchronous finance refresh; all receipt-linked projects too |
| Receipts | incoming payment state/amount/cash/withholding/currency, allocation add/reverse/reassign and external reference resolution | synchronous refresh of every formerly/newly allocated project |
| Purchases/payments | procurements, items, orders, receipts, supplier invoices, payment status/amount/allocation/cancel, capture attribution and open-commitment inputs | synchronous budget and actual facts for old/new project |
| Timesheets/labour | sheet/entry project/date/hours/status/rate/class changes, attendance and cost-setting effective windows used by actuals | synchronous affected projects; published ERP money remains ledger-owned |
| Equipment/stock/claims | usage approval/reversal, hire settings, stock ledger posting/reversal, expense approvals and posting mirrors | synchronous affected projects; preserve stock-vs-purchase exclusion |
| ERP actuals sync | publish of complete actuals snapshot, mapped account/category/capture changes and ledger basis changes | compute staged project summaries for the new generation, then atomically publish generation with the snapshot |
| FX/settings | relevant effective rates, currency, company currency, money basis and account mapping | synchronous affected project set or staged generation for a bulk publication; retain existing mismatch/unknown rule rather than inventing conversions |
| Project metadata | contract value/tax/currency, status/archive, project removal; project manager/deputy assignments | value changes refresh; scope/eligibility evaluated live, no cached grants |

The build must enumerate this transitive dependency graph from the head calculator definitions, including views and helper functions; the table names above describe families, not an exhaustive trigger inventory. The first-table tasks below make the inventory a mechanical test artifact before cutover. Avoid refreshing totals for irrelevant description-only updates.

**Queued work:** reserve a separate coalesced refresh intent for report-only period rollups and reconciliation. Reuse the primer's claim/generation/lease/sweep discipline, not the external money command outbox itself. Intent key is org + summary kind + project/period; increment requested generation in the same source transaction. Complete only the claimed generation; a newer request remains pending. Retry on the next sweep and retain failed intent state. A sweep also detects missed generation publication and repairs it, as the statement recovery pattern does. No ERP POST belongs to this refresh.

Project/finance/budget/approval screens require exact-after-own-commit and show the ERP source's existing as-of when external truth is older. Executive/management report-only rollups may lag up to 60 seconds after a local commit: show “Updated …” and “Updating” while pending; beyond 60 seconds label “Figures are out of date” and offer retry. Failed reads show unavailable, never zero. The first cut introduces no queued screen data and therefore no new UI staleness copy. Waiting decisions and approval routing keep current actor/time state and synchronous money facts; a stored stale report must never approve a purchase.

## Access and parity proof

Enable and force RLS on each summary table. Organization membership and project-money visibility are checked on every read; `org_id` participates in PK, FK and indexes. No client writes, no anonymous grants. Do not expose a general summary SELECT until its policy exactly matches every field's visibility; initially grant no authenticated direct SELECT and read through guarded RPCs with a narrowly scoped definer lookup. Keep active-member, real JWT role, `project_money_in_scope`, `actor_shown_prices`, Light-access and the internal engineer cost-reader path in their existing wrapper order. Private helpers have fixed search paths and no PUBLIC/anon/authenticated EXECUTE. Their internal maintenance scope is explicit and never derives authority from a client-set flag. Inspect actual `role_table_grants` and function grants, not policies alone.

Extract a role-neutral facts calculator for trusted maintenance; do not run a caller-sensitive live RPC as postgres and store that caller's partial result. Preserve the live oracle body in test support at cutover and freeze it to the pre-change definition, with its wrappers. Tests call shipped summary readers, not a copied new algorithm.

| Proposed acceptance ID | Owning proof |
| --- | --- |
| AC-S25-001 | pgTAP: stored budget positions equal the pre-change live oracle after each write family, in both PMO and ERP bases |
| AC-S25-002 | pgTAP: finance JSON equals live oracle including multi-currency, null/invalid input, cancellation, pair/unpair, cash/withholding/recovery cases |
| AC-S25-003 | pgTAP: same rows/columns/errors for every enum role and job role, own/deputy/other project, cross-org, inactive member, prices hidden/shown, Light access and internal engineer path |
| AC-S25-004 | two-connection integration: racing updates, moved allocations, rollback, replay and old snapshot generation cannot lose or duplicate values |
| AC-S25-005 | pgTAP: backfill with intervening writes, missing summaries, staged publication and rollback all preserve response parity |
| AC-S25-006 | screen journey: Project Manager changes an allowed budget, saves, then sees the new position on its project screen after commit; fixture setup as Admin, including required role settings |

Enumerate `public.user_role` and the job-role catalogue in the role matrix at test execution, assert all entries were exercised, and compare rejected calls' SQLSTATE as well as successful values. Reassign a PM/deputy and toggle hidden prices between two reads without touching the summary. Mutation proof: force scope/price predicate true locally and prove the owning test fails, then restore. Test unknown counts clearing when invalid data is corrected and when the last bad row is removed. Test a receipt spanning two projects without double counting and a project with no facts.

## Backfill, rollback and performance gate

Reserve **2894** for the first table/calculator/maintenance and **2895** for read cutover, only after checking the shared migration register immediately before implementation; if occupied allocate the next free numbers above 2894. Finance follows separately. This doc reserves no live database state.

Deploy maintenance first, leaving all reads live. Backfill small bounded project batches using the same refresh and lock function as writes; commit each batch, checkpoint by org/project and re-run safely. Keep readiness/formula version per row, not a single global ready boolean. Reconcile every seeded project with the live oracle; require zero mismatches before cutover. For ERP snapshots compute against an immutable generation and publish only when the matching generation is still current. A whole-org rate/mapping change must publish all dependent rows atomically or continue live reads until ready. Do not leave the old generation labeled current.

Rollback 2895 restores the exact pre-cutover readers first. Keep maintenance enabled while readers revert; then rollback 2894 removes triggers, worklist/private helpers and table. Retain original source tables and ERP snapshots throughout. Add `supabase/migrations/rollback/2894_project_budget_summary_down.sql` and `2895_project_budget_summary_reads_down.sql`, with rollback harness proving no changed business rows or privileges.

**Measurement status:** added write milliseconds cannot be measured before implementation. No measured improvement or write overhead is claimed here. Builder acceptance requires a large-org before/after result, including hot-project contention, not a promise based on production read duration.

Use `scripts/perf/large-org-seed.sql` and `large-org-field-seed.sql`, same seed/version/hardware for both candidates. Add `scripts/perf/summary-write-cost.sql`: execute 100 representative single-project writes per family and 10 bulk transactions of 1,000 child rows, rolling back each sample; report total transaction p50/p95, refresh/lock time, WAL bytes and affected project count. Run baseline and candidate separately, with identical warmed/cold-cache classification. Include two writers to the same project and writers to different projects. Proposed rollout budgets: added p95 ≤25 ms per ordinary project write, ≤250 ms per 1,000-row single-project import transaction; otherwise optimize before cutover. These are engineering gates to validate, not owner latency promises.

For reads run `scripts/with-db-lock.sh node scripts/perf/load-run.mjs --users 50 --duration 60` and repeat with `--users 100`, preserving the same captured call fixture across candidates. Inspect per-RPC execution and page p95 plus failed-call count and DB CPU; require zero new failures, no money mismatch, and materially reduced aggregate CPU. Capture `EXPLAIN (ANALYZE, BUFFERS)` for single-project and 500-project batch reads; acceptance is no document-table aggregation in the summary fast path. Owner aim is 8–12 cheap reads per page; this storage change does not by itself reduce request count, so read-budget work remains measured separately.

## First-table TDD sequence

Each numbered task is a 2–5 minute editing/test step, not an estimate for a full database reset. Use the same two files incrementally: migration `supabase/migrations/2894_project_budget_summary.sql` and proof `supabase/tests/2894_project_budget_summary.test.sql`. New interface: private `refresh_project_budget_summary(p_org uuid, p_project uuid) returns void`; public reader signature remains `project_budget_positions(uuid[] default null)`. No source code changes in this design dispatch.

1. **Pin oracle (AC-S25-001).** Create `supabase/tests/support/summary_budget_oracle.sql` from the head pre-change budget-position definition, renamed into the test-support schema, preserving its dependencies. In the test file add an equality assertion over the full return row for empty and seeded projects; run it before introducing storage, proving the oracle agrees with the existing reader.
2. **Schema red/green (AC-S25-003).** Add assertions for the table PK/FK, forced RLS, absent anonymous/client write grants; run and observe missing-table failure. Add the table and privileges to 2894 and rerun until green.
3. **Calculator red/green (AC-S25-001).** Assert `refresh_project_budget_summary` populates exact Active budget, PMO spent/commitment and completeness facts for one project; observe undefined-function failure. Implement neutral facts extraction and private refresher in 2894. Compare existing rounding/null semantics via the oracle.
4. **Budget maintenance red/green (AC-S25-001).** Add change/activate/cancel/delete and last-line removal parity cases. Observe stale summary, then add version/line statement triggers and deferred drain. Re-run cases including Active versus Draft distinction.
5. **Purchase maintenance red/green (AC-S25-001).** Add procurement, item, order, receipt, invoice and payment lifecycle parity cases, including cancel/reverse and moving a parent between projects. Observe stale values, then wire affected-key resolution and triggers.
6. **Cost maintenance red/green (AC-S25-001).** Add timesheet/labour, equipment, stock and expense fixture changes feeding the current actuals oracle. Observe stale facts; add the corresponding dependency triggers, preserving ledger ownership and stock exclusions.
7. **Generation/settings red/green (AC-S25-001/005).** Add ERP publication, account mapping, FX/currency and basis-switch tests; assert no mixed snapshot generation. Observe stale generation, then implement staged publication/setting invalidation in 2894. Dependency inventory assertions must cover every base relation used transitively by the calculator; review catalog dependency discovery against dynamic PL/pgSQL calls manually.
8. **Read cutover red/green (AC-S25-003).** Create `supabase/tests/2895_project_budget_summary_reads.test.sql`, initially asserting the fast-path lookup and all-role oracle parity. Create `supabase/migrations/2895_project_budget_summary_reads.sql` replacing only facts acquisition inside the existing wrapper. Preserve output shape and current checks; rerun the role matrix after reassignment and price toggles.
9. **Backfill/rollback red/green (AC-S25-005).** Add partial/missing-version fallback and interrupted-backfill assertions, then implement bounded refresh entry point and the two rollback files. Extend the existing rollback harness registration for these migrations; verify readers before and after down migrations against the oracle.
10. **Concurrent proof red/green (AC-S25-004).** Add `scripts/summary-concurrency-proof.mjs` using two local database connections; barrier two payments/allocations into the same project and assert final parity plus a rolled-back write's absence. First disable the serialization mechanism to demonstrate failure, restore it and require pass. Test old generation completion after a newer publication.
11. **Write cost gate.** Add `scripts/perf/summary-write-cost.sql` with the sample counts/budgets above. Run both candidate versions; if overhead exceeds budget return to contribution/delta design before cutover. Preserve aggregate results privately and put only synthetic aggregate timings in the implementation PR.
12. **Role job (AC-S25-006).** Read `docs/e2e-parallel-conventions.md`; add `pmo-portal/e2e/AC-S25-006-budget-summary.spec.ts` using the PM's intuitive edit/save/reopen journey and asserting the changed amount. Run `scripts/e2e-local.sh AC-S25-006` under the batch executor's DB ownership. No API-only substitute for the screen action.

**Targeted verify command for tasks 1–9:** `scripts/with-db-lock.sh bash -c 'supabase db reset && supabase test db supabase/tests/2894_project_budget_summary.test.sql supabase/tests/2895_project_budget_summary_reads.test.sql'` (omit 2895 until created). Read TAP output: no failed assertions, aborts or parse errors. Keep reset and proof in one lock hold; batch executor owns this once per candidate, rather than every task resetting shared state. Task 10: `scripts/with-db-lock.sh node scripts/summary-concurrency-proof.mjs`. Task 11: `scripts/with-db-lock.sh psql "$LOCAL_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/perf/summary-write-cost.sql` against local seed only.

Before implementation PR: from `pmo-portal`, `npm run check:guards`, `npm run typecheck`, touched-file ESLint and directly touched unit files; migration registers and schema registrations against reset local DB; shared batch executor owns full database/rollback proof per ci-push-rules and required role/browser journey. Reviewers consume its candidate SHA/output. CI remains the dev merge gate; one integration writer, one owner per check, no production changes authorized by this plan.

## Choices requiring owner decision

None for this design: project-grain storage, synchronous money consistency, preserving access rules and staged ERP publication are tactical implementations of the brief. The 60-second report-only allowance is a proposed ceiling for a later report slice and needs acceptance before that slice ships; it does not relax the first table's consistency. Production call-count validation and measured write overhead are explicit build-entry/cutover evidence gaps, not completed proof.

DONE: S25 design

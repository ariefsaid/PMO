# PMO Portal — live backlog (status + what's next)

> **⚑ 2026-10-31: what's next now lives in the pinned GitHub issue "Roadmap: vision, the maps, and what's next" (#1571).**
> Every open issue is triaged under a map there. The status below is historical (last refreshed 2026-10-19, v0.22.0);
> for current versions run the four commands in CURRENT STATE.

**This is the living status doc — read it first.** Shipped-program *history* lives in
[`docs/history.md`](history.md) (don't read it for status). Locked owner-decisions are in
`docs/decisions.md` (OD-* lookup by id). Roadmap framing in `docs/roadmap-spines.md`.

### ⚑⚑⚑ CURRENT STATE — run the four commands below before quoting any number

**2026-11-28 — v0.47.0 is on production** (`production` == `main`, tag `v0.47.0`; cloud database at migration 2800;
edge functions stamped with the release commit; live bundle reports 0.47.0). The release carries the 28 November
round (#3031, release #3074): owner-supplied material tracking per work order with its loader (#3010), the invoice
at its own billing step (#3022), a project made ongoing without the sales pipeline (#3023), work-order reopen and
closed-order reconciliation (#3024), vendor record fields (#3025, open for one role ruling), work-order cost left
out of project figures (#3026), the fix batch, about 25 speed fixes under #3014, eight engineering tickets under
#1533, and a CI push gate (`docs/ci-push-rules.md`). Seven CI rounds to `dev` and three release runs: the database
job stops at its first red step, so each unproven step hid the next; the release run found a navigation stall (a
shell hook re-rendering until the five-second transition limit), fixed from the trace. Built and waiting, not on
`dev`: a second speed round (#3035, #3045, #3046, #3047, the language split of #3016, a single start-up read, the
work-order page's deferred reads #3079). v0.46.0 (27 November) went to production the day before.

**2026-11-26 — v0.45.0 is on production** (`production` == `main`, tag `v0.45.0`; cloud database at migration 2680;
30 edge functions stamped with the release commit; live bundle reports 0.45.0). The release carries the 25 November
round: acceptance journeys for a contractor client's test script (one per case, signed in as the job role), the app
fixes those journeys found (#2894), attendance that starts as "Not yet present" (#2900), receipts readable under the
ordering right (#2901), rental terms for the Equipment Officer (#2902), a quality check on receipt (#2903), scheduled
reports managed by the Project Control Manager (#2875), a client's order captured as a Draft work order with checks
as tasks, replacing the candidate assessment (#2908), four small fixes (#2909), and two rounds of "today is the
organisation's day, not the browser's" on the Crews screens and five work order sections (#2910, #2912; the rest is
#2911). Four release runs: three were red, each root-caused from its trace before a fix (a debounced search write that
outlived its list; a late billing-stage read; a journey too long for its timeout; the browser-day defects, visible only
after the organisation's midnight). Lesson recorded: the `integration-lanes` job reports success when the serial lane
fails; read the lane log and the `integration-full` summary step. Built and waiting for the next release, not on
`dev`: work order page reads (#2895), close-out owner notice (#2907). Open for the owner: role rights for ten steps of
the client's process (#2904), the daily safety record's fixed five parts (#2899), the fixed sales stage list (#2906).

**2026-11-24 — two releases reached `main` overnight; neither is on production.** (1) The fix round and the gap
round (#2803 and #2804 into `dev`, #2808 into `main`), reviewed by spec, quality and security readers with findings
fixed before merge (DD-R1123-1). (2) Three owner-feedback screens (#2809 into `dev`, #2810 into `main`): a work-order
dashboard and project tab (#2805), the linked folder as a tree in project documents (#2806), task groups with nested
subtasks, where progress now counts leaves (#2807, DD-R1123-3). Migrations up to 1972. Left before production: the
owner's explicit yes; read-only counts on the live database (modules left on by the on-by-default migration, projects
with subtasks, subtasks with no phase); the role-job re-walk; the client acceptance script; a live check of the folder
tree against a real linked folder. Open: the owner's choices on the three screens; review minor findings to be filed
as tickets; customer questions #2756 to #2763, #2801, #2802.

**2026-11-22 (evening) — two rounds are in build on top of that; nothing below is merged to `dev` yet.**
(1) **Fix round**, target `main` Monday 23 Nov 10:00 WIB: the architecture tickets under #1533 (#2744 to #2754) and
the fixes from four first-time-person walks of the role jobs (1 of 84 jobs was clean, 33 stopped). One integration
branch, `land/fix-1122`: 15 branches merged and green (whole pgTAP 1007 files, whole unit suite), more queued. Not yet
done: the remaining merges, one browser run (`scripts/ci-e2e.sh land/fix-1122`, read the serial lane log), the
spec, quality and security reviews, a re-walk of the role jobs. (2) **Gap round**, map #2755: 26 items where a review
of what contract-based customers asked for found the build answers differently; 16 verified on their own branches
(`feat/gap-*`, lane branches `lane/gap-*-int`), built on `land/fix-1122`, to be merged after the fix round reaches
`main`. Customer questions are #2756 to #2763, #2801, #2802. Rulings: `docs/decisions.md`, section "22 November fix
round and gap round". Order of work: the roadmap (#1571).

**2026-11-22 — the 15 December contractor build is on `main`, not on production** (#2736 into `dev`, #2737 into
`main`; 66 tickets on the work-order map #2516; migrations up to 1485). Production is still v0.43.1. The release
pull request for v0.44.0 (#2740) is open. Left before production: rendered review, owner screenshot sittings, a walk
of each role's jobs (`docs/jtbd.md` §6), the client acceptance script. Held back: the price-visibility settings card
(#2699, DD-R1215-1). Follow-ups: #2741 (three stock mutation-proof cases), #2742 (a failed serial lane should turn
its own CI job red). Versions v0.41 to v0.43.1 shipped between the entry below and this one; see the roadmap (#1571).

**2026-11-15 — hotfix on `main` and on production after v0.40.0** (`production` = `main`; database at migration
0872; every edge function reports the hotfix commit). It lets an Admin's command-line sign-in make the three reads the
purchase-capture preview needs (#2276). The preview does not yet complete on a large connected organization; that fix is
in build (#2195). `dev` carries the same migration.

**2026-11-15 — v0.40.0 was released to `main` and production** (tag `v0.40.0`; `production` = `main`; database at migration
0866; every edge function reports the release commit; owner's yes 2026-11-15). After-deploy checks: the hosted-grant sweep
is clean and both second-organization smokes pass (20 steps and 80 steps, none failed).
Shipped since v0.39.0: purchases that already exist in the ERP can be recorded, slice A (#2242); the
all-screens repairs (shared components #2231, 26 screens in #2232, #2236, #2240); budget used is one figure on every
project screen (#2239); an invitation never removes an existing account (#2262); sign-in and profile-error screens
(#2234, #2237, #2248); Indonesian labels (#2230); usage metering per organization and the demo seed guard, first
groundwork for several organizations in one hosted project (#2263, ADR-0101); control tests for 30+ screens.

**2026-11-13 — v0.39.0 was on `main` and on production** (tag `v0.39.0`; database at migration 0865; no edge
function changed since v0.38.0; the site on the tagged commit). Shipped since v0.38.0: invoiced figures agree across
screens (#2212), the Contract tab and the timesheet editor keep what was typed (#2226, #2227), confirm before work is
lost and partial lists say so (#2224), the first all-screens class repairs (#2222), one read for project budget
positions (#2220), and follow-ups to journal purchase capture (#2218).

**2026-11-13 — v0.38.0 was on `main` and on production** (tag `v0.38.0`; database at migration 0858; edge functions
and the site on the tagged commit). Shipped since v0.36.0: the sidebar's single ordered list restored, the check
that stops PMO re-sending a purchase step the ERP already holds (#2200), the figure-agreement gate and browser
journey repairs (#2198), and the first part of #2195: an Admin records a purchase from existing ERP journal cost
lines through the CLI (`docs/runbooks/pmo-cli.md`). Not shipped yet from #2195: invoices with no project in the
ERP, capture of everything in one run with a completeness report, continuing an unpaid captured purchase, and the
screen. The dated notes below this line are history of earlier drives; where they state a ceiling or a version,
the owner's later instructions and the four commands win.


**2026-11-05 — Odoo P9/C9 evidence (#1505/#1506):** `purchase.link-existing`, `cutover.purchase`, and
`cutover.activation` are supported. **2026-11-07 update:** `purchase.push`, `bill.push`, `vendor-payment.push`,
`purchase-order.revise` and `receipt.read` are now supported too: Odoo procurement runs the shared link check
before adapter selection and the shared push suites' link cases run against that production resolver. `invoice.push` is supported;
`invoice.pair-existing` and `tax-document.read` remain pending under #1506, while `cutover.revenue`
remains pending under #1602. The vocabulary guard covers the purchase and revenue model and field terms.
The P9 composite Odoo bed run covers order/revision, receipt, VAT/PPh bill, payment recovery and the
different-Finance-user gate. Receipt interruption is covered by `odooReceipt.bed.test.ts`; bill and payment
interruption are covered by `odooPayment.bed.test.ts`, through adapter/recovery calls. The P9 browser journey
proves replay after a lost browser response. AC-OPP-062's sweep bed proves a lost bill-post response is
linked and confirmed by one sweep tick with exactly one Odoo bill for that command, while an edited anchor
remains held; the recovery round adds the same outbox proof for a payment create response lost after Odoo
accepted it, including refusal of a second in-flight intent for that bill. Order, receipt and revision
recovery remain covered by adapter and recovery unit tests, not by this sweep bed. Deno coverage also proves
recorded-actor reauthorization, candidate reservation before dispatch, PO-family ownership handling and
bounded order-composite adoption; amount-only adoption is refused. This is scoped implementation evidence,
not a release-readiness decision. The C9 live
Odoo bed composite passed both tests; its served AC-OCI-100 browser journey passed one Chromium journey plus
ten setup checks, with persisted invoice/receipt rows and rendered e-Faktur, project, amounts, withholding
and statuses. The shared-money-outbox behavior is already on `dev` from P6. This status does not make a
release-to-`main` recommendation; that remains the owner's decision.

**Current drive boundary (owner, 2026-10-17): `dev` only. Do not promote to `main` or production.**
**Dev gate:** regression #1182 is fixed in PR #1183 (`90fba37e`). The full dev browser run
39188480565 passed 385 cases and 12 served-function checks, with zero timing warnings or failures.
The next dev run, 39190951947 at `48a3a62b`, passed 398 browser
cases and 12 served-function checks, with zero timing warnings or failures and 67 justified skips.
After two further tooling merges, dev run 39194552556 at `c13d2e9d` failed: Chromium
completed 360 passing cases, one timeout and 13 skips; later integration stages did not run.
S-21 timed out, and the confirm and project-billing journeys exceeded the timing budget.
Recovery #1186 merged in PR #1189 (`7dadb1d7`): inactive project panels load on demand,
and the task-link proof is split at its existing saved-row readback. Both ordered cases retain
normal sign-in, every goal oracle and the original 30s limits. They pass locally in 9.353s and
9.405s, with protected fixtures unchanged. All six fast checks passed (39208360962); closing
browser run 39208421135 passed all 399 executed cases and 12 served-function checks, with
67 justified skips, six timing warnings and no timing failures. The dev browser gate
39212501320 at `7dadb1d7` passed all 399 cases and 12 served-function checks, with
67 justified skips, four timing warnings and no timing failures. After the next two engineering
merges, dev run 39216806168 at `f083b634` failed AC-TAG-002: the pipeline location filter did not
persist in the URL. Chromium passed 362 cases; serial passed 29 with one failure; later stages did
not run. The failure evidence is retained, and unrelated code merges are stopped pending correction.
Work toward v0.23.0 financial-statement display (#897): save ERPNext's standard Trial Balance,
Profit and Loss, Balance Sheet and mapped-project P&L responses, including current/prior periods,
and display the saved copy. The owner changed the source on 2026-10-18 (OD-FS-023); independent
PMO-side calculation (#1109) is parked after v0.23.0 with its branches, worktrees and capture tooling retained.
**Owner acceptance disposition (2026-10-19, 17:00 WIB):** the rehearsal's ordinary Finance reads
and saved-report provenance validation establish the data path. A private-tooling failure prevented
the local screen proof. The owner moved that remaining screen check to Claude after production's
first statement backfill (approximately one hour), without changing data-correctness requirements.
Rehearsal retries are stopped; this screen check does not block dev merges or the dev-to-main PR.
Production actions still require separate explicit owner approval.

The period picker is on dev in PR #1119 (`f95dbfd8`), with verify, pgTAP and integration green.
The reusable statement metadata readers merged in PR #1122 (`cbc05518`): all four unit shards,
verify and pgTAP passed (11,108 unit tests; 6,318 database checks). The native report reader merged
in PR #1124 (`59581270`), with verify, pgTAP and integration green (11,129 unit tests, 6,318 database
checks, 337 browser checks and 12 served-function checks). Two existing timing warnings remain tracked
in #1106; there were no timing failures. Native report collection, atomic publication and scoped reads
(#1110) merged to dev in PR #1126 (`148aa79e`): all four unit shards, pgTAP and verify passed at the
final revision. Closing integration passed 337 browser and 12 served-function checks on identical
runtime trees; four timing warnings are tracked in #1106, with no timing failures and all 67 skips
justified. Exact-tip cleanup was verified. Statement views (#1111) merged to dev in PR #1146
(`19a0f7f2`): all four unit shards, pgTAP and verify passed; closing integration passed 381 browser
and 12 served-function checks, with 67 justified skips and zero timing failures. Three warning-only
journeys remain tracked in #1106. Exact-tip cleanup was independently verified. Reconstructed-company
acceptance (#1112/#1114) remains open; merged views do not by themselves complete that live journey.
The shared project money position (#1081) merged to dev in PR #1128 (`3c675462`): all four unit
shards, verify and pgTAP passed; the closing integration passed 337 browser and 12 served-function
checks, with 67 justified skips and zero timing warnings/failures. Exact-tip cleanup was verified.
Invoice presence in management packs (#1083) merged to dev in PR #1130 (`eafbfc6f`): all four
unit shards, verify and pgTAP passed; closing integration passed 337 browser and 12 served-function
checks, with 67 justified skips and zero timing warnings/failures. Exact-tip cleanup was verified.
Finance and Executive actuals alignment (#1089) merged to dev in PR #1147 (`bdc2c27d`): all four
unit shards, verify and pgTAP passed; closing integration passed 358 browser and 12 served-function
checks, with 67 justified skips and zero timing warnings/failures. Exact-tip cleanup was independently
verified.
Business-first record history (#1137 / S-23) merged to dev in PR #1138 (`bc70432c`): all four
unit shards, verify and pgTAP passed. Existing history assertions and timeouts are retained;
rendered phone/desktop checks cover both languages and themes. Exact-tip cleanup was verified.
Phone pipeline recognition (#1139 / S-24) merged to dev in PR #1140 (`e2381ccd`): all four
unit shards, verify and pgTAP passed. Existing assertions/timeouts and canonical activation are retained;
rendered phone/desktop checks cover both languages and themes. Exact-tip cleanup was verified.
The route-metadata tail was verified with the statement-host integration: the page and route already
share the same Sales Pipeline title key, so the approved no-edit exception applied. #1139 is closed.
Project-to-invoice entry (#1136 / S-15) merged to dev in PR #1142 (`f2279421`): all four unit
shards, verify and pgTAP passed. The real local journey retained its saved project, customer, work-order
and currency checks; rendered phone/desktop checks cover both languages and themes. Exact-tip cleanup
was verified.
Accounting setup selection (#1143 / S-11) merged to dev in PR #1150 (`8808d927`): all four unit
shards, verify and pgTAP passed; existing save operations and permissions are retained. Invoice draft
review (#1144 / S-16) merged in PR #1151 (`c0baddb0`) with the same fast CI gates green; source-currency
amounts, unavailable tax facts and retry payloads are covered. Both slices completed review and rendered
phone/desktop checks in both languages and themes; exact-tip cleanup was independently verified.
Tax disclosure (#1158 / S-39) merged in PR #1162 (`19307e3d`): all four unit shards,
verify and pgTAP passed; the review, rendered checks and final 3,739-test changed-import run passed.
Exact-tip cleanup was independently verified.
Receipt entry (#1131 / S-27) merged in PR #1141 (`292f69f2`): all four unit shards, pgTAP
and verify passed; closing integration passed 381 browser and 12 served-function checks, with
67 justified skips and zero timing warnings/failures. Reference search (#1159 / S-40) merged in
PR #1163 (`29979214`) with all four unit shards, pgTAP and verify green, plus its persisted local
Finance journey, mutation/rollback checks and rendered checks. Both exact-tip cleanups were
independently verified; full browser integration for S-40 stays with the history lane-closing PR.
Purchasing stages and daily actions (#1127 / S-19) merged in PR #1165 (`b8757832`): all four
unit shards, pgTAP and verify passed. The final changed-import run passed 1,805 tests; the real
local import journey retained its saved-record and source-value checks. Exact-tip cleanup was
independently verified; full browser integration remains with the purchasing lane-closing PR.
Receipt-first expense capture (#1161 / S-29) merged to dev in PR #1168 (`39dc2953`): final
fast CI passed and closing integration passed 384 browser and 12 served-function checks. The
font-wait correction and current dev were included; its worktree was cleaned. The tax disclosure
contrast/header fix merged in PR #1169 (`ee28bae6`) after its 383-browser-check run passed.
The lock ownership-record fix (#1148) merged to dev in PR #1171 (`ec877187`): all four unit
shards, verify and pgTAP passed, as did four focused process tests. Exact-tip cleanup was
independently verified. CI registration and the pinned browser runtime (#1170/#1174) merged in
PR #1176 (`0c299358`), with all fast checks green and all four process tests executed in verify.
Task-list review (#1160 / S-21) merged in PR #1177 (`00e067cf`), with all fast checks green,
the real persisted local journey passed, and the final 955-test changed-import run passed.
Changed-line coverage specificity (#1125) merged in PR #1178 (`519c22d7`): all fast checks and
28 focused tests passed; the original broad-hit implementation fails the regression controls.
All three exact-tip cleanups were verified. The earlier red dev run and its evidence remain
recorded under #1182; the corrected full dev run passed as recorded above.
Customer collections (#1172 / S-36) merged in PR #1181 (`31294cff`): all six fast checks passed
at its final revision (run 39188574333; 6,733 pgTAP checks and 97.2% changed-line coverage).
Its closing browser run 39188593141 passed 386 cases and 12 served-function checks, with zero
timing warnings or failures. The final 4,338-test changed-import run and real Finance journey
also passed. Exact-tip and changed-file adoption cleanup was verified.
The UIP-005 timing split (#1106) merged in PR #1184 (`48a3a62b`), with all six fast checks green.
All 23 local cases passed; the slowest took 19.2 seconds. Assertions and timeouts are retained;
the complete dev timing proof above closes #1106. Verified publication-worktree cleanup is complete.
S-35's read-only company view is open against dev in PR #1187 (`15782db2`), including
the task-list recovery without changing its thirteen reviewed source files. The accepted project-cost
and billed-work margin helpers are integrated; review, the 4,477-test changed-import gate,
95.4% changed-line coverage and eight final geometry/accessibility cases passed. Refreshed fast
CI passed all six checks (39212911722). The first refreshed browser run failed during database
restart before any browser case; the evidence is retained in #1196. The new logged closing run
39215200546 passed all 407 browser cases, but its timing gate failed on the S-21 persisted-link
case (25.632s against the unchanged 25.5s budget). The owner approved a further timed continuation
split retaining the same Admin journey, page, assertions and 30s limits. This slice is not yet merged.
Both whole-release reviews are complete against dev `f083b634`; their bounded corrections are
tracked in #1203 and will share one corrective PR and delta review. Rehearsal acceptance and
production capacity evidence remain separate open gates.
Reviewed ERP project matching (#1135 / S-09) remains in signed v0.23.0 scope. Its built branch
is preserved; current-base integration, owning local acceptance, rendered checks and publication
remain open. Claude has been asked to take the finishing lane; no scope deferral is approved.
Full browser integration for accounting setup and invoice draft review remains with the
billing/purchasing lane-closing PRs. Employee identity
review (#1149 / S-30) merged in PR #1152 (`58e0e5d6`): all four unit shards, verify and pgTAP passed;
exact candidate IDs and cache refresh are covered, with rendered phone/desktop checks in both languages
and themes. Exact-tip cleanup was independently verified. Continue statement views and rehearsal
acceptance, money and parallel UX slices.

**Test hygiene (#1071 / PR #1104) is merged to dev** at `915dadfb`.
Verify and pgTAP passed; final-revision integration passed 337 browser cases, the justified-skip audit,
and 12 served-function smoke cases. The timing audit reported zero warnings or failures. Assertions
and existing timeouts are preserved; UIP-005 stayed below 44 seconds in that CI run. Merge ancestry,
exact branch tips and clean-worktree cleanup were verified. The first local prerequisite (#1101)
merged to dev in PR #1115 at `8102452a`, with full verification and pgTAP green; verified cleanup is
complete. The second local prerequisite (#1102) merged in PR #1116 at `673822c2`, with full verification and pgTAP green; verified cleanup is complete. These changes are for dev only. Earlier timing observations remain tracked in #1106; related follow-ups in #1107/#1108.

**Live (owner yes, 2026-10-17):** release **v0.22.0**. `production` == `main` == `c7311780` (tag `v0.22.0`); hosted
DB at **0309**; all 25 edge functions stamped `440d4846` (the release merge; the version commit changes only version
files). After-push probes (Director-run): `second-org-smoke` 20/0 · `second-org-roles-smoke` 81/0 · `isolation-probe`
255 checks / 0 leaks / 0 errors (200 skips: the write checks need a disposable tenant A). The version PR (#1098) merged
with `--admin` by owner decision: its only failure was UIP-005 exceeding its 120 s budget. The theme split
merged to `dev` in #1099 on 2026-10-17; its assertions and 120 s timeout are unchanged (local cases: 19–37 s).

**Previous release (2026-10-16):** release **v0.21.0** — `production` == `main` == `6bc41616` (tag `v0.21.0`);
hosted DB at **0293**; all edge functions stamped `6bc41616`. After-push probes (now Director-run): anon-executable
definers = the 4 RLS helpers · `second-org-smoke` 20/0 · `second-org-roles-smoke` 81/0 · `isolation-probe`
248 checks / 0 leaks (194 skips need a disposable tenant A).

**What v0.21.0 carries (over v0.20.0):** ERPNext v16 budget push — one Budget per account, revisions amend only the
changed accounts (#1033/#1040, 0293, ADR-0087; rehearsal-proven on v16.33) · M365 document linking phase 1 (#1037,
0292) · the erpnext-sweep cron-tick fix that shipped as the untagged v0.20.1 hotfix (#1038).

**RIS (2026-10-16):** 2026 books loaded into its ERPNext and adopted into PMO; all 25 ERP projects linked to their PMO
projects; every RIS sales invoice carries its project; ledger mirror current. Budget activation is now possible on v16.
Follow-ups: #1043 (bulk sync linking — fewer clicks), #1044 (project page shows system internals).

**What v0.20.0 carries (over v0.19.0):** project finances — ERPNext invoices adopted onto their project, Finance/Admin
assign the rest, one finance view (#1008/#1028, 0290) · JISDOR exchange-rate table + rupiah equivalents (#1012/#1026,
0291) · the Material Request sweep stops requesting a field v16 lacks (#1034) · e2e repairs (#1031, #1036) · CI
integration timeout 30 → 45 min (#1032).

**ERPNext v16 (DD-OPS-12):** budget push support shipped in v0.21.0 (#1033/#1040), using one Budget per
account. The owner budget-activation action remains listed below; the former implementation blocker is resolved.

**What v0.19.0 carries (over v0.18.0):** import rows say why they failed (#996) · one read-only path for production
queries (#1003) · an ERPNext Customer/Supplier rename reaches PMO (#1005) · sweep failures recorded and alerted
(#1006, 0285) · Executive at-risk count matches the Projects list (#1009, 0286, DD-RISK-1) · invoice record-page
follow-ups (#1010) · row-actions shadow only when content scrolls under it (#1013) · phases: one visible noun, form
guidance (#1015, DD-VOCAB-1) · M365 admin-consent URL carries the required scope (#1019) · Bahasa on the dashboards,
approvals tile and sales-invoice noun (#1021, UXS-006 A1) · tax evidence carries recognizable invoice and project
labels (#1022 + #1024, 0289, UXS-031).

**RIS:** seeded on prod 2026-10-14 (owner "go") — starting data loaded through `pmo load` (projects, contract
values, stages, draft budgets) after its parties were created in ERPNext and synced in. Remaining is in-app
operator work (outcomes, budget account map, budget activation by a second person, ERPNext project links).

**What v0.22.0 carries (over v0.21.0):**
- UX waves 1–2 (slices S-01…S-38 merged, #1061–#1092).
- Sole-operator budget activation (#1052).
- Financial statements B1 data foundation (#897 series).
- Release-review fixes #1088, #1090 and #1091. The last is the one-Actual rule: ERP ledger for orgs with an active
  ERPNext binding (`org_reads_erp_ledger()`, 0307), committed POs otherwise. Completeness and at-risk are one
  predicate (`isActualComplete` / `isMoneyAtRisk` in `src/lib/projectFinances.ts`), and currencies never mix.
- Migrations 0294–0299, 0301, 0307, 0309. **Dev now includes 0310–0315; production remains at 0309.**

**Queue after v0.22.0 is live (owner 2026-10-16/17), in order:**
1. **#1071 test hygiene — complete on dev** (PR #1104; owner priority 2026-10-17). It includes keeping long e2e journeys well inside
   their time budget and running the integration lane on wave-closing PRs. UIP-005's theme split is merged (#1099).
2. **Security hardening held locally — both source changes merged to dev** (#1101 / PR #1115;
   #1102 / PR #1116). Detail stays in `docs/private/` (public repo). Production deployment remains separately gated.
3. **#1074 statements B1b — merged to dev** at `301d433a`: migrations 0312–0314, source compatibility
   reviewed and local final gates passed. Final-revision CI passed 10,926 unit tests and 6,291 database
   assertions; integration passed 337 browser and 12 served checks. All 67 skips were explained; zero
   timing failures, three warnings tracked in #1106. Exact-tip/merge ancestry and clean-worktree cleanup verified.
4. **Complete v0.23.0 financial-statement display (#897)** on dev: native standard-report fetch,
   bounded resumable sweep capture and atomic publication/read (#1110), company/project views (#1111),
   and executed display acceptance (#1112). ERPNext supplies every financial value; PMO preserves
   the saved output. Independent aggregation (#1109), its native calculation matrix and any derived
   unassigned remainder are parked after v0.23.0. The period picker merged to dev in PR #1119 at
   `f95dbfd8`: 10,977 unit tests, 6,318 database assertions, 337 browser cases and 12 served checks passed;
   the timing audit had zero warnings/failures and all 67 skips were justified. Metadata, publication,
   reads and UI states are being reused; their local checkpoints are not complete release acceptance.
   **Plan corrections (owner 2026-10-18):** refresh only the current and previous period every sweep, and an
   older period only when a ledger change affects it, including later historical Trial Balance/Balance Sheet
   opening or accumulated balances after a backdated entry (a full pass is 2,688 report calls);
   #1068's pre-publication items are decided for the display path inside v0.23.0, not left to triage.
   **v0.23.0 scope also includes (owner 2026-10-18):** the money-tile follow-ups #1081, #1089, #1083 and UX waves
   3–4 (S-09, S-11, S-15, S-16, S-19, S-21, S-23, S-24, S-27, S-29, S-30, S-35, S-36, S-39, S-40). Statements stay
   the critical path; these fill spare lanes. S-35 (company position) builds on the statement views; S-27 is a
   money-path slice (Director-dispatched).
   **Release steps for v0.23.0 (each still owner-gated):** Sol and Claude Opus whole-release security reviews → PR `dev`→`main` with
   integration → production deploy back to front (DB → edge functions → frontend; it also carries #1101/#1102)
   → after-push probes, including isolation-probe entries for the new statement tables.
5. **Correctness follow-ups (#1073) merged to dev** in PR #1118 at `595afaa1`. Final verification and
   pgTAP passed; full integration passed 337 browser and 12 served checks. All 67 skips were justified;
   timing reported zero warnings or failures. Exact-tip cleanup was verified.
   **Release-review follow-ups #1081, #1089, #1083 moved into v0.23.0** (see item 4).
6. **Shipped-issue verification completed (2026-10-18).** Closed #1050 (PR #1052), #1033 (PR #1040),
   #1045 (PRs #1082/#1091), and #1048 (PR #1049) after checking shipped behavior, owning tests and merge ancestry.
   #1044 remains open for the broader cross-record-page acceptance.
7. **UX waves 3–4 moved into v0.23.0** (see item 4; slices in `docs/ux/2026-10-16-fix-backlog.md`).
8. **Triage**: #1069, #1070, #1072 (#1068 moved into v0.23.0).

Final owner cadence decision (2026-10-19 15:45/16:15 WIB; bounded release-review refinement in PR #1212): Keep the five-minute cron trigger. The whole ERPNext sweep runs during UTC minutes 0–4. Between those windows, a statement-eligible binding without a matching first publication may keep five-minute progress for up to six hours after activation, or while its matching native report batch has been open for less than six hours. Match the existing collector eligibility and the current company, binding identity, activation instant, version and project map. A future activation timestamp does not extend either window. Older connections start collection on an ordinary hourly attempt; once that attempt opens a validated batch, its bounded five-minute continuation can finish the initial catalogue (normally about one hour after collection starts). Expired or unconfirmed batch windows follow the hourly cadence. Other ticks make no ERP calls or domain writes. Immediate dispatch and ClickUp cadence remain unchanged; keep the existing seven-second stage and five-second request bounds. No schedule migration or statement-only gate applies. The handler gate belongs in the release fix bundle (OD-ERP-023).

**Final release-gate override (owner, 2026-10-19 17:08 WIB; v0.23.0 only):** merge the
corrective PR #1209 after its already-running browser gate passes. The remaining #1187, #1208 and
#1212 require all six fast checks; #1208 also requires its local served acceptance proof and #1212
its final review correction. Do not dispatch further per-PR or dev browser runs for these slices.
After the last merge, open the dev-to-main release PR: its automatic integration job is the one
combined browser gate. Main merge and production remain owner-gated.

### v0.24.0 queue — RIS go-live polish and engineering health (owner, 2026-10-19)

Start in parallel with fresh workers and separate worktrees. Keep this scope separate from
v0.23.0; S-36, S-35, rehearsal and both release reviews retain priority on shared capacity.
Write a spec and plan before building any item that lacks them. Route owner decisions to Claude.

Current branches: account-refresh feedback (#1145) is reviewed and all fast CI is green in draft PR #1179;
its dev merge stays held. Durable browser-dispatch reservations (#1133) merged in
PR #1190 (`8089acff`), and browser inventory/reporter adapters (#1188) merged in
PR #1192 (`f083b634`), both with all six fast checks green and verified cleanup.
The remaining sharding implementation is checkpointed for release-review capacity; runner fanout
remains a separate capacity decision. The static locale guard (#1069) is reviewed with all fast
checks green in draft PR #1195; its dev merge stays held. Dispatch classification (#1103) merged in PR #1180 (`a684e81e`),
with all six fast checks green and the private adapter adopted. Verified cleanup (#1113) merged
in PR #1185 (`c13d2e9d`), with all six fast checks green, nine driver tests covering 43 failure
boundaries, verified worktree cleanup and private wrapper adoption. Timing headroom (#1106) is
closed on the complete dev timing proof above; the editor observation (#1108) remains in diagnosis.
Any resulting editor product change stays held with the other v0.24.0 app changes.
The approval-tile and sales-invoice Bahasa item (#1011) is closed as already shipped in
PR #1021 (`4e3ed641`), included in v0.22.0; its translated visible/help labels and shared noun
are covered by the shipped-catalogue tests.

**May merge to dev now — test/CI-only engineering health:** browser-test sharding across runners (#1188);
#1133, #1125, #1106, #1107, #1108, #1170, #1113 and #1103. Keep the serial browser lane serial.
Required checks `verify` and `integration` must still cover every test, and a failed shard must
fail its required check. No silent skips or weaker test oracles. The pinned Deno 2.7.11 browser-job
prerequisite (#1174) and lock-wrapper process tests in verify (#1170) are approved. The Director
now owns `.github/workflows/ci.yml`; its previous reservation ended after #1121 merged.
New test-only follow-ups: #1210 preserves project context settings in shared browser journeys;
#1211 qualifies optional first-line representations in expense capture without changing its contract.

**Build/review/CI now; hold app changes on their branches:** #1043, #1044, #1030, #1011, #1018,
#1012, #1008, #1072, #1069, #1070, #1145, #1153, #1154, #1155, #1156, #1157, #1164, #1166 and
#1129 and #1213 (connection-setup qualification). Merge these to dev only after the v0.23.0
dev-to-main PR has merged. The 17:08 release-gate direction authorizes opening the release PR
after the remaining slices land; merging main and production remain separately owner-gated.

**Immediately after v0.23.0 ships:** #1134 restores the one-browser-run cap agreed with MOS.
Until then, the existing v0.23.0-only two-run allowance and two-heavy-local-run limit remain.

**Owner actions after v0.22.0:**
- Activate the Kajian budget (sole-operator path).
- Answer: should the accountant list be in Indonesian?
- Answer: how should an out-of-scope invoice (#1046) count against remaining-to-invoice?

**Parallel delivery (owner, 2026-10-18):** statements remain the critical path. Three additional UX
lanes cover billing/collections, purchasing/tax/integration setup, and history/phone/capture/employee.
S-27 remains Director-dispatched; S-35 follows the statement views. Slice PRs use the normal four
unit shards, pgTAP and verify. Browser integration runs on lane-closing PRs or completed statement/money
pieces; up to two may run together through the logged wrapper. Keep at most two heavy local runs.
Translation edits rebase immediately before their PR (#1070).
After every 2–3 slice merges, also run browser integration on `dev` itself; a red dev run stops new
merges until fixed (owner, 2026-10-19). Use a fresh worker with a full brief for each new task.

**Owner decisions for v0.23.0 (2026-10-18):**
- Native report access confirmed. Remove System Settings dependency; do not require System Manager.
  Currency/report metadata supplies display precision; native amounts remain untouched (#1068).
- Rehearsal (#1114): separate site on the existing local ERPNext v16 stack using locally held input
  files. No new infrastructure or off-device production data transfer.
- Both Sol and Claude Opus whole-release security reviews before any dev-to-main PR. Notify Claude
  when the release candidate is ready on dev; main and production remain unauthorized.
- Size serial sweep segments/cadence from measured per-call cost with capacity headroom.

**Next (build queue):** the UX Discover complete-closure follow-up queue (§4 of the local-only synthesis; filed:
#986 #991 #994) · #998 (sweep errors are invisible — record them durably and alert on a stalled cursor) · #980
request-review handoff (**needs a spec**) · #981 zero-credit help (**blocked on an owner fact**). Larger programs,
not started: roles & permissions (#902) and month-end close without an ERP (#894).

**Owner-held:** #806 redesign grill · ERPNext print setup before RIS uses the invoice PDF (checklist on #912) ·
demo-login panel off the prod URL · RIS Microsoft sign-in (Option B registration) · a disposable tenant A for the
isolation probe's write checks.

**How work runs right now:** the owner talks to ONE session, the Director, which is also the orchestrator (from
2026-10-17, for a few days, Sol, via the local-only handoff in `docs/private/orchestration/HANDOFF.md`). Builds,
fixes use native Codex Luna xhigh lanes in isolated worktrees (owner override, 2026-10-18); specs/plans
and whole-wave reviews use another Sol. Per-part spec/quality/security reviews stay on pi GLM — one
review, one fix round, then Director verification. The Director lands reviewed work to dev only. **Watch the release PR's `integration` lane after every merge to `dev`**, including the
**serial** lane: a red chromium lane stops the run before the serial lane, so serial breakage surfaces one release
run later (2026-10-13: run the full serial lane locally once chromium is green). Re-running a failed CI run needs
the owner's OK and goes through `scripts/ci-e2e.sh --owner-ok`; that dispatch is not attached to the PR's checks, so
a release PR then merges with `--admin` (note it on the PR). Production reads: `scripts/prod-read.sh` only (owner
allow-list). The Mac is shared with the MOS project: at most 2 heavy lanes per project, kill only your own PIDs.
Production deploys: `docs/environments.md` § *Prod deploy of the edge functions*.

### Deployment state — ⛔ DO NOT READ THE NUMBERS BELOW AS CURRENT. RUN THE COMMANDS.

**Every SHA, tag and migration number in this file is a snapshot that starts rotting the moment it
is written.** This paragraph has been wrong at least twice: it claimed `production = cd368302 =
v0.9.0` long after `production` had moved to `868ab117`, and a Director memory asserted the cloud DB
was at `0166` when it was at `0186`. **A stale state fact is worse than no state fact**, because it
reads like knowledge and nobody re-derives it.

**The four commands that ARE the answer** — run them, do not quote this block:

```bash
git fetch -q origin && for b in production main dev; do \
  printf '%-11s %s %s\n' "$b" "$(git rev-parse --short origin/$b)" "$(git log -1 --format=%cs origin/$b)"; done
git rev-list --count origin/production..origin/main   # what is on main and NOT deployed
git rev-list --count origin/main..origin/dev          # what is on dev and NOT promoted
scripts/prod-read.sh -c "select max(version) from supabase_migrations.schema_migrations"   # the CLOUD DB's real migration level
```

⚑ **`main` → `production` needs an EXPLICIT, per-instance owner instruction naming production**
(CLAUDE.md). It is never implied by a promote to `main`, a stated plan, or a prior approval.
**M365 program (status in the §M365 table below, nowhere else):** the three-step model (#428) is on `main` and deployed; the live use-leg waits on RIS's tenant (#598).

**⚑ Route map (2026-08-18): the product's destination is now charted.** GitHub #459 — *PMO as a
product: the route from RIS to a reseller-fed SaaS* — holds the destination, three milestones
(first client live · standalone SaaS · reseller-fed) and the decisions from a full grill. Child maps:
#450 (milestone 1) · #439 (milestone 2). It revised the RIS-parity sequence and added first-class tasks and a meeting module in front of go-live — **all shipped and live as of v0.10.0** (see *Current state* at the top). Read the map for *why*; this file stays the live status doc.

**⛔ OWNER DECISIONS STILL OPEN** *(per the public-repo rule in CLAUDE.md, open items are neutral
stubs here; full detail is held privately by the Director and restored to this doc when each ships)*
1. **Procurement receipt workflow width** — product decision on whether receipt recording needs a
   second attestation step. A deliberate, test-pinned contract today, not a defect.
2. **`incoming_payments` mirror-integrity slice** — a follow-up hardening slice with its own caller
   survey, or accept-and-file. Deliberately excluded from the SoD class (different class).
3. **Analytics opt-out durability** — product decision on how durable the consent promise must be
   across browser-storage eviction.
4. **Agent harness research** (vendor vs build, section below) — owner-requested 2026-07-28, not started.

**⚑ Two operational traps found during the promote, both still live:**
- **Retry-hostile fixtures.** `AC-816` / `AC-911` / `AC-CONFIRM-001` walk a **one-shot fixture
  forward** (Draft→Paid). A retry therefore starts from the *consumed* state and can never pass, so on
  a loaded runner one slow first attempt becomes three reds with no recovery. `retries: 2` does not
  help. Fix is fixture restore in `afterEach`, or `retries: 0` on those files.
- **Docs-only pushes starve the promote.** They go direct to `dev` with no PR, and each one retriggers
  the promote PR's ~10-minute `integration` lane. #412 was retriggered **three times** this way and
  merged two heads past the one first reported green. Nothing broke, but a promote can be starved
  indefinitely.
---

### ⚑ THE TRACKER IS THE BACKLOG — this file explains, it does not hold work

**Every actionable item here carries its issue number in its heading.** If you add work to this file
without an issue, it becomes invisible: a frontier query cannot see prose, and nobody greps a
1,700-line document for what to do next.

⛔ **This is not a style preference — it hid two OWNER questions for a month.** "Was dropping
bulk-approve deliberate?" (2026-07-27) and "the approvals queue and the authority disagree"
(2026-07-29) sat in this file as `### OPEN QUESTION (owner)` headings. The wayfinder frontier keys on
the **resolver label**, so neither existed as far as any session could tell. They are now
[#557](https://github.com/ariefsaid/PMO/issues/557) and
[#558](https://github.com/ariefsaid/PMO/issues/558), parked on map #450 with the three fields a park
requires (resolver label · `Map: #<n>` first line · native sub-issue link).

**So:** decision or question ⇒ a wayfinder ticket on the right map. Buildable work ⇒ an ordinary
issue. This file keeps the *reasoning* — why a thing is shaped the way it is, and what was already
tried — which is the part an issue title cannot carry.

---

### ⚑ AGENT re-query-loop regression — ✅ MERGED (#410), ON `main`, and DEPLOYED 2026-09-07 (all edge fns at `59f91bbf`)

**Symptom (found in prod agent transcripts):** "Which of my projects are behind schedule?" answered
cleanly on Jul 8 (`run f4b8609d`), but on Jul 16 (`run ebe98163`) it dumped raw tables into the chat,
re-queried data it already had 8×, hit `MAX_TOOL_ROUNDS`, and returned **no answer** ("reached step
limit"). Spec: [`docs/specs/agent-requery-loop-regression.spec.md`](specs/agent-requery-loop-regression.spec.md).

**Root cause:** PR #293 (Jul 10) token-budget compaction. Its marker told the weak `deepseek-v4-flash`
*"Re-run the tool if you still need this data"* — and the 24k trigger fired MID-TURN, compacting the very
rows needed to synthesize. The model obeyed, re-queried, and exhausted its step budget.

**Fix (built, verified — `npm run verify` green, agent-chat + _shared Deno tests green, boot-smoke OK):**
1. Compaction marker no longer invites re-run — states "already retrieved, do NOT call again", carries
   tool name + rowCount (`_shared/transcriptCompaction.ts`). `triggerChars` 24k→80k, `recentMessages`
   6→12 so a single analytical turn stays intact (env-tunable via `AGENT_COMPACTION_*`).
2. Forced tools-disabled synthesis round on non-malformed step-cap exhaustion — guarantees a final
   answer, never a bare dead-end (`agent-chat/handler.ts`; AC-RQL-010). Malformed exhaustion unchanged.
3. `as:"table"` prompt-steered to final-presentation only, not intermediate reads (`prompt.ts`) —
   **eval-gated per ADR-0052, NOT unit text-presence** (still owed: run the eval).
**Owner action owed:** review + approve PR to `dev`; deploy is agent-surface + owner-gated. Run the
ADR-0052 eval for AC-RQL-020/021 (prompt-steer effect on the live model) before trusting fix #3.

### ⚑ RESEARCH-FIRST — agent harness: vendor vs build (owner-requested 2026-07-28, NOT yet spec'd)

The re-query fix exposed how much agent-loop plumbing we hand-roll. Web-checked: only ~300–400 of the
~4,600 `agent-chat` lines are commodity (tool loop, SSE stream, model-client port); the rest is our moat
(RLS deputy reads, SoD approvals, typed widgets, credits, tenancy, audit) that **no framework provides**.
**Owner steer:** lock-in-averse — do NOT default to Vercel AI SDK; evaluate **LangChain/LangGraph and
the `pi` substrate as the harness**, with battery inclusion (guardrails, evals). Since the commodity core
is small, "build the missing bits as our own features" is on the table too. **Research FIRST (vendor vs
build, lock-in, Deno/Supabase-Edge fit, guardrails libs, migration cost) BEFORE writing a spec.** Keep
this fully decoupled from the re-query fix above (that ships on its own). No ADR yet — research → recommend → owner picks.

---

### ✅ Shipped programs — moved to history
P3a Sales/AR write-through · H4 grants hardening · ClickUp integration + integration enablement ·
the 3 audit HIGHs. All merged to `dev` and promoted; full detail in
[`docs/history.md`](history.md). Do not re-plan these — read history if you need the why.

### ⚑⚑ BACKLOG STALENESS — the 2026-07-23 audit, and the 2026-08-24 sweep that acted on it

> **2026-08-24: the sweep this section asked for was finally DONE.** Nine superseded status blocks —
> including two titled *"CURRENT STATUS — read first"* and *"RESUME HERE"* that asserted a
> `dev == main` six weeks out of date — were moved to `docs/history.md` § Archived status blocks. An
> agent reading this file top-down used to meet the stalest claim first.
>
> ⚑ **A staleness WARNING is not a fix.** This marker sat here for a month while the entries it
> warned about stayed in place and kept being read. If you find yourself adding a note that says
> "check before trusting", move or correct the thing instead.

A read-only agent verified 24 long-running entries **against `origin/dev` by CONTENT** (never by branch
name — that is exactly how these rotted). **6 entries name branches that no longer exist while their work
is already on `dev`.** Where an older entry below conflicts with this block, **this block wins.**

⚑ **This audit is dated 2026-07-23. Three programs have shipped to `main` since** (observability,
workflow remediation, the SoD class — see CURRENT FOCUS). It is still the authority over anything
*older* than it, but the CURRENT FOCUS block is the authority over it. **Re-verify by content before
acting on any entry here, exactly as this audit itself did** — that is the whole lesson.

**✅ ALREADY DONE — do not rebuild (older text says otherwise):**
- **ClickUp live smoke + `CLICKUP_API_BASE_URL` seam** — `scripts/clickup-live-smoke.{ts,sh}`; seam at
  `clickup-live-smoke.ts:19` + `adapter-dispatch/index.ts:170`; ran 2026-07-17
  (`docs/spikes/2026-07-17-clickup-live-smoke.md`). *(Also stale in `docs/plans/2026-07-10-clickup-adapter.md:740`.)*
- **agent-chat rate-limit** — mig `0091`, `_shared/requestRateGuard.ts`, wired `agent-chat/index.ts:124`.
- **S-curve today-position deterministic test** — `sCurve.test.ts:126` (`AC-SC-AXIS-002`), fixed `asOf`.
- **OpenRouter fallback chain** — `_shared/openRouterModelClient.ts:57-76`. ⚑ It is a **provider** chain
  (which host serves one model), NOT a model chain — if a model fallback was wanted, that is still owed.
- **Bulk-import idempotency** — migs `0072`/`0073`, `procurementImportSkip.ts`, pgTAP `0129`/`0130`.
- **PostHog dashboards** — `scripts/posthog/provision-dashboards.mjs` (PR #303).
- **H4 grants** (migs `0104`/`0105`) · **#14 supply-chain/CI** (21 `deno.lock`, 18 SHA-pinned actions,
  `--frozen` gate `ci.yml:132`, PR→dev pgTAP `ci.yml:183`). Only `release-please.yml:17/34` stays unpinned.
- **`procurement_items` INSERT** — a CLOSED binding ruling (`OD-ENA-ITEMS-INSERT`), never owed work.

**⚠️ STALE BRANCH CLAIMS — branch GONE from the remote, work IS on `dev`:**
`feat/ops-admin` (⚑ `org_features` is mig **`0070`**, not `0068` as the entry says) · `harden/supply-chain-ci` ·
`feat/clickup-adapter-p1` · `chore/test-infra-parallelism` · `codex/agent-attachments-track-a` (its
"REFRESH draft PR #239" instruction points at a long-resolved PR) · `feat/task-model-fields` (exists but
BEHIND `dev`, content identical).

**🔴 GENUINELY STILL OWED (verified absent, with the search that proved it):**
- ~~**`error_events` coverage** — only 4 of 22 edge fns produce events~~ ✅ **CLOSED #402/#403 for
  the wiring gap; FR-OBS-001 is still PARTIAL, see below** — **22/22** functions now route through
  the `serveWithErrorReporting` choke point (ADR-0066), enforced by
  `scripts/check-edge-fn-error-reporting.mjs`, and a failed insert now reaches PostHog rather than
  dying in a function log (#403). 90-day retention purge with heartbeat proof-of-run.
  🔴 **Reporting is NOT universal — the choke point only catches THROWN errors.** A deliberately-caught
  failure that `return`s an error response (e.g. `clickup-sweep`'s `MISCONFIGURED`/
  `OWNERSHIP_READ_FAILED` 500s, and its per-org `catch` that logs then returns HTTP 200 `{ok:true}`;
  `erpnext-sweep`'s `MISCONFIGURED`) produces **zero** `error_events` and zero PostHog `$exception`.
  Only 1 non-`_shared` call site (`agent-chat`) calls `reportEdgeError` directly. This is the largest
  remaining blind spot — larger than the three already named in ADR-0066 — and is not yet closed;
  wiring `reportEdgeError` into handled-error return paths is a new deferred item (see CURRENT FOCUS).
  ⚑ **Also still open:** FR-OBS-003 — the 79 free-text `console.error` calls are NOT yet an enum.
  Error *coding* is not done. All four blind spots (streaming, module-init, missing `Deno`, and
  handled-and-returned errors) are documented in the module header and ADR-0066 — read them before
  trusting the net.
- ~~**PostHog consent-gate**~~ ✅ **CLOSED #398** — disclose + in-app opt-out + `respect_dnt`, no banner
  (OD-OBS-2). ⚑ Two non-obvious defects were found and fixed: logging out wiped PostHog's consent key
  and silently resumed capture, and DNT users still hit the remote-config endpoint because only
  `capture` was gated, not `init`. ⚑ **Open owner question** on opt-out durability across
  storage eviction — see OWNER DECISIONS at the head (detail held privately).
- ~~**Two analytics tiles can never render data**~~ ✅ **CLOSED #399** — `save_failed` now fires from
  `classifyMutationError` (~161 call sites, the single point where "the user was shown an error" is
  knowable) rather than the inert `useEntityForm` path; `permission_denied_seen` and its tile removed.
  `scripts/check-dashboard-tiles.mjs` now fails CI on any tile whose event has no call site.
  ⚑ `module`/`operation` are still CONSTANTS until callers are threaded — do not break down on them.
- ~~**Raw NUL bytes in 3 source files make them invisible to `grep`**~~ ✅ **CLOSED #394** — all three
  replaced with the `\u0000` escape, plus `scripts/check-nul-bytes.sh` wired into `verify` + 3 CI jobs
  (0.44s, after a review cut it from 57s). ⚑ The gate initially reported **green over an empty file
  list** — a gate that can scan nothing is worse than none; now guarded and self-tested.
  ⚑ **Authoring hazard remains real:** writing that escape *through an editing tool* can emit a real
  NUL. It happened 4× in one session — to me twice, to an implementer, and to the harness. The CI
  gate is what makes the class self-detecting; `file docs/backlog.md` should say "text", not "data".
- **interactive-create idempotency** — idempotency exists ONLY on the bulk-import path (`0072`).
- ~~**telegram-notify dup alerts**~~ ✅ **CLOSED #400** — write-ahead `alert_send_log`. ⚑ The root cause was
  deeper than "the stamp result is discarded": the cooldown derived from `error_events.notified_at`, the
  very column the failing stamp writes, so a failure erased the evidence that would have suppressed the
  resend. The first fix then traded spam for silent LOSS (a failed send still stamped rows notified) —
  closed by gating the stamp on a `delivered_at` witness.
- ~~**`notifyOwner` swallows errors**~~ ✅ **CLOSED #400** — it was *doubly* silent (a bare catch AND an
  un-destructured resolve-with-`error`, supabase-js's ordinary failure mode). Failures now reach
  `error_events`, and therefore Telegram, rather than a console line nobody reads.
- ~~**`enforce_automation_owner_cap` race**~~ ✅ **CLOSED #401** — per-owner `FOR UPDATE` + `SECURITY DEFINER`,
  proven by a real two-session `dblink` test (`55P03` under a short `lock_timeout`). The un-archive half
  (the trigger was BEFORE INSERT only) is ✅ **closed by `0221` (2026-09-30)** — the cap also runs on an
  un-archive; `0111` AUDIT-M1 cases 6-8.
- ~~**`set_project_contract_value` accepts negative**~~ ✅ **CLOSED #401** — RPC guard + column CHECK.
  ⚑ `>= 0` alone was NOT enough: **`NaN >= 0` is TRUE in Postgres** and PostgREST coerces `"NaN"` from a
  quoted string, poisoning `sum()` org-wide. Shipped as `>= 0 and < 'Infinity'::numeric`.
  The INSERT-side gap noted here at the time was ✅ closed by the create-path SoD work
  (`0174`, `0179`–`0184`, promoted 2026-07-30).
- ~~**`spike-rls.yml`** — only `npm install` → `npm ci` remains.~~ ✅ **CLOSED BY DELETION 2026-07-28** —
  the workflow and `spike/agent-native-rls/` no longer exist (owner-approved; ADR-0036 §8, its only
  reason to exist, closed 2026-07-03). Do not go looking for this file.
- **3 runbooks** — prod-deploy / secret-rotation / agent-LLM-outage absent under any name.
- **credit-race wiring — NOT a small defect; DEFERRED Director-scoped work (re-verified 2026-07-27).**
  ⚑ **2** `check()` sites (`agent-chat/handler.ts:1301`, `:1710`), not 3; `release_credits` has ZERO
  callers outside generated types. But this is the **deliberately-deferred half of the audit-CRITICAL
  race fix** (PR #257 / `#15` below), not an oversight: `creditRateGuard.ts:77-79` + the `RESERVE_UNIT`
  comment explicitly defer call-site wiring to the Director with a documented residual-overspend
  tradeoff. The reserve path EXISTS (`reserve_credits` under `pg_advisory_xact_lock`, mig `0077`,
  pgTAP `0134`) and `check(orgId, runId?)` accepts a runId — the missing piece is threading runIds
  at the 2 call-sites + calling `release_credits(runId)` after the model turn lands. That changes
  agent/LLM credit behavior (`AGENT_CREDITS_ENFORCED` is OFF today) and is a Director decision,
  not a wiring tick. Don't pick this up as "small debt."
- **contacts-inbound — NOT a defect; UNBUILT FEATURE (re-verified 2026-07-27).** There is no `contact`
  kind in the ERPNext feed registry (`doctypeRegistry.ts`: 14 kinds; the only party kinds are
  `supplier` + `customer`) because **inbound contact sync was never specced**. `feedKinds.ts` routes
  money/company kinds only. Adding `contact` means a new mirror table + adoption path + ADR — that's
  a feature (spine-5 CRM territory, see the candidate program's D-batch), not a fix. Reclassify:
  this is a demand-gated feature, not owed debt.
- **`entry_date` week-range — addressed in PR #396 (2026-07-27).** `0055:70-76` inserted entry
  dates unbounded by the sheet's week. Fixed in migration **0168**: a `v_bad_date` preflight in
  `save_timesheet_week` rejects any `entry_date` outside `[p_week_start_date, +6]` (errcode 23514,
  before any write). pgTAP **0161** proves red→green + atomicity. 3-reviewed (security SHIP,
  spec/code-quality APPROVE-WITH-FIXES→fixed).
- **`.select('*')` trim** — ⚑ **Re-counted 2026-07-27; the old "31 / 15 modules" was a scope mix-up.**
  Actual: **8 occurrences across 3 modules** in `supabase/functions/` (`adapter-dispatch`,
  `agent-dispatch`, `m365-token-custody`) and **32 occurrences across 15 files** in `pmo-portal/src/`
  (mostly `src/lib/db/*`). The earlier number described the portal, not the edge fns. Both are real
  trim candidates — over-fetching is over-fetching — but cite the right count per location.
  ⚑ **Status 2026-07-27:** the **8 edge-fn sites** are addressed in **PR #397** — 7 trimmed to
  explicit column lists, **1 left wide by design** (`proxy.ts:61`, the Graph proxy legitimately
  holds the access-token secret; documented in-code). The **32 portal sites** in `pmo-portal/src/`
  remain a separate, larger sweep — not started.
- **org-seam pgTAP cross-org SWEEP** — the `stamp_org_id()` trigger landed (`0074`), but ADR-0047's
  catalog-driven sweep does not exist; coverage is per-feature spot tests only.

**🟡 PARTIAL / needs a ruling:**
- **agent-persistence stuck `running`** — the `errored` path shipped; missing is a reaper for crash/
  disconnect rows, and `setRunStatus` (`persistence.ts:279-295`) swallows its own failure.
- **per-org webhook secret** — ✅ shipped for **ERPNext** (`erpnext-webhook/index.ts:265` + Vault);
  ⛔ still global for **ClickUp** (`clickup-webhook/index.ts:67`). OD-INT-14 scopes the deferral to ClickUp.
- **health endpoint checks zero deps** — this is a *written NFR* (NFR-OF-REL-003), not an oversight.
  Reclassify as a decision, or raise it as a real issue — it is not a bug today.
- **F4 mobile assistant entry** — ⚑ **OWNER CALL.** The assistant IS reachable on mobile (`AppShell.tsx:262-310`
  drawer + `Rail.tsx:258-273` toggle + a mobile panel path). No spec defines "F4". If it means *reachable*,
  it is DONE; if it means a dedicated affordance (FAB / bottom-nav), it is owed.

### ⚑ ERPNEXT FOLLOW-UPS — ⛔ NOT BUILT, reserved migration numbers GONE — **tracked as [#565](https://github.com/ariefsaid/PMO/issues/565)**

> **Corrected 2026-08-24.** The heading said "in build". No branch for any of these exists on the
> remote (`feat/timesheet-reopen` is absent), so nothing was built.
>
> ⛔ **DO NOT USE THE MIGRATION NUMBERS BELOW.** This section reserves `0151`/`0152`/`0153`/`0154`
> and **all four were taken by unrelated shipped work** — `0151_m365_ciphertext_envelope_check`,
> `0152_platform_operators_revoke_client_writes`, `0153_budget_line_item_fiscal_year`,
> `0154_budget_identity_year_qualified`. Take the next free number when this is picked up;
> `scripts/renumber-migration.sh` exists for the collision this would otherwise cause.
>
> ⚑ **Reserving a migration number in prose is how that collision happens.** A number is only yours
> once the file is on a branch.
- **FU-1a — timesheet `Approved → Draft` re-open, UN-PUSHED sheets only.** Branch `feat/timesheet-reopen`,
  migs **0151/0152**. Pure PMO transition, zero ERP I/O. Spec `docs/specs/timesheet-correction-path.spec.md`.
  ⚑ The hard part is the race-safe "no confirmed ERP document" predicate (mirror state AND every
  non-terminal outbox state, serialized by a named advisory lock) — Luna findings 1+2 apply HERE, not
  only to the cancel path. Fails closed on any doubt; that refusal is FU-1b's entry point.
- **FU-1b — the ERP cancel path for PUSHED timesheets. ⛔ DEFERRED, own issue.** The `tsc:` cancel
  operation: correction intent, operation-aware finalizer, reconcile pass, cancel recovery probe, origin
  CAS, server-resolved target, intent-bound authority. **Specced in full** (same spec file, 1167 lines);
  Luna returned **NO SHIP with 9 BLOCKs** — `docs/reviews/2026-07-23-luna-fu1-timesheet-correction-spec.md`.
  Root cause: the cancel cannot reuse the push machinery — finalizer, backstop, target guard and recovery
  probe are all create-shaped. Needs machinery P3b never shipped. ⚑ The spec's Approved-terminal sweep
  found **8 shipped sites** whose safety argument rests on `Approved` being terminal — re-read that
  before building.
- **FU-2 — budget fiscal-year / phasing dimension (OQ-BUD-3c) + closes FR-BUD-152.** Branch
  `feat/budget-fiscal-year`, migs **0153/0154**. Spec `docs/specs/budget-fiscal-year-phasing.spec.md`
  (1242 lines), Luna NO SHIP r1 (10 BLOCKs + 1) answered by the §1.1 **four-fact fence**: F-A push
  succeeded · F-B attempt exists · F-C PMO's own phased line · F-D attribution known. **Bare
  mirror-existence is never a money-attribution test** — the shipped refusal writer stamps a `failed`
  mirror row with the START FY, so "a mirror row exists" was true for a year PMO explicitly refused.
- **⚑ PRE-EXISTING MONEY DEFECT (ships TODAY, not introduced by the above) — `budget_category_account_map`
  has NO fiscal-year history.** `0137:90-91` is unique on (org,category)/(org,erp_account) with no FY or
  effective-date dimension, and `0149:184-194` joins the **current** map when summing GL actuals per PMO
  category. **An Admin editing the map silently re-interprets PRIOR years' actuals.** Single-FY today
  makes it one year per edit; FU-2's phasing makes it N. Ruled a **named non-goal** of FU-2 (spec §2,
  risk 11, OQ-BFY-5) — a real fix reworks the map subsystem, not a line-item change. Candidates:
  effective-dated map rows; per-FY map rows; or snapshot the category attribution alongside the actuals
  in `erp_actuals_snapshot` so a taken reading is immutable. **Must preserve the bijection (FR-BUD-111)
  per year, or state why not.** Priority: real but not urgent — Admin-only, deliberate, and it corrupts
  reporting truth rather than moving money.

### ✅ LANDED — the authorization-hierarchy slice (was "IN FLIGHT"; corrected 2026-08-24)

> **This shipped as PR #418 (`2ff49731`) and is on `main`.** It sat under an "IN FLIGHT" heading for
> four weeks. The branch `fix/authz-hierarchy` still exists on the remote and is stale — see the
> stale-branch note in § Standing debt. Detail below kept for provenance.

Two independent migrations off `dev` @ `eb39fc0c`, deliberately separate so either can be reverted alone.

**Part A — `0179_profiles_hierarchy_write.sql`: ADR-0070's profile-editing rule.** Owner ruling
2026-07-29: *you may edit a profile only if you outrank its owner, and may only assign a role below
your own*, plus one carve-out (an Admin may edit a **peer** Admin, never themselves).
`profiles_admin_write` (`FOR ALL`, Admin-only) is split into `profiles_admin_insert` +
`profiles_admin_delete` (byte-for-byte the old predicate — the ruling widens *editing* only; ADR-0019
keeps destructive delete Admin-only) and `profiles_hierarchy_update`, which carries the rule in **both
`USING` and `WITH CHECK`** via `may_administer_profile(actor_role, subject_role)`.
Proof: `supabase/tests/0172_profiles_hierarchy_write.test.sql`, 53 assertions, 6 mutations run and all
killed (incl. USING-only, WITH-CHECK-only, and a message-only mutation).

⚑ **Two things a reader should not skim past:**
- **It is not "outranks" alone.** `role_rank` is a strict total order, so a literal reading would hand
  Finance authority over PMs and a PM authority over Engineers — contradicting the owner's own matrix
  ("Finance / PM / Engineer → nobody"). The predicate is a conjunction with an **authority floor**
  (`holds_profile_admin_authority` = Executive rank and above). A PM who can write a peer's
  `manager_id` can re-point ADR-0070's line-management limb, i.e. the money SoD's approval line.
- **"Never themselves" is a NARROWING, and ADR-0070 described the prior state wrongly.** The ADR said
  self-edits of `role`/`manager_id` were already barred for everyone "via the `profiles_update_self`
  pin". True for every role **except Admin**: `profiles_admin_write` was `FOR ALL` and matched the
  Admin's own row, and permissive policies OR. Probed live at `0178`: an Admin's
  `update profiles set role='Engineer' where id=<self>` returned `UPDATE 1`. The ADR is corrected.

**Part B — `0180_rpc_active_member_gate.sql`: `is_active_member()` on the privileged RPCs.** Spec
`docs/specs/active-member-write-gate.spec.md`. A **disabled** user with a live JWT was read-blocked by
RLS and still wrote money through the definer RPCs (probed: `select count(*) from procurements` → 0,
`create_procurement_invoice(…,'Paid',…,424242)` → succeeds). `0178` closed two; this closes the
remaining **fifteen**, one assertion each — the defect IS inconsistent application, so a sampled proof
would have reproduced the gap. Mechanism: `assert_is_active_member(p_actor uuid default null)` over a
new `is_active_member(uuid)` overload; **no argument = user-JWT-only, an argument = this RPC has a
service_role caller.** Only two have one (`external-connect` → `create_vault_secret_for_org`,
`external-disconnect` → `admin_change_domain_ownership`); a plain conjunct on either would have broken
the integration **in production and closed**. Proof: `0173_rpc_active_member_gate.test.sql`, 61
assertions, 8 mutations run, all killed.

⚑ **Completeness is a catalog query, not a list.** `0173` asserts that the sweep (`prosecdef` + granted
to `authenticated` + writes + no `is_active_member` in the body) returns **zero** rows, so a future
definer write-RPC that forgets the gate fails CI instead of being appended to a list nobody re-runs.
⚑ **Scope, stated in the migration header:** this closes the *write surface* for a disabled account.
It does **not** shorten an already-issued JWT's life. **Offboarding is not "solved" by this file** —
token lifetime is a separate auth-side decision.

**⛔ Still open after Part B (found in passing, deliberately not fixed here):**
- ~~`approved_timesheet_for_push` applied `is_active_member()` only with a JWT, so the sweep path
  missed `0095`'s `banned_until`.~~ **Fixed by `0220` (2026-09-30):** the resolved actor's whole standing
  is checked on both paths; `0143` AC-TSP-013 covers a raw-banned actor on the real sweep path (it
  clears the JWT first — the earlier sweep cases ran with a leftover JWT and exercised the JWT path).
- `0178` closed `transition_project` / `set_project_contract_value` with a bare `'not authorized'`
  message, so an offboarded user's money-path refusal is still indistinguishable from a role denial
  (FR-AMG-004). The fifteen carry the distinguishing message; those two do not.

**⛔ FE follow-up owed (found, not fixed — out of this slice's scope):**

1. ~~**`pages/AdminUsers.tsx` self-edit controls still render active.**~~ **✅ FIXED 2026-08-06 — the
   SSSF trial issue.** The own-row 'Edit role'/'Change manager' menu items are omitted (`isSelf`
   guard in `rowMenu`; UX-only per ADR-0016, RLS stays the authority; Disable/Re-enable unaffected).
   Owned test: `pages/__tests__/AdminUsers.selfedit.test.tsx` (mutation-checked + rendered-verified).

2. **No FE surface for 0179's Executive widening at all.** `pmo-portal/src/auth/policy.ts:235` is still
   `user: { edit: allow(ADMIN) }`, so the DB rule (Executives may edit Finance/PM/Engineer) is live
   but no Executive can exercise it. Owner ruled 2026-07-30: a SEPARATE LATER ISSUE. ⚑ The role
   `<select>` in the edit form offers ALL FIVE ROLES regardless of actor rank, so it will need
   rank-filtering when this issue is picked up.

3. **`profiles.status` edit control is also missing from FE (Admin-only, 0182 column allow-list).**
   Owner ruled 2026-07-30 that this is correct (status stays Admin-only), separate from the Executive
   widening issue.

**Note:** 0181/0182 shipped in this branch.

### ✅ RESOLVED — the create-path SoD class, slices 1–6 (`0173`–`0178`, 2026-07-29) — ON `main`
Branch `fix/project-create-sod` / PR #411. Spec `docs/specs/create-path-sod-class.spec.md` (§8 = slice
4, §9 = slice 5). **Nothing here was a regression — every item was pre-existing and live in production.**

The class: **SoD is enforced on the TRANSITION, so the attacker never transitions — they put the row
into (or out of) the protected state by a path the transition does not own.** There are exactly THREE
such paths and all three are now closed:

| slice | migration | path | proof |
|---|---|---|---|
| 1 | `0173` | INSERT on `projects` | `0166` |
| 2 | `0174` | INSERT on five more tables | `0167` |
| 3 | `0175` | UPDATE | `0168` |
| 4 | `0176` | the residuals (blanket grant / wrong column / RPC parameter / NULL fall-through) | `0169` |
| **5** | **`0177`** | **DELETE + the `projects` money SoD** | **`0170`** (62 assertions, 24/24 mutations killed) |

**Slice 5 closed:**
- **`budget_versions` DELETE — the cascade (was MEDIUM-HIGH).** A plain PM deleted the **Active**
  version and `budget_line_items_budget_version_id_fkey` (`ON DELETE CASCADE`) took every line item
  with it, **straight past `budget_line_items_draft_guard`**, with 0 audit rows. `budgets.ts:392`
  documented a trigger that **did not exist**; `0177` §A1 creates it (non-Draft = **Admin-only**, the
  ADR-0019 shape, which also keeps an Admin's project hard-delete cascading correctly) plus a
  `budget_version.delete` audit row, and the DAL comment is corrected.
- **`sales_invoices` / `incoming_payments` / `procurement_invoices` / `procurement_receipts` /
  `procurement_quotations` DELETE (was MEDIUM).** All five had a table DELETE grant to `authenticated`;
  a PM erased a Paid invoice, a Paid payment, a Paid vendor invoice, a Complete goods receipt and the
  selected quotation, all with 0 audit rows. `0177` revokes DELETE from `authenticated`/`anon` with no
  re-grant (the caller survey found zero client deletes; the service-role mirror writer keeps its
  grant) and adds an AFTER DELETE audit to each. That also closes two cascade families:
  `sales_invoice_authors` + `sales_invoice_submit_authorizations` (the submit-SoD oracle) and the
  `procurement_*_files_delete_admin_only` file tables.
- **`projects` — the money SoD (was HIGH).** ⚑ **Owner ruling, 2026-07-29: approver ≠ author, on the
  money.** Both shapes `0176` named were rejected — gating pipeline→Won on Admin/Exec/Finance removes
  "win the deal" from the role that owns the pipeline (a product regression), and a blanket re-approval
  taxes every win. Instead `0177` §B adds `contract_value_set_by` / `contract_value_set_at` (witness
  columns, trigger-stamped, withheld from the client INSERT **and** UPDATE grants) and refuses the win
  when the winner is the person who last set a non-zero `contract_value`, unless they are
  Admin/Executive/Finance (`set_project_contract_value`'s own on-hand gate). A **NULL** witness
  timestamp (pre-`0177` rows — not backfillable) **fails CLOSED**; a NULL *actor* with a non-NULL
  timestamp means a server-side authority set it and is allowed, which is what keeps every seeded /
  imported / service-role row winnable.

The pins that asserted the vulnerable state were rewritten, as they were written to be: `0168`
**AC-UPS-080**, `0169` **AC-RES-019** + **AC-RES-032** (+ its companion audit assertion), and the
`lives_ok` DELETE probe in `ap_invoices_payments_offboarded_rls.test.sql` (which now re-grants DELETE
inside its own transaction, the same device that file already uses for INSERT, so it keeps proving
`0110`'s POLICY rather than `0177`'s grant).

**⚑ STILL OPEN, deliberately, and NOT closed by slice 5:**

1. **Procurement receipt workflow width (a ratified contract).** A deliberate, test-pinned
   authorization contract whose narrowing is a product decision — see OWNER DECISIONS at the head.
   Detail held privately per the public-repo rule in CLAUDE.md.
2. **`incoming_payments` mirror-integrity slice.** Slice 4 judged this a different class and
   **slice 5 re-judged it and agrees** — it is mirror integrity, not SoD. Slice 5 closed its
   destructive-delete half (this slice's subject); the remainder needs its own slice with its own
   caller survey. Detail held privately per the public-repo rule in CLAUDE.md.
3. **The `is_active_member()` gap.** A different class, tracked separately; out of scope for slices 1–6.
   ⚑ It is **fifteen**, not seventeen — `0178` §5 already closed `transition_project` and
   `set_project_contract_value`. Re-derive from the live catalog, never from this number.
   **Guard BUILT on `fix/authz-hierarchy` (`0180`); see the in-flight section above for its review state.**

⚑ **SLICE 6 (`0178`) exists because all three reviewers returned NO SHIP on `0173`–`0177`.** Each of
the five earlier slices closed the write path it had in hand and declared the class closed. The
completeness test is **per-table × {INSERT, UPDATE, DELETE, RPC-parameter}** — not per-slice — and
`0178` carries that matrix. What it caught: `budget_versions` UPDATE wide open (a PM archived all 17
Active versions in one statement, and the `Active→Draft→edit→Active` round trip voided
`budget_line_items_draft_guard` entirely); `create_payment`/`_purchase_order`/`_purchase_request`/`_rfq`
accepting the protected end state as a **parameter** (a PM minted `PAY-…| Paid | 888888.00` on a *Draft*
purchase request, bypassing a Finance-only approver≠payer gate with a real server-sequence number);
`incoming_payments` INSERT/UPDATE; an Approved document's body rewritable by its own author; and the
money SoD's "second person" being satisfiable by two **offboarded** accounts.

⚑ **Two of the defects were PROOF defects, not guard defects** — worse, because they read as coverage:
`AC-PMS-021` asserted `prosrc like '%…MUST stay%'`, which matched a **SQL comment** (delete the whole
guard, keep the comment, 62/62 green — the third occurrence of that trap here); and `0177`'s DELETE
guard was itself **cascade-blind**, because an `ON DELETE CASCADE` runs as the referenced table's
owner, so `actor_bypasses_rls()` returned true and the guard exited before evaluating anything. Its own
headline lesson was not implemented by its own fix.

4. **`contract_value` witness backfill.** Pre-`0177` rows keep NULL witnesses and are fail-closed for a
   non-Admin/Exec/Finance winner. `0177` raises a WARNING with the affected count at migration time.
   Disposition (leave them to be re-set one by one, or run a one-off attribution) is an owner call —
   **it must be decided before the prod deploy**, together with OD-PCS-1 (slice 1's retro-remediation
   question, still open).

### ✅ RESOLVED — the ADR-id collision class (0058/0059 · 0037 · 0069) — now GATED

**Three separate collisions, one class: an ADR number is a citation target, and two documents under
one number make every reference ambiguous with nothing erroring to tell you.**

| collision | resolution |
|---|---|
| `0058`×2, `0059`×3 | #387 renumbered the duplicate M365/external docs to **0063/0064/0065**, each with a redirect note. Verified: `ls docs/adr/0058*` and `0059*` each return exactly one file |
| `0037` mis-cite | the monochrome-calm write-up landed as **ADR-0068** with a provenance note; `DESIGN.md`, `StatusPill.tsx`, its test and `NotificationBell.tsx` repointed. `0037` (*View-Composition compiler DSL*) is untouched and its viewspec citations still resolve correctly |
| `0069`×2 | #413 renumbered the M365 drift ADR to **0071**, chosen by citation cost: **22** references point at the trust-boundary `0069`, **zero** at the M365 one. `0070` was left free for the already-cited approval-authority ADR |

⚑ **#395's repoint was PARTIAL** — it enumerated *components* and missed three page-level tests
citing the same rule (`Companies.test.tsx`, `Incidents.test.tsx`, `Projects.deliveryBudget.test.tsx`,
each `S1 (ADR-0037)` for "status is a quiet dot + label, no filled slab" = ADR-0068 §43). **Verify a
citation sweep by MEANING, not by the file list the fix enumerated** — search the rule vocabulary
(`S1`, `dot`, `slab`, `tint`), not the component names.

⚑ **Why `0069` happened at all, and why it cannot recur:** `scripts/check-adr-collisions.sh` existed
and worked — it just **was never reachable**. It runs inside `npm run verify`, which runs on PRs, and
docs-only changes push **direct to `dev` with no PR**. An ADR is docs. Closed by
`.claude/hooks/pre-push-collision-gate.sh`, which runs both collision gates before any push landing on
`dev`. ⚑ **That hook was written on 2026-07-29 but sat on an UNPUSHED branch for several hours** — so
this very entry asserted a control that was not in the tree. Caught by running the hook before a push
and getting `No such file or directory`. Landed separately; **a doc claiming a guard is not a guard**. Both gates also now **fail closed on a zero-file scan** — `check-migration-collisions.sh` used
to print `OK (0 files)` and exit 0 on an empty directory.

**Branch-deletion caveat — RESOLVED 2026-09-29 without loss:** the branch became the tag `archive/redesign-design-system`, which holds the exploration
artifacts ADR-0068 references (`design-mockups/redesign/{diverge,converge,reskin}/` + 3 port plans),
deliberately not promoted. Nothing was lost; no citation depends on the branch.


### ⚑⚑ LESSONS — 2026-07-29, the promote (read before adding a foreign key or an e2e spec)

**Adding a foreign key is a BREAKING CHANGE to every unqualified PostgREST embed of its target.**
`0177` added `projects.contract_value_set_by -> profiles(id)` next to the existing
`project_manager_id`. Two FKs between the same pair of tables means PostgREST **refuses** an
unqualified embed rather than guessing, so every query written `pm:profiles(full_name)` returned an
*error*, not rows. The UI showed "Couldn't load projects". **19 e2e specs went red** — projects, tasks,
timesheets, documents, kanban, calendar, command palette, pipeline — because they all land on a screen
that lists or resolves a project.

*Nothing below e2e can catch it.* Unit tests **mock** the Supabase client, so the embed string is
never resolved against a real schema — `projects.test.ts` asserted that exact string and was **green
the entire time it was a guaranteed runtime error**. pgTAP tests SQL, not PostgREST. e2e does not run
on PR→`dev`. The `0177` reviewers asked whether the new FK needed an *index*; none of us asked what it
did to existing embeds. Guard: `supabase/tests/postgrest_embed_ambiguity_guard.test.sql` pins the exact
set of multi-FK table pairs, so a new one fails the test and forces a look at that target's embeds.

**Sweep by MEANING, not by the pattern that worked first.** The first sweep grepped `.select('...(`
and **missed the second call site** — `opportunity.ts` builds its select by string concatenation
across lines, so the pattern could not match. That is why fixing one file turned `AC-401` green while
`AC-PRJ-001` stayed red. Third recorded instance of this exact correction.

**`serial` prevents a CONCURRENT writer. It does not make you the sole owner of the data.**
`AC-IXD-TS-W5-3` passed alone and failed in the full lane: `AC-AU-001` runs earlier, re-points Tomas
Beck's `manager_id` from Diego to Mara, and restores his **role** but never his **manager** — while its
own header documents the `Tomas → Diego` chain as something the suite relies on. `transition_timesheet`
is line-manager-**exclusive**, so the bulk approve hit `42501` on that row, and `commitBulk` folds a
partial failure into a "Partially approved" toast and closes the dialog anyway. **The dialog-close and
label oracles both passed while only ONE of two sheets actually approved** — the test asserted a claim
it had not earned. Fix: the spec owns its own fixtures, and a new oracle checks every selected sheet is
`Approved` server-side.

**Retry-hostile fixtures turn one slow attempt into three unrecoverable reds.** `AC-816`/`AC-911`/
`AC-CONFIRM-001` walk a one-shot fixture forward, so a retry begins from the *consumed* state
(`Expected "Draft", Received "Requested"`) and can never pass. `retries: 2` does not rescue them.

**Distinguishing load from coupling — the test that settled it:** run the lane twice on identical
code. **Disjoint failure sets ⇒ load. A deterministic wrong value ⇒ coupling.** The embed bug resolved
to the same wrong element `34×` every run; the chromium reds moved around and were always "right value
arriving late". This Mac was at load **58–120 on 10 cores**, with three ERPNext containers
crash-looping for **two days** (their redis dependency had exited). Stopping them took load to 3.5.
⚑ Check `docker ps --filter status=restarting` before trusting any timing-sensitive local result.

**A gate that only runs on PRs is blind to the change type most likely to need it.** Both collision
gates live in `npm run verify`, which runs on PRs — and docs-only changes push **direct to `dev` with
no PR**. An ADR is docs. Result: two live `ADR-0069` files on `dev`. Closed by a pre-push hook
(`.claude/hooks/pre-push-collision-gate.sh`), alongside one that refuses `gh pr create --base main`
unless `scripts/verify-main-pr.sh` has passed against the current HEAD.

**Skipping the local promote gate cost an hour of CI and produced no diagnosis.** AGENTS.md has
required `scripts/verify-main-pr.sh` before any PR targeting `main` since 2026-07-24. It was skipped;
`integration` then hit its 30-minute cap **twice**, killing Playwright before it printed a single
error. The same failures reproduced locally in **32 seconds** with full error text.

### ⚑⚑ LESSONS — 2026-07-27/28, the observability + analytics program (read before building any check)

**Eleven PRs. Every one passed its own tests and a first read. Every one had a defect only an
adversarial pass found — and three of them were introduced BY the fix for the previous one.**
That is the finding, more than any individual bug. Organised by what to *do*, not by which PR found it.

#### 1. A test only counts if you know what would make it fail

- **Assert emitted output, not configuration.** A test asserting an init option against a *mocked*
  SDK proves you called a function. The real-SDK version found a live data leak in minutes.
- **A fixture for an external contract must be captured FROM the contract.** The quota alarm parsed
  `quota_limits` (an array); the API returns `limited` (a resource-keyed object). **Eight tests,
  three of them security tests, passed** — the fixture had been invented from the same misreading as
  the parser. One of those tests literally asserted *"a payload with no `quota_limits` array does not
  report all-clear"*, i.e. it certified the real API response as malformed.
- **Any AC asserting an ABSENCE needs a positive control** proving it can fail. "No requests to
  PostHog" passed before any work existed, because analytics was off entirely.
- **A test that never runs == a test that cannot fail.** The consent Playwright project was absent
  from `ci.yml`'s explicit `--project=` list. Check the invocation, not just that the file exists.
- **A red test can be red for the WRONG reason.** A drain test failed because its mock reset
  heartbeat state between ticks, not because the cooldown was broken. Diagnose before "fixing".
- **Mutation-test the proof, not just the code.** Two of four pgTAP "proofs" didn't bind: deleting an
  entire RPC guard left its test 4/4 green (the CHECK raised the *same* errcode and the test passed
  `null` for the message), and re-opening a race left its test green (the regex matched the phrase in
  a **comment**). Assert the message, anchor the order, strip comments.

#### 2. A gate that can silently not run is worse than no gate

- **Guard the empty case, the unreadable case, AND the never-ran case.** The tile gate had three
  empty-input guards sitting *below* an entrypoint check that skipped `main()` entirely on any path
  needing percent-encoding (`file://${argv1}` vs `pathToFileURL`). Found by copying the repo into a
  directory with a space in the name.
- ⚑ **A fix can silently DISARM a neighbouring gate.** Replacing every `Deno.serve(` with
  `serveWithErrorReporting(` made `check-edge-fn-test-binding.mjs` — which matched on that string —
  match nothing, while still reporting green. **When you change the shape a gate matches on, check
  what else matches on that shape.** Every gate here is a regex over source.
- **Count what you actually evaluated, not what was present.** `entries.length === 0` failed closed
  ("we checked zero allowances") while *every row skipped* reached the identical state unguarded.

#### 3. Fail-open is the default failure mode; hunt it deliberately

- **`NaN >= 0` is TRUE in Postgres** — a non-negative CHECK is the one predicate that cannot exclude
  `NaN`, and PostgREST coerces `{"p_value":"NaN"}` from a quoted string. It poisons `sum()` org-wide
  and emits a JSON *string* where the types declare `number`. Use `>= 0 and < 'Infinity'::numeric`.
- **`Number('abc')` is NaN and `ratio >= NaN` is always false** — the JS analogue. One typo in
  `QUOTA_THRESHOLD` silently disabled an alarm forever.
- **A fix can trade one failure mode for a worse one.** The write-ahead log correctly bounded alert
  *spam* and introduced alert *loss*: a failed send still recorded the attempt, so the next tick
  suppressed the rows **and stamped them notified**. Production's own unset-secrets state was the
  trigger. **Fixing "X happens too often"? Ask what happens when X now never happens.**
- **The fix for an unbounded loop introduced an unbounded loop** — a liveness ping unbounded when its
  own heartbeat write failed (~720 messages/day at the real cadence).
- **Distinguish "breach" from "could not check".** A network blip exiting 1 rendered as a
  PERMANENT-DATA-LOSS banner; that is how an operator learns to ignore the banner.

#### 4. Bounding untrusted data

- **Key-based redaction does not bound VALUES.** `FORBIDDEN_PROPERTY_KEYS` filters *names*; anything
  inside an allowed key ships verbatim. Bound with an allowlist + shape check; **never truncate** —
  a truncated customer name is still a customer name.
- **Make the leak unrepresentable, not merely absent.** `module: string` type-checked with a customer
  name in it; a union makes that a compile error.
- **Third-party response data reaching CI stdout is a privileged sink.** GitHub Actions parses
  workflow commands from every output line; a newline-bearing resource name emitted live
  `::add-mask::` (which redacts the rest of the job log — anti-forensics against the alarm's own
  evidence), `::error::` and `::stop-commands::`.
- **A control believed stronger than it is, is its own defect.** A host check validated only the
  *scheme* while its docblock claimed it stopped "sending the key to an arbitrary origin";
  `https://evil.com`, the userinfo trick, an IDN homograph and a host carrying its own path all passed.
- **An undocumented blind spot gets trusted beyond its reach.** `agent-chat` streams its response, so
  a throw after headers gave a truncated SSE and ZERO `error_events` — in the highest-traffic function.

#### 5. Process

- ⚑ **Review-battery trigger is NOT "does this touch the DB".** It is **"does this parse untrusted
  external data into a privileged sink"**. #404 was skipped on a low-risk judgement and the
  retrospective battery found a Critical that two reviewers identified independently.
  **A self-assessment of risk is the weakest evidence available.**
- ⚑ **Read the failure DURATION.** ~5000ms = the vitest timeout under machine load; **18ms is REAL**.
  A heuristic right four times running nearly merged a genuine regression on the fifth.
- **A wrapper's exit code is not the command's.** A harness reported "completed exit 0" for a run that
  had exited **143 (SIGTERM)**. Check the log body, always.
- **Never run a second `verify` in a worktree an agent is using** — contending vitest runs fabricate
  failures that are artifacts of the interference.
- **Sweep a fix by MEANING, not by the file list you know.** Three instances: an ADR citation repoint
  missed 3 page tests, the consent lane missed CI, a widened return type missed a pre-existing
  exact-shape assertion.
- **A multi-slice plan's later snippets are hostages to the earlier slices' reviews** — PR-1's review
  changed a schema and PR-4's plan text still named the old column. Re-read the plan against reality
  at each slice boundary.
- **Squash-merge breaks stacked rebases** — cherry-pick the stacked branch's OWN commits.
- **A "known limitation" note can be FALSE.** "No `dblink` in this stack" — it is there, and
  `0151_timesheet_fence_concurrency.test.sql` already uses it; the claim came from the plan, which
  cited that very file as evidence. **A note asserting an absent capability is worse than no note:
  nobody re-checks it, and the real proof never gets written.**

#### 6. Open, deliberately unproven

- **The vitest 15s timeout (#407) is corroborated, not demonstrated.** Three deliberate experiments
  failed to reproduce a >5s sample *passing* under the new limit. What IS established: inflation of
  2.4–9.6× under real suite contention, three observed failures above 5s (5046 / 5255 / 5593ms), and
  arithmetic — a test measured at 5255ms fails a 5000ms limit and passes a 15000ms one.
  **Falsification: if any test ever exceeds 15s, the diagnosis is wrong — revert, do not raise again.**

### ⚑⚑ LESSONS — 2026-07-24/25 (read before the next promote or deploy)
Every defect this session was a **silent false signal**, not a loud failure. None were caught by
`verify` or e2e. Grouped by what to *do differently*:

**State: never infer it from the wrong source.** I got this wrong four times in one session.
- A **branch file-diff is not database state.** "68 migration files differ between `production` and
  `main`" ≠ 68 pending on the cloud. The real answer was on the cloud: `db-push-prod.sh --pending`.
- **A stale checkout under-reports.** That same tool then said "1 pending" while the working tree was
  **196 commits behind**; the true number was 16. `git status` before trusting any tool that compares
  against the tree.
- **`git fetch` moves refs, not your checkout.** I deployed 8 edge functions from a 196-commit-old
  tree and would have reported them as shipped. Only a "file not found" on 4 others exposed it.
- **A two-dot `git diff A B` renders B's newer content as "removals"** and reads like a regression a
  3-way merge would never produce. Use `git merge-tree --write-tree` to ask what a merge would do.
  Likewise a squash-merged branch shows commits "not in dev" — verify via PR state + `headRefOid` +
  merge-commit reachability, never ancestry.

**Gates are code. Writing one is not verifying it.**
- `check-e2e-skips.mjs` failed twice for its OWN bugs (per-report staleness; then first-match instead
  of longest-match on overlapping entries) — both found by running it, not by its self-test.
- My first fix for the docs-only PR deadlock (a second workflow publishing the same check names) was
  **wrong**: GitHub path filters are OR-based, so a MIXED docs+code PR triggers BOTH, letting a
  passing stub mask a failing real job. One workflow must own a required check name.
- **A rule that trips on its own documentation is a rule nobody keeps** — happened 3× (the
  `process.env.CI` guard, the reporter-redirect guard). Strip comment lines first.
- **Static checks confirm SHAPE, not BEHAVIOUR.** All three e2e gates passed a spec that could not
  even import after a `git mv`.

**Tests that don't bind.**
- `withTimeout`'s deadline mutated to `0` left **all 7 tests green** — the one behaviour it exists for
  was untested (`Promise.race` against an already-resolved literal always wins). Use a settlement latch.
- An assertion on a **random** value (`bytes[0] !== 0x7b`, the first byte of a random IV) reddened ~1
  run in 256 and read as an unrelated regression on whichever branch drew it.
- A **quarantine note is a hypothesis, not a finding**: AC-IXD-PROC-W5-3 blamed a parallel-worker race
  for weeks; at `--workers=1` it still failed. Re-verify the reason before trusting it.

**Environment.**
- ⚑ **This shell is zsh: `for f in $VAR` does NOT word-split.** A 22-item deploy loop ran once with
  one concatenated argument. Use a literal list or an array.
- **Never `>/dev/null 2>&1` a command whose failure mode you have not already seen** — I did it twice
  and both times learned nothing from the failure.
- `[edge_runtime] enabled = false` in `supabase/config.toml` applies to **CI and local alike**; only
  `scripts/serve-functions.sh` serves functions (it exports `SUPABASE_FUNCTIONS_URL`, the real signal).
- **Never regenerate `package-lock.json` on macOS** — it prunes linux-only optional deps and CI
  `npm ci` fails. Use `scripts/relock.sh` (container).

**Process.**
- **PR only after the full battery** (owner rule, 2026-07-02). I opened #381/#383/#384 on "verify +
  e2e green" and review then found a stale-cache-on-timeout bug with a confidentiality payload, a
  vacuous test, a `set -e` regression I wrote, and a vendor-chunk predicate that had silently
  mis-chunked the router for the whole v7 era.
- **Don't spend a promote on `ci:`-only commits** — `integration` runs once per PR→`main`; batch them
  with the next substantive change instead (it runs anyway).

### ⚑ DEBT — AC-ERR-001 wired on 2 of 18 forms — **tracked as [#559](https://github.com/ariefsaid/PMO/issues/559)** (2026-07-28)
The 2026-07-28 Discover pass found that a rejected save left **no persistent evidence** — the only
feedback was a toast that auto-dismisses after 4s, ~700px from the dialog the user is looking at, after
which the modal is indistinguishable from a pristine form with data in it. Focus was also dumped to
`<body>`, outside the dialog. Both are fixed **in the primitive** and every consumer inherits them:
the keyboard trap (blur no longer drives focus) and background `inert`.

**But the persistent error region needs an opt-in** — the consumer must pass `submitError` and catch its
own mutation rejection (~3 lines: state + `classifyMutationError(…, {suppressCapture:true})` in the
existing catch + the prop). Wired today: `pages/Companies.tsx`, `pages/Contacts.tsx`. **Not wired (16):**
`IncomingPayments` · `SalesInvoices` · `CompanyDetail` · `ContactDetail` · `AdministrationCredits` ·
`AdminUsers` · `project-detail/MilestoneFormModal` · `project-detail/tabs/DocumentsTab` ·
`project-detail/tabs/TasksTab` · `admin/BudgetAccountMap` · `procurement/NewProcurementModal` ·
`NewRevisionModal` · `projects/ProjectIntegrationsCard` · `integrations/IntegrationsView` ·
`builder/PanelEditorForm` · `import/ImportWizard`.

⚑ **Why this is written down rather than left implicit:** `DESIGN.md` §Overlays originally stated all
three modal rules as "binding on every dialog". That was true of two and false of the third, and the
step-7 acceptance pass caught it. **A design-system rule stated as universal, with no rollout tracker,
reads to the next person as a completed fact** — the same shape as an AC whose title claims more than
its test proves. `DESIGN.md` now names the 2-of-18 scope and points here.

### ⚑ DEBT — AC-IXD-PROC-W5-3 stale locator, wrong skip reason — **tracked as [#560](https://github.com/ariefsaid/PMO/issues/560)**
The spec was `test.fixme`d with the note *"parallel-worker shared-DB race — un-skip when e2e runs
serially"*. **That was a misdiagnosis.** I moved it to the serial lane and ran it at `--workers=1`:
it still fails (13 passed, this one failed), so contention was never the cause.

**Real cause:** `pages/Approvals.tsx` renders **two layouts**. The stacked fallback contains
`<section aria-label="Timesheets awaiting you">`; the master-detail **split inbox** (`QueueGroup` +
"Approval preview" pane, `Approvals.tsx:690-733`) does not. The app renders the split inbox, so the
spec's locator can never match. It is **stale against a deliberate UI change, not flaky.**

**Do:** rewrite the journey steps against the split inbox (`QueueGroup` → `selectedKey` → approve in the
preview pane) while keeping the **same goal oracle** — the PM approves and the queue count settles.
Per the BDD rule in `docs/spec-and-test-conventions.md`, never weaken the assertion to "an element exists". Then delete its
entry from `ALLOWED_SKIPS` in `scripts/check-e2e-skips.mjs` (a stale entry fails the gate, so this
cannot be left half-done). It stays in `e2e/serial/` either way — it mutates the org-shared queue.

⚑ **Lesson worth keeping:** the quarantine note asserted a cause nobody re-tested for weeks. When its
stated restore condition was finally met, the condition was satisfied and the test still failed. A
quarantine reason is a hypothesis — re-verify it before trusting it.

### ⚑ OWNER QUESTION — bulk-approve dropped from the main approvals view — **PARKED as [#557](https://github.com/ariefsaid/PMO/issues/557)** on map #450
The approvals-screen redesign (`Approvals.tsx` master-detail split inbox, large screen) renders
timesheets **one-at-a-time** in the preview pane — there is **no "select several → Approve All"**
affordance on the primary view. The bulk-approve UI (Select toggle + per-row checkboxes + "Approve N")
now lives **only on the small-screen stacked fallback** (`ApprovalsQueue`, shown when `!isLargeScreen`).
The bulk *behavior* is still proven at the unit level (`ApprovalsQueue.expand-bulk.test.tsx`, 8 tests).

**The question for the owner:** was dropping bulk-approve from the main view **deliberate** (a manager
approves one sheet at a time anyway), or an **accidental regression** in the redesign (the layout work
focused on the two-pane triage and the bulk affordance fell out unnoticed)? Approving a whole week's
timesheets one at a time is a real PM annoyance if it was unintentional.

**Decision taken 2026-07-27 (option 1):** keep bulk-approve covered end-to-end by having the e2e
(`AC-IXD-TS-W5-3`) drive the **stacked fallback layout** (small viewport) — the feature still exists
there, so the test finds it and keeps the goal-oracle intact. This does NOT close the regression
question; it keeps coverage while the question stays open. **If the owner later rules this was an
accidental regression**, the follow-up is a UI task: restore a bulk affordance to the split inbox
(e.g. a "Select" toggle over the Timesheets `QueueGroup` + an "Approve N" control in the preview),
at which point the e2e can be re-pointed at the primary view. Logged here so it is not lost.

### ⚑ OWNER QUESTION — the approvals queue and the approval AUTHORITY disagree — **PARKED as [#558](https://github.com/ariefsaid/PMO/issues/558)** on map #450
**Filed, not fixed — this is a product decision about which side is right, not a bug fix.**

`listTimesheetsAwaitingApproval` (`src/lib/db/timesheetTransition.ts:173-181`) selects **every**
`Submitted` timesheet in the org except the viewer's own — no manager filter at all; RLS-visibility is
the only scoping. `transition_timesheet`'s approve arm (`supabase/migrations/0164_...sql:303-328`)
authorises the **assigned line manager EXCLUSIVELY** (Admin/Exec fallback only when `manager_id` is
null). So a privileged viewer is shown a row, a Select checkbox and an **Approve** button for a week
the server will **always** refuse.

**Observed end-to-end (2026-07-29, full serial lane):** AC-AU-001 re-pointed Tomas Beck's
`manager_id` from Diego (pm@) to Mara (exec@). pm@'s queue still listed Tomas's week as "awaiting
you"; the bulk approve raised `42501 not authorized` on it; `ApprovalsQueue.commitBulk`
(`pages/timesheets/ApprovalsQueue.tsx:323-343`) folded that into a **"Partially approved — 1 approved,
1 failed (separation of duties or stale)"** warning toast, closed the dialog, and left the row in the
queue. The PM has no way to tell from that message that the row is *permanently* un-approvable by him,
not transiently stale.

**The question:** which side is authoritative for "awaiting you"?
- **(a) The RPC is right** → the queue should filter to weeks the viewer can actually approve
  (`manager_id = auth.uid()`, plus the null-manager Admin/Exec fallback). A PM then sees only his own
  reports. Risk: an author whose manager is inactive/unset drops off every queue — needs a
  deliberate "unassigned" lane.
- **(b) The queue is right** (org-wide visibility is intentional for privileged roles) → then the
  affordance must be honest: no checkbox/Approve on rows the viewer cannot approve, and the error
  copy must name the real reason ("Mara Lindqvist is the line manager for this week"), not the
  ambiguous "separation of duties or stale".

**Not blocking anything today:** `AC-IXD-TS-W5-3` now seeds and asserts only weeks it owns
(authors line-managed by pm@), so the acceptance layer no longer depends on the answer.

### ⚑ PARKED — mutation testing (StrykerJS) — **tracked as [#561](https://github.com/ariefsaid/PMO/issues/561)** (2026-07-25)
**Why:** coverage proves a line RAN; it does not prove its behaviour is asserted. 2026-07-25 found a
`withTimeout` test suite at 100% coverage of the timer line where mutating `setTimeout(…, ms)` →
`setTimeout(…, 0)` left **all 7 tests green** — the one behaviour the wrapper exists for was untested.
That class is invisible to `verify`, to e2e, and to review-by-reading. Mutation testing is the only
mechanism that finds it systematically. (Same family: the eleven ways a green test failed to fail,
`docs/reviews/2026-07-23-p3bc-audit-program.md`.)

**Shape if adopted** (NOT scheduled — spike first):
- `@stryker-mutator/core` + `@stryker-mutator/vitest-runner` as devDeps; runs locally (`npx stryker run`)
  AND in Actions. It is a dev-dependency, not a hosted service.
- **Nightly `schedule:` only, never per-PR** — it runs the suite once per mutant; even with
  coverage-based filtering a 6.7k-test suite is hours on a 4-core runner.
- **Scope to files where a hollow test is dangerous**, not the repo: `src/lib/withTimeout.ts`,
  `src/lib/supabase/invokeWithTimeout.ts`, `src/lib/budget/budgetGate.ts` + the money classifiers,
  `src/auth/policy.ts` (`can()`).
- **Gate on "zero surviving mutants in that set", not a percentage** — a score invites gaming; the set
  is small enough that every survivor is worth reading.
- ⚑ **Do NOT enable the hosted Stryker dashboard** (`dashboard.stryker-mutator.io`) — this repo is
  public and results would leave the org. Local/artifact reporters only.

**Spike first (the real risk):** measure runtime and the *equivalent-mutant* rate on ONE file. Mutants
that cannot be killed become noise, and a gate people learn to ignore is worse than no gate — the exact
failure mode this whole class is about.

### ⚑ ERPNext operational-completeness slate — **tracked as [#562](https://github.com/ariefsaid/PMO/issues/562)** (NOT scheduled)
**Framing (owner, locked `OD-SAR-PMO-IS-THE-UI`): ERPNext runs HEADLESS — the user never opens it, PMO is
the sole surface.** That inverts the usual read-vs-write cost logic here: a *read* the user needs isn't a
"nice enhancement", it's the **only way anyone can see that number at all** (no one can log into ERP to
check) → mandatory-visibility, and cheap. A *write* the user must do isn't optional either — if ERPNext's
own form is invisible, PMO must carry the entry surface. Today the adapter **writes** budget / timesheet-hours /
sales-invoice / payment-entry, but pulls almost **no cost back** — so the headless user is blind to their own
actuals. Effort S/M/L; priority reframed for headless. **None scheduled — this is the demand-ordered slate
after P3.** ADR-0055 authority (PMO = operational read-layer + additive enhancement over the ERP SoT).

- **G1 · Project actuals / cost-to-complete pull** — *read, **S**, priority ⭐⭐ (was "nice", headless makes it
  near-mandatory).* Pull ERPNext's posted per-project cost (costed timesheets, booked PIs, expense claims)
  into the project view. **Without it the budget-variance feature we just hardened compares plan against a
  largely PMO-typed `actual_amount` — and no one can open ERP to see the real figure.** Highest value for
  least risk (read-model, no money-write review). Do this first.
- **G2 · Expense claims** — *entry+read, **M**, priority ⭐⭐ (headless upgrades this from read to a PMO entry
  surface — ERP's claim form is invisible).* PMO-side claim capture → write-through → rolled to project cost
  (completes G1's cost picture). Field/travel-heavy contract orgs live on this.
- **G3 · AP / subcontractor cost** — *sync+read, **M** (UI mostly exists), priority ⭐.* The ADR-0033
  procurement case-folder is PMO-native already; the gap is wiring PO/PI/retention to ERP write-through **and
  reading committed (open PO) + actual (booked PI) cost back** into the project cost view. ~half a project
  org's spend. Cost-half of G1.
- **G4 · Cash / collections** — *read, **S**, priority ⭐.* AR aging exists; extend to collected-vs-outstanding
  + overdue nudges (pull payment status). Headless = the only cash view the user gets.
- **G5 · Milestone / progress billing + retention** — *write-through, **L**, priority: demand-gated but
  NON-optional when a client needs it (PMO is the only billing UI).* Progress claims, retention withheld %,
  milestone-triggered SIs (ERPNext payment schedules); ties CRM contract value → the SI schedule. Highest
  *segment* value, most expensive to build safely (full money-path adversarial review). **Build when a client
  who bills on milestones/retention signs — not speculatively.**
- **G6 · CRM won-deal → Quotation/Sales Order** — *write, **M**, priority ◦.* Won pipeline deal auto-creates
  the ERP Quotation/SO so a won contract is billable without re-keying (quotation kind already partly wired).
- **Tier-4, defer until a client asks:** multi-currency billing · tax templates · fixed assets/equipment ·
  material-to-project stock · change-orders/variations.

**Director's rec:** G1 + G4 (both read-model, S, no money-write review) are the cheapest way to make the
headless user *see their own money* — do them as a "P3.5 read-model" pair before any new write-through. G2/G3
complete the cost picture at M effort. G5 stays demand-gated. Sequencing/effort revisited when a real client's
segment is in front of us.

### ⚑ RIS-parity + CRM-v2 — NOW SEQUENCED under the route map (2026-08-18)
> **No longer a candidate.** The wayfinder route map (GitHub #459, charted 2026-08-18) places this
> program inside milestone 1 (first client live). The batches and the OD-CR-* decisions below stand;
> the **sequence at the bottom of this section was revised** — read that, not the July one.
Source: (a competitor review, kept private)
(four-way comparison: PMO main+dev vs our own RIS-portal-2 vs KANNA-recheck vs Cicle; moat thesis §1).
**Prereq (SATISFIED 2026-08-18):** the integrations program had to land on `main` first. It was
blocked in a three-way loop — parity waited on integrations, integrations' M365 acceptance was parked
waiting on the client's tenant licence, and the day-1 feature cut waited on parity. Owner obtained
client M365 admin access, so the chain runs as designed.
Then, per the standard series loop (grill → spec → …), the candidate queue:
- **Batch A — approvals governance (spine 2, RIS parity):** A1 value-threshold **approval limits**
  (high-value → Executive, Admin-config, server-enforced) [M] · A2 **mandatory rejection comment** +
  submitter notification (timesheets + procurement; verified absent) [S] · A3 **bulk procurement
  approve/reject** (timesheets already bulk) [S] · A4 **edit-and-approve** (audited) [S–M].
- **Batch B — finance depth (spine 4, rides ERPNext P3 read-backs):** B1 **AP aging** (symmetric to
  P3a AR) [M] · B2 **cash-flow forecast** card (overlaps OD-W5-5 cash-position domain — spec together)
  [M] · B3 **budget baseline/version comparison** (variance vs original) [M].
- **Batch C — timesheet ergonomics:** copy-last-week + recent-projects quick-add [S].
- **Batch D — CRM v2 (spine 5 as the front of the thread, NOT horizontal CRM):** D1 ⭐ **M365
  email/meeting capture → CRM activities** (rides `dev` Graph token custody; flagship) [M–L] ·
  D2 **next-action/follow-up reminders** → notification inbox + agent automations [M] · D3 **weighted
  pipeline forecast** (stage-probability × value; verified absent) [S] · D4 **win/loss reasons +
  analytics** (verified absent) [S–M] · D5 **tender/bid tracking** on the pipeline lens [M–L] ·
  D6 **agent CRM assists** (draft follow-ups, account summary; after D1/D2) [S].
- **✅ GRILLED (owner, 2026-07-22) — locked decisions:**
  - **[OD-CR-1] Order = quick wins → CRM → remainder:** first the S-effort wins (D3 weighted
    forecast · D4 win/loss · A2 rejection comments · A3 bulk procurement approve), then **Batch D
    CRM v2 as the main track**, then A/B remainder + C.
  - **[OD-CR-2] D1 M365 capture v1 = manual log-to-CRM** (user picks an email/meeting to log
    against a contact/deal). No background auto-sync in v1; design the data model so auto-sync can
    ship later as a per-org opt-in flag.
  - **[OD-CR-3] Localization = FULL id-ID in this program** (i18n framework + full Bahasa
    translation + IDR first-class). Sequencing (Director): the **i18n seam + locale/currency
    formatting land EARLY** — before new UI batches build on it (retrofit is the expensive part);
    translation content lands last.
  - **[OD-CR-4] Locale model (Director default, revisable at spec grill): per-org default
    language + per-user override** — fits the org_id seam, covers mixed teams.
  - **[OD-CR-5] Currency (owner-revised 2026-07-22): start single currency per org, but
    ARCHITECT FOR MULTI-CURRENCY — fast follow-up is a real need** (even RIS has overseas
    clients). v1 behavior: org setting picks the currency (IDR/USD/…), all org amounts display in
    it (`Rp 1.500.000.000`, no decimals for IDR). **v1 architecture MUST carry the multi-currency
    seam:** a `currency` column on every money table (defaulted to org currency by trigger, like
    `org_id`), all formatting keyed off the record's currency (never a global constant), and
    rollup/aggregation code written to group-or-convert by currency — so the fast-follow
    (per-record currency + FX table for rollups, mixed-currency contracts) is additive, not a
    migration rewrite. **The ERPNext adapter gets the same seam in v1 (owner directive):** every
    money doc written through (SI/PE/PO/PI/quotes) sets `currency` EXPLICITLY from the PMO record
    — never relies on the ERPNext company default — and read-backs (AR/AP aging, actuals) preserve
    the source doc's currency. v1 still pins org currency == ERPNext company currency at connect
    (one currency in practice), but with the field threaded end-to-end the fast-follow (per-record
    currency + FX; ERPNext's native multi-currency + exchange-rate docs) is config, not adapter
    rework.
  - **[OD-CR-6] Parked set confirmed parked:** in-house chat/video (Cicle turf — stays Big-track),
    field photos/forms (KANNA turf), offline/native mobile.
  - **[OD-CR-7 … OD-CR-12] Amendments (owner grill 2026-08-18, route map #459).** The July
    decisions stand except where noted:
    - **[OD-CR-7] Bahasa is a market precondition and the first client goes live in Indonesian.**
      This is what pulls localization in front of go-live rather than leaving it mid-program.
    - **[OD-CR-8] The multi-currency seam (OD-CR-5) rides WITH the i18n seam**, before go-live —
      the last moment the money tables carry no client data.
    - **[OD-CR-9] OD-CR-4 is promoted from a Director default to a settled decision**, and widened:
      **language, number format and timezone** are all org-default-with-per-user-override, surfaced
      on the profile settings page. Number format derives from language with an explicit override.
    - **[OD-CR-10] No date-format setting.** US `MM/DD/YYYY` is ruled out entirely; `dd/mm/yyyy` for
      humans, ISO 8601 `yyyy-mm-dd` for machine surfaces (exports, filenames, API, logs).
    - **[OD-CR-11] Display follows locale; money input is masked, not parsed.** No app-wide
      punctuation convention — a translated UI with foreign number formatting reads as half-done.
      Choosing a convention does not fix input ambiguity, it relocates it to whoever types the other
      one. ⚑ `parseMoneyInput`/`formatCurrency` in `pmo-portal/src/lib/format.ts` assume one locale
      today and must become locale-aware in the SAME change as the masked input, since that helper is
      deliberately the single parse behind both validation and persistence. Detail: #468.
    - **[OD-CR-12] OD-CR-6 amended: PWA un-parks** (installable + offline READS; no offline writes).
      Native mobile, in-house chat, field photos/forms stay parked.
  - **[OD-WO-1..3 · OD-LS-1 · OD-CR-13] Owner grill 2026-08-19 (route map #459 + delivery map #450).**
    - **[OD-WO-1] A project IS the client's commitment; contract is 1:1 with project; NO separate
      Contract record is built.** The project row already carries `contract_value`,
      `customer_contract_ref`, `contract_date` — enrich it, don't shadow it. No migration; the
      SoD-gated `contract_value` setter stays put.
    - **[OD-WO-2] A Work Order is the client's PO for a scoped activity within that commitment —
      REVENUE side, not procurement.** The commitment is a ceiling; work orders draw down against
      it, and **maximising that drawdown is a core part of the PM's job**, so
      `sum(work_orders) / project.contract_value` is a first-class number the app shows. Billing
      hangs off the work order. Procurement/cost surface untouched.
    - **[OD-WO-3] Sub-projects PARKED, not killed** (#470) — revisit trigger: **RIS is live**. Flat
      projects plus the commitment/work-order model express what a package needs; a project tree
      would cost every query, RLS policy and rollup permanently.
    - **[OD-LS-1] RIS day-1 cut** (#453) = the locked sequence, nothing added silently. The quick
      wins (D3·D4·A2·A3) run **alongside and are NOT go-live gates**. **No committed go-live date** —
      gated on the sequence completing. Nothing else was named day-one beyond meetings + Indonesian.
  - **Resulting sequence (REVISED 2026-08-19 — supersedes the 2026-08-18 order):**
    **i18n + currency seam (#468) → first-class tasks (#462) → meeting module (#463) → work orders
    (#471) → Bahasa translation pass → RIS go-live**, with the quick wins (D3·D4·A2·A3) running
    alongside and gating nothing. Then CRM v2 (D1 manual capture → D2 → D6, D5 own spec) →
    B1–B3 + A1/A4 + C.
    **[OD-CR-13] Work orders join the day-1 cut, positioned after meetings** — the PM manages by the
    drawdown number, so shipping without it means RIS tracks their core metric in Excel beside the
    app; landing it before the translation pass also means it is translated once, not twice. Largest
    slip in the sequence to date, taken as an explicit owner call. Contract is no longer a slice
    (OD-WO-1). Rationale for the slices in front of go-live: meetings and work orders are day-1
    client requirements, first-class tasks are the meeting prerequisite, and the owner accepted a
    later go-live for a better product.
  - **[OD-SEED-1..3 · OD-ERP-1..2] RIS seeding + ERPNext timing (owner grill 2026-08-19, #455).**
    - **[OD-SEED-1/2] Spreadsheets only, through the shipped import wizard (ADR-0027)** — not
      one-time scripts. Companies/Contacts/Projects/Procurement already have live Import buttons;
      **budgets are the one missing descriptor (#473)**. One named owner at RIS prepares every sheet.
    - **[OD-SEED-3] From January 2025 (company active since 2025, low volume). Money history goes
      into ERPNext, NOT PMO** — loaded via ERPNext's native Data Import, surfaced in PMO through the
      existing adapter read-models. Full history without anything writing around the SoD/outbox path.
    - **[OD-ERP-1] ERPNext is an immediate FOLLOW, not a go-live gate** — RIS goes live on PMO
      standalone (a topology ADR-0055 already supports), then ERPNext lands with a two-way historical
      sync.
    - **[OD-ERP-2] We self-host ERPNext for RIS**, beside their PMO deployment — not the distribution
      partner, not RIS. ~~No hosted ERPNext exists today, only the local dev bed (#474).~~ **Superseded 2026-09-02 by `DD-OPS-10`: a v16.33 test instance is live on the owner's Oracle ARM VM.**
    - **⚑ Architecture gap surfaced (#475):** ADR-0055 models a client as either employing an external
      system or not — it has **no account of crossing between the two while live**, which is exactly
      what RIS does. The PMO rows written standalone are the only copy and cannot just become a
      read-model. **Designed BEFORE go-live** because it constrains what shipped records must carry
      (customer refs, tax fields, account codes, currency) to be migratable at all; built after.

### ⚑⚑ M365 INTEGRATION — **PARKED on tenant licensing, resumes at RIS** (status re-derived 2026-08-24)

> **WHERE IT ACTUALLY IS — read this before the older notes below, which predate it.**
>
> | | state |
> |---|---|
> | Phase 0 (SSO + entitlement) · Phase 1 (Graph token custody) | **MERGED — PR #333, 2026-07-20. On `main`.** |
> | Operator/client separation (#428) | on `main` (`AC-M365SEP-*`, pgTAP `0178`) |
> | Migrations | `0112`–`0117`, `0151`, `0186` — on `main` and on the cloud DB (level `0210`); edge fn `m365-token-custody` deployed at `59f91bbf` |
> | **M0** baseline verify | ✅ done 2026-08-16 |
> | **M1** live use-leg proof | ✅ **CLOSED 2026-10-14** on the first client tenant (Option B, client-registered app): `/me/drive`, `/me/drive/root/children`, `/sites?search=*` and `/me/drive/items/{id}/versions` all returned data-carrying **200** through `graph_proxy`. Record: `docs/spikes/2026-08-18-m365-use-leg-live-probe.md` § Closure. Found on the way: #1014 (admin-consent URL lacked `scope`), #1016 (operator Features panel can't target another org), #1017 (client self-serve setup). |
> | **M2** doc-linking spec | `docs/specs/m365-onedrive-doc-linking.spec.md` exists |
> | **M3** doc-linking build | **not started — unblocked 2026-10-14 (M1 closed)** — the brief's build-follows-proof rule: the code waits on real Graph response shapes |
> | **M4** coverage debt + promote | not started |
>
> ⚑ **`graph_proxy` has never decrypted a token in anger.** Custody is built and proven; *use* is not.
> ⚑ **DEPLOY GATE SATISFIED 2026-09-07:** every edge function (incl. `m365-token-custody`, `adapter-dispatch`,
> `external-connect`, `_shared`) is deployed at stamp `59f91bbf` and the cloud DB is at `0210`. Nothing on our
> side blocks a live M365 run any more — M1 now waits only on RIS's tenant ([#598](https://github.com/ariefsaid/PMO/issues/598)).
> ⚑ **M365 completion is DOWNSTREAM of RIS go-live, not a prerequisite for it.** M1's data-200 closes
> at the first SPO-licensed tenant, which is RIS.
>
> Brief (SIGNED): `docs/plans/2026-08-16-m365-promote-and-finish-brief.md`.

<details><summary>Older M365 notes (pre-2026-08-24), kept for the detail — check them against the table above</summary>


> **✅ M0 baseline verify (2026-08-16, milestone brief `docs/plans/2026-08-16-m365-promote-and-finish-brief.md` — SIGNED):**
> pgTAP chain PASS (locked, zero parse errors) · full verify 8/8 green · race probe TOCTOU CLOSED in
> BOTH interleavings · deadlock probe legacy REPRODUCED + fixed RESOLVED on BOTH targets. ⚑ Both
> probe fixtures were updated for the `0151` envelope CHECK (the old 1-byte `\x01` placeholder
> ciphertexts are now rejected *by design* — that was fixture rot, not a regression; the failing
> interleaving died at the CHECK, not the guard). Deployed `m365-token-custody` = **v5 @ 2026-07-31
> (post-#365, PRE-#428)** — the live fn still enforces the old operator gate and migrations
> `0152`/`0186` are not on the cloud DB, so **M1's live run requires an owner-gated deploy first**.
> #428's security-battery record located: PR #428 body (3 lenses; security at max thinking,
> SHIP-WITH-FIXES → all fixes applied). Note **#428 CLOSED TBD-2 below** (operator/client split,
> `AC-M365-131` re-specified as `AC-M365SEP-012`) **and TBD-3's scope slice** (`M365_PHASE1_SCOPES`
> already carries `Files.Read.All` + `Sites.Read.All` — verified by content in `initiate.ts`, landed
> in #428) — the TBD list predates it. **M1 remaining = live proof only:** owner-gated deploy →
> RIS admin consent (unverified app, offline-trust model, owner 2026-08-16) → RIS non-Operator user
> connect → real `graph_proxy` + `…/versions` GETs → spike doc.
>
> **✅✅ 2026-08-18 — USE LEG EXERCISED LIVE; M1 PARKED ON TENANT LICENSING (owner: wait for RIS).**
> Fn #428-state deployed (v6→v9) + `0186` pushed; FE promoted `main→production` (`868ab117` — the
> #428 `/integrations` route fixed the post-connect 404); a fresh vendor-tenant connect + the
> **first-ever real `graph_proxy` calls** ran. Verdict (`docs/spikes/2026-08-18-m365-use-leg-live-probe.md`):
> **custody chain CORRECT end to end — incl. the first live auto-refresh + rotation — and Graph
> accepts our token; the vendor tenant has no SharePoint Online license**, so every SPO path is
> `400 "Tenant does not have a SPO license"`. No code defect. #445 closed (#446/#447/#448):
> structured upstream logging permanent, client envelope opaque again, pinned by a new AC-M365-140
> opacity test. AC-M1 data-200 closes at the first SPO-licensed tenant. Product finding graduated
> to the M2 spec: doc-linking needs a legible "no SharePoint on your Microsoft plan" state.
> ⚑ Release-please note: merging the release PR is part of every promote SOP (v0.10.0 PR #432
> deliberately HELD for the M4 promote, owner 2026-08-18).

> **📌 RESUME HERE — cold-start block. A new agent needs nothing but this.**
>
> **State:** everything is **merged to `dev`** and green. There is **no in-flight M365 branch or worktree** —
> nothing half-done to recover. Read the doc-map table below in order.
>
> **⚑ CORRECTION 2026-07-29 — this entry said "the runtime has NEVER contacted Microsoft". That is FALSE.**
> Microsoft **is provisioned** and a **real live connect completed on 2026-07-24 02:20** (owner's own
> account, `arief@gordi.id`): real consent, real code exchange, a real `ms_graph_connections` row holding
> genuine AES-GCM ciphertext. The ADR-0060 **live `security-auditor` gate also ran** on 2026-07-24 and
> found **HIGH-A1** — evidence is the header of `supabase/migrations/0151_m365_ciphertext_envelope_check.sql`.
>
> **Split the runtime into two legs — they have very different status:**
>
> | Leg | Status | Evidence |
> |---|---|---|
> | **Connect** (consent → code exchange → encrypt → store) | ✅ **proven against real Microsoft** | the 2026-07-24 02:20 row |
> | **Live security-auditor gate** (ADR-0060, old TBD-2) | ✅ **ran; found HIGH-A1; closed** | `0151` header |
> | **Use** (decrypt → Graph call, i.e. `graph_proxy`) | ❌ **never once succeeded** | see below |
>
> **Why the use leg is still unproven:** the one live token we ever held was **structurally undecryptable**.
> `#333` shipped `callback.ts` passing a raw `Uint8Array` as a `bytea` RPC arg; supabase-js JSON-encodes RPC
> args, so it was stored as the ASCII of `{"0":12,…}` and `deserializeEnvelope` read `{"0":123,"1` as the IV.
> The row was revoked in Entra and **deleted**, not re-minted. `#365` (2026-07-24 11:23, ~9h later) landed the
> fix — `toByteaParam`/`fromByteaValue` in `crypto.ts` plus `0151`'s CHECK constraints as a loud backstop —
> **but that fix has only ever run against mocked `fetch`.** No post-fix reconnect exists in git or docs.
> ⚑ This was a **real defect in merged code, not a stale deploy** — check the commit dates before re-diagnosing.
>
> **HIGH-A1 class re-check (2026-07-29, owner-requested): CONTAINED — exactly one site, and it is fixed.**
> `bytea` appears in the whole schema only as the params of `m365_upsert_connection` / `m365_refresh_connection`
> (`0115`). Every other `Uint8Array` in `supabase/functions/` is local (hashing, random bytes, stream chunks,
> blob reads) and never crosses a supabase-js RPC boundary. There is no second instance to find.
>
> **Your FIRST action:**
> 1. Verify what is actually **deployed** — `supabase functions list` — and confirm `m365-token-custody` is at
>    or past `#365` (and ideally `#397`). A deploy predating `#365` will reproduce HIGH-A1 on the next connect.
> 2. Re-run **Connect once** (secrets and admin consent are already provisioned — no new Entra setup) and make
>    **one `graph_proxy` GET against `/me/drive`**. Record it as a spike doc. That closes the use leg.
> 3. *Then* build OneDrive doc-linking. Its browse step **is** `graph_proxy` — the one path the live run
>    never reached — so building first risks reworking both layers, which is what its gate was written to avoid.
>
> **Prove the surface still works before you change anything** (all four; the machine is shared, so wrap DB
> work in the lock and chain reset+test as ONE hold):
> ```
> scripts/with-db-lock.sh bash -c 'supabase db reset && supabase test db'   # expect Result: PASS
> bash scripts/m365-race-probe.sh        # expect: TOCTOU CLOSED in BOTH interleavings
> bash scripts/m365-deadlock-probe.sh    # expect: legacy REPRODUCED + fixed RESOLVED, both targets
> cd pmo-portal && npm run verify        # full suite + build
> ```
> ⚠️ If the Supabase stack wedges, `supabase stop` then
> `supabase start -x vector,imgproxy,studio,realtime,logflare,supavisor`.
> ⚠️ Unrelated tests failing on **5s timeouts** are almost certainly another worktree running vitest
> concurrently — re-run the named failures in isolation before believing them (backlog track **T2**).
>
> ~~**Do NOT touch**~~ **(SUPERSEDED 2026-07-23 — both are MERGED; `feat/task-model-fields` is BEHIND `dev`
> with byte-identical content. Treat neither as live work.)** the ERPNext P3 branch, `feat/task-model-fields`,
> PR #346, and the ~15 `agent-*`/`wf_*` worktrees. M365 owns only `supabase/functions/m365-token-custody/`,
> `pmo-portal/src/lib/m365/`, `components/integrations/`, migrations `0106–0117`, pgTAP `0144–0154`, and
> `scripts/m365-*-probe.sh`.
>
> **Before you touch the write-guard, the cascade, or the lock order:** the two probes are NOT optional and
> pgTAP cannot replace them (it runs in a single transaction and cannot express a two-session race).

**Status in one line: the whole backend + the connect UI are on `dev` and green, and a real Microsoft connect
completed 2026-07-24 proving the connect mechanics — but `graph_proxy` has never decrypted a real token, so no
Graph data has ever reached PMO, and the code still collapses operator and client into one role, so there is no
client-side path to exercise in any tenant.**

> **⚑⚑ OWNER RULING 2026-07-30 — the connection belongs to the CLIENT's Microsoft 365, and client users make it.**
> Full reasoning: the second amendment in [ADR-0063 §3](adr/0063-microsoft-365-integration-architecture.md).
> Four layers, four owners: Operator entitles the org · the **client's Microsoft admin** consents to the app in
> their tenant · **any client user** who browses grants their own delegated token · the **client PM** binds a
> project to a SharePoint document library (`can('edit','project')`, no approval step — they can only bind a
> library their own Microsoft account can already read).
> **Forced, not preferential:** `callback.ts:123` asserts `id_token.tid === env.m365TenantId`, so pointing that
> secret at a client's tenant makes an Operator connect impossible. Operator-gating and client-tenant connection
> cannot both hold. **`graph_proxy` must de-gate from Operator to "member of an entitled org"** — it already
> loads the caller's own connection row (`proxy.ts:69`), so per-user permissions are plumbed; only the gate
> blocked them. This widens a security-audited boundary → needs its own `security-auditor` pass, and
> `AC-M365-131` (which asserts the OLD rule) must be re-specified, not deleted.

**Doc map (every M365 doc, so none orphan — read in this order):**
| Doc | What it is |
|---|---|
| [`docs/microsoft-365-integration.md`](microsoft-365-integration.md) | The vision / capability map. Start here. |
| [ADR-0063](adr/0063-microsoft-365-integration-architecture.md) | Integration architecture (auth≠authz, two-switch, Graph-follows-ADR-0055) |
| [ADR-0064](adr/0064-entra-app-registration-topology.md) | Entra app topology — **Option C**, per-client app in the vendor tenant |
| [ADR-0060](adr/0060-microsoft-graph-token-custody.md) | The 10 binding token-custody controls + the mandatory live security gate |
| [Phase-0 spec](specs/m365-phase0-foundation.spec.md) · plan (2026-07-14, in git history) | SSO + entitlement + the card |
| [Phase-1 spec](specs/m365-phase1-graph-token-custody.spec.md) · plan (2026-07-15, in git history) | The token-custody runtime |
| [**OneDrive doc-linking spec**](specs/m365-onedrive-doc-linking.spec.md) | ⏸️ **NOT BUILT** — the next feature; 22 ACs, `AC-M365DOC-0xx` |
| [Security audit record](spikes/2026-07-15-m365-phase1-security-audit.md) | All 4 adversarial rounds, verbatim |

**Shipped (merged to `dev`):** PR **#333** (Phase-0 + Phase-1 custody) · **#337** (connect wiring +
`connection_status`). Branches/collector deleted. Migrations **`0106–0117`**, pgTAP **`0144–0154`**, edge fn
`supabase/functions/m365-token-custody/`, FE `pmo-portal/src/lib/m365/` + `components/integrations/`.
- **✅ Phase-0** — Sign in with Microsoft (`azure` OAuth; auth-only, authz stays invited-`profiles`+RLS),
  provisioning hardening (graceful not-provisioned state), `m365_integration` entitlement (Operator switch,
  default-off) + `M365ConnectionCard` (two-switch gate, disabled stub). Battery green (spec APPROVE ·
  security SHIP-WITH-FIXES · quality APPROVE-WITH-FIXES → fixes applied).
- **✅ Phase-1 token-custody runtime** — edge fn `supabase/functions/m365-token-custody/` (ADR-0039 pattern:
  Node-testable DI handlers + thin `Deno.serve` index): PKCE initiate → callback code-exchange →
  AES-256-GCM encrypt → store → Graph proxy (server-side decrypt, data-only responses) → refresh rotation +
  reuse-detection → revoke → audit via the `audit_m365_event` SD wrapper. Store `ms_graph_connections`
  (RLS forced, zero policies, ciphertext-only) + `m365_pkce_states` (single-use, TTL, swept).
- **⚑ SECURITY: 4 Luna (gpt-5.6-luna:max) rounds → `SHIP-WITH-FIXES`, all fixes applied.** Full record:
  `docs/spikes/2026-07-15-m365-phase1-security-audit.md`. R1 BLOCK (Critical: cross-account consent-phishing
  harvest; cascade wired to nothing) · R2 BLOCK (Critical: **empirically reproduced** MVCC callback/lifecycle
  race) · R3 BLOCK (**reproduced a real deadlock**, disproving the Director's "deadlock-free" claim; + a
  regex-escape bug that would have installed NONE of the hardening) · **R4 SHIP-WITH-FIXES** (no High/Critical;
  disabled-user + disentitled-org bypass rejected LIVE with 42501). Controls: id_token `tid` assertion,
  **TOFU + enforce-on-reconnect `oid` binding (owner 2026-07-17)** with a write-once DB trigger, a locked
  write-guard (resurrection structurally impossible), ONE global lock order (profiles→org_features→connection)
  via SD RPCs with `service_role` direct-DML revoked, offboard/disentitlement cascade + triggers + one-time
  audited scrub. Probes: `scripts/m365-{race,deadlock}-probe.sh` (two-session, fail-before/pass-after).
  **⚑ Lesson: every defect across all 4 rounds passed the happy-path pgTAP AND the full verify — tests alone
  would have shipped all of them.**
- **⚑ Migrations RENUMBERED TWICE onto dev (2026-07-17):** M365 was cut from a stale base and numbered
  0096–0107, colliding with dev's ERPNext 0096–0103 → renumbered to 0104–0115. Then the **H4 grants work
  merged to `dev` (#336)** taking migrations `0104`/`0105` + test `0142` — the exact numbers — so M365 was
  renumbered AGAIN to **`0106–0117`**, test `0142`→**`0154`** (`0143–0153` were already unique; note
  `0034/0052/0066` duplicate pgTAP prefixes pre-exist on dev, so test numbers are not ordering-critical —
  migrations are). **⚠️ Lesson: GitHub reported PR #333 `MERGEABLE`/`CLEAN` the whole time — git only sees
  different FILENAMES, so a green mergeable status does NOT catch migration-number collisions. Check
  `ls supabase/migrations | sed -E 's/^([0-9]{4})_.*/\1/' | sort | uniq -d` before merging any branch that
  adds migrations.** Cross-refs rewritten in M365 files only; non-M365 refs (0064/0070/0075/0076/0079/0080)
  + the 32 `AC-M365-1xx` ids verified untouched; `docs/spikes/` deliberately left as the historical record.
- **✅ Connect UI wired (#337)** — `M365ConnectionCard` is no longer a stub: Connect → `initiate_connect` →
  **top-level** redirect to Microsoft consent → callback consumed once + query-param cleared → Disconnect
  behind a destructive `ConfirmDialog`; the whole `M365ErrorCode` taxonomy mapped to human copy; in-flight
  guard; **no token/`oid`/raw error ever reaches the DOM**. Client transport `src/lib/m365/connectClient.ts`.
- **✅ `connection_status` action (#337)** — wiring exposed a real defect: `ms_graph_connections` is RLS-forced
  with ZERO client policies (by design), so the browser could never learn a connection existed and a connected
  user was permanently shown "Not connected". Added a **read-only** action reusing the identical gate chain
  (verifyCallerJwt → RLS-scoped org → real-JWT Admin → entitlement), own-row scoped, **explicit column
  allowlist** `status, connected_at, last_refresh_at, scopes` — ciphertext/`key_id`/`oid`/tenant are never even
  *read from the DB*, so a future schema column cannot leak by default. No writes, no RPCs, **no locks** (so it
  cannot perturb the global lock order).

#### ✅ CLOSED 2026-07-24 — was TBD-2, kept for provenance
- **`security-auditor` pass on the LIVE flow** — DONE 2026-07-24, ADR-0060 gate. It **found HIGH-A1** (the
  mis-marshalled `bytea` envelope), which was then fixed in `#365`. The gate paid for itself on its first run.
- **Live deploy + ONE proven connection** — the connect *mechanics* are proven and remain proven: a real connect
  completed 2026-07-24 02:20 and Microsoft is provisioned (KEK, client secret/id, a concrete tenant GUID,
  allowlisted redirect URI). ⚑ **Do not read the test tenant as a design signal (owner, 2026-07-30):** the vendor
  tenant (`gordi`) is the natural place to test mechanics — idle, owner-controlled, and where the app
  registrations live — and a client tenant (`RIS`) is the natural place to test the real shape. Both are
  legitimate and both have been used. What remains open is *not* the tenant choice: it is `graph_proxy` (never
  exercised) and the operator/client separation the **code** does not yet express. See TBD-2/TBD-3.

#### ⏸️ TBD — ⛔ STALE LIST (pre-2026-08-24): TBD-1 is confirmed (fns at `59f91bbf`), TBD-2/3 shipped as #428 — the table above is the only current status

_Kept for the reasoning only._

1. **Confirm the DEPLOYED `m365-token-custody` is at or past `#365`** (`supabase functions list`). Anything
   older still contains HIGH-A1 and will corrupt the next connect. Cheap, and it must precede everything.
2. **⭐ Make the code express the operator/client split** — the standing intention throughout, which the shipped
   gate does not implement (owner, 2026-07-30). `graph_proxy` + `initiate_connect` de-gate from Operator to
   "member of an entitled org"; Operator keeps entitlement. **This is the priority item and it is independent of
   which tenant anything connects to** — today there is no client-side path to exercise in *any* tenant, so it
   blocks TBD-3. Requires a `security-auditor` pass (it widens an audited boundary) and `AC-M365-131` must be
   **re-specified**, not deleted (it asserts the old rule). Mutation-check: a disentitled org or a non-member is
   still rejected. Reasoning: ADR-0063 §3, second amendment.
3. **Add the SharePoint scopes, get client tenant admin consent, then ONE reconnect as a NON-Operator user +
   ONE `graph_proxy` GET against a real SharePoint library.** The real remaining gate. Three parts, all needed:
   - `M365_PHASE1_SCOPES` (`initiate.ts:17`) gains `Sites.Read.All` + `Files.Read.All`. `Files.Read` alone
     cannot read a SharePoint library — Microsoft 403s, and our path gate already permits `/sites`, so it fails
     at Microsoft rather than at our door (the confusing kind).
   - Those are delegated permissions **requiring tenant admin consent**; a PM cannot grant them. One-time, per
     client tenant. This is the price of SharePoint-primary (owner 2026-07-29), not an implementation detail.
   - The connect must be made by a **non-Operator** user — that is the path no run has ever exercised, and it
     only becomes possible after TBD-2. Which tenant it runs in is the owner's call per test (`gordi` for
     mechanics, `RIS` for the real shape); the *actor* is what matters here, not the tenant. Record it as a spike doc.
   - **While you are there, also `GET …/versions` on a real item** — ADR-0071 §9 needs to know whether Graph
     exposes a browser-openable URL per version or only version *content*. Answer it before the data model is fixed.
4. **M365 document linking** — [spec written, NOT built](specs/m365-onedrive-doc-linking.spec.md), and now
   **materially out of date**: it is OneDrive-only, drift-free, and assumes an Admin/PM can call `graph_proxy`.
   Needs a revision for SharePoint-primary + site/library browse + the ADR-0071 drift model + version pinning +
   the project↔library binding. **Build follows (3)**: its browse step *is* `graph_proxy`, the one path no live
   run has ever reached.
5. **An M365 e2e is OWED.** `docs/specs/m365-phase0-foundation.spec.md` §5 deliberately shipped no Phase-0 e2e
   and promised the entitle → card → connect journey would "graduate to one e2e in Phase 1 when the live connect
   ships". Live connect shipped 2026-07-24; `pmo-portal/e2e/` still contains **no M365 spec**. Not doc rot — a
   real coverage debt. Note the journey's *actor* changes with the 2026-07-30 ruling.
6. Later (vision §3.3+): Teams, Outlook/Calendar, in-app browse/preview, Entra-group→role provisioning.

#### ⚑ GOTCHAS — hard-won, do not rediscover
- **The runtime HAS contacted Microsoft — but only on the connect leg** (2026-07-24; see the correction at the
  top of this entry). Every Phase-1 test still mocks `fetch`, and `graph_proxy` has **never** decrypted a real
  token. 4 security rounds + 1,600 pgTAP + 5,400 unit tests prove the custody *model* (encryption, RLS, races,
  deadlocks, lifecycle deletion); they prove **nothing** about real Graph responses. Expect surprises on the
  first real `graph_proxy` call — that is exactly what gate (2) buys.
- **A green suite shipped HIGH-A1 to a live tenant.** The mis-marshalled `bytea` passed 4 adversarial security
  rounds, the full pgTAP suite and the full verify — because every test mocked the boundary where it broke.
  It was caught by a **migration refusing to apply** against real data. Corollary: a constraint that fails loud
  on production data is worth more than another test against a mock.
- **`common`/`organizations` will silently never work** — see TBD-1. Use a concrete tenant GUID.
- **Tests alone would have shipped every one of the 4 security defects** (two Criticals, a reproduced deadlock,
  and a wrong "deadlock-free" claim by the Director). They ALL passed the happy-path pgTAP *and* the full
  verify. Adversarial review is what caught them — budget for it on any security-critical surface.
- **A green "mergeable" does NOT catch duplicate migration numbers** (git compares filenames). Bit this
  program **twice**. See backlog track **T1** for the proposed CI gate.
- **A linked OneDrive doc will be a URL, not a token-mediated stream** — Microsoft stays the permission
  authority, so a linked row must stay visible even when the connection is stale/revoked (spec §3.4).
- **Our scope gate permitting a Graph path ≠ Microsoft granting it.** `scopeCoversPath` allows GET under
  `/me/drive`,`/drives`,`/sites` with `Files.Read`; SharePoint libraries still need admin-consented
  `Files.Read.All`/`Sites.Read.All` or Microsoft 403s (surfaced as `GRAPH_ERROR`).
- **Two probes exist and must stay green** — `scripts/m365-{race,deadlock}-probe.sh` are two-session concurrency
  probes with fail-before/pass-after semantics. pgTAP runs in ONE transaction and **cannot** express these races;
  if you touch the write-guard, the cascade, or the lock order, run the probes, not just the suite.
- **⚠️ ADR NUMBER COLLISION (debt, not M365-specific):** three ADRs are numbered **0059**
  (`entra-app-registration-topology`, `external-admin-connect`, `pmo-sot-with-external-side-mirror`) and two are
  **0058** (`microsoft-365-integration-architecture`, `erpnext-money-idempotency-outbox`) — same root cause as
  the migration collisions (parallel agents numbering off stale bases). So a bare "ADR-0059" is **ambiguous**;
  always cite ADRs by *filename* in M365 docs. NOT renumbered here: 0058 is cited in ~55 files and 0059 in ~21,
  spanning other programs' work — that is an owner-level call, not a side effect of an M365 doc pass.

</details>

### 2026-07-10 — IG backend-checklist audit (@web_pros "Vibecoding a Backend?") → 2 findings
Audited the PMO backend against the post's 15-item shipping checklist + security/scale/production slides.
Result: **12/15 solid, exceeds on authz/secrets/testing**; 3 deliberate skips (Redis cache, ORM, Docker —
YAGNI at single-tenant scale). Two real gaps, prioritized:

- **P1 — request-rate limiting on public/expensive edge fns. ✅ PR'd to `dev` (feat/edge-request-rate-limit).**
  `creditRateGuard` bounds SPEND but there was **no request-FREQUENCY limit** on the public edge fns beyond
  Supabase platform defaults — a burst can't drain credits (reserve_credits closes that) but CAN burn
  invocations + upstream OpenRouter latency; admin-invite abuse can email-bomb. Fixed-window limiter —
  mig `0091_request_rate_limit.sql` (`request_rate_counters` unlogged + RLS force/no-policy;
  `rate_limit_hit(key,limit,window)` SECURITY DEFINER, service-role grant) + shared
  `_shared/requestRateGuard.ts` (fail-OPEN — availability defense, opposite of the credit guard) + wired
  into `agent-chat/index.ts` (post-JWT, keyed `agent-chat:<userId>`, 20/min default via
  `AGENT_RATE_LIMIT_PER_MIN`, 429 + Retry-After). Tests: pgTAP `0140` (9 assert, AC-RL-002..006) +
  `requestRateGuard.test.ts` (6, AC-RL-001). Verified: pgTAP 9/9, vitest 6/6, full `npm run verify` green,
  `deno check` clean. **Supersedes the older scattered "agent-chat rate-limit" Med.** Fast-follows
  **✅ DONE** (PR #304): `compose-view` (model spend, `COMPOSE_RATE_LIMIT_PER_MIN` def 20) +
  `admin-invite-user` (email/user abuse, `INVITE_RATE_LIMIT_PER_MIN` def 10, throttle placed AFTER
  authorization so FR-INV-004 holds — service_role never exercised for an unauthorized caller).
  `health` left unthrottled deliberately (cheap, no spend). Cron fns (`agent-dispatch`,
  `telegram-notify`) are secret-gated, not public — out of scope.
- **P2 — error monitoring: PostHog Error Tracking (NOT Sentry — correction 2026-07-10).** The earlier
  "needs a Sentry-class tracker" framing was WRONG: PostHog *is* the error tracker, already integrated,
  and the **frontend already runs it** — `window.onerror`/`unhandledrejection` (`AnalyticsProvider`) +
  React `ErrorBoundary` → `posthog.captureException`, privacy-redacted (`before_send`), `safeTrack`-wrapped.
  So no Sentry, no new dep, no external account. **✅ Server-side half wired (PR #305):** the universal
  edge-fn logger `logStructuredError` now fire-and-forget fans every error into PostHog Error Tracking via
  `_shared/posthogError.ts` (guarded no-op outside Deno / without `POSTHOG_PROJECT_KEY`; sends only the
  error CODE + fn + non-secret contextId/orgId). Client + server errors now share one issues view.
  **Deploy step (owner, on GO):** set `POSTHOG_PROJECT_KEY` (the phc_ ingestion key, 1Password
  `pmo-posthog-token`) as an edge-function secret in the Cloud project — until then the forward is a
  silent no-op (error_events + Telegram unaffected). `error_events` retention/completeness remains a
  minor separate Med.
- **Plus — PostHog dashboards BUILT (separate deferred item, done this session).** ✅ 3 dashboards /
  19 insights live in project `465502` (Agent adoption+reliability · Auth login health · Product
  usage+friction), provisioned **as code** from the typed event catalog. PR #303
  (`feat/posthog-dashboards`), script `scripts/posthog/provision-dashboards.mjs` (idempotent,
  upsert-by-name), docs `docs/posthog-dashboards.md`. Write-scoped key = 1Password `posthog-personal-api`
  (`phx_`). Partly addresses the GTM observability-floor "PostHog dashboards" line below.

### ⚑ OPEN feature tracks (owner-scope-gated — NOT started) — entitlements **tracked as [#563](https://github.com/ariefsaid/PMO/issues/563)**
> Rescued 2026-07-25: these were buried inside a 383-line section titled *"AGENT EXPERIENCE LAYER —
> HANDOFF STATE"*, so nothing about the heading suggested live feature work was inside. They are
> open items, not history.

- **Feature entitlements / per-org gating (owner-decided 2026-06-15, BACKLOGGED)** — deactivate features per
  org ("not every company needs Incidents") on the *same axis* that later becomes paid tiers. **Decision of
  record (owner):** build the **entitlement seam + per-org toggles**; **UI-hide now, server-enforce later**
  (defer RLS per feature until it becomes a paywall); **NO billing/Stripe** yet. **First build:** `org_features`
  table (`org_id`,`feature_key`,`enabled`) + a feature registry (`incidents`,`crm`,`procurement`,`timesheets`,
  `import_export`,…; core never-gated = Projects/Dashboard/Approvals/Admin) + `org_has_feature(key)` SQL fn
  (ships now, *unused by gated tables* — the later-enforcement hook); FE `useFeature()`/`<FeatureGate>` mirroring
  `usePermission`/`<CanWrite>` gating **rail item + route (redirect, not just hidden nav) + affordances**; an
  Admin `/administration` "Features" toggle section. **Hold-the-line even in UI-first:** `org_features` itself
  gets real RLS (read-own-org, **admin-only write**); disable = **hide, never destroy** (re-enable restores).
  **Deferred:** `plans`/`plan_features`, billing, and the `AND org_has_feature(...)` RLS on each gated module.
  Orthogonal to RBAC (entitlement = per-*org* feature; RBAC = per-*role* action) — both UX-gate + (eventually)
  RLS-enforce. **Own issue via full loop** (grill → spec → **ADR-00NN** [pre-assign] + plan → TDD → 3 reviewers →
  mockup+design-review for the Admin toggle/gated nav → ship). The ADR must record the UI-first bypass risk
  explicitly. May expand the registry once the owner's broader app feedback lands.
- **Commitment-governance (OD-W5-5)** — (a) a server-enforced **PO-commitment approval gate** (distinct
  authority signs off the order commitment vs budget+cashflow before PO): new state-machine state + RPC +
  ADR; (b) a **cash-position/cashflow data domain** (opening balance, in/out-flows, runway — none exists
  today). Spec together.
- **Admin RBAC config engine (OD-PROC-6)** — configurable roles + access; re-enables Engineer-as-manager
  approvals (OD-W2-2, currently FE-off / RPC-dormant). Also the home for per-category document access
  (OD-DOC-4). The B2B-multitenancy bridge.
- **Reports module** — `/reports` is a placeholder; needs owner definition (read-only dashboards/exports).
  Export affordances (Sales, board pack) route here.
- **Design-system normalization (H2/H4)** — full arbitrary-px-spacing sweep + off-scale-font normalization
  (only a scoped subset done in the coherence wave); touches dozens of components → own track with a rendered diff audit.
- **Later spines:** Revenue/AR (progress billing, retention, change orders — spine 4; ties into milestones),
  Resources/Assets (spine 8), Service/O&M (spine 9). See `docs/roadmap-spines.md`.


## ▶ OPEN debt / follow-ups (tracked, none mandate-blocking)

### Edge-function operationalization + versioning (from the agent epic + ADR-0042)
- ~~**Edge-function prod deploy step**~~ ✅ done: `scripts/stamp-edge-fns.sh --project-ref <ref>` deploys all functions with the git SHA baked in (verify via `/functions/v1/health`); `OPENROUTER_API_KEY` is set on the cloud project. Procedure: `docs/environments.md` § Edge Functions.
- **Local edge-function dev enablement** [Low, done — scaffolding]: `supabase/functions/.env.example` +
  the `functions serve` runbook (`docs/environments.md`). Live end-to-end agent testing needs a **local
  session** (this container has `[edge_runtime] enabled=false` + no `deno.land`/API key). Not automatable here.
- ~~**`release-please` automation**~~ ✅ done (`.github/workflows/release-please.yml`; cut v0.10.0 via PR #432). ⚑ Package path is `pmo-portal/`, so DB-only promotes do not bump — #611.
- ~~**`VITE_APP_VERSION` in-app surfacing**~~ — **DONE** (verified 2026-08-06: `__APP_VERSION__` via
  `vite.config.ts`, `AppVersion.tsx` renders `vX.Y.Z · <sha>`; stale-ledger sweep).

### Deferred-debt ledger from the 2026-06-14 `dev` burst (fold in before promote where noted)
- **Procurement attachments — 2 LOW pgTAP regression assertions** [Low, security-acked on #94]: add (a) an explicit
  `org_id=B` override-insert test (caller in org A supplies `org_id=B` → expect `42501` from WITH CHECK) and (b) an
  anon-read=0 assertion on the three `procurement_*_files` metadata tables. Code is provably safe (stamp-trigger guard
  mirrors 0015 + force-RLS); these only pin the regression. **Migration 0028 is unshipped to prod — fold in before promote.**
- ~~**Projects xlsx Export opt-in**~~ — **DONE** (verified 2026-08-06: `pages/Projects.tsx:560` renders
  `<ExportButton entity="Projects">`; stale-ledger sweep).
- ~~**B-MIN-1 noun consistency**~~ — **RESOLVED by CW-1** (one noun "Project" + one create-verb, coherence wave).
- **Detail-page metric-tile strip clips a tile @390** [Low, pre-existing]: project/procurement detail metric tiles render
  as a horizontal-scroll strip with the right-edge tile cut (no page overflow, no content loss). Pre-existing; surfaced by
  Wave-0 audit, outside its scope.
- **S-Curve actual model = single as-of-today point** (OBS-SC-001 / ADR-0025) [Low, by design]: no per-date actual history
  exists; a future `project_milestones.completed_on` (or progress-history) migration upgrades the actual to a stepped curve
  with **no FE rewrite** (`buildSCurve` already consumes a `{date, cumulativePct}` list).
- **Procurement attachments v1 scope** [Low]: quotation/GR/VI phases only; **PR/PO-header attachments + legacy
  `procurement_quotations.file_url` backfill** deferred (ADR-0023).
- **Kanban status-dot color reuse** [Minor]: Won + Close Out share the green status dot (disambiguated by label) — assign
  distinct DESIGN.md status tokens.
- **Coherence wave minor follow-up** [Low]: two residuals to land in a follow-up PR — sticky action zone + procurement
  header Edit button. *(The "No deals in <stage>" copy leak is DONE — `coherence-cw-cleanup.test.tsx` pins it;
  verified 2026-08-06.)*
- ~~**Pre-existing TZ flake**~~ — **DONE** (verified 2026-08-06: AC-803 uses `Date.UTC` construction;
  stale-ledger sweep).

### ⚑ TEST + BRANCH INFRA UNDER PARALLEL AGENTS (2026-07-22, Director — evidence from the M365 session)
**Why this is its own track:** the repo went from a handful of worktrees to **~15 concurrent agent worktrees**
during one session. Every item below cost real time, produced a *false* signal (a green that lied or a red that
lied), and **will recur** — they are all consequences of parallelism, not of any one branch. Ordered by how
badly each misleads.

> **STATUS 2026-07-22 (branch `chore/test-infra-parallelism`).** Shipped: **T1 complete**
> (`check-migration-collisions.sh` CI gate already existed; **`scripts/renumber-migration.sh`** added —
> auto-rewrites filename-form refs, **hard-fails if the sweep silently no-ops**, lists bare-form refs for
> manual review rather than corrupting unrelated 4-digit numbers) · **T2** (**`scripts/with-test-lock.sh`** —
> a machine-global lock so only one full vitest suite runs at a time; the three lock wrappers now share
> **`scripts/lib/flock-run.sh`** instead of being three copies, with a documented **`erpnext → db → test`**
> acquisition order) · **T4** (**`scripts/supabase-start-lean.sh`**) · **T3 mitigation only** — the chained
> one-hold recipe is now the documented default in CLAUDE.md.
> Proof: `node --test scripts/parallel-infra.test.mjs` (8 tests), **mutation-checked in both directions** —
> swapping `LOCK_EX`→`LOCK_SH` makes the serialisation test interleave, and sabotaging the sed sweep makes
> the renumber guard fail.
>
> **STILL OPEN — T3's real fix: give each worktree its OWN database** (per-worktree Supabase port/project id).
> The lock only *serialises* access to one shared Postgres; it cannot stop schema drift between two agents'
> resets. That single change retires T3 outright and takes most of T2's pressure with it. Deliberately out of
> scope here — it is an environment change affecting every agent at once.
> **T5/T6 stay as written**: they are judgement lessons (verify-by-content-diff; the zsh no-op sweep) — though
> T6's trap is now encoded in `renumber-migration.sh` rather than left to memory.
>
> **Cross-family review (gpt-5.6-luna, `--thinking max`, 2026-07-22) — no Criticals; 3 confirmed defects FIXED:**
> (a) the sweep matched the bare prefix `NNNN_`, so renumbering migration 0052 would have rewritten **7
> unrelated `supabase/tests/0052_*.test.sql`** references — prefix reuse in pgTAP is *deliberate and tolerated*.
> It now matches the full basename `NNNN_<slug>`. (b) `git mv` staged the rename while the `sed` edits stayed
> **unstaged**, so a plain `git commit` shipped a half-applied renumber; everything is staged now. (c)
> `supabase-start-lean.sh` was committed non-executable. Both (a) and (b) have regression tests, each
> mutation-checked. Also: the documented lock order was **flipped to `erpnext → db → test`** to match the live
> P3c runbooks, which already nest erpnext outermost — a documented order that contradicts real call sites is a
> deadlock waiting to happen. The infra tests now run in CI's `verify` job.
>
> **Accepted / still open from that review:** bare `npm run verify` stays lock-free (CI is a single dedicated
> runner); **`npm run verify:locked` is the shared-machine entry point**, so the lock is opt-in *by design* and
> relies on agents following CLAUDE.md · the renumber remote-safety check is prefix-based, so it can
> false-refuse when another branch holds the same prefix (override `RENUMBER_FORCE=1`) and cannot detect a
> migration applied only to a local DB · the lock tests use fixed 150/300 ms settle waits, which could flake
> under extreme load · `with-erpnext-lock.sh` and `supabase-start-lean.sh` have no direct test coverage.

- **T1 — `MERGEABLE`/`CLEAN` does NOT catch migration-number collisions** [High, BURNED US TWICE].
  Git compares *filenames*, so two branches adding `0104_a.sql` and `0104_b.sql` merge "cleanly" and leave
  duplicate numeric prefixes in `supabase/migrations/`. Hit twice in one session: M365 vs dev's ERPNext
  (`0096–0103`), then M365 vs the merged H4 grants work (`0104`/`0105`) — GitHub reported CLEAN throughout
  **both** times. Detection today is a manual command; it should be a **CI gate on every PR that adds a
  migration**:
  `ls supabase/migrations | sed -E 's/^([0-9]{4})_.*/\1/' | sort | uniq -d` → fail if non-empty.
  (Note pgTAP duplicates are tolerated — `0034/0052/0066` pre-exist — because test files have no ordering
  semantics. Migrations do. Gate migrations only.)
  **Bonus fix:** renumbering is currently hand-rolled `git mv` + a cross-reference sweep (comments cite
  migrations by number, and a stale reference in a *reversibility* note actively misleads a rollback). A
  `scripts/renumber-migration.sh` would make this safe and repeatable.
- **T2 — the unit suite is not parallel-safe: 5s timeouts + a shared machine** [High, recurring, produces
  FALSE REDs]. `npm run verify` is ~5,400 tests with 5s per-test timeouts. When another worktree runs vitest
  concurrently, **unrelated** tests fail on timeout — observed 4× in one session, a *different* test set each
  time (`authFloorAnalytics`+`PanelEditorForm`, then `ProjectFormModal`, then `Companies.pushRouting`+
  `authFloorAnalytics`), **every one passing in isolation**, with run timings blowing out to
  `environment 1541s / import 1774s`. The tell that it is contention and not a regression: **a real regression
  fails the same test deterministically; contention moves.** Options: raise the timeout for render-heavy
  jsdom tests, cap `poolOptions` threads, or (best) a machine-level **test lock** mirroring
  `scripts/with-db-lock.sh` so only one full suite runs at a time. Until then the rule is: *re-run the named
  failures in isolation before believing them* — and CI on a clean runner is the authoritative answer.
- **T3 — the shared local Supabase DB can drift mid-run even under the lock** [High, produces FALSE REDs
  *and* FALSE GREENs]. `with-db-lock.sh` serialises commands, but a reset in worktree A between worktree B's
  `db reset` and its `supabase test db` leaves B testing a **different schema than it migrated**. Observed:
  the grants agent's suite failed against a schema missing its own migration (82 aborted tests) and passed
  once re-run as a single lock hold. Mitigations: always chain as ONE hold —
  `scripts/with-db-lock.sh bash -c 'supabase db reset && supabase test db'` (make this the documented
  default everywhere, incl. CLAUDE.md) — and longer-term give each worktree its **own DB** (per-worktree
  port/project) so agents stop sharing one Postgres at all. That single change would retire T3 outright.
- **T4 — heavy concurrent runs OOM the machine** [Medium]. A full `verify` + a pi build + other worktrees'
  vitest exhausted RAM and killed the session mid-build (work was recovered from disk, uncommitted). Related:
  the Supabase stack's `analytics`/`vector` containers wedge under load and block `db reset`; the reliable
  recovery is `supabase stop` then
  `supabase start -x vector,imgproxy,studio,realtime,logflare,supavisor` (worth documenting, or excluding
  those containers locally by default since CI already skips them).
- **T5 — stale worktrees/branches accumulate silently** [Medium]. Squash-merges leave branches looking
  "unmerged", so dead and live work are indistinguishable at a glance; two 12-day-old local-only ClickUp
  branches sat around until audited (both superseded — see the Slice E/F notes in
  `docs/plans/2026-07-10-clickup-adapter.md`). **Never delete on appearance:** verify by *content diff* and
  check each branch-only line, not line counts — line counts would have reached the right answer by luck
  and would have missed genuinely dropped work. A periodic `git worktree prune` + a "verify-then-delete"
  checklist would keep this cheap.
- **T6 — a `sed`/glob loop that silently does nothing** [Low, but it faked a clean result]. In zsh an
  unquoted file-list variable does not word-split, so `for f in $FILES; sed -i '' … "$f"` passed the whole
  list as one filename ("File name too long") and changed **nothing** — while the follow-up grep, mangled the
  same way, reported "clean". Use `while IFS= read -r f; do … done < filelist` for repo-wide sweeps, and
  always re-grep for the *old* value afterwards to prove the rewrite happened.

### ⚑ PER-USER CREDIT ALLOCATION — **tracked as [#564](https://github.com/ariefsaid/PMO/issues/564)**, database layer built (allocation table, org-pool total check, org-Admin move function); per-user metering and the Admin allocation screen are not built
**The three-layer credit model, settled. The boundary between layers is what keeps revenue safe:**

| # | Layer | Who | Effect on the org total | Status |
|---|---|---|---|---|
| 1 | **Grant** credits to the org pool | **Operator** | **increases** it | ✅ built (ADR-0049 §3) |
| 2 | **Allocate** the pool among users | **org-Admin** | **cannot change** it | ⏸️ **this item** |
| 3 | **Buy** more credit | org-Admin | increases it | 🔮 deferred (owner: "future feature later") |

**Why layer 2 is safe when layer 3 is not.** ADR-0049 §3 flipped `credits` INSERT from
`auth_role()='Admin'` → `is_operator()` as an explicit **revenue-hole fix**: any client org-Admin
could previously mint credits of any amount. Allocation *divides* an amount the Operator already
granted and can never raise the org total, so it does not reopen that hole. **When layer 3 (buying)
arrives it MUST go through a payment flow — never a raw `credits` INSERT, and never by relaxing the
layer-1 RLS.** That relaxation is exactly the defect ADR-0049 closed; do not undo it.

**What must be built (none exists — ADR-0049 §2 explicitly dropped per-user balances):**
1. A per-user allocation record (org- + `user_id`-scoped), Admin-writable within their own org only.
2. The invariant **`Σ allocations ≤ org pool balance`**, enforced **in the database** (CHECK/trigger
   or a security-definer RPC, not FE validation). Concurrent allocations must not oversubscribe the
   pool — the same TOCTOU class the M365 write-guard hit, so it needs a row lock and a **two-session
   probe** (pgTAP runs in ONE transaction and cannot express a race).
3. Metering (`creditRateGuard`) checks the **user's allocation** on top of the org ceiling, without
   regressing the org-level cap (ADR-0049 §3 changed `check(userId)` → `check(orgId)`).
4. UI: `AdministrationCredits` gains an Admin allocation surface. Grant stays Operator-only.
5. FE `can()` gating is **UX only**; RLS is the authority (ADR-0016).

**Do this as a proper slice** — spec → plan → TDD → 3 reviewers. Money path touching RLS + metering,
the category that earned 4 adversarial rounds on M365 token custody. **2026-07-24 lesson: every M365
defect passed happy-path pgTAP AND full verify — and three tests actively asserted the bug as the
contract. Tests alone would have shipped all of them.**
- **Accepted design (#564):** a direct maintenance write to `credit_allocations` by the operator (outside `admin_move_credit_allocation`) holds the credit lock of every organisation for the length of that one transaction; such writes are operator-only, rare and short, so the cost is accepted.

**Operator vs org-Admin surface split (as-built + owner-directed 2026-07-24 — verified in code):**
| Surface | Operator | org-Admin |
|---|---|---|
| Assistant cost / usage | ✅ all orgs | ❌ **hidden — not rendered, not even fetched** (`useUsage`/`useAgentRunStats` gate on `isOperator`) |
| Features / entitlements | ✅ write (toggles) | ❌ **hidden** (panel gated on `isOperator`; `org_features` SELECT stays widened for `useFeature()`) |
| Credits | ✅ "Grant credits" | 👁 read-only balance (+ allocation, once built) |
| M365 connect | ✅ | ❌ (ADR-0063 §3 — vendor owns the Entra app) |
| ClickUp / ERPNext connect | ✅ | ✅ own org (client supplies the credential) |

The rule that generates the last two rows: **whoever owns the credential owns the activation switch.**
> ⚠️ **Server-enforcement follow-up (own item):** the Usage/Features hiding above is **UX only** —
> `org_usage_summary()` remains callable by any org member. If "org-Admin never sees platform cost"
> must hold against a determined Admin with devtools, the usage RPCs need an `is_operator()` gate.

### Standing debt
- **Signed-URL TTL hardening** [Medium, owner-acked on #78] — client can mint long-TTL download URLs; move
  signing to a server/Edge Function with a hard max TTL. Own issue.
- ~~**Prod migration push**~~ — **DONE 2026-06-13** (0024–0027 applied to prod; `production` promoted; FE redeployed).
- ~~**At-risk classification consolidation**~~ — **DONE (PR #82).** One shared rule in `dashboardConstants`
  (private predicate; `isAtRisk`/`isAtRiskByCommitted` delegate), all surfaces (PMDashboard/Projects/OverviewTab)
  call it; server `projects_at_risk` reconciled `>`→`>=` via new migration 0027 (0009 untouched); dead
  `calculatedPct` prop removed; pgTAP 0069 drift-guard pins the three committed-spend definitions in agreement;
  fixed a latent bug (PMDashboard counted inactive projects as at-risk). `budgetUtilPct` dead export left
  (unrelated pre-existing). Reviewed SHIP; 2214 unit + 459 pgTAP green.
- **Vite 8 upgrade (real esbuild remediation)** [Medium, from PR #80] — esbuild GHSA-gv7w-rqvm-qjhr (build-time
  devDep, not shipped) has no in-range fix; the blocking CI audit was scoped to prod deps (`--omit=dev`, clean)
  with a non-blocking full audit (`.github/workflows/ci.yml`). The actual patch is the Vite 6→8 major (moves to
  patched esbuild); requires the legacy-browser-target check (esbuild 0.28 dropped destructuring downlevel for
  chrome87/safari14). Own track.
- **e2e mutation-spec isolation** [Minor→Medium, recurring] — mutation specs (AC-PROC-001 just flaked in CI with
  a strict-mode duplicate; AC-DEL-022 hit it too; prior AC-1011/AC-816/AC-911) create rows that persist across
  Playwright *retries* on the shared DB → duplicate-element / dirty-precondition failures on retry. Harden with
  dedicated per-spec seed rows / unique-named fixtures (the P011/P013 pattern) so a flaked attempt-1 doesn't
  poison the retry.
- **Document query-key consistency** [Minor] — document React-Query keys are project-only (pre-existing
  across all document hooks); align to the org-scoped key convention in a consistency pass.
- **Per-role sub-dashboards real data (OD-D3)** — Engineer/PM/Finance views still carry some hard-coded
  figures; wire to real per-role queries.
- **Auth prod cutover** — email confirmations + real SMTP; `site_url`/redirect allowlist to HTTPS prod only;
  replace dev seed password; `auto_expose_new_tables=false`. (Cloud is demo/staging-grade today.)
- **JWT role fast-path** — `auth_role()` reads `profiles.role` (authoritative); re-introducing an
  `app_metadata.role` JWT claim needs GoTrue signing + an audited sync trigger.
- **Transition-map drift guard** — `transition_procurement`'s SQL legal-map/role-matrix and
  `procurementLifecycle.ts` (TS, cosmetic) are hand-maintained duplicates; add a sync test before the
  matrix grows.
- **SQL helper extraction** — dashboard on-hand/pipeline status-set literals duplicated across the 3 RPCs in
  `0009_dashboard_margin.sql`; extract a shared helper before the taxonomy changes.
- **e2e seed-coupling** — a few mutation specs (AC-1011/AC-816/AC-911) share seeded entities → can fail in
  some *local* full-suite orderings (CI passes); harden with dedicated per-spec seed rows (the P011 pattern).
- **Shared `<ListState>`** — loading/empty/error markup duplicated across list pages; extract + memoize
  list filters consistently. Minor.
- **Admin user disable/invite** — needs a `profiles` status column + server-side Supabase auth-admin API.
- **Monitoring** (Sentry/uptime) — deferred. Optional CF API token in op vault `AS` for non-interactive CI.
- **Automated a11y gate (charter Gap 4)** [Medium] — WCAG-AA is a charter DoD but enforced only by the
  manual design-review 4-lens battery (review-time). No `axe-core` in CI/e2e, so a11y regressions between
  reviews can slip. Add axe assertions at the e2e/component layer as a regression net. (Charter Gaps 1–3
  closed: coverage gate now CI-enforced via `scripts/changed-lines-coverage.mjs`; Part B synced to
  3-reviewer + twice-design-review; DB-index review assigned to code-quality.)
- **Lens D — Product / Intent (JTBD) codified + first pass run, 2026-06-14** — `docs/jtbd.md` is the
  role × job-story oracle (Lens D grades every FE screen against it); wired into
  `docs/archive/design-workflow-lens-battery.md` §2.3(d), `design-reviewer` agent, `docs/director-playbook.md` intake hook,
  `DESIGN.md` §7, and Part C of `docs/product-expectations.md`. **(b) DONE:** the dual-substrate
  (Opus + gpt-5.4) JTBD walkthrough on `dev` → [`docs/reviews/2026-06-14-jtbd-walkthrough.md`](reviews/2026-06-14-jtbd-walkthrough.md):
  3 anchors re-confirmed (a HOLDS·Critical, b HOLDS, c PARTIALLY-RESOLVED+re-appears-pre-win), **9
  confirmed intent gaps** (1 Crit / 6 Imp / 2 Min) clustering in 2 classes (dead-display, preview-asymmetry).
- **✅ intent-fix wave — DELIVERED** (branch `intent-fix-wave` → PR to `main`, 2026-06-14; plan
  `docs/plans/2026-06-14-intent-fix-wave.md`). Closed **all 9 JTBD gaps + all 3 anchors** (render-verified):
  (1) procurement **preview-in-place** in `/approvals` (the Critical — inline budget preview + Approve/Reject,
  no drill-in); (2) **dead-display sweep** (exec BvA rows + at-risk link, calendar milestone chips,
  S-curve→tabs + overdue lever); (3) **pre-win record layout** (sales levers first, S-curve hidden pre-win);
  (4) company-detail related objects + My-Tasks urgency/log-time; (5) **seed** contacts+activity.
  Gap #8 (incident→project link) deferred — needs a `project_id` FK (schema), tracked below.
  Full battery: spec ✅ · security ✅ (RPC+RLS authority intact) · code-quality ✅ (incl. new
  `procurements_vendor_idx`, **migration 0031**) · rendered Lens-D ✅. **All review Minors fixed (none backlogged)**
  per owner directive. 10 commits, gates green (2721 tests).
- **✅ Wave-0 mobile audit (`review/mobile-audit/`) — RECONCILED + CLOSED, 2026-06-14.** 13/18 findings FIXED
  (render-verified @390), 2 SUPERSEDED by the coherence wave (noun-soup, approvals-duplication), 2 adjudicated
  non-defects (A-MIN-3, B-MIN-2). The 3 that were "outstanding": **A-MIN-1** (Projects no-op view-toggle
  visible @390 — a cw5 regression masked by a class-string-only test) **FIXED** in the intent-fix wave
  (wrapperClassName + test hardened to computed-visibility); **A-MIN-2** (kanban first-scroll affordance)
  **ADDED** (owner ruling); **B-IMP-3** (timesheet approve confirm on mobile) **kept by design** (owner
  ruling — consistent with procurement approvals + SoD gravity; thumb-zone already fixed by S5). Ledger now zero-open.
- **▶ Deferred (small, tracked):** gap #8 — link an incident's `location`/project to `/projects/:id` needs an
  `incident_reports.project_id` FK + migration; do as a tiny schema issue when convenient.

## Run locally
- One-time: `claude plugin install superpowers@claude-plugins-official --scope project`;
  `scripts/vendor-skills.sh` (vendored skills, gitignored); `cd pmo-portal && npm install`;
  `npx playwright install chromium`.
- Backend: `supabase start && supabase db reset` (seeds professional-services data + credentialed users,
  password `Passw0rd!dev`). Put the printed URL/anon key in `pmo-portal/.env.local`.
- App: `cd pmo-portal && npm run dev`. Gates: `npm run typecheck` · `npm run lint:ci` · `npm test` ·
  `npm run build` · `npx playwright test` (stack up, from `pmo-portal/`) · `supabase test db` (pgTAP).
- **Parallel-worktree caution:** one shared local Supabase stack — serialize DB-driving work; `db reset`
  between an e2e run and pgTAP. See `docs/environments.md` "Local stack hygiene".
- **Worktree e2e caution:** worktrees lack `.env.local` (gitignored) — copy it from the main checkout and
  use a fresh port to avoid auth failures.

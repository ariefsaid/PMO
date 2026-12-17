# Deliver the application-wide usability baseline

Keep the scope and acceptance rules in #3551. Use GitHub's live dependencies. Start with
#3551 and its children, then follow the prerequisites under #3324. Check #3526 and both
open and merged work before changing shared files. Reconcile #3538 and #3550 against dev.
An issue label, a branch or a passing command alone cannot establish acceptance.

## Allocate independent work across streams

| Stream | First work and handover |
|---|---|
| Standards and checks | Use [`DESIGN.md`](../../../DESIGN.md), [`screen-rules.md`](../../../docs/ux/screen-rules.md), [`ui-catalog.md`](../../../docs/ui-catalog.md) and the [`screen-owner workflow`](../../../docs/ux/screen-workflow.md) as the agreed guidance from #3330. Apply #3327 to every brief. Verify #3341, #3371 and #3576 before the dependent changes. Extend the field checks in #3573 once the picker examples exist. |
| Human interaction | Prepare fictional role cases, then build eligible search, governed currency, clear choices, return paths and recovery. Start with #3553 and #3557 when unblocked. Keep money changes separate and seek the required review. |
| Visual system | Follow the #3330 screen-owner workflow, inspect live ReUI examples and compare the proposed restyle. Preserve the warm grey canvas, features and visible next action. Use #3569 for shared patterns, then scan all uses and inspect exceptions. Keep heavy code route-scoped under #3526 and #3534. |
| Verification | Start #3552, role handovers and measurement independently. Reconcile every module, nested action, role and exception in #3574 and #3575. Link new gaps as blockers of final acceptance. |

Each queue can use multiple workers. Divide independent changes by file owner and
verification by role or control. Give each job one owner and a specific result to return.
Move available capacity to independent tasks when one queue waits.
Prioritise a prerequisite that releases several tasks. Inventory and test preparation can
continue while design decisions wait. Keep one writer for the shell, shared picker or any
other overlapping files. For a guard, land it before cutting the dependent branches.

## Prove a change once at its source

The owner approved this policy for #3551 on 15 December 2026. Aim for usable role workflows
across modules and the MP demonstration on 17 December. Prioritise the shared controls and
parallel adoption by file owner. Use the rest of the week for measured optimisation and remaining
acceptance. Keep all eight objectives, the guard order and separate money changes.

| Evidence | Scope |
|---|---|
| Shared behaviour | Test the source once. Scan all uses including wrappers and generated fields. Match the current version, permitted source, stored identity or governing value, options and role. Use the inventory to identify missing bindings. Inspect only unresolved or exceptional uses directly. |
| Role job | Run one browser journey per distinct job from the role's normal entry. Check the saved result and the receiving role where applicable. Reuse across tickets. |
| Screen type | The coordinator judges one representative side by side with live ReUI. Record its audit once and link matching uses to it. |
| Speed | Check bundle and read budgets in development. Reserve one consolidated 100-user load campaign for the release candidate. Reuse the results across tickets. |

Use [the local evidence validator](../../../docs/ux/evidence-check.md). Keep unresolved coverage
open. Repeat only the checks invalidated by a change. Preserve the write boundary tests,
the repository push gate and the independent release check. Collect changes locally and push a
proven batch once. Avoid pushing into an open PR to add work.

## Who accepts the UI

The coordinator verifies and accepts shared patterns, screens and their uses against #3551.
Compare the rendered result with the live reference and exercise the job. Fix a missed standard
and retest. A layout adapted to the data can meet the same rules. Record why it works.
The daily gallery invites feedback. No owner response is needed to build, integrate or verify
conforming work. Include this rule in UI briefs.

Bring a new direction, a proposed waiver, a capability removal or a policy change to the owner
with a recommendation. Keep the capability until the owner names the removal. A waiver names
the requirement, affected surfaces and explicit decision. Silence grants no waiver.
Keep sensitive changes and release permissions under the repository rules.

## Brief and handover

Check the full body, comments, open blockers and assignees before dispatch. Keep the native
issue links authoritative. A specification or a final owner decision stays with the coordinator.
`node scripts/brief.mjs --kind field|redesign|analytics|nonvisual [--runtime] [--live <tickets>] <issue>...` starts from the
`docs/burst.md` worker brief, prints each full body once, and refuses a closed, decision, assigned or
blocked ticket, a ticket with a live worker you name in `--live`, and any failed query (no partial brief).
Workers push nothing and run no browser, database, type-check or box test. `node scripts/brief.mjs --verify`
prints your pre-merge checks. Check the
last verification step is present. Route a returned report with `node scripts/brief.mjs --route <file> [--ui] [--shared]`. It exits 1 for an incomplete report and 3 for a proposed removal.

Include the concrete task, applicable skills, retained functions, realistic failure case,
test command, expected result and evidence to return. For UI work read the catalogue and screen
rules. Use the tracked `restructure` instructions on dev for redesigns. Use `friction-walk`
for a first-time goal without route or code hints. Apply `tdd` to behaviour and run the
affected tests. Coordinate browser and database proof centrally for batch workers under
`docs/burst.md`. Keep customer details, raw reports and captures private.

## Verify before accepting work

1. Check build, module, route and nested state, role, requirement, result and evidence. Prove
   the saved outcome or visible next step, including a failure case. Use #3576's local check
   when available. Until then inspect the same fields manually and respect open blockers.
   Missing, stale, wrong-role or incomplete evidence stays untested. Record exceptions separately
   with the owner's explicit decision.
2. Compare the representative for each changed screen type with the live ReUI example using
   `node scripts/proof.mjs /route --ref <url> --as <seed-role-email>`. Confirm the right screen loaded. Check Taste in app mode,
   Impeccable detection, both languages and themes, 390 and 1440 px, three text sizes, touch,
   keyboard, sparse and dense states. Inspect nested panels separately. For a finished redesign
   or changed pattern read the full Impeccable audit for accessibility, performance, theming,
   responsive design and implementation integrity. Verify evidence, five scores out of four,
   findings and retests. Open P0 or P1 findings block acceptance. Reuse current shared proof
   only for unchanged behaviour. Reconcile the use scan and record any differences.
3. Protect #3526 and #3534. Preserve the order of #3546, then #3527 after the release prerequisite,
   then the project and shell work. Coordinate shared imports, reads and preloads with that work.
   Compare the accepted build and candidate with the same roles, data and cache conditions.
   Inspect both languages, production manifest and actual waterfall through first useful content.
   The 300,000-byte shared JS allowance is inside each route ceiling. Check the route table,
   480,000 bytes elsewhere on signed-in routes, 45 scripts, 100,000 additional CSS and language
   bytes, zero unchanged immutable JS transfer on reload, and 8 reads to content / 15 through
   scroll or tighter limits. Check unrelated routes and the first action. Keep optional code
   off startup. Record any existing overage and its owner under #3182.
4. Reuse matched results for the same build and scope. Use the exclusive test box for the release candidate
   campaign under #3526. Require at least 20 valid cold/repeat pairs per changed route and
   role under 100-user old-phone 4G load before claiming a p95 pass. Check 2,000 ms repeat
   and 3,500 ms cold. Keep #3510 independent. Withhold confirmed regressions. Missing samples
   remain unverified. Keep full sweeps outside routine PR CI. No compulsory AI review.

## Dev delivery and release acceptance

Follow `docs/ci-push-rules.md` for dev delivery. The designated release agent owns the exact-head
CI result and merges when required CI is green, without coordinator confirmation or a general
test-box browser gate. After merging, pin the actual dev revision and verify the integrated app
against its matching schema. Record any browser failures for the next batch. Keep the existing
first browser run for a new journey, protected reviews, proof requirements and round limits.

Track dev delivery, demonstration readiness and full #3575 acceptance separately. Keep all 13
whole-app UX dimensions and the required performance campaign for final release. A CI-green
dev merge does not waive unresolved acceptance or authorize a merge to main or production.

## Daily checkpoint

While coordinating, assemble a private integrated build and gallery each working day. Report
the tested revision, what can be tried, verified / failed / untested / explicitly excepted
counts against eligible totals by module, speed gaps and the next decision. If the build
fails, identify the last usable build and the blocker. Keep demonstration readiness separate
from whole-app acceptance. Record the next allocation, outstanding decisions and milestone
risks in the dated handover. The coordinator verifies #3575 against the full inventory and
publishes the result privately. A baseline pass grants no release authority.

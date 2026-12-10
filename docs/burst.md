# Batches: many builds, one integration

Every change reaches `dev` this way, one worker or eight. Builds can be many; testing and the pull
request are one, because the database, the browser suite, the type check and CI are shared and
slow: run per change they queue behind each other and cost a CI run each.

A single session with a few changes follows steps 3, 4, 7 and 8: commit each change locally, put
them on one batch branch, prove it, push once. A burst (the owner asks for more throughput) adds
the fan-out in steps 1, 2 and 5.

## Shape
1. **Task list.** Tasks that touch different files, each naming the test that says it is done.
   The list lives in one GitHub issue as a table (task, branch, state). The owner approves the list.
2. **Fan out the builds.** One worker per task, each in its own git worktree and branch off the same
   base (a subagent with worktree isolation, or an Orca worker). A worker writes the code and its
   test, runs its own unit test file and `npm run check:guards`, and commits. It runs no type check,
   no database test and no browser test, pushes nothing and opens no PR. Its brief starts from
   "Worker brief" below (`.claude/hooks/burst-gate.sh` refuses one that does not).
3. **Integrate.** Merge every branch into one integration branch named `batch/<date>-<topic>`
   (`git merge --no-ff`). Renumber colliding migrations with `scripts/renumber-migration.sh`.
4. **Test once, there.** `scripts/prove.sh` on the Mac and `scripts/prove.sh --box` at the same
   time. The box runs the unit tests the diff reaches, the whole database run on a clean database
   and the affected browser journeys (`docs/runbooks/test-runs.md`). Leave `PROVE_UNIT` unset: the
   Mac is shared with other sessions. Let every run finish and collect the whole list of reds.
5. **Fan out the failures once.** Fix the whole list from step 4 together: one worker per failure,
   each given the failing output and using the `diagnosing-bugs` skill. Merge the fixes, then run
   step 4 a second time. A red never restarts a run that is still going.
6. **Still red after the second run:** revert that task's merge out of the batch. It returns in a
   later batch; the rest ships.
7. **One full CI run, then one PR.** `scripts/ci-e2e.sh <branch> --full` runs the whole suite on the
   integration branch (`docs/ci-push-rules.md`). Green: open the PR to `dev`. CI confirms what
   step 4 already proved.
8. **Clean up.** After the PR merges, remove every worker's worktree and branch
   (verify-first steps in `docs/environments.md`, "cleanup") and close the task issue.

## Limits
- Start at eight tasks per batch. Raise it only after a batch lands in one CI round.
- One strong model diagnoses and integrates; the cheapest capable model builds (Haiku, then
  Sonnet, then Opus). Choose both before the burst and keep them.
- Sign-in, permission, RLS, tenancy and money changes ship alone, outside a batch.
- No burst in the day before a release.
- Spare quota goes to work that cannot break a release (friction walks, audits that file issues),
  never to more builders than the batch size.

## Worker brief
Start every worker's brief from these lines, then add the task:

```
Read CLAUDE.md and docs/burst.md step 2: they bind you.
Task: <ticket number and the one test that says it is done>. Migration number, if needed: <n>.
Build test-first. Run only your own unit test file, then `npm run check:guards` in pmo-portal/.
Commit to your branch. Push nothing, open no PR, run no database or browser test.
Sign-in, permissions, RLS, tenancy or money: stop and report.
Report: branch, commits, the test command and its result, anything left undone.
```

After a context compaction, read the task issue and continue from its table.

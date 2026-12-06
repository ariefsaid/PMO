# Burst: many builds, one integration

Read only when the owner calls for a burst. A burst raises throughput by fanning out builds.
Testing stays on the integration branch, because the database, the browser suite and the type
check are shared resources: run in parallel they queue behind each other and fail on timeouts.

## Shape
1. **Task list.** Tasks that touch different files, each naming the test that says it is done.
   The list lives in one GitHub issue as a table (task, branch, state). The owner approves the list.
2. **Fan out the builds.** One worker per task on its own branch off the same base. A worker writes
   the code and its test, and runs at most its own unit test file. It runs no type check, no
   database test and no browser test, and opens no PR.
3. **Integrate.** Merge every branch into one integration branch (`git merge --no-ff`). Renumber
   colliding migrations with `scripts/renumber-migration.sh`.
4. **Test once, there.** On the test box (`docs/runbooks/test-runs.md`): type check, the whole unit
   suite, the whole database job on a clean database, the affected browser journeys.
5. **Fan out the failures once.** One worker per failure, each given the failing output and using
   the `diagnosing-bugs` skill. Merge the fixes, then run step 4 a second time.
6. **Still red after the second run:** revert that task's merge out of the batch. It returns in a
   later batch; the rest ships.
7. **One PR to `dev`, one CI round.** CI confirms what step 4 already proved.

## Limits
- Start at eight tasks per batch. Raise it only after a batch lands in one CI round.
- One strong model diagnoses and integrates; one cheaper model builds. Choose both before the
  burst and keep them.
- Money, permission and sign-in changes ship alone, outside a burst.
- No burst in the day before a release.
- Spare quota goes to work that cannot break a release (friction walks, audits that file issues),
  never to more builders than the batch size.

After a context compaction, read the task issue and continue from its table.

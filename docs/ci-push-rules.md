# Before you push a branch

`scripts/prove.sh` runs what CI runs on your commit and stamps it when every step passes.
`.githooks/pre-push` refuses a push without the stamp. A pull request needs the `full` stamp, which a
screen, migration or seed change gets from `scripts/prove.sh --box` on the test box. A red step stamps
nothing. A fourth CI round on one branch is refused without the owner's quoted OK.

| Step | Command | What it does |
|---|---|---|
| See the steps | `scripts/prove.sh --plan` | Prints the local and test-box steps for this diff. Runs nothing. |
| Prove locally | `scripts/prove.sh` | Runs guards, typecheck, both lints, the unit tests the diff reaches, the build, and the script and pgTAP tests the diff touches. |
| Prove on the test box | `scripts/prove.sh --box` | Before the pull request, at the same time as the local run: the whole pgTAP job, or the affected browser journeys. It pushes its own `box/` branch, which starts no CI. It also runs the unit tests the diff reaches, so a sleeping Mac cannot stop them. |

1. **CI confirms; it does not discover.** Prove the change before the push. A push made to find out what is
   broken is the mistake this gate exists for.
2. **Database change:** run CI's whole `pgtap` job, every step in order, on a clean database off the shared
   machine (the test box, `docs/runbooks/test-runs.md`): reset, guards and their self-tests, all pgTAP files, the isolation proof, every rollback harness.
   The job stops at its first red step, so each untested step can hide the next. A picked list of test files
   is not proof.
3. **Shared code change:** run every test file that imports it. An integration branch is proven by one
   dispatched full CI run (`scripts/ci-e2e.sh <branch> --full`) before its PR to dev, not by repeated pushes.
4. **Screen, route, shell or start-up change:** run the affected browser journeys (`node scripts/affected-e2e.mjs`)
   before the branch reaches `dev`. New journeys are run once in a browser before `dev`.
5. **Red run:** state the root cause from the log or the trace before any fix. A fix that does not explain the
   failure is rejected. Then ask what else the same cause, or the same unrun step, could hide, and prove that too.
6. **Second red run on one branch, any cause:** stop. Either the full proof in rules 2 to 4 has not been run, or
   the change that keeps failing comes out of the round. Do not patch a third time.
7. **One branch open to `dev` at a time.** New work joins the open branch or waits for the next batch
   (`docs/burst.md`); the hook refuses a second one without the owner's quoted OK.
8. **One push per round.** Never push while the branch's CI is running. Batch fixes; no rerun without a change.
9. **A new test is proven like code:** it has run and passed where CI runs it, or it is not ready.

Fourth round: `CI_ROUND_OK="<the owner's words>" git push ...` after the owner has agreed to it for this branch.

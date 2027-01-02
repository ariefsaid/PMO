# Before you push a branch

The owner's rule (said many times, last on 2 January 2027). Never ask about it and never plan around it:

| Step | CI rounds | Browser tests |
|---|---|---|
| 1. One batch to `dev` | At most 3 | None. Do not wait for them and do not start a full CI run on the batch branch |
| 2. The merged `dev` | None. Use the test box, cloud sessions or the daily run | All, new journeys included. Repairs go to `dev` in one batch |
| 3. Pull request to `main` | At most 3 | CI runs all. Open it only after step 2 passed |

`scripts/prove.sh` runs the fast checks on your commit and stamps it when every one passes.
`.githooks/pre-push` refuses a push without the stamp. CI is the full proof (owner, 10 Dec 2026). A
fourth CI round on one branch is refused without the owner's quoted OK.

| Step | Command | What it does |
|---|---|---|
| Fast checks | `scripts/prove.sh` | Runs guards, typecheck and both lints unless the agent tooling rule below applies. Every step runs after a red, and the end lists every red. Unit tests: the worker runs its own, CI runs them all. |
| Affected browser and schema proof | `PROVE_BASE=<pre-merge-dev-sha> scripts/prove.sh --box` | On the pinned merged dev revision, compares with the recorded pre-merge dev SHA. Pushes its own `box/` branch without CI. This affected subset is not the full integrated browser suite. |

For a batch that changes only known agent tools and accompanying Markdown, local proof
runs the agent tests, gallery, design guidance, mirror check, installer syntax and script lint.
The allowlist lives in `agent_tooling_only` in `scripts/prove.sh`. Mixed changes, deletions,
file type changes, unknown scripts and custom bases use the ordinary checks. The commit
stamp, hooks and full PR CI still apply.

The release agent commissions the full integrated browser suite on a pushed ref pinned to the
merged dev SHA, with matching schema and all applicable browser lanes. Record that ref and
the result separately from affected checks. Never use the updated `origin/dev` as the diff
base for post-merge affected proof: that would compare dev with itself and select no checks.
New journeys run with the integrated suite, after the merge.

What CI runs, and when (owner, 30 Dec 2026):

| Moment | What runs |
|---|---|
| Pull request to `dev` | The tests that the change can affect. No browser tests. |
| Merge to `dev` | Nothing again when the pull request passed on the same code. Otherwise the tests that the merge can affect. |
| Once a day on `dev` | Everything, browser and serial tests included: `scripts/ci-daily.sh`. A red goes into the next batch. |
| Pull request to `main` | Everything. |

The next merge to `dev` runs everything when no daily run ended in the last 36 hours, or when it changes
the CI file, the packages or the test setup. The daily schedule starts when `.github/workflows/dev-daily.yml`
is on `main`. Until then, start `scripts/ci-daily.sh` by hand.

## Name the tickets in the pull request

A pull request to `dev` says which tickets it finishes. CI's `checks` job fails when it does not.
Put one of these at the start of a line in the pull request text:

| Line | When |
|---|---|
| `Closes #123, closes #124` | The pull request finishes these tickets. |
| `Closes none` | The pull request finishes no ticket. |

A pull request that a bot opened, such as a dependency update, passes without a line. After you correct
the text, run the failed job again. No new push is needed.

## Rules for each round

1. **Every round shows every red.** Each CI step runs after an earlier red. Let the CI round finish,
   diagnose the complete failure list, then fix it in one push. An independent browser run does
   not delay CI disposition or a CI-green dev merge.
2. **Database change:** CI's `pgtap` job runs every pgTAP file, the isolation proof and the rollback harnesses.
   A red in one step no longer hides the next.
3. **Two or three rounds.** Round 1 finds the reds, round 2 fixes them. A task still red in round 2 comes out of
   the batch in round 3.
4. **Merge to `dev` when CI is green** (owner, 11 Dec 2026; clarified 16 Dec 2026). The designated release
   agent owns the exact-head checks and merge, without coordinator confirmation or a general box gate.
   Pin the merged dev SHA and run the integrated browser suite with its matching schema. A browser red
   goes into the next batch. A new journey runs with them, not before `dev`. Protected reviews,
   proof requirements and round limits remain. Readiness for `main` requires the applicable browser,
   schema and release acceptance evidence; merging to `main` needs the owner's word.
5. **Red run:** state the root cause from the log or the trace before any fix. A fix that does not explain the
   failure is rejected. Then ask what else the same cause, or the same unrun step, could hide, and prove that too.
   The push after a red round is refused until every red step has a written cause, evidence and fix
   (owner, 30 Dec 2026). Run `node scripts/ci-reds.mjs list <branch>`. It reads the log of every red job and
   names the notes file to fill in. A summary job such as `integration-full` makes checks of its own, and GitHub
   shows its failed audits as "success". Read its log like any other. `CI_ROUND_OK` does not waive the notes.
6. **Second red run on one branch, any cause:** the change that keeps failing comes out of the batch. Do not
   patch a third time.
7. **One branch open to `dev` at a time.** Only fixes for the pushed batch join the open branch. New work waits for the next batch
   (`docs/burst.md`). The hook refuses a second one without the owner's quoted OK.
8. **One push per round.** Never push while the branch's CI is running. Batch fixes; no rerun without a change.
9. **A new test is proven like code:** it has run and passed where CI runs it, or it is not ready. A browser test gets this proof on the merged `dev`.
10. **A skipped test needs a written reason** in `scripts/check-e2e-skips.mjs`. `scripts/e2e-local.sh` checks this after
   each lane, on a Mac and on the test box, and CI checks all lanes together.

Fourth round: `CI_ROUND_OK="<the owner's words>" git push ...` after the owner has agreed to it for this branch.

Hotfix: a `hotfix/` branch pushed with `HOTFIX_OK="<the owner's words>" git push ...` needs no proof stamp, and another open
pull request does not block it. Its pull request goes to `main`, and that CI run is its proof (owner, 14 Dec 2026).

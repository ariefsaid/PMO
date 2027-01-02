# Batches: many builds, one integration

Every change reaches `dev` this way, one worker or eight. Builds can be many; testing and the pull
request are one, because the database, the browser suite, the type check and CI are shared and
slow: run per change they queue behind each other and cost a CI run each.

A single session with a few changes follows steps 3, 4, 5 and 8: commit each change locally, put
them on one batch branch, run the fast checks, push once. A burst (the owner asks for more throughput) adds
the fan-out in steps 1, 2 and 5.

## Shape
1. **Task list.** Tasks that touch different files, each naming the test that says it is done.
   The list lives in one GitHub issue as a table (task, branch, state). The owner approves the list.
2. **Fan out the builds.** [Check prerequisites](#guard-order) before cutting branches.
   One worker per task, each in its own git worktree and branch off the same
   base (a subagent with worktree isolation, or an Orca worker). A worker writes the code and its
   test, runs its own unit test file and `npm run check:guards`, and commits. It runs no type check,
   no database test and no browser test, pushes nothing and opens no PR. Its brief starts from
   "Worker brief" below (`.claude/hooks/burst-gate.sh` refuses one that does not).
   Before a worker starts, search the `dev` history for its ticket number: `git log origin/dev --oneline -E --grep='#<number>([^0-9]|$)'`.
3. **Integrate.** Merge every branch into one integration branch named `batch/<date>-<topic>`
   (`git merge --no-ff`). Renumber colliding migrations with `scripts/renumber-migration.sh`.
4. **Fast checks, then one push.** `scripts/prove.sh` runs guards, typecheck and both lints, and
   lists every red at the end. Fix them all, push the batch branch
   and open the PR to `dev`. CI is the full proof for the dev merge. Name one release agent
   to own exact-head CI disposition and merging. New journeys run once in a browser before dev
   under `docs/ci-push-rules.md`; general integrated browser proof follows the dev merge.
5. **Collect the whole list.** Let CI finish. Every CI step runs after an earlier red,
   so one round shows every red. A red never restarts a run that is still going. Diagnose each
   cause before changing code; an independent box run does not delay CI disposition.
6. **Fix the whole list once.** One worker per failure, each given the failing output and using
   the `diagnosing-bugs` skill. Merge the fixes and push once: that is round 2.
7. **Still red after round 2:** revert that task's merge out of the batch, and push round 3. The
   task returns in a later batch. A fourth round needs the owner's words. The batch merges to `dev`
   as soon as required CI is green, without coordinator confirmation or a general box gate.
   The release agent then pins the merged dev SHA and commissions the full integrated browser
   suite on that revision and matching schema. For affected browser and schema checks with
   `scripts/prove.sh --box`, set `PROVE_BASE` to the recorded pre-merge dev SHA; that helper does
   not run the full suite. A red on the test box goes into the next batch. Dev delivery
   does not establish main readiness or waive protected reviews and release acceptance.
8. **Clean up.** After the PR merges, remove every worker's worktree and branch
   (verify-first steps in `docs/environments.md`, "cleanup") and close the task issue.

## Guard order

The integration writer lands a new guard or tighter limit first on `dev`. Record the landed
commit and the command that checks it. Fetch `origin/dev` and start the next batch there.
Before dispatching dependent work, run `git merge-base --is-ancestor "$guard" HEAD` on the
batch and again in the fresh worker checkout, with `guard` set to the landed commit.
Stop on any nonzero exit. Run the guard on a valid example and a planted violation.
Check the violation fails for the expected reason.

If a new guard arrives during a local round, the integration writer records the batch tip
and takes the initial counts there so existing work is included. Only that writer refreshes
counts. A feature branch cannot raise a limit. Leave a pushed batch unchanged and take
the next baseline from its merged result. Repeat the ancestry check after a squash using
the commit that actually landed.

While waiting, workers can prepare independent fixtures, inventory and references.
Reserve the test box exclusively for timed comparisons as described in
[test runs](runbooks/test-runs.md). Check the order locally, without another CI job or AI review.

## Limits
- Put every ready change into one batch and push it once. Never split ready work into several CI
  pushes by size. Work that is not ready at the cut stays local for the next batch.
- One coordinator owns diagnosis and integration. Distribute independent tasks across available
  providers according to capability, capacity and cost. Reassign a stalled task only after
  preserving its work and confirming its previous writer has stopped.
- Sign-in, permission, RLS, tenancy and money changes join the batch like other work (owner, 2 January 2027). Review the
  security of each such part before it joins. When a part is not reviewed at the cut, it waits for the next batch.
- No burst in the day before a release.
- Spare quota goes to work that cannot break a release (friction walks, audits that file issues).

## Which model runs a worker

Tested on 2 January 2027. Start every worker with `orca orchestration worker-start` and the options below.
Check the budgets first with `orca account list --json` and `agy usage`.

| Model | Options | Use it for |
|---|---|---|
| GPT Sol | `--agent codex --model gpt-6.1-sol` | Code and security reviews |
| GPT Terra | `--agent codex --model gpt-6.1-terra` | Corrections and builds that need judgement |
| Gemini Neon | `--agent antigravity --model gemini-4-neon-high` | Reviews and hard corrections |
| Gemini Helium, then Hydrogen | `--agent antigravity --model gemini-helium-high` or `gemini-4-hydrogen-high` | Bounded builds, texts and checks |
| DeepSeek V4.1 Flash | `--agent opencode2 --model opencode-go/deepseek-v4.1-flash` | Bounded builds with an exact brief, and wide searches |
| GLM 5.4 | `--agent opencode2 --model opencode-go/glm-5.4` | The same work as DeepSeek |

- Use `opencode2`. The older `opencode` program does not have the OpenCode Go plan and reports an expired key.
- `opencode2` needs an existing worktree: `--worktree current` or a path.
- Run at most three workers for each provider at once.
- When Codex reaches a limit, run `orca account select --agent codex --account system`, then retry the stopped tasks.
- Treat a DeepSeek finding as a hint. Check it in the code before you act.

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

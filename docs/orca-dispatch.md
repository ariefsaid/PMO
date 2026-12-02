# Orca dispatch — how agent work runs (owner, 2026-10-27)

Every subagent, builder, reviewer and cross-model job runs as an **Orca supervised worker**. Orca
launches any harness with any model, gives each worker its own worktree, and reports back when it
finishes. It replaces pi-delegation and the SSSF ADW as the default executor. The gates, checkpoints and ceilings in `CLAUDE.md` and `docs/quality-gates.md` are unchanged; only *who
runs the work* changed.

## Batch integration (owner, 2026-11-23)

Before starting or taking over a round, every Director and lane orchestrator reads this section.
This is the execution model for signed multi-issue rounds on every harness and host; it replaces
per-branch heavy-proof queues and per-branch PR queues. Acceptance requirements remain unchanged.

1. **Build independently, integrate continuously.** Builders own bounded paths, write the owning
   tests, run guards/typecheck/touched lint/unit checks, and push source-reviewed work with its
   actual proof status. The integration writer merges ready work with `--no-ff` into one branch
   per round. Source-ready is not runtime acceptance. Routine in-scope fixes and composition
   proceed under the signed brief without another root approval round.
2. **Prove the batch.** Group roughly five ready slices (or one coherent dependency group) for
   the shared DB/browser proof. One named executor owns each heavy resource. Reset only for
   changed migrations/seed; reset and tests share one DB lock hold. Builders write DB/browser
   tests rather than queueing separate runs ahead of the batch. Required security mutation and
   rendered proofs remain explicit batch obligations, not additional coordinator re-verification.
3. **Give each check one execution owner.** Record candidate SHA, exact scope, runner and result.
   Once CI runs an equivalent check on that candidate, CI owns it: do not duplicate it in Cloud
   or locally. A repeat needs a changed input, a concrete failure diagnosis, or missing evidence.
   Reuse unaffected proof only with checked source/test/config identity and stated limits.
4. **Repair from evidence.** Capture each failed test's actual output/trace, state the cause, and
   assign one owner. Fix independent failures in parallel, compose their fixes, run only needed
   diagnostic checks, then update the batch PR once. Same failure twice means re-diagnose.
   Preserve assertions and goals; an incorrect test requires an explicit evidence-backed ruling.
5. **Keep integration on the critical path.** Open the batch draft PR when reviewable; do not
   wait for speculative checks or new proof infrastructure. CI is the target-specific merge gate.
   Continue independent authorized work while it runs. Reviews read existing evidence and rerun
   only a check they concretely doubt. Use shipped runners before building a custom harness.
6. **Escalate exceptions, not routine progress.** Scope changes, new privileges, destructive or
   production actions, conflicting resource ownership and explicit safety stops retain their
   gates. This workflow does not override an existing pause or authorize retrying a blocked action.

7. **A guard merges first.** A guard or ratchet is the first merge of a round, before feature branches
   are cut. One that arrives mid-round lands with a baseline taken from the integration branch's head,
   so in-flight work is counted, not refused. Only the integration writer refreshes a baseline (#3341).

Every coordinator brief and takeover includes this section's path and a compact execution table:
`batch/ref | sole writer | ready slices | check + runner + executor | evidence/result | next action`.
For database branches, include `scripts/check-schema-registrations.sh` against the reset local schema in the brief.
Every new heavy allocation must name the evidence gap it closes and check the table for overlap.
Handoffs distinguish source-ready, runtime-proven and CI-accepted; no outer proof loop is added
merely because the coordinator changed. Independent hosts can run independent batches within
their actual memory and DB constraints; filling idle capacity is not a reason to repeat a check.
On every completion or blocker, reconcile the critical path, ready independent work and available
resources. Admit the next useful authorized task without waiting for an owner status prompt.
If capacity stays idle, record the concrete dependency, memory constraint, scope boundary or lack
of useful work; a ready label is not execution evidence. Keep launch receipts and observed running
state distinct, and resolve a stalled launch before reporting it as progress.

## Token discipline (lessons of 25 Nov 2026)

One night spent most of two providers' quotas on repeat work. These rules prevent each cause.

- **No model watches CI.** A builder's task ends at push and PR. The coordinator reads CI itself
  (`gh pr view --json statusCheckRollup`, one-shot timer). A top-tier model polling a 40-minute run
  is the single largest waste.
- **One integration branch from the first ready slice.** Builders never re-merge `dev` one by one:
  every merge to `dev` put every other open PR in conflict and each builder redid merge, push and CI
  three or four times. The integration writer merges and resolves.
- **Builders do not edit `docs/decisions.md`.** It conflicted on every branch. A builder writes the
  decision text in its report; the integration writer adds the entry and assigns the number.
- **A new browser journey runs in a browser before its branch reaches `dev`**: one `scripts/ci-e2e.sh`
  on the batch branch, or the single spec locally on a current schema. A journey first run by the
  release PR costs a whole release run per failure round (six red runs in one night).
- **Never merge to `dev` while a release run is in flight.** It cancels the run and its evidence.
- **Restating a function or policy starts from its latest body.** Sweep every later migration first;
  three rules were silently dropped in one week by restating an older body.
- **Check quota before a fan-out, and cap it at three workers per provider.** Eleven parallel
  workers emptied a provider's window in minutes; a weekly cap then removed it for six days.
- **Workers push after each commit.** A quota death then leaves a branch another model can finish.
- **A walk result is a claim.** Stage the test site for every case's precondition and check it before
  walking; verify each failure against the code before building anything (45 of 80 were staging or
  walker mistakes).
- **Close what you open.** A walk worker closes its browser sessions; after a walk the coordinator
  checks for leftover browser processes.
- **Local schema behind `dev`?** `scripts/with-db-lock.sh supabase migration up --local` moves it
  forward and keeps the data; no reset needed for diagnosis.

## Mechanics

Load the `orchestration` skill (supervised workers, tasks, waits) and `orca-cli` (worktrees,
terminals). The core call:

```
orca orchestration worker-start --spec "<brief or path>" --agent <harness> \
  --model <model-id> --effort <level> --worktree new-child --base-branch origin/dev
```

- **Harnesses:** `claude`, `codex`, `antigravity` (agy), `zcode`, `pi`, `dsh`. `orca orchestration
  worker-start --help` lists the ids enabled on this host; agents other than claude, codex and
  antigravity take their model from their own config.
- **One worker per task, with its full brief** — never reassign a worker to a different job.
- **Waiting:** end your turn; Orca wakes the coordinator for each worker message (`ask`, escalation,
  `worker_done`). Never run `orca-wait`, watch scripts or a `check` loop: a script's `check` takes the
  coordinator's mail, so Orca has nothing to wake it with (two lost worker messages, 2026-11-10).
  Lost track: `orca orchestration inbox --terminal run:<run_id> --limit 50`. Cite `[watch: Orca wake, run <id>]`.
- **Workers talk through Orca's tools only:** `ask` then end the turn (Orca wakes it with the answer),
  `send --type escalation` when blocked, `worker_done` when finished. Briefs say so.
- Worktrees lack the vendored skills: briefs tell workers to run `scripts/vendor-skills.sh` when
  they need a skill.

## Model routing (defaults; right-size per task)

**Intelligence ranking (owner, 2026-10-29; DeepSeek added 2026-11-02):** Sol > Terra > DeepSeek V4.1 Flash > Gemini 3.8 Flash > GLM-5.3-flash > Luna. GLM runs at most
**2 parallel tasks**; DeepSeek free at most **3** (no published cap; raise once sustained load holds). Heavy local runs (DB, e2e) stay capped at 2 across all workers; prefer the test box (`docs/runbooks/test-runs.md`). Match the model to
the task's difficulty (e.g. money, auth and data-loss fixes → Terra; bounded UI fixes and refactors →
Flash; mechanical deletions and renames → Luna; orchestration and final review → Sol). Right-size per dispatch, up or down from the
role agent's default (`model:` in `.claude/agents/<role>.md`): use the cheapest capable model, but never skimp on opus-grade work
(deep design, security and spec review, hard slices).

**Cheapest first (owner, 2026-10-28):** spend quota in this order and stop at the first model that can do
the job well: DeepSeek V4.1 Flash free → Gemini Flash → GLM-5.3-flash → GPT (Luna, then Terra, then Sol) → Claude (Sonnet, then Opus). Claude
tokens are preserved for the Opus orchestrator: no Opus while Sol has quota; no Opus or Sol where Sonnet
or Luna will do; no Luna where GLM will do. Only a used-up quota moves work up a rung, not habit. Routing applies before `worker-start`: never stop a running worker to re-route it; stop only on the owner's explicit "stop".

| Work | Model · harness · effort |
|---|---|
| Quick, cheap, mechanical (formatting, lookups, summaries, transcript harvests) | Gemini Flash (latest) · antigravity |
| Bounded build with a precise brief (owner's opencode Go plan; not money/auth until proven on a real PMO slice) | DeepSeek V4.1 Flash · opencode Go (not V4 Pro: owner finds Flash better, 2026-11-03) — see DeepSeek launch below |
| Bounded build with a precise brief; code or security review of a build; read-only audits | GLM-5.3-flash · pi (Z.AI provider) · max — see GLM launch below |
| Build a slice GLM can't (judgement, UI craft) | GPT-6 Luna · codex · xhigh |
| Spec, plan, review (spec, code, design/rendered, money or security judgement), hard fix round | GPT-6.1 Terra · codex · medium |
| Orchestrator level: lane orchestrators supervising workers | GPT-6.1 Sol · codex · medium |
| Complex assessment, second opinion on design or money | Gemini Argon · antigravity · high (quota-limited: reserve it) |
| Only when GPT quota is out, or the job needs Claude | Sonnet 5.5 · claude · medium/high; then Opus 5.5 · claude |

**GLM launch** (full recipes and gotchas: `docs/orca-model-launch.md`). `--agent pi` ignores `--model` and runs pi's own default provider, which is not GLM, and
`zcode` does not start under Orca. Start GLM by opening a terminal in the worker's worktree that runs
`pi --provider zai --model glm-5.3-flash:max`, then `orca orchestration worker-start --terminal <handle>`.

**DeepSeek for audits (2026-11-04 trial):** on the same performance-audit brief, DeepSeek found 15 real issues and 8 wrong ones out of 24 (a third were false); Terra found 3, all real, but stopped early. Use DeepSeek for discovery (wide recall, cheap), always followed by a Terra or Sol pass that checks every finding against the code before anyone acts on it. Never let a DeepSeek finding, or its millisecond estimates, drive a fix unverified.

**DeepSeek launch:** `--agent opencode --model opencode-go/deepseek-v4.1-flash` (not V4 Pro) on an existing worktree (create it first with `orca worktree create`). The terminal can look like a bare shell while it runs: don't start a second `opencode run` in the same worktree. These run on the owner's opencode Go plan (2026-11-03), whose workspace must be set to the Global region. The free `opencode/deepseek-v4.1-flash-free` id hits its limit after about 40–60 minutes, so don't use it. A 2026-11-02 trial passed the same held-out tests as GLM about six times faster.

**DeepSeek Harness (DSH) launch:** `--agent dsh` runs DeepSeek's own TUI harness as a terminal worker
(wired 2026-11-23; a real worker ran on OpenCode Go and settled its dispatch `succeeded`). Setup,
gotchas and routing are in [`docs/orca-model-launch.md`](orca-model-launch.md) "DSH". Short form: it
needs the `dsh-tui` binary (`deepseek-harness-cli`) on PATH on Node ≥ 24, Orca's hook packages
installed in every dsh profile, and a model route — it defaults to **OpenCode Go**
(`deepseek-v4.1-flash`) with OpenRouter as fallback, because the first-party DeepSeek route has no key
and Bitdeer is unpaid. dsh has no Orca tool; its brief must tell it to report with
`orca orchestration send --type worker_done …`, or the coordinator settles the dispatch by hand.

Money-path, SoD and auth/token-custody work stays **Director-dispatched per issue** (one worker per
step, adversarial review, mutation checks) — now through Orca workers instead of pi.
Screen-by-screen UX/IA/IxD work runs with the `/restructure` skill.

## Briefs

A worker sees nothing of your session; the brief stands alone.
A CI-failure fix brief also says: download the run's artifacts, state the root cause from the trace and video, and fix that,
not the symptom (`docs/quality-gates.md`, "Don't waste CI minutes").

1. The task in one line, with the role contract (`.claude/agents/<role>.md`) it works to.
2. A read-first list of exact paths (spec, plan, reference slice, ADRs); the worker reads them itself.
3. The exact output: files, branch, PR target.
4. Scope fences: what not to touch, what is already decided.
5. A persistence clause (finish every item; stopping early with partial work is the known failure)
   and a final sentinel line (`DONE: <task>`) so a killed or truncated run is obvious.
   UI-change briefs also require `node scripts/affected-e2e.mjs` and its selected specs locally.
6. "Check your own work against the input list and report deviations."
7. Commit with the repo's configured git identity: never set `user.name`/`user.email`, never add a
   `Co-authored-by` or other attribution trailer (`.githooks/commit-msg` rejects them). Squash merges
   pass `--subject` and `--body` explicitly, or GitHub appends co-author lines for other commit authors.
8. Fix rounds: numbered findings, "fix all, change nothing else". After a killed run: list only
   the missing items, "don't rework what landed".

Workhorse models (Luna, Flash) are strong builders but weak readers of intent: spell out the
seams — exact files, names and the one behaviour each test must prove.

A brief that adds or changes a page carries the composition rule like a redesign brief (`docs/ux/screen-rules.md`, Composition).

## Verifying a worker

Never accept a completion report on its word:

- The artifact exists, ends with the sentinel, and `git diff` matches the claims.
- Grep the load-bearing claims (finding ids, AC ids, constants); render UI work yourself.
- Read the worker's gate evidence; re-run only a targeted check you doubt — CI runs the full suite.
- A killed or timed-out run leaves half-applied edits: `git diff` first, then a completion round,
  never a blind retry.
- Cross-family review complements your own read; it doesn't replace it. On anything
  load-bearing, run both.

Known failure tendencies: e2e assertions softened to "element exists" or wrapped in `.catch`
(reject on sight, BDD rule in `docs/spec-and-test-conventions.md`); honest-UX shortcuts such as fake progress; stopping
partway on long briefs; tests copied instead of importing the shipped code.

## Shared local database

Whole suites, pgTAP and browser runs go to the test box; the lock rules are in
[`docs/runbooks/test-runs.md`](runbooks/test-runs.md) (one DB-lock hold for reset+test). Briefs name
`scripts/test-box.sh` for the heavy proof. pgTAP fixtures: namespaced UUIDs, `begin;`/`rollback;`, `finish()`;
grep gate output for `Parse errors` (an aborted file reports zero tests and looks green).
Heavy local processes (the Supabase stack, vitest, browsers) are the Mac's real RAM cost:
`supabase stop` when not testing the DB.

## Cloud sessions

- **Start:** `claude --cloud "<brief>" [--environment <id>]` from the repo, on a pushed branch. One
  command per session; they show in the owner's session list. Never create a routine for one-off
  work (`.claude/hooks/cloud-launch-gate.sh` denies it): routines are for work that recurs.
- **`--cloud` needs an interactive terminal.** From an agent's shell (no terminal) it exits with an error and
  starts nothing; `script(1)` on macOS fails there too. Give it a pseudo-terminal, for example Python's
  `pty.spawn`, send its output to a log, and read the `session_…` id from the log. No id in the log within a
  minute means it did not start: run it once in the foreground and read the error before guessing at limits.
- **Message a running session:** `claude -p "<message>" --cloud session_<id> < /dev/null`. The
  Director sends mid-run changes itself; never ask the owner to paste.
- **Watch:** done refs (`git ls-remote origin 'refs/heads/cloud/done/*'`) and pushed branches.
- **One database per sandbox.** Apply [Batch integration](#batch-integration-owner-2026-11-23):
  builders share the database, so the lane executor owns its batch proof.
- Rules every cloud session follows: `docs/cloud-session-rules.md`.

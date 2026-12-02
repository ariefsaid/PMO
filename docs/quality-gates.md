# Quality gates: what must be true before commit, push and merge

Binding on every builder, reviewer and Director. `CLAUDE.md` lists the hard stops; this page holds the gates behind them.
The proof to run before a push to a branch CI will test is in [`docs/ci-push-rules.md`](ci-push-rules.md).

## Never red

A task is not complete while any test is red. Fix the code; never weaken, skip, delete or re-implement a test to get green.
A test that is genuinely wrong: say so explicitly and stop. Dispatched agents have claimed "all green" while committing red and
written tests that did not bind to shipped code, so the rule is mechanical: briefs advise, hooks enforce.

- **`.githooks/pre-commit`** (tracked; install once with `scripts/setup-hooks.sh`) blocks a red commit from any actor. It is fast and
  scoped: the edge-function test-binding guard plus `deno test` for the changed functions only. The full `npm run verify` stays a
  pre-push and CI concern (a slow hook gets bypassed).
- **`scripts/check-edge-fn-test-binding.mjs`** (also a CI step): an edge-function test imports the shipped handler from `./index.ts`.
  Copied `handle*WithDeps` functions or validators are a hard failure. Pattern (Supabase guidance,
  https://supabase.com/docs/guides/functions/unit-test): import the real handler and mock `globalThis.fetch`; no dependency
  injection in production code.
- **`scripts/agent-git-shim/git`**: prepend to a dispatch's PATH. It rejects `git commit --no-verify`, which really does bypass the
  hook, so this is the only layer that holds.
- **Mutation-check anything security-critical.** Break the rule (for example `const allowed = true`); the tests must go red. A suite
  that stays green while the handler is broken is not a suite.
- Skipped e2e tests, `process.env.CI` gating and the self-tested gates: [`docs/qa-portfolio.md`](qa-portfolio.md) "Enforcement".

## Local final gate

Every builder and brief runs these before a PR:

- `npm run check:guards`, `npm run typecheck`, `npx eslint --max-warnings=0 <touched files>`.
- The **directly touched test files**. Never `vitest --changed` or the full suite locally: CI owns the full run (push-to-`dev`
  backstop and the release PR), and a local near-full run queues every parallel build behind one lock for hours.
- The touched e2e journeys (`scripts/e2e-local.sh <fragment>`).
- UI changes also run `node scripts/affected-e2e.mjs` (`--run` executes; it refuses more than 40 specs locally, `--allow-broad`
  overrides) and rendered captures (`scripts/ux-proof.sh`).
- DB changes run only the touched pgTAP files (`supabase test db <files>`; CI's `pgtap` job is the full proof) plus
  `npm run migration-registers` (static; [`docs/runbooks/migration-registers.md`](runbooks/migration-registers.md)), all DB work
  under `scripts/with-db-lock.sh`. Database branches also run `scripts/check-schema-registrations.sh` against the reset local database.
- `scripts/with-test-lock.sh` only for the rare deliberate full run (`npm run verify:locked`). `db reset` (and
  `e2e-local.sh --reset`) only when your branch adds or changes a migration or seed.
- Reviewers and `release-engineer` read the builder's gate evidence and re-run only a targeted check they doubt: no outer re-verify chains.

## Lockfile

Never regenerate `package-lock.json` on macOS. `npm install` on darwin/arm64 silently prunes the wasm32-wasi optional dependencies
(`@emnapi/core`, `@emnapi/runtime`, via `@tailwindcss/oxide-wasm32-wasi`), and Linux CI then fails `npm ci` with
"Missing: @emnapi/core@… from lock file". It happens even with an unchanged `package.json`: the lock is not reproducible from a Mac.
Use `scripts/relock.sh` (regenerates in a `node:22` container, asserts the canary entries survived), then `npm ci` to sync `node_modules`.

## Coverage, typecheck, lint

At least 80% line coverage on changed code to merge; tests assert behaviour, not numbers. `npm run typecheck` reports zero errors;
ESLint reports zero errors (CI uses `--max-warnings=0`). Both block merge. (Full policy: `docs/product-expectations.md` Part C.)

## Branch flow and CI per target

- Work lands on `dev`, then is promoted to `main` (gated). `main` is the ceiling for autonomous work; `main`→`production` is a manual,
  owner-instructed promote only (see `CLAUDE.md` for the production stop). The owner's current ceiling can be lower than `main`;
  `CLAUDE.md` states it.
- **CI is the merge gate, scoped per target. CI confirms the proof already run; it does not discover.** A push made to find out is the mistake.
  - **PR to `dev`:** `verify` + affected `unit` tests + `pgtap` when `supabase/**` changes. Deno runs only for edge functions
    (`scripts/ci-test-scope.mjs`; config, setup, deps, `ci.yml`, deletions or more than 60 files force the full run). No browser e2e.
  - **Push to `dev`:** the full suite, as the backstop. A red push run is fixed on `dev` first.
  - **PRs to `main` gate on CI's `verify` + `integration`** (pgTAP, both e2e lanes, consent, visual, served-function smoke), run
    automatically. A red run there is fixed on `dev`. Push to `main`: `verify` smoke only.
  - Merge a PR to `dev` once its `verify`, `unit` and (when run) `pgtap` checks are green **and** every proof `docs/ci-push-rules.md`
    requires ran before the push.
- **Integration branch:** one dispatched full CI run (`scripts/ci-e2e.sh <branch> --full`) proves it before its PR to `dev`. Any other
  `dev`-branch dispatch only diagnoses. `integration` fires on a PR to `dev` only through `scripts/ci-e2e.sh` (a dispatch skips
  `verify` and pgTAP). `scripts/verify-main-pr.sh` reproduces CI's PR-to-`main` run for a failure CI could not report. Both are
  diagnosis tools only.
- **Concurrency:** up to two browser dispatches at once through the logged shared wrapper; at most two heavy local runs on the Mac.
  Statements work takes priority on shared resources. Rebase translation-file edits immediately before each PR.
- **Hotfix to `main`:** with no frontend change (no `pmo-portal/**` app code) it merges as a dev PR on `verify` + affected `unit` +
  `pgtap`; admin-merge without waiting for `integration`. Frontend hotfixes keep the full run. The next release runs the full suite.
- Don't repeat the full suite on the shared Mac.

## Don't waste CI minutes

- Read the rules before every push CI will test: `scripts/ci-round.sh ack` prints `docs/ci-push-rules.md` and stamps the commit.
  `.githooks/pre-push` refuses the push without the stamp, and refuses a fourth CI round on a branch without the owner's quoted OK
  (`CI_ROUND_OK`).
- A red release test is fixed only after its root cause is stated from the run's trace and video (`gh run download <run>`). A workaround
  that does not explain the failure is rejected, and a local green is not proof. The same test red twice: stop and re-diagnose; don't patch again.
- Batch release fixes into one PR to `dev`. Never push to `dev` (docs included) while the release PR's CI runs; it restarts it.
- No scheduled CI runs: agent evals run manually and locally (the `agent-evals` workflow is disabled).

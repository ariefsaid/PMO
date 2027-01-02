# What enforces each rule

A written rule holds only while the agent reads it and agrees. A rule with a mechanism holds
whatever the agent thinks. This page lists each rule in `CLAUDE.md` and what refuses the action
today. Audited 7 Dec 2026.

When a rule is broken a second time, do not reword it. Give it a mechanism from this table, or
delete it.

| Kind of rule | Mechanism that holds it |
|---|---|
| A fixed pattern in a command or a file | A hook or a check script that refuses it |
| "Do this work before that action" | A gate on the action that looks for evidence of the work (a stamp, a file) |
| A judgement (does the screen look right, is the cause real) | A second reader: a fresh reviewer, or the owner looking at the thing |

## Rules with a mechanism

| Rule | What refuses the action |
|---|---|
| Fast checks before CI sees a change | `scripts/prove.sh` stamps a commit only when every fast check passes. `.githooks/pre-push` refuses an unstamped commit. `.claude/hooks/pr-proof-gate.sh` refuses a pull request without the stamp. |
| A fourth CI round needs the owner's words | `scripts/ci-round.sh check`, called by the pre-push hook |
| One branch open to `dev` at a time | `scripts/ci-round.sh check` |
| A push to `main` or `production` needs the owner's words | `.githooks/pre-push` asks for `OWNER_OK` |
| The production database is reached only through its two scripts | `.claude/hooks/prod-db-path-gate.sh` |
| Git hooks are never skipped | `.claude/hooks/hook-bypass-gate.sh` |
| No attribution lines, authors or committers | `.githooks/commit-msg`, the pre-push hook, and CI's `checks` job |
| A commit does not go in red | `.githooks/pre-commit` |
| ADR and migration numbers do not collide | `.claude/hooks/pre-push-collision-gate.sh`, `check:adrs`, `check:migrations` |
| CI dispatches stay within their cap | `.claude/hooks/ci-e2e-gate.sh` |
| No browser run in CI before the batch is on `dev` | `scripts/ci-e2e.sh` refuses a branch that holds work which `dev` does not have |
| Screens are assembled from the library | `npm run check:ui-library` (new hand-built imports and raw tables fail) |
| A worker's branch joins a batch only when its proof passes | `scripts/accept-work.sh` runs each `Proof:` command and undoes the merge on a red one |
| A brief's facts come from the tracker, and a decision ticket is not dispatched | `scripts/brief.mjs` |
| A browser test run holds the shared lock | `.claude/hooks/browser-run-gate.sh` refuses a bare `playwright test` |
| A reply does not end on work it could do now | The owner's stop hooks: a phrase check and a second reader (local to the owner's machine) |
| A redesign covers the approved inventory | `scripts/check-ux-evidence.mjs` checks the target file, approval reference and every named capability. The independent reviewer verifies the actual decision. |
| A redesign reaches the owner with its reference and its list | `scripts/screen-gallery.mjs` refuses a screen folder that lacks one |
| Data goes through a typed repository | `check:typed-dals`, `check:shadow-types` |
| New words on a screen are in both languages | `check:i18n`, `check:plain-words`, `check:locale-terms` |
| Dates and "today" use the shared helpers | `check:dates`, `check:org-today` |
| A list read is paged | `check:unpaged-reads` |
| A rule that must hold in the database | Its pgTAP test, in CI's `pgtap` job |
| A database command waits its turn | `scripts/with-db-lock.sh` (the wrapper holds the lock; nothing refuses an unwrapped command) |

## Rules held by a second reader

| Rule | Who reads |
|---|---|
| A redesign visibly follows its reference | The owner approves the target picture before implementation. A fresh `bmad-review` compares it with the working screen |
| A red test has a named cause before its fix | The reviewer of the diff (`code-review-and-quality`) |
| Sign-in, permissions, RLS, tenancy and money get a security review | A fresh reviewer on the diff of each part, before it joins the batch |
| A role's job has a browser test that does the job | The coordinator arranges test-box proof as the job role |
| Dropping something from a screen needs the owner's words | The owner, on the keep/move/drop list |

## Rules that are text only

Each of these depends on the agent. The last column says why it stays that way.

| Rule | Why no mechanism yet |
|---|---|
| Keep weaknesses, personal data, secret locations and other products' names out of tracked files | No pattern separates them from ordinary text. The owner reads public text for a security change. |
| Token files and `.env` files stay unread | No incident. A read hook is the mechanism if one occurs. |
| Regenerate the lock file only with `scripts/relock.sh` | CI's install fails on a lock file made on a Mac, so the cost is one red step that `scripts/prove.sh` does not cover. Add a check if it occurs. |
| Work in your own worktree | The shared checkout is seldom wrong for long: the pre-commit hook and the batch branch rule catch most of it. |
| A worker does not close, comment on or relabel a ticket | The brief says so. No hook can tell a worker session from another session yet. |
| Never push while a branch's CI runs | The round counter limits the damage. |
| Import from `react-router` | A wrong import fails typecheck. |
| Writing rules for PR text, issues and docs | Judgement. The owner reads them. |

# PMO Portal

SaaS for contract- and project-based organizations. React 19 + Vite + TypeScript on Supabase
(Postgres, Auth, RLS, Storage). Multi-tenant through `org_id`.

## Hard stops
- **This repo is public.** Keep unpatched security weaknesses, personal data, secrets or their
  locations, and competitor names out of every tracked file, issue, PR and comment. Open-weakness
  detail goes in a private security advisory or the untracked `docs/private/`.
- **Production needs the owner's yes, in the current message, naming production.** That covers the
  `main` → `production` push, the production database, and production function deploys.
- **Work lands on `dev`.** Merging to `main` needs the owner's word; while a release PR's CI runs,
  nothing is pushed to `dev`.

## How to work
Your role comes from how the session started. A dispatch brief makes you a worker: do that one task,
commit locally, report proof, push nothing. Otherwise you are one session doing the owner's
request. Planning and screen work follow the BMad route; `/bmad` names the next step.

Build the change yourself in this session: read the code, write the test, make it pass. Work in your
own git worktree off `origin/dev`; the main checkout is shared. A new worktree needs `npm ci` in
`pmo-portal/` and `scripts/setup-hooks.sh`. Orca copies `.claude/skills` and `.agents/skills`, BMad
included, from the main checkout as APFS clones (no extra disk); a hand-made worktree copies them with `cp -cR`. Use subagents for independent
searches or genuinely parallel pieces. Fix the cause of a red test in the app; a test changes only
when the behaviour it describes changed on purpose.

**Work reaches `dev` in batches, features included.** CI is slow, so a change does not get a pull
request of its own. Commit locally; when a pull request to `dev` is already open, add your commits to
its branch, otherwise start `batch/<date>-<topic>` and keep adding until the batch is worth one CI
run. Push once, when the batch is proven (`docs/burst.md`). A batch that has been pushed takes no new
work: new commits wait for the next batch. The pre-push hook refuses a second open
branch. The only changes that ship alone are sign-in, permissions, RLS, tenancy and money.

Before a push, run `scripts/prove.sh` (`docs/ci-push-rules.md`): the fast checks. CI is the full proof.
A change to sign-in, permissions, RLS, tenancy or money also gets a security review of the diff, and
ships as its own PR (push it with the owner's words: `CI_ROUND_OK="<their words>" git push ...`).

## Layout
- `pmo-portal/` is the app; run npm there. Pages and routes sit at its root (`pages/`, `App.tsx`);
  `src/` holds `auth/ components/ hooks/ lib/`.
- `supabase/` holds migrations, pgTAP tests and edge functions; run `supabase` from the repo root.
- `scripts/` holds guards and tooling. `docs/` is reference, read on demand (index: `docs/README.md`).

## Patterns to copy
- **Reference slice:** `pmo-portal/pages/Companies.tsx` + `src/lib/db/companies.ts`.
- **Data:** screen → typed repository (`src/lib/repositories/`) → Supabase. The database stamps `org_id`.
- **Permissions:** `can()` / `<CanWrite>` (`src/auth/policy.ts`) decide what a role sees; RLS decides
  what it can do. A rule that must hold (approver ≠ author, admin-only delete) lives in the database
  with a pgTAP test. Archive with `archived_at` rather than delete.
- **Screens use the current design guidance**: [DESIGN.md](DESIGN.md) owns shared visual decisions
  and tokens; [docs/ux/screen-rules.md](docs/ux/screen-rules.md) owns screen content and interaction
  rules; [docs/ui-catalog.md](docs/ui-catalog.md) names reusable parts and examples;
  [docs/ux/screen-workflow.md](docs/ux/screen-workflow.md) gives the screen-owner review sequence.
  A shared style does not mean every route imports its code.
- **Screens are assembled from the library**: `src/components/shadcn` and `src/components/reui`
  (the ReUI data grid, filters, gantt, calendar). Add a part with `scripts/ui-add.sh <part>`. The
  hand-built set in `src/components/ui` only shrinks: `npm run check:ui-library` fails a new import
  of it and a new hand-written table.
- **Screen work follows the BMad route, each role in a fresh chat.** Sally (`bmad-agent-ux-designer`)
  audits the job and draws the target screen. The owner approves the picture. `bmad-build` builds to
  it. A fresh `bmad-review` compares the built screen with the approved picture. The builder never
  decides placement.
- **Dropping something from a screen needs the owner's words naming it.**
- **A feature for a role's job** gets one browser test that signs in as that role and does the job.

## Gotchas no config will tell you
- A comment that points at `docs/specs/`, `docs/plans/` or another removed folder is history, not a
  broken link: read it with `git show e1cd6e1dd:<path>` (`docs/README.md` lists what was removed).
- A hook that refuses a command names itself and the script to use instead. It judges the command
  being run, so searching for or writing about that command is fine.
- `npm run e2e` runs every browser lane; bare `npx playwright test` silently skips the serial lane.
- Import from `react-router` (v8 removed `react-router-dom`).
- Typecheck with `npm run typecheck`; a bare `tsc` runs out of memory.
- A new screen string goes in the feature's own locale file, English and Indonesian; `check:i18n`
  refuses a new key in `common.json`.
- Regenerate `package-lock.json` with `scripts/relock.sh`; `npm install` on a Mac drops Linux-only
  entries and breaks CI.
- Database and browser tests run on the test box, not the shared local stack: push the branch as
  `box/<name>` (no PR, no CI), then `scripts/test-box.sh`. A batch worker runs only its own unit
  test (`docs/burst.md`). Wrap any local database command in `scripts/with-db-lock.sh`.
- Schema reaches production through `scripts/db-push-prod.sh`; `seed.sql` is local only. Secrets
  come through `op-get.sh`; token files and `.env` files stay unread.
- Before pushing any branch, run `scripts/prove.sh`; the pre-push hook refuses a commit it has not
  stamped. A screen change also runs `scripts/prove.sh --box` while CI runs. A fourth CI round on
  one branch needs the owner's words. Git hooks are never skipped.
- Skills are edited in `.claude/skill-overrides/`; `scripts/vendor-skills.sh` installs them. They
  are tools to reach for, never a required sequence: a small change needs none of them.
- Commits and PRs carry no attribution lines. Docs-only changes push straight to `dev`.
- PR text, issues and docs are written for a person: whole sentences, one idea each, plain words, a
  table for any comparison.

## Read when touching
| Area | Read |
|---|---|
| A red test, a red CI run, a bug or a slow page | the `diagnosing-bugs` skill, before any fix |
| Money: budgets, invoices, payments, procurement, timesheet push | `docs/money-path-primer.md` |
| Supabase environments, secrets, deploys | `docs/environments.md` |
| A browser test | `docs/e2e-parallel-conventions.md` |
| A screen | [DESIGN.md](DESIGN.md) (visual tokens); [screen rules](docs/ux/screen-rules.md) (required behaviour); [UI catalog](docs/ui-catalog.md) (library parts and examples); [screen workflow](docs/ux/screen-workflow.md) (review sequence); the rendered proof beside its reference, `node scripts/proof.mjs /route --ref <url>` |
| A heavy test run, the locks, the test box | `docs/runbooks/test-runs.md` |
| The assistant: prompts, tools, evals | `docs/adr/0050-*`, `docs/adr/0052-*` |
| A domain term or a past ruling | `docs/glossary.md`, `docs/decisions.md` |
| Getting work to `dev`: batches, and bursts of parallel builds | `docs/burst.md` |
| Which skill fits a task | the `ask-matt` skill |
| The issue tracker, its labels, the domain docs | `docs/agents/` |
| What to work on next | the pinned Roadmap issue on GitHub |

<!-- bmad:context -->
<!-- Verified 2026-12-18 against 8153178232. Managed by bmad-project-context. Refresh replaces this block. Keep manual additions outside the markers. -->

## PMO Portal

PMO supports contract- and project-based organisations. The React 19, Vite and TypeScript app uses Supabase with organisation isolation through `org_id`. GitHub issues hold the roadmap and specifications. Start with [docs/README.md](docs/README.md) for deeper documentation.

## Policy

- This repository is public. Keep unpatched security weaknesses, personal data, secrets, their locations and competitor names out of tracked files, issues, PRs and comments. Use private security advisories or untracked `docs/private/` for sensitive findings.
- Production requires the owner's explicit approval in the current message naming production. This covers the push from `main` to `production`, the production database and function deployments.
- Land work on `dev`. Merging to `main` requires the owner's approval. Freeze pushes to `dev` while release PR CI runs.
- A dispatch brief makes you a worker. Complete the assigned task, commit locally, report proof and push nothing. Otherwise complete the owner's request in this session.
- Work in a dedicated worktree from `origin/dev`. Never edit in the shared checkout. After a merge to `dev`, update it with `git merge --ff-only origin/dev`. Use subagents for independent searches or genuinely parallel work.
- Read the code, write the failing test and implement the correction. Fix failures in the app. Change a test expectation only when the intended behaviour changes.
- Follow [docs/burst.md](docs/burst.md) for batches and parallel delivery. Group features and fixes locally on `batch/<date>-<topic>`. Keep one open delivery branch. Push once per proven round. A pushed batch takes only its fixes. Queue new work for the next batch.
- Ship sign-in, permissions, RLS, tenancy and money changes in the same batch as the other work, to save CI minutes. Each such part needs its own security review before it joins the batch. A fresh reviewer then reads these files once more on the joined batch. Join each part with its own merge commit, so that it can come out alone. Name the reviews in the PR text.
- Push documentation-only changes directly to `dev` under the release rules. Never bypass hooks or add attribution lines to commits or PRs.
- Write issues, PRs and documentation in plain, complete sentences. Use one idea per sentence and tables for comparisons.

## Where things are

- Run app npm commands in `pmo-portal/`. Start with `App.tsx`, `pages/` and `src/{auth,components,hooks,lib}`.
- Run Supabase commands from the repository root. Find migrations, pgTAP tests and Edge Functions under `supabase/`. Use `scripts/` for tooling and guards.
- Edit the published guide in `docs/user-guide/`. The `docs-site/` build regenerates its content from that source.
- Read `workers/availability-probe/README.md` before changing the probe. Keep its synthetic journey read-only and its telemetry allowlisted. Read `landing/README.md` for the standalone landing page.
- For issues, labels and domain references, read `docs/agents/`. Start work selection with the pinned GitHub Roadmap issue.
- Resolve domain terms through `docs/glossary.md` and past rulings through `docs/decisions.md`.
- For budgets, invoices, payments, procurement or timesheet push, read `docs/money-path-primer.md`.
- For Supabase environments, secrets or deployments, read `docs/environments.md`.
- For assistant prompts, tools and evaluations, read `docs/adr/0050-*` and `docs/adr/0052-*`.

## Running and verifying

- Use Node 22, at least 22.22.0, for the app and proof. The test lock rejects other majors. Match CI's Deno 2.7.11 for Edge Functions.
- In a new worktree, run `npm ci` inside `pmo-portal/` and `scripts/setup-hooks.sh` from the root. Verify `.claude/skills` and `.agents/skills` include BMad. Orca provisions both from the main checkout. For manual Mac worktrees use APFS copies with `cp -cR`.
- Use `npm run typecheck`. Bare `tsc` can exhaust memory. Regenerate the app lockfile with `scripts/relock.sh`. Mac npm installs can remove Linux dependencies required by CI.
- Before fixing a bug, slow page, failing test or red CI run, use `diagnosing-bugs` to establish the cause.
- Read `docs/e2e-parallel-conventions.md` for browser tests and `docs/runbooks/test-runs.md` for heavy runs, locks and the test box.
- Run database and browser tests on the test box. Push a `box/<name>` branch without a PR or CI, then use `scripts/test-box.sh box/<name> db` or `scripts/test-box.sh box/<name> e2e`. Wrap every local database command in `scripts/with-db-lock.sh`. Batch workers run only their own unit tests and `npm run check:guards`.
- Use `npm run e2e` for all three browser lanes. Bare Playwright can overlap tests that require isolation.
- Before pushing, run `scripts/prove.sh` for the fast checks and commit stamp. Follow `docs/ci-push-rules.md` for push rules and authorised hotfixes. CI supplies the full proof.
- CI limits: one batch to `dev`, at most three rounds. Then `main`, at most three rounds. A fourth round needs the owner's words.
- `dev` needs no browser tests. Run them on the merged `dev` before the pull request to `main`. Use the pre-merge dev SHA as `PROVE_BASE` for affected checks with `scripts/prove.sh --box`.
- Apply production schema changes through `scripts/db-push-prod.sh` only after production approval. Keep `seed.sql` local. Obtain secrets through `op-get.sh`. Never read token or `.env` files.

## Conventions that differ from defaults

- Use `/bmad` for planning and screen workflow decisions. Use the smallest workflow that covers the change. A trivial edit needs no ceremony. Consult `ask-matt` for supporting engineering tools.
- In the app, follow `pages/Companies.tsx`, `src/lib/repositories/companies.ts` and `src/lib/db/companies.ts`. Route screen data through typed repositories. Let the database assign `org_id`.
- Before adding a read, a save or a database function, read [how a screen reads data](docs/adr/0129-how-a-screen-reads-data.md).
- Use `can()` in `src/auth/policy.ts` and `CanWrite` in `src/auth/usePermission.tsx` for visibility. Enforce access through RLS and database functions. Test database invariants such as approver separation and admin-only deletion with pgTAP. Archive through `archived_at`.
- Import routing from `react-router`. Put new screen strings in the feature locale files in English and Indonesian. Keep new keys out of `common.json`.
- Build screens from `src/components/shadcn` and `src/components/reui`. Add parts with `scripts/ui-add.sh <part>`. Keep legacy `src/components/ui` imports shrinking and use library tables. Run `npm run check:ui-library`. Scope heavy code to its route.
- For screens, read [DESIGN.md](DESIGN.md) for visual tokens, [screen rules](docs/ux/screen-rules.md) for behaviour, [catalog](docs/ui-catalog.md) for parts, [workflow](docs/ux/screen-workflow.md) for review and [lessons](docs/ux/lessons.md) for prior failures.
- Start with the role, task, decision and existing capabilities. Investigate current behaviour, specifications, past decisions and approved references. Diagnose reported friction using information architecture, cognitive effort, familiar interactions, progressive disclosure and recovery.
- Give each specialist a fresh chat. Sally (`bmad-agent-ux-designer`) audits the job and designs the target screen. The owner approves the picture. Amelia (`bmad-agent-dev`) implements it. A fresh `bmad-review` compares the rendered result with the approved picture. The builder never decides placement.
- Preserve every capability and permission. Moving an action requires a working destination. Removal requires the owner's words naming it.
- Give each role-job feature a browser test that signs in as that role, completes the job and verifies the outcome.
- Verify shared behaviour once, inspect each consumer for differences and reuse valid evidence. Read `docs/ux/field-bindings.md` and `docs/ux/evidence-check.md` for the checks.
- Render screens beside their references with `node scripts/proof.mjs /route --ref <url>`. Keep screenshots and review evidence private.

## Known pitfalls

- Reproduce the reported revision, role, state and viewport. A different screenshot cannot disprove a fault. Review the actual job and rendered hierarchy independently of automated checks.
- Capture recurring mistakes with cause, correction and evidence. Prefer a regression test or guard. Record remaining UX judgment lessons in `docs/ux/lessons.md`.
- Read removed specifications and plans with `git show e1cd6e1dd:<path>`. See `docs/README.md` for the removed set.
- Follow the permitted alternative named by a refusing hook. Its command check permits searching and documenting the command.
- Edit tracked project skills in `.claude/skill-overrides/`. Refresh with `scripts/vendor-skills.sh`. Preserve BMad and the parked skills listed in `.claude/skills-parked.txt`.

<!-- /bmad:context -->

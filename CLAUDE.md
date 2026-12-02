# PMO Portal — project instructions

> ## ⚠️ THIS REPO IS PUBLIC
>
> `github.com/ariefsaid/PMO` is **world-readable**. Every commit, issue, PR, and comment is published permanently — indexed by
> search engines and scrapers; deleting later does not un-publish (history, forks, caches survive).
>
> **Never write into any tracked file, issue, PR, or comment:**
> - **Unpatched security weaknesses** — no "X has no auth check", no missing-control checklists. The window between writing and
>   fixing is exactly when it is useful to an attacker. A weakness may be described publicly only **after** its fix has shipped.
> - **PII** — names, personal emails, phones, account-shape enumeration hints.
> - **Secrets or their coordinates** — keys, vault/item names, env-var names, internal hostnames, tenant IDs.
> - **Competitor analysis** — comparisons, gap analyses, screenshots or notes naming products we're compared against. They go in
>   `docs/private/` only; public text says "competitor review".
>
> **Open-weakness detail goes instead to:** a GitHub **private security advisory** (`Security → Advisories`), the local-only
> `docs/private/` (own git repo, no remote, ignored via `.git/info/exclude`; reviews/audits of unfixed defects go here), or the
> Director's private memory (`public-repo-hygiene-open-items` holds the current set). In-repo docs carry only a **neutral stub**
> that names no path and no missing control; restore the detail to the docs when the fix ships. Before filing anything touching
> security, auth, infra, or people: `gh repo view --json visibility` and act on what it says.

Production SaaS for **contract- and project-based organizations** (not industry-specific). Single-tenant with a forward-compatible
`org_id` seam, so it scales to B2B multi-tenancy without a rewrite. Start every session at the pinned Roadmap issue (#1571).

## Hard stops

- ⛔ **Production:** never push, deploy or promote to `production` without the owner's explicit, per-instance, this-message "yes"
  naming production. That covers `git push origin main:production`, CF Pages prod, prod DB push (`db-push-prod.sh`), prod reseed and
  prod edge-function deploy. Never infer it from "do it all", "ship it", a stated deploy plan or an earlier approval; ambiguity means stop and ask.
- ⛔ **Branch ceiling:** release to `dev` only until the owner explicitly changes it. Do not merge, push or promote to `main` or production.
- ⛔ **Never red:** a task is not complete while any test is red. Never weaken, skip, delete or re-implement a test to get green;
  fix the code. Hooks enforce this (`docs/quality-gates.md`).
- ⛔ **Lockfile:** never regenerate `package-lock.json` on macOS; use `scripts/relock.sh`.
- ⛔ **Shared database:** the local Supabase stack is one database for every worktree. Run every DB command under
  `scripts/with-db-lock.sh`; whole suites, pgTAP and browser runs go to the test box (`docs/runbooks/test-runs.md`).
- ⛔ **No attribution lines** in commits or PRs, including `Co-Authored-By`. Before every push, run
  `git log --format=%B origin/dev..HEAD | grep -qi co-authored`; a match means stop and fix the unpushed message.

## Repo layout

- `pmo-portal/` — the app (React 19 + Vite + TypeScript). Run npm and vite here. **Pages and routes live at the app root**
  (`pmo-portal/pages/`, `pmo-portal/App.tsx`), not under `src/`; `src/` holds only `auth/ components/ hooks/ lib/`
  (DAL `lib/db/*`, repositories, format). Reference slice: `pages/Companies.tsx` + `src/lib/db/companies.ts`.
- `docs/specs/` `docs/plans/` `docs/adr/` — specs, plans, architecture decisions. `pmo-portal/e2e/` — Playwright acceptance tests.
  `supabase/migrations/` — schema + RLS.
- `.claude/agents/`, `.claude/skills/` — role agents and vendored skills (skills gitignored; `scripts/vendor-skills.sh`).
  **Edit skills only in `.claude/skill-overrides/<name>/`**; edits in `.claude/skills/` are destroyed on re-vendor.
  Config the skills read: `docs/agents/{issue-tracker,triage-labels,domain,skills}.md`.

## Read-before-you-touch

Read the matching document when the action applies; do not read them by default.

| About to… | Read |
|---|---|
| Start any build, dispatch a worker, or choose an executor or model | [`docs/orca-dispatch.md`](docs/orca-dispatch.md); routing classes in [`docs/factory-workflow.md`](docs/factory-workflow.md) § Executor routing |
| Run an issue as Director: per-issue loop, merge a PR, clean up after a merge, claim a fact or "done" | [`docs/director-playbook.md`](docs/director-playbook.md); review battery in [`docs/qa-portfolio.md`](docs/qa-portfolio.md) |
| Push a branch CI will test, or fix a red CI run | [`docs/ci-push-rules.md`](docs/ci-push-rules.md) (`scripts/ci-round.sh ack` before the push), then [`docs/quality-gates.md`](docs/quality-gates.md) |
| Commit, open a PR, or decide which checks must be green (local final gate, CI per target, hotfix) | [`docs/quality-gates.md`](docs/quality-gates.md) |
| Write a spec, plan or test, or tag an `AC-###` | [`docs/spec-and-test-conventions.md`](docs/spec-and-test-conventions.md) |
| Author or edit an e2e spec | [`docs/e2e-parallel-conventions.md`](docs/e2e-parallel-conventions.md) |
| Run a whole suite, pgTAP or a browser run, or take a lock | [`docs/runbooks/test-runs.md`](docs/runbooks/test-runs.md) |
| Edit a migration, RLS policy, table or function | [`docs/environments.md`](docs/environments.md), [`docs/runbooks/migration-registers.md`](docs/runbooks/migration-registers.md), [`docs/product-expectations.md`](docs/product-expectations.md) Part C (reversible migrations, RLS on every business table, `org_id` seam) |
| Touch local or prod Supabase, secrets, or a deploy | [`docs/environments.md`](docs/environments.md) |
| Bump or audit an edge-function `deno.json` pin | [`docs/runbooks/edge-fn-pins.md`](docs/runbooks/edge-fn-pins.md) |
| Add an entity, repository, form or permission gate | [`docs/director-playbook.md`](docs/director-playbook.md) § 8 (architecture patterns, reference slice) |
| Change a money flow (budget activate, invoice or payment submit, procurement transition, timesheet push) | [`docs/money-path-primer.md`](docs/money-path-primer.md) |
| Change a screen, or the owner says a screen looks wrong | [`docs/ux/screen-rules.md`](docs/ux/screen-rules.md), [`docs/ux/screen-owner-runbook.md`](docs/ux/screen-owner-runbook.md), [`docs/design-workflow.md`](docs/design-workflow.md) |
| Change agent or LLM prompts, tools, evals or the assistant panel | [ADR-0050](docs/adr/0050-layered-agent-prompt-charter-and-skills.md), [ADR-0052](docs/adr/0052-agent-eval-harness.md); run the eval harness locally (not CI) after prompt or tool changes: it is the real gate |
| Seed a client or operate PMO through the CLI | [`docs/runbooks/pmo-cli.md`](docs/runbooks/pmo-cli.md) |
| Pick a skill or settle which skill owns a concern | [`docs/agents/skills.md`](docs/agents/skills.md) |
| Add a term or change a rule | `docs/glossary.md`; an architectural or irreversible choice gets an ADR; the rule goes in the document that owns its subject |
| Judge what "done" means for a layer or role | [`docs/product-expectations.md`](docs/product-expectations.md) (binding charter and Definition of Done) |

New rules go to the owning document above, not here. Adding a line to this file needs a line removed.

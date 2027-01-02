# `docs/` index

Reference, read on demand.

## Removed on purpose (2026-12-06)
The owner cut the agent instruction layer: too many rules, some contradicting each other, were
making agents slower and less reliable. These were deleted deliberately. Do not recreate them.

| Removed | What it was |
|---|---|
| `docs/specs/`, `docs/plans/`, `docs/briefs/`, `docs/reviews/`, `docs/spikes/` | Per-feature specs, build plans and point-in-time reviews. The code and its tests are the record now. |
| `docs/evidence/` | Proof screenshots from the November build rounds. Tests still write here; the folder is ignored. |
| `.claude/agents/`, `.codex/agents/`, `adws/`, `justfile` | The role roster and the old build factory. |
| `docs/director-playbook.md`, `factory-workflow.md`, `orca-dispatch.md`, `orca-model-launch.md`, `qa-portfolio.md`, `design-workflow.md`, `cloud-session-rules.md`, `product-expectations.md`, `kanna-program.md`, `docs/archive/`, `docs/superpowers/`, `docs/owner-digests/` | Process rules for orchestrating agents. |
| `docs/history.md` | Archive of finished work from June to October 2026, with old orders and model rules. Read it with `git show 949fc8d718:docs/history.md`. |

Older docs, ADRs and code comments may still cite these paths. Every file is in git at the last
commit before the cut:

```bash
git show e1cd6e1dd:docs/specs/<name>.spec.md
git ls-tree -r --name-only e1cd6e1dd -- docs/plans
```

## What is here
| Path | Holds |
|---|---|
| `agents/` | Current GitHub issue, triage, domain and enforcement guidance. |
| [UX lessons](ux/lessons.md) | Recurring screen failures and ways to check the correction. |
| `decisions.md` | Locked owner rulings. Grep by topic. |
| `glossary.md` | Domain language. The definition wins when usage conflicts. |
| [`DESIGN.md`](../DESIGN.md) | Shared visual identity and tokens. |
| `adr/` | Architecture decisions and their reasons. |
| [Reading data](adr/0129-how-a-screen-reads-data.md) | How a screen reads data and how a database function stays fast, with the checks. |
| `environments.md` | Supabase environments, secrets handling, deploys, branch cleanup. |
| `money-path-primer.md` | How money flows are built. Read before touching one. |
| `e2e-parallel-conventions.md` | Browser test isolation rules. |
| `burst.md` | How to run many builds at once: builds fan out, tests run once on the integration branch. |
| `ci-push-rules.md` | The page the pre-push hook makes you read. |
| `ui-catalog.md` | The five UI tiers and every block and page template. Enforced by `check:catalog` and `check:screen-imports`. |
| [`ux/screen-rules.md`](ux/screen-rules.md) | Required content and behaviour for a screen. |
| [`ux/screen-workflow.md`](ux/screen-workflow.md) | The current screen-owner sequence and authority map for design, rules and library parts. |
| `ux/evidence-check.md` | The local check that rejects incomplete or stale UX evidence. |
| `ux/field-bindings.md` | The local check of what each form control stores and where its options come from. |
| `jtbd.md` | Jobs per role. |
| `runbooks/` | Operations: client CLI, test runs, incidents, restore, integrations. |
| `user-guide/` | The published user guide. |
| `analytics-events.md`, `posthog-dashboards.md` | Analytics contract and dashboards. |
| `retention.md` | Data retention registry, enforced by `scripts/check-retention.mjs`. |
| `backlog.md` | Open debts and follow-ups that no GitHub issue holds. The Roadmap issue (#1571) is current. |

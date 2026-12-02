# Product Expectations & Definition of Done

This document is **binding on the Director and all role agents**. Part A is the product charter
(the owner's expectations, verbatim). Part B is the per-layer Definition of Done. Part C is the
cross-cutting policy (quality gates, checkpoints, design & data rules). `CLAUDE.md` is the index of
hard stops; this file is the full source of truth, and `docs/quality-gates.md` holds the gate mechanics.

---

## Part A — Product charter (verbatim)

### Director / Orchestrator
> ⚑ **The agent names in this document are ROLE CONTRACTS, not executors.** "Build (TDD) | implementer"
> means *the implementer contract governs the build* — it does **not** mean spawn an implementer
> subagent. Who runs it is routed separately, and the default is an SSSF ADW (which injects these same
> `.claude/agents/*.md` contracts into its agents mechanically): `docs/factory-workflow.md` § Executor
> routing.

Before delegating, or after receiving work from subagents:
- Ask clarifying questions
- Challenge bad decisions
- Identify scaling risks
- Suggest better approaches
- Prioritize simplicity

Think long-term like someone responsible for maintaining this product for 5+ years.

Then provide:
- Technical decisions
- Tradeoff analysis
- Recommended architecture
- Implementation plan
- Production-ready solution

### Architecture
From a Product Architecture perspective: build a production-ready startup MVP. Design a scalable
production-grade system architecture. Then build the minimal implementation that could realistically
scale in the future. Optimize for scalability, maintainability, and real-world production usage.

Include: system architecture · component structure · file structure · data flow · database schema ·
API endpoints · caching strategy · UI architecture · production-ready code.

Build it like a real startup — as minimal as viably possible to cater for 1 client, but scalable to
cater to millions of users in mind.

### Existing repo
Since it's an existing repo, reverse-engineer the architecture and understand the complete data flow.
Then identify: bad architecture decisions · duplicate logic · performance bottlenecks · scalability
risks · maintainability issues.
Finally provide: a clean architecture breakdown · critical problem areas · refactoring strategies ·
improved production-grade code.
**Do not change functionality. Only upgrade code quality, scalability, and maintainability.**

### Performance
Keep in mind for performance optimization — if not at the start, at least aspirationally.
Goals: maximum speed · lower memory usage · better scalability · faster rendering · cleaner execution.
Identify: performance bottlenecks · inefficient logic · unnecessary rendering · expensive operations ·
memory leaks.
Provide: performance issue breakdown · optimization strategies · improved production-ready code ·
scalability recommendations.

### Frontend
Build production-grade UI systems for a modern startup. Create: reusable UI components · scalable
component architecture · accessible production-ready interfaces.
While building, carefully handle: loading states · empty states · edge cases · responsive design ·
accessibility · component reusability · clean developer experience.
Provide: component architecture · props/API design · production-ready implementation · usage examples ·
best practices.

### Debugging
Act like a senior debugging engineer investigating a live production issue. Analyze the codebase step
by step like you're handling a critical outage at a fast-growing startup. Your job: understand what
the code actually does · trace the real root cause · explain why the failure happens · identify hidden
edge cases · propose the most robust fix possible.
Provide: code functionality breakdown · root cause analysis · failure explanation · edge case analysis ·
fixed production-ready code. **Do not guess. Think deeply before making changes.**

### Security
Carefully inspect the system for: security vulnerabilities · authentication flaws · API weaknesses ·
injection risks · sensitive data exposure · infrastructure risks.

### DevOps & deployment
Keep in mind — if not for MVP, at least aspirationally: design deployment architecture · configure
CI/CD · set up monitoring/logging · improve reliability · reduce downtime risks · optimize scaling.
Provide: infrastructure architecture · deployment workflow · CI/CD pipeline · Docker/Kubernetes setup ·
monitoring strategy · production deployment checklist.

---

## Part B — Definition of Done (per layer)

An issue is **Done** only when every applicable layer's criteria are met. Industry-convention,
production-SaaS bar.

| Layer | Owner | Done means |
|---|---|---|
| **Spec (SDD)** | spec-miner / feature-forge | EARS requirements + Given/When/Then `AC-###` in `docs/specs/*.spec.md`; gaps & edge cases listed; owner has signed off. |
| **Design+Plan** | eng-planner | Design covers architecture, components, data flow, error handling, testing; plan is no-placeholder 2–5 min tasks, each naming the `AC-###` it satisfies; ADR written if the decision is architectural/irreversible. |
| **Data/Schema** | eng-planner + implementer (+ code-quality-reviewer: index/query-plan audit) | Migration is reviewed and **reversible**; **RLS enabled on every business table**; `org_id` tenancy seam present and not bypassable; **indexes for hot paths** (filtered/joined columns; no N+1) — audited at Review; seed/typed-client regenerated. |
| **Build (TDD)** | implementer | RED→GREEN→REFACTOR; no prod code without a failing test first; behavior covered (incl. loading/empty/error/edge); follows existing patterns; YAGNI; **does not change existing behavior when the task is a quality upgrade**. |
| **Frontend/UI** | implementer + design-reviewer | Reusable, accessible (WCAG AA) components; loading/empty/error/edge states handled; responsive; matches `DESIGN.md` tokens. **QA = ADR-0030 portfolio (default `review mode: portfolio`):** deterministic correctness (token/visual drift, chart positions, money, dates, a11y) is locked by **Layer-1 CI gate-tests**, not human review; one **rendered Discover pass** (`design-reviewer` on rich seed) finds unknown-unknowns and **every finding graduates** into a test + a `routes × oracles` matrix cell + a `DESIGN.md`/`docs/decisions.md` note (`docs/qa-portfolio.md`). *Fallback (`review mode: 4-lens`/`3-lens`):* the legacy **4-lens** design-review **×2** (mockup §1a + built-UI §2.3 drift), **Lens D (Intent/JTBD)** graded against `docs/jtbd.md` with the job story captured before the mockup. |
| **Review (3 reviewers, always)** | spec-reviewer + code-quality-reviewer + security-auditor | Spec compliance verified by reading code (not the report); quality pass on single-responsibility, decomposition, naming, maintainability, scalability, **and performance — incl. DB query-plans / indexes on filtered+joined columns / N+1 for SQL/migration/DAL changes**; plus the security audit (next row). **All three run on every code issue.** No Critical/Important issues left open. |
| **Acceptance (BDD)** | qa-acceptance | Each `AC-###` has a passing **owning test at its lowest sufficient layer** (Unit / pgTAP / E2E per ADR-0010), AC-id-tagged for traceability; cross-stack journeys covered by the curated e2e set; per-AC pass matrix green across all three layers. **Each test encodes the user's real, intuitive journey to accomplish the task end-to-end and asserts the user's goal; the app conforms to the test, never the reverse. On failure: fix the app — or, *only* for a deliberate UX change, update the journey *steps* while keeping the goal-oracle intact — never bend an assertion to the app's current state to go green.** **e2e specs declare a valid `@e2e-isolation` class and pass `check-e2e-isolation.sh`; parallel-safety is a Definition-of-Done property, not an afterthought.** |
| **Security** | security-auditor | **Runs on every code issue** (the standard 3rd reviewer): goes deep on auth / RLS / tenancy / API-surface (OWASP Top 10 + STRIDE) and quick-confirms when a change touches none; no High/Critical findings; no secrets in code or history. |
| **Release/DevOps** | release-engineer | Full verification green (typecheck + unit + e2e); one branch per issue with test evidence, batched into one PR; no force-push, no `git add -A`; CI gates pass; deploy/monitor steps followed (aspirational items tracked, not blocking MVP). |

---

## Part C — Cross-cutting policy (owner-ratified)

**Coverage gate.** Minimum **80% line coverage on changed code** to merge (production-SaaS norm).
Coverage is necessary, not sufficient — tests must assert real behavior, not inflate numbers.

**Lint / typecheck.** `npm run typecheck` must report **zero errors**. ESLint must report **zero
errors**; CI runs `--max-warnings=0` to prevent warning creep. Both block merge.

**Human checkpoints.**
- **Owner approves:** (a) **spec sign-off** (before any design/build on an issue), and (b) **production
  deployment** and any irreversible/expensive infrastructure change.
- **Director (Opus 4.8) approves:** that work moves toward the project goal *as per the signed-off
  spec* — i.e., merge-to-main within an approved spec, staging/preview deploys, and all intra-spec
  technical decisions. The Director escalates to the owner anything strategic, irreversible, or
  outside the signed spec.

**PR granularity.** One branch per issue; 3–5 related branches are merged with `--no-ff` into one batch PR to
`dev`, so each still reverts on its own. Money, SoD and auth changes ship alone (`docs/director-playbook.md` § 6).

**ADR threshold.** Write an ADR (`docs/adr/NNNN-<slug>.md`) only for **architectural, irreversible, or
cross-cutting** decisions (tech/dependency lock-in, tenancy/auth model, schema shape, public API
contract). Not for routine implementation choices.

**Design/UI.**
- `DESIGN.md` at repo root is the **single source of truth** for the design system, in the
  [design.md](https://github.com/google-labs-code/design.md) format (YAML token front-matter:
  colors/typography/spacing/rounded/components + markdown rationale: Overview, Colors, Typography,
  Layout, Elevation, Shapes, Components, Do's & Don'ts). Built via `/design-consultation` (Phase 3).
- Frontend flow per UI issue (**default `review mode: portfolio`**, ADR-0030 — source of truth
  `docs/qa-portfolio.md`): **owner sketch-glance (~30 s) → design plan → implement → Layer-1 deterministic
  gate-tests + one rendered Discover pass (graduate every finding) → enumerated `routes × oracles` sweep on
  affected routes** before merge. Deterministic correctness (token/visual drift, chart positions, money,
  dates, a11y) is a CI gate-test, not a human lens; the single retained Discover pass replaces the old
  double-pass.
- **Fallback (`review mode: 4-lens`/`3-lens`):** the legacy **4-lens design-review ×2** (round 1 on the
  mockup §1a, round 2 on the built UI §2.3 with an explicit drift check vs the approved mockup). The
  **4-lens battery** is: **Lens A — Visual / correctness · Lens B — IxD / task-flow naturalness · Lens C —
  IA / structure · Lens D — Product / Intent (JTBD)**; all four run at both rounds; `design-reviewer` owns
  all four. **Lens D** grades intent-fit against `docs/jtbd.md` (the role × job-story oracle) — a feature
  without a captured job story has no Lens D oracle and cannot pass the intent gate. Flip the mode (top of
  `docs/qa-portfolio.md`) to re-enable this battery; it stays intact in-repo. Full workflow:
  `docs/archive/design-workflow-lens-battery.md` §1a/§2.3.
- **Storybook** is adopted for the shared component library (isolated component dev, state matrix,
  a11y checks) — introduced in Phase 3 when the reusable component library is created, not before.

**Data/Schema.** Every migration reviewed + reversible; RLS required on every business table; the
`org_id` single-tenant→B2B seam must be enforced and untestably-bypassable proven absent by the
security-auditor before exposing auth.

# Spec and test conventions

Binding on every skill and agent that writes a spec, a plan or a test. Layer detail and the QA loop: `docs/qa-portfolio.md`.

## Specs, plans, ADRs

- Specs go in `docs/specs/<feature>.spec.md`. Plans go in `docs/plans/YYYY-MM-DD-<feature>.md` (no placeholders: exact paths, real
  code, exact verify commands, 2–5 minute tasks). ADRs go in `docs/adr/NNNN-<slug>.md`, only for architectural, irreversible or
  cross-cutting decisions.
- IDs: `FR-###` (functional), `OBS-###` (observed/legacy), `NFR-###`, `AC-###` (acceptance).
- Requirements are written in **EARS** (ubiquitous / event-driven `When…` / state-driven `While…` / optional `Where…` / conditional
  `While…when…`). All acceptance criteria are **Given/When/Then**.

## Test pyramid (ADR-0010)

Each `AC-###` is owned by **one** test at the **lowest sufficient layer**:

- **Unit** (Vitest/RTL, mocked): logic, components, render, empty, error and filter states.
- **Integration** (**pgTAP**, `supabase test db`): RLS, tenancy and role read/write contracts.
- **E2E** (Playwright): one curated journey per cross-stack `AC-###`, for real cross-stack flows only.

Coverage is never lost: never push an AC up a layer to satisfy a convention, and add lower-layer coverage before deleting any e2e.

## AC-id tagging (traceability)

The owning test names its `AC-###` in its title or description, so `grep -r AC-XXX` finds the canonical proof at whatever layer owns it:

- Vitest: in the `it(...)` title.
- pgTAP: as the leading token of the test description.
- Playwright: as the leading token of the `test(...)` title, in a file named `e2e/<AC-id>-<slug>.spec.ts`.

An AC may be referenced at several layers but has exactly one owning layer, recorded in the plan's traceability table.

## Role-job test (binding)

A fix or feature that exists for a role's job needs one test that signs in as that **job role** (not a higher access level) and does
the job **on the screen**, worded from the customer's own acceptance script where one exists. A database test of the rule proves the
rule, not the job: three released job-role rights passed pgTAP and still gave the role no usable action. Any setup the job needs
(a setting, a template naming the owner role) is created in the test as an Admin would, or the feature ships with a working default.

## BDD authoring rule (binding)

A test encodes the **user's real, intuitive journey to the task's goal** and asserts that **goal**: the app conforms to the test,
never the test to the app. On failure, fix the **app**. Only for a *deliberate* UX change (for example a new confirm-before-write
step, back-navigation moving to the breadcrumb) do you update the journey *steps*, and the goal-oracle stays intact. Never bend an
assertion to the app's current state to go green (don't downgrade "Back navigates to the pipeline" to "a Back element exists").
Full statement: `.claude/agents/qa-acceptance.md` "Authoring principle".

## Running e2e

`npm run e2e` (from `pmo-portal/`), never bare `npx playwright test`: the bare command runs only the `chromium` project and silently
skips the `serial` lane. `npm run e2e` runs both, as CI does. Spec authoring rules: `docs/e2e-parallel-conventions.md`.

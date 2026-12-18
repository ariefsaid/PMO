# E2E parallel-safety conventions (binding)

One-page checklist for **every new/edited `pmo-portal/e2e/*.spec.ts`**, so the `workers:4` parallel
lane stays green.

New feature UI copy belongs in its own i18next namespace, not `public/locales/{en,id}/common.json`, to keep parallel feature slices editing separate files. Add matching `public/locales/en/<feature>.json` and `public/locales/id/<feature>.json` files with identical key trees, then call `useTranslation('<feature>')`; namespaces load lazily from the existing locale URL and missing keys fall back to `common`. Existing `common.json` keys remain in place; the namespace guard rejects new common keys unless their exact key is recorded in `scripts/i18n-common-key-allowlist.json`. This is the authoring contract; it is enforced by
`pmo-portal/playwright.config.ts` + `scripts/check-e2e-isolation.sh` — don't re-derive it, link it.

## 1. Default to parallel-safe — pick the LOWEST class that fits

Preference order: **read-only > self-isolated > dedicated-row > serial**. `serial` is a **last
resort**: it must be justified in a one-line comment in the spec header (why the journey is
intrinsically org-global), never chosen as the default or to dodge a race you could isolate away
instead.

| Class | Definition | Lane |
|---|---|---|
| `read-only` | Only navigates/asserts; no DB write (incl. `page.route`-mocked edge fns) | `chromium`, parallel |
| `self-isolated` | Creates its own uniquely-named data; cleans up | `chromium`, parallel |
| `dedicated-row` | Owns an expendable seed row nobody else reads (P012/P013…) | `chromium`, parallel |
| `serial` | Mutates org-global singletons (feature flags, entitlements, shared user roles, org-wide budget/version state) | `e2e/serial/`, `--workers=1` |

## 2. How to be `self-isolated`

- Create your **own** data with a unique name/id every run — `` `Test View ${Date.now()}` ``, a
  `crypto.randomUUID()` suffix, etc. Never mutate a shared seed row (P001, P002, SP-2401, the seed
  org's shared users) — another worker may be reading it concurrently.
- Clean up in `afterEach` (or a service-role delete), and never assume an empty table: local runs
  don't reset the DB by default (`scripts/e2e-local.sh`), so a rerun must not trip on its own
  leftovers.
- Need data scoped **per worker** rather than per test? Use `testInfo.workerIndex` /
  `process.env.TEST_WORKER_INDEX` to namespace it (worker-scoped fixture, `scope: 'worker'`) —
  workers are separate processes with separate browser contexts and cannot share state or globals.

## 3. When `serial` is truly required

Only for journeys that mutate state shared across the whole org/suite — entitlement toggles,
operator/incident flags, ClickUp domain-ownership flips, budget-version activation on a shared
project, admin user-role changes. Then:

1. Put the file under `pmo-portal/e2e/serial/` (dir = lane; the guard checks tag↔dir consistency).
2. Tag `// @e2e-isolation: serial` with a one-line why.
3. Reset whatever you mutated in `afterEach` so the spec is retry-safe and doesn't poison the next
   run.

**Leftovers that broke other journeys (2026-11-22 round; each cost a CI pass):**

- Reset an org-wide setting in `finally`/`afterAll`, with the change made *inside* the `try`. A spec that failed
  before its reset left the setting on and broke the three specs after it.
- Two specs that flip the same org-wide setting both belong in the serial lane, even if each passes alone.
- Never open "the first row" of a shared list (`.first()`); another journey's short-lived record can be there and
  be gone by the time the page loads. Open a seeded record or the one the spec created.
- A date range that ends "today" is inclusive: the record stays active for the rest of the day and shows up for
  the same seeded user in other journeys. End it yesterday, and scope a button to the spec's own row.
- Seed dates on the organisation's calendar, not the UTC clock; the two differ from 17:00 to 24:00 UTC.
- A shared fixture must fill a field that becomes required when shared data grows (a delivery location once a
  project has several).

`test.describe.configure({ mode: 'serial' })` is for genuinely *dependent* tests only (per
Playwright's own guidance, it's discouraged) — it is not a substitute for the `e2e/serial/` lane.

## 4. Every spec MUST carry the tag

Line 1 (or near it): `// @e2e-isolation: read-only | self-isolated | dedicated-row | serial`.
`scripts/check-e2e-isolation.sh` (wired into `npm run verify` + all 3 CI jobs) blocks merge on: a
missing/invalid tag, a lane/tag mismatch, a `read-only` spec that writes, or a non-`serial`/
non-`dedicated-row` spec that service-role-writes a known shared seed id. Name the class **and** a
one-line why in the same comment or the line above it.

## 5. Money / ERP UI flows — never hang a worker on a live call

Don't let a test block on a real served-function or external-ERP round-trip. Mock the call via
`page.route` (this keeps the spec `read-only` or `self-isolated`, and fast); only the dedicated
"served"/live-bench specs are allowed to drive the real integration lane, and those must be
`dedicated-row` or `serial` per their actual blast radius, never assumed `read-only` just because
they don't touch Postgres directly.

## 6. Browser lane isolation

Agents run browser tests on the test box under [the test runbook](runbooks/test-runs.md).
The application script below shows the three lanes and their required separation.

```bash
npm run e2e
# == playwright test --project=chromium && playwright test --project=serial --workers=1 && playwright test --project=consent
```

**Why two phases, not one run:** Playwright's `workers` setting is **global** to an invocation — a
single run cannot pin the `serial` project to 1 worker while `chromium` uses 4. Two invocations is
the simplest way to guarantee `serial` specs never overlap the parallel batch or each other; each
invocation owns fresh dev servers (`reuseExistingServer: false`).

**Where a failure's evidence lives:** Playwright CLEARS its `outputDir` at the start of every
invocation, so each invocation gets its own directory under the config's root
(`os.tmpdir()/pmo-portal-test-results` → `chromium/`, `serial/`, `consent/`). Sharing one directory
lets a later phase delete an earlier phase's trace, video and error-context — which is exactly what
made a chromium red un-root-causable under `affected-e2e.mjs --run`. That script and
`scripts/e2e-local.sh`'s no-arg path each pass `--output` per phase and print the paths; a
single-invocation run keeps the config default, so CI's `pmo-portal-test-results/` upload still
covers every lane.

## 7. The PR→`main` gate is CI; `verify-main-pr.sh` reproduces it locally

CI's `verify` + `integration` run automatically on every PR that targets `main` and decide the merge
(owner 2026-09-30; this replaced the 2026-07-24 local-simulation rule). **`scripts/verify-main-pr.sh`**
reproduces that run locally for diagnosis — e.g. when a CI job timed out before printing its
failures. It follows CI's order and semantics — guards, typecheck, lint, the unit suite once under
coverage + changed-lines ≥80, build, repo contract tests, Deno boot-smoke + unit suites, a DB reset
(`--fresh-stack` also restarts the shared stack), complete pgTAP, the whole Playwright portfolio
under `CI=true` (`chromium` parallel, served-function smoke, consent, then
`serial --workers=1`, no retries).

Why the ordering is load-bearing: `scripts/serve-functions.sh` tears down its temporary
edge-runtime container on exit, but **Kong keeps routing `functions/v1/*` to the vanished upstream
until the stack restarts**. The release lanes restart Supabase immediately after the smoke and
before consent/serial; the wrapper exports `SUPABASE_FUNCTIONS_URL` only to its child, so those
later invocations do not inherit the removed functions endpoint. Running the smoke before the
long serial lane makes its result visible earlier without leaving later tests against stale Kong
routing. `scripts/ci-integration-order.test.mjs` asserts the lane order and restart placement in
both `ci.yml` and `verify-main-pr.sh`.

### ⚑ Edge functions are NOT served in either environment by default

`supabase/config.toml` sets `[edge_runtime] enabled = false` — for **CI and local alike**. The only
thing that serves `functions/v1/*` is `scripts/serve-functions.sh`, which starts its own container
and exports **`SUPABASE_FUNCTIONS_URL`**. That variable — never `process.env.CI` — is the signal a
spec must gate on.

Gating on `CI` gets the polarity backwards in both directions, and we have shipped it twice:
- the bench specs threw *in* CI because they assumed CI had an ERPNext bench (fixed #371/#372);
- `AC-INV-001` skipped *in* CI and ran locally, where it 503'd on every run — passing CI by absence
  while being permanently red on a developer machine.

The canonical form (matches the bench specs):
```ts
const FUNCTIONS_URL = process.env.SUPABASE_FUNCTIONS_URL ?? '';
const READY = Boolean(FUNCTIONS_URL && /* whatever else the lane needs */);
if (FUNCTIONS_URL && !READY) throw new Error('served lane is up but misconfigured — never a silent skip');
(READY ? test : test.skip)(...)
```
Skip when the lane is absent; **throw** when it is present but broken. A spec that mocks
`functions/v1` via `page.route` needs no gate at all — prefer that.

Targeted failing-spec reruns and `scripts/e2e-local.sh` are inner-loop tools — never a substitute
for this gate. Environment gotchas the script enforces/documents: node ≥22 (node 18 fails inside
vitest with a misleading `node:util`/`styleText` error), and `SUPABASE_FUNCTIONS_URL` stays UNSET
for the ordinary lane (so bench-only specs skip).

For CI-parity locally (DB lock + `.env.local`), use `scripts/e2e-local.sh` from the repo root instead
of calling `playwright test` directly.

## Timing budget annotations

The integration lane audits each Playwright attempt's duration against its test timeout: **75% or more warns; 85% or more fails** (inclusive boundaries). A deliberately tighter per-journey target uses Playwright's details annotation:

```ts
test('journey title', {
  annotation: { type: 'time-budget-ms', description: '90000' },
}, async ({ page }) => {
  // Keep the complete user-goal oracle.
});
```

The description must be a positive integer in milliseconds and strictly below the existing test timeout. The audit warns at 75% of that budget and fails at the budget itself; the earlier generic or explicit threshold always wins, so an annotation cannot relax the gate. Durations are per attempt, not summed across retries. Keep the existing timeout and assertions; when a journey approaches its budget, split the journey while retaining its oracles rather than raising the timeout, skipping a case, or weakening an assertion. Missing or invalid lane reports are incomplete evidence, not a complete portfolio pass.

## Source of truth (don't duplicate, link)

- Design and rationale: removed with the old specs; read it with `git show e1cd6e1dd:docs/superpowers/specs/2026-07-11-e2e-parallel-isolation-design.md`
- Config: `pmo-portal/playwright.config.ts` (the `setup` / `chromium` / `serial` projects)
- Guard: `scripts/check-e2e-isolation.sh`
- Quick table for authors: `pmo-portal/e2e/README.md`

## Sources (Playwright best practice)

- https://playwright.dev/docs/test-parallel
- https://www.checklyhq.com/docs/learn/playwright/testing-in-parallel/
- https://www.browserstack.com/guide/playwright-parallel-test

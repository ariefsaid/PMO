# Prove startup single-read (branch perf/1129-startup-single-read @ aa6c13e78, merged with origin/dev, no conflicts)

Sandbox: Docker, local Supabase stack, supabase db reset. DB files changed (migration 2810, its rollback, pgTAP 2810).

## Step 4 — pgtap job (every step, CI order): ALL PASS
- Migration prefix collision check | exit=0 | 
- Financial statement script tests | exit=0 | # tests 20 # pass 20 # fail 0 
- Reset DB | exit=0 | 
- Project short-name migration round trip | exit=0 | 
- Isolation denominator guard self-test | exit=0 | 
- Isolation denominator guard | exit=0 | 
- Schema registration scratch proof | exit=0 | # tests 1 # pass 1 # fail 0 
- Isolation proof self-test | exit=0 | 
- Anon-definer inventory | exit=0 | 
- pgTAP supabase test db (all) | exit=0 | Files=1179, Tests=29324, 450 wallclock secs ( 6.97 usr  1.84 sys + 11.41 cusr  7.04 csys = 27.26 CPU) Result: PASS 
- Receiving rollback proof | exit=0 | Files=1, Tests=7,  0 wallclock secs ( 0.01 usr +  0.01 sys =  0.02 CPU) Result: PASS 
- Isolation proof read+write | exit=0 | 
- Capture rollback harness | exit=0 | Files=1, Tests=46,  1 wallclock secs ( 0.03 usr  0.00 sys +  0.02 cusr  0.02 csys =  0.07 CPU) Result: PASS 
- Assignment rollback harness | exit=0 | Files=1, Tests=5,  0 wallclock secs ( 0.01 usr  0.01 sys +  0.01 cusr  0.00 csys =  0.03 CPU) Result: PASS 
- 2277 order-family rollback proof | exit=0 | Files=1, Tests=7,  0 wallclock secs ( 0.02 usr  0.00 sys +  0.01 cusr  0.00 csys =  0.03 CPU) Result: PASS 
- Undo kind-order rollback harness | exit=0 | Files=1, Tests=4,  0 wallclock secs ( 0.02 usr  0.00 sys +  0.01 cusr  0.00 csys =  0.03 CPU) Result: PASS 
- Contract quantities rollback harness | exit=0 | Files=1, Tests=5,  0 wallclock secs ( 0.01 usr  0.01 sys +  0.01 cusr  0.01 csys =  0.04 CPU) Result: PASS 
- Plans feature-enforcement rollback harness | exit=0 | Files=1, Tests=7,  1 wallclock secs ( 0.01 usr  0.02 sys +  0.04 cusr  0.03 csys =  0.10 CPU) Result: PASS 
- Plans limit rollback harness | exit=0 | Files=1, Tests=9,  0 wallclock secs ( 0.02 usr +  0.01 sys =  0.03 CPU) Result: PASS 
- Watermarks per-org rollback harness | exit=0 | Files=1, Tests=16,  0 wallclock secs ( 0.01 usr  0.01 sys +  0.01 cusr  0.00 csys =  0.03 CPU) Result: PASS 
- Stock posting rollback harness | exit=0 | Files=1, Tests=8,  0 wallclock secs ( 0.02 usr  0.00 sys +  0.00 cusr  0.01 csys =  0.03 CPU) Result: PASS 
- Stock posting two-session race | exit=0 | 
- Stock connect rollback harness | exit=0 | 
- Stock connect two-session race | exit=0 | # tests 1 # pass 1 # fail 0 
- AI credit allocation race | exit=0 | # tests 4 # pass 4 # fail 0 
- Fiscal year ensure script tests | exit=0 | # tests 2 # pass 2 # fail 0 

## Step 5 — unit (CI command `vitest run --coverage --shard=i/6`, sequential)
Shards 1,2,3,6 as 6-way shards; shards 4 and 5 timed out at my 10-minute foreground limit, so they were run as 12-way shards 7-10 (same slices). Union = 2834 files, matching `vitest list`.
| shard | Test Files | Tests |
|---|---|---|
| 1/6 | 468 passed | 4748 passed |
| 2/6 | 472 passed | 4579 passed |
| 3/6 | 471 passed, 1 skipped (472) | 5194 passed, 2 skipped |
| 7/12 | 237 passed | 2543 passed |
| 8/12 | 237 passed | 2573 passed |
| 9/12 | 237 passed | 2598 passed |
| 10/12 | 1 failed, 236 passed (237) | 1 failed, 2305 passed (2306) |
| 6/6 | 474 passed | 4801 passed |

One failure: `src/lib/agent/checkEdgeFnErrorReporting.test.ts` > "exits 1 and names the specific file when a function's index.ts cannot be read (unreadable-file case)". Error: `expected '✗ supabase/functions/erpnext-sweep/in…' to match /could not read this file/`. The test does `chmod 000` on a file and expects a read error; this sandbox runs as uid 0, which ignores file modes, so the file was read normally. Not in the changed files; an artifact of running as root, expected to pass on CI (non-root). Not re-run as non-root.

## Step 7 — typecheck and guards
- `npm run typecheck`: exit 0, no errors.
- `npm run check:guards`: **RED** at `check:typed-dals` (exit 1):
  ```
  UNTYPED DB ACCESS: src/lib/db/shellBootstrap.ts:33
    return data as unknown as ShellBootstrap;
    call the generated type instead: drop the cast, or regenerate database.types.ts.
  check-typed-dals: 1 new cast(s), 0 stale exemption(s).
  ```
  Changed file responsible: `pmo-portal/src/lib/db/shellBootstrap.ts` (line 33; the `supabase.rpc('shell_bootstrap')` result is cast instead of typed from `database.types.ts`). The chain stops at the first red, so I ran every later guard in the chain on its own (check:migrations through check:layout-baseline, 24 guards): all exit 0. Guards before typed-dals (anon-definer-inventory, shadow-types) passed in the chain.

### Browser failures: 25 failing tests in the full run; each re-run once alone

| # | lane | spec | test | alone | time alone |
|---|---|---|---|---|---|
| 1 | chromium | AC-ECX-030-direct-cost-account.spec.ts | AC-ECX-030 Admin requests a direct-cost account in en | PASS (load-sensitive) | 7915 ms |
| 2 | chromium | AC-ECX-030-direct-cost-account.spec.ts | AC-ECX-030 Admin requests a direct-cost account in id | FAIL (real) | 8723 ms |
| 3 | chromium | AC-NBR-020-invoice-deep-link.spec.ts | AC-NBR-020 invoice deep link shows the record before the list request finishes | PASS (load-sensitive) | 9053 ms |
| 4 | chromium | AC-PCH-001-purchase-payment-channel.spec.ts | AC-PCH-001 #2698: payment channels are on for everyone, Finance sets a channel on a reques | PASS (load-sensitive) | 17512 ms |
| 5 | chromium | AC-S21-005-task-list-review.spec.ts | Supporting proof: Admin reviews the ClickUp list, saves the source, and reads back the bin | FAIL (real) | 0 ms |
| 6 | chromium | layout/dashboard.layout.spec.ts | @layout AC-FAA-010: long Indonesian money values stay fully visible in Executive KPI tiles | FAIL (real) | 8525 ms |
| 7 | chromium | layout/* (figure-layout helper) | @layout AC-RD-GEOM-001: executive dashboard at 1440px (Bahasa) | FAIL (real) | 8876 ms |
| 8 | chromium | layout/* (figure-layout helper) | @layout AC-RD-GEOM-001: executive dashboard at 390px (Bahasa) | FAIL (real) | 8916 ms |
| 9 | chromium | layout/financial-statements.layout.spec.ts | @layout AC-008 support: company native trial balance fits at 390px in id/light | FAIL (real) | 9899 ms |
| 10 | chromium | layout/financial-statements.layout.spec.ts | @layout AC-008 support: company native trial balance fits at 390px in id/dark | FAIL (real) | 9946 ms |
| 11 | chromium | layout/financial-statements.layout.spec.ts | @layout AC-008 support: company native trial balance fits at 1440px in id/light | FAIL (real) | 9059 ms |
| 12 | chromium | layout/financial-statements.layout.spec.ts | @layout AC-008 support: company native trial balance fits at 1440px in id/dark | FAIL (real) | 10264 ms |
| 13 | chromium | layout/procurement-columns.layout.spec.ts | @layout #1791/#2497: at 1440px every column holds its text whole with no sideways scroll ( | FAIL (real) | 24409 ms |
| 14 | chromium | layout/procurement-files.layout.spec.ts | @layout AC-BUPOT-021 id 360px renders a recorded ledger and details | FAIL (real) | 13471 ms |
| 15 | chromium | layout/procurement-files.layout.spec.ts | @layout AC-BUPOT-021 id 1440px renders a recorded ledger and details | FAIL (real) | 14211 ms |
| 16 | chromium | layout/project-detail.layout.spec.ts | @layout AC-BWO-004: Bahasa Indonesia at 1024px and 1440px — Invoice is inside the list's v | FAIL (real) | 66373 ms |
| 17 | chromium | layout/project-detail.layout.spec.ts | @layout AC-008 support: project totals fit at 390px in id/light | FAIL (real) | 9403 ms |
| 18 | chromium | layout/project-detail.layout.spec.ts | @layout AC-008 support: project totals fit at 390px in id/dark | FAIL (real) | 10000 ms |
| 19 | chromium | layout/project-detail.layout.spec.ts | @layout AC-008 support: project totals fit at 1440px in id/light | FAIL (real) | 10384 ms |
| 20 | chromium | layout/project-detail.layout.spec.ts | @layout AC-008 support: project totals fit at 1440px in id/dark | FAIL (real) | 10241 ms |
| 21 | chromium | layout/sales.layout.spec.ts | @layout AC-SBC-001: Bahasa Indonesia at 390px and 1440px — every card descendant stays ins | FAIL (real) | 62461 ms |
| 22 | chromium | layout/sales.layout.spec.ts | @layout AC-S24-004: phone identity, geometry, disclosure, and canonical activation in id/l | FAIL (real) | 11365 ms |
| 23 | chromium | layout/sales.layout.spec.ts | @layout AC-S24-004: phone identity, geometry, disclosure, and canonical activation in id/d | FAIL (real) | 10949 ms |
| 24 | serial | serial/AC-IXD-PROC-W5-3-approvals-inbox.spec.ts | AC-IXD-PROC-W5-3-role: an Engineer with nothing to decide at /approvals is denied (AccessD | PASS (load-sensitive) | 6080 ms |
| 25 | serial | serial/hide-prices-screens.spec.ts | Admin hides purchase and stock prices from a requester while a procurement manager still s | FAIL (real) | 67753 ms |

Load-sensitive (passed alone): 1, 3, 4, 24. Real (failed again alone): 2, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 25.

### Real failures, grouped by cause

**A. Bahasa Indonesia (`id`) locale is not applied at start-up — 20 tests (#2, 6–23 except 13 and 16 differ in symptom only; #25 same family).**
Failing step: the first assertion after sign-in/navigation. Error, first lines (identical across the group):
```
Error: expect(locator).toHaveAttribute(expected) failed
Locator:  locator('html')
Expected: "id"
Received: "en"
Timeout:  5000ms
```
Variants of the same cause: `getByText('Belum ada akun biaya langsung untuk: Material')` not found (#2); `getByRole('region', { name: 'Angka perusahaan' })...` not found (#6); `tbody getByText('Material')` not found after 20 s (#13); `getByLabel('Deskripsi item baru')` not found (#25); 60 s test timeouts (#16, #21).
What the page showed: a fully signed-in app with the whole shell in English ("Primary navigation", "Dashboard", "Delivery", "Site reports"), where the test had set the user's language to Bahasa Indonesia and expected Indonesian labels and `<html lang="id">`.
Most likely responsible: `pmo-portal/src/auth/AuthProvider.tsx` together with `pmo-portal/src/lib/db/shellBootstrap.ts` (`seedShellQueries` seeds the org locale defaults and related queries straight from the single start-up read, so the language choice is decided before the user's saved language applies). This is a hypothesis from the diff and the symptom; I did not bisect, and I did not run the same tests on `origin/dev` as a baseline.

**B. `S21_HANDLER_SERVER_EXITED_EARLY` — #5 (`AC-S21-005-task-list-review.spec.ts:124`).** Fails in 0 ms on re-run, before any page loads: the test's own edge-function handler server (`e2e/support/AC-S21-005-*`) exits at launch. No page was shown. No changed file is involved; most likely this sandbox (cause not diagnosed).

### Load-sensitive (passed alone)
#1 AC-ECX-030 (en), #3 AC-NBR-020 invoice deep link, #4 AC-PCH-001 payment channel, #24 AC-IXD-PROC-W5-3 engineer denied at /approvals. All failed on a 5 s or 2.5 s assertion timeout in the full run and passed alone in 6–17 s.

### Other facts
- Browser totals across all 13 chunks: 834 passed, 25 failed, 35 skipped, 2 did not run (retries off).
- Pre-push identity check: the merge commit `9d3a5b59e` (origin/dev merged into the branch under test) is authored "Claude <noreply@anthropic.com>" because I made it in step 1 before setting the git identity. It is in the pushed history of `tmp/1129-prove-startup`. I did not force-push or rewrite it. Remove this branch, or rewrite the merge, before anything from it reaches a PR.
- Step 3: `npx playwright install` was not run; the sandbox's preinstalled Chromium was used, and the browser lane works (smoke test and 834 passes).
- Tests rewrote tracked screenshots under `docs/evidence/`; I discarded those changes and did not commit them.
- Step 6 ran per lane through `scripts/e2e-local.sh --project=<lane>` (what `affected-e2e.mjs --run` itself calls), not `npm run e2e -- <files>`, which runs all three projects against every file list.

## Verdict
Not ready for the one push. Red: (1) `check:guards` / `check:typed-dals` on `shellBootstrap.ts:33`; (2) 20 Bahasa-locale browser tests that fail alone, cause A; (3) #5 unexplained, sandbox-suspect. Database: all green. Unit: green except one root-only test.

### Browser failures: 25 failing tests in the full run; each re-run once alone

| # | lane | spec | test | alone | time alone |
|---|---|---|---|---|---|
| 1 | chromium | AC-ECX-030-direct-cost-account.spec.ts | AC-ECX-030 Admin requests a direct-cost account in en | PASS (load-sensitive) | 7915 ms |
| 2 | chromium | AC-ECX-030-direct-cost-account.spec.ts | AC-ECX-030 Admin requests a direct-cost account in id | FAIL (real) | 8723 ms |
| 3 | chromium | AC-NBR-020-invoice-deep-link.spec.ts | AC-NBR-020 invoice deep link shows the record before the list request finishes | PASS (load-sensitive) | 9053 ms |
| 4 | chromium | AC-PCH-001-purchase-payment-channel.spec.ts | AC-PCH-001 #2698: payment channels are on for everyone, Finance sets a channel on a reques | PASS (load-sensitive) | 17512 ms |
| 5 | chromium | AC-S21-005-task-list-review.spec.ts | Supporting proof: Admin reviews the ClickUp list, saves the source, and reads back the bin | FAIL (real) | 0 ms |
| 6 | chromium | layout/dashboard.layout.spec.ts | @layout AC-FAA-010: long Indonesian money values stay fully visible in Executive KPI tiles | FAIL (real) | 8525 ms |
| 7 | chromium | layout/* (figure-layout helper) | @layout AC-RD-GEOM-001: executive dashboard at 1440px (Bahasa) | FAIL (real) | 8876 ms |
| 8 | chromium | layout/* (figure-layout helper) | @layout AC-RD-GEOM-001: executive dashboard at 390px (Bahasa) | FAIL (real) | 8916 ms |
| 9 | chromium | layout/financial-statements.layout.spec.ts | @layout AC-008 support: company native trial balance fits at 390px in id/light | FAIL (real) | 9899 ms |
| 10 | chromium | layout/financial-statements.layout.spec.ts | @layout AC-008 support: company native trial balance fits at 390px in id/dark | FAIL (real) | 9946 ms |
| 11 | chromium | layout/financial-statements.layout.spec.ts | @layout AC-008 support: company native trial balance fits at 1440px in id/light | FAIL (real) | 9059 ms |
| 12 | chromium | layout/financial-statements.layout.spec.ts | @layout AC-008 support: company native trial balance fits at 1440px in id/dark | FAIL (real) | 10264 ms |
| 13 | chromium | layout/procurement-columns.layout.spec.ts | @layout #1791/#2497: at 1440px every column holds its text whole with no sideways scroll ( | FAIL (real) | 24409 ms |
| 14 | chromium | layout/procurement-files.layout.spec.ts | @layout AC-BUPOT-021 id 360px renders a recorded ledger and details | FAIL (real) | 13471 ms |
| 15 | chromium | layout/procurement-files.layout.spec.ts | @layout AC-BUPOT-021 id 1440px renders a recorded ledger and details | FAIL (real) | 14211 ms |
| 16 | chromium | layout/project-detail.layout.spec.ts | @layout AC-BWO-004: Bahasa Indonesia at 1024px and 1440px — Invoice is inside the list's v | FAIL (real) | 66373 ms |
| 17 | chromium | layout/project-detail.layout.spec.ts | @layout AC-008 support: project totals fit at 390px in id/light | FAIL (real) | 9403 ms |
| 18 | chromium | layout/project-detail.layout.spec.ts | @layout AC-008 support: project totals fit at 390px in id/dark | FAIL (real) | 10000 ms |
| 19 | chromium | layout/project-detail.layout.spec.ts | @layout AC-008 support: project totals fit at 1440px in id/light | FAIL (real) | 10384 ms |
| 20 | chromium | layout/project-detail.layout.spec.ts | @layout AC-008 support: project totals fit at 1440px in id/dark | FAIL (real) | 10241 ms |
| 21 | chromium | layout/sales.layout.spec.ts | @layout AC-SBC-001: Bahasa Indonesia at 390px and 1440px — every card descendant stays ins | FAIL (real) | 62461 ms |
| 22 | chromium | layout/sales.layout.spec.ts | @layout AC-S24-004: phone identity, geometry, disclosure, and canonical activation in id/l | FAIL (real) | 11365 ms |
| 23 | chromium | layout/sales.layout.spec.ts | @layout AC-S24-004: phone identity, geometry, disclosure, and canonical activation in id/d | FAIL (real) | 10949 ms |
| 24 | serial | serial/AC-IXD-PROC-W5-3-approvals-inbox.spec.ts | AC-IXD-PROC-W5-3-role: an Engineer with nothing to decide at /approvals is denied (AccessD | PASS (load-sensitive) | 6080 ms |
| 25 | serial | serial/hide-prices-screens.spec.ts | Admin hides purchase and stock prices from a requester while a procurement manager still s | FAIL (real) | 67753 ms |

Load-sensitive (passed alone): 1, 3, 4, 24. Real (failed again alone): 2, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 25.

### Real failures, grouped by cause

**A. Bahasa Indonesia (`id`) locale is not applied at start-up — 20 tests (#2, #6–#23, #25; some differ only in the first symptom they hit).**
Failing step: the first assertion after sign-in/navigation. Error, first lines (identical across the group):
```
Error: expect(locator).toHaveAttribute(expected) failed
Locator:  locator('html')
Expected: "id"
Received: "en"
Timeout:  5000ms
```
Variants of the same cause: `getByText('Belum ada akun biaya langsung untuk: Material')` not found (#2); `getByRole('region', { name: 'Angka perusahaan' })...` not found (#6); `tbody getByText('Material')` not found after 20 s (#13); `getByLabel('Deskripsi item baru')` not found (#25); 60 s test timeouts (#16, #21).
What the page showed: a fully signed-in app with the whole shell in English ("Primary navigation", "Dashboard", "Delivery", "Site reports"), where the test had set the user's language to Bahasa Indonesia and expected Indonesian labels and `<html lang="id">`.
Most likely responsible: `pmo-portal/src/auth/AuthProvider.tsx` together with `pmo-portal/src/lib/db/shellBootstrap.ts` (`seedShellQueries` seeds the org locale defaults and related queries straight from the single start-up read, so the language choice is decided before the user's saved language applies). This is a hypothesis from the diff and the symptom; I did not bisect, and I did not run the same tests on `origin/dev` as a baseline.

**B. `S21_HANDLER_SERVER_EXITED_EARLY` — #5 (`AC-S21-005-task-list-review.spec.ts:124`).** Fails in 0 ms on re-run, before any page loads: the test's own edge-function handler server (`e2e/support/AC-S21-005-*`) exits at launch. No page was shown. No changed file is involved; most likely this sandbox (cause not diagnosed).

### Load-sensitive (passed alone)
#1 AC-ECX-030 (en), #3 AC-NBR-020 invoice deep link, #4 AC-PCH-001 payment channel, #24 AC-IXD-PROC-W5-3 engineer denied at /approvals. All failed on a 5 s or 2.5 s assertion timeout in the full run and passed alone in 6–17 s.

### Other facts
- Browser totals across all 13 chunks: 834 passed, 25 failed, 35 skipped, 2 did not run (retries off).
- Pre-push identity check: the merge commit `9d3a5b59e` (origin/dev merged into the branch under test) is authored "Claude <noreply@anthropic.com>" because I made it in step 1 before setting the git identity. It is in the pushed history of `tmp/1129-prove-startup`. I did not force-push or rewrite it. Remove this branch, or rewrite the merge, before anything from it reaches a PR.
- Step 3: `npx playwright install` was not run; the sandbox's preinstalled Chromium was used, and the browser lane works (smoke test and 834 passes).
- Tests rewrote tracked screenshots under `docs/evidence/`; I discarded those changes and did not commit them.
- Step 6 ran per lane through `scripts/e2e-local.sh --project=<lane>` (what `affected-e2e.mjs --run` itself calls), not `npm run e2e -- <files>`, which runs all three projects against every file list.

## Verdict
Not ready for the one push. Red: (1) `check:guards` / `check:typed-dals` on `shellBootstrap.ts:33`; (2) 20 Bahasa-locale browser tests that fail alone, cause A; (3) #5 unexplained, sandbox-suspect. Database: all green. Unit: green except one root-only test.

## Step 6 — browser (affected-e2e vs origin/dev, --allow-broad: 480 of 545 specs; 329 chromium lane, 151 serial lane; retries 0; chunks of 40; run per lane via scripts/e2e-local.sh --project=<lane>, the command affected-e2e.mjs --run itself uses)
| chunk | exit | secs | result |
|---|---|---|---|
| chromium.chunk.00 | 0 | 496 |  60 passed (8.2m), |
| chromium.chunk.01 | 1 | 487 |  2 failed, 4 skipped, 57 passed (8.1m), |
| chromium.chunk.02 | 1 | 548 |  2 failed, 6 skipped, 61 passed (9.1m), |
| chromium.chunk.03 | 1 | 590 |  1 failed, 2 did not run, 76 passed (9.8m), |
| chromium.chunk.04 | 0 | 448 |  57 passed (7.4m), |
| chromium.chunk.05 | 0 | 509 |  58 passed (8.5m), |
| chromium.chunk.06 | 0 | 524 |  57 passed (8.7m), |
| chromium.chunk.07 | 1 | 1069 |  15 failed, 165 passed (17.8m), |
| chromium.chunk.08 | 1 | 238 |  3 failed, 39 passed (3.9m), |
| serial.chunk.00 | 1 | 570 |  1 failed, 16 skipped, 50 passed (9.5m), |
| serial.chunk.01 | 0 | 696 |  8 skipped, 61 passed (11.6m), |
| serial.chunk.02 | 0 | 764 |  1 skipped, 52 passed (12.7m), |
| serial.chunk.03 | 1 | 633 |  1 failed, 41 passed (10.5m), |

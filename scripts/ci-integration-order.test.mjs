import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { EXCLUDED } from './run-script-tests.mjs';

const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
// #2332: non-database script-test discovery lives in the tracked runner, so its invariants
// are pinned against the runner's source instead of the old inline `find`/`mapfile` line.
const runner = readFileSync(new URL('../scripts/run-script-tests.mjs', import.meta.url), 'utf8');
const packageJson = JSON.parse(
  readFileSync(new URL('../pmo-portal/package.json', import.meta.url), 'utf8'),
);

test('repository script tests run after npm ci installs their dependencies', () => {
  const install = workflow.indexOf('run: npm ci', workflow.indexOf('\n  script-proofs:'));
  const tests = workflow.indexOf('- name: Repository script tests (non-DB)');

  assert.notEqual(install, -1, 'checks must install npm dependencies');
  assert.notEqual(tests, -1, 'checks must run repository script tests');
  assert.ok(tests > install, 'repository script tests that spawn checked-in CLIs must run after npm ci');
});

test('every scripts/*.test.mjs file is assigned to a CI test step', () => {
  const scriptTests = readdirSync(new URL('../scripts/', import.meta.url))
    .filter((file) => file.endsWith('.test.mjs'));
  const databaseTests = [
    '2195-journal-safety-rollback.test.mjs',
    'financial-statements-publication-race.test.mjs',
    'financial-statements-rollback.test.mjs',
    'financial-statements-nightly-intent-race.test.mjs',
    'fiscal-year-ensure-mutation.test.mjs',
    'fiscal-year-ensure-race.test.mjs',
    'check-schema-registrations.test.mjs',
  ];
  const nonDatabase = workflow.match(/node scripts\/run-script-tests\.mjs[^\n]+/);
  assert.ok(nonDatabase, 'CI must discover non-database script tests through the tracked runner (#2332)');
  assert.match(nonDatabase[0], /--self-test/, 'CI must run the runner through its --self-test guard first');
  for (const file of scriptTests) {
    if (databaseTests.includes(file)) {
      assert.ok(workflow.includes(`scripts/${file}`), `${file} must run after Supabase starts`);
      assert.ok(EXCLUDED.includes(file), `${file} must not be run before Supabase starts (it must sit in the runner's EXCLUDED list)`);
    }
  }
  const provesCoverage = (text) => {
    // Broad depth-1 discovery by .test.mjs suffix — the runner must not hand-pick a list.
    assert.match(runner, /readdirSync/);
    assert.match(runner, /\.endsWith\('\.test\.mjs'\)/);
    for (const file of databaseTests) assert.ok(text.includes(`scripts/${file}`), `${file} is missing from CI`);
  };
  provesCoverage(workflow);
  assert.throws(() => provesCoverage(workflow.replace(/scripts\/financial-statements-rollback\.test\.mjs/g, '')),
    /financial-statements-rollback\.test\.mjs is missing from CI/);
  assert.throws(() => provesCoverage(workflow.replace(/scripts\/fiscal-year-ensure-mutation\.test\.mjs/g, '')),
    /fiscal-year-ensure-mutation\.test\.mjs is missing from CI/);
  assert.throws(() => provesCoverage(workflow.replace(/scripts\/fiscal-year-ensure-race\.test\.mjs/g, '')),
    /fiscal-year-ensure-race\.test\.mjs is missing from CI/);
  // The release path must run the two-session interleaving proof too, not only the PR-to-dev job:
  // a harness that only runs before a dev merge would never gate a promote to main.
  const integrationLanesJob = workflow.slice(workflow.indexOf('\n  integration-lanes:'), workflow.indexOf('\n  integration:'));
  const integrationReset = integrationLanesJob.indexOf('supabase db reset');
  const integrationRace = integrationLanesJob.indexOf('scripts/financial-statements-nightly-intent-race.test.mjs');
  assert.ok(integrationRace !== -1, 'integration-lanes (PR-to-main release work) must run the owning nightly-intent race proof');
  assert.ok(integrationReset !== -1 && integrationRace > integrationReset,
    'the race proof needs the released schema: it must run after the reset');
  const pgtapJob = workflow.slice(workflow.indexOf('\n  pgtap:'), workflow.indexOf('\n  browser-chromium:'));
  for (const job of [pgtapJob, integrationLanesJob]) {
    assert.match(job, /run: node --test --test-concurrency=1 [^\n]*scripts\/2195-journal-safety-rollback\.test\.mjs/);
    assert.ok(job.indexOf('supabase start') < job.indexOf('scripts/2195-journal-safety-rollback.test.mjs'));
  }
  const pgtapReset = pgtapJob.indexOf('supabase db reset');
  assert.ok(pgtapReset !== -1, 'pgtap job must reset the database');
  for (const file of [
    'fiscal-year-ensure-mutation.test.mjs',
    'fiscal-year-ensure-race.test.mjs',
    'check-schema-registrations.test.mjs',
  ]) {
    const fileIdx = pgtapJob.indexOf(`scripts/${file}`);
    assert.ok(fileIdx !== -1, `pgtap job must run scripts/${file}`);
    assert.ok(fileIdx > pgtapReset, `scripts/${file} must run after supabase db reset in pgtap job`);
    assert.match(
      pgtapJob,
      new RegExp(`scripts/with-db-lock\\.sh [^\\n]*scripts/${file}`),
      `scripts/${file} must run under scripts/with-db-lock.sh`,
    );
  }
  assert.match(
    pgtapJob,
    /scripts\/with-db-lock\.sh\s+node\s+--test\s+--test-concurrency=1\s+scripts\/fiscal-year-ensure-mutation\.test\.mjs\s+scripts\/fiscal-year-ensure-race\.test\.mjs/,
    'fiscal year ensure tests must run serially under scripts/with-db-lock.sh',
  );
  const checksJob = workflow.slice(workflow.indexOf('\n  script-proofs:'), workflow.indexOf('\n  deno:'));
  assert.doesNotMatch(checksJob, /node --test[^\n]*scripts\/[^ \n]+\.test\.mjs/,
    'script tests must run only through the repository-test glob, not hand-picked duplicates');

});

test('AC-BSH-003 release lanes run beside three balanced Chromium shards and a required aggregate closes the gate', () => {
  const browser = workflow.slice(workflow.indexOf('  browser-chromium:'), workflow.indexOf('  integration-lanes:'));
  const integrationLanes = workflow.slice(workflow.indexOf('\n  integration-lanes:'), workflow.indexOf('\n  integration-full:'));
  const integrationFull = workflow.slice(workflow.indexOf('\n  integration-full:'), workflow.indexOf('\n  integration:'));
  assert.match(browser, /shard: \[1, 2, 3\]/);
  assert.match(browser, /max-parallel: 3/);
  assert.match(browser, /fail-fast: false/);
  // #3252: shards are planned by recorded duration and run as a --test-list; every shard plans the same split.
  assert.match(browser, /node \.\.\/scripts\/shard-plan\.mjs --durations \.\.\/scripts\/browser-shard-durations\.json --playwright-list \/tmp\/pw-chromium-full-list\.json --project chromium --shard \$\{\{ matrix\.shard \}\} --total \$\{\{ strategy\.job-total \}\}/);
  assert.match(browser, /npx playwright test --project=chromium --test-list \/tmp\/pw-chromium-shard\.txt --reporter=list,json/);
  assert.doesNotMatch(browser, /--shard=/, 'Chromium no longer shards by test count');
  assert.match(integrationLanes, /needs: \[scope\]/);
  assert.doesNotMatch(integrationLanes, /needs:.*browser-chromium/);
  for (const step of ['serial_e2e', 'consent_e2e']) {
    assert.match(integrationLanes, new RegExp(`id: ${step}[\\s\\S]*?continue-on-error: true`));
  }
  // #3252: serial runs as two shards; each shard's last step fails the job unless its lanes passed,
  // so the job result (read by the aggregate) is the lanes' outcome.
  const serialJob = workflow.slice(workflow.indexOf('\n  integration-serial:'), workflow.indexOf('\n  integration-full:'));
  assert.match(serialJob, /matrix:\n {8}shard: \[1, 2\]/);
  assert.match(serialJob, /--project=serial --workers=1 --shard=\$\{\{ matrix\.shard \}\}\/\$\{\{ strategy\.job-total \}\}/);
  assert.match(serialJob, /test "\$\{\{ steps\.serial_e2e\.outcome \}\}" = success\n {10}if \[ "\$\{\{ matrix\.shard \}\}" = 1 \]; then test "\$\{\{ steps\.consent_e2e\.outcome \}\}" = success; fi/);
  assert.match(integrationFull, /needs: \[scope, browser-chromium, integration-lanes, integration-serial, integration-smoke\]/);
  assert.match(workflow, /name: browser-chromium-\$\{\{ matrix\.shard \}\}/);
  assert.match(workflow, /browser-shard-\$\{\{ matrix\.shard \}\}\.json/);
  assert.match(workflow, /GITHUB_RUN_ID[\s\S]*GITHUB_RUN_ATTEMPT[\s\S]*GITHUB_SHA/);
  assert.match(integrationFull, /Verify Chromium shard provenance and completeness[\s\S]*processOutcome !== 'success'/);
  assert.match(integrationFull, /E2E skip audit[\s\S]*if: \$\{\{ always\(\) && !cancelled\(\) \}\}/);
  assert.match(integrationFull, /E2E timing budget audit[\s\S]*if: \$\{\{ always\(\) && !cancelled\(\) \}\}/);
  assert.match(integrationFull, /Required integration result requires all browser evidence and audits[\s\S]*needs\.browser-chromium\.result/);
  const gateStart = integrationFull.indexOf('- name: Required integration result requires all browser evidence and audits');
  const nextGateStep = integrationFull.indexOf('\n      - name:', gateStart + 1);
  const gateEnd = nextGateStep === -1 ? integrationFull.length : nextGateStep;
  assert.ok(gateStart !== -1 && gateEnd > gateStart, 'required integration gate bounds are invalid');
  const gate = integrationFull.slice(gateStart, gateEnd);
  for (const expression of [
    'needs.browser-chromium.result',
    'needs.integration-lanes.result',
    'needs.integration-serial.result',
    'needs.integration-smoke.result',
    'steps.chromium_artifact_1.outcome',
    'steps.chromium_artifact_2.outcome',
    'steps.chromium_artifact_3.outcome',
    'steps.integration_reports.outcome',
    'steps.integration_reports_complete.outcome',
  ]) assert.ok(gate.includes(expression), `required integration gate must inspect ${expression}`);
  for (const step of ['chromium_inventory', 'chromium_evidence', 'e2e_skip_audit', 'e2e_timing_audit']) {
    assert.ok(gate.includes(`steps.${step}.outcome`), `gate must require ${step} to succeed`);
    assert.ok(gate.includes(`test "\${{ steps.${step}.outcome }}" = success`), `gate must fail closed when ${step} is red`);
  }
  assert.match(browser, /denoland\/setup-deno@[a-f0-9]+[\s\S]*deno-version: ['"]2\.7\.11['"]/);
  const diagnosticsStart = browser.indexOf('- name: Upload Chromium shard Playwright diagnostics');
  const diagnosticsEnd = browser.indexOf('  integration-lanes:', diagnosticsStart);
  const diagnostics = browser.slice(diagnosticsStart, diagnosticsEnd);
  assert.ok(diagnostics.includes('if: ${{ failure() }}'));
  assert.ok(diagnostics.includes('pmo-portal/playwright-report/'));
  assert.ok(diagnostics.includes('/tmp/pmo-portal-test-results/'));
  assert.ok(diagnostics.includes('name: browser-chromium-playwright-${{ matrix.shard }}'));
});

test('AC-BSH-003 lanes publish env and browsers after a successful reset even when an earlier step failed', () => {
  const lanes = workflow.slice(workflow.indexOf('\n  integration-lanes:'), workflow.indexOf('\n  integration-full:'));
  // The reset is the only prerequisite these two steps really have: the env step publishes the live
  // stack's URL/keys and writes pmo-portal/.env.local, the install step puts Chromium on the runner.
  const reset = lanes.slice(lanes.indexOf('- name: Reset DB (migrations + seed)'));
  assert.match(reset, /^\s+id: reset_db$/m, 'integration-lanes must expose the reset step as reset_db');
  assert.match(reset, /^\s+run: supabase db reset --yes$/m, 'reset_db must be the migrations + seed reset');
  // A red DB harness above them used to skip both (the default success() condition), which starved
  // the always() lanes of env and browsers: they started and died in global setup, so their reports
  // were empty and every skip-allowlist entry read as stale. They must run after a failure — but only
  // after a reset that actually succeeded, so a half-migrated stack can never publish evidence.
  const dependency = "if: ${{ always() && !cancelled() && steps.reset_db.outcome == 'success' }}";
  for (const name of [
    'Write .env.local for Vite / Playwright',
    'Install Playwright (browsers on cache miss; system deps always)',
  ]) {
    const at = lanes.indexOf(`- name: ${name}`);
    assert.notEqual(at, -1, `${name} must run in integration-lanes`);
    const next = lanes.indexOf('\n      - name:', at + 1);
    const step = lanes.slice(at, next === -1 ? lanes.length : next);
    assert.ok(step.includes(dependency), `${name} must depend on the reset outcome, not on an unrelated step's success`);
    assert.doesNotMatch(step, /if: \$\{\{\s*success\(\)/, `${name} must not fall back to the default success() condition`);
    assert.doesNotMatch(step, /secrets\./, `${name} must still publish the live stack's own env, never a repository secret`);
    assert.doesNotMatch(step, /^\s+continue-on-error:/m, `${name} must not hide its own failure`);
  }
  // The gate stays fail-closed: the harness step that precedes them still has no continue-on-error,
  // and the required aggregate still reads the job result (not only the three lane step outcomes).
  const harnessAt = lanes.indexOf('- name: Financial statement nightly-intent race');
  assert.notEqual(harnessAt, -1, 'integration-lanes must run the journal-safety harness');
  const harnessNext = lanes.indexOf('\n      - name:', harnessAt + 1);
  const harness = lanes.slice(harnessAt, harnessNext === -1 ? lanes.length : harnessNext);
  assert.doesNotMatch(harness, /^\s+continue-on-error:/m, 'the DB harness must keep failing the release job');
  const full = workflow.slice(workflow.indexOf('\n  integration-full:'), workflow.indexOf('\n  integration:'));
  const gate = full.slice(full.indexOf('- name: Required integration result requires all browser evidence and audits'));
  assert.ok(gate.includes('needs.integration-lanes.result'), 'the aggregate must still fail on the lane job result');
  for (const job of ['integration-serial', 'integration-smoke']) {
    assert.ok(gate.includes(`needs.${job}.result`), `the aggregate must still read the ${job} outcome`);
  }
});

test('AC-BSH-001 inventory guard self-test rejects incomplete shard coverage', () => {
  const result = spawnSync(process.execPath, ['scripts/check-browser-shard-inventory.mjs', '--self-test'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /self-test OK/);
  assert.match(workflow, /node scripts\/check-browser-shard-inventory\.mjs --self-test/);
});

test('served-function smoke and consent run before the serial e2e lane', () => {
  const e2eStep = workflow.indexOf('- name: E2E tests (Playwright / serial');
  const servedFunctionStep = workflow.indexOf('- name: Serve adapter-dispatch (served-fn lane smoke)');
  const restoreStep = workflow.indexOf('- name: Restore ordinary local stack after served smoke');
  const consentStep = workflow.indexOf('- name: E2E tests (Playwright / consent)');

  assert.notEqual(e2eStep, -1, 'serial e2e step is missing');
  assert.notEqual(servedFunctionStep, -1, 'served-function smoke step is missing');
  assert.equal(restoreStep, -1, 'independent stacks must never be restarted in a job');
  assert.notEqual(consentStep, -1, 'consent e2e step is missing');
  assert.ok(workflow.includes('  integration-smoke:') && workflow.includes('  integration-serial:'), 'smoke and serial require independent runners');
  assert.ok(consentStep < e2eStep, 'consent lane should fail early, before serial e2e');
});

test('no Playwright retries anywhere: a failure runs once (with a trace) and a flake cannot be retried green', () => {
  // The CONTRACT is "no retry can mask a flake". With retries 0 there is nothing for
  // --fail-on-flaky-tests to catch, so the lanes no longer pass it; a retry re-introduced at the
  // config, CLI, or spec level must go red here instead.
  const config = readFileSync(new URL('../pmo-portal/playwright.config.ts', import.meta.url), 'utf8');
  assert.match(config, /^\s*retries: 0,/m, 'playwright.config.ts must set retries: 0 for every environment');
  assert.match(config, /trace: 'retain-on-failure'/, "failures must keep a trace ('on-first-retry' never fires without retries)");
  const script = readFileSync(new URL('./verify-main-pr.sh', import.meta.url), 'utf8');
  for (const source of [workflow, script]) assert.doesNotMatch(source, /--retries/);
  const e2eDir = new URL('../pmo-portal/e2e/', import.meta.url);
  const specs = readdirSync(e2eDir, { recursive: true }).filter((f) => /\.ts$/.test(f));
  assert.ok(specs.length > 0, 'no e2e sources found — this gate would have scanned nothing');
  for (const f of specs) {
    const code = readFileSync(new URL(f, e2eDir), 'utf8')
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join('\n');
    assert.doesNotMatch(code, /\bretries:\s*[1-9]/, `${f} re-introduces a retry`);
  }
  assert.match(workflow, /playwright test --project=chromium/);
  assert.match(workflow, /playwright test --project=serial --workers=1/);
  // ...and that neither lane's json report is produced with a shell redirect, which would send the
  // `list` reporter into the file too — hiding the failing test name from the CI log and corrupting
  // the JSON the skip gate parses (regression, 2026-07-25).
  // Strip comment lines first — this rule's own explanation above contains the bad form verbatim,
  // and a check that fails on documentation describing it is a check nobody keeps (3rd time today).
  const workflowCommands = workflow
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');
  assert.doesNotMatch(workflowCommands, /--reporter=list,json\s*>/);
  assert.match(workflow, /PLAYWRIGHT_JSON_OUTPUT_NAME=\/tmp\/pw-chromium-\$\{\{ matrix\.shard \}\}\.json/);
  assert.match(workflow, /PLAYWRIGHT_JSON_OUTPUT_NAME=\/tmp\/pw-serial-\$\{\{ matrix\.shard \}\}\.json/);
  assert.match(
    workflow,
    /- name: Serve adapter-dispatch \(served-fn lane smoke\)[\s\S]{0,800}playwright test served-fn-smoke --project=chromium/,
  );
});

test('pull_request has NO paths-ignore — required checks must always be able to report', () => {
  // `main` requires `verify` + `integration`, and required contexts are not path-aware. A
  // paths-ignore on pull_request means a docs-only PR never starts the workflow, the contexts never
  // report, and the PR is unmergeable forever. Found 2026-07-25 shipping v0.8.0.
  // ⚑ Bound-check BEFORE slicing. `indexOf('jobs:')` takes the FIRST occurrence anywhere in the
  // file, so a prose comment containing "jobs:" above the trigger block inverts the bounds and
  // `slice(start > end)` yields '' — on which doesNotMatch passes vacuously. Demonstrated green
  // against a live `paths-ignore` regression during the 2026-07-28 ownership review.
  const prIdx = workflow.indexOf('\n  pull_request:');
  const jobsIdx = workflow.indexOf('\njobs:');
  assert.ok(prIdx !== -1, 'pull_request trigger not found — this gate would have scanned nothing');
  assert.ok(jobsIdx > prIdx, 'jobs: precedes pull_request — slice bounds inverted, gate is vacuous');
  const pr = workflow.slice(prIdx, jobsIdx);
  assert.doesNotMatch(
    pr,
    /paths-ignore:/,
    'pull_request must not path-ignore: required checks would never report and the PR could never merge',
  );
  // And the inverse-filter "stub workflow" fix must not come back either — two workflows publishing
  // the same check names both fire on a MIXED (docs + code) PR, letting a stub mask a real failure.
  // ⚑ Assert the INVARIANT (exactly one workflow owns these job names), not the name of the one
  // file we happened to delete. The previous form grepped ci.yml for 'ci-path-ignored' — a string
  // that lives in a SEPARATE file, so it could never fire; re-creating the stub left it green.
  const workflowDir = new URL('../.github/workflows/', import.meta.url);
  const workflowFiles = readdirSync(workflowDir).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(workflowFiles.length > 0, 'no workflow files found — this gate would have scanned nothing');
  const owners = workflowFiles.filter((f) =>
    /^ {2}(verify|integration):/m.test(readFileSync(new URL(f, workflowDir), 'utf8')),
  );
  assert.deepEqual(
    owners,
    ['ci.yml'],
    `only ci.yml may publish the required 'verify'/'integration' checks; found: ${owners.join(', ')}`,
  );
});

test('CI and local promotion run shared-state specs after the parallel browser lane', () => {
  const script = readFileSync(new URL('./verify-main-pr.sh', import.meta.url), 'utf8');
  for (const source of [workflow, script]) {
    const parallel = source.indexOf('playwright test --project=chromium');
    const serial = source.indexOf('playwright test --project=serial --workers=1');
    assert.ok(parallel !== -1, 'parallel Chromium lane is missing');
    assert.ok(serial > parallel, 'shared-state specs must run later in their own serial invocation');
  }
});

test('the local PR-to-main simulation matches CI lane order after pgTAP', () => {
  const script = readFileSync(new URL('./verify-main-pr.sh', import.meta.url), 'utf8');
  const verify = script.indexOf('npm run check:guards');
  const coverage = script.indexOf('npm run test:coverage');
  const changedLines = script.indexOf('changed-lines-coverage.mjs');
  const repositoryTests = script.indexOf('scripts/parallel-infra.test.mjs');
  const denoBoot = script.indexOf('scripts/deno-boot-smoke-edge-fns.sh');
  const denoUnit = script.indexOf('scripts/deno-test-edge-fns.sh');
  const pgtap = script.indexOf('supabase test db');
  const ordinaryE2e = script.indexOf('CI=true npx playwright test --project=chromium');
  const servedFunction = script.indexOf('scripts/serve-functions.sh');
  const restoreStack = script.indexOf('supabase start -x studio,realtime,vector', servedFunction);
  const consentE2e = script.indexOf('CI=true npx playwright test --project=consent');
  const serialE2e = script.indexOf('CI=true npx playwright test --project=serial --workers=1');

  assert.ok(verify !== -1, 'repo guards are missing');
  assert.ok(coverage > verify, 'CI-equivalent coverage suite must run after the guards');
  // The unit suite runs ONCE: coverage IS the suite (a plain `npm test`/`verify` would repeat it).
  assert.doesNotMatch(script, /npm run verify|npm (run )?test(\s|$)/m, 'the unit suite must run only once (under coverage)');
  assert.ok(changedLines > coverage, 'changed-lines coverage gate must consume the fresh coverage report');
  assert.ok(repositoryTests > changedLines, 'repository-level CI contract tests must run after coverage');
  assert.ok(denoBoot > repositoryTests, 'Deno boot smoke must run after repository-level tests');
  assert.ok(denoUnit > denoBoot, 'Deno unit tests must run after boot smoke');
  assert.ok(pgtap > denoUnit, 'pgTAP must run after the non-DB gates');
  assert.ok(ordinaryE2e > pgtap, 'Chromium e2e must run after pgTAP');
  assert.ok(servedFunction > ordinaryE2e, 'served-function smoke must run after Chromium');
  assert.ok(restoreStack > servedFunction, 'restart Supabase after the served function smoke');
  assert.ok(consentE2e > restoreStack, 'consent lane must run after stack restoration');
  assert.ok(serialE2e > consentE2e, 'serial lane must run after consent');
});

test('CI and the local simulation share the same Deno boot and unit-test scripts', () => {
  const script = readFileSync(new URL('./verify-main-pr.sh', import.meta.url), 'utf8');
  for (const command of [
    'bash scripts/deno-boot-smoke-edge-fns.sh',
    'bash scripts/deno-test-edge-fns.sh',
  ]) {
    assert.ok(workflow.includes(command), `CI is missing shared command: ${command}`);
    assert.ok(script.includes(command), `local simulation is missing shared command: ${command}`);
  }
});

test('shared Deno scripts discover the complete current function and test inventories', () => {
  const boot = readFileSync(new URL('./deno-boot-smoke-edge-fns.sh', import.meta.url), 'utf8');
  const unit = readFileSync(new URL('./deno-test-edge-fns.sh', import.meta.url), 'utf8');

  assert.match(boot, /find "\$FUNCTIONS_ROOT" .*index\.ts/);
  assert.doesNotMatch(boot, /for fn in agent-chat/);
  assert.match(unit, /find "\$FUNCTIONS_ROOT" .*\*\.test\.ts/);
  assert.doesNotMatch(unit, /for fn in adapter-dispatch/);
  assert.doesNotMatch(unit, /-maxdepth 2/);
  assert.match(boot, /inventory is empty/);
  assert.match(unit, /inventory is empty/);
});

test('AC-RDR-006: CI wires the redirect-target guard and its self-test', () => {
  assert.equal(packageJson.scripts['check:redirect-targets'], 'node ../scripts/check-redirect-targets.mjs');
  // The guard itself runs via check:guards (asserted to run in CI below); the self-test directly.
  assert.match(packageJson.scripts['check:guards'], /npm run check:redirect-targets(\s|$)/);
  const checksJob = workflow.slice(workflow.indexOf('\n  script-proofs:'), workflow.indexOf('\n  deno:'));
  assert.match(checksJob, /node scripts\/check-redirect-targets\.mjs --self-test/);
  assert.match(checksJob, /run: npm run check:guards/);
});

test('non-browser repo guards run in CI verify early', async () => {
  // Six guards ran only in `npm run verify` (never in CI) until 2026-09-30 — once the local promote
  // gate became reproduction-only they ran nowhere. One list, run by both, cannot drift.
  const { scripts } = packageJson;
  // The browser-dependent proof is covered separately in the Chromium job.
  const defined = Object.keys(scripts).filter((n) => n.startsWith('check:') && !['check:guards', 'check:ux-proof'].includes(n));
  assert.ok(defined.length > 0, 'no check:* scripts found — this gate would have scanned nothing');
  const inGuards = [...scripts['check:guards'].matchAll(/npm run (check:[\w-]+)/g)].map((m) => m[1]);
  assert.deepEqual([...inGuards].sort(), [...defined].sort(), 'check:guards must run every non-browser check:* script');
  assert.match(scripts.verify, /^npm run check:guards && /, 'verify must start with check:guards');
  assert.deepEqual(scripts.verify.match(/\bcheck:[\w-]+/g), ['check:guards'], 'verify must reach guards only via check:guards');

  const checksJob = workflow
    .slice(workflow.indexOf('\n  script-proofs:'), workflow.indexOf('\n  deno:'))
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');
  const at = (s) => checksJob.indexOf(s);
  assert.ok(at('run: npm ci') !== -1, 'checks job has no npm ci step — slice is wrong');
  assert.ok(at('run: npm ci') < at('CI integration-order test'), 'repository tests that spawn Playwright/Vitest must run after npm ci');
  assert.ok(at('run: npm run check:guards') > at('run: npm ci'), 'CI must run check:guards after npm ci');
  assert.ok(at('run: npm run check:guards') < at('run: npm run typecheck'), 'guards must run before typecheck');

  // #2161: the static half of the old `verify` must NOT wait for the shards — it needs `scope`
  // only, so it overlaps `unit`. Re-adding `unit` to its `needs` silently restores the ~32-min
  // serial run this issue removed, so it is asserted, not merely commented.
  assert.match(checksJob, /\n {4}needs: \[scope\]\n/, 'checks must need scope only (runs in parallel with unit)');

  // The test-report half: the shard blobs merge here, before the changed-lines gate, and it needs
  // only `unit` so it lands while `checks` is still running.
  const coverageJob = workflow
    .slice(workflow.indexOf('\n  coverage:'), workflow.indexOf('\n  verify:'))
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');
  assert.match(coverageJob, /\n {4}needs: \[scope, unit\]\n/, 'coverage must merge the unit shards');
  const merge = coverageJob.indexOf('run: npx vitest run --merge-reports --coverage');
  assert.ok(merge !== -1, 'coverage job must merge the shard reports');
  assert.ok(merge < coverageJob.indexOf('Changed-lines coverage gate'), 'shard coverage must merge before the gate');
  assert.match(coverageJob, /node scripts\/changed-lines-coverage\.mjs/, 'the ≥80% changed-lines gate lives in coverage');

  // The required context is the aggregate: it must fail (not skip) when a shard fails, and it must
  // depend on every verify-stage job — otherwise a red unit test could merge behind a green `verify`.
  const verifyJob = workflow
    .slice(workflow.indexOf('\n  verify:'), workflow.indexOf('\n  pgtap:'))
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');
  assert.match(verifyJob, /\n {4}needs: \[scope, checks, script-proofs, deno, unit, coverage\]\n/, 'verify must need every verify-stage job');
  for (const dependency of ['scope', 'checks', 'unit', 'coverage']) {
    assert.ok(
      verifyJob.includes(`test "\${{ needs.${dependency}.result }}" = success`),
      `verify must fail when ${dependency} did not succeed`,
    );
  }
  // The deno lane is conditional (scope.deno), so its assertion is conditional too — under exactly
  // the condition that scheduled it, so a skipped-but-required lane can never pass silently.
  assert.match(
    verifyJob,
    /- name: Edge-function lane passed \(when it ran\)\n {8}if: \$\{\{ needs\.scope\.outputs\.release_light != 'true' && needs\.scope\.outputs\.deno == 'true' \}\}\n {8}run: test "\$\{\{ needs\.deno\.result \}\}" = success \|\| \{ test "\$\{\{ needs\.deno\.result \}\}" = skipped && test "\$\{\{ needs\.scope\.outputs\.reuse_deno \}\}" = true; \}/,
    'verify must fail when the deno lane failed, and skip the assertion only when the lane was not scheduled or this tree already passed it',
  );
  assert.match(
    verifyJob,
    /\n {4}if: \$\{\{ !cancelled\(\) && \(github\.event_name != 'workflow_dispatch' \|\| inputs\.full_main_set \|\| github\.ref == 'refs\/heads\/dev' \|\| github\.ref == 'refs\/heads\/main'\) \}\}\n/,
    'verify must run (and fail) when a shard failed — a skipped required check passes',
  );

  const unitJob = workflow.slice(workflow.indexOf('\n  unit:'), workflow.indexOf('\n  script-proofs:'));
  assert.match(unitJob, /fromJSON\(needs\.scope\.outputs\.unit_matrix\)/, 'unit matrix comes from the scope job');
  // #2161/#2293: evaluate the workflow's own shard/matrix shell lines (not a string match on their
  // output) against the scope that feeds them, so the shard rule is checked as behaviour.
  const matrixFor = (json) => {
    const lines = workflow.match(/^ +unit=\$\(jq -r \.unit <<<"\$json"\)\n(?:.*\n)*? +matrix=\$\(jq [^\n]+\n/m);
    assert.ok(lines, 'scope step must derive unit/shards/matrix from the scope json');
    const script = `json='${json}'\n${lines[0].replace(/^ +/gm, '')}\nprintf '%s' "$matrix"`;
    const r = spawnSync('bash', ['-c', script], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout).include;
  };
  const fullJson = workflow.match(/json='(\{"unit":"full","pgtap":true,"deno":true,"releaseLight":false,"reason":"not a PR to dev[^']*)'/);
  assert.ok(fullJson, 'workflow must keep the everything-runs json for non-PR events');
  const { scope: scopeOf, SHARD_FILE_THRESHOLD } = await import('./ci-test-scope.mjs');
  const files = (n) => Array.from({ length: n }, (_, i) => ({ status: 'M', path: `pmo-portal/src/lib/f${i}.ts` }));
  const shardsOf = (include) => include.map((e) => e.shard);
  assert.deepEqual(shardsOf(matrixFor(fullJson[1])), [1, 2, 3, 4, 5, 6, 7, 8], 'full mode must run eight shards (#2161)');
  assert.ok(matrixFor(fullJson[1]).every((e) => e.mode === 'full'), 'full mode entries carry mode full');
  const large = scopeOf(files(SHARD_FILE_THRESHOLD + 5));
  assert.equal(large.unit, 'affected');
  assert.deepEqual(shardsOf(matrixFor(JSON.stringify(large))), [1, 2, 3, 4, 5, 6, 7, 8], 'a large affected set (>25 files) must run eight shards (#2293)');
  assert.ok(matrixFor(JSON.stringify(large)).every((e) => e.mode === 'affected'));
  const small = scopeOf(files(3));
  assert.deepEqual(matrixFor(JSON.stringify(small)), [{ shard: 1, mode: 'affected' }], 'a small affected set stays one runner (#1584)');
  // #3252: coverage is measured exactly where it gates — on a pull request (the changed-lines gate
  // and the `coverage` job are PR-only).
  const prCoverage = "\\$\\{\\{ github\\.event_name == 'pull_request' && '--coverage' \\|\\| '' \\}\\}";
  assert.match(
    unitJob,
    new RegExp(`vitest run ${prCoverage} --shard=\\$\\{\\{ matrix\\.shard \\}\\}/\\$\\{\\{ strategy\\.job-total \\}\\} .*--reporter=blob`),
    'each shard must record coverage on a PR and derive the shard count from the matrix',
  );
  assert.match(
    unitJob,
    new RegExp(`vitest run ${prCoverage} --shard=\\$\\{\\{ matrix\\.shard \\}\\}/\\$\\{\\{ strategy\\.job-total \\}\\} --reporter=default --reporter=blob .*"\\$\\{files\\[@\\]\\}"`),
    'affected mode must record coverage and shard by the matrix too',
  );
  assert.match(coverageJob, /\n {4}if: \$\{\{ github\.event_name == 'pull_request' && needs\.scope\.outputs\.release_light != 'true' \}\}\n/, 'coverage runs on every non-light PR');
  assert.match(unitJob, /timeout-minutes: 40/, 'unit job must have a timeout (#1528)');
});

test('AC-CI-002/003/004: scope narrows only a PR to dev; dev pushes run everything', () => {
  // Everything but a PR to dev is forced to full — in the workflow, not in the script.
  assert.match(workflow, /if \[ "\$EVENT" = pull_request \] && \[ "\$BASE_REF" = dev \]; then/);
  assert.match(workflow, /"unit":"full","pgtap":true,"deno":true/);
  assert.match(workflow, /\n {4}branches: \[main, dev\]\n/, 'push CI covers dev');
  const pgtap = workflow.slice(workflow.indexOf('\n  pgtap:'), workflow.indexOf('\n  browser-chromium:'));
  assert.match(pgtap, /needs\.scope\.outputs\.pgtap == 'true'/);
  assert.match(pgtap, /github\.event_name == 'push' && github\.ref == 'refs\/heads\/dev'/, 'pgTAP is part of the full run on push to dev');
  const checksJob = workflow.slice(workflow.indexOf('\n  script-proofs:'), workflow.indexOf('\n  deno:'));
  assert.match(checksJob, /node scripts\/ci-test-scope\.mjs --self-test/);

  // #2161: the edge-function lane is its own job, scheduled ONLY when the diff can affect it
  // (#1584). The gate moved from each step's `if:` to the job's, so the whole lane — and its runner
  // — is skipped rather than started and idled; `verify` re-asserts the result under the same
  // condition.
  const denoJob = workflow.slice(workflow.indexOf('\n  deno:'), workflow.indexOf('\n  coverage:'));
  assert.match(
    denoJob,
    /\n {4}if: \$\{\{ !cancelled\(\) && \(github\.event_name != 'workflow_dispatch' \|\| inputs\.full_main_set\) && needs\.scope\.outputs\.release_light != 'true' && needs\.scope\.outputs\.deno == 'true' && needs\.scope\.outputs\.reuse_deno != 'true' \}\}\n/,
    'the deno job must be gated on scope.deno',
  );
  for (const step of ['denoland/setup-deno', 'bash scripts/deno-typecheck-edge-fns.sh', 'bash scripts/deno-boot-smoke-edge-fns.sh', 'bash scripts/deno-test-edge-fns.sh']) {
    assert.ok(denoJob.includes(step), `${step} must live in the deno lane`);
  }
  assert.doesNotMatch(checksJob, /scripts\/deno-/, 'the Deno steps must not drift back into checks (that re-serialises ~9 min)');
});

test('a dispatched e2e run skips verify and pgTAP unless full_main_set; PR-to-main integration-lanes keeps pgTAP', () => {
  const verifyJob = workflow.slice(workflow.indexOf('\n  verify:'), workflow.indexOf('\n  pgtap:'));
  assert.match(verifyJob, /\n {4}if: \$\{\{ !cancelled\(\) && \(github\.event_name != 'workflow_dispatch' \|\| inputs\.full_main_set \|\| github\.ref == 'refs\/heads\/dev' \|\| github\.ref == 'refs\/heads\/main'\) \}\}\n/);
  const unitJob = workflow.slice(workflow.indexOf('\n  unit:'), workflow.indexOf('\n  script-proofs:'));
  assert.match(unitJob, /\n {4}if: \$\{\{ \(github\.event_name != 'workflow_dispatch' \|\| inputs\.full_main_set\) && needs\.scope\.outputs\.release_light != 'true' && needs\.scope\.outputs\.reuse_unit != 'true' \}\}\n/);
  const integrationLanes = workflow.slice(workflow.indexOf('\n  integration-lanes:'), workflow.indexOf('\n  integration-full:'));
  // Skipped only on a dispatch (whose PR ran pgTAP, or a full dispatch running the sharded job), or
  // when this exact tree already passed the full sharded pgtap job (#3252 tree proof).
  assert.match(
    integrationLanes,
    /if: \$\{\{ needs\.scope\.outputs\.reuse_pgtap != 'true' && \(github\.event_name != 'workflow_dispatch' \|\| \(inputs\.run_pgtap && !inputs\.full_main_set\)\) \}\}\n\s+run: supabase test db/,
    'pgTAP in integration-lanes must be skipped only on a dispatch or a proven tree, never otherwise on the PR-to-main gate',
  );
  const pgtapJob = workflow.slice(workflow.indexOf('\n  pgtap:'), workflow.indexOf('\n  browser-chromium:'));
  assert.match(pgtapJob, /github\.event_name == 'workflow_dispatch' && inputs\.full_main_set/, 'a full dispatch runs the sharded pgtap job');
  const dispatcher = readFileSync(new URL('./ci-e2e.sh', import.meta.url), 'utf8');
  assert.match(
    dispatcher,
    /coordinator=\(node "\$SCRIPT_DIR\/lib\/ci-dispatch-reservations\.mjs" coordinate/,
    'the locked wrapper must delegate dispatch to the reservation coordinator',
  );
  assert.match(dispatcher, /exec "\$\{coordinator\[@\]\}"/, 'the wrapper must execute the coordinator argv');

  // The argument owner moved from this Bash wrapper into the coordinator. Keep the literal
  // branch and PR-dependent pgTAP contract bound to that owner; the coordinator process test
  // exercises the actual argv for both PR states and for a shell-significant branch value.
  const coordinator = readFileSync(new URL('./lib/ci-dispatch-reservations.mjs', import.meta.url), 'utf8');
  assert.match(
    coordinator,
    /function dispatchArgs\(repo, workflow, branch, pr, full = false\) \{\s*const runPgtap = pr === null \? 'true' : 'false';[\s\S]*?return \['workflow', 'run', workflow, '-R', repo, '--ref', branch, '-f', `run_pgtap=\$\{runPgtap\}`, \.\.\.\(full \? \['-f', 'full_main_set=true'\] : \[\]\)\];\s*\}/,
    'the coordinator must pass branch as one argv value and preserve run_pgtap for absent/present PRs',
  );
});

test('aggregate gates run from the repository root when they have no unconditional checkout', () => {
  const verify = workflow.slice(workflow.indexOf('\n  verify:'), workflow.indexOf('\n  pgtap:'));
  const integration = workflow.slice(workflow.indexOf('\n  integration:'));
  const rootRunDirectory = /\n {4}defaults:\n {6}run:\n {8}working-directory: \.\n/;

  assert.match(verify, rootRunDirectory, 'verify runs before its push-only checkout and must override the workflow app directory');
  assert.match(integration, rootRunDirectory, 'the main-release aggregate must run from the checked-out repository root');
});

test('the full verify gate enforces edge-function test binding', () => {
  assert.match(packageJson.scripts['check:guards'], /check:edge-test-binding/);
  assert.equal(
    packageJson.scripts['check:edge-test-binding'],
    'node ../scripts/check-edge-fn-test-binding.mjs',
  );
});

test('gate-script-only changes still trigger CI', () => {
  assert.doesNotMatch(workflow, /paths-ignore:[\s\S]{0,240}- 'scripts\/\*\*'/);
});

test('authoritative browser runs own their Vite servers', () => {
  const config = readFileSync(new URL('../pmo-portal/playwright.config.ts', import.meta.url), 'utf8');
  assert.equal((config.match(/reuseExistingServer:\s*false/g) ?? []).length, 2);
});

test('#1968 CI browser e2e serves a production build; the dev server stays local', () => {
  const config = readFileSync(new URL('../pmo-portal/playwright.config.ts', import.meta.url), 'utf8');
  // The mode switch: E2E_SERVER=dev|build, CI defaults to the production build, local keeps dev.
  assert.match(config, /E2E_SERVER/, 'the e2e server mode must be switchable via E2E_SERVER');
  assert.match(
    config,
    /process\.env\.CI\s*\?\s*'build'\s*:\s*'dev'/,
    'CI must default to the production build; local runs keep the dev server (E2E_SERVER=dev|build)',
  );
  // Build mode must serve a REAL production bundle: vite build, then vite preview on the same ports.
  assert.match(config, /vite build/, 'build mode must run vite build');
  assert.match(config, /vite preview/, 'build mode must serve the bundle with vite preview');
  // The dev-server command stays available for local runs (E2E_SERVER=dev).
  assert.match(config, /[`']npm run dev/, 'local runs must keep the dev server');
  // The two lanes build to SEPARATE output dirs: Playwright starts both webServers concurrently,
  // and two concurrent vite builds cannot share one dist/.
  assert.match(
    config,
    /dist-consent/,
    'the analytics (:3100) lane must build to its own outDir — it cannot share dist/ with the :3000 lane',
  );
  // Polarity: CI must never pin the dev server — the whole point of #1968 is serving the build there.
  assert.doesNotMatch(workflow, /E2E_SERVER:\s*['"]?dev/);
});

test('auth setup exposes transient login failures to Playwright flake detection', () => {
  const setup = readFileSync(new URL('../pmo-portal/e2e/auth.setup.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(setup, /SIGN_IN_ATTEMPTS|SIGN_IN_BACKOFF_MS/);
});

test('the project instructions name CI as the PR-to-main gate and verify-main-pr.sh as its local reproduction', () => {
  const instructions = readFileSync(new URL('../AGENTS.md', import.meta.url), 'utf8');
  assert.match(instructions, /PRs to `main` gate on CI's `verify` \+ `integration`/);
  assert.match(instructions, /scripts\/verify-main-pr\.sh[\s\S]*reproduces CI's PR-to-`main` run/);
});

test('AC-TH-006 timing audit reuses every JSON lane after both release jobs and retains only the safe summary', () => {
  const checksStart = workflow.indexOf('\n  script-proofs:');
  const coverageStart = workflow.indexOf('\n  coverage:');
  assert.ok(checksStart !== -1 && coverageStart > checksStart, 'checks job bounds are invalid');
  const checksJob = workflow.slice(checksStart, coverageStart);
  assert.match(checksJob, /node scripts\/check-e2e-time-budget\.mjs --self-test/);

  const ordinaryStart = workflow.indexOf('- name: E2E tests (Playwright / serial');
  const consentStart = workflow.indexOf('- name: E2E tests (Playwright / consent)');
  const skipStart = workflow.indexOf('- name: E2E skip audit — every skip is explained');
  const auditStart = workflow.indexOf('- name: E2E timing budget audit');
  const uploadStart = workflow.indexOf('- name: Upload E2E timing summary');
  const servedStart = workflow.indexOf('- name: Serve adapter-dispatch (served-fn lane smoke)');
  for (const [label, at] of [['ordinary E2E', ordinaryStart], ['consent E2E', consentStart], ['skip audit', skipStart], ['timing audit', auditStart], ['timing summary upload', uploadStart], ['served smoke', servedStart]]) {
    assert.notEqual(at, -1, `${label} step is missing`);
  }
  const nextStep = at => workflow.indexOf('\n      - name:', at + 1);
  const ordinaryEnd = nextStep(ordinaryStart);
  const skipEnd = nextStep(skipStart);
  const auditEnd = nextStep(auditStart);
  const uploadEnd = nextStep(uploadStart);
  assert.ok(ordinaryEnd > ordinaryStart && skipEnd > skipStart && auditEnd > auditStart && uploadEnd > uploadStart, 'step bounds are invalid');
  const ordinary = workflow.slice(ordinaryStart, ordinaryEnd);
  const skip = workflow.slice(skipStart, skipEnd);
  const auditStep = workflow.slice(auditStart, auditEnd);
  const uploadStep = workflow.slice(uploadStart, uploadEnd);
  const servedSmoke = workflow.slice(servedStart);

  assert.match(ordinary, /id: serial_e2e/);
  assert.match(ordinary, /--project=serial --workers=1/);
  assert.match(ordinary, /continue-on-error: true/);
  assert.equal((ordinary.match(/npx playwright test/g) ?? []).length, 1, 'serial remains a single-worker invocation; Chromium runs only in the matrix');
  assert.equal(workflow.split('PLAYWRIGHT_JSON_OUTPUT_NAME=/tmp/pw-consent.json npx playwright test --project=consent --reporter=list,json').length - 1, 1, 'consent remains exactly once');
  assert.match(workflow, /E2E tests \(Playwright \/ consent\)\n\s+id: consent_e2e\n\s+if: \$\{\{ always\(\) && !cancelled\(\) && matrix\.shard == 1 \}\}\n\s+continue-on-error: true/);
  assert.ok(servedStart < consentStart && consentStart < ordinaryStart, 'served smoke and consent must precede serial');
  assert.match(skip, /node scripts\/check-e2e-skips\.mjs \/tmp\/browser-shards\/1\/pw-chromium-1\.json \/tmp\/browser-shards\/2\/pw-chromium-2\.json \/tmp\/browser-shards\/3\/pw-chromium-3\.json \/tmp\/integration-reports\/pw-serial-1\.json \/tmp\/integration-reports\/pw-serial-2\.json \/tmp\/integration-reports\/pw-consent\.json/);
  assert.ok(skipStart > ordinaryStart && auditStart > skipStart, 'aggregate audits must follow the browser, consent, and serial reports');

  const condition = /if: \$\{\{\s*always\(\)\s*&&\s*!cancelled\(\)\s*\}\}/;
  assert.match(auditStep, condition, 'audit must still run after a failed or missing browser shard');
  assert.match(auditStep, /node scripts\/check-e2e-time-budget\.mjs --summary \/tmp\/pw-time-budget-summary\.json \/tmp\/browser-shards\/1\/pw-chromium-1\.json \/tmp\/browser-shards\/2\/pw-chromium-2\.json \/tmp\/browser-shards\/3\/pw-chromium-3\.json \/tmp\/integration-reports\/pw-serial-1\.json \/tmp\/integration-reports\/pw-serial-2\.json \/tmp\/integration-reports\/pw-consent\.json/);
  assert.doesNotMatch(auditStep, /npx playwright test/);
  assert.match(uploadStep, condition, 'summary upload must run when the audit or a browser lane failed');
  assert.match(uploadStep, /uses: actions\/upload-artifact@[a-f0-9]{40}/);
  assert.match(uploadStep, /name: e2e-time-budget-summary/);
  assert.match(uploadStep, /path: \/tmp\/pw-time-budget-summary\.json/);
  assert.match(uploadStep, /retention-days: 7/);
  assert.match(uploadStep, /if-no-files-found: error/);
  assert.doesNotMatch(uploadStep, /pw-(chromium|serial|consent)\.json/);
  assert.ok(uploadEnd > auditStart, 'summary must be retained after the aggregate timing audit');
  assert.match(servedSmoke, /playwright test served-fn-smoke --project=chromium/);
});

test('post-merge cleanup is verify-first and removes worktrees before branches', () => {
  const instructions = readFileSync(new URL('../CLAUDE.md', import.meta.url), 'utf8');
  const playbook = readFileSync(new URL('../docs/director-playbook.md', import.meta.url), 'utf8');
  const environments = readFileSync(new URL('../docs/environments.md', import.meta.url), 'utf8');

  for (const source of [instructions, playbook, environments]) {
    const verifyMerge = source.search(/verify[^.\n]*merge/i);
    const captureHeadOid = source.search(/headRefOid/);
    const verifyLocalTip = source.search(/git rev-parse <branch>/i);
    const verifyRemoteTip = source.search(/git ls-remote --heads origin refs\/heads\/<branch>/i);
    const removeWorktree = source.search(/git worktree remove/i);
    const deleteLocal = source.search(/git branch -d/i);
    const deleteRemote = source.search(/git push origin --delete/i);

    assert.ok(verifyMerge !== -1, 'merge verification must be explicit');
    assert.ok(captureHeadOid > verifyMerge, 'cleanup must capture the immutable PR headRefOid');
    assert.ok(verifyLocalTip > captureHeadOid, 'local branch tip must be verified against headRefOid');
    assert.ok(verifyRemoteTip > captureHeadOid, 'remote branch tip must be verified against headRefOid');
    assert.ok(
      removeWorktree > Math.max(verifyLocalTip, verifyRemoteTip),
      'worktree removal must follow exact local and remote head verification',
    );
    assert.ok(deleteLocal > removeWorktree, 'local branch deletion must follow worktree removal');
    assert.ok(deleteRemote > deleteLocal, 'remote branch deletion must be last');
    assert.doesNotMatch(source, /git worktree remove --force/);
  }
});

test('rendered proof self-test runs after Chromium installation in the browser gate', () => {
  const browser = workflow.slice(workflow.indexOf('\n  browser-chromium:'), workflow.indexOf('\n  integration:'));
  const install = browser.indexOf('- name: Install Playwright');
  const proof = browser.indexOf('npm run check:ux-proof');
  assert.ok(install !== -1 && proof > install, 'browser job must run the proof self-test after installing Chromium');
  // #2332: the exclusion moved into the runner's EXCLUDED list (its --self-test proves the
  // name stays live), so ux-proof cannot run in the pre-Chromium script step.
  assert.ok(EXCLUDED.includes('ux-proof.test.mjs'), "ux-proof.test.mjs must sit in the runner's EXCLUDED list");
  assert.ok(browser.includes('node --test scripts/ux-proof.test.mjs'), 'browser job must run the proof contract test');
  assert.match(packageJson.scripts['check:ux-proof'], /ux-proof\.mjs --self-test/);
  assert.doesNotMatch(packageJson.scripts['check:guards'], /ux-proof/);
});

test('required integration gate rejects every failed or missing parallel lane', () => {
  const full = workflow.slice(workflow.indexOf('\n  integration-full:'), workflow.indexOf('\n  integration:'));
  const gate = full.slice(full.indexOf('- name: Required integration result'));
  const body = gate.slice(gate.indexOf('run: |') + 6).trim();
  const evaluate = (lane, outcome) => spawnSync('bash', ['-e', '-c', body.replace(/\$\{\{ ([^}]+) \}\}/g, (_, expression) => expression.trim() === `needs.${lane}.result` ? outcome : 'success')]).status;
  assert.equal(evaluate('', ''), 0);
  for (const lane of ['integration-lanes', 'integration-serial', 'integration-smoke', 'browser-chromium']) {
    assert.ok(body.includes(`needs.${lane}.result`));
    for (const result of ['failure', 'cancelled', 'skipped', '']) assert.notEqual(evaluate(lane, result), 0, `${lane} ${result} must refuse integration`);
  }
});

test('each integration runner starts once and browser outcomes determine its job result', () => {
  for (const name of ['integration-lanes', 'integration-serial', 'integration-smoke']) {
    const job = workflow.slice(workflow.indexOf(`\n  ${name}:`) + 1).split(/\n {2}[a-z][\w-]+:/)[0];
    assert.equal((job.match(/supabase start /g) ?? []).length, 1);
    assert.match(job, /supabase db reset --yes/);
    if (name !== 'integration-lanes') {
      assert.match(job, /if: \$\{\{ always\(\) \}\}\n {8}run:/);
      for (const step of name === 'integration-serial' ? ['serial_e2e', 'consent_e2e'] : ['serve_adapter_dispatch']) {
        assert.ok(job.includes(`test "\${{ steps.${step}.outcome }}" = success`));
      }
    }
  }
});

// ── #3252 tree proofs, pgTAP shards ─────────────────────────────────────────────────────────────
const stepRun = (job, name) => {
  const at = job.indexOf(`- name: ${name}`);
  assert.notEqual(at, -1, `${name} step is missing`);
  const next = job.indexOf('\n      - ', at + 1);
  const step = job.slice(at, next === -1 ? job.length : next);
  return step.slice(step.indexOf('run: |') + 6).replace(/^ {10}/gm, '');
};

test('#3252 verify passes a skipped lane only when this tree already passed it', () => {
  const verify = workflow.slice(workflow.indexOf('\n  verify:'), workflow.indexOf('\n  pgtap:'));
  const body = stepRun(verify, 'Every verify-stage job passed');
  const green = {
    'needs.scope.result': 'success', 'needs.checks.result': 'success', 'needs.script-proofs.result': 'success',
    'needs.unit.result': 'success', 'needs.coverage.result': 'success', 'github.event_name': 'pull_request',
    'needs.scope.outputs.reuse_checks': 'false', 'needs.scope.outputs.reuse_script_proofs': 'false',
    'needs.scope.outputs.reuse_unit': 'false', 'needs.scope.outputs.reuse_deno': 'false',
  };
  const run = (over) => {
    const values = { ...green, ...over };
    const script = body.replace(/\$\{\{ ([^}]+) \}\}/g, (_, e) => {
      assert.ok(e.trim() in values, `unmapped expression ${e}`);
      return values[e.trim()];
    });
    return spawnSync('bash', ['-e', '-c', script], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '/dev/null' } }).status;
  };
  assert.equal(run({}), 0);
  for (const lane of ['checks', 'script-proofs', 'unit']) {
    const reuse = `needs.scope.outputs.reuse_${lane.replace('-', '_')}`;
    assert.equal(run({ [`needs.${lane}.result`]: 'skipped', [reuse]: 'true' }), 0, `${lane} skipped with a proof passes`);
    assert.notEqual(run({ [`needs.${lane}.result`]: 'skipped' }), 0, `${lane} skipped without a proof fails`);
    assert.notEqual(run({ [`needs.${lane}.result`]: 'failure', [reuse]: 'true' }), 0, `${lane} failed fails even with a proof`);
    assert.notEqual(run({ [`needs.${lane}.result`]: 'cancelled' }), 0);
  }
  assert.notEqual(run({ 'needs.coverage.result': 'skipped' }), 0, 'a PR must run the coverage gate');
  assert.equal(run({ 'needs.coverage.result': 'skipped', 'github.event_name': 'push' }), 0, 'a push measures no coverage');
  assert.notEqual(run({ 'needs.coverage.result': 'failure', 'github.event_name': 'push' }), 0);
  assert.notEqual(run({ 'needs.scope.result': 'failure' }), 0);
});

test('#3252 scope looks up only the lanes each event may reuse, and names every skip', () => {
  const scope = workflow.slice(workflow.indexOf('\n  scope:'), workflow.indexOf('\n  unit:'));
  assert.match(scope, /permissions:\n {6}contents: read\n {6}actions: read\n/);
  const at = scope.indexOf('- id: reuse');
  const body = scope.slice(scope.indexOf('run: |', at) + 6).replace(/^ {10}/gm, '');
  const outFile = path.join(mkdtempSync(path.join(tmpdir(), 'reuse-')), 'out');
  const run = (env, found) => {
    writeFileSync(outFile, '');
    assert.match(body, /lookup --tree "\$tree" --lanes "\$lanes" --exclude-run "\$GITHUB_RUN_ID"/, 'a re-run must not trust its own earlier attempt');
    const script = body.replace(/found=\$\(node scripts\/ci-tree-proof\.mjs lookup [^\n]*\)/, `found='${found}'; echo "LANES=$lanes SOURCE=$source_event" >&2`);
    assert.notEqual(script, body, 'the lookup call moved: update this test');
    const r = spawnSync('bash', ['-e', '-c', script], {
      encoding: 'utf8', cwd: path.join(fileURLToPath(new URL('.', import.meta.url)), '..'),
      env: { ...process.env, GITHUB_OUTPUT: outFile, GITHUB_STEP_SUMMARY: '/dev/null', RELEASE_LIGHT: 'false', BASE_REF: '', REF: '', ...env },
    });
    assert.equal(r.status, 0, r.stderr);
    return { lookedUp: (r.stderr.match(/LANES=(\S*) SOURCE=(\S*)/) ?? []).slice(1), out: readFileSync(outFile, 'utf8') };
  };
  assert.deepEqual(run({ EVENT: 'push', REF: 'refs/heads/dev' }, '{}').lookedUp, ['unit,checks,script-proofs,deno,pgtap', '']);
  // The release PR runs unit and checks itself; a reused lane records no proof, so main reuses only those.
  assert.deepEqual(run({ EVENT: 'push', REF: 'refs/heads/main' }, '{}').lookedUp, ['unit,checks', 'pull_request']);
  assert.deepEqual(run({ EVENT: 'pull_request', BASE_REF: 'main' }, '{}').lookedUp, ['script-proofs,deno,pgtap', '']);
  assert.deepEqual(run({ EVENT: 'pull_request', BASE_REF: 'dev' }, '{}').lookedUp, [], 'a PR to dev never reuses');
  assert.deepEqual(run({ EVENT: 'push', REF: 'refs/heads/dev', RELEASE_LIGHT: 'true' }, '{}').lookedUp, []);
  const hit = run({ EVENT: 'push', REF: 'refs/heads/dev' }, '{"unit":{"runId":5,"url":"u/5","event":"pull_request"}}').out;
  assert.match(hit, /^reuse_unit=true$/m);
  for (const k of ['checks', 'script_proofs', 'deno', 'pgtap']) assert.match(hit, new RegExp(`^reuse_${k}=false$`, 'm'));
  assert.match(hit, /^tree=[0-9a-f]{40}$/m);
});

test('#3252 pgTAP shards: one plan, extra proofs on shard 1 only, a proof per shard that the lookup expects', async () => {
  const { PGTAP_SHARDS, artifactNames } = await import('./ci-tree-proof.mjs');
  const pgtap = workflow.slice(workflow.indexOf('\n  pgtap:'), workflow.indexOf('\n  browser-chromium:'));
  const shards = pgtap.match(/\n {8}shard: \[([\d, ]+)\]/);
  assert.ok(shards, 'pgtap must be a shard matrix');
  assert.equal(shards[1].split(',').length, PGTAP_SHARDS, 'matrix size and PGTAP_SHARDS must agree');
  assert.match(pgtap, /node scripts\/shard-plan\.mjs --durations scripts\/pgtap-shard-durations\.json --files \/tmp\/pgtap-all\.txt/);
  // The plan is the first step after checkout, and checks that all plans hold every file exactly once.
  const firstSteps = pgtap.split('\n      - ').slice(1, 3).map((st) => st.split('\n')[0]);
  assert.match(firstSteps[0], /^uses: actions\/checkout/);
  assert.match(firstSteps[1], /^name: Plan pgTAP shard/);
  assert.match(pgtap, /cmp \/tmp\/pgtap-all\.txt \/tmp\/pgtap-planned\.txt/);
  assert.match(pgtap, /supabase test db "\$\{files\[@\]\}"/);
  assert.match(pgtap, /name: tree-proof-\$\{\{ needs\.scope\.outputs\.tree \}\}-pgtap-\$\{\{ matrix\.shard \}\}of\$\{\{ strategy\.job-total \}\}/);
  assert.equal(artifactNames('a'.repeat(40), 'pgtap')[0], `tree-proof-${'a'.repeat(40)}-pgtap-1of${PGTAP_SHARDS}`);
  const everyShard = /^(uses: |name: (Plan pgTAP shard|Attest this run for its tree proofs|Migration prefix collision check|Use Docker Hub|Start local Supabase stack|Reset DB|Diagnose reset failure|Upload reset diagnostics|Anon-definer inventory include|pgTAP integration tests|Record tree proof|Upload tree proof|Name the merged change))/;
  const steps = pgtap.split('\n      - ').slice(1);
  assert.ok(steps.length > 20);
  for (const st of steps) {
    if (everyShard.test(st)) continue;
    assert.match(st, /\n {8}if: matrix\.shard == 1\n/, `${st.split('\n')[0]} must run once, on shard 1`);
  }
});

test('#3252 M1/M2: a full dispatch reports pgTAP and the read budget; ci-e2e.sh never dispatches dev or main', () => {
  const integration = workflow.slice(workflow.indexOf('\n  integration:'), workflow.indexOf('\n  read-budget:'));
  assert.match(integration, /needs: \[scope, browser-chromium, integration-lanes, integration-serial, integration-smoke, integration-full, pgtap, read-budget\]/);
  assert.match(integration, /- name: Full-set pgTAP and read budget passed\n {8}if: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.full_main_set \}\}\n {8}run: \|\n {10}test "\$\{\{ needs\.pgtap\.result \}\}" = success\n {10}test "\$\{\{ needs\.read-budget\.result \}\}" = success/);
  const readBudget = workflow.slice(workflow.indexOf('\n  read-budget:'));
  assert.match(readBudget, /inputs\.read_budget_full \|\| inputs\.full_main_set/);
  for (const branch of ['dev', 'main', 'production']) {
    const r = spawnSync('bash', [new URL('./ci-e2e.sh', import.meta.url).pathname, branch, '--full', '--dry-run'], { encoding: 'utf8', env: { ...process.env, CI_E2E_LOCK_HELD: '1' } });
    assert.equal(r.status, 2, `ci-e2e.sh must refuse ${branch}`);
    assert.match(r.stderr, /never dispatch on/);
  }
});

test('#3252 L3: only a lane that ran records a tree proof', () => {
  const verify = workflow.slice(workflow.indexOf('\n  verify:'), workflow.indexOf('\n  pgtap:'));
  const conds = [...verify.matchAll(/- name: (?:Record|Upload) tree proof \([\w-]+\)\n {8}if: (.*)\n/g)].map((m) => m[1]);
  assert.equal(conds.length, 8);
  for (const c of conds) {
    assert.doesNotMatch(c, /reuse_/, 'a reused lane must not re-record a proof');
    assert.match(c, /result == 'success'/);
  }
});

// Evaluates a GitHub Actions `if:` expression against a context (enough of the grammar for ci.yml's
// conditions: ==, !=, &&, ||, !, parentheses, quoted strings, always()/cancelled()).
function evalIf(expr, ctx) {
  const body = expr.trim().replace(/^\$\{\{\s*/, '').replace(/\s*\}\}$/, '');
  const js = body
    .replace(/always\(\)/g, 'true').replace(/cancelled\(\)/g, 'false')
    .replace(/[a-z_][\w-]*(?:\.[\w-]+)+/gi, (id) => JSON.stringify(ctx[id] ?? ''));
  assert.doesNotMatch(js, /[a-z]\(/i, `unhandled function in ${body}`);
  return Boolean(Function(`return (${js});`)());
}

test('#3252 M3: a dispatch of dev or main runs verify and integration and fails them; elsewhere they run normally', () => {
  for (const name of ['verify', 'integration']) {
    const start = workflow.indexOf(`\n  ${name}:`);
    const job = workflow.slice(start + 1).split(/\n {2}[a-z][\w-]+:\n/)[0];
    const jobIf = job.match(/\n {4}if: (.*)\n/)[1];
    const steps = job.split('\n      - ').slice(1);
    assert.match(steps[0], /^name: Refuse a dispatch on dev or main\n {8}if: (.*)\n {8}run: \|\n[\s\S]*exit 1/, `${name}'s first step must refuse the dispatch`);
    const stepIf = steps[0].match(/\n {8}if: (.*)\n/)[1];
    for (const ref of ['refs/heads/dev', 'refs/heads/main']) {
      for (const full of [true, false]) {
        const ctx = { 'github.event_name': 'workflow_dispatch', 'github.ref': ref, 'inputs.full_main_set': full };
        assert.equal(evalIf(jobIf, ctx), true, `${name} must run (not skip) on a dispatch of ${ref}`);
        assert.equal(evalIf(stepIf, ctx), true, `${name} must fail on a dispatch of ${ref}`);
      }
    }
    const branchDispatch = { 'github.event_name': 'workflow_dispatch', 'github.ref': 'refs/heads/batch/x', 'inputs.full_main_set': true };
    assert.equal(evalIf(jobIf, branchDispatch), true);
    assert.equal(evalIf(stepIf, branchDispatch), false, 'a branch dispatch is not refused');
    const pr = { 'github.event_name': 'pull_request', 'github.ref': 'refs/pull/1/merge', 'github.base_ref': 'main' };
    assert.equal(evalIf(stepIf, pr), false);
    assert.equal(evalIf(jobIf, pr), true);
  }
});

test('#3252 H1b: pull_request voucher proofs carry the run token and the lookup names the base it expects', () => {
  const verify = workflow.slice(workflow.indexOf('\n  verify:'), workflow.indexOf('\n  pgtap:'));
  const pgtap = workflow.slice(workflow.indexOf('\n  pgtap:'), workflow.indexOf('\n  browser-chromium:'));
  for (const job of [verify, pgtap]) {
    assert.match(job, /permissions:\n {6}contents: read\n {6}id-token: write\n/);
    assert.match(job, /audience=pmo-tree-proof/);
    assert.match(job, /oidc: \$o/);
  }
  const scope = workflow.slice(workflow.indexOf('\n  scope:'), workflow.indexOf('\n  unit:'));
  assert.match(scope, /refs\/heads\/dev \]; then lanes=unit,checks,script-proofs,deno,pgtap; pr_base=dev/);
  assert.match(scope, /refs\/heads\/main \]; then lanes=unit,checks; source_event=pull_request; pr_base=main/);
  assert.match(scope, /\$BASE_REF" = main \]; then lanes=script-proofs,deno,pgtap; pr_base=main/);
  assert.match(scope, /\$\{pr_base:\+--pr-base "\$pr_base"\}/);
});

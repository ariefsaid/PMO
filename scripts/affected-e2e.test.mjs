import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isAffectedInput, selectFor, changedLocaleKeys, localeKeyUsers, localeSourceFiles, MAX_LOCAL_SPECS, isSerialSpec, planPhases, printPhases, resultsRoot, runCapped, runPhases, serialTestMatch } from './affected-e2e.mjs';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, '..');
const e2eDir = path.join(repoRoot, 'pmo-portal', 'e2e');
const e2eLocal = path.join(scriptsDir, 'e2e-local.sh');

const CHROMIUM_SPEC = 'e2e/AC-CO-001-companies-crud.spec.ts';
// AC-CODE-002 temporarily rewrites the org-wide {CLIENT} project-number pattern, so it MUST NOT
// overlap another spec — the real failure that exposed `--run` running serial at 2 workers.
const SERIAL_SPEC = 'e2e/serial/AC-CODE-002-project-number-proposal.spec.ts';

// Where a phase's traces/videos/error-context land once two phases run: under the config's root.
const resultsDir = (project) => path.join(resultsRoot(), project);

function serialSpecsOnDisk() {
  return fs.readdirSync(path.join(e2eDir, 'serial'))
    .filter(name => name.endsWith('.spec.ts'))
    .map(name => `e2e/serial/${name}`);
}

// Records every spawn so the two-phase contract can be asserted without launching Playwright.
function recordingSpawn(statuses = []) {
  const calls = [];
  const spawnE2E = (script, phaseArgs, options) => {
    calls.push({ script, phaseArgs, workers: options?.env?.E2E_WORKERS, cwd: options?.cwd });
    return { status: statuses[calls.length - 1] ?? 0 };
  };
  return { calls, spawnE2E };
}

// Captures the printed plan (the operator copies these commands by hand).
function captureLog(run) {
  const lines = [];
  const real = console.log;
  console.log = (...parts) => { lines.push(parts.join(' ')); };
  try { run(); } finally { console.log = real; }
  return lines;
}

test('affected-e2e --run splits the selection into a chromium phase at 2 workers then a serial phase at 1 worker', () => {
  const phases = planPhases([CHROMIUM_SPEC, SERIAL_SPEC]);
  assert.deepEqual(phases.map(phase => phase.project), ['chromium', 'serial']);
  assert.deepEqual(phases.map(phase => phase.workers), ['2', '1']);
  // Partition, not duplication: the serial spec must leave the parallel phase.
  assert.deepEqual(phases[0].files, [CHROMIUM_SPEC]);
  assert.deepEqual(phases[1].files, [SERIAL_SPEC]);

  const { calls, spawnE2E } = recordingSpawn();
  const printed = captureLog(() => {
    printPhases(phases);
    assert.equal(runPhases(phases, spawnE2E), 0, 'two green phases must exit 0');
  });

  assert.equal(calls.length, 2, `expected one spawn per non-empty phase, got ${JSON.stringify(calls.map(call => call.phaseArgs))}`);
  assert.deepEqual(calls[0].phaseArgs, ['--project=chromium', `--output=${resultsDir('chromium')}`, CHROMIUM_SPEC]);
  assert.deepEqual(calls[1].phaseArgs, ['--project=serial', `--output=${resultsDir('serial')}`, SERIAL_SPEC]);
  assert.ok(calls.every(call => call.script === e2eLocal), 'both phases must go through scripts/e2e-local.sh');
  assert.ok(calls.every(call => call.cwd === repoRoot));
  assert.deepEqual(calls.map(call => call.workers), ['2', '1'], 'workers travel through E2E_WORKERS (no stacked --workers flag)');

  assert.ok(printed.some(line => line.includes('--project=chromium') && line.includes('E2E_WORKERS=2')), `chromium command not printed: ${printed.join(' / ')}`);
  assert.ok(printed.some(line => line.includes('--project=serial') && line.includes('E2E_WORKERS=1')), `serial command not printed: ${printed.join(' / ')}`);
});

test('affected-e2e --run skips a phase with no selected specs instead of spawning an empty one', () => {
  const phases = planPhases([SERIAL_SPEC]);
  assert.deepEqual(phases.map(phase => phase.project), ['chromium', 'serial']);
  assert.deepEqual(phases[0].files, []);

  const { calls, spawnE2E } = recordingSpawn();
  assert.equal(runPhases(phases, spawnE2E), 0);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].phaseArgs, ['--project=serial', SERIAL_SPEC]);
  assert.equal(calls[0].workers, '1');

  // …and the skipped phase is still shown, so the operator sees the whole plan.
  const printed = captureLog(() => printPhases(phases));
  assert.ok(printed.some(line => line.includes('chromium') && /skipped/.test(line)), printed.join(' / '));
});

test('affected-e2e --run still runs the serial phase after a chromium failure and exits non-zero', () => {
  const { calls, spawnE2E } = recordingSpawn([1, 0]);
  captureLog(() => assert.equal(runPhases(planPhases([CHROMIUM_SPEC, SERIAL_SPEC]), spawnE2E), 1));
  assert.equal(calls.length, 2, 'phase 2 must run even when phase 1 failed');
  assert.deepEqual(calls.map(call => call.phaseArgs[0]), ['--project=chromium', '--project=serial']);
});

test('affected-e2e phase split follows playwright.config.ts: every e2e/serial spec lands in the workers=1 phase', () => {
  const match = serialTestMatch();
  const onDisk = serialSpecsOnDisk();
  assert.ok(onDisk.length > 0, 'no serial specs found on disk');
  const missed = onDisk.filter(file => !isSerialSpec(file, match));
  assert.deepEqual(missed, [], `serial specs the config matcher did not classify as serial: ${missed.join(', ')}`);
  // The parallel lane must not absorb any of them, and a plain chromium spec must stay parallel.
  const phases = planPhases([CHROMIUM_SPEC, ...onDisk], match);
  assert.equal(phases[1].files.length, onDisk.length);
  assert.deepEqual(phases[0].files, [CHROMIUM_SPEC]);
});

test('e2e-local.sh pass-through honours E2E_WORKERS (default 2) so a single phase can be pinned to 1 worker', () => {
  const script = fs.readFileSync(e2eLocal, 'utf8');
  const start = script.indexOf('if [ "$#" -gt 0 ]; then');
  assert.ok(start > 0, 'pass-through branch not found in scripts/e2e-local.sh');
  const block = script.slice(start, script.indexOf('\nfi\n', start));
  assert.match(block, /workers="\$\{E2E_WORKERS:-2\}"/, 'the pass-through default must stay 2 workers');
  assert.match(block, /exec npx playwright test "--workers=\$workers" "\$@"/, 'the pass-through must forward the resolved worker count');
  assert.doesNotMatch(block, /--workers=2/, 'the pass-through must not hard-code 2 workers (that is what forced serial to overlap)');

  const syntax = spawnSync('bash', ['-n', e2eLocal], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, `bash -n scripts/e2e-local.sh failed: ${syntax.stderr}`);
});

test('e2e-local.sh play() forwards its arguments to Playwright and checks the skips', () => {
  const script = fs.readFileSync(e2eLocal, 'utf8');
  const play = script.slice(script.indexOf('\nplay() {'), script.indexOf('\n}\n', script.indexOf('\nplay() {')));
  assert.match(play, /npx playwright test "\$@" \|\| rc=\$\?/);
  assert.match(play, /check-e2e-skips\.mjs" --partial "\$report" \|\| /);
});

test('e2e-local.sh pass-through without --project runs chromium then serial, never both at once', () => {
  // Together they overlap: a serial spec's org-wide setting (JOB-PU10-senior's senior approver set) turned AC-IMP-090 red.
  const script = fs.readFileSync(e2eLocal, 'utf8');
  const block = script.slice(script.indexOf('if [ "$#" -gt 0 ]; then'), script.indexOf('echo "[e2e-local] phase 1:'));
  const lanes = block.split('\n').filter(line => line.trimStart().startsWith('play --project=')).map(line => line.match(/--project=(\w+)/)[1]);
  assert.deepEqual(lanes.slice(0, 2), ['chromium', 'serial']);
  assert.match(block, /\*" --project"\*/, 'an explicit --project must still pass straight through (affected-e2e.mjs --run owns its phases)');
});

// #1870: Playwright CLEARS its outputDir at the start of every invocation. While both `--run` phases
// shared the config default, the serial phase deleted the chromium phase's trace/video/error-context
// before anyone could read it — so a chromium red could not be root-caused from the trace, which is
// the repo's rule for release e2e fixes. Each phase must own a directory under the same root CI
// uploads (`/tmp/pmo-portal-test-results/`), so the artifact upload stays valid.
test('each --run phase gets its own --output dir under the config outputDir', () => {
  assert.equal(resultsRoot(), path.join(os.tmpdir(), 'pmo-portal-test-results'),
    'resultsRoot() must mirror playwright.config.ts outputDir');
  assert.deepEqual([resultsDir('chromium'), resultsDir('serial')],
    [path.join(os.tmpdir(), 'pmo-portal-test-results', 'chromium'), path.join(os.tmpdir(), 'pmo-portal-test-results', 'serial')]);

  const phases = planPhases([CHROMIUM_SPEC, SERIAL_SPEC]);
  const outputs = phases.map(phase => phase.outputDir);
  assert.deepEqual(outputs, [resultsDir('chromium'), resultsDir('serial')], 'the two phases must not share one output dir');
  assert.equal(new Set(outputs).size, 2, 'a shared output dir is the bug: phase 2 wipes phase 1 artifacts');
  assert.ok(outputs.every(dir => path.dirname(dir) === resultsRoot()), 'phase dirs stay under the uploaded root');

  // The spawn argv is what actually reaches Playwright, and the printed plan is what an operator
  // copies by hand — both must carry the split, and both paths must be printed for root-causing.
  const { calls, spawnE2E } = recordingSpawn();
  const printed = captureLog(() => {
    printPhases(phases);
    assert.equal(runPhases(phases, spawnE2E), 0);
  });
  const spawned = calls.map(call => call.phaseArgs.find(arg => arg.startsWith('--output=')));
  assert.deepEqual(spawned, [`--output=${resultsDir('chromium')}`, `--output=${resultsDir('serial')}`]);
  for (const dir of outputs) {
    assert.ok(printed.some(line => line.includes(dir)), `printed plan must name the artifact dir ${dir}: ${printed.join(' / ')}`);
  }
});

test('a single-phase --run keeps playwright.config.ts\u2019s default output dir (no --output override)', () => {
  const phases = planPhases([SERIAL_SPEC]);
  assert.deepEqual(phases.map(phase => phase.outputDir), [undefined, undefined], 'one invocation needs no split: the default dir is correct');

  const { calls, spawnE2E } = recordingSpawn();
  assert.equal(runPhases(phases, spawnE2E), 0);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].phaseArgs.every(arg => !arg.startsWith('--output=')), `single-phase runs must not override outputDir: ${calls[0].phaseArgs.join(' ')}`);
});

test('e2e-local.sh no-arg phases 1 and 2 also write to distinct output dirs', () => {
  const script = fs.readFileSync(e2eLocal, 'utf8');
  const block = script.slice(script.indexOf('echo "[e2e-local] phase 1:'));
  assert.ok(block.length > 0, 'phase 1 of the no-arg path not found in scripts/e2e-local.sh');
  const invocations = block.split('\n').filter(line => line.trimStart().startsWith('play --project='));
  assert.equal(invocations.length, 2, `expected phase 1 + phase 2 invocations, got: ${invocations.join(' | ')}`);
  const outputs = invocations.map(line => (line.match(/--output="?\$(?:\{results_root\}|results_root)\/([^"\s]+)"?/) ?? [])[1]);
  assert.deepEqual(outputs, ['chromium', 'serial'], `the two no-arg phases must not share an outputDir: ${invocations.join(' | ')}`);
  // …and the root must come from playwright.config.ts, not a second hard-coded copy of the path.
  assert.match(script, /results_root="\$\(node "\$REPO\/scripts\/affected-e2e\.mjs" --results-root\)"/,
    'the phase dirs must be rooted in the config via affected-e2e.mjs --results-root');
});

test('the npm e2e script gives every lane its own output dir too', () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(repoRoot, 'pmo-portal', 'package.json'), 'utf8'));
  const lanes = [...scripts.e2e.matchAll(/--output="?\$R\/([\w-]+)"?/g)].map(match => match[1]);
  assert.deepEqual(lanes, ['chromium', 'serial', 'consent'], 'npm run e2e runs three invocations into one outputDir unless each lane is split');
  assert.match(scripts.e2e, /^R=\$\(node \.\.\/scripts\/affected-e2e\.mjs --results-root\) && /,
    'the npm lanes must use the config-derived root, not a hard-coded artifacts path');
});

const specs = (n) => Array.from({ length: n }, (_, i) => `e2e/AC-X-${i}.spec.ts`);
const spawnCount = () => { const calls = []; return { calls, spawn: (...a) => (calls.push(a), { status: 0 }) }; };

test('affected-e2e --run over the cap refuses and runs nothing', () => {
  const { calls, spawn } = spawnCount();
  const origErr = console.error; let msg = ''; console.error = (m) => { msg += m; };
  try { assert.equal(runCapped(planPhases(specs(MAX_LOCAL_SPECS + 1)), false, spawn), 1); } finally { console.error = origErr; }
  assert.equal(calls.length, 0);
  assert.match(msg, /41 specs/);
  assert.match(msg, /e2e-local\.sh <fragment>/);
  assert.match(msg, /ci-e2e\.sh/);
  assert.match(msg, /--allow-broad/);
});

test('affected-e2e --run --allow-broad runs over the cap', () => {
  const { calls, spawn } = spawnCount();
  assert.equal(runCapped(planPhases(specs(MAX_LOCAL_SPECS + 1)), true, spawn), 0);
  assert.equal(calls.length, 1);
});

test('affected-e2e --run at the cap runs', () => {
  const { calls, spawn } = spawnCount();
  assert.equal(runCapped(planPhases(specs(MAX_LOCAL_SPECS)), false, spawn), 0);
  assert.equal(calls.length, 1);
});

// #1850: a locale edit must select only the screens that render the changed keys.
test('changedLocaleKeys reports only added, removed and changed leaf keys', () => {
  const before = JSON.stringify({ area: { a: 'A', b: 'B' }, c: 'C' });
  const after = JSON.stringify({ area: { a: 'A2', d: 'D' }, c: 'C' });
  assert.deepEqual([...changedLocaleKeys(before, after)].sort(), ['area.a', 'area.b', 'area.d']);
  assert.equal(changedLocaleKeys(before, before).size, 0);
});

test('changedLocaleKeys returns null (fall back to broad) for an added/deleted file or bad JSON', () => {
  assert.equal(changedLocaleKeys(null, '{}'), null);
  assert.equal(changedLocaleKeys('{}', null), null);
  assert.equal(changedLocaleKeys('{', '{}'), null);
});

test('localeKeyUsers matches literal, namespaced, plural-folded, dynamic-prefix and keyPrefix usage; null when unreferenced', () => {
  const sources = new Map([
    ['/a.tsx', "t('area.newInvoice')"], ['/b.tsx', "t('finance:area.daysOverdue')"],
    ['/c.tsx', 't(`area.${kind}`)'], ['/d.tsx', "useTranslation('finance', { keyPrefix: 'area' }); t('viewAreas')"],
    ['/e.tsx', "t('other.thing')"],
  ]);
  assert.deepEqual([...localeKeyUsers('area.newInvoice', sources)].sort(), ['/a.tsx', '/c.tsx']);
  assert.deepEqual([...localeKeyUsers('area.daysOverdue_other', sources)].sort(), ['/b.tsx', '/c.tsx']);
  assert.deepEqual([...localeKeyUsers('area.viewAreas', sources)].sort(), ['/c.tsx', '/d.tsx']);
  assert.equal(localeKeyUsers('nothing.here', sources), null);
});

test('localeSourceFiles narrows to key users, and returns null when keys cannot be determined', () => {
  const sources = () => new Map([['/a.tsx', "t('x.one')"], ['/b.tsx', "t('x.two')"]]);
  const sides = (oldText, newText) => () => ({ oldText, newText });
  const oldT = JSON.stringify({ x: { one: '1', two: '2' } }), newT = JSON.stringify({ x: { one: '1!', two: '2' } });
  assert.deepEqual([...localeSourceFiles('f.json', { readSides: sides(oldT, newT), sources })], ['/a.tsx']);
  assert.equal(localeSourceFiles('f.json', { readSides: () => null, sources }), null, 'file added/deleted');
  assert.equal(localeSourceFiles('f.json', { readSides: sides(oldT, '{'), sources }), null, 'parse failure');
  const unknown = JSON.stringify({ x: { one: '1', two: '2', ghost: 'g' } });
  assert.equal(localeSourceFiles('f.json', { readSides: sides(oldT, unknown), sources }), null, 'key no source references');
});

test('select: one finance key selects far fewer specs than the namespace-wide fallback', async () => {
  const { select } = await import('./affected-e2e.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae2e-'));
  const pFile = path.join(dir, 'p.tsx'), cFile = path.join(dir, 'c.tsx');
  fs.writeFileSync(pFile, 'export default 1;'); fs.writeFileSync(cFile, 'export default 2;');
  const routeData = { routes: [{ path: '/projects', roots: [pFile] }, { path: '/companies', roots: [cFile] }], shared: [] };
  const specA = path.join(dir, 'a.spec.ts'), specB = path.join(dir, 'b.spec.ts');
  fs.writeFileSync(specA, "await page.goto('/projects');"); fs.writeFileSync(specB, "await page.goto('/companies');");
  try {
    const file = 'pmo-portal/public/locales/en/finance.json';
    assert.deepEqual(select([file], routeData, [specA, specB], () => null), [specA, specB].sort(), 'fallback = everything');
    assert.deepEqual(select([file], routeData, [specA, specB], () => new Set([pFile])), [specA], 'narrowed to /projects');
    assert.deepEqual(select([file], routeData, [specA, specB], () => new Set()), [], 'no changed keys selects nothing');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// #2388: every changed file under pmo-portal/ except e2e/ is an input; each newly admitted folder
// must now select journeys, not just pass the filter.
const ADMITTED = [
  ['src/lib (not repositories)', 'pmo-portal/src/lib/billingKind.ts'],
  ['src/lib/db', 'pmo-portal/src/lib/db/companies.ts'],
  ['src/auth', 'pmo-portal/src/auth/policy.ts'],
  ['top-level components', 'pmo-portal/components/ProcurementBoard.tsx'],
  ['App.tsx', 'pmo-portal/App.tsx'],
];
for (const [label, file] of ADMITTED) {
  test(`affected-e2e #2388 admits ${label} and selects journeys`, () => {
    assert.equal(isAffectedInput(file), true);
    assert.ok(selectFor([file]).length > 0, `${file} selected no specs`);
  });
}
test('affected-e2e #2388 keeps e2e/ and non-app paths out', () => {
  assert.equal(isAffectedInput('pmo-portal/e2e/AC-CO-001-companies-crud.spec.ts'), false);
  assert.equal(isAffectedInput('docs/x.md'), false);
});
test('affected-e2e #2388 the local cap still refuses a broad selection', () => {
  const files = Array.from({ length: MAX_LOCAL_SPECS + 1 }, (_, i) => `e2e/a${i}.spec.ts`);
  const { calls, spawnE2E } = recordingSpawn();
  const err = console.error; console.error = () => {};
  try { assert.equal(runCapped(planPhases(files), false, spawnE2E), 1); } finally { console.error = err; }
  assert.equal(calls.length, 0);
});

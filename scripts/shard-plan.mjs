#!/usr/bin/env node
// Splits test files across CI shards by recorded duration (#3252), so each shard takes about the same
// time. Used by the pgTAP shards and the Chromium browser shards.
//
//   node scripts/shard-plan.mjs --durations <json> --shard K --total N [--head-start SECONDS] --files <list>
//   node scripts/shard-plan.mjs --durations <json> --shard K --total N --playwright-list <json> --project chromium
//   node scripts/shard-plan.mjs --self-test
//
// Output: shard K's files, one per line, sorted. With --playwright-list the lines are a Playwright
// --test-list (`[project] › file`). Every shard computes the same plan from the same inputs, so the
// shards partition the files exactly; a file missing from the durations gets the median duration.
// --head-start adds seconds to shard 1 for the work it runs besides these files.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function plan(files, durations, total, headStart = 0) {
  const known = Object.values(durations).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const median = known.length ? known[Math.floor(known.length / 2)] : 1;
  const weight = (f) => (Number.isFinite(durations[f]) ? durations[f] : median);
  const unique = [...new Set(files)];
  const order = unique.sort((a, b) => weight(b) - weight(a) || (a < b ? -1 : a > b ? 1 : 0));
  const loads = Array.from({ length: total }, (_, i) => (i === 0 ? headStart : 0));
  const shards = Array.from({ length: total }, () => []);
  for (const f of order) {
    let k = 0;
    for (let i = 1; i < total; i++) if (loads[i] < loads[k]) k = i;
    loads[k] += weight(f);
    shards[k].push(f);
  }
  return { shards: shards.map((s) => s.sort()), loads };
}

// Spec files of one project in a `playwright test --list --reporter=json` report (paths relative to
// testDir, as --test-list expects).
export function playwrightFiles(report, project) {
  const files = new Set();
  const has = (suite) =>
    (suite.specs ?? []).some((sp) => (sp.tests ?? []).some((t) => t.projectName === project)) ||
    (suite.suites ?? []).some(has);
  for (const s of report.suites ?? []) if (has(s)) files.add(s.file);
  return [...files];
}

// --test-list lines for the given spec files. A test written in a shared helper (a layout sweep, say)
// is located in that helper, and --test-list matches a test by its location: so the helper is listed
// too. Only the listed spec files load, so a helper line selects only those files' tests.
export function testListLines(report, project, specFiles) {
  const wanted = new Set(specFiles);
  const lines = new Set();
  const walk = (suite) => {
    for (const sp of suite.specs ?? []) {
      if ((sp.tests ?? []).some((t) => t.projectName === project)) lines.add(sp.file);
    }
    for (const c of suite.suites ?? []) walk(c);
  };
  for (const s of report.suites ?? []) {
    if (!wanted.has(s.file)) continue;
    lines.add(s.file);
    walk(s);
  }
  return [...lines].sort().map((f) => `[${project}] › ${f}`);
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function main(argv) {
  const shard = Number(arg(argv, '--shard'));
  const total = Number(arg(argv, '--total'));
  const headStart = Number(arg(argv, '--head-start') ?? 0);
  if (!Number.isInteger(total) || total < 1 || !Number.isInteger(shard) || shard < 1 || shard > total) {
    throw new Error('--shard K --total N: 1 <= K <= N');
  }
  const durations = JSON.parse(readFileSync(arg(argv, '--durations'), 'utf8'));
  const project = arg(argv, '--project');
  const listPath = arg(argv, '--playwright-list');
  const report = listPath ? JSON.parse(readFileSync(listPath, 'utf8')) : null;
  const files = report
    ? playwrightFiles(report, project)
    : readFileSync(arg(argv, '--files'), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
  if (files.length === 0) throw new Error('no files to plan');
  const { shards, loads } = plan(files, durations, total, headStart);
  const mine = shards[shard - 1];
  if (mine.length === 0) throw new Error(`shard ${shard}/${total} got no files`);
  console.error(`shard ${shard}/${total}: ${mine.length} of ${files.length} files, planned ${Math.round(loads[shard - 1])} s (all: ${loads.map(Math.round).join('/')})`);
  console.log((report ? testListLines(report, project, mine) : mine).join('\n'));
}

async function selfTest() {
  const { test } = await import('node:test');
  const assert = (await import('node:assert/strict')).default;
  test('partition is complete and disjoint, the same on every call', () => {
    const files = Array.from({ length: 50 }, (_, i) => `f${i}.sql`);
    const d = Object.fromEntries(files.map((f, i) => [f, (i * 7) % 13]));
    const a = plan(files, d, 3).shards;
    assert.deepEqual(a, plan([...files].reverse(), d, 3).shards);
    assert.deepEqual(a.flat().sort(), [...files].sort());
    assert.equal(new Set(a.flat()).size, files.length);
  });
  test('balances by duration, not count', () => {
    const { shards, loads } = plan(['big', 'a', 'b', 'c'], { big: 30, a: 10, b: 10, c: 10 }, 2);
    assert.deepEqual(shards, [['big'], ['a', 'b', 'c']]);
    assert.deepEqual(loads, [30, 30]);
  });
  test('head start keeps shard 1 lighter', () => {
    assert.deepEqual(plan(['a', 'b'], { a: 10, b: 10 }, 2, 15).shards, [[], ['a', 'b']]);
    assert.deepEqual(plan(['a', 'b', 'c'], { a: 10, b: 10, c: 10 }, 2, 5).shards, [['b'], ['a', 'c']]);
  });
  test('a file without a recorded duration gets the median', () => {
    const { loads } = plan(['new', 'x', 'y', 'z'], { x: 1, y: 5, z: 9 }, 1);
    assert.equal(loads[0], 1 + 5 + 9 + 5);
  });
  test('Playwright list: only the project\'s top-level spec files', () => {
    const report = {
      suites: [
        { file: 'auth.setup.ts', specs: [{ tests: [{ projectName: 'setup' }] }] },
        { file: 'a.spec.ts', specs: [{ tests: [{ projectName: 'chromium' }] }] },
        { file: 'layout/b.spec.ts', suites: [{ specs: [{ tests: [{ projectName: 'chromium' }] }] }] },
        { file: 'serial/c.spec.ts', specs: [{ tests: [{ projectName: 'serial' }] }] },
      ],
    };
    assert.deepEqual(playwrightFiles(report, 'chromium'), ['a.spec.ts', 'layout/b.spec.ts']);
  });
  test('a test written in a shared helper lists the helper beside its spec file', () => {
    const report = {
      suites: [
        { file: 'layout/x.spec.ts', specs: [{ file: 'support/sweep.ts', tests: [{ projectName: 'chromium' }] }] },
        { file: 'y.spec.ts', specs: [{ file: 'y.spec.ts', tests: [{ projectName: 'chromium' }] }] },
      ],
    };
    assert.deepEqual(testListLines(report, 'chromium', ['layout/x.spec.ts']), ['[chromium] › layout/x.spec.ts', '[chromium] › support/sweep.ts']);
    assert.deepEqual(testListLines(report, 'chromium', ['y.spec.ts']), ['[chromium] › y.spec.ts']);
  });
  test('bad shard numbers are refused', () => {
    assert.throws(() => main(['--shard', '4', '--total', '3']), /1 <= K <= N/);
    assert.throws(() => main(['--shard', '0', '--total', '3']), /1 <= K <= N/);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) await selfTest();
  else main(process.argv.slice(2));
}

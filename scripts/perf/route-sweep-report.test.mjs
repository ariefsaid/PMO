import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildReport, errorRow, readJsonl, recordError, safeError } from './route-sweep-report.mjs';

const V = 2;
const run = (role, route, mode, n, extra = {}) => ({
  measurementVersion: V, role, route, mode, run: n, reads: 4, peak: 2, first: null, firstFeedback: 50, firstUsefulContent: 300,
  firstContentError: null, firstWorkingInteraction: null, interactionVerified: null, settled: mode === '4x' ? 2000 : 900, capped: false, ...extra,
});
const runs = (role, route, mode, count) => Array.from({ length: count }, (_, i) => run(role, route, mode, i + 1));
const probed = (role, route, extra = {}) => ({ measurementVersion: V, role, route, redirected: false, text: 'ok', ...extra });
const lines = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';

test('a thrown error becomes a durable row without secrets or headers', () => {
  const e = new Error('page.goto: net::ERR_FAILED at http://127.0.0.1:4173/x?access_token=abc123&k=v with Passw0rd!dev\nCall log:\n  - authorization: Bearer eyJhbGciOi.xxx.yyy');
  const text = safeError(e, ['Passw0rd!dev']);
  for (const leak of ['abc123', 'eyJ', 'Bearer', 'Call log', 'Passw0rd']) assert.equal(text.includes(leak), false, leak);
  assert.match(text, /net::ERR_FAILED at http:\/\/127\.0\.0\.1:4173\/x/u);
  assert.equal(safeError(new Error(`cookie: sb-token=${'s'.repeat(40)} ${'x'.repeat(900)}`)).length <= 300, true);
  assert.equal(safeError(new Error('authorization: Bearer abc.def')).includes('abc.def'), false);
  assert.equal(safeError('plain string'), 'plain string');

  const dir = mkdtempSync(path.join(tmpdir(), 'sweep-errors-'));
  try {
    const file = path.join(dir, 'errors.jsonl');
    writeFileSync(file, lines([{ measurementVersion: V, phase: 'probe', role: 'pm', route: '/old', error: 'earlier' }]));
    const row = recordError(file, { version: V, phase: 'measure', role: 'admin', route: '/b', label: '/b', mode: '4x', run: 2, error: e, secrets: ['Passw0rd!dev'] });
    assert.deepEqual(readJsonl(file).map((r) => r.route), ['/old', '/b']); // appended: the earlier record survives
    assert.deepEqual({ ...row, at: null }, { measurementVersion: V, phase: 'measure', role: 'admin', route: '/b', label: '/b', mode: '4x', run: 2, name: 'Error', error: text, at: null });
    assert.equal(errorRow({ version: V, phase: 'probe', role: 'pm', route: '/c', error: e }).mode, null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the report counts failed, partial, missing, excluded and unverified pairs from recorded files', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sweep-report-'));
  try {
    writeFileSync(path.join(dir, 'probe.jsonl'), lines([
      probed('admin', '/a'), probed('admin', '/b'), probed('admin', '/e'),
      probed('pm', '/a', { redirected: true }), probed('pm', '/b'),
      { ...probed('admin', '/c'), measurementVersion: 1 }, // an old-version pass cannot stand in
    ]));
    writeFileSync(path.join(dir, 'runs.jsonl'), lines([
      ...runs('admin', '/a', '1x', 3), ...runs('admin', '/a', '4x', 3),
      run('admin', '/b', '1x', 1), run('admin', '/b', '1x', 2, { firstUsefulContent: 500 }), run('admin', '/b', '1x', 3, { firstUsefulContent: null }),
      run('admin', '/b', '4x', 1),
      ...runs('pm', '/b', '1x', 3), ...runs('pm', '/b', '4x', 3),
      run('pm', '/zz', '1x', 1), // a route that is no longer listed
    ]));
    writeFileSync(path.join(dir, 'errors.jsonl'), lines([
      errorRow({ version: V, phase: 'probe', role: 'admin', route: '/c', label: '/c', error: new Error('Timeout 90000ms | exceeded') }),
      errorRow({ version: V, phase: 'probe', role: 'admin', route: '/c', label: '/c', error: new Error('Timeout 90000ms | exceeded') }),
      errorRow({ version: V, phase: 'measure', role: 'admin', route: '/b', label: '/b', mode: '4x', run: 2, error: new Error('page closed') }),
      errorRow({ version: V, phase: 'probe', role: 'pm', route: '/b', label: '/b', error: new Error('flake then pass') }),
      errorRow({ version: V, phase: 'measure', role: 'pm', route: '/b', label: '/b', mode: '1x', run: 1, error: new Error('flake then pass') }),
      errorRow({ version: 1, phase: 'probe', role: 'pm', route: '/e', label: '/e', error: new Error('old version') }),
    ]));
    const routes = ['/a', '/b', '/c', '/e'].map((p) => ({ path: p, label: p, missing: false })).concat({ path: '/d/NO-SEED-ROW', label: '/d/:id', missing: true });
    const { rows, coverage, table } = buildReport({
      roles: ['admin', 'pm'], routes, expectedRuns: 3, version: V, isDenied: (p) => p.redirected, quiet: 800, cap: 30000,
      probe: readJsonl(path.join(dir, 'probe.jsonl')), runs: readJsonl(path.join(dir, 'runs.jsonl')), errors: readJsonl(path.join(dir, 'errors.jsonl')),
    });

    assert.deepEqual(coverage, {
      listed: 10, excluded: 2, notProbed: 2, probeFailed: 1, denied: 1, openable: 4,
      complete: 2, partial: 1, notMeasured: 1, withFailedRuns: 1, usefulUnverified: 1,
      resolvedErrors: 2, unlistedRuns: 1, expectedRuns: 3,
    });

    const row = (role, route) => rows.find((r) => r.role === role && r.route === route);
    assert.deepEqual(rows.map((r) => `${r.role}|${r.route}|${r.status}`).sort(), [
      'admin|/a|complete', 'admin|/b|partial', 'admin|/c|probe failed', 'admin|/e|not measured', 'pm|/b|complete',
    ]);
    assert.deepEqual([row('admin', '/b').n1, row('admin', '/b').n4, row('admin', '/b').failedRuns], [3, 1, 1]);
    assert.deepEqual([row('admin', '/e').n1, row('admin', '/e').n4, row('admin', '/e').rs], [0, 0, []]);
    assert.equal(row('pm', '/b').failedRuns, 0); // the retry passed; the error stays on file only
    assert.equal(row('admin', '/a').settled4, 2000); // existing fields keep their names for analyze

    const line = (role, route) => table.split('\n').find((l) => l.startsWith(`| \`${route}\` | ${role} |`));
    assert.match(line('admin', '/a'), /\| 3 of 3 \/ 3 of 3 \| complete \|$/u);
    assert.match(line('admin', '/b'), /\| 3 of 3 \/ 1 of 3 \| partial, 1 failed run \|$/u);
    assert.match(line('admin', '/b'), /\| 400 \(2 of 3\) \/ 300 \|/u); // a missing sample is counted, never read as a pass
    assert.match(line('admin', '/e'), /\| 0 of 3 \/ 0 of 3 \| not measured \|$/u);
    assert.match(line('admin', '/c'), /\| 0 of 3 \/ 0 of 3 \| probe failed \|$/u);
    assert.match(table, /\| `\/c` \| admin \| probe \| Timeout 90000ms \\\| exceeded \| 2 \|/u);
    assert.match(table, /\| `\/b` \| admin \| measure 4x #2 \| page closed \| 1 \|/u);
    assert.match(table, /\| `\/d\/:id` \| every role \| excluded: no seed row \|/u);
    assert.match(table, /\| `\/c` \| pm \| not probed \|/u);
    assert.match(table, /\| Probe failed \| 1 of 10 \|/u);
    assert.match(table, /\| Measured with every run \| 2 of 4 \|/u);
    assert.match(table, /\| Useful content unverified in at least one run \| 1 of 3 \|/u);
    assert.equal(table.includes('flake then pass'), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

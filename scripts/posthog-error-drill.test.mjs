/**
 * Unit tests for the fire-drill packaging (docs/specs/posthog-error-ops.spec.md AC-PHO-104 [G]).
 * The stored-event proof itself is the Director's O-gate (runbook § S2); these tests bind the
 * judge: a symbolicated event passes, a minified-only event fails with an explicit reason, the
 * dist checks refuse maps and unmapped chunks, and the CLI skips clearly without credentials.
 * node:test, no network (verify without POSTHOG_API_KEY must exit 0 with the skip message).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import {
  checkDistProblems,
  drillQuery,
  judgeDrillEvent,
  toDrillEvent,
} from './posthog/error-drill.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DRILL = resolve(HERE, 'posthog', 'error-drill.mjs');

const RESOLVED_EVENT = {
  uuid: 'u1',
  exceptionRelease: 'abc1234',
  service: 'pmo-portal',
  frames: [
    { filename: '/assets/index-Ab12Cd34.js', chunk_id: '0197e6db-9a73-7b91-9e80-4e1b7158db5c', line_no: 1 },
    { filename: 'src/pages/Companies.tsx', chunk_id: '0197e6db-9a73-7b91-9e80-4e1b7158db5c', line_no: 128 },
  ],
};

test('AC-PHO-104: a symbolicated drill event passes — release stamp, chunk_id frames, source-style frame with a line', () => {
  const judged = judgeDrillEvent(RESOLVED_EVENT, 'abc1234');
  assert.equal(judged.ok, true, judged.problems.join('; '));
  assert.deepEqual(judged.problems, []);
});

test('AC-PHO-104: a minified-only event fails naming the missing evidence', () => {
  const minifiedOnly = {
    uuid: 'u2',
    exceptionRelease: 'abc1234',
    service: 'pmo-portal',
    frames: [{ filename: '/assets/index-Ab12Cd34.js', chunk_id: 'c1', line_no: 1 }],
  };
  const judged = judgeDrillEvent(minifiedOnly, 'abc1234');
  assert.equal(judged.ok, false);
  assert.match(judged.problems.join('; '), /source-style path/);
});

test('AC-PHO-104: release mismatch and missing ingestion stamp each fail explicitly', () => {
  assert.match(judgeDrillEvent(RESOLVED_EVENT, 'def5678').problems.join('; '), /≠ drill release/);
  const noStamp = { ...RESOLVED_EVENT, exceptionRelease: undefined };
  assert.match(judgeDrillEvent(noStamp, 'abc1234').problems.join('; '), /did not attach release info/);
});

test('AC-PHO-104: missing chunk_id fails (the served bundle was not the injected one)', () => {
  const unchunked = { ...RESOLVED_EVENT, frames: RESOLVED_EVENT.frames.map((f) => ({ ...f, chunk_id: undefined })) };
  const judged = judgeDrillEvent(unchunked, 'abc1234');
  assert.equal(judged.ok, false);
  assert.match(judged.problems.join('; '), /chunk_id/);
});

test('AC-PHO-104: check-dist refuses surviving maps and chunks without the injected chunk id', () => {
  const healthy = checkDistProblems([
    { path: 'assets/index-Ab12Cd34.js', text: '//# chunkId=0197e6db-9a73-7b91-9e80-4e1b7158db5c' },
    { path: 'assets/vendor-1.js', text: '//# chunkId=0197e6db-9a73-0000-0000-000000000000' },
  ]);
  assert.deepEqual(healthy.problems, []);
  assert.equal(healthy.withChunkId, 2);

  const mapped = checkDistProblems([
    { path: 'assets/index.js', text: 'chunkId=x' },
    { path: 'assets/index.js.map', text: '{}' },
  ]);
  assert.equal(mapped.problems.length, 1);
  assert.match(mapped.problems[0], /never be served/);

  const unchunked = checkDistProblems([{ path: 'assets/index.js', text: 'no marker here' }]);
  assert.match(unchunked.problems.join('; '), /inject step did not run/);

  const empty = checkDistProblems([]);
  assert.match(empty.problems.join('; '), /no \.js files/);
});

test('AC-PHO-104: check-dist rejects a PARTLY injected dist — every chunk must carry chunkId= (REV-errors 2.2b)', () => {
  const partial = checkDistProblems([
    { path: 'assets/index-Ab12Cd34.js', text: '//# chunkId=0197e6db-9a73-7b91-9e80-4e1b7158db5c' },
    { path: 'assets/vendor-1.js', text: 'console.log("no marker here")' },
  ]);
  assert.equal(partial.problems.length, 1, 'a partly-injected dist must fail, not pass with problems: []');
  assert.match(partial.problems[0], /1 of 2 JS chunk/);
  assert.match(partial.problems[0], /chunkId=/);
});

test('AC-PHO-104: the drill query targets the release and asserts the ingestion stamp column', () => {
  const q = drillQuery('abc1234');
  assert.match(q, /\$exception_release/);
  assert.match(q, /properties\.release = 'abc1234'/);
  assert.match(q, /\$exception_list/);
});

test('AC-PHO-104: toDrillEvent parses the stored frames (lineno and chunk_id)', () => {
  const row = [
    'u1',
    'abc1234',
    'pmo-portal',
    [{ type: 'Error', value: 'fire-drill', stacktrace: { frames: [{ filename: '/assets/index.js', lineno: 1, chunk_id: 'c1' }, { filename: 'src/pages/Companies.tsx', lineno: 128 }] } }],
  ];
  const event = toDrillEvent(row);
  assert.equal(event.exceptionRelease, 'abc1234');
  assert.equal(event.frames.length, 2);
  assert.equal(event.frames[1].line_no, 128);
  assert.equal(judgeDrillEvent(event, 'abc1234').ok, true);
});

test('AC-PHO-104: the CLI skips verify clearly without a key (exit 0) and errors without --release when the key exists', () => {
  const skip = spawnSync('node', [DRILL, 'verify', '--release', 'abc1234'], {
    env: { ...process.env, POSTHOG_API_KEY: '', POSTHOG_PROJECT_ID: '' },
    encoding: 'utf8',
  });
  assert.equal(skip.status, 0);
  assert.match(skip.stdout, /verify skipped: POSTHOG_API_KEY missing/);

  const noRelease = spawnSync('node', [DRILL, 'verify', '--release', ''], {
    env: { ...process.env, POSTHOG_API_KEY: 'phx_placeholder' },
    encoding: 'utf8',
  });
  assert.equal(noRelease.status, 1);
  assert.match(noRelease.stderr, /pass --release/);

  const preflight = spawnSync('node', [DRILL, 'preflight'], { encoding: 'utf8' });
  assert.equal(preflight.status, 0);
  assert.match(preflight.stdout, /drill preflight/);
});

// prove.sh keeps going after a red step and lists every red at the end (one CI-sized round, not one per red).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const prove = path.join(path.dirname(fileURLToPath(import.meta.url)), 'prove.sh');

test('self-test: every red step is listed, a green one is not', () => {
  const r = spawnSync('bash', [prove, '--self-test'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /prove self-test: ok/);
});

test('the proof self-test exercises the agent-only scope and its fallback cases', () => {
  const r = spawnSync('bash', [prove, '--self-test'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /agent tooling scope: ok/);
});

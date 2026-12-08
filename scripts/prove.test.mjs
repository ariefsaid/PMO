// prove.sh runs the unit step on the test box for --box, on the Mac for a plain run (PROVE_UNIT tunes it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const prove = path.join(path.dirname(fileURLToPath(import.meta.url)), 'prove.sh');
const run = (arg, env = {}) => spawnSync('bash', [prove, arg], { encoding: 'utf8', env: { ...process.env, PROVE_UNIT: '', ...env } });

test('self-test covers the unit step placement', () => {
  const r = run('--self-test');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /prove self-test: ok/);
});

test('--plan says where the unit step runs', () => {
  assert.match(run('--plan').stdout, /unit step: local on a plain run .*, box on --box/);
  assert.match(run('--plan', { PROVE_UNIT: 'box' }).stdout, /unit step: skip on a plain run \(PROVE_UNIT=box\), box on --box/);
  assert.match(run('--plan', { PROVE_UNIT: 'local' }).stdout, /local on a plain run .*, skip on --box/);
});

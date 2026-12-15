import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('screenshot login validates the destination before opening the browser', async () => {
  const { checkLoginTarget } = await import('./lib/screenshot-target.mjs');
  checkLoginTarget(new URL('http://localhost:5173/projects'));
  checkLoginTarget(new URL('https://example.org/projects'));
  assert.throws(() => checkLoginTarget(new URL('http://example.org/login')), /HTTPS/);
  assert.throws(() => checkLoginTarget(new URL('https://example.org/login'), 'https://other.test/login'), /origin/);
  assert.throws(() => checkLoginTarget(new URL('https://example.org/login'), 'http://example.org/login'), /origin/);
});

// An isolated copy with fake commands. No remote, database, environment files or real deployment tools.
function fixture(t, env = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'release-tools-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'scripts'));
  copyFileSync(new URL('./ship-prod.sh', import.meta.url), join(cwd, 'scripts/ship-prod.sh'));
  function stub(name, body) {
    const path = join(cwd, name);
    writeFileSync(path, '#!/bin/bash\nset -eu\n' + body + '\n');
    chmodSync(path, 0o755);
  }
  stub('git', 'case "$1" in rev-parse) echo abc;; ls-tree) echo 001_demo.sql;; *) echo unexpected-git >&2; exit 9;; esac');
  stub('curl', 'echo unexpected-curl >&2; exit 9');
  stub('scripts/prod-read.sh', 'cat >/dev/null; echo "${HOSTED:-}"; exit "${READ_STATUS:-0}"');
  stub('scripts/with-db-lock.sh', 'exec "$@"');
  stub('docker', 'echo "migration ${APPLIED:-001|demo}"; echo "authenticated example()"');
  return (arg) => spawnSync('/bin/bash', ['scripts/ship-prod.sh', arg], {
    cwd, env: { PATH: cwd + ':/bin:/usr/bin', ...env }, encoding: 'utf8',
  });
}

test('shipping a tag requires owner approval before any remote call', (t) => {
  const result = fixture(t)('v1');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /OWNER_OK/);
  assert.doesNotMatch(result.stderr, /unexpected/);
});
test('sweep checks the local schema against the release', (t) => {
  const result = fixture(t, { APPLIED: '002|later', HOSTED: 'authenticated example()' })('--sweep-only');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /migration/);
});
test('sweep distinguishes zero grants from an unavailable read', (t) => {
  const result = fixture(t)('--sweep-only');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /production 0 grants, local 1/);
  assert.notEqual(fixture(t, { READ_STATUS: '2' })('--sweep-only').status, 0);
});
test('sweep reports hosted-only grants', (t) => {
  const result = fixture(t, { HOSTED: 'anon example()' })('--sweep-only');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /anon example\(\)/);
});

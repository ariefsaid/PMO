// The journey guard: ci-e2e.sh refuses unless the tip's tree has a counting stamp (git note) — local or on origin.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { covered, verdict } from './journey-stamp.mjs';

const CI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'ci-e2e.sh');
const A = 'e2e/AC-A.spec.ts', B = 'e2e/serial/AC-B.spec.ts';
const sh = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).trim();

// A clone whose origin has branch `feat` at one commit; returns { clone, sha, tree, origin }.
function fixture() {
  const d = mkdtempSync(path.join(tmpdir(), 'jstamp-')), origin = path.join(d, 'origin.git'), clone = path.join(d, 'clone');
  sh(d, 'init', '-q', '--bare', '-b', 'dev', origin);
  sh(d, 'clone', '-q', origin, clone);
  writeFileSync(path.join(clone, 'f'), '1');
  sh(clone, 'add', 'f'); sh(clone, 'commit', '-qm', 'one'); sh(clone, 'push', '-q', 'origin', 'HEAD:feat');
  return { clone, origin, sha: sh(clone, 'rev-parse', 'HEAD'), tree: sh(clone, 'rev-parse', 'HEAD^{tree}') };
}
const stamp = (fx, note, ref = 'e2e-journeys') => sh(fx.clone, 'notes', `--ref=${ref}`, 'add', '-f', '-m', JSON.stringify({ tree: fx.tree, host: 'local', date: 'x', ...note }), fx.sha);
// HEAD is moved off the tip so the guard cannot compute "affected" itself and must rely on a stamp.
const run = (fx, ...extra) => {
  writeFileSync(path.join(fx.clone, 'f'), '2'); sh(fx.clone, 'commit', '-qam', 'two');
  return spawnSync('bash', [CI, 'feat', ...extra], { cwd: fx.clone, encoding: 'utf8', env: { ...process.env, CI_E2E_LOCK_HELD: '1', CI_E2E_GUARD_ONLY: '1', CI_E2E_LOG: path.join(fx.clone, '..', 'log') } });
};

test('verdict: absent, partial, wrong tree, complete, empty-affected', () => {
  assert.match(verdict('t1', [], null), /no journey stamp/);
  assert.match(verdict('t1', [{ tree: 't1', affected: [A, B], passed: [A] }], null), new RegExp(`\\(1\\): ${B.replace('/', '\\/')}`));
  assert.match(verdict('t1', [{ tree: 't0', affected: [A], passed: [A] }], null), /no journey stamp/);
  assert.equal(verdict('t1', [{ tree: 't1', affected: [A, B], passed: [A, B] }], null), null);
  assert.equal(verdict('t1', [], []), null);
});

test('covered: lanes, fragments, narrowed runs', () => {
  const ser = (s) => s.includes('serial/');
  assert.deepEqual(covered([], [A, B]), [A, B]);
  assert.deepEqual(covered(['--project=chromium', A], [A, B], ser), [A]);
  assert.deepEqual(covered(['--project=serial', A], [A, B], ser), []);
  assert.deepEqual(covered(['AC-B'], [A, B]), [B]);
  assert.equal(covered(['--grep=x'], [A]), null);
});

test('ci-e2e.sh refuses without a counting stamp, passes with one (local or origin notes), honours the override', () => {
  let fx = fixture();
  let r = run(fx);
  assert.equal(r.status, 1); assert.match(r.stderr, /no journey stamp/);
  stamp(fx, { affected: [A, B], passed: [A] });
  r = spawnSync('bash', [CI, 'feat'], { cwd: fx.clone, encoding: 'utf8', env: { ...process.env, CI_E2E_LOCK_HELD: '1', CI_E2E_GUARD_ONLY: '1', CI_E2E_LOG: path.join(fx.clone, '..', 'log') } });
  assert.equal(r.status, 1); assert.match(r.stderr, new RegExp(B.replace('/', '\\/')));
  stamp(fx, { affected: [A, B], passed: [A, B] });
  const ok = () => spawnSync('bash', [CI, 'feat'], { cwd: fx.clone, encoding: 'utf8', env: { ...process.env, CI_E2E_LOCK_HELD: '1', CI_E2E_GUARD_ONLY: '1', CI_E2E_LOG: path.join(fx.clone, '..', 'log') } });
  assert.equal(ok().status, 0);

  // stamp on origin only (a cloud run pushed it)
  fx = fixture();
  stamp(fx, { affected: [A], passed: [A] });
  sh(fx.clone, 'push', '-q', 'origin', 'refs/notes/e2e-journeys');
  sh(fx.clone, 'update-ref', '-d', 'refs/notes/e2e-journeys');
  assert.equal(run(fx).status, 0);

  // the override passes and is logged
  fx = fixture();
  r = run(fx, '--no-local-journeys', 'owner said skip it');
  assert.equal(r.status, 0); assert.match(r.stderr, /overridden by owner: owner said skip it/);
});

test('mutation: remove the check from ci-e2e.sh and the no-stamp case must go green (proves the test binds to it)', () => {
  const src = readFileSync(CI, 'utf8'), mutant = src.replace(/node "\$SCRIPT_DIR\/journey-stamp.mjs" check "\$branch" \|\| exit 1/, ':');
  assert.notEqual(mutant, src, 'the check line moved; update this mutation');
  const file = path.join(path.dirname(CI), `.mutant-${process.pid}-ci-e2e.sh`);
  writeFileSync(file, mutant);
  try {
    const fx = fixture();
    const r = spawnSync('bash', [file, 'feat'], { cwd: fx.clone, encoding: 'utf8', env: { ...process.env, CI_E2E_LOCK_HELD: '1', CI_E2E_GUARD_ONLY: '1', CI_E2E_LOG: path.join(fx.clone, '..', 'log') } });
    assert.equal(r.status, 0);
  } finally { rmSync(file, { force: true }); }
});

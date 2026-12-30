/**
 * accept-work.test.mjs: what scripts/accept-work.sh does with a branch that is already in an open pull
 * request, and with a conflict in a generated baseline file (#3443).
 *
 * Run:  node --test scripts/accept-work.test.mjs
 *
 * Everything happens in a throwaway repository with a fake `gh`: no network, no real branch.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const COLOURS = 'scripts/colour-tokens-baseline.json';

/** A repository whose main holds two files with three hard-coded colours each, and their baseline. */
function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pmo-accept-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, 'repo');
  for (const d of ['repo/scripts', 'repo/pmo-portal/pages', 'repo/pmo-portal/src/lib', 'bin']) mkdirSync(join(dir, d), { recursive: true });
  for (const f of ['accept-work.sh', 'check-ux-evidence.mjs', 'check-ui-library.mjs', 'check-colour-tokens.mjs']) copyFileSync(join(here, f), join(repo, 'scripts', f));
  // Prints the open pull request branches a test lists in $FAKE_HEADS.
  writeFileSync(join(dir, 'bin/gh'), '#!/bin/sh\nprintf "%s\\n" $FAKE_HEADS\n', { mode: 0o755 });
  const env = { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, FAKE_HEADS: '', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (path, text) => writeFileSync(join(repo, path), text);
  /** Give each file this many hard-coded colours, and record the counts in the baseline. */
  const colours = (counts) => {
    for (const [name, n] of Object.entries(counts)) write(`pmo-portal/src/lib/${name}.ts`, `export const c = [${Array(n).fill('"#1a2b3c"').join(', ')}];\n`);
    write(COLOURS, `${JSON.stringify(Object.fromEntries(Object.entries(counts).map(([name, n]) => [`src/lib/${name}.ts`, n])), null, 2)}\n`);
  };
  const commit = (message) => { git('add', '.'); git('commit', '-qm', message); };
  git('init', '-q', '-b', 'main');
  for (const f of ['App.tsx', 'appRoutes.tsx', 'index.css']) write(`pmo-portal/${f}`, '');
  write('scripts/ui-library-baseline.json', '{}\n');
  colours({ a: 3, b: 3 });
  commit('base');
  const accept = (heads = '') => spawnSync('bash', ['scripts/accept-work.sh', 'feature'], { cwd: repo, env: { ...env, FAKE_HEADS: heads }, encoding: 'utf8' });
  const baseline = () => JSON.parse(readFileSync(join(repo, COLOURS), 'utf8'));
  /** The batch lowers a.ts to 2; the branch sets b.ts to `n`. The two baseline lines touch, so they conflict. */
  const conflict = (n) => {
    git('checkout', '-qb', 'feature'); colours({ a: 3, b: n }); commit('branch\n\nProof: true');
    git('checkout', '-q', 'main'); colours({ a: 2, b: 3 }); commit('batch');
    return git('rev-parse', 'HEAD');
  };
  return { repo, git, write, commit, accept, baseline, conflict };
}

const refusedAndUndone = (sb, before, r) => {
  assert.notEqual(r.status, 0, r.stdout);
  assert.equal(sb.git('rev-parse', 'HEAD'), before);
  assert.equal(existsSync(join(sb.repo, '.git/MERGE_HEAD')), false);
  assert.equal(sb.git('status', '--porcelain'), '');
};

test('a baseline conflict where every count fell is counted again and merged', (t) => {
  const sb = sandbox(t);
  sb.conflict(1);
  const r = sb.accept();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /counted again/);
  assert.deepEqual(sb.baseline(), { 'src/lib/a.ts': 2, 'src/lib/b.ts': 1 });
});

test('a baseline conflict where the branch raised a colour count is refused', (t) => {
  const sb = sandbox(t);
  const before = sb.conflict(4);
  const r = sb.accept();
  refusedAndUndone(sb, before, r);
  assert.match(r.stderr, /src\/lib\/b\.ts has 4 hard-coded colour value\(s\), baseline 3/);
  assert.match(r.stderr, /a count in a baseline file rose with feature/);
});

test('a branch already in another open pull request to dev is refused, and one that is not there is merged', (t) => {
  const sb = sandbox(t);
  sb.git('remote', 'add', 'origin', sb.repo);
  sb.git('branch', 'other-batch');
  sb.git('checkout', '-qb', 'feature'); sb.write('notes.md', 'x'); sb.commit('docs\n\nProof: true');
  sb.git('branch', 'taken-batch');
  sb.git('checkout', '-q', 'main');
  const before = sb.git('rev-parse', 'HEAD');
  const r = sb.accept('other-batch taken-batch');
  refusedAndUndone(sb, before, r);
  assert.match(r.stderr, /already in the open pull request branch taken-batch/);
  assert.equal(sb.accept('other-batch').status, 0);
});

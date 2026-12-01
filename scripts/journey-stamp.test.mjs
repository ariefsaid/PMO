// The journey guard: ci-e2e.sh refuses unless the tip's tree has a counting stamp (git note) — local or on origin.
// Every case runs the real scripts inside a temp clone (the guard only ever looks at its own repo); each fix has a
// mutant (the shipped source with that fix removed) that the same assertion must catch.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { countable, passedSpecs, verdict } from './journey-stamp.mjs';

const SCRIPTS = path.dirname(fileURLToPath(import.meta.url));
const A = 'e2e/AC-A.spec.ts', B = 'e2e/serial/AC-B.spec.ts';
const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const sh = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: ENV }).trim();
const mutate = (name, from, to) => { // a mutant copy of a shipped script, source must contain `from`
  const src = readFileSync(path.join(SCRIPTS, name), 'utf8');
  assert.ok(src.includes(from), `mutation anchor moved in ${name}: ${from}`);
  return src.replace(from, to);
};

// A clone holding the shipped guard scripts + a stub affected-e2e that lists `specs`; the branch `feat` is pushed.
function fixture({ specs = [A, B], mutants = {} } = {}) {
  const d = mkdtempSync(path.join(tmpdir(), 'jstamp-')), origin = path.join(d, 'origin.git'), clone = path.join(d, 'clone');
  sh(d, 'init', '-q', '--bare', '-b', 'dev', origin); sh(d, 'clone', '-q', origin, clone);
  mkdirSync(path.join(clone, 'scripts'));
  for (const f of ['ci-e2e.sh', 'journey-stamp.mjs']) writeFileSync(path.join(clone, 'scripts', f), mutants[f] ?? readFileSync(path.join(SCRIPTS, f), 'utf8'));
  writeFileSync(path.join(clone, 'scripts/affected-e2e.mjs'), `console.log(${JSON.stringify(specs.join('\n') + '\nSelected x.')});\n`);
  sh(clone, 'add', '.'); sh(clone, 'commit', '-qm', 'base'); sh(clone, 'push', '-q', 'origin', 'HEAD:dev'); sh(clone, 'push', '-q', 'origin', 'HEAD:feat');
  sh(clone, 'fetch', '-q', 'origin');
  return { clone, d, tree: sh(clone, 'rev-parse', 'HEAD^{tree}') };
}
const report = (dir, tests) => { // tests: { 'AC-A.spec.ts': 'expected' | 'skipped' | ... }
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, '1.json'), JSON.stringify({ suites: Object.entries(tests).map(([file, status]) => ({ file, specs: [{ file, tests: [{ status }] }] })) }));
  return dir;
};
const write = (fx, env = {}) => spawnSync('node', [path.join(fx.clone, 'scripts/journey-stamp.mjs'), 'write'],
  { cwd: fx.clone, encoding: 'utf8', env: { ...process.env, E2E_JOURNEY_START_TREE: fx.tree, E2E_JOURNEY_ARGS_OK: '1', E2E_JOURNEY_RESET: '0', E2E_JOURNEY_JSON_DIR: report(path.join(fx.d, 'rep'), { 'AC-A.spec.ts': 'expected', 'serial/AC-B.spec.ts': 'expected' }), ...env } });
const noted = (fx) => { try { return JSON.parse(sh(fx.clone, 'notes', `--ref=e2e-journeys/${fx.tree}`, 'show', fx.tree)); } catch { return null; } };
// the branch tip is `feat`; HEAD is moved off it unless asked, so the guard cannot compute "affected" itself
const guard = (fx, { cwd = fx.clone, args = [], env = {}, atTip = false } = {}) => {
  if (!atTip) { writeFileSync(path.join(fx.clone, 'f'), String(Math.random())); sh(fx.clone, 'add', 'f'); sh(fx.clone, 'commit', '-qm', 'two'); }
  const r = spawnSync('bash', [path.join(fx.clone, 'scripts/ci-e2e.sh'), 'feat', ...args], { cwd, encoding: 'utf8',
    env: { ...process.env, CI_E2E_LOCK_HELD: '1', CI_E2E_GUARD_ONLY: '1', CI_E2E_LOG: path.join(fx.d, 'log'), ...env } });
  if (process.env.DBG) console.log('GUARD', r.status, r.stdout, r.stderr);
  return r;
};

test('verdict: absent, partial, wrong tree, malformed note, complete, empty-affected, passes union across notes', () => {
  assert.match(verdict('t1', [], null), /no journey stamp/);
  assert.match(verdict('t1', [{ tree: 't1', affected: [A, B], passed: [A] }], null), /\(1\): e2e\/serial\/AC-B/);
  assert.match(verdict('t1', [{ tree: 't0', affected: [A], passed: [A] }], null), /no journey stamp/);
  assert.match(verdict('t1', [null, { tree: 't1' }], null), /no journey stamp/); // L1: no throw
  assert.equal(verdict('t1', [{ tree: 't1', affected: [A, B], passed: [A] }, { tree: 't1', affected: [A, B], passed: [B] }], null), null);
  assert.equal(verdict('t1', [], []), null);
});

test('M1 countable: only a plain run counts; M3 passedSpecs: a skipped or failed test fails its file', () => {
  assert.ok(countable([])); assert.ok(countable(['--project=serial', '--workers=1', '--output=/x', 'AC-B', '--pass-with-no-tests']));
  for (const bad of ['--only-changed=origin/dev', '--grep=x', '--grep-invert=x', '--test-list=f', '-c', '--config=x.ts', '--ui', '--shard=1/2', '--list', '--last-failed', '--reporter=dot', '--project=consent', 'e2e/AC-A.spec.ts:12', 'AC-A:3:5']) assert.equal(countable([bad]), false, bad);
  const suite = (file, ...statuses) => ({ suites: [{ file, specs: [{ file, tests: statuses.map((status) => ({ status })) }] }] });
  assert.deepEqual(passedSpecs([suite('AC-A.spec.ts', 'expected', 'expected'), suite('AC-C.spec.ts', 'expected', 'skipped'), suite('AC-D.spec.ts', 'unexpected'), suite('AC-E.spec.ts')]), [A]);
});

test('ci-e2e.sh: refuses without a counting stamp, passes with one (local or origin), the override works and logs', () => {
  let fx = fixture();
  let r = guard(fx);
  assert.equal(r.status, 1); assert.match(r.stderr, /no journey stamp.*Only bypass: --no-local-journeys/);
  sh(fx.clone, 'reset', '-q', '--hard', 'origin/feat'); // back to the tip, where the run is stamped
  assert.equal(write(fx, { E2E_JOURNEY_JSON_DIR: report(path.join(fx.d, 'p'), { 'AC-A.spec.ts': 'expected' }) }).status, 0);
  r = guard(fx, { atTip: true }); assert.equal(r.status, 1); assert.match(r.stderr, /\(1\): e2e\/serial\/AC-B/); // partial does not count
  write(fx); // passes accumulate on the same tree
  assert.deepEqual(noted(fx).passed, [A, B]);
  assert.equal(guard(fx, { atTip: true }).status, 0);

  fx = fixture(); // a stamp pushed from the cloud, nothing local
  write(fx); sh(fx.clone, 'push', '-q', 'origin', `refs/notes/e2e-journeys/${fx.tree}`);
  sh(fx.clone, 'update-ref', '-d', `refs/notes/e2e-journeys/${fx.tree}`);
  assert.equal(guard(fx).status, 0);

  fx = fixture(); // the stamp is for the exact tree: a different tip tree gets none
  write(fx); writeFileSync(path.join(fx.clone, 'g'), 'x'); sh(fx.clone, 'add', 'g'); sh(fx.clone, 'commit', '-qm', 'g'); sh(fx.clone, 'push', '-q', 'origin', 'HEAD:feat');
  assert.equal(guard(fx, { atTip: true }).status, 1);

  fx = fixture();
  r = guard(fx, { args: ['--no-local-journeys', 'owner said skip it'] });
  assert.equal(r.status, 0); assert.match(r.stderr, /overridden by owner: owner said skip it/);
  assert.match(readFileSync(path.join(fx.d, 'log.journey-overrides'), 'utf8'), /owner said skip it/);
  guard(fx, { args: ['--no-local-journeys', 'dry', '--dry-run'] });
  assert.doesNotMatch(readFileSync(path.join(fx.d, 'log.journey-overrides'), 'utf8'), /\tdry\n/); // L3
});

test('no affected specs and a checkout at the tip passes without a stamp', () => {
  const fx = fixture({ specs: [] });
  assert.equal(guard(fx, { atTip: true }).status, 0);
});

test('mutation: remove the check line from ci-e2e.sh and the no-stamp case goes green', () => {
  const fx = fixture({ mutants: { 'ci-e2e.sh': mutate('ci-e2e.sh', 'node "$SCRIPT_DIR/journey-stamp.mjs" check "$branch" || exit 1', ':') } });
  assert.equal(guard(fx).status, 0);
});

test('H1: no environment variable can stand in for the affected list (mutant: the old seam back)', () => {
  const env = { E2E_JOURNEY_AFFECTED: '' };
  assert.equal(guard(fixture(), { atTip: true, env }).status, 1);
  const seam = 'function affected() {\n  if (process.env.E2E_JOURNEY_AFFECTED !== undefined) return process.env.E2E_JOURNEY_AFFECTED.split("\\n").filter(Boolean);';
  const fx = fixture({ mutants: { 'journey-stamp.mjs': mutate('journey-stamp.mjs', 'function affected() {', seam) } });
  assert.equal(guard(fx, { atTip: true, env }).status, 0);
});

test('H2: git runs in the script\'s repo, not the caller\'s cwd (mutant: cwd follows the caller)', () => {
  const other = mkdtempSync(path.join(tmpdir(), 'jother-')); sh(other, 'init', '-q');
  const fx = fixture(); write(fx);
  assert.equal(guard(fx, { cwd: other }).status, 0);
  const fx2 = fixture({ mutants: { 'journey-stamp.mjs': mutate('journey-stamp.mjs', 'encoding: \'utf8\', cwd: root });\nconst out', 'encoding: \'utf8\' });\nconst out') } });
  write(fx2);
  assert.equal(guard(fx2, { cwd: other }).status, 1);
});

test('M4: the tree must be the one the run started on and still clean (mutant: no comparison)', () => {
  const fx = fixture();
  assert.match(write(fx, { E2E_JOURNEY_START_TREE: 'deadbeef' }).stdout, /code changed during the run/); assert.equal(noted(fx), null);
  assert.match(write(fx, { E2E_JOURNEY_START_TREE: '' }).stdout, /no start-of-run tree/); assert.equal(noted(fx), null);
  writeFileSync(path.join(fx.clone, 'scripts/ci-e2e.sh'), '# edited during the run\n', { flag: 'a' });
  assert.match(write(fx).stdout, /code changed during the run/);
  const fx2 = fixture({ mutants: { 'journey-stamp.mjs': mutate('journey-stamp.mjs', 'if (start !== treeNow || dirty)', 'if (false)') } });
  write(fx2, { E2E_JOURNEY_START_TREE: 'deadbeef' }); assert.notEqual(noted(fx2), null);
});

test('M6: a branch that changes supabase/ stamps only when the run reset the database (mutant: no check)', () => {
  const change = (fx) => { mkdirSync(path.join(fx.clone, 'supabase')); writeFileSync(path.join(fx.clone, 'supabase/m.sql'), 'x'); sh(fx.clone, 'add', '.'); sh(fx.clone, 'commit', '-qm', 'mig'); fx.tree = sh(fx.clone, 'rev-parse', 'HEAD^{tree}'); };
  const fx = fixture(); change(fx);
  assert.match(write(fx).stdout, /did not reset/); assert.equal(noted(fx), null);
  write(fx, { E2E_JOURNEY_RESET: '1' }); assert.notEqual(noted(fx), null);
  const fx2 = fixture({ mutants: { 'journey-stamp.mjs': mutate('journey-stamp.mjs', "&& process.env.E2E_JOURNEY_RESET !== '1'", '&& false') } });
  change(fx2); write(fx2); assert.notEqual(noted(fx2), null);
});

test('M1: write refuses a run whose flags were not countable (mutant: no check)', () => {
  const fx = fixture();
  assert.match(write(fx, { E2E_JOURNEY_ARGS_OK: '0' }).stdout, /narrowed/); assert.equal(noted(fx), null);
  const fx2 = fixture({ mutants: { 'journey-stamp.mjs': mutate('journey-stamp.mjs', "process.env.E2E_JOURNEY_ARGS_OK !== '1'", 'false') } });
  write(fx2, { E2E_JOURNEY_ARGS_OK: '0' }); assert.notEqual(noted(fx2), null);
});

test('M3: a skipped spec is not stamped as passed (mutant: skipped counts)', () => {
  const dir = (fx) => report(path.join(fx.d, 's'), { 'AC-A.spec.ts': 'expected', 'serial/AC-B.spec.ts': 'skipped' });
  const fx = fixture(); write(fx, { E2E_JOURNEY_JSON_DIR: dir(fx) });
  assert.deepEqual(noted(fx).passed, [A]);
  const fx2 = fixture({ mutants: { 'journey-stamp.mjs': mutate('journey-stamp.mjs', "t.status === 'expected'", "t.status !== 'unexpected'") } });
  write(fx2, { E2E_JOURNEY_JSON_DIR: dir(fx2) });
  assert.deepEqual(noted(fx2).passed, [A, B]);
});

test('M5: one notes ref per tree', () => {
  const fx = fixture(); write(fx);
  assert.match(sh(fx.clone, 'for-each-ref', '--format=%(refname)', 'refs/notes'), new RegExp(`^refs/notes/e2e-journeys/${fx.tree}$`));
});

test('N1: a file:line argument never counts (mutant: the line check removed)', async () => {
  assert.equal(countable(['e2e/AC-A.spec.ts:12']), false);
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'jmut-')), 'mutant.mjs');
  writeFileSync(file, mutate('journey-stamp.mjs', ": !/:\\d+(:\\d+)?$/.test(a));", ': true);'));
  const mutant = await import(file);
  assert.equal(mutant.countable(['e2e/AC-A.spec.ts:12']), true);
});

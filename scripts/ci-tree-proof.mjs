#!/usr/bin/env node
// Has this exact tree already passed a CI lane? (#3252)
//
// A green CI run records, per lane it ran in FULL, a tiny artifact `tree-proof-<tree>-<lane>`
// (pgTAP: one per shard, `-pgtap-<k>of<n>`). A later run of the IDENTICAL tree (the push to dev after
// its PR, the push to main after the release PR) looks those up and skips the lanes already proven.
// Same tree + same workflow file = the same tests on the same code; a lane a PR narrowed (affected
// unit tests, pgTAP or Deno scoped out) never records a proof, so the push still runs it.
//
//   node scripts/ci-tree-proof.mjs lookup --tree <sha> --lanes unit,checks,script-proofs,deno,pgtap
//        [--exclude-run <id>]
//        → {"unit":{"runId":1,"url":"…","event":"push"}, …} (found lanes only)
//
// Only push and workflow_dispatch runs vouch: they run the workflow of the commit they test. A proof
// counts only from such a run whose commit is HEAD or a parent of HEAD (the dev head for the release
// PR's merge ref and for the push to main, the integration-branch head for a dispatch) and whose
// commit's own tree is the tree asked about, which covers ci.yml itself. A pull_request run executes
// its merge ref's workflow, whose base nothing afterwards can confirm, so it never vouches.
// --exclude-run keeps a re-run of this run from trusting its own earlier attempt.
//   node scripts/ci-tree-proof.mjs dev-push --before <sha> --tree <sha>
//        → {"mode":"full"|"narrowed"|"tested","reason":"…"}: what a push to dev still has to run (#3252).
//        "tested" trusts a green pull_request run of the merged PR head on this very tree. It says only
//        "do not repeat the narrowed run"; it proves no lane. The daily full run (scripts/ci-daily.sh)
//        is what makes that safe, so without a recent one the answer is "full". So is any API error.
//   node scripts/ci-tree-proof.mjs --self-test
//
// env: GITHUB_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_API_URL. Any API error means "no proof":
// the lane runs. Only runs of this repository's own ci.yml count (never a fork's).
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const PGTAP_SHARDS = 3;
export const LANES = ['unit', 'checks', 'script-proofs', 'deno', 'pgtap'];
const TREE = /^[0-9a-f]{40}$/;

export function artifactNames(tree, lane) {
  if (!TREE.test(tree)) throw new Error('tree must be a 40-hex git tree id');
  if (!LANES.includes(lane)) throw new Error(`unknown lane ${lane}`);
  if (lane === 'pgtap') return Array.from({ length: PGTAP_SHARDS }, (_, i) => `tree-proof-${tree}-pgtap-${i + 1}of${PGTAP_SHARDS}`);
  return [`tree-proof-${tree}-${lane}`];
}

// Is this run one we trust to vouch for `tree`? heads: commit → its tree, for HEAD and HEAD's parents.
// This repository's own ci.yml, run on HEAD or one of its parents, and not this run's earlier attempt.
function ownRunOfThisHistory(run, { repo, heads, excludeRun }) {
  if (!run || run.id === excludeRun) return false;
  if (run.path !== '.github/workflows/ci.yml' || run.repository?.full_name !== repo || run.head_repository?.full_name !== repo) return false;
  return Boolean(heads && heads.has(run.head_sha));
}

export function trusted(run, { repo, heads, tree, excludeRun }) {
  if (!ownRunOfThisHistory(run, { repo, heads, excludeRun })) return false;
  if (run.event !== 'push' && run.event !== 'workflow_dispatch') return false;
  // The run tested its head commit, so that commit's tree must be this tree.
  return heads.get(run.head_sha) === tree;
}

// artifactsByName: name → artifact[] (GitHub list-artifacts shape); runs: id → run.
// A lane is proven when every one of its artifact names exists, unexpired, in ONE trusted run.
export function decide(tree, lanes, artifactsByName, runs, { repo, heads, excludeRun } = {}) {
  const out = {};
  for (const lane of lanes) {
    const names = artifactNames(tree, lane);
    const runIdSets = names.map(
      (n) => new Set((artifactsByName[n] ?? []).filter((a) => !a.expired && a.workflow_run?.id).map((a) => a.workflow_run.id)),
    );
    const common = [...runIdSets[0]].filter((id) => runIdSets.every((s) => s.has(id)));
    const id = common.sort((a, b) => b - a).find((rid) => trusted(runs[rid], { repo, heads, tree, excludeRun }));
    if (id) out[lane] = { runId: id, url: runs[id].html_url, event: runs[id].event };
  }
  return out;
}

export const DAILY_PREFIX = 'ci/dev-daily-';
export const DAILY_MAX_AGE_HOURS = 36;
// What the module graph and the PR's selection cannot vouch for: the workflow, the packages, the test setup.
const RUN_ALL = [/^\.github\/workflows\/ci\.yml$/, /(^|\/)package(-lock)?\.json$/, /^pmo-portal\/(vite|vitest|playwright)[^/]*\.config\.[cm]?[jt]s$/, /^pmo-portal\/test\/setup\.ts$/, /^scripts\/ci-(test-scope|tree-proof)\.mjs$/];

/** paths: changed since the previous dev head (null = unknown). dailyRuns: dispatched ci.yml runs. prRuns: runs that named this tree. */
export function devPushMode({ paths, dailyRuns = [], prRuns = [], repo, heads, now }) {
  if (!paths) return { mode: 'full', reason: 'Everything runs: the previous dev head is unknown.' };
  const config = paths.find((p) => RUN_ALL.some((re) => re.test(p)));
  if (config) return { mode: 'full', reason: `Everything runs: ${config} changed.` };
  const daily = dailyRuns.find((run) => run.head_branch?.startsWith(DAILY_PREFIX) && run.status === 'completed'
    && ['success', 'failure'].includes(run.conclusion) && now - Date.parse(run.updated_at) <= DAILY_MAX_AGE_HOURS * 3_600_000);
  if (!daily) return { mode: 'full', reason: `Everything runs: no daily full run ended in the last ${DAILY_MAX_AGE_HOURS} hours (scripts/ci-daily.sh).` };
  const pr = prRuns.find((run) => ownRunOfThisHistory(run, { repo, heads }) && run.event === 'pull_request' && run.status === 'completed' && run.conclusion === 'success');
  if (pr) return { mode: 'tested', reason: `Nothing runs again: this tree passed in ${pr.html_url}. Last daily full run: ${daily.html_url}.` };
  return { mode: 'narrowed', reason: `The tests that this merge can affect run: no green pull request run of this exact tree. Last daily full run: ${daily.html_url}.` };
}

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
// HEAD and its parents, each with its own tree.
const headsOfHistory = () => new Map(git('rev-list', '--parents', '-n1', 'HEAD').split(/\s+/).map((c) => [c, git('rev-parse', `${c}^{tree}`)]));

async function devPush(argv) {
  const get = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  const [before, tree] = [get('--before'), get('--tree')];
  const repo = process.env.GITHUB_REPOSITORY;
  try {
    if (!TREE.test(tree)) throw new Error('tree must be a 40-hex git tree id');
    let paths = null;
    if (TREE.test(before ?? '') && !/^0+$/.test(before)) {
      git('merge-base', '--is-ancestor', before, 'HEAD'); // throws after a forced push: everything runs
      paths = git('diff', '--name-only', '--no-renames', before, 'HEAD').split('\n').filter(Boolean);
    }
    const { workflow_runs: dailyRuns = [] } = await gh(`/repos/${repo}/actions/workflows/ci.yml/runs?event=workflow_dispatch&status=completed&per_page=50`);
    const { artifacts = [] } = await gh(`/repos/${repo}/actions/artifacts?name=pr-tree-${tree}&per_page=30`);
    const ids = [...new Set(artifacts.filter((a) => !a.expired && a.workflow_run?.id).map((a) => a.workflow_run.id))];
    const prRuns = await Promise.all(ids.map((id) => gh(`/repos/${repo}/actions/runs/${id}`)));
    console.log(JSON.stringify(devPushMode({ paths, dailyRuns, prRuns, repo, heads: headsOfHistory(), now: Date.now() })));
  } catch (e) {
    console.log(JSON.stringify({ mode: 'full', reason: `Everything runs: ${String(e.message).split('\n')[0]}` }));
  }
}

async function gh(pathname) {
  const base = process.env.GITHUB_API_URL || 'https://api.github.com';
  const res = await fetch(`${base}${pathname}`, {
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${pathname.split('?')[0]}`);
  return res.json();
}

async function lookup(argv) {
  const get = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  const tree = get('--tree');
  const lanes = (get('--lanes') ?? '').split(',').filter(Boolean);
  const excludeRun = get('--exclude-run') ? Number(get('--exclude-run')) : undefined;
  const repo = process.env.GITHUB_REPOSITORY;
  lanes.forEach((l) => artifactNames(tree, l)); // validate before any network call
  const heads = headsOfHistory();
  try {
    const artifactsByName = {};
    const runs = {};
    for (const lane of lanes) {
      for (const name of artifactNames(tree, lane)) {
        const { artifacts = [] } = await gh(`/repos/${repo}/actions/artifacts?name=${encodeURIComponent(name)}&per_page=30`);
        artifactsByName[name] = artifacts;
        for (const a of artifacts) {
          const id = a.workflow_run?.id;
          if (id && !(id in runs)) runs[id] = await gh(`/repos/${repo}/actions/runs/${id}`).catch(() => null);
        }
      }
    }
    console.log(JSON.stringify(decide(tree, lanes, artifactsByName, runs, { repo, heads, excludeRun })));
  } catch (e) {
    console.error(`::warning title=No tree proof lookup::${e.message}; every lane runs`);
    console.log('{}');
  }
}

async function selfTest() {
  const { test } = await import('node:test');
  const assert = (await import('node:assert/strict')).default;
  const tree = 'a'.repeat(40);
  const repo = 'o/r';
  const PARENT = 'c'.repeat(40);
  // HEAD's parents in these tests: PARENT, whose tree is `tree`.
  const heads = new Map([[PARENT, tree], ['d'.repeat(40), 'e'.repeat(40)]]);
  const run = (id, extra = {}) => ({
    id, path: '.github/workflows/ci.yml', event: 'push', html_url: `u/${id}`, head_sha: PARENT,
    repository: { full_name: repo }, head_repository: { full_name: repo }, ...extra,
  });
  const art = (id, extra = {}) => ({ expired: false, workflow_run: { id }, ...extra });
  const origDecide = decide;
  // Every case below runs with these heads unless it says otherwise.
  const decideH = (t, l, a, r, o = {}) => origDecide(t, l, a, r, { heads, ...o });

  test('a lane proven by a trusted run is reused and names that run', () => {
    const got = decideH(tree, ['unit'], { [`tree-proof-${tree}-unit`]: [art(7)] }, { 7: run(7) }, { repo });
    assert.deepEqual(got, { unit: { runId: 7, url: 'u/7', event: 'push' } });
  });
  test('no artifact, an expired one, or another tree: the lane runs', () => {
    assert.deepEqual(decideH(tree, ['unit'], {}, {}, { repo }), {});
    assert.deepEqual(decideH(tree, ['unit'], { [`tree-proof-${tree}-unit`]: [art(7, { expired: true })] }, { 7: run(7) }, { repo }), {});
    assert.deepEqual(decideH(tree, ['unit'], { [`tree-proof-${'b'.repeat(40)}-unit`]: [art(7)] }, { 7: run(7) }, { repo }), {});
  });
  test('a fork, another workflow or another repository is never trusted', () => {
    const a = { [`tree-proof-${tree}-checks`]: [art(7)] };
    assert.deepEqual(decideH(tree, ['checks'], a, { 7: run(7, { head_repository: { full_name: 'fork/r' } }) }, { repo }), {});
    assert.deepEqual(decideH(tree, ['checks'], a, { 7: run(7, { path: '.github/workflows/other.yml' }) }, { repo }), {});
    assert.deepEqual(decideH(tree, ['checks'], a, { 7: run(7, { repository: { full_name: 'x/y' } }) }, { repo }), {});
    assert.deepEqual(decideH(tree, ['checks'], a, { 7: null }, { repo }), {});
  });
  test('only push and dispatch runs vouch; a pull_request run never does', () => {
    const a = { [`tree-proof-${tree}-deno`]: [art(7), art(9)] };
    assert.equal(decideH(tree, ['deno'], a, { 7: run(7, { event: 'workflow_dispatch' }), 9: run(9) }, { repo }).deno.runId, 9, 'newest trusted run wins');
    assert.equal(decideH(tree, ['deno'], a, { 7: run(7, { event: 'workflow_dispatch' }) }, { repo }).deno.runId, 7);
    for (const event of ['pull_request', 'pull_request_target', 'workflow_run', 'schedule', undefined]) {
      assert.deepEqual(decideH(tree, ['deno'], a, { 7: run(7, { event }), 9: run(9, { event }) }, { repo }), {}, `${event} must not vouch`);
    }
  });
  test('pgTAP needs every shard proven by the SAME run', () => {
    const names = artifactNames(tree, 'pgtap');
    assert.equal(names.length, PGTAP_SHARDS);
    const all = Object.fromEntries(names.map((n) => [n, [art(7)]]));
    assert.equal(decideH(tree, ['pgtap'], all, { 7: run(7) }, { repo }).pgtap.runId, 7);
    const mixed = { ...all, [names[2]]: [art(8)] };
    assert.deepEqual(decideH(tree, ['pgtap'], mixed, { 7: run(7), 8: run(8) }, { repo }), {});
    const missing = Object.fromEntries(names.slice(0, 2).map((n) => [n, [art(7)]]));
    assert.deepEqual(decideH(tree, ['pgtap'], missing, { 7: run(7) }, { repo }), {});
  });
  test('#3252 H1: a run on another branch never vouches, whatever tree it names', () => {
    const a = { [`tree-proof-${tree}-unit`]: [art(7)] };
    // Same repo, same ci.yml path, same tree name, but its commit is not HEAD or a parent of HEAD.
    assert.deepEqual(decideH(tree, ['unit'], a, { 7: run(7, { head_sha: 'f'.repeat(40) }) }, { repo }), {});
    assert.deepEqual(decideH(tree, ['unit'], a, { 7: run(7, { head_sha: 'f'.repeat(40), event: 'workflow_dispatch' }) }, { repo }), {});
    assert.deepEqual(decideH(tree, ['unit'], a, { 7: run(7, { head_sha: undefined }) }, { repo }), {});
    assert.deepEqual(origDecide(tree, ['unit'], a, { 7: run(7) }, { repo }), {}, 'no heads given: nothing is trusted');
  });
  test('#3252 H1: a push or dispatch run must have tested this very tree', () => {
    const a = { [`tree-proof-${tree}-deno`]: [art(7)] };
    const other = 'd'.repeat(40); // a parent of HEAD whose tree is not `tree`
    assert.deepEqual(decideH(tree, ['deno'], a, { 7: run(7, { head_sha: other }) }, { repo }), {});
    assert.deepEqual(decideH(tree, ['deno'], a, { 7: run(7, { head_sha: other, event: 'workflow_dispatch' }) }, { repo }), {});
    // The tree check also covers ci.yml: a parent's run with another workflow file has another tree.
    assert.equal(decideH(tree, ['deno'], a, { 7: run(7) }, { repo }).deno.runId, 7);
  });
  test('#3252 L4: a re-run never trusts its own earlier attempt', () => {
    const a = { [`tree-proof-${tree}-unit`]: [art(7)] };
    assert.deepEqual(decideH(tree, ['unit'], a, { 7: run(7) }, { repo, excludeRun: 7 }), {});
    assert.equal(decideH(tree, ['unit'], a, { 7: run(7) }, { repo, excludeRun: 8 }).unit.runId, 7);
  });
  const now = Date.parse('2026-12-30T12:00:00Z');
  const dailyRun = (extra = {}) => ({ head_branch: `${DAILY_PREFIX}2026-12-30`, status: 'completed', conclusion: 'success', updated_at: '2026-12-30T02:00:00Z', html_url: 'u/daily', ...extra });
  const prRun = (extra = {}) => run(9, { event: 'pull_request', status: 'completed', conclusion: 'success', ...extra });
  const mode = (o = {}) => devPushMode({ paths: ['pmo-portal/src/a.ts'], dailyRuns: [dailyRun()], prRuns: [prRun()], repo, heads, now, ...o }).mode;
  test('push to dev: a green PR run of this tree and a recent daily run: nothing repeats', () => {
    assert.equal(mode(), 'tested');
    assert.equal(mode({ dailyRuns: [dailyRun({ conclusion: 'failure' })] }), 'tested', 'a red daily run still ran everything');
  });
  test('push to dev: no green PR run of this tree on a merged head: the affected tests run', () => {
    for (const bad of [{ conclusion: 'failure' }, { status: 'in_progress', conclusion: null }, { event: 'push' }, { head_sha: 'f'.repeat(40) }, { head_repository: { full_name: 'fork/r' } }, { path: '.github/workflows/other.yml' }]) {
      assert.equal(mode({ prRuns: [prRun(bad)] }), 'narrowed', JSON.stringify(bad));
    }
    assert.equal(mode({ prRuns: [] }), 'narrowed');
  });
  test('push to dev: no recent daily run, or a change the selection cannot see: everything runs', () => {
    for (const dailyRuns of [[], [dailyRun({ updated_at: '2026-12-28T23:59:00Z' })], [dailyRun({ conclusion: 'cancelled' })], [dailyRun({ head_branch: 'batch/x' })]]) assert.equal(mode({ dailyRuns }), 'full');
    for (const p of ['.github/workflows/ci.yml', 'pmo-portal/package-lock.json', 'pmo-portal/vite.config.ts', 'pmo-portal/playwright.config.ts', 'pmo-portal/test/setup.ts', 'scripts/ci-tree-proof.mjs']) assert.equal(mode({ paths: [p] }), 'full', p);
    assert.equal(mode({ paths: null }), 'full');
  });
  test('bad tree ids and lane names are refused', () => {
    assert.throws(() => artifactNames('HEAD', 'unit'), /tree/);
    assert.throws(() => artifactNames(tree, 'browser'), /unknown lane/);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) await selfTest();
  else if (process.argv[2] === 'lookup') await lookup(process.argv.slice(3));
  else if (process.argv[2] === 'dev-push') await devPush(process.argv.slice(3));
  else {
    console.error('usage: ci-tree-proof.mjs dev-push --before <sha> --tree <sha> | lookup --tree <sha> --lanes a,b [--exclude-run id] | --self-test');
    process.exit(2);
  }
}

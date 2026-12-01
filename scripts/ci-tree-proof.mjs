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
//        [--source-event pull_request] [--exclude-run <id>]
//        → {"unit":{"runId":1,"url":"…","event":"push"}, …} (found lanes only)
//
// A proof only counts from a run whose commit is HEAD or a parent of HEAD (the PR head for a merge
// commit, the dev head for the release PR's merge ref, the integration-branch head for a dispatch),
// and, for a push or dispatch run, whose commit's own tree is the tree asked about. A run on some
// other branch can name any tree it likes; it never vouches for this one. --exclude-run keeps a
// re-run of this run from trusting its own earlier attempt.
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
export function trusted(run, { repo, sourceEvent, heads, tree, excludeRun }) {
  if (!run || run.id === excludeRun) return false;
  if (run.path !== '.github/workflows/ci.yml' || run.repository?.full_name !== repo || run.head_repository?.full_name !== repo) return false;
  if (sourceEvent && run.event !== sourceEvent) return false;
  // Bound to this commit's history: the vouching run tested HEAD or one of its parents.
  if (!heads || !heads.has(run.head_sha)) return false;
  // A pull_request run tests its merge ref, whose tree differs from the head's; any other run tested
  // its head commit, so that commit's tree must be this tree.
  return run.event === 'pull_request' || heads.get(run.head_sha) === tree;
}

// artifactsByName: name → artifact[] (GitHub list-artifacts shape); runs: id → run.
// A lane is proven when every one of its artifact names exists, unexpired, in ONE trusted run.
export function decide(tree, lanes, artifactsByName, runs, { repo, sourceEvent, heads, excludeRun } = {}) {
  const out = {};
  for (const lane of lanes) {
    const names = artifactNames(tree, lane);
    const runIdSets = names.map(
      (n) => new Set((artifactsByName[n] ?? []).filter((a) => !a.expired && a.workflow_run?.id).map((a) => a.workflow_run.id)),
    );
    const common = [...runIdSets[0]].filter((id) => runIdSets.every((s) => s.has(id)));
    const id = common.sort((a, b) => b - a).find((rid) => trusted(runs[rid], { repo, sourceEvent, heads, tree, excludeRun }));
    if (id) out[lane] = { runId: id, url: runs[id].html_url, event: runs[id].event };
  }
  return out;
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
  const sourceEvent = get('--source-event');
  const excludeRun = get('--exclude-run') ? Number(get('--exclude-run')) : undefined;
  const repo = process.env.GITHUB_REPOSITORY;
  lanes.forEach((l) => artifactNames(tree, l)); // validate before any network call
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
  // HEAD and its parents, each with its own tree.
  const heads = new Map(git('rev-list', '--parents', '-n1', 'HEAD').split(/\s+/).map((c) => [c, git('rev-parse', `${c}^{tree}`)]));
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
    console.log(JSON.stringify(decide(tree, lanes, artifactsByName, runs, { repo, sourceEvent, heads, excludeRun })));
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
  test('--source-event limits the vouching run (push to main trusts only the release PR run)', () => {
    const a = { [`tree-proof-${tree}-deno`]: [art(7), art(9)] };
    const runs = { 7: run(7, { event: 'pull_request' }), 9: run(9, { event: 'push' }) };
    assert.equal(decideH(tree, ['deno'], a, runs, { repo, sourceEvent: 'pull_request' }).deno.runId, 7);
    assert.equal(decideH(tree, ['deno'], a, runs, { repo }).deno.runId, 9, 'newest trusted run wins');
    assert.deepEqual(decideH(tree, ['deno'], { [`tree-proof-${tree}-deno`]: [art(9)] }, runs, { repo, sourceEvent: 'pull_request' }), {});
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
    assert.deepEqual(decideH(tree, ['unit'], a, { 7: run(7, { head_sha: 'f'.repeat(40), event: 'pull_request' }) }, { repo }), {});
    assert.deepEqual(decideH(tree, ['unit'], a, { 7: run(7, { head_sha: undefined }) }, { repo }), {});
    assert.deepEqual(origDecide(tree, ['unit'], a, { 7: run(7) }, { repo }), {}, 'no heads given: nothing is trusted');
  });
  test('#3252 H1: a push or dispatch run must have tested this very tree', () => {
    const a = { [`tree-proof-${tree}-deno`]: [art(7)] };
    const other = 'd'.repeat(40); // a parent of HEAD whose tree is not `tree`
    assert.deepEqual(decideH(tree, ['deno'], a, { 7: run(7, { head_sha: other }) }, { repo }), {});
    assert.deepEqual(decideH(tree, ['deno'], a, { 7: run(7, { head_sha: other, event: 'workflow_dispatch' }) }, { repo }), {});
    // A pull_request run of a parent (the PR head) tested its merge ref: its head tree differs, by design.
    assert.equal(decideH(tree, ['deno'], a, { 7: run(7, { head_sha: other, event: 'pull_request' }) }, { repo }).deno.runId, 7);
  });
  test('#3252 L4: a re-run never trusts its own earlier attempt', () => {
    const a = { [`tree-proof-${tree}-unit`]: [art(7)] };
    assert.deepEqual(decideH(tree, ['unit'], a, { 7: run(7) }, { repo, excludeRun: 7 }), {});
    assert.equal(decideH(tree, ['unit'], a, { 7: run(7) }, { repo, excludeRun: 8 }).unit.runId, 7);
  });
  test('bad tree ids and lane names are refused', () => {
    assert.throws(() => artifactNames('HEAD', 'unit'), /tree/);
    assert.throws(() => artifactNames(tree, 'browser'), /unknown lane/);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) await selfTest();
  else if (process.argv[2] === 'lookup') await lookup(process.argv.slice(3));
  else {
    console.error('usage: ci-tree-proof.mjs lookup --tree <sha> --lanes a,b [--source-event e] | --self-test');
    process.exit(2);
  }
}

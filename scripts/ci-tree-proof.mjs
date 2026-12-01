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
//        [--source-event pull_request]   → {"unit":{"runId":1,"url":"…","event":"push"}, …} (found lanes only)
//   node scripts/ci-tree-proof.mjs --self-test
//
// env: GITHUB_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_API_URL. Any API error means "no proof":
// the lane runs. Only runs of this repository's own ci.yml count (never a fork's).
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

// Is this run one we trust to vouch for a tree?
export function trusted(run, repo, sourceEvent) {
  return Boolean(
    run &&
      run.path === '.github/workflows/ci.yml' &&
      run.repository?.full_name === repo &&
      run.head_repository?.full_name === repo &&
      (!sourceEvent || run.event === sourceEvent),
  );
}

// artifactsByName: name → artifact[] (GitHub list-artifacts shape); runs: id → run.
// A lane is proven when every one of its artifact names exists, unexpired, in ONE trusted run.
export function decide(tree, lanes, artifactsByName, runs, { repo, sourceEvent } = {}) {
  const out = {};
  for (const lane of lanes) {
    const names = artifactNames(tree, lane);
    const runIdSets = names.map(
      (n) => new Set((artifactsByName[n] ?? []).filter((a) => !a.expired && a.workflow_run?.id).map((a) => a.workflow_run.id)),
    );
    const common = [...runIdSets[0]].filter((id) => runIdSets.every((s) => s.has(id)));
    const id = common.sort((a, b) => b - a).find((rid) => trusted(runs[rid], repo, sourceEvent));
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
  const repo = process.env.GITHUB_REPOSITORY;
  lanes.forEach((l) => artifactNames(tree, l)); // validate before any network call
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
    console.log(JSON.stringify(decide(tree, lanes, artifactsByName, runs, { repo, sourceEvent })));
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
  const run = (id, extra = {}) => ({
    id, path: '.github/workflows/ci.yml', event: 'push', html_url: `u/${id}`,
    repository: { full_name: repo }, head_repository: { full_name: repo }, ...extra,
  });
  const art = (id, extra = {}) => ({ expired: false, workflow_run: { id }, ...extra });

  test('a lane proven by a trusted run is reused and names that run', () => {
    const got = decide(tree, ['unit'], { [`tree-proof-${tree}-unit`]: [art(7)] }, { 7: run(7) }, { repo });
    assert.deepEqual(got, { unit: { runId: 7, url: 'u/7', event: 'push' } });
  });
  test('no artifact, an expired one, or another tree: the lane runs', () => {
    assert.deepEqual(decide(tree, ['unit'], {}, {}, { repo }), {});
    assert.deepEqual(decide(tree, ['unit'], { [`tree-proof-${tree}-unit`]: [art(7, { expired: true })] }, { 7: run(7) }, { repo }), {});
    assert.deepEqual(decide(tree, ['unit'], { [`tree-proof-${'b'.repeat(40)}-unit`]: [art(7)] }, { 7: run(7) }, { repo }), {});
  });
  test('a fork, another workflow or another repository is never trusted', () => {
    const a = { [`tree-proof-${tree}-checks`]: [art(7)] };
    assert.deepEqual(decide(tree, ['checks'], a, { 7: run(7, { head_repository: { full_name: 'fork/r' } }) }, { repo }), {});
    assert.deepEqual(decide(tree, ['checks'], a, { 7: run(7, { path: '.github/workflows/other.yml' }) }, { repo }), {});
    assert.deepEqual(decide(tree, ['checks'], a, { 7: run(7, { repository: { full_name: 'x/y' } }) }, { repo }), {});
    assert.deepEqual(decide(tree, ['checks'], a, { 7: null }, { repo }), {});
  });
  test('--source-event limits the vouching run (push to main trusts only the release PR run)', () => {
    const a = { [`tree-proof-${tree}-deno`]: [art(7), art(9)] };
    const runs = { 7: run(7, { event: 'pull_request' }), 9: run(9, { event: 'push' }) };
    assert.equal(decide(tree, ['deno'], a, runs, { repo, sourceEvent: 'pull_request' }).deno.runId, 7);
    assert.equal(decide(tree, ['deno'], a, runs, { repo }).deno.runId, 9, 'newest trusted run wins');
    assert.deepEqual(decide(tree, ['deno'], { [`tree-proof-${tree}-deno`]: [art(9)] }, runs, { repo, sourceEvent: 'pull_request' }), {});
  });
  test('pgTAP needs every shard proven by the SAME run', () => {
    const names = artifactNames(tree, 'pgtap');
    assert.equal(names.length, PGTAP_SHARDS);
    const all = Object.fromEntries(names.map((n) => [n, [art(7)]]));
    assert.equal(decide(tree, ['pgtap'], all, { 7: run(7) }, { repo }).pgtap.runId, 7);
    const mixed = { ...all, [names[2]]: [art(8)] };
    assert.deepEqual(decide(tree, ['pgtap'], mixed, { 7: run(7), 8: run(8) }, { repo }), {});
    const missing = Object.fromEntries(names.slice(0, 2).map((n) => [n, [art(7)]]));
    assert.deepEqual(decide(tree, ['pgtap'], missing, { 7: run(7) }, { repo }), {});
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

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
//
// A pull_request run executes the workflow of its MERGE ref, so its PR's base decides which ci.yml ran,
// and the runs API forgets a PR once it is merged. So a pull_request voucher must carry GitHub's signed
// OIDC token for that run (minted in the run, stored in its proof): the lookup verifies the signature
// and that the token names this repository, this run, ci.yml on a pull-request merge ref and the
// expected base (--pr-base: dev for the push to dev, main on the way to main). A run of a PR into any
// other branch, or one without a valid token, never vouches.
//   node scripts/ci-tree-proof.mjs --self-test
//
// env: GITHUB_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_API_URL. Any API error means "no proof":
// the lane runs. Only runs of this repository's own ci.yml count (never a fork's).
import { execFileSync } from 'node:child_process';
import { createPublicKey, verify as verifySignature } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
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

export const OIDC_AUDIENCE = 'pmo-tree-proof';
export const OIDC_ISSUER = 'https://token.actions.githubusercontent.com';
const b64url = (x) => Buffer.from(x, 'base64url');

// Is `jwt` GitHub's signed OIDC token for pull_request run `runId` of this repository's ci.yml, into `prBase`?
export function verifyAttestation(jwt, jwks, { repo, runId, prBase }) {
  try {
    const [h, p, sig] = String(jwt).split('.');
    const header = JSON.parse(b64url(h));
    const claims = JSON.parse(b64url(p));
    const jwk = (jwks?.keys ?? []).find((k) => k.kid === header.kid);
    if (header.alg !== 'RS256' || !jwk) return false;
    if (!verifySignature('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: 'jwk' }), b64url(sig))) return false;
    return (
      claims.iss === OIDC_ISSUER &&
      claims.aud === OIDC_AUDIENCE &&
      claims.repository === repo &&
      String(claims.run_id) === String(runId) &&
      claims.event_name === 'pull_request' &&
      typeof prBase === 'string' && claims.base_ref === prBase &&
      String(claims.workflow_ref ?? '').startsWith(`${repo}/.github/workflows/ci.yml@refs/pull/`)
    );
  } catch {
    return false;
  }
}

// Is this run one we trust to vouch for `tree`? heads: commit → its tree, for HEAD and HEAD's parents.
// attested: ids of pull_request runs whose OIDC token verified for the expected base.
// This repository's own ci.yml, run on HEAD or one of its parents, and not this run's earlier attempt.
function ownRunOfThisHistory(run, { repo, heads, excludeRun }) {
  if (!run || run.id === excludeRun) return false;
  if (run.path !== '.github/workflows/ci.yml' || run.repository?.full_name !== repo || run.head_repository?.full_name !== repo) return false;
  return Boolean(heads && heads.has(run.head_sha));
}

export function trusted(run, { repo, sourceEvent, heads, tree, excludeRun, attested }) {
  if (!ownRunOfThisHistory(run, { repo, heads, excludeRun })) return false;
  if (sourceEvent && run.event !== sourceEvent) return false;
  // A pull_request run tests its merge ref, whose tree differs from the head's; any other run tested
  // its head commit, so that commit's tree must be this tree.
  if (run.event === 'pull_request') return Boolean(attested && attested.has(run.id));
  return heads.get(run.head_sha) === tree;
}

// artifactsByName: name → artifact[] (GitHub list-artifacts shape); runs: id → run.
// A lane is proven when every one of its artifact names exists, unexpired, in ONE trusted run.
export function decide(tree, lanes, artifactsByName, runs, { repo, sourceEvent, heads, excludeRun, attested } = {}) {
  const out = {};
  for (const lane of lanes) {
    const names = artifactNames(tree, lane);
    const runIdSets = names.map(
      (n) => new Set((artifactsByName[n] ?? []).filter((a) => !a.expired && a.workflow_run?.id).map((a) => a.workflow_run.id)),
    );
    const common = [...runIdSets[0]].filter((id) => runIdSets.every((s) => s.has(id)));
    const id = common.sort((a, b) => b - a).find((rid) => trusted(runs[rid], { repo, sourceEvent, heads, tree, excludeRun, attested }));
    if (id) out[lane] = { runId: id, url: runs[id].html_url, event: runs[id].event };
  }
  return out;
}

async function gh(pathname, raw = false) {
  const base = process.env.GITHUB_API_URL || 'https://api.github.com';
  const res = await fetch(pathname.startsWith('https://') ? pathname : `${base}${pathname}`, {
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
  });
  if (!res.ok) throw new Error(`GitHub API ${res.status} for ${pathname.split('?')[0]}`);
  return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
}

// The OIDC token stored in one of a run's proof artifacts (a one-file zip), or null.
async function storedToken(artifact) {
  try {
    const dir = mkdtempSync(path.join(tmpdir(), 'tree-proof-'));
    const zip = path.join(dir, 'a.zip');
    writeFileSync(zip, await gh(artifact.archive_download_url, true));
    return JSON.parse(execFileSync('unzip', ['-p', zip], { encoding: 'utf8' })).oidc || null;
  } catch {
    return null;
  }
}

async function lookup(argv) {
  const get = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  const tree = get('--tree');
  const lanes = (get('--lanes') ?? '').split(',').filter(Boolean);
  const sourceEvent = get('--source-event');
  const excludeRun = get('--exclude-run') ? Number(get('--exclude-run')) : undefined;
  const prBase = get('--pr-base');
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
    // Pull-request vouchers need a verified OIDC token (see the header). Only runs that pass every other
    // check are worth a download.
    const attested = new Set();
    let jwks;
    for (const [id, run] of Object.entries(runs)) {
      if (run?.event !== 'pull_request' || !prBase || !ownRunOfThisHistory(run, { repo, heads, excludeRun })) continue;
      const artifact = Object.values(artifactsByName).flat().find((a) => a.workflow_run?.id === Number(id) && !a.expired);
      const token = artifact && (await storedToken(artifact));
      if (!token) continue;
      jwks ??= await (await fetch(`${OIDC_ISSUER}/.well-known/jwks`)).json();
      if (verifyAttestation(token, jwks, { repo, runId: id, prBase })) attested.add(Number(id));
    }
    console.log(JSON.stringify(decide(tree, lanes, artifactsByName, runs, { repo, sourceEvent, heads, excludeRun, attested })));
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
  // Pull-request runs 7, 8 and 9 carry a verified token unless a case says otherwise.
  const decideH = (t, l, a, r, o = {}) => origDecide(t, l, a, r, { heads, attested: new Set([7, 8, 9]), ...o });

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
  test('#3252 H1b: a pull_request run vouches only with a verified token', () => {
    const a = { [`tree-proof-${tree}-unit`]: [art(7)] };
    const pr = { 7: run(7, { event: 'pull_request' }) };
    assert.equal(decideH(tree, ['unit'], a, pr, { repo }).unit.runId, 7);
    assert.deepEqual(decideH(tree, ['unit'], a, pr, { repo, attested: new Set() }), {});
    assert.deepEqual(decideH(tree, ['unit'], a, pr, { repo, attested: undefined }), {});
    // A push run needs no token: its own commit's tree is checked instead.
    assert.equal(decideH(tree, ['unit'], a, { 7: run(7) }, { repo, attested: new Set() }).unit.runId, 7);
  });
  test('#3252 H1b: the token must be GitHub-signed and name this repo, this run, ci.yml on a PR merge ref and the expected base', async () => {
    const { generateKeyPairSync, sign } = await import('node:crypto');
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] };
    const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const good = {
      iss: OIDC_ISSUER, aud: OIDC_AUDIENCE, repository: repo, run_id: '7', event_name: 'pull_request',
      base_ref: 'dev', workflow_ref: `${repo}/.github/workflows/ci.yml@refs/pull/12/merge`,
    };
    const jwt = (claims, { key = privateKey, kid = 'k1', alg = 'RS256' } = {}) => {
      const h = enc({ alg, kid });
      const p = enc(claims);
      return `${h}.${p}.${sign('RSA-SHA256', Buffer.from(`${h}.${p}`), key).toString('base64url')}`;
    };
    const ok = (t, o = {}) => verifyAttestation(t, jwks, { repo, runId: 7, prBase: 'dev', ...o });
    assert.equal(ok(jwt(good)), true);
    assert.equal(ok(jwt({ ...good, base_ref: 'attacker-branch' })), false, 'a PR into another branch never vouches');
    assert.equal(ok(jwt(good), { prBase: 'main' }), false, 'the base must be the one this lookup expects');
    assert.equal(ok(jwt(good), { prBase: undefined }), false);
    assert.equal(ok(jwt({ ...good, run_id: '8' })), false, 'a token copied from another run never vouches');
    assert.equal(ok(jwt(good, { key: other.privateKey })), false, 'unsigned by GitHub');
    assert.equal(ok(jwt(good, { kid: 'nope' })), false);
    assert.equal(ok(jwt(good, { alg: 'none' })), false);
    for (const [k, v] of [['iss', 'https://evil'], ['aud', 'other'], ['repository', 'x/y'], ['event_name', 'push'],
      ['workflow_ref', `${repo}/.github/workflows/other.yml@refs/pull/12/merge`], ['workflow_ref', `${repo}/.github/workflows/ci.yml@refs/heads/x`]]) {
      assert.equal(ok(jwt({ ...good, [k]: v })), false, `${k}=${v} must be refused`);
    }
    assert.equal(ok('garbage'), false);
    assert.equal(ok(`${jwt(good).slice(0, -4)}AAAA`), false, 'tampered signature');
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

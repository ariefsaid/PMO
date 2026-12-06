/**
 * test-box-slot-auth.test.mjs — proves the box slot provisioning points each slot's auth at the
 * slot's OWN app origin, over https (AC-CTM-017, #3415).
 *
 * The box bug: supabase/config.toml pins the auth site_url and redirect allowlist at the common
 * :3000, while scripts/test-box-remote.sh serves slot k>1's app on 3000+(k-1)*10 and used to
 * rewrite only the project id and the DB/API ports. GoTrue builds the OAuth consent redirect
 * from site_url (when the requested redirect is not on the allowlist), so slot 2's authorization
 * sent the browser to :3000 — a port where nothing runs — and the journey died with
 * ERR_CONNECTION_REFUSED.
 *
 * Box e2e then moved the built app to https (per-run certificate, so `vite preview` speaks
 * HTTP/2 as production does, #3415). Every slot's site_url is now an https origin for that
 * reason, slot 1 included; the Mac's local stack keeps the committed http config and dev server.
 *
 * Run:  node --test scripts/test-box-slot-auth.test.mjs
 *
 * Pure: temp-dir copies only — no docker, no supabase CLI, no network — safe on any machine.
 * The restart-if-running path of the provisioning (docker/supabase CLI) is proven on the box
 * itself; this file owns the produced configuration.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPTS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(SCRIPTS, '..');
const REAL_CONFIG = path.join(ROOT, 'supabase', 'config.toml');
const LIB = path.join(SCRIPTS, 'lib', 'slot-auth-config.sh');
const REMOTE = path.join(SCRIPTS, 'test-box-remote.sh');

/** Slot k's app port — the same arithmetic scripts/test-box-remote.sh exports as E2E_PORT. */
const slotPort = (k) => 3000 + (k - 1) * 10;

/** Run the provisioning's auth rewrite against a fresh temp copy of the committed config. */
function provision(k) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmo-slot-auth-'));
  const cfg = path.join(dir, 'config.toml');
  fs.copyFileSync(REAL_CONFIG, cfg);
  const r = spawnSync('bash', [LIB, cfg, String(slotPort(k))], { encoding: 'utf8' });
  return { r, cfg, dir, text: () => fs.readFileSync(cfg, 'utf8') };
}

const authLines = (text) =>
  text.split('\n').filter((l) => /^(site_url|additional_redirect_urls) = /.test(l));

test('slot 2 provisioning names the slot own app origin, over https, in the auth site URL and redirect list (AC-CTM-017, #3415)', () => {
  const { r, text } = provision(2);
  assert.equal(r.status, 0, `provisioning failed: ${r.stderr}`);
  const [siteUrl, redirects] = authLines(text());
  assert.equal(siteUrl, 'site_url = "https://127.0.0.1:3010"');
  assert.equal(
    redirects,
    'additional_redirect_urls = ["https://127.0.0.1:3010", "https://127.0.0.1:3010/**", "https://localhost:3010", "https://localhost:3010/**", "http://127.0.0.1:3010/**", "http://localhost:3010", "http://localhost:3010/**"]',
    'every allowlisted redirect origin must be the slot own origin, keeping both schemes AND the bare forms',
  );
});

test('every slot gets its own https port, never the common one — slot 1 included', () => {
  const siteUrls = [1, 2, 3, 4].map((k) => {
    const { r, text } = provision(k);
    assert.equal(r.status, 0, `slot ${k} provisioning failed: ${r.stderr}`);
    return authLines(text())[0];
  });
  assert.equal(new Set(siteUrls).size, 4, 'each slot announces a distinct origin');
  for (const k of [1, 2, 3, 4]) assert.equal(siteUrls[k - 1], `site_url = "https://127.0.0.1:${slotPort(k)}"`);
});

test('the rewrite moves ONLY the two auth lines — ports, project id and comments survive', () => {
  const { text } = provision(2);
  const before = fs.readFileSync(REAL_CONFIG, 'utf8').split('\n');
  const after = text().split('\n');
  assert.equal(after.length, before.length);
  const moved = before.filter((l, i) => l !== after[i]);
  assert.equal(moved.length, 2, 'exactly the two live auth lines move — nothing else');
  for (const l of moved) assert.match(l, /^(site_url|additional_redirect_urls) = /, 'an unexpected line moved');
  // The provisioning's OTHER slot rewrites (project id, DB/API ports) stay the caller's job:
  // the auth rewrite alone must not imply them.
  assert.match(text(), /^project_id = "pmo-portal"$/m);
  assert.match(text(), /54321/);
  // Comments keep the committed wording (they document the shared default, not the slot).
  assert.match(text(), /while site_url above is the 127\.0\.0\.1 loopback form/);
});

test('the committed config keeps the http dev origin for Mac worktrees; the provisioning rewrites every box slot', () => {
  // At rest: the committed config still pins the http dev origin (the Mac's default stack file).
  const committed = fs.readFileSync(REAL_CONFIG, 'utf8');
  assert.match(committed, /^site_url = "http:\/\/127\.0\.0\.1:3000"$/m);
  assert.match(committed, /^additional_redirect_urls = .*https:\/\/localhost:3000\/\*\*/m);
  assert.match(committed, /^additional_redirect_urls = .*http:\/\/localhost:3000\/\*\*/m);
  // AC-AUTH-005 (#3428): the magic-link flow requests the BARE window.location.origin, and a
  // `/**` allowlist pattern needs a path — without the bare entries GoTrue fell back to site_url,
  // naming an origin the https-only e2e build cannot answer. Both loopback forms; the closing
  // quote keeps the search off the `/**` siblings.
  const committedAllowlist = committed.match(/^additional_redirect_urls = .*/m)[0];
  assert.ok(
    committedAllowlist.includes('"https://localhost:3000"'),
    'the committed allowlist must carry the bare https://localhost:3000 entry (AC-AUTH-005, #3428)',
  );
  assert.ok(
    committedAllowlist.includes('"http://localhost:3000"'),
    'the committed allowlist must carry the bare http://localhost:3000 entry (AC-AUTH-005, #3428)',
  );
  // In the wiring: test-box-remote.sh runs the rewrite exactly once, AFTER the k>1-only block,
  // so slot 1 (whose box app is https on :3000 too) gets it as well.
  const remote = fs.readFileSync(REMOTE, 'utf8');
  const calls = remote.match(/^\s*scripts\/lib\/slot-auth-config\.sh .*$/gm) ?? [];
  assert.equal(calls.length, 1, 'the auth rewrite is wired exactly once');
  const ifStart = remote.indexOf('if [ "$k" != 1 ]');
  assert.notEqual(ifStart, -1, 'the project/port rewrite is still guarded on the slot number');
  const ifEnd = remote.indexOf('\nfi\n', ifStart) + 4;
  const block = remote.slice(ifStart, ifEnd);
  assert.ok(!block.includes('slot-auth-config.sh'), 'the auth rewrite must not be limited to slot k>1');
  assert.ok(remote.indexOf(calls[0].trim()) > ifEnd, 'the auth rewrite runs after the slot k>1-only block');
  // The "running auth predates the rewrite" restart must key on the SITE URL line: the allowlist
  // already lists https://127.0.0.1:3000 (an http-era config had it), so a looser match would
  // never restart a stack whose site_url is still http.
  assert.match(
    remote,
    /GOTRUE_SITE_URL=https:\/\/127\.0\.0\.1:\$E2E_PORT/,
    'the restart check keys on GOTRUE_SITE_URL, not the allowlist',
  );
});

test('the rewrite fails loudly instead of silently leaving a slot on the common port', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmo-slot-auth-'));
  const cfg = path.join(dir, 'reshaped.toml');
  // Simulate a reshaped config.toml: the anchored site_url line is gone.
  fs.writeFileSync(cfg, fs.readFileSync(REAL_CONFIG, 'utf8').replace(/^site_url = .*$/m, '# moved'));
  const r = spawnSync('bash', [LIB, cfg, String(slotPort(2))], { encoding: 'utf8' });
  assert.notEqual(r.status, 0, 'a rewrite that cannot prove its own effect must fail, not stay silent');
  assert.match(r.stderr, /site_url/);
});

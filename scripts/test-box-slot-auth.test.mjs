/**
 * test-box-slot-auth.test.mjs — proves the box slot provisioning points each slot's auth at the
 * slot's OWN app origin (AC-CTM-017).
 *
 * The box bug: supabase/config.toml pins the auth site_url and redirect allowlist at the common
 * :3000, while scripts/test-box-remote.sh serves slot k>1's app on 3000+(k-1)*10 and used to
 * rewrite only the project id and the DB/API ports. GoTrue builds the OAuth consent redirect
 * from site_url, so slot 2's authorization sent the browser to :3000 — a port where nothing
 * runs — and the journey died with ERR_CONNECTION_REFUSED.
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

test('slot 2 provisioning names the slot own app port in the auth site URL and redirect list (AC-CTM-017)', () => {
  const { r, text } = provision(2);
  assert.equal(r.status, 0, `provisioning failed: ${r.stderr}`);
  const [siteUrl, redirects] = authLines(text());
  assert.equal(siteUrl, 'site_url = "http://127.0.0.1:3010"');
  assert.equal(
    redirects,
    'additional_redirect_urls = ["https://127.0.0.1:3010", "http://127.0.0.1:3010/**", "http://localhost:3010/**"]',
    'every allowlisted redirect origin must be the slot own origin',
  );
});

test('every non-default slot gets its own port, never the common one', () => {
  const siteUrls = [2, 3, 4].map((k) => {
    const { r, text } = provision(k);
    assert.equal(r.status, 0, `slot ${k} provisioning failed: ${r.stderr}`);
    return authLines(text())[0];
  });
  assert.equal(new Set(siteUrls).size, 3, 'each slot announces a distinct origin');
  for (const k of [2, 3, 4]) assert.equal(siteUrls[k - 2], `site_url = "http://127.0.0.1:${slotPort(k)}"`);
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

test('slot 1 and the Mac local stack keep the committed :3000 — at rest and in the wiring', () => {
  // At rest: the committed config still pins the common origin (the default stack's file).
  const committed = fs.readFileSync(REAL_CONFIG, 'utf8');
  assert.match(committed, /^site_url = "http:\/\/127\.0\.0\.1:3000"$/m);
  assert.match(committed, /^additional_redirect_urls = .*(http:\/\/localhost:3000\/\*\*)/m);
  // In the wiring: test-box-remote.sh must run the rewrite only inside the slot k>1 branch —
  // a call that also fired for slot 1 would rewrite the default stack's config too.
  const remote = fs.readFileSync(REMOTE, 'utf8');
  const calls = remote.match(/^\s*scripts\/lib\/slot-auth-config\.sh .*$/gm) ?? [];
  assert.equal(calls.length, 1, 'the auth rewrite is wired exactly once');
  const guard = remote.indexOf('[ "$k" != 1 ]');
  assert.notEqual(guard, -1, 'the slot-config branch is guarded on the slot number');
  assert.ok(
    remote.indexOf(calls[0].trim()) > guard,
    'the auth rewrite sits inside the slot k>1 branch (slot 1 keeps :3000)',
  );
});

test('the rewrite fails loudly instead of silently leaving a slot on the common port', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pmo-slot-auth-'));
  const cfg = path.join(dir, 'reshaped.toml');
  fs.copyFileSync(REAL_CONFIG, cfg);
  // Simulate a reshaped config.toml: the anchored site_url line is gone.
  fs.writeFileSync(cfg, fs.readFileSync(REAL_CONFIG, 'utf8').replace(/^site_url = .*$/m, '# moved'));
  const r = spawnSync('bash', [LIB, cfg, String(slotPort(2))], { encoding: 'utf8' });
  assert.notEqual(r.status, 0, 'a rewrite that cannot prove its own effect must fail, not stay silent');
  assert.match(r.stderr, /site_url/);
});

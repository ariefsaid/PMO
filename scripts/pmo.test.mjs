/**
 * pmo.test.mjs — unit tests for the PMO command-line client (scripts/pmo.mjs, issue #728).
 *
 * Run:  node --test scripts/pmo.test.mjs
 *
 * Everything runs against a FAKE Supabase served by node:http on an ephemeral port, and a temp
 * config dir — never the real ~/.config/pmo, never the shared local stack. The cross-stack proof
 * (real GoTrue OAuth server, real consent page, real RLS) is the Playwright journey
 * pmo-portal/e2e/AC-CLI-001-cli-oauth-login.spec.ts.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  ADMIN_RPCS,
  DOCUMENT_WRITE_TABLES,
  OPERATOR_READ_RPCS,
  OPERATOR_READ_TABLES,
  ALLOWED_RPCS,
  ALLOWED_TABLES,
  READ_ONLY_TABLES,
  COMMANDS,
  LOOPBACK_PORTS,
  buildAuthorizeUrl,
  buildQuery,
  challengeFor,
  createPkce,
  guardWritePayload,
  LOAD_RPCS,
  LOAD_TABLES,
  STAGE_ADMIN_RPCS,
  STAGE_ADMIN_TABLES,
  loopbackRedirectUris,
  readCredentials,
  run,
  writeCredentials,
} from './pmo.mjs';
import { CORRECTABLE, CORRECT_ADMIN_PATCH_TABLES } from './lib/pmo-correct.mjs';

// ── helpers ──────────────────────────────────────────────────────────────────────────────────────

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pmo-cli-test-'));

test('a creating Project Manager defaults to themselves in CLI project creates, including batches', async () => {
  const fake = await fakeSupabase({ handler: ({ url, send }) => {
    if (url.pathname === '/rest/v1/profiles') {
      send(200, [{ role: 'Project Manager', built_in_role: 'project_manager', status: 'active' }]);
      return true;
    }
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const rows = [{ name: 'Own deal', status: 'Leads' }, { name: 'Named manager', status: 'Leads', project_manager_id: 'other-manager' }, { name: 'Invalid manager', status: 'Leads', project_manager_id: 0 }];
    const result = await runCli(['create', 'projects', JSON.stringify(rows), '--url', fake.url], { configDir });
    assert.equal(result.code, 0, result.err);
    const posted = fake.requests.find(q => q.method === 'POST' && q.path === '/rest/v1/projects');
    assert.deepEqual(JSON.parse(posted.body), [{ ...rows[0], project_manager_id: 'user-1' }, rows[1], rows[2]]);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

/** A minimal fake of the three Supabase surfaces the CLI talks to: GoTrue OAuth, /user, PostgREST. */
async function fakeSupabase(overrides = {}) {
  const requests = [];
  const handlerErrors = [];
  const state = {
    authorizeChallenge: null,
    refreshCount: 0,
    issuedRefresh: 'refresh-1',
    accessValid: new Set(['access-1']),
    ...overrides.state,
  };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const url = new URL(req.url, 'http://x');
    requests.push({ method: req.method, path: url.pathname, search: url.search, headers: req.headers, body });
    const send = (status, json) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(json === undefined ? '' : JSON.stringify(json));
    };
    let handler;
    try {
      handler = overrides.handler && overrides.handler({ req, res, url, body, send, state });
    } catch (e) {
      // An assertion thrown in a handler must answer the request, never leave it open (a hang hides the failure).
      handlerErrors.push(e);
      return send(500, { error: 'fake-handler-threw', message: String(e?.message ?? e) });
    }
    if (handler) return;
    const bearer = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (url.pathname === '/auth/v1/oauth/token') {
      const form = new URLSearchParams(body);
      if (form.get('grant_type') === 'authorization_code') {
        const expected = state.authorizeChallenge;
        if (!expected || challengeFor(form.get('code_verifier') ?? '') !== expected || form.get('code') !== 'the-code') {
          return send(400, { error: 'invalid_grant' });
        }
        return send(200, { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600, token_type: 'bearer' });
      }
      if (form.get('grant_type') === 'refresh_token') {
        if (form.get('refresh_token') !== state.issuedRefresh) {
          return send(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
        }
        state.refreshCount += 1;
        state.issuedRefresh = `refresh-${state.refreshCount + 1}`;
        const access = `access-${state.refreshCount + 1}`;
        state.accessValid.add(access);
        return send(200, { access_token: access, refresh_token: state.issuedRefresh, expires_in: 3600, token_type: 'bearer' });
      }
      return send(400, { error: 'unsupported_grant_type' });
    }
    if (url.pathname === '/auth/v1/user') {
      if (!state.accessValid.has(bearer)) return send(401, { code: 401, msg: 'invalid JWT' });
      return send(200, { id: 'user-1', email: 'owner@example.test' });
    }
    if (url.pathname === '/auth/v1/logout') {
      state.accessValid.delete(bearer);
      state.issuedRefresh = null;
      return send(204);
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      if (!state.accessValid.has(bearer)) return send(401, { code: 'PGRST301', message: 'JWT expired' });
      if (url.pathname === '/rest/v1/profiles') return send(200, [{ full_name: 'Owner', role: 'Admin', status: 'active' }]);
      if (req.method === 'GET') return send(200, [{ id: 'row-1' }]);
      if (req.method === 'PATCH' && url.searchParams.get('id') === 'eq.missing') return send(200, []);
      if (url.pathname === '/rest/v1/project_milestones' && req.method === 'POST' && overrides.refuseWrite) {
        return send(403, { code: '42501', message: 'new row violates row-level security policy for table "project_milestones"' });
      }
      return send(req.method === 'POST' && !url.pathname.includes('/rpc/') ? 201 : 200, [JSON.parse(body || '{}')]);
    }
    return send(404, { error: 'not found' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    handlerErrors,
    state,
    close: () => new Promise((r) => server.close(r)),
  };
}

/** Capture a run() invocation's stdout/stderr and exit code. */
async function runCli(argv, { env = {}, configDir, openBrowser, ports, now, stdin } = {}) {
  let out = '';
  let err = '';
  const code = await run(argv, {
    env: { PMO_CONFIG_DIR: configDir, PMO_SUPABASE_KEY: 'test-publishable-key', ...env },
    stdout: { write: (s) => (out += s) },
    stderr: { write: (s) => (err += s) },
    openBrowser: openBrowser ?? (() => {}),
    ports: ports ?? [0],
    now,
    stdin: stdin ?? (async function* () {})(),
  });
  let json = null;
  try {
    json = JSON.parse(out);
  } catch {
    /* not JSON */
  }
  let errJson = null;
  try {
    errJson = JSON.parse(err.trim().split('\n').pop());
  } catch {
    /* not JSON */
  }
  return { code, out, err, json, errJson };
}

/** Seed a signed-in credentials file for `supabaseUrl`. */
function seedCredentials(configDir, supabaseUrl, entry = {}) {
  writeCredentials(
    { PMO_CONFIG_DIR: configDir },
    supabaseUrl,
    {
      client_id: 'client-1',
      access_token: 'access-1',
      refresh_token: 'refresh-1',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'user-1', email: 'owner@example.test' },
      ...entry,
    },
  );
}

/** GET the loopback URL with an explicit Host header (fetch cannot set one). */
function rawGetResponse(url, host) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = http.request(
      { host: u.hostname, port: u.port, path: u.pathname + u.search, method: 'GET', headers: { host } },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

function rawGet(url, host) {
  return rawGetResponse(url, host).then((response) => response.status);
}

/** Drive a login: `openBrowser` plays the browser — it follows the consent redirect to the loopback. */
function browserThatRedirects({ fake, stateOverride, codeOverride, error }) {
  return async (authorizeUrl) => {
    const u = new URL(authorizeUrl);
    fake.state.authorizeChallenge = u.searchParams.get('code_challenge');
    const redirect = new URL(u.searchParams.get('redirect_uri'));
    if (error) redirect.searchParams.set('error', error);
    else redirect.searchParams.set('code', codeOverride ?? 'the-code');
    redirect.searchParams.set('state', stateOverride ?? u.searchParams.get('state'));
    const res = await fetch(redirect);
    await res.text();
  };
}

// ── AC-CLI-008: PKCE + state ─────────────────────────────────────────────────────────────────────

test('AC-CLI-008: PKCE uses S256 — the challenge is base64url(sha256(verifier)) and the verifier is high-entropy', () => {
  const { verifier, challenge } = createPkce();
  assert.match(verifier, /^[A-Za-z0-9_-]{43,128}$/);
  const expected = crypto.createHash('sha256').update(verifier).digest('base64url');
  assert.equal(challenge, expected);
  assert.notEqual(createPkce().verifier, verifier, 'each login gets a fresh verifier');
});

test('AC-CLI-008: the authorize URL asks for a code with an S256 challenge, the state and the loopback redirect', () => {
  const url = new URL(
    buildAuthorizeUrl({
      supabaseUrl: 'http://127.0.0.1:54321',
      clientId: 'client-1',
      redirectUri: 'http://127.0.0.1:53917/callback',
      challenge: 'abc',
      state: 'st',
    }),
  );
  assert.equal(url.origin + url.pathname, 'http://127.0.0.1:54321/auth/v1/oauth/authorize');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('client_id'), 'client-1');
  assert.equal(url.searchParams.get('code_challenge'), 'abc');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('state'), 'st');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:53917/callback');
});

test('AC-CLI-008: the registered redirect URIs are loopback-only, on 127.0.0.1, one per fixed port', () => {
  const uris = loopbackRedirectUris();
  assert.equal(uris.length, LOOPBACK_PORTS.length);
  for (const [i, uri] of uris.entries()) {
    assert.equal(uri, `http://127.0.0.1:${LOOPBACK_PORTS[i]}/callback`);
  }
});

test('AC-CLI-017: successful loopback page identifies the account and uses PMO styling', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  let page;
  let pagePromise;
  try {
    const r = await runCli(['login', '--url', fake.url, '--client-id', 'client-1'], {
      configDir,
      openBrowser: (authorizeUrl) => {
        pagePromise = (async () => {
          const authorize = new URL(authorizeUrl);
          fake.state.authorizeChallenge = authorize.searchParams.get('code_challenge');
          const callback = new URL(authorize.searchParams.get('redirect_uri'));
          callback.searchParams.set('code', 'the-code');
          callback.searchParams.set('state', authorize.searchParams.get('state'));
          const response = await fetch(callback);
          page = { status: response.status, contentType: response.headers.get('content-type'), body: await response.text() };
        })();
        return pagePromise;
      },
    });
    await pagePromise;

    assert.equal(r.code, 0, r.err);
    assert.equal(page.status, 200);
    assert.match(page.contentType, /text\/html/);
    assert.match(page.body, /<html lang="en">/);
    assert.match(page.body, /PMO Portal/);
    assert.match(page.body, /class="mark"[^>]*>P</);
    assert.match(page.body, /class="card"/);
    assert.match(page.body, /<style>/);
    assert.match(page.body, /#2563eb/);
    assert.match(page.body, /Signed in to PMO as(?:\s|<[^>]+>)*owner@example\.test/);
    assert.match(page.body, /This page is served by the PMO command-line tool on your computer/);
    assert.match(page.body, /You can close this tab and return to the terminal\./);
    assert.doesNotMatch(page.body, /<script\b/i);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-008: login completes with PKCE, stores the session, and never prints a token', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    const r = await runCli(['login', '--url', fake.url, '--client-id', 'client-1'], {
      configDir,
      openBrowser: browserThatRedirects({ fake }),
    });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.json, { signed_in: true, url: fake.url, user: { id: 'user-1', email: 'owner@example.test' } });
    assert.match(r.err, /\/auth\/v1\/oauth\/authorize\?/, 'the sign-in URL is printed for the user');
    assert.doesNotMatch(r.out + r.err, /access-1|refresh-1/, 'tokens are never printed');
    const saved = readCredentials({ PMO_CONFIG_DIR: configDir }, fake.url);
    assert.equal(saved.refresh_token, 'refresh-1');
    assert.equal(saved.client_id, 'client-1');
    assert.equal(saved.publishable_key, 'test-publishable-key');
    const exchange = fake.requests.find((q) => q.path === '/auth/v1/oauth/token');
    const form = new URLSearchParams(exchange.body);
    assert.equal(form.get('grant_type'), 'authorization_code');
    assert.equal(form.get('client_id'), 'client-1');
    assert.equal(form.has('client_secret'), false, 'a public client sends no secret');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-008: callbacks with the wrong state or the wrong Host are answered 400 and ignored — the real one still completes', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  const statuses = {};
  try {
    const r = await runCli(['login', '--url', fake.url, '--client-id', 'client-1'], {
      configDir,
      openBrowser: async (authorizeUrl) => {
        const u = new URL(authorizeUrl);
        const redirect = new URL(u.searchParams.get('redirect_uri'));
        const forged = new URL(redirect);
        forged.searchParams.set('code', 'forged-code');
        forged.searchParams.set('state', 'forged-state');
        const mismatch = await fetch(forged);
        statuses.forgedState = { status: mismatch.status, body: await mismatch.text() };
        const wrongHost = new URL(redirect);
        wrongHost.searchParams.set('code', 'the-code');
        wrongHost.searchParams.set('state', u.searchParams.get('state'));
        statuses.wrongHost = await rawGet(wrongHost, 'attacker.example.test');
        statuses.localhostName = await rawGet(wrongHost, `localhost:${redirect.port}`);
        await browserThatRedirects({ fake })(authorizeUrl);
      },
    });
    assert.equal(statuses.forgedState.status, 400);
    assert.match(statuses.forgedState.body, /This response does not match the sign-in in progress/);
    assert.match(statuses.forgedState.body, /PMO Portal/);
    assert.match(statuses.forgedState.body, /<style>/);
    assert.equal(statuses.wrongHost, 400);
    assert.equal(statuses.localhostName, 400, 'only the exact registered host is accepted');
    assert.equal(r.code, 0, r.err);
    const exchanges = fake.requests.filter((q) => q.path === '/auth/v1/oauth/token');
    assert.equal(exchanges.length, 1, 'only the genuine callback is exchanged');
    assert.equal(new URLSearchParams(exchanges[0].body).get('code'), 'the-code');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-008: a denied consent ends the login with the error and stores nothing', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    const r = await runCli(['login', '--url', fake.url, '--client-id', 'client-1'], {
      configDir,
      openBrowser: browserThatRedirects({ fake, error: 'access_denied' }),
    });
    assert.equal(r.code, 1);
    assert.match(r.errJson.error.message, /access_denied/);
    assert.equal(readCredentials({ PMO_CONFIG_DIR: configDir }, fake.url), null);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-017: denied and expired callbacks render styled error pages and escape hostile query text', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  const hostileDescription = '<script>alert("x")</script>&';
  let page;
  let pagePromise;
  try {
    const r = await runCli(['login', '--url', fake.url, '--client-id', 'client-1'], {
      configDir,
      openBrowser: (authorizeUrl) => {
        pagePromise = (async () => {
          const authorize = new URL(authorizeUrl);
          const callback = new URL(authorize.searchParams.get('redirect_uri'));
          callback.searchParams.set('error', 'access_denied');
          callback.searchParams.set('error_description', hostileDescription);
          callback.searchParams.set('state', authorize.searchParams.get('state'));
          const response = await fetch(callback);
          page = { status: response.status, contentType: response.headers.get('content-type'), body: await response.text() };
        })();
        return pagePromise;
      },
    });
    await pagePromise;
    assert.equal(r.code, 1);
    assert.equal(page.status, 400);
    assert.match(page.contentType, /text\/html/);
    assert.match(page.body, /PMO Portal/);
    assert.match(page.body, /<style>/);
    assert.match(page.body, /Sign-in was not completed/);
    assert.match(page.body, /class="card error"/);
    assert.match(page.body, /denied/i);
    assert.match(page.body, /You can close this tab and return to the terminal\./);
    assert.match(page.body, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;&amp;/);
    assert.doesNotMatch(page.body, /<script\b/i);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }

  const expiredFake = await fakeSupabase();
  const expiredConfigDir = tmpDir();
  let expiredPage;
  let expiredPagePromise;
  try {
    const r = await runCli(['login', '--url', expiredFake.url, '--client-id', 'client-1'], {
      configDir: expiredConfigDir,
      openBrowser: (authorizeUrl) => {
        expiredPagePromise = (async () => {
          const authorize = new URL(authorizeUrl);
          const callback = new URL(authorize.searchParams.get('redirect_uri'));
          callback.searchParams.set('state', authorize.searchParams.get('state'));
          const response = await fetch(callback);
          expiredPage = { status: response.status, contentType: response.headers.get('content-type'), body: await response.text() };
        })();
        return expiredPagePromise;
      },
    });
    await expiredPagePromise;
    assert.equal(r.code, 1);
    assert.match(expiredPage.contentType, /text\/html/);
    assert.equal(expiredPage.status, 400);
    assert.match(expiredPage.body, /expired|incomplete/i);
    assert.match(expiredPage.body, /PMO Portal/);
    assert.match(expiredPage.body, /<style>/);
    assert.match(expiredPage.body, /Run pmo login again/);
  } finally {
    await expiredFake.close();
    fs.rmSync(expiredConfigDir, { recursive: true, force: true });
  }
});

test('AC-CLI-017: a failed token exchange still returns a styled expiry error to the browser', async () => {
  const fake = await fakeSupabase({
    handler: ({ url, send }) => {
      if (url.pathname === '/auth/v1/oauth/token') {
        send(400, { error: 'expired_code' });
        return true;
      }
      return false;
    },
  });
  const configDir = tmpDir();
  let page;
  let pagePromise;
  try {
    const r = await runCli(['login', '--url', fake.url, '--client-id', 'client-1'], {
      configDir,
      openBrowser: (authorizeUrl) => {
        pagePromise = (async () => {
          const authorize = new URL(authorizeUrl);
          fake.state.authorizeChallenge = authorize.searchParams.get('code_challenge');
          const callback = new URL(authorize.searchParams.get('redirect_uri'));
          callback.searchParams.set('code', 'the-code');
          callback.searchParams.set('state', authorize.searchParams.get('state'));
          const response = await fetch(callback);
          page = { status: response.status, contentType: response.headers.get('content-type'), body: await response.text() };
        })();
        return pagePromise;
      },
    });
    await pagePromise;
    assert.equal(r.code, 1);
    assert.match(page.contentType, /text\/html/);
    assert.equal(page.status, 400);
    assert.match(page.body, /expired/i);
    assert.match(page.body, /PMO Portal/);
    assert.match(page.body, /<style>/);
    assert.equal(readCredentials({ PMO_CONFIG_DIR: configDir }, fake.url), null);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-008: login times out when the browser never comes back', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    const r = await runCli(['login', '--url', fake.url, '--client-id', 'client-1', '--timeout', '0.2'], {
      configDir,
    });
    assert.equal(r.code, 1);
    assert.match(r.errJson.error.message, /timed out/i);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-008: --no-browser only prints the sign-in URL and never launches a browser', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  let launched = false;
  try {
    const r = await runCli(['login', '--url', fake.url, '--client-id', 'client-1', '--no-browser', '--timeout', '0.2'], {
      configDir,
      openBrowser: () => (launched = true),
    });
    assert.equal(r.code, 1);
    assert.equal(launched, false);
    assert.match(r.err, /\/auth\/v1\/oauth\/authorize\?/);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-008: login needs a client id and says where to get one', async () => {
  const configDir = tmpDir();
  try {
    const r = await runCli(['login', '--no-browser'], { configDir });
    assert.equal(r.code, 2);
    assert.match(r.errJson.error.message, /PMO_CLIENT_ID|--client-id/);
  } finally {
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-008: a remote Supabase URL must be https — tokens never cross the network in clear text', async () => {
  const configDir = tmpDir();
  try {
    const r = await runCli(['whoami', '--url', 'http://pmo.example.test'], { configDir });
    assert.equal(r.code, 2);
    assert.match(r.errJson.error.message, /https/);
  } finally {
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── AC-CLI-011: credentials file permissions ─────────────────────────────────────────────────────

test('AC-CLI-011: credentials are written owner-only — file 0600 inside a 0700 dir, keyed by Supabase URL', () => {
  const root = tmpDir();
  const configDir = path.join(root, 'pmo');
  try {
    writeCredentials({ PMO_CONFIG_DIR: configDir }, 'http://a.test', { refresh_token: 'r-a' });
    writeCredentials({ PMO_CONFIG_DIR: configDir }, 'http://b.test', { refresh_token: 'r-b' });
    const file = path.join(configDir, 'credentials.json');
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(configDir).mode & 0o777, 0o700);
    assert.equal(readCredentials({ PMO_CONFIG_DIR: configDir }, 'http://a.test').refresh_token, 'r-a');
    assert.equal(readCredentials({ PMO_CONFIG_DIR: configDir }, 'http://b.test').refresh_token, 'r-b');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('AC-CLI-011: a pre-existing loose-permission file and dir are tightened on write', () => {
  const configDir = tmpDir();
  try {
    fs.chmodSync(configDir, 0o755);
    const file = path.join(configDir, 'credentials.json');
    fs.writeFileSync(file, '{}', { mode: 0o644 });
    writeCredentials({ PMO_CONFIG_DIR: configDir }, 'http://a.test', { refresh_token: 'r' });
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(configDir).mode & 0o777, 0o700);
  } finally {
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── AC-CLI-005: transparent refresh ──────────────────────────────────────────────────────────────

test('AC-CLI-005: an expired access token is refreshed before the call and the ROTATED refresh token is persisted', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url, { expires_at: Math.floor(Date.now() / 1000) - 10 });
    fake.state.accessValid.delete('access-1');
    const r = await runCli(['get', 'projects', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.json, [{ id: 'row-1' }]);
    const refresh = fake.requests.find((q) => q.path === '/auth/v1/oauth/token');
    assert.equal(new URLSearchParams(refresh.body).get('grant_type'), 'refresh_token');
    assert.equal(new URLSearchParams(refresh.body).get('client_id'), 'client-1');
    const saved = readCredentials({ PMO_CONFIG_DIR: configDir }, fake.url);
    assert.equal(saved.refresh_token, 'refresh-2', 'the rotated refresh token replaces the spent one');
    assert.equal(saved.access_token, 'access-2');
    assert.ok(saved.expires_at > Math.floor(Date.now() / 1000));
    const rest = fake.requests.find((q) => q.path === '/rest/v1/projects');
    assert.equal(rest.headers.authorization, 'Bearer access-2');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-005: a token the server rejects mid-life (401) is refreshed once and the call retried', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    fake.state.accessValid.delete('access-1');
    const r = await runCli(['get', 'projects', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    assert.equal(fake.state.refreshCount, 1);
    assert.equal(readCredentials({ PMO_CONFIG_DIR: configDir }, fake.url).refresh_token, 'refresh-2');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-005: a refused refresh (revoked / banned) clears nothing silently — it says sign in again', async () => {
  const fake = await fakeSupabase({
    handler: ({ url, send }) => {
      if (url.pathname === '/auth/v1/oauth/token') {
        send(400, { code: 400, error_code: 'user_banned', msg: 'Invalid Refresh Token: User Banned' });
        return true;
      }
      return false;
    },
  });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url, { expires_at: 0 });
    const r = await runCli(['get', 'projects', '--url', fake.url], { configDir });
    assert.equal(r.code, 1);
    assert.match(r.errJson.error.message, /pmo login/);
    assert.equal(r.errJson.error.code, 'user_banned');
    assert.equal(fake.requests.filter((q) => q.path.startsWith('/rest/')).length, 0);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── AC-CLI-004 (unit half): signed out ───────────────────────────────────────────────────────────

test('AC-CLI-004: with no stored session every data command refuses and says to sign in', async () => {
  const configDir = tmpDir();
  try {
    for (const argv of [['whoami'], ['get', 'projects'], ['create', 'tasks', '{}'], ['update', 'tasks', '--filter', 'id=eq.1', '{}']]) {
      const r = await runCli(argv, { configDir });
      assert.equal(r.code, 1, argv.join(' '));
      assert.match(r.errJson.error.message, /not signed in.*pmo login/i);
    }
  } finally {
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-004: logout with an EXPIRED access token refreshes first, then revokes with the fresh token', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url, { expires_at: 0 });
    fake.state.accessValid.delete('access-1');
    const r = await runCli(['logout', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    const refresh = fake.requests.find((q) => q.path === '/auth/v1/oauth/token');
    assert.equal(new URLSearchParams(refresh.body).get('refresh_token'), 'refresh-1');
    const call = fake.requests.find((q) => q.path === '/auth/v1/logout');
    assert.equal(call.headers.authorization, 'Bearer access-2', 'revoked with the refreshed token');
    assert.equal(readCredentials({ PMO_CONFIG_DIR: configDir }, fake.url), null);
    // The old refresh token is dead afterwards.
    const reuse = await fetch(`${fake.url}/auth/v1/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: 'refresh-1', client_id: 'client-1' }),
    });
    assert.equal(reuse.status, 400);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-004: when the server does not confirm the revoke, logout keeps the credentials and exits 1', async () => {
  const fake = await fakeSupabase({
    handler: ({ url, send }) => {
      if (url.pathname === '/auth/v1/logout') {
        send(500, { code: 500, msg: 'unavailable' });
        return true;
      }
      return false;
    },
  });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const r = await runCli(['logout', '--url', fake.url], { configDir });
    assert.equal(r.code, 1);
    assert.match(r.errJson.error.message, /kept/i);
    assert.equal(readCredentials({ PMO_CONFIG_DIR: configDir }, fake.url).refresh_token, 'refresh-1');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-004: a session the server already ended (refresh refused) is removed locally without a revoke call', async () => {
  const fake = await fakeSupabase({
    handler: ({ url, send }) => {
      if (url.pathname === '/auth/v1/oauth/token') {
        send(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
        return true;
      }
      return false;
    },
  });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url, { expires_at: 0 });
    const r = await runCli(['logout', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.json, { signed_out: true, url: fake.url, already_ended: true });
    assert.equal(fake.requests.filter((q) => q.path === '/auth/v1/logout').length, 0);
    assert.equal(readCredentials({ PMO_CONFIG_DIR: configDir }, fake.url), null);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-004: logout revokes this session only (scope=local) and removes it from the file', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    seedCredentials(configDir, 'http://127.0.0.1:1', { refresh_token: 'other' });
    const r = await runCli(['logout', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.json, { signed_out: true, url: fake.url });
    const call = fake.requests.find((q) => q.path === '/auth/v1/logout');
    assert.equal(call.search, '?scope=local');
    assert.equal(call.headers.authorization, 'Bearer access-1');
    assert.equal(readCredentials({ PMO_CONFIG_DIR: configDir }, fake.url), null);
    assert.equal(readCredentials({ PMO_CONFIG_DIR: configDir }, 'http://127.0.0.1:1').refresh_token, 'other');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── whoami ───────────────────────────────────────────────────────────────────────────────────────

test('AC-CLI-001: whoami reports the signed-in user and their PMO role from their own session', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const r = await runCli(['whoami', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.json, {
      url: fake.url,
      id: 'user-1',
      email: 'owner@example.test',
      full_name: 'Owner',
      role: 'Admin',
      status: 'active',
    });
    for (const q of fake.requests) {
      assert.equal(q.headers.apikey, 'test-publishable-key');
      assert.equal(q.headers.authorization, 'Bearer access-1', 'every call carries the user token, never a service key');
    }
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── AC-CLI-013: arguments → PostgREST ────────────────────────────────────────────────────────────

test('AC-CLI-013: --select, repeated --filter and --limit become a PostgREST query', () => {
  const q = buildQuery({ select: 'id,name', filters: ['status=eq.Leads', 'name=ilike.*Depot*'], limit: '5' });
  assert.equal(q.get('select'), 'id,name');
  assert.equal(q.get('status'), 'eq.Leads');
  assert.equal(q.get('name'), 'ilike.*Depot*');
  assert.equal(q.get('limit'), '5');
  assert.equal(buildQuery({ filters: ['archived_at=not.is.null'] }).get('archived_at'), 'not.is.null');
  assert.equal(buildQuery({ filters: ['id=in.(a,b)'] }).get('id'), 'in.(a,b)');
});

test('AC-CLI-013: malformed or smuggling arguments are refused', () => {
  assert.throws(() => buildQuery({ filters: ['status'] }), /col=op\.value/);
  assert.throws(() => buildQuery({ filters: ['status=Leads'] }), /operator/);
  assert.throws(() => buildQuery({ filters: ['status=drop.x'] }), /operator/);
  assert.throws(() => buildQuery({ filters: ['select=eq.x'] }), /reserved/);
  assert.throws(() => buildQuery({ filters: ['a&b=eq.x'] }), /column/);
  assert.throws(() => buildQuery({ limit: '-1' }), /limit/);
  assert.throws(() => buildQuery({ limit: 'ten' }), /limit/);
  // Embeds would read tables outside the allow-list — plain columns only.
  assert.throws(() => buildQuery({ select: '*,budget_lines(*)' }), /select/);
  assert.equal(buildQuery({ select: '*' }).get('select'), '*');
});

test('AC-CLI-013: get sends the query to the table under the user token and prints JSON', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const r = await runCli(['get', 'companies', '--select', 'id,name', '--filter', 'type=eq.Client', '--limit', '2', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    const call = fake.requests.find((q) => q.path === '/rest/v1/companies');
    const params = new URLSearchParams(call.search);
    assert.equal(params.get('select'), 'id,name');
    assert.equal(params.get('type'), 'eq.Client');
    assert.equal(params.get('limit'), '2');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-013: create reads JSON inline, from @file or from stdin (-)', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'row.json');
    fs.writeFileSync(file, JSON.stringify({ name: 'From file' }));
    let r = await runCli(['create', 'companies', `@${file}`, '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.json, [{ name: 'From file' }]);
    r = await runCli(['create', 'companies', '{"name":"Inline"}', '--url', fake.url], { configDir });
    assert.deepEqual(r.json, [{ name: 'Inline' }]);
    const posts = fake.requests.filter((q) => q.method === 'POST' && q.path === '/rest/v1/companies');
    assert.equal(posts.length, 2);
    assert.equal(posts[0].headers.prefer, 'return=representation');
    r = await runCli(['create', 'companies', '-', '--url', fake.url], {
      configDir,
      stdin: (async function* () {
        yield Buffer.from('[{"name":"From');
        yield Buffer.from(' stdin"}]');
      })(),
    });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.json, [[{ name: 'From stdin' }]], 'the fake echoes the posted body');
    r = await runCli(['create', 'companies', 'not json', '--url', fake.url], { configDir });
    assert.equal(r.code, 2);
    assert.match(r.errJson.error.message, /JSON/);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-013: update needs a filter, PATCHes the matched rows, and a zero-row result is an error', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    let r = await runCli(['update', 'tasks', '{"title":"x"}', '--url', fake.url], { configDir });
    assert.equal(r.code, 2);
    assert.match(r.errJson.error.message, /--filter/);
    r = await runCli(['update', 'tasks', '--filter', 'id=eq.t1', '{"title":"x"}', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    const patch = fake.requests.find((q) => q.method === 'PATCH');
    assert.equal(new URLSearchParams(patch.search).get('id'), 'eq.t1');
    r = await runCli(['update', 'tasks', '--filter', 'id=eq.missing', '{"title":"x"}', '--url', fake.url], { configDir });
    assert.equal(r.code, 1);
    assert.match(r.errJson.error.message, /no row/i);
    r = await runCli(['update', 'tasks', '--filter', 'id=eq.t1', '[{"title":"x"}]', '--url', fake.url], { configDir });
    assert.equal(r.code, 2, 'update takes one object, not a list');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-002: a database refusal is passed through verbatim as JSON with a non-zero exit', async () => {
  const fake = await fakeSupabase({ refuseWrite: true });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const r = await runCli(['create', 'project_milestones', '{"project_id":"p","name":"m"}', '--url', fake.url], { configDir });
    assert.equal(r.code, 1);
    assert.equal(r.errJson.error.status, 403);
    assert.equal(r.errJson.error.code, '42501');
    assert.match(r.errJson.error.message, /row-level security/);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── AC-CLI-009: allow-lists ──────────────────────────────────────────────────────────────────────

test('AC-CLI-009: the table allow-list is exactly the DD-API-3 entities', () => {
  assert.deepEqual([...ALLOWED_TABLES].sort(), [
    'companies',
    'contacts',
    'crm_activities',
    'meetings',
    'project_milestones',
    'projects',
    'tasks',
  ]);
});

test('AC-CLI-009: tables outside the allow-list are refused for every verb, before any network call', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    for (const argv of [
      ['get', 'budget_lines'],
      ['get', 'auth_users'],
      ['create', 'sales_invoices', '{}'],
      ['update', 'work_orders', '--filter', 'id=eq.1', '{}'],
      ['get', '../rpc/transition_project'],
    ]) {
      const r = await runCli([...argv, '--url', fake.url], { configDir });
      assert.equal(r.code, 2, argv.join(' '));
      assert.match(r.errJson.error.message, /not available/i);
    }
    assert.equal(fake.requests.length, 0);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-009: RPCs outside the allow-list are refused — no money, transition or budget-activation RPC', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    for (const name of ['transition_project', 'activate_budget_version', 'set_project_contract_value', 'create_payment', 'submit_sales_invoice']) {
      assert.equal(ALLOWED_RPCS.includes(name), false, name);
      const r = await runCli(['rpc', name, '{}', '--url', fake.url], { configDir });
      assert.equal(r.code, 2, name);
      assert.match(r.errJson.error.message, /not available/i);
    }
    assert.equal(fake.requests.length, 0);
    const ok = await runCli(['rpc', 'get_project_milestones', '{"p_project_id":"p1"}', '--url', fake.url], { configDir });
    assert.equal(ok.code, 0, ok.err);
    const call = fake.requests.find((q) => q.path === '/rest/v1/rpc/get_project_milestones');
    assert.deepEqual(JSON.parse(call.body), { p_project_id: 'p1' });
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── AC-CLI-014: profiles, read-only and narrowed ─────────────────────────────────────────────────

test('AC-CLI-014: profiles is readable only, through a fixed set of non-sensitive columns', () => {
  const commandOnly = ['m365_record_folder_sweeps', 'work_orders']; // read by dedicated commands (`pmo m365 status`, `pmo material load`) with fixed selects, not through `pmo get`
  assert.deepEqual(
    Object.keys(READ_ONLY_TABLES).sort(),
    ['profiles', 'external_domain_ownership', ...OPERATOR_READ_TABLES.filter((t) => !commandOnly.includes(t))].sort());
  assert.deepEqual(READ_ONLY_TABLES.profiles, ['id', 'full_name', 'role', 'title', 'status']);
  assert.equal(ALLOWED_TABLES.includes('profiles'), false, 'profiles is not writable');
});

test('AC-CLI-014: get profiles selects only the non-sensitive columns by default, and a narrower --select is allowed', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    let r = await runCli(['get', 'profiles', '--filter', 'role=eq.Engineer', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    let call = fake.requests.findLast((q) => q.path === '/rest/v1/profiles');
    assert.equal(new URLSearchParams(call.search).get('select'), 'id,full_name,role,title,status');
    assert.equal(new URLSearchParams(call.search).get('role'), 'eq.Engineer');
    r = await runCli(['get', 'profiles', '--select', 'id,full_name', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    call = fake.requests.findLast((q) => q.path === '/rest/v1/profiles');
    assert.equal(new URLSearchParams(call.search).get('select'), 'id,full_name');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-014: other profile columns cannot be selected or filtered on (no email lookups)', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    for (const args of [
      ['--select', '*'],
      ['--select', 'id,email'],
      ['--select', 'locale'],
      ['--filter', 'email=eq.someone@example.test'],
      ['--filter', 'manager_id=eq.x'],
    ]) {
      const r = await runCli(['get', 'profiles', ...args, '--url', fake.url], { configDir });
      assert.equal(r.code, 2, args.join(' '));
      assert.match(r.errJson.error.message, /profiles/);
    }
    assert.equal(fake.requests.length, 0);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLI-014: profiles cannot be created or updated from the CLI', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    for (const argv of [
      ['create', 'profiles', '{"full_name":"X"}'],
      ['update', 'profiles', '--filter', 'id=eq.user-1', '{"role":"Admin"}'],
    ]) {
      const r = await runCli([...argv, '--url', fake.url], { configDir });
      assert.equal(r.code, 2, argv.join(' '));
      assert.match(r.errJson.error.message, /profiles is read-only/);
    }
    assert.equal(fake.requests.length, 0);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── AC-CLI-007: no delete ────────────────────────────────────────────────────────────────────────

test('AC-CLI-007: the CLI offers no delete — no verb, no DELETE request, a clear refusal', async () => {
  assert.deepEqual([...COMMANDS].sort(), ['accounts', 'archive', 'attribution', 'bid', 'budgets', 'connect', 'correct', 'create', 'documents', 'equipment', 'erp', 'get', 'load', 'login', 'logout', 'm365', 'material', 'org', 'purchases', 'rpc', 'stage-date', 'stages', 'tm', 'update', 'whoami']);
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    for (const verb of ['delete', 'rm', 'remove', 'destroy']) {
      const r = await runCli([verb, 'tasks', '--filter', 'id=eq.1', '--url', fake.url], { configDir });
      assert.equal(r.code, 2, verb);
      assert.match(r.errJson.error.message, /^The PMO CLI offers no delete/);
    }
    assert.equal(fake.requests.filter((q) => q.method === 'DELETE').length, 0);
    assert.equal(fake.requests.length, 0);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── AC-CLI-010: contract value + project status ──────────────────────────────────────────────────

test('AC-CLI-010: contract_value is refused in any create or update payload', () => {
  assert.throws(() => guardWritePayload('projects', { name: 'X', contract_value: 5 }, 'create'), /contract_value/);
  assert.throws(() => guardWritePayload('projects', [{ name: 'A' }, { name: 'B', contract_value: 0 }], 'create'), /contract_value/);
  assert.throws(() => guardWritePayload('projects', { contract_value: 1 }, 'update'), /contract_value/);
  assert.throws(() => guardWritePayload('tasks', { contract_value: 1 }, 'update'), /contract_value/);
});

test('AC-CLI-010: a project status change is refused; creation only as Leads or Internal Project', () => {
  assert.throws(() => guardWritePayload('projects', { status: 'Ongoing Project' }, 'update'), /status/);
  assert.throws(() => guardWritePayload('projects', { status: 'Leads' }, 'update'), /status/);
  assert.throws(() => guardWritePayload('projects', { name: 'X', status: 'Won, Pending KoM' }, 'create'), /Leads|Internal Project/);
  assert.doesNotThrow(() => guardWritePayload('projects', { name: 'X', status: 'Leads' }, 'create'));
  assert.doesNotThrow(() => guardWritePayload('projects', { name: 'X', status: 'Internal Project' }, 'create'));
  assert.doesNotThrow(() => guardWritePayload('projects', { name: 'X' }, 'create'));
  assert.doesNotThrow(() => guardWritePayload('projects', { name: 'Renamed' }, 'update'));
  // Other tables keep their own status columns (tasks, meetings) — only the project lifecycle is closed.
  assert.doesNotThrow(() => guardWritePayload('tasks', { status: 'Done' }, 'update'));
});

test('AC-CLI-010: archived_at cannot be set or cleared from the CLI (archiving stays in the app)', () => {
  assert.throws(() => guardWritePayload('tasks', { archived_at: '2026-01-01T00:00:00Z' }, 'update'), /archived_at/);
  assert.throws(() => guardWritePayload('projects', { archived_at: null }, 'update'), /archived_at/);
  assert.throws(() => guardWritePayload('companies', [{ name: 'A', archived_at: '2026-01-01' }], 'create'), /archived_at/);
});

test('AC-CLI-010: the refusal happens before any request reaches the server', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    let r = await runCli(['create', 'projects', '{"name":"X","contract_value":100}', '--url', fake.url], { configDir });
    assert.equal(r.code, 2);
    assert.match(r.errJson.error.message, /contract_value/);
    r = await runCli(['update', 'projects', '--filter', 'id=eq.p1', '{"status":"Ongoing Project"}', '--url', fake.url], { configDir });
    assert.equal(r.code, 2);
    assert.match(r.errJson.error.message, /status/);
    assert.equal(fake.requests.length, 0);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── L5: no redirects ─────────────────────────────────────────────────────────────────────────────

test('AC-CLI-008: the CLI never follows an HTTP redirect with the user token', async () => {
  const fake = await fakeSupabase({
    handler: ({ url, res }) => {
      if (url.pathname === '/rest/v1/projects') {
        res.writeHead(302, { location: '/elsewhere' });
        res.end();
        return true;
      }
      return false;
    },
  });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const r = await runCli(['get', 'projects', '--url', fake.url], { configDir });
    assert.equal(r.code, 1);
    assert.equal(fake.requests.filter((q) => q.path === '/elsewhere').length, 0, 'the redirect was not followed');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── AC-CLI-015: the CLI and the database agree on the API client surface ─────────────────────────

/** One list from the LATEST migration that defines public.api_client_request_guard() (AC-CLI-015, AC-CSD-014). */
function guardList(name) {
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'supabase', 'migrations');
  const latest = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .filter((f) => /function public\.api_client_request_guard\(\)/.test(fs.readFileSync(path.join(dir, f), 'utf8')))
    .pop();
  assert.ok(latest, 'a migration defines public.api_client_request_guard()');
  const sql = fs.readFileSync(path.join(dir, latest), 'utf8');
  const m = sql.match(new RegExp(`(?<![a-z_])${name}\\s+constant\\s+text\\[\\]\\s*:=\\s*array\\[([^\\]]*)\\]`));
  assert.ok(m, `${name} is declared in ${latest}`);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
}

test('AC-CLI-015: the CLI allow-lists match the database guard (latest migration defining api_client_request_guard)', () => {
  assert.deepEqual(guardList('write_tables'), [...ALLOWED_TABLES].sort());
  assert.deepEqual(guardList('read_only_tables'), ['external_domain_ownership', 'profiles']);
  assert.deepEqual(guardList('operator_read_tables'), [...OPERATOR_READ_TABLES].sort());
  assert.deepEqual(guardList('operator_read_rpcs'), [...OPERATOR_READ_RPCS].sort());
  assert.deepEqual(guardList('rpcs'), [...ALLOWED_RPCS].sort());
  assert.deepEqual(guardList('stage_admin_tables'), [...STAGE_ADMIN_TABLES].sort());
  assert.deepEqual(guardList('stage_admin_rpcs'), [...STAGE_ADMIN_RPCS].sort());
});

test('AC-DOC-CLI-019: the CLI document-register write tier matches the guard tier (#1857)', () => {
  assert.deepEqual(guardList('document_write_tables'), [...DOCUMENT_WRITE_TABLES].sort());
  assert.deepEqual([...DOCUMENT_WRITE_TABLES], ['project_documents']);
  assert.equal(ALLOWED_TABLES.includes('project_documents'), false, 'project_documents is not in the ordinary write tier, which any role may use');
});

test('AC-TVC-007: the CLI active-Admin rpc tier matches the guard tier', () => {
  assert.deepEqual(guardList('admin_cli_rpcs'), [...ADMIN_RPCS].sort());
  assert.deepEqual([...ADMIN_RPCS], ['recategorise_budget_lines', 'list_account_reconciliation', 'dispose_account_reconciliation', 'load_work_order_opening', 'load_stock_opening', 'reverse_opening_balance', 'opening_balance_report', 'preview_stock_opening_history', 'load_stock_opening_history', 'import_work_orders', 'om_material_config', 'om_material_import', 'om_material_set_scale', 'load_work_order_history', 'reverse_work_order_history', 'work_order_history_report']);
  for (const name of ADMIN_RPCS) {
    assert.equal(ALLOWED_RPCS.includes(name), false, `${name} is Admin-only, not in the ordinary tier`);
    assert.equal(LOAD_RPCS.includes(name), false, `${name} is not a load-only RPC`);
  }
});

test('account recovery RPCs send exact arguments', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    for (const [name, args] of [
      ['list_account_reconciliation', {}],
      ['dispose_account_reconciliation', { p_id: '12345678-1234-1234-1234-123456789abc', p_reason: 'Verified absent in ERP', p_absent: true }],
    ]) {
      const result = await runCli(['rpc', name, JSON.stringify(args), '--url', fake.url], { configDir });
      assert.equal(result.code, 0, result.err);
      const call = fake.requests.find((q) => q.path === `/rest/v1/rpc/${name}`);
      assert.equal(call.method, 'POST');
      assert.deepEqual(JSON.parse(call.body), args);
    }
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-TVC-007: pmo rpc recategorise_budget_lines posts the lines and target category unchanged', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const args = { p_line_ids: ['l1', 'l2'], p_category: 'Vehicle' };
    const r = await runCli(['rpc', 'recategorise_budget_lines', JSON.stringify(args), '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    const call = fake.requests.find((q) => q.path === '/rest/v1/rpc/recategorise_budget_lines');
    assert.equal(call.method, 'POST');
    assert.deepEqual(JSON.parse(call.body), args);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CQ-018: contract lines are in the load tier only, never the ordinary allow-list', () => {
  assert.ok(LOAD_TABLES.includes('boq_items'));
  assert.equal(ALLOWED_TABLES.includes('boq_items'), false);
  assert.equal(Object.hasOwn(READ_ONLY_TABLES, 'boq_items'), false);
});

test('AC-CSD-014: the CLI load tier matches the guard admin tier', () => {
  assert.deepEqual(guardList('admin_write_tables'), [...LOAD_TABLES].sort());
  assert.deepEqual(guardList('admin_rpcs'), [...LOAD_RPCS].sort());
  assert.deepEqual(READ_ONLY_TABLES.external_domain_ownership, ['domain', 'external_tier']);
});

test('AC-CLICOR-015 (CLI half; the guard is pgTAP supabase/tests/0899_cli_guard_history_corrections.test.sql): pmo correct tables and columns match 0899', () => {
  assert.deepEqual(guardList('correction_patch_tables'), [...CORRECT_ADMIN_PATCH_TABLES].sort());
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'supabase', 'migrations');
  const sql = fs.readFileSync(path.join(dir, '0899_cli_guard_history_corrections.sql'), 'utf8');
  for (const spec of Object.values(CORRECTABLE).filter((c) => CORRECT_ADMIN_PATCH_TABLES.includes(c.table))) {
    const m = sql.match(new RegExp(`create trigger ${spec.table}_00_api_client_columns[^;]*?api_client_restrict_patch_columns\\(([^)]*)\\)`));
    assert.ok(m, `${spec.table} has the 0899 column trigger`);
    const allowed = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
    for (const [field, def] of Object.entries(spec.fields)) {
      assert.ok(allowed.includes(def.column ?? field), `${spec.table}.${def.column ?? field} is allowed by 0899`);
    }
  }
});

test('usage: no command or --help prints usage JSON and exits 2 / 0', async () => {
  const configDir = tmpDir();
  try {
    let r = await runCli([], { configDir });
    assert.equal(r.code, 2);
    assert.match(r.err, /usage/i);
    r = await runCli(['--help'], { configDir });
    assert.equal(r.code, 0);
    assert.match(r.out, /pmo login/);
  } finally {
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});



test('AC-EC-004 projects accept end_client_id and send it in the body like any project column (#758)', async () => {
  const assert = (await import('node:assert/strict')).default;
  const { guardWritePayload } = await import('./pmo.mjs');
  // The CLI write guard must NOT refuse a project payload naming end_client_id (create or update),
  // and the field passes through the generic write path unchanged.
  assert.doesNotThrow(() =>
    guardWritePayload('projects', { name: 'D', status: 'Leads', end_client_id: '75800000-0000-0000-0000-0000000000a1' }, 'create'),
  );
  assert.doesNotThrow(() =>
    guardWritePayload('projects', { end_client_id: '75800000-0000-0000-0000-0000000000a1' }, 'update'),
  );
});


test('operator commands call only the intended ERP, document-link, and M365 read surfaces', async () => {
  const fake = await fakeSupabase({ handler: ({ url, res, body }) => {
    if (url.pathname === '/functions/v1/external-set-company') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(url.searchParams.get('x') ? {} : { ok: true, projects: [] })); return true;
    }
    if (url.pathname === '/rest/v1/rpc/link_m365_documents_batch') {
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ dry_run: JSON.parse(body || '{}').p_dry_run })); return true;
    }
    if (url.pathname === '/functions/v1/m365-token-custody') {
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ connected: false })); return true;
    }
    return false;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const link = await runCli(['documents', 'link', '-', '--dry-run', '--url', fake.url], { configDir, stdin: (async function* () { yield '[{"project_id":"00000000-0000-0000-0000-000000000001","drive_id":"d","item_id":"i","web_url":"https://example.test/item","name":"Folder","kind":"folder"}]'; })() });
    assert.equal(link.code, 0, link.err);
    const linkCall = fake.requests.find((r) => r.path === '/rest/v1/rpc/link_m365_documents_batch');
    assert.equal(JSON.parse(linkCall.body).p_dry_run, true);
    assert.equal(JSON.parse(linkCall.body).p_rows.length, 1);
    const list = await runCli(['documents', 'list', '--project', '00000000-0000-0000-0000-000000000001', '--url', fake.url], { configDir });
    assert.equal(list.code, 0, list.err);
    assert.equal(fake.requests.some((r) => r.path === '/rest/v1/project_documents'), true);
    const status = await runCli(['m365', 'status', '--url', fake.url], { configDir });
    assert.equal(status.code, 0, status.err);
    assert.equal(status.json.connection.connected, false);
    const readiness = await runCli(['erp', 'readiness', '--url', fake.url], { configDir });
    assert.equal(readiness.code, 0, readiness.err);
    assert.equal(fake.requests.some((r) => r.path === '/functions/v1/external-set-company'), true);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('operator reads: budget lines are readable, the stored login key replaces PMO_SUPABASE_KEY, writes stay refused', async () => {
  const fake = await fakeSupabase(); const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url, { publishable_key: 'stored-key' });
    const r = await runCli(['get', 'budget_line_items', '--url', fake.url], { configDir, env: { PMO_SUPABASE_KEY: undefined } });
    assert.equal(r.code, 0, r.err);
    const q = fake.requests.find((x) => x.path === '/rest/v1/budget_line_items');
    assert.equal(q.headers.apikey, 'stored-key');
    assert.match(q.search, /select=id%2Cbudget_version_id%2Ccategory/);
    const w = await runCli(['create', 'budget_line_items', '{}', '--url', fake.url], { configDir });
    assert.equal(w.code, 2);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('erp verify-links sends the verify-links setup action; unknown actions are refused before any request', async () => {
  const fake = await fakeSupabase({ handler: ({ url, res }) => {
    if (url.pathname === '/functions/v1/external-set-company') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ checked: 1, mismatches: [] })); return true; }
    return false;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const ok = await runCli(['erp', 'verify-links', '--url', fake.url], { configDir });
    assert.equal(ok.code, 0, ok.err);
    assert.deepEqual(ok.json, { checked: 1, mismatches: [] });
    assert.deepEqual(JSON.parse(fake.requests.find((x) => x.path === '/functions/v1/external-set-company').body), { tier: 'erpnext', setupAction: 'verify-links' });
    const before = fake.requests.length;
    const bad = await runCli(['erp', 'save-defaults', '--url', fake.url], { configDir });
    assert.equal(bad.code, 2); assert.equal(fake.requests.length, before);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

// The responses are the ones the real handler is tested to return (connect.stock.test.ts pins the same file), and the fake
// refuses a body field the handler does not read, so this test cannot agree with the CLI against the server.
const STOCK_SHAPES = JSON.parse(fs.readFileSync(new URL('../supabase/functions/external-set-company/stockSetupResponses.fixture.json', import.meta.url), 'utf8'));

test('AC-OSP-001 CLI completes bulk stock setup and reports unresolved rows', async () => {
  const seen = [];
  const fake = await fakeSupabase({ handler: ({ url, body, res }) => {
    if (url.pathname !== '/functions/v1/external-set-company') return false;
    const payload = JSON.parse(body || '{}');
    seen.push(payload);
    const send = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); return true; };
    const fields = STOCK_SHAPES.bodyFields[payload.setupAction];
    const extra = fields ? Object.keys(payload).filter((k) => !fields.includes(k)) : [];
    if (!fields || extra.length) return send(400, { error: `the server does not read ${extra.join(', ') || payload.setupAction}` });
    if (payload.setupAction === 'stock-propose') return send(200, STOCK_SHAPES.propose);
    if (payload.setupAction === 'stock-list') {
      const third = { ...STOCK_SHAPES.list.proposals[1], id: 'prop-3', pmo_name: 'Annex Store' };
      return payload.afterId === 'prop-2'
        ? send(200, { ...STOCK_SHAPES.list, proposals: [third], nextAfterId: null })
        : send(200, { ...STOCK_SHAPES.list, nextAfterId: 'prop-2' });
    }
    if (payload.setupAction === 'accept-proposals') return send(200, STOCK_SHAPES.accept[payload.kind]);
    if (payload.setupAction === 'decide-review') return send(200, { ok: true, id: payload.id, choice: payload.choice });
    return false;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);

    // 1. propose: the counts the server reports, per kind
    const prop = await runCli(['connect', 'stock', 'propose', '--tier', 'odoo', '--url', fake.url], { configDir });
    assert.equal(prop.code, 0, prop.err);
    assert.match(prop.out, /run-1/);
    assert.match(prop.out, /Staged: stock_item=1, stock_warehouse=1/);
    assert.match(prop.out, /stock_item: link=1, review=0/);

    // 2. list pages on nextAfterId and prints the server's own fields
    const list = await runCli(['connect', 'stock', 'list', '--tier', 'odoo', '--url', fake.url], { configDir });
    assert.equal(list.code, 0, list.err);
    assert.match(list.out, /Stock proposals for tier odoo:/);
    assert.match(list.out, /stock_warehouse: link=0, review=1/);
    assert.match(list.out, /Portland Cement/);
    assert.match(list.out, /ITEM-01/);
    assert.match(list.out, /No matching record was found in the ERP; it stays only in PMO\./);
    assert.match(list.out, /Annex Store/);
    const listCalls = seen.filter((x) => x.setupAction === 'stock-list');
    assert.equal(listCalls.length, 2);
    assert.equal(listCalls[1].afterId, 'prop-2');

    const listJson = await runCli(['connect', 'stock', 'list', '--tier', 'odoo', '--json', '--url', fake.url], { configDir });
    assert.equal(listJson.code, 0, listJson.err);
    assert.ok(listJson.json.proposals.length >= 2);

    // 3. accept without --confirm changes nothing: it reads the list counts and never calls accept
    const acceptBefore = seen.filter((x) => x.setupAction === 'accept-proposals').length;
    const acceptDry = await runCli(['connect', 'stock', 'accept', '--tier', 'odoo', '--url', fake.url], { configDir });
    assert.equal(acceptDry.code, 0, acceptDry.err);
    assert.match(acceptDry.out, /Preview: 1 would be linked, 1 need a decision/);
    assert.match(acceptDry.out, /Pass --confirm to apply/);
    assert.equal(seen.filter((x) => x.setupAction === 'accept-proposals').length, acceptBefore);

    // 4. accept with --confirm: one call per stock kind, never every kind
    const acceptConfirm = await runCli(['connect', 'stock', 'accept', '--tier', 'odoo', '--confirm', '--url', fake.url], { configDir });
    assert.equal(acceptConfirm.code, 0, acceptConfirm.err);
    assert.deepEqual(seen.filter((x) => x.setupAction === 'accept-proposals').slice(acceptBefore).map((x) => x.kind), ['stock_item', 'stock_warehouse']);
    assert.match(acceptConfirm.out, /Applied: 3 linked, 1 stay open/);

    // 5. resolve (dry run by default)
    const resDry = await runCli(['connect', 'stock', 'resolve', '--tier', 'odoo', '--proposal', 'prop-item-2', '--pmo', 'pmo-item-2', '--external', '102', '--url', fake.url], { configDir });
    assert.equal(resDry.code, 0, resDry.err);
    assert.match(resDry.out, /Dry run: would resolve proposal prop-item-2/);

    // 6. resolve with --confirm
    const resConfirm = await runCli(['connect', 'stock', 'resolve', '--tier', 'odoo', '--proposal', 'prop-item-2', '--pmo', 'pmo-item-2', '--external', '102', '--confirm', '--url', fake.url], { configDir });
    assert.equal(resConfirm.code, 0, resConfirm.err);
    assert.match(resConfirm.out, /Resolved proposal prop-item-2/);

    // 7. dismiss (dry run by default)
    const disDry = await runCli(['connect', 'stock', 'dismiss', '--proposal', 'prop-item-2', '--url', fake.url], { configDir });
    assert.equal(disDry.code, 0, disDry.err);
    assert.match(disDry.out, /Dry run: would dismiss proposal prop-item-2/);

    // 8. dismiss with --confirm
    const disConfirm = await runCli(['connect', 'stock', 'dismiss', '--proposal', 'prop-item-2', '--confirm', '--url', fake.url], { configDir });
    assert.equal(disConfirm.code, 0, disConfirm.err);
    assert.match(disConfirm.out, /Dismissed proposal prop-item-2/);

    // 9. Guard refusals
    const bad1 = await runCli(['connect', 'stock', 'propose', '--url', fake.url], { configDir });
    assert.equal(bad1.code, 2);
    const bad2 = await runCli(['connect', 'invalid', 'propose', '--url', fake.url], { configDir });
    assert.equal(bad2.code, 2);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('documents link reads a CSV file, sends one batch, and rejects unknown columns before any request', async () => {
  const fake = await fakeSupabase({ handler: ({ url, res }) => {
    if (url.pathname === '/rest/v1/rpc/link_m365_documents_batch') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ dry_run: false, results: [] })); return true; }
    return false;
  } });
  const configDir = tmpDir(); const file = path.join(configDir, 'links.csv'); const bad = path.join(configDir, 'bad.csv');
  try {
    seedCredentials(configDir, fake.url);
    fs.writeFileSync(file, 'project_id,drive_id,item_id,web_url,name,kind\n00000000-0000-0000-0000-000000000001,d,i,https://example.test/x,Plan,file\n');
    const ok = await runCli(['documents', 'link', file, '--url', fake.url], { configDir });
    assert.equal(ok.code, 0, ok.err);
    const body = JSON.parse(fake.requests.find((x) => x.path === '/rest/v1/rpc/link_m365_documents_batch').body);
    assert.equal(body.p_dry_run, false);
    assert.deepEqual(body.p_rows, [{ project_id: '00000000-0000-0000-0000-000000000001', drive_id: 'd', item_id: 'i', web_url: 'https://example.test/x', name: 'Plan', kind: 'file' }]);
    fs.writeFileSync(bad, 'project_id,secret\nx,y\n');
    const before = fake.requests.length;
    const refused = await runCli(['documents', 'link', bad, '--url', fake.url], { configDir });
    assert.equal(refused.code, 2); assert.equal(fake.requests.length, before);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('privileged keys are refused from every source and never saved', async () => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const serviceJwt = `${b64({ alg: 'HS256' })}.${b64({ role: 'service_role' })}.sig`;
  const anonJwt = `${b64({ alg: 'HS256' })}.${b64({ role: 'anon' })}.sig`;
  const fake = await fakeSupabase(); const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    for (const [label, argv, env] of [
      ['secret key in env', ['get', 'projects'], { PMO_SUPABASE_KEY: 'sb_secret_abc' }],
      ['service_role jwt in env', ['get', 'projects'], { PMO_SUPABASE_KEY: serviceJwt }],
      ['service_role jwt via --key', ['get', 'projects', '--key', serviceJwt], {}],
      ['secret key at login', ['login', '--no-browser', '--timeout', '1'], { PMO_SUPABASE_KEY: 'sb_secret_abc' }],
    ]) {
      const r = await runCli([...argv, '--url', fake.url], { configDir, env });
      assert.equal(r.code, 2, label);
      assert.match(r.err, /secret \(service-role\) key/, label);
    }
    assert.equal(fake.requests.length, 0, 'nothing was sent with a privileged key');
    seedCredentials(configDir, fake.url, { publishable_key: serviceJwt });
    const stored = await runCli(['get', 'projects', '--url', fake.url], { configDir, env: { PMO_SUPABASE_KEY: undefined } });
    assert.equal(stored.code, 2, 'a stored privileged key is refused too');
    seedCredentials(configDir, fake.url);
    const ok = await runCli(['get', 'projects', '--url', fake.url], { configDir, env: { PMO_SUPABASE_KEY: anonJwt } });
    assert.equal(ok.code, 0, ok.err);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('documents link validates all targets and refuses malformed rows before network calls', async () => {
  const fake = await fakeSupabase(); const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const r = await runCli(['documents','link','[{"project_id":"p","budget_version_id":"b","drive_id":"d","item_id":"i","web_url":"x","name":"n","kind":"file"}]','--url',fake.url], { configDir });
    assert.equal(r.code, 2); assert.equal(fake.requests.length, 0);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-004 #1325: project short names travel independently through authenticated create, select, filtered update and clear', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const create = await runCli(['create', 'projects', JSON.stringify({ name: 'Contractual Delivery Title', status: 'Leads', short_name: 'Depot' }), '--url', fake.url], { configDir });
    assert.equal(create.code, 0, create.err);
    assert.deepEqual(create.json, [{ name: 'Contractual Delivery Title', status: 'Leads', short_name: 'Depot' }]);
    const created = fake.requests.find((call) => call.method === 'POST' && call.path === '/rest/v1/projects');
    assert.deepEqual(JSON.parse(created.body), { name: 'Contractual Delivery Title', status: 'Leads', short_name: 'Depot' });

    const get = await runCli(['get', 'projects', '--select', 'id,name,short_name', '--filter', 'id=eq.project-1', '--url', fake.url], { configDir });
    assert.equal(get.code, 0, get.err);
    assert.deepEqual(get.json, [{ id: 'row-1' }]);
    const selected = fake.requests.find((call) => call.method === 'GET' && call.path === '/rest/v1/projects');
    const selectedParams = new URLSearchParams(selected.search);
    assert.equal(selectedParams.get('select'), 'id,name,short_name');
    assert.equal(selectedParams.get('id'), 'eq.project-1');

    const update = await runCli(['update', 'projects', '--filter', 'id=in.(project-1,project-2)', '{"short_name":"Depot Two"}', '--url', fake.url], { configDir });
    assert.equal(update.code, 0, update.err);
    assert.deepEqual(update.json, [{ short_name: 'Depot Two' }]);
    const patch = fake.requests.find((call) => call.method === 'PATCH' && call.path === '/rest/v1/projects');
    assert.equal(new URLSearchParams(patch.search).get('id'), 'in.(project-1,project-2)');
    assert.deepEqual(JSON.parse(patch.body), { short_name: 'Depot Two' });
    assert.equal(Object.hasOwn(JSON.parse(patch.body), 'name'), false);

    const clear = await runCli(['update', 'projects', '--filter', 'id=eq.project-1', '{"short_name":null}', '--url', fake.url], { configDir });
    assert.equal(clear.code, 0, clear.err);
    assert.deepEqual(clear.json, [{ short_name: null }]);
    assert.deepEqual(JSON.parse(fake.requests.findLast((call) => call.method === 'PATCH').body), { short_name: null });

    const denied = await runCli(['update', 'projects', '--filter', 'id=eq.missing', '{"short_name":"No row"}', '--url', fake.url], { configDir });
    assert.equal(denied.code, 1);
    assert.match(denied.errJson.error.message, /No row was updated/i);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('company short name crosses the CLI write seam separately from its legal name (references AC-NICK-003)', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const create = await runCli(['create', 'companies', '{"name":"Example Legal Company","type":"Client","short_name":"Example"}', '--url', fake.url], { configDir });
    assert.equal(create.code, 0, create.err);
    assert.deepEqual(create.json, [{ name: 'Example Legal Company', type: 'Client', short_name: 'Example' }]);
    const update = await runCli(['update', 'companies', '--filter', 'id=eq.c1', '{"short_name":"Example Two"}', '--url', fake.url], { configDir });
    assert.equal(update.code, 0, update.err);
    assert.deepEqual(update.json, [{ short_name: 'Example Two' }]);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CSD-016: get/create/rpc refuse the load tier before any request and point to pmo load', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    for (const argv of [
      ['rpc', 'transition_project', '{}'],
      ['rpc', 'set_project_contract_value', '{}'],
      ['create', 'budget_versions', '{}'],
      // AC-CQ-018: contract lines (boq_items) are load-only too — no generic get/create/update.
      ['get', 'boq_items'],
      ['create', 'boq_items', '{}'],
      ['update', 'boq_items', '--filter', 'id=eq.1', '{}'],
    ]) {
      const r = await runCli([...argv, '--url', fake.url], { configDir });
      assert.equal(r.code, 2, argv.join(' '));
      assert.match(r.errJson.error.message, /not available|read-only/i);
      if (argv[1] === 'boq_items' || argv[0] === 'rpc') assert.match(r.errJson.error.message, /pmo load/);
      if (/boq_items/.test(argv[1] ?? '') && !argv[0].startsWith('rpc')) {
        assert.match(r.errJson.error.message, /draft budgets and contract lines/);
      }
    }
    assert.equal(fake.requests.length, 0);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── #796 pmo load ────────────────────────────────────────────────────────────────────────────────

const LOAD_FILE = {
  companies: [{ name: 'Client Legal A', short_name: 'A' }],
  projects: [{ code: 'ORG-001', name: 'Plant upgrade', client: 'Client Legal A', stage: 'Quotation Submitted', contract_value: 1000, tax_treatment: 'exclusive', tax_amount: 110 }],
};

function writeLoadFile(dir, doc = LOAD_FILE) {
  const file = path.join(dir, 'load.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  return file;
}

/** PostgREST GETs answer no rows; the caller's profile has `role` / `status`. */
const emptyDbAs = (role, status = 'active') => ({ url, req, send }) => {
  if (url.pathname === '/rest/v1/profiles') {
    send(200, [{ full_name: 'Owner', role, status }]);
    return true;
  }
  if (url.pathname.startsWith('/rest/v1/') && req.method === 'GET') {
    send(200, []);
    return true;
  }
  return false;
};

test('AC-CSD-001: pmo load refuses anyone but an active Admin, before any write', async () => {
  for (const [role, status] of [['Project Manager', 'active'], ['Admin', 'disabled']]) {
    const fake = await fakeSupabase({ handler: emptyDbAs(role, status) });
    const configDir = tmpDir();
    try {
      seedCredentials(configDir, fake.url);
      const r = await runCli(['load', writeLoadFile(configDir), '--url', fake.url], { configDir });
      assert.equal(r.code, 2, r.err);
      assert.match(r.errJson.error.message, /active Admin/);
      assert.deepEqual(fake.requests.filter((q) => q.method !== 'GET').map((q) => q.path), []);
    } finally {
      await fake.close();
      fs.rmSync(configDir, { recursive: true, force: true });
    }
  }
});

test('AC-CSD-002: pmo load lists every problem in an invalid file and sends nothing', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const bad = { projects: [{ name: 'X', client: 'A', stage: 'Won, Pending KoM' }, { name: 'Y', stage: 'Sold' }] };
    const r = await runCli(['load', writeLoadFile(configDir, bad), '--url', fake.url], { configDir });
    assert.equal(r.code, 2);
    assert.equal(r.errJson.error.code, 'invalid_load_file');
    assert.equal(r.errJson.error.details.length, 5);
    assert.equal(fake.requests.length, 0);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CSD-014: pmo load refuses a won stage with no contract value and writes nothing, even beside loadable rows', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const mixed = { projects: [
      { name: 'Early bid', client: 'A', stage: 'Leads' },
      { name: 'Running job', client: 'A', stage: 'Ongoing Project', contract_value: 10, tax_treatment: 'exclusive', tax_amount: 0, customer_contract_ref: 'PO-1', contract_date: '2025-01-15' },
      { name: 'Won, no value', client: 'A', stage: 'Won, Pending KoM', customer_contract_ref: 'PO-2', contract_date: '2025-01-15' },
    ] };
    const r = await runCli(['load', writeLoadFile(configDir, mixed), '--url', fake.url], { configDir });
    assert.equal(r.code, 2);
    assert.equal(r.errJson.error.code, 'invalid_load_file');
    assert.deepEqual(r.errJson.error.details, ['projects[2] (Won, no value | A): "contract_value" is required to load a won project']);
    assert.deepEqual(fake.requests, [], 'not even a read: the refusal is before any request, so no row of the file is half-loaded');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CQ-016: invalid contract-line bounds stop preflight before any request', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const bad = { projects: [{ code: 'C-1', name: 'Project', client: 'Client', stage: 'Leads', contract_lines: [
      { key: 'K'.repeat(501), item_code: 'SVC', description: 'Service', unit: 'hour', quantity: 1, rate: 1, line_no: 2147483648 },
    ] }] };
    const r = await runCli(['load', writeLoadFile(configDir, bad), '--dry-run', '--url', fake.url], { configDir });
    assert.equal(r.code, 2);
    assert.equal(r.errJson.error.code, 'invalid_load_file');
    assert.deepEqual(fake.requests, []);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CSD-003: pmo load --dry-run sends only reads and prints the planned actions', async () => {
  const fake = await fakeSupabase({ handler: emptyDbAs('Admin') });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const r = await runCli(['load', writeLoadFile(configDir), '--dry-run', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.json.dry_run, true);
    assert.deepEqual(r.json.actions.map((a) => a.kind), ['company.create', 'project.create', 'project.contract_value', 'project.transition']);
    assert.equal(r.json.counts['project.transition'], 1);
    assert.deepEqual(fake.requests.filter((q) => q.method !== 'GET').map((q) => `${q.method} ${q.path}`), []);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('#2221: ERP-owned missing supplier is created through adapter-dispatch as a supplier', async () => {
  const handler = (ctx) => {
    if (ctx.url.pathname === '/rest/v1/profiles') return ctx.send(200, [{ full_name: 'Owner', role: 'Admin', status: 'active' }]), true;
    if (ctx.url.pathname === '/rest/v1/external_domain_ownership') return ctx.send(200, [{ domain: 'companies', external_tier: 'erpnext' }]), true;
    if (ctx.url.pathname === '/rest/v1/companies' && ctx.req.method === 'GET') return ctx.send(200, []), true;
    if (ctx.url.pathname === '/functions/v1/adapter-dispatch') {
      const command = JSON.parse(ctx.body);
      assert.deepEqual({ name: command.record.name, type: command.record.type, erp_doc_kind: command.record.erp_doc_kind }, {
        name: 'Supplier Legal X', type: 'Vendor', erp_doc_kind: 'supplier',
      });
      return ctx.send(200, { externalRecordId: 'SUP-1', canonical: { id: 'company-9', name: 'Supplier Legal X', type: 'Vendor' } }), true;
    }
    return false;
  };
  const fake = await fakeSupabase({ handler });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = writeLoadFile(configDir, { companies: [{ name: 'Supplier Legal X', type: 'Vendor' }] });
    const dry = await runCli(['load', file, '--dry-run', '--url', fake.url], { configDir });
    assert.equal(dry.code, 0, dry.err);
    assert.equal(fake.requests.some((q) => q.path === '/functions/v1/adapter-dispatch'), false);
    const r = await Promise.race([
      runCli(['load', file, '--url', fake.url], { configDir }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('load did not finish within 10s')), 10_000).unref()),
    ]);
    assert.deepEqual(fake.handlerErrors.map((e) => e.message), []);
    assert.equal(r.code, 0, r.err);
    assert.equal(fake.requests.filter((q) => q.path === '/functions/v1/adapter-dispatch').length, 1);
    assert.equal(fake.requests.some((q) => q.path === '/rest/v1/companies' && q.method === 'POST'), false);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CSD-005: ERP-owned missing company is synchronously created before its project', async () => {
  const handler = (ctx) => {
    if (ctx.url.pathname === '/rest/v1/profiles') return ctx.send(200, [{ full_name: 'Owner', role: 'Admin', status: 'active' }]), true;
    if (ctx.url.pathname === '/rest/v1/external_domain_ownership') return ctx.send(200, [{ domain: 'companies', external_tier: 'erpnext' }]), true;
    if (ctx.url.pathname === '/rest/v1/companies' || ctx.url.pathname === '/rest/v1/projects') {
      if (ctx.req.method === 'GET') return ctx.send(200, []), true;
      if (ctx.url.pathname === '/rest/v1/projects' && ctx.req.method === 'POST') return ctx.send(201, [{ id: 'project-1', ...JSON.parse(ctx.body) }]), true;
    }
    if (ctx.url.pathname === '/functions/v1/adapter-dispatch') {
      const command = JSON.parse(ctx.body);
      assert.equal(command.domain, 'companies');
      assert.equal(command.operation, 'create');
      assert.deepEqual({ name: command.record.name, type: command.record.type, erp_doc_kind: command.record.erp_doc_kind }, {
        name: 'Client Legal A', type: 'Client', erp_doc_kind: 'customer',
      });
      assert.match(command.record.id, /^[0-9a-f-]{36}$/i);
      assert.match(command.idempotencyKey, /^[0-9a-f-]{36}$/i);
      return ctx.send(200, { externalRecordId: 'CUST-1', canonical: { id: 'company-1', name: 'Client Legal A', type: 'Client' } }), true;
    }
    return false;
  };
  const fake = await fakeSupabase({ handler });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const doc = {
      companies: [{ name: 'Client Legal A' }],
      projects: [{ code: 'ERP-001', name: 'Project', client: 'Client Legal A', stage: 'Leads' }],
    };
    const r = await runCli(['load', writeLoadFile(configDir, doc), '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.json.actions.map((a) => a.kind), ['company.create', 'project.create']);
    const command = fake.requests.find((q) => q.path === '/functions/v1/adapter-dispatch');
    const project = fake.requests.find((q) => q.path === '/rest/v1/projects' && q.method === 'POST');
    assert.ok(command && project);
    assert.ok(fake.requests.indexOf(command) < fake.requests.indexOf(project));
    assert.equal(JSON.parse(project.body).client_id, 'company-1');
    assert.equal(project.headers.prefer, 'return=representation', 'pmo load keeps the plain write header');
    assert.equal(fake.requests.some((q) => q.path === '/rest/v1/companies' && q.method === 'POST'), false);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CSD-005: failed ERP party push reports the command error and creates no project', async () => {
  const handler = (ctx) => {
    if (ctx.url.pathname === '/rest/v1/profiles') return ctx.send(200, [{ full_name: 'Owner', role: 'Admin', status: 'active' }]), true;
    if (ctx.url.pathname === '/rest/v1/external_domain_ownership') return ctx.send(200, [{ domain: 'companies', external_tier: 'erpnext' }]), true;
    if (ctx.url.pathname === '/rest/v1/companies' || ctx.url.pathname === '/rest/v1/projects') {
      if (ctx.req.method === 'GET') return ctx.send(200, []), true;
    }
    if (ctx.url.pathname === '/functions/v1/adapter-dispatch') {
      return ctx.send(502, { error: 'external-unreachable', message: 'The external system could not be reached' }), true;
    }
    return false;
  };
  const fake = await fakeSupabase({ handler });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const doc = {
      companies: [{ name: 'Client Legal A' }],
      projects: [{ code: 'ERP-001', name: 'Project', client: 'Client Legal A', stage: 'Leads' }],
    };
    const r = await runCli(['load', writeLoadFile(configDir, doc), '--url', fake.url], { configDir });
    assert.equal(r.code, 1);
    assert.equal(r.errJson.error.message, 'The external system could not be reached');
    assert.equal(r.errJson.error.details.failed.kind, 'company.create');
    assert.deepEqual(fake.requests.filter((q) => q.method === 'POST' && q.path === '/rest/v1/projects'), []);
    assert.deepEqual(fake.requests.filter((q) => q.method === 'POST' && q.path === '/rest/v1/companies'), []);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CSD-012: a refused write ends pmo load with exit 1 and the done / failed report', async () => {
  const handler = (ctx) => {
    if (ctx.url.pathname === '/rest/v1/rpc/transition_project') {
      ctx.send(403, { code: '42501', message: 'not authorized' });
      return true;
    }
    return emptyDbAs('Admin')(ctx);
  };
  const fake = await fakeSupabase({ handler });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const r = await runCli(['load', writeLoadFile(configDir), '--url', fake.url], { configDir });
    assert.equal(r.code, 1, r.err);
    assert.equal(r.errJson.error.code, '42501');
    assert.equal(r.errJson.error.details.failed.kind, 'project.transition');
    assert.deepEqual(r.errJson.error.details.done.map((a) => a.kind), ['company.create', 'project.create', 'project.contract_value']);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── #1835 project stage history ─────────────────────────────────────────────────────────────────

const STAGE_PROJECT_ID = '18350000-0000-0000-0000-000000000001';
const STAGE_ENTRIES = [
  { id: '18350000-0000-0000-0000-000000000011', stage: 'Leads', entered_on: '2025-01-01', position: 1 },
  { id: '18350000-0000-0000-0000-000000000012', stage: 'Quotation Submitted', entered_on: '2025-02-01', position: 2 },
  { id: '18350000-0000-0000-0000-000000000013', stage: 'Quotation Submitted', entered_on: '2025-03-01', position: 3 },
];

test('AC-1835-CLI-001: pmo stages reads ordered stage entries as an active Admin using the user token', async () => {
  const handler = (ctx) => {
    if (ctx.url.pathname === '/rest/v1/project_stage_entries') {
      ctx.send(200, STAGE_ENTRIES);
      return true;
    }
    return false;
  };
  const fake = await fakeSupabase({ handler });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const result = await runCli(['stages', STAGE_PROJECT_ID, '--url', fake.url], { configDir });
    assert.equal(result.code, 0, result.err);
    assert.deepEqual(result.json, STAGE_ENTRIES);
    const request = fake.requests.find((q) => q.path === '/rest/v1/project_stage_entries');
    assert.equal(request.method, 'GET');
    assert.equal(request.headers.authorization, 'Bearer access-1');
    const query = new URLSearchParams(request.search);
    assert.equal(query.get('project_id'), `eq.${STAGE_PROJECT_ID}`);
    assert.equal(query.get('order'), 'position.asc');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-1835-CLI-002: pmo stage-date backdates the latest occurrence through the guarded RPC', async () => {
  const handler = (ctx) => {
    if (ctx.url.pathname === '/rest/v1/project_stage_entries') {
      ctx.send(200, STAGE_ENTRIES);
      return true;
    }
    return false;
  };
  const fake = await fakeSupabase({ handler });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const result = await runCli(['stage-date', STAGE_PROJECT_ID, 'Quotation Submitted', '2025-04-12', '--url', fake.url], { configDir });
    assert.equal(result.code, 0, result.err);
    assert.deepEqual(result.json, { project_id: STAGE_PROJECT_ID, entry_id: STAGE_ENTRIES[2].id, stage: 'Quotation Submitted', entered_on: '2025-04-12' });
    const rpc = fake.requests.find((q) => q.path === '/rest/v1/rpc/redate_stage_entry');
    assert.equal(rpc.method, 'POST');
    assert.equal(rpc.headers.authorization, 'Bearer access-1');
    assert.deepEqual(JSON.parse(rpc.body), { p_entry_id: STAGE_ENTRIES[2].id, p_entered_on: '2025-04-12' });
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-1835-CLI-003: the stage commands require an active Admin before reading or writing', async () => {
  const fake = await fakeSupabase({ handler: emptyDbAs('Project Manager') });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    for (const args of [['stages', STAGE_PROJECT_ID], ['stage-date', STAGE_PROJECT_ID, 'Leads', '2025-01-01']]) {
      const result = await runCli([...args, '--url', fake.url], { configDir });
      assert.equal(result.code, 2);
      assert.match(result.errJson.error.message, /active Admin/);
    }
    assert.deepEqual(fake.requests.filter((q) => q.path === '/rest/v1/project_stage_entries' || q.path.includes('rpc/redate_stage_entry')), []);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-1835-CLI-004: pmo stage-date validates the date and requires a matching stage entry', async () => {
  const fake = await fakeSupabase({ handler: (ctx) => {
    if (ctx.url.pathname === '/rest/v1/project_stage_entries') {
      ctx.send(200, STAGE_ENTRIES.slice(0, 1));
      return true;
    }
    return false;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    for (const date of ['2025-02-30', '2025-2-03']) {
      const invalid = await runCli(['stage-date', STAGE_PROJECT_ID, 'Leads', date, '--url', fake.url], { configDir });
      assert.equal(invalid.code, 2);
      assert.match(invalid.errJson.error.message, /YYYY-MM-DD/);
    }
    const missing = await runCli(['stage-date', STAGE_PROJECT_ID, 'Quotation Submitted', '2025-02-03', '--url', fake.url], { configDir });
    assert.equal(missing.code, 2);
    assert.match(missing.errJson.error.message, /No 'Quotation Submitted'/);
    assert.equal(fake.requests.some((q) => q.path === '/rest/v1/rpc/redate_stage_entry'), false);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-TAG-003: CLI sends all five classifications on project create and update, including explicit clearing', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  const classifications = { service_line: 'Engineering', sector: 'Energy', location: 'West Java', award_type: 'tender', bidding_entity: 'consortium' };
  try {
    seedCredentials(configDir, fake.url);
    const created = await runCli(['create', 'projects', JSON.stringify({ name: 'Classified project', status: 'Leads', ...classifications }), '--url', fake.url], { configDir });
    assert.equal(created.code, 0, created.err);
    const posted = fake.requests.find(q => q.method === 'POST' && q.path === '/rest/v1/projects');
    assert.deepEqual(JSON.parse(posted.body), { name: 'Classified project', status: 'Leads', ...classifications });
    const cleared = { service_line: null, sector: null, location: null, award_type: null, bidding_entity: null };
    const updated = await runCli(['update', 'projects', '--filter', 'id=eq.project-1', JSON.stringify(cleared), '--url', fake.url], { configDir });
    assert.equal(updated.code, 0, updated.err);
    const patch = fake.requests.find(q => q.method === 'PATCH' && q.path === '/rest/v1/projects');
    assert.equal(new URLSearchParams(patch.search).get('id'), 'eq.project-1');
    assert.deepEqual(JSON.parse(patch.body), cleared);
    assert.equal(patch.headers.authorization, 'Bearer access-1');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── contract lines through pmo load (AC-CQ-016..018) ─────────────────────────────────────────────

const CLI_LINE = (over = {}) => ({ key: 'L-1', item_code: 'SVC-001', description: 'Survey service', unit: 'm2', quantity: 100, rate: 25000, ...over });
const CLI_LINES_FILE = (lines) => ({
  companies: [{ name: 'Client Legal A' }],
  projects: [{ code: 'ORG-001', name: 'Plant upgrade', client: 'Client Legal A', stage: 'Leads', contract_lines: lines }],
});

/** Empty database for GETs as `role`; creating rows answers an id so dependent writes can follow. */
const idsDbAs = (role, status = 'active') => (ctx) => {
  if (ctx.req.method === 'POST' && ctx.url.pathname.startsWith('/rest/v1/') && !ctx.url.pathname.includes('/rpc/')) {
    ctx.send(201, [{ id: `${ctx.url.pathname.split('/').pop()}-id`, ...JSON.parse(ctx.body || '{}') }]);
    return true;
  }
  return emptyDbAs(role, status)(ctx);
};

test('AC-CQ-016: pmo load validates every contract-line row before any request', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const bad = CLI_LINES_FILE([CLI_LINE({ item_code: '' }), CLI_LINE({ quantity: 0 }), CLI_LINE({ key: 'L-2', unit: 'LS', quantity: 2 })]);
    const r = await runCli(['load', writeLoadFile(configDir, bad), '--url', fake.url], { configDir });
    assert.equal(r.code, 2);
    assert.equal(r.errJson.error.code, 'invalid_load_file');
    assert.deepEqual(r.errJson.error.details.map((d) => d.replace(/^.*contract_lines/, 'contract_lines')), [
      'contract_lines[0]: "item_code" (the ERP service item) is required',
      'contract_lines[1]: "key" "L-1" appears twice',
      'contract_lines[1]: "quantity" must be a positive number below 100000000000 with at most 3 decimals',
      'contract_lines[2]: a lump-sum line must have quantity 1',
    ]);
    assert.equal(fake.requests.length, 0);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CQ-016: loading contract lines is for an active Admin only, before any write', async () => {
  for (const [role, status] of [['Finance', 'active'], ['Admin', 'disabled']]) {
    const fake = await fakeSupabase({ handler: emptyDbAs(role, status) });
    const configDir = tmpDir();
    try {
      seedCredentials(configDir, fake.url);
      const r = await runCli(['load', writeLoadFile(configDir, CLI_LINES_FILE([CLI_LINE()])), '--url', fake.url], { configDir });
      assert.equal(r.code, 2, r.err);
      assert.match(r.errJson.error.message, /active Admin/);
      assert.deepEqual(fake.requests.filter((q) => q.method !== 'GET').map((q) => q.path), []);
    } finally {
      await fake.close();
      fs.rmSync(configDir, { recursive: true, force: true });
    }
  }
});

test('AC-CQ-016: a dry run plans the lines with reads only and reports counts', async () => {
  const fake = await fakeSupabase({ handler: emptyDbAs('Admin') });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = writeLoadFile(configDir, CLI_LINES_FILE([CLI_LINE({ key: 'A' }), CLI_LINE({ key: 'B', unit: 'lot', quantity: 1 })]));
    const r = await runCli(['load', file, '--dry-run', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.json.dry_run, true);
    assert.equal(r.json.counts['contract_line.create'], 2);
    assert.deepEqual(r.json.actions.filter((a) => a.kind === 'contract_line.create').map((a) => a.line_key), ['A', 'B']);
    assert.deepEqual(fake.requests.filter((q) => q.method !== 'GET').map((q) => `${q.method} ${q.path}`), []);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CQ-017: pmo load POSTs each new line to boq_items with the created project id and no org_id', async () => {
  const fake = await fakeSupabase({ handler: idsDbAs('Admin') });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = writeLoadFile(configDir, CLI_LINES_FILE([CLI_LINE({ key: 'A', line_no: 1 }), CLI_LINE({ key: 'B', unit: 'LS', quantity: 1, basis: undefined })]));
    const r = await runCli(['load', file, '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.json.counts['contract_line.create'], 2);
    const posted = fake.requests.filter((q) => q.method === 'POST' && q.path === '/rest/v1/boq_items').map((q) => JSON.parse(q.body));
    assert.deepEqual(posted.map((b) => [b.project_id, b.import_key, b.earning_basis, 'org_id' in b]), [
      ['projects-id', 'A', 'unit_rate', false], ['projects-id', 'B', 'lump_sum', false],
    ]);
    assert.equal(fake.requests.some((q) => q.method === 'PATCH' || q.method === 'DELETE'), false);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CQ-017: a refused contract-line write ends pmo load with exit 1 and the done / failed report', async () => {
  const handler = (ctx) => {
    if (ctx.req.method === 'POST' && ctx.url.pathname === '/rest/v1/boq_items' && JSON.parse(ctx.body).import_key === 'B') {
      ctx.send(403, { code: '42501', message: 'not authorized' });
      return true;
    }
    return idsDbAs('Admin')(ctx);
  };
  const fake = await fakeSupabase({ handler });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = writeLoadFile(configDir, CLI_LINES_FILE([CLI_LINE({ key: 'A' }), CLI_LINE({ key: 'B' }), CLI_LINE({ key: 'C' })]));
    const r = await runCli(['load', file, '--url', fake.url], { configDir });
    assert.equal(r.code, 1, r.err);
    assert.equal(r.errJson.error.code, '42501');
    assert.deepEqual(r.errJson.error.details.failed, { kind: 'contract_line.create', key: 'ORG-001', line_key: 'B' });
    assert.deepEqual(r.errJson.error.details.done.filter((a) => a.kind === 'contract_line.create').map((a) => a.line_key), ['A']);
    assert.equal(fake.requests.filter((q) => q.path === '/rest/v1/boq_items' && q.method === 'POST').length, 2, 'C never attempted');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── #1319 pmo purchases (AC-PFE-011) ─────────────────────────────────────────────────────────────

/** The link RPC answers every row 'link'; records each body it was sent. */
const linkRpc = (bodies) => ({ url, req, body, send }) => {
  if (req.method === 'POST' && url.pathname === '/rest/v1/rpc/link_erp_purchase_documents') {
    const b = JSON.parse(body);
    bodies.push(b);
    send(200, { dry_run: b.p_dry_run, counts: { link: b.p_rows.length, skip: 0, refused: 0 },
      results: b.p_rows.map((r, i) => ({ row: i + 1, erp_name: r.erp_name, outcome: 'link', reason: null })) });
    return true;
  }
  return false;
};

test('AC-PFE-011: pmo purchases link --dry-run posts p_dry_run true and prints the outcome per row', async () => {
  const bodies = [];
  const fake = await fakeSupabase({ handler: linkRpc(bodies) });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'rows.json');
    fs.writeFileSync(file, JSON.stringify([{ erp_name: 'PINV-1', project_id: '11111111-1111-1111-1111-111111111111' }]));
    const r = await runCli(['purchases', 'link', file, '--dry-run', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    assert.equal(bodies[0].p_dry_run, true);
    assert.deepEqual(bodies[0].p_rows, [{ erp_name: 'PINV-1', project_id: '11111111-1111-1111-1111-111111111111' }]);
    assert.match(r.out, /"outcome": "link"/);
    assert.deepEqual(r.json.counts, { link: 1, skip: 0, refused: 0 });
    assert.deepEqual(fake.requests.map((q) => `${q.method} ${q.path}`), ['POST /rest/v1/rpc/link_erp_purchase_documents']);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-PFE-011: pmo purchases link of a CSV file posts the same rows with p_dry_run false (dry run differs only in the flag)', async () => {
  const bodies = [];
  const fake = await fakeSupabase({ handler: linkRpc(bodies) });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'rows.csv');
    fs.writeFileSync(file, 'erp_doctype,erp_name,procurement_id,project_id,group,title,budget_category,sp_drive_id,sp_item_id,sp_web_url,sp_name,sp_kind\n'
      + 'Purchase Invoice,PINV-1,,11111111-1111-1111-1111-111111111111,,,,,,,,\n'
      + ',PINV-2,22222222-2222-2222-2222-222222222222,,,,,d1,f1,https://example.sharepoint.com/f,F,folder\n');
    const dry = await runCli(['purchases', 'link', file, '--dry-run', '--url', fake.url], { configDir });
    const real = await runCli(['purchases', 'link', file, '--url', fake.url], { configDir });
    assert.equal(dry.code, 0, dry.err);
    assert.equal(real.code, 0, real.err);
    assert.deepEqual(bodies.map((b) => b.p_dry_run), [true, false]);
    assert.deepEqual(bodies[0].p_rows, bodies[1].p_rows);
    assert.deepEqual(bodies[1].p_rows[1].sharepoint, { drive_id: 'd1', item_id: 'f1', web_url: 'https://example.sharepoint.com/f', name: 'F', kind: 'folder' });
    assert.deepEqual(real.json.results.map((x) => [x.row, x.erp_name, x.outcome]), [[1, 'PINV-1', 'link'], [2, 'PINV-2', 'link']]);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-PFE-011: an invalid link file lists every problem and sends nothing', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'rows.json');
    fs.writeFileSync(file, JSON.stringify([{ erp_name: '' }, { erp_name: 'X', procurement_id: 'p', project_id: 'q' }]));
    const r = await runCli(['purchases', 'link', file, '--dry-run', '--url', fake.url], { configDir });
    assert.equal(r.code, 2);
    assert.equal(r.errJson.error.code, 'invalid_link_file');
    assert.equal(r.errJson.error.details.length, 2);
    assert.deepEqual(fake.requests, []);
    const missing = await runCli(['purchases', 'link', '--url', fake.url], { configDir });
    assert.equal(missing.code, 2);
    const unreadable = await runCli(['purchases', 'link', path.join(configDir, 'nope.csv'), '--url', fake.url], { configDir });
    assert.equal(unreadable.code, 2);
    assert.match(unreadable.errJson.error.message, /Could not read/);
    const unknown = await runCli(['purchases', 'delete', '--url', fake.url], { configDir });
    assert.equal(unknown.code, 2);
    assert.deepEqual(fake.requests, []);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-PFE-011: pmo purchases link reads CSV from stdin with --csv', async () => {
  const bodies = [];
  const fake = await fakeSupabase({ handler: linkRpc(bodies) });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const stdin = (async function* () { yield 'erp_name,project_id\nPINV-7,11111111-1111-1111-1111-111111111111\n'; })();
    const r = await runCli(['purchases', 'link', '-', '--csv', '--dry-run', '--url', fake.url], { configDir, stdin });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(bodies[0].p_rows, [{ erp_name: 'PINV-7', project_id: '11111111-1111-1111-1111-111111111111' }]);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('FR-PFE-060: pmo purchases orphans reads the orphan view, filtered by project and limited', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const r = await runCli(['purchases', 'orphans', '--project', '11111111-1111-1111-1111-111111111111', '--limit', '20', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    const q = fake.requests.at(-1);
    assert.equal(`${q.method} ${q.path}`, 'GET /rest/v1/erp_purchase_orphans');
    const params = new URLSearchParams(q.search);
    assert.equal(params.get('project_ids'), 'cs.{11111111-1111-1111-1111-111111111111}');
    assert.equal(params.get('limit'), '20');
    assert.match(params.get('select'), /^id,erp_doctype,erp_name,/);
    const bad = await runCli(['purchases', 'orphans', '--limit', '0', '--url', fake.url], { configDir });
    assert.equal(bad.code, 2);
    const badProject = await runCli(['purchases', 'orphans', '--project', 'x}', '--url', fake.url], { configDir });
    assert.equal(badProject.code, 2);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-13c: pmo purchases orphans --include-set-aside reads the include list and selects the flag and note', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const r = await runCli(['purchases', 'orphans', '--include-set-aside', '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    const q = fake.requests.at(-1);
    assert.equal(`${q.method} ${q.path}`, 'GET /rest/v1/erp_purchase_orphans_all');
    assert.match(new URLSearchParams(q.search).get('select'), /,set_aside,note$/);
    await runCli(['purchases', 'orphans', '--url', fake.url], { configDir });
    assert.equal(fake.requests.at(-1).path, '/rest/v1/erp_purchase_orphans', 'the default list is unchanged');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

/** The set-aside RPC answers every row 'apply' (or 'refused' for BAD*); records each body. */
const markRpc = (bodies) => ({ url, req, body, send }) => {
  if (req.method === 'POST' && url.pathname === '/rest/v1/rpc/mark_erp_purchase_documents') {
    const b = JSON.parse(body);
    bodies.push(b);
    const results = b.p_rows.map((r, i) => ({ row: i + 1, erp_name: r.erp_name,
      outcome: r.erp_name.startsWith('BAD') ? 'refused' : 'apply', reason: r.erp_name.startsWith('BAD') ? 'document_linked' : null }));
    send(200, { dry_run: b.p_dry_run, action: b.p_action, counts: { apply: results.filter((x) => x.outcome === 'apply').length, skip: 0,
      refused: results.filter((x) => x.outcome === 'refused').length }, results });
    return true;
  }
  return false;
};

test('AC-13c: pmo purchases set-aside posts CSV rows; --undo sends undo; --dry-run sends p_dry_run true', async () => {
  const bodies = [];
  const fake = await fakeSupabase({ handler: markRpc(bodies) });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'overhead.csv');
    fs.writeFileSync(file, 'erp_doctype,erp_name,note\nPurchase Invoice,PINV-1,Rent\n,PINV-2,\n');
    const dry = await runCli(['purchases', 'set-aside', file, '--dry-run', '--url', fake.url], { configDir });
    assert.equal(dry.code, 0, dry.err);
    assert.equal(bodies[0].p_dry_run, true);
    assert.equal(bodies[0].p_action, 'set_aside');
    assert.deepEqual(bodies[0].p_rows, [{ erp_doctype: 'Purchase Invoice', erp_name: 'PINV-1', note: 'Rent' }, { erp_name: 'PINV-2' }]);
    assert.deepEqual(dry.json.counts, { apply: 2, skip: 0, refused: 0 });
    const undoFile = path.join(configDir, 'undo.json');
    fs.writeFileSync(undoFile, JSON.stringify([{ erp_name: 'PINV-1' }]));
    const undo = await runCli(['purchases', 'set-aside', undoFile, '--undo', '--url', fake.url], { configDir });
    assert.equal(undo.code, 0, undo.err);
    assert.equal(bodies[1].p_action, 'undo');
    assert.equal(bodies[1].p_dry_run, false);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-13c: pmo purchases set-aside refuses a bad file before sending, and exits 1 on a refused row of a real run', async () => {
  const bodies = [];
  const fake = await fakeSupabase({ handler: markRpc(bodies) });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const bad = path.join(configDir, 'bad.csv');
    fs.writeFileSync(bad, 'erp_name,notes\nPINV-1,x\n');
    const r = await runCli(['purchases', 'set-aside', bad, '--url', fake.url], { configDir });
    assert.equal(r.code, 2);
    assert.match(r.err, /invalid_set_aside_file/);
    const withNote = path.join(configDir, 'note.json');
    fs.writeFileSync(withNote, JSON.stringify([{ erp_name: 'A', note: 'x' }]));
    assert.equal((await runCli(['purchases', 'set-aside', withNote, '--undo', '--url', fake.url], { configDir })).code, 2);
    assert.equal((await runCli(['purchases', 'set-aside', '--url', fake.url], { configDir })).code, 2);
    assert.equal(bodies.length, 0, 'nothing was sent');
    const mixed = path.join(configDir, 'mixed.json');
    fs.writeFileSync(mixed, JSON.stringify([{ erp_name: 'PINV-1' }, { erp_name: 'BAD-2' }]));
    const dry = await runCli(['purchases', 'set-aside', mixed, '--dry-run', '--url', fake.url], { configDir });
    assert.equal(dry.code, 0, dry.err);
    const real = await runCli(['purchases', 'set-aside', mixed, '--url', fake.url], { configDir });
    assert.equal(real.code, 1);
    assert.deepEqual(real.json.results.map((x) => x.reason), [null, 'document_linked']);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('FR-PFE-060: pmo purchases link-file posts one SharePoint item (a folder stays a folder)', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const item = { drive_id: 'd1', item_id: 'f1', web_url: 'https://example.sharepoint.com/f', name: 'F', kind: 'folder' };
    const r = await runCli(['purchases', 'link-file', JSON.stringify({ procurement_id: 'p1', item }), '--url', fake.url], { configDir });
    assert.equal(r.code, 0, r.err);
    const q = fake.requests.at(-1);
    assert.equal(`${q.method} ${q.path}`, 'POST /rest/v1/rpc/link_procurement_sharepoint_item');
    assert.deepEqual(JSON.parse(q.body), { p_procurement_id: 'p1', p_record_kind: null, p_record_id: null, p_item: item });
    const bad = await runCli(['purchases', 'link-file', '{"item":{}}', '--url', fake.url], { configDir });
    assert.equal(bad.code, 2);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

/** The link RPC refuses rows whose erp_name starts with 'BAD'; fails the call numbered `failOnCall` with a 500. */
const linkRpcWith = (bodies, { failOnCall } = {}) => ({ url, req, body, send }) => {
  if (req.method === 'POST' && url.pathname === '/rest/v1/rpc/link_erp_purchase_documents') {
    const b = JSON.parse(body);
    bodies.push(b);
    if (failOnCall === bodies.length) { send(500, { code: 'XX000', message: 'boom' }); return true; }
    const results = b.p_rows.map((r, i) => ({ row: i + 1, erp_name: r.erp_name, outcome: r.erp_name.startsWith('BAD') ? 'refused' : 'link',
      reason: r.erp_name.startsWith('BAD') ? 'document_not_found' : null }));
    send(200, { dry_run: b.p_dry_run, counts: { link: results.filter((x) => x.outcome === 'link').length, skip: 0,
      refused: results.filter((x) => x.outcome === 'refused').length }, results });
    return true;
  }
  return false;
};

test('AC-PFE-011: a real run with a refused row exits 1 and prints the report; a dry run exits 0', async () => {
  const bodies = [];
  const fake = await fakeSupabase({ handler: linkRpcWith(bodies) });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'rows.json');
    fs.writeFileSync(file, JSON.stringify([{ erp_name: 'PINV-1' }, { erp_name: 'BAD-2' }]));
    const dry = await runCli(['purchases', 'link', file, '--dry-run', '--url', fake.url], { configDir });
    assert.equal(dry.code, 0, dry.err);
    const real = await runCli(['purchases', 'link', file, '--url', fake.url], { configDir });
    assert.equal(real.code, 1);
    assert.deepEqual(real.json.counts, { link: 1, skip: 0, refused: 1 });
    assert.deepEqual(real.json.results.map((r) => r.reason), [null, 'document_not_found']);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-PFE-011: a failed call exits 1 and still prints what the earlier calls saved', async () => {
  const bodies = [];
  const fake = await fakeSupabase({ handler: linkRpcWith(bodies, { failOnCall: 2 }) });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'rows.json');
    fs.writeFileSync(file, JSON.stringify(Array.from({ length: 501 }, (_, i) => ({ erp_name: `PINV-${i}` }))));
    const r = await runCli(['purchases', 'link', file, '--url', fake.url], { configDir });
    assert.equal(r.code, 1);
    assert.equal(r.json.results.length, 500);
    assert.equal(r.json.counts.link, 500);
    assert.equal(r.json.failed_at_row, 501);
    assert.deepEqual(r.json.not_saved_rows, [501]);
    assert.equal(r.json.error.message, 'boom');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-PFE-011: a CSV with a misspelt column is refused before anything is sent', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'rows.csv');
    fs.writeFileSync(file, 'erp_name,procurment_id\nPINV-1,22222222-2222-2222-2222-222222222222\n');
    const r = await runCli(['purchases', 'link', file, '--dry-run', '--url', fake.url], { configDir });
    assert.equal(r.code, 2);
    assert.equal(r.errJson.error.code, 'invalid_link_file');
    assert.match(JSON.stringify(r.errJson.error.details), /unknown column 'procurment_id'/);
    assert.deepEqual(fake.requests, []);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('pmo load sends budget lines through the transactional RPC with the resolved project id', async () => {
  const handler = (ctx) => {
    if (ctx.req.method === 'POST' && ctx.url.pathname === '/rest/v1/projects') { ctx.send(201, [{ id: 'ABCD-1234' }]); return true; }
    if (ctx.req.method === 'POST' && ctx.url.pathname === '/rest/v1/companies') { ctx.send(201, [{ id: 'company-1' }]); return true; }
    if (ctx.req.method === 'POST' && ctx.url.pathname === '/rest/v1/budget_versions') { ctx.send(201, [{ id: 'version-1' }]); return true; }
    if (ctx.req.method === 'POST' && ctx.url.pathname === '/rest/v1/rpc/import_budget_line_v2') { ctx.send(200, [{ outcome: 'created', line_id: 'line-1' }]); return true; }
    return emptyDbAs('Admin')(ctx);
  };
  const fake = await fakeSupabase({ handler });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const doc = { companies: [{ name: 'Client' }], projects: [{ code: 'P', name: 'Project', client: 'Client', stage: 'Leads',
      budget: [{ category: 'Labor', description: 'Crew', budgeted_amount: 1234.5 }] }] };
    const result = await runCli(['load', writeLoadFile(configDir, doc), '--url', fake.url], { configDir });
    assert.equal(result.code, 0, result.err);
    const request = fake.requests.find((r) => r.path === '/rest/v1/rpc/import_budget_line_v2');
    const body = JSON.parse(request.body);
    assert.equal(body.p_v2_key, 'bimp2:["f","abcd-1234","Labor","Crew","","1234.50"]');
    assert.equal(body.p_legacy_key, 'fp:P|Labor|Crew||1234.5');
    assert.equal(body.p_version_id, 'version-1');
    assert.equal(fake.requests.some((r) => r.path === '/rest/v1/budget_line_items' && r.method === 'POST'), false);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── #1794: archive a project ─────────────────────────────────────────────────────────────────────

/** Run `pmo` against one project; `role` is the signed-in member's, `patched` is what the database returns for the update. */
async function withArchiveCli({ role = 'Admin', status = 'active', project = {}, patch }, fn) {
  const id = '11111111-1111-4111-8111-111111111111';
  const row = { id, name: 'Wrong bid', code: null, status: 'Leads', archived_at: null, ...project };
  const fake = await fakeSupabase({
    handler: ({ req, url, body, send }) => {
      if (url.pathname === '/rest/v1/profiles') return send(200, [{ full_name: 'U', role, status }]) ?? true;
      if (url.pathname !== '/rest/v1/projects') return false;
      if (url.searchParams.get('id') !== `eq.${id}`) return send(200, []) ?? true;
      if (req.method === 'GET') return send(200, [row]) ?? true;
      if (patch) return patch(send) ?? true;
      Object.assign(row, JSON.parse(body));
      return send(200, [row]) ?? true;
    },
  });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    await fn({
      id, row, writes: () => fake.requests.filter((r) => r.path.startsWith('/rest/') && r.method !== 'GET'), requests: fake.requests,
      cli: (...argv) => runCli([...argv, '--url', fake.url], { configDir, now: () => Date.parse('2026-12-29T10:00:00Z') }),
    });
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
}

test('#1794: archive project previews by default and with --dry-run, and writes nothing', async () => {
  await withArchiveCli({}, async ({ id, cli, writes }) => {
    for (const flags of [[], ['--dry-run'], ['--confirm', '--dry-run']]) {
      const r = await cli('archive', 'project', id, ...flags);
      assert.equal(r.code, 0, r.err);
      assert.equal(r.json.applied, false);
      assert.equal(r.json.name, 'Wrong bid');
      assert.match(r.json.next, /--confirm/);
    }
    assert.deepEqual(writes(), []);
  });
});

test('#1794: archive project --confirm makes the one update the app makes, for an Admin and an Executive', async () => {
  for (const role of ['Admin', 'Executive']) {
    await withArchiveCli({ role }, async ({ id, cli, writes }) => {
      const r = await cli('archive', 'project', id, '--confirm');
      assert.equal(r.code, 0, r.err);
      assert.equal(r.json.applied, true);
      assert.equal(writes().length, 1);
      const [w] = writes();
      assert.deepEqual([w.method, w.path, w.search], ['PATCH', '/rest/v1/projects', `?id=eq.${id}`]);
      assert.deepEqual(JSON.parse(w.body), { archived_at: '2026-12-29T10:00:00.000Z' });
      const again = await cli('archive', 'project', id, '--confirm');
      assert.equal(again.json.applied, false, 'an archived project keeps its first archive date');
      assert.equal(writes().length, 1);
    });
  }
});

test('#1794: archive project refuses other roles, an unknown project and a wrong command before any write', async () => {
  for (const who of [{ role: 'Project Manager' }, { role: 'Finance' }, { role: 'Admin', status: 'disabled' }]) {
    await withArchiveCli(who, async ({ id, cli, writes }) => {
      const r = await cli('archive', 'project', id, '--confirm');
      assert.equal(r.code, 2);
      assert.match(r.errJson.error.message, /active Admin or Executive/);
      assert.deepEqual(writes(), []);
    });
  }
  await withArchiveCli({}, async ({ id, cli, writes, requests }) => {
    for (const argv of [['archive'], ['archive', 'project'], ['archive', 'project', 'nope'], ['archive', 'company', id], ['archive', 'project', id, 'x']]) {
      assert.equal((await cli(...argv, '--confirm')).code, 2, argv.join(' '));
    }
    assert.deepEqual(requests, []);
    const missing = await cli('archive', 'project', '22222222-2222-4222-8222-222222222222', '--confirm');
    assert.equal(missing.code, 2);
    assert.match(missing.errJson.error.message, /No project/);
    assert.deepEqual(writes(), []);
  });
});

test('#1794: archive project reports the database refusal, and an update that changed no row', async () => {
  const refused = (send) => send(403, { code: '42501', message: 'Archiving is limited to Admin and Executive.' });
  await withArchiveCli({ patch: refused }, async ({ id, cli }) => {
    const r = await cli('archive', 'project', id, '--confirm');
    assert.equal(r.code, 1);
    assert.match(r.errJson.error.message, /limited to Admin and Executive/);
  });
  await withArchiveCli({ patch: (send) => send(200, []) }, async ({ id, cli }) => {
    const r = await cli('archive', 'project', id, '--confirm');
    assert.equal(r.code, 1);
    assert.equal(r.errJson.error.code, 'no_rows');
  });
});

// ── AC-CLI-018: no budget archive path from the CLI (#1462) ──────────────────────────────────────

/**
 * Archiving a budget version is `archive_budget_version_with_cancel_intent` (0387) — the ONE transaction
 * that also records the ERPNext cancellation intent the sweep later drives. If the CLI could archive a
 * version by any route, it would archive WITHOUT that intent and leave the ERP Budget enforcing a
 * budget PMO calls archived. So the CLI must have no archive route for a budget at all: not the RPC, not a bare
 * `budget_versions.status` write, and not a `pmo budgets` subcommand. Archiving stays in the app
 * (DD-API-3), which is why the CLI needs no archive-cancellation behaviour of its own to stay in step.
 */
test('AC-CLI-018: a budget version cannot be archived from the CLI, so the app archive RPC stays the only route', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const refusals = [
      ['rpc', 'archive_budget_version_with_cancel_intent', '{"p_version_id":"11111111-1111-1111-1111-111111111111","p_cancel_erp":true}'],
      ['update', 'budget_versions', '{"status":"Archived"}', '--filter', 'id=eq.11111111-1111-1111-1111-111111111111'],
      ['budgets', 'archive', '11111111-1111-1111-1111-111111111111'],
      // #1794 added `pmo archive`: it takes a project only.
      ...['budget', 'budgets', 'budget_versions'].map((kind) => ['archive', kind, '11111111-1111-1111-1111-111111111111', '--confirm']),
    ];
    for (const argv of refusals) {
      const r = await runCli([...argv, '--url', fake.url], { configDir });
      assert.equal(r.code, 2, argv.join(' '));
    }
    assert.deepEqual(fake.requests, [], 'every refusal happens before a request is sent');
    // The lists themselves are the contract: the archive RPC is in NO RPC tier.
    assert.equal(ALLOWED_RPCS.includes('archive_budget_version_with_cancel_intent'), false);
    assert.equal(ADMIN_RPCS.includes('archive_budget_version_with_cancel_intent'), false);
    assert.equal(OPERATOR_READ_RPCS.includes('archive_budget_version_with_cancel_intent'), false);
    assert.equal(LOAD_RPCS.includes('archive_budget_version_with_cancel_intent'), false);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-ROP-012 purchases record-only preview and undo use authenticated RPCs', async () => {
  const calls = [];
  const fake = await fakeSupabase({ handler: ({ url, body, send }) => {
    if (url.pathname === '/rest/v1/rpc/create_record_only_journal_purchase' || url.pathname === '/rest/v1/rpc/undo_captured_purchase') {
      calls.push({ path: url.pathname, body: JSON.parse(body) });
      send(200, { outcome: url.pathname.includes('undo') ? 'undo' : 'create', erp_write: false });
      return true;
    }
    return false;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'history.json');
    const group = { request_id: '11111111-1111-4111-8111-111111111111', project_id: '22222222-2222-4222-8222-222222222222', vendor_id: '33333333-3333-4333-8333-333333333333', title: 'Purchase', journal_lines: [{ erp_doctype: 'Journal Entry', voucher_no: 'J1', project_id: '22222222-2222-4222-8222-222222222222', account: 'Cost' }] };
    fs.writeFileSync(file, JSON.stringify([group]));
    const preview = await runCli(['purchases', 'record-only', file, '--dry-run', '--url', fake.url], { configDir });
    assert.equal(preview.code, 0, preview.err);
    assert.deepEqual(calls[0].body, { p_group: group, p_dry_run: true });
    const undo = await runCli(['purchases', 'undo-record-only', group.project_id, '--reason', 'Wrong project', '--dry-run', '--url', fake.url], { configDir });
    assert.equal(undo.code, 0, undo.err);
    assert.deepEqual(calls[1].body, { p_procurement_id: group.project_id, p_reason: 'Wrong project', p_dry_run: true });
    // AC-018 (#2277): --attach undoes one attachment of the purchase; a malformed request id is a usage error, sent nowhere.
    const attach = await runCli(['purchases', 'undo-record-only', group.project_id, '--attach', group.vendor_id, '--reason', 'Wrong invoice', '--url', fake.url], { configDir });
    assert.equal(attach.code, 0, attach.err);
    assert.deepEqual(calls[2].body, { p_procurement_id: group.project_id, p_reason: 'Wrong invoice', p_dry_run: false, p_attach_request_id: group.vendor_id });
    const bad = await runCli(['purchases', 'undo-record-only', group.project_id, '--attach', 'not-a-uuid', '--reason', 'x', '--url', fake.url], { configDir });
    assert.equal(bad.code, 2);
    assert.match(bad.err, /--attach/);
    assert.equal(calls.length, 3);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-SAFETY-CLI actual record-only command exits 2 for a definite denial', async () => {
  const fake = await fakeSupabase({ handler: ({ url, send }) => {
    if (url.pathname === '/rest/v1/rpc/create_record_only_journal_purchase') {
      send(403, { code: '42501', message: 'not authorized' });
      return true;
    }
    return false;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'history.json');
    const group = { request_id: '11111111-1111-4111-8111-111111111111', project_id: '22222222-2222-4222-8222-222222222222', vendor_id: '33333333-3333-4333-8333-333333333333', reference: 'R', title: 'Purchase', journal_lines: [{ erp_doctype: 'Journal Entry', voucher_no: 'J1', project_id: '22222222-2222-4222-8222-222222222222', account: 'Cost' }] };
    fs.writeFileSync(file, JSON.stringify([group]));
    const result = await runCli(['purchases', 'record-only', file, '--url', fake.url], { configDir });
    assert.equal(result.code, 2, result.err);
    const report = JSON.parse(result.out);
    assert.equal(report.results[0].reference, 'R');
    assert.deepEqual(report.results[0].journal_lines, group.journal_lines);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-SAFETY-CLI unknown response retains safe retry identity and exits 1', async () => {
  const fake = await fakeSupabase({ handler: ({ url, send }) => {
    if (url.pathname === '/rest/v1/rpc/create_record_only_journal_purchase') {
      send(503, { message: 'temporarily unavailable' });
      return true;
    }
    return false;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'history.json');
    const group = { request_id: '11111111-1111-4111-8111-111111111111', project_id: '22222222-2222-4222-8222-222222222222', vendor_id: '33333333-3333-4333-8333-333333333333', title: 'Purchase', journal_lines: [{ erp_doctype: 'Journal Entry', voucher_no: 'J1', project_id: '22222222-2222-4222-8222-222222222222', account: 'Cost' }] };
    fs.writeFileSync(file, JSON.stringify([group]));
    const result = await runCli(['purchases', 'record-only', file, '--url', fake.url], { configDir });
    assert.equal(result.code, 1, result.err);
    assert.deepEqual(JSON.parse(result.out).not_saved_request_ids, [group.request_id]);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-012 capture routes preview and reviewed apply through the actual command', async () => {
  const calls = [];
  const fake = await fakeSupabase({ handler: ({ url, body, send }) => {
    if (url.pathname !== '/functions/v1/purchase-capture') return false;
    calls.push(JSON.parse(body));
    send(200, { complete: true, revision: 'review-1', erp_write: false });
    return true;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const project = '22222222-2222-4222-8222-222222222222';
    const request = '11111111-1111-4111-8111-111111111111';
    const preview = await runCli(['purchases', 'capture', '--project', project, '--dry-run', '--url', fake.url], { configDir });
    assert.equal(preview.code, 0, preview.err);
    const apply = await runCli(['purchases', 'capture', '--project', project, '--apply', '--revision', 'review-1', '--request', request, '--url', fake.url], { configDir });
    assert.equal(apply.code, 0, apply.err);
    assert.deepEqual(calls, [
      { action: 'preview', scope: { projectId: project } },
      { action: 'apply', scope: { projectId: project }, expectedRevision: 'review-1', requestId: request },
      { action: 'report', scope: { projectId: project } },
    ]);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('#2286 an unfinished capture apply prints the next command on stderr and leaves the JSON unchanged', async () => {
  const fake = await fakeSupabase({ handler: ({ url, body, send }) => {
    if (url.pathname !== '/functions/v1/purchase-capture') return false;
    send(200, JSON.parse(body).action === 'apply' ? { complete: false, resume: true, results: [{ outcome: 'create', source_ids: ['a', 'b'] }], erp_write: false } : { complete: true });
    return true;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const request = '11111111-1111-4111-8111-111111111111';
    const result = await runCli(['purchases', 'capture', '--all', '--apply', '--revision', 'r1', '--request', request, '--url', fake.url], { configDir });
    assert.equal(result.code, 2, result.err);
    assert.match(result.err, /covered 2 sources so far and is not finished/);
    assert.ok(result.err.includes(`purchases capture --all --apply --revision 'r1' --request ${request}`), result.err);
    assert.deepEqual(result.json, { complete: false, resume: true, results: [{ outcome: 'create', source_ids: ['a', 'b'] }], erp_write: false, report: { complete: true } });
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-073 preview prints the informational list and the feed guidance without changing the exit status', async () => {
  const answers = [
    { complete: true, revision: 'r', other_unassigned: [{ kind: 'journal', count: 2, total: '2.50' }], unassigned: [], erp_write: false },
    { complete: false, revision: 'r', missing: ['feed_not_current'], feed: { state: 'running', last_synced_at: null, guidance: 'sync_running_retry_in_minutes' }, erp_write: false },
  ];
  const fake = await fakeSupabase({ handler: ({ url, send }) => {
    if (url.pathname !== '/functions/v1/purchase-capture') return false;
    send(200, answers.shift());
    return true;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const complete = await runCli(['purchases', 'capture', '--all', '--dry-run', '--url', fake.url], { configDir });
    assert.equal(complete.code, 0, complete.err);
    assert.deepEqual(complete.json?.other_unassigned, [{ kind: 'journal', count: 2, total: '2.50' }]);
    const waiting = await runCli(['purchases', 'capture', '--all', '--dry-run', '--url', fake.url], { configDir });
    assert.equal(waiting.code, 2, waiting.err);
    assert.equal(waiting.json?.feed.guidance, 'sync_running_retry_in_minutes');
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('#2349 capture preview prints why the ERP settings could not be read and what to do', async () => {
  const notes = {
    refused: /^System Settings could not be read \(refused\): grant the integration user read access to System Settings, then preview again\.$/m,
    not_found: /^System Settings could not be read \(not_found\): the ERP site answered but has no such document at that address; check the integration's site address and that it is the supported ERP product, then preview again\.$/m,
    unreachable: /^System Settings could not be read \(unreachable\): the ERP did not answer; check it is reachable and healthy, then preview again\.$/m,
    malformed_reply: /^System Settings could not be read \(malformed_reply\): the ERP's reply was not a System Settings record; check the integration's site address points at the ERP's API, then preview again\.$/m,
    version_unknown: /^System Settings could not be read \(version_unknown\): the integration's ERP version is not recorded or not supported; run the integration's version check again, then preview again\.$/m,
  };
  const answers = [...Object.keys(notes), 'secret detail'].map((cause) => ({ complete: false, revision: 'r', proposals: [], missing: ['source_settings_unreadable'],
    source_settings: { cause, guidance: 'g' }, erp_write: false }));
  const fake = await fakeSupabase({ handler: ({ url, send }) => {
    if (url.pathname !== '/functions/v1/purchase-capture') return false;
    send(200, answers.shift());
    return true;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    for (const [cause, note] of Object.entries(notes)) {
      const preview = await runCli(['purchases', 'capture', '--all', '--dry-run', '--url', fake.url], { configDir });
      assert.equal(preview.code, 2, preview.err);
      assert.deepEqual(preview.json?.source_settings, { cause, guidance: 'g' });
      assert.match(preview.err, note, cause);
    }
    // a cause the CLI does not know is never echoed: only the fixed sentences above reach the terminal
    const unknown = await runCli(['purchases', 'capture', '--all', '--dry-run', '--url', fake.url], { configDir });
    assert.equal(unknown.code, 2);
    assert.doesNotMatch(unknown.err, /secret detail/);
    assert.match(unknown.err, /^System Settings could not be read: see source_settings in the reply, then preview again\.$/m);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-012 report returns incomplete status and retains named remainder', async () => {
  const fake = await fakeSupabase({ handler: ({ url, body, send }) => {
    if (url.pathname !== '/functions/v1/purchase-capture') return false;
    assert.deepEqual(JSON.parse(body), { action: 'report', scope: { projectId: '22222222-2222-4222-8222-222222222222' } });
    send(200, { complete: false, remainder: [{ kind: 'journal', reason: 'not_captured' }], erp_write: false });
    return true;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const result = await runCli(['purchases', 'capture-report', '--project', '22222222-2222-4222-8222-222222222222', '--url', fake.url], { configDir });
    assert.equal(result.code, 2, result.err);
    assert.equal(result.json?.remainder[0].reason, 'not_captured');
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-012 unknown capture outcome retains request and review identity for retry', async () => {
  const fake = await fakeSupabase({ handler: ({ url, send }) => {
    if (url.pathname !== '/functions/v1/purchase-capture') return false;
    send(503, { error: 'unavailable' });
    return true;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const request = '11111111-1111-4111-8111-111111111111';
    const result = await runCli(['purchases', 'capture', '--all', '--apply', '--revision', 'review-1', '--request', request, '--url', fake.url], { configDir });
    assert.notEqual(result.code, 0);
    assert.equal(result.errJson?.error?.details?.request_id, request);
    assert.equal(result.errJson?.error?.details?.revision, 'review-1');
    assert.match(result.errJson?.error?.hint ?? '', /same/i);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-021 capture reports the unsupported adapter reason from a conflict response', async () => {
  const fake = await fakeSupabase({ handler: ({ url, send }) => {
    if (url.pathname !== '/functions/v1/purchase-capture') return false;
    send(409, { complete: false, missing: ['odoo_purchase_capture'], erp_write: false });
    return true;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const result = await runCli(['purchases', 'capture', '--all', '--dry-run', '--url', fake.url], { configDir });
    assert.equal(result.code, 2);
    assert.deepEqual(result.errJson?.error?.details?.missing, ['odoo_purchase_capture']);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-012 capture commands reject missing or conflicting scopes before a request', async () => {
  const calls = [];
  const fake = await fakeSupabase({ handler: ({ url }) => { calls.push(url.pathname); return false; } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const project = '22222222-2222-4222-8222-222222222222';
    for (const args of [
      ['purchases', 'capture', '--dry-run'],
      ['purchases', 'capture', '--all', '--project', project, '--dry-run'],
      ['purchases', 'capture-report'],
      ['purchases', 'capture-report', '--all', '--project', project],
    ]) {
      const result = await runCli([...args, '--url', fake.url], { configDir });
      assert.notEqual(result.code, 0, result.out);
    }
    assert.equal(calls.includes('/functions/v1/purchase-capture'), false);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-062 capture apply prints same-scope report after refusals', async () => {
  const calls = [];
  const fake = await fakeSupabase({ handler: ({ url, body, send }) => {
    if (url.pathname !== '/functions/v1/purchase-capture') return false;
    const payload = JSON.parse(body); calls.push(payload);
    send(200, payload.action === 'apply' ? { complete: false, refused: 1, results: [{ reason: 'source_stale' }] } : { complete: true, reports: [{ ledgerMinor: '100' }] });
    return true;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const project = '22222222-2222-4222-8222-222222222222';
    const result = await runCli(['purchases', 'capture', '--project', project, '--apply', '--revision', 'r1', '--request', '11111111-1111-4111-8111-111111111111', '--url', fake.url], { configDir });
    assert.equal(result.code, 2, result.err);
    assert.equal(result.json.refused, 1);
    assert.equal(result.json.results[0].reason, 'source_stale');
    assert.equal(result.json.report.reports[0].ledgerMinor, '100');
    assert.deepEqual(calls[1], { action: 'report', scope: { projectId: project } });
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-062 capture apply survives unavailable report', async () => {
  const fake = await fakeSupabase({ handler: ({ url, body, send }) => {
    if (url.pathname !== '/functions/v1/purchase-capture') return false;
    send(JSON.parse(body).action === 'apply' ? 200 : 503, JSON.parse(body).action === 'apply' ? { complete: true, results: [{ procurement_id: 'saved' }] } : { error: 'unavailable' });
    return true;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const result = await runCli(['purchases', 'capture', '--all', '--apply', '--revision', 'r1', '--request', '11111111-1111-4111-8111-111111111111', '--url', fake.url], { configDir });
    assert.equal(result.code, 0, result.err);
    assert.equal(result.json.results[0].procurement_id, 'saved');
    assert.deepEqual(result.json.report, { complete: false, missing: ['report_unavailable'] });
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-024 pay captured invoice through CLI', async () => {
  const fake = await fakeSupabase({ handler: ({ url, send }) => {
    if (url.pathname === '/functions/v1/adapter-dispatch') { send(200, { outcome: 'confirmed' }); return true; }
    return false;
  } });
  const configDir = tmpDir();
  const purchase = '11111111-1111-4111-8111-111111111111';
  const invoice = '22222222-2222-4222-8222-222222222222';
  const intent = '33333333-3333-4333-8333-333333333333';
  const args = ['purchases', 'pay-captured', purchase, '--invoice-document', invoice, '--amount', '25.00', '--date', '2026-11-15', '--intent', intent];
  const expected = { domain: 'procurement', operation: 'create', idempotencyKey: intent, record: { id: intent, procurementId: purchase, erp_doc_kind: 'payment', capturedInvoiceDocumentId: invoice, paid_amount: 25, date: '2026-11-15' } };
  try {
    seedCredentials(configDir, fake.url);
    const dry = await runCli([...args, '--url', fake.url], { configDir });
    assert.equal(dry.code, 0, dry.err);
    assert.deepEqual(dry.json.request, expected);
    assert.equal(dry.json.dry_run, true);
    assert.equal(fake.requests.length, 0);
    const sent = await runCli([...args, '--confirm', '--url', fake.url], { configDir });
    assert.equal(sent.code, 0, sent.err);
    const writes = fake.requests.filter(r => r.path === '/functions/v1/adapter-dispatch');
    assert.equal(writes.length, 1);
    assert.deepEqual(JSON.parse(writes[0].body), expected);
    for (const bad of [
      ['purchases', 'pay-captured', 'not-a-uuid', ...args.slice(3)],
      ['purchases', 'pay-captured', purchase, '--invoice-document', 'INV-RAW', '--amount', '25', '--date', '2026-11-15', '--intent', intent],
      ['purchases', 'pay-captured', purchase, '--invoice-document', invoice, '--amount', '-1', '--date', '2026-11-15', '--intent', intent],
      ['purchases', 'pay-captured', purchase, '--invoice-document', invoice, '--amount', 'NaN', '--date', '2026-11-15', '--intent', intent],
      ['purchases', 'pay-captured', purchase, '--invoice-document', invoice, '--amount', '25', '--date', '2026-02-30', '--intent', intent],
      ['purchases', 'pay-captured', purchase, '--invoice-document', invoice, '--amount', '25', '--date', '2026-11-15'],
      [...args, '--invoice-id', invoice],
      [...args, '--invoice-document', invoice],
    ]) {
      const count = fake.requests.length;
      const result = await runCli([...bad, '--confirm', '--url', fake.url], { configDir });
      assert.equal(result.code, 2, bad.join(' '));
      assert.equal(fake.requests.length, count);
    }
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-024 pay captured invoice refuses more than two decimal places before preview or send', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const args = ['purchases', 'pay-captured', '11111111-1111-4111-8111-111111111111', '--invoice-document', '22222222-2222-4222-8222-222222222222', '--amount', '25.001', '--date', '2026-11-15', '--intent', '33333333-3333-4333-8333-333333333333', '--url', fake.url];
    for (const extra of [[], ['--confirm']]) {
      const result = await runCli([...args, ...extra], { configDir });
      assert.equal(result.code, 2, result.out);
      assert.equal(fake.requests.length, 0);
    }
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

const assignRow = (n, extra = {}) => ({ request_id: `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`, source_id: `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`, decision: 'project', project_id: '22222222-2222-4222-8222-222222222222', ...extra });
const assignFile = (dir, rows) => { const file = path.join(dir, 'assignments.json'); fs.writeFileSync(file, JSON.stringify(rows)); return file; };

test('AC-ROP-012 assign is a preview unless --apply carries the reviewed revision', async () => {
  const calls = [];
  const fake = await fakeSupabase({ handler: ({ url, body, send }) => {
    if (url.pathname !== '/functions/v1/purchase-capture') return false;
    const payload = JSON.parse(body); calls.push(payload);
    send(200, { complete: true, revision: 'review-1', dry_run: payload.dryRun, results: payload.rows.map(r => ({ request_id: r.request_id, source_id: r.source_id, outcome: 'create', erp_write: false })), erp_write: false });
    return true;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = assignFile(configDir, [assignRow(1)]);
    const preview = await runCli(['purchases', 'assign', file, '--url', fake.url], { configDir });
    assert.equal(preview.code, 0, preview.err);
    assert.equal(preview.json.erp_write, false);
    assert.match(preview.json.next, /--apply --revision review-1/);
    const apply = await runCli(['purchases', 'assign', file, '--apply', '--revision', 'review-1', '--url', fake.url], { configDir });
    assert.equal(apply.code, 0, apply.err);
    assert.deepEqual(calls.map(c => [c.dryRun, c.expectedRevision]), [[true, 'preview'], [false, 'review-1']]);
    assert.ok(!/key|token|secret/i.test(preview.out + apply.out + preview.err), 'no credential is printed');
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-012 assign refuses locally: apply without revision, 501 rows, bad rows', async () => {
  const calls = [];
  const fake = await fakeSupabase({ handler: ({ url, send }) => { calls.push(url.pathname); send(200, {}); return true; } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = assignFile(configDir, [assignRow(1)]);
    const noRevision = await runCli(['purchases', 'assign', file, '--apply', '--url', fake.url], { configDir });
    assert.notEqual(noRevision.code, 0);
    const big = assignFile(configDir, Array.from({ length: 501 }, (_, i) => assignRow(i + 1)));
    const tooMany = await runCli(['purchases', 'assign', big, '--url', fake.url], { configDir });
    assert.equal(tooMany.code, 2);
    const bad = assignFile(configDir, [assignRow(1, { decision: undefined })]);
    const refused = await runCli(['purchases', 'assign', bad, '--url', fake.url], { configDir });
    assert.equal(refused.code, 2);
    assert.equal(calls.includes('/functions/v1/purchase-capture'), false);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-012 assign exits 2 when a row is refused and keeps the next step', async () => {
  const fake = await fakeSupabase({ handler: ({ url, body, send }) => {
    if (url.pathname !== '/functions/v1/purchase-capture') return false;
    const payload = JSON.parse(body);
    send(200, { complete: true, revision: 'review-1', results: payload.rows.map(r => ({ request_id: r.request_id, source_id: r.source_id, outcome: 'refused', reason: 'source_tagged', erp_write: false })), erp_write: false });
    return true;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const result = await runCli(['purchases', 'assign', assignFile(configDir, [assignRow(1)]), '--url', fake.url], { configDir });
    assert.equal(result.code, 2);
    assert.equal(result.json?.rows[0].reason, 'source_tagged');
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-012 an unknown assign outcome retains the revision for the same-command retry', async () => {
  const fake = await fakeSupabase({ handler: ({ url, send }) => { if (url.pathname !== '/functions/v1/purchase-capture') return false; send(503, { error: 'unavailable' }); return true; } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const result = await runCli(['purchases', 'assign', assignFile(configDir, [assignRow(1)]), '--apply', '--revision', 'review-1', '--url', fake.url], { configDir });
    assert.notEqual(result.code, 0);
    assert.equal(result.errJson?.error?.details?.revision, 'review-1');
    assert.match(result.errJson?.error?.hint ?? '', /same/i);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-021 assign reports an unsupported adapter reason with exit 2', async () => {
  const fake = await fakeSupabase({ handler: ({ url, send }) => { if (url.pathname !== '/functions/v1/purchase-capture') return false; send(409, { complete: false, missing: ['invoice_assignment'], erp_write: false }); return true; } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const result = await runCli(['purchases', 'assign', assignFile(configDir, [assignRow(1)]), '--url', fake.url], { configDir });
    assert.equal(result.code, 2);
    assert.deepEqual(result.errJson?.error?.details?.missing, ['invoice_assignment']);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-ROP-012 assign refuses a missing file, a revision without --apply and a file that is not JSON', async () => {
  const calls = [];
  const fake = await fakeSupabase({ handler: ({ url, send }) => { calls.push(url.pathname); send(200, {}); return true; } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = assignFile(configDir, [assignRow(1)]);
    const notJson = path.join(configDir, 'broken.json');
    fs.writeFileSync(notJson, '{ nope');
    for (const args of [['purchases', 'assign'], ['purchases', 'assign', file, '--revision', 'r1'], ['purchases', 'assign', notJson]]) {
      const result = await runCli([...args, '--url', fake.url], { configDir });
      assert.notEqual(result.code, 0, args.join(' '));
    }
    assert.equal(calls.includes('/functions/v1/purchase-capture'), false);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

const HISTORY_ROW = { import_key: 'H-1', title: 'Pump spares', project_id: '22222222-2222-4222-8222-222222222222', vendor_id: '33333333-3333-4333-8333-333333333333', approved_outside_pmo_by: 'Owner, 2025-03-01', invoice: { amount: 1000 } };

test('AC-CLIPH-002 purchases import-history sends the file as given; --dry-run writes nothing, a rerun reports skip', async () => {
  const calls = [];
  const fake = await fakeSupabase({ handler: ({ url, body, send }) => {
    if (url.pathname === '/rest/v1/rpc/import_purchase_history') {
      const b = JSON.parse(body);
      calls.push(b);
      send(200, { counts: { create: 0, skip: 1, refused: 0, not_payable: 0 }, results: [{ import_key: 'H-1', outcome: 'skip', reason: 'already_imported' }] });
      return true;
    }
    return false;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'history.json');
    fs.writeFileSync(file, JSON.stringify([HISTORY_ROW]));
    const dry = await runCli(['purchases', 'import-history', file, '--dry-run', '--url', fake.url], { configDir });
    assert.equal(dry.code, 0, dry.err);
    assert.deepEqual(calls[0], { p_rows: [HISTORY_ROW], p_dry_run: true });
    const real = await runCli(['purchases', 'import-history', file, '--url', fake.url], { configDir });
    assert.equal(real.code, 0, real.err);
    assert.deepEqual(calls[1], { p_rows: [HISTORY_ROW], p_dry_run: false });
    assert.equal(JSON.parse(real.out).counts.skip, 1);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-CLIPH-001 import-history exits 2 on a denial and sends nothing for an invalid file', async () => {
  const fake = await fakeSupabase({ handler: ({ url, send }) => {
    if (url.pathname === '/rest/v1/rpc/import_purchase_history') { send(403, { code: '42501', message: 'Only an active Admin can import purchase history.' }); return true; }
    return false;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'history.json');
    fs.writeFileSync(file, JSON.stringify([HISTORY_ROW]));
    const denied = await runCli(['purchases', 'import-history', file, '--url', fake.url], { configDir });
    assert.equal(denied.code, 2, denied.err);
    assert.deepEqual(JSON.parse(denied.out).not_saved_import_keys, ['H-1']);
    const bad = path.join(configDir, 'bad.json');
    fs.writeFileSync(bad, JSON.stringify([{ ...HISTORY_ROW, approved_outside_pmo_by: '' }]));
    const invalid = await runCli(['purchases', 'import-history', bad, '--url', fake.url], { configDir });
    assert.equal(invalid.code, 2);
    assert.match(invalid.err + invalid.out, /invalid_history_file|problem/);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

// ── #1858: pmo correct — loader-created records, previewed, active Admin only ─────────────────────

const CORRECT_PROJECT = { id: 'p-1', code: 'ORG-001', name: 'Plant upgrade', short_name: null, client_id: 'c-1', start_date: null, end_date: '2026-06-30', project_manager_id: null, service_line: null, sector: null, location: null, award_type: null, bidding_entity: null };

/** profiles → `role`; projects → the one project; PATCH → echoes the project with the body applied. */
const correctDb = (role, status = 'active') => ({ url, req, body, send }) => {
  if (url.pathname === '/rest/v1/profiles') return send(200, [{ full_name: 'Owner', role, status }]), true;
  if (url.pathname === '/rest/v1/projects' && req.method === 'GET') return send(200, [CORRECT_PROJECT]), true;
  if (url.pathname === '/rest/v1/projects' && req.method === 'PATCH') return send(200, [{ ...CORRECT_PROJECT, ...JSON.parse(body) }]), true;
  return false;
};
const writesOf = (fake) => fake.requests.filter((q) => q.method !== 'GET');

test('AC-CLICOR-011: pmo correct refuses anyone but an active Admin before it reads the target', async () => {
  for (const [role, status] of [['Project Manager', 'active'], ['Admin', 'disabled']]) {
    const fake = await fakeSupabase({ handler: correctDb(role, status) });
    const configDir = tmpDir();
    try {
      seedCredentials(configDir, fake.url);
      const r = await runCli(['correct', 'project', '--code', 'ORG-001', '--set', 'end_date=2026-12-31', '--url', fake.url], { configDir });
      assert.equal(r.code, 2, r.err);
      assert.match(r.errJson.error.message, /active Admin/);
      assert.equal(fake.requests.some((q) => q.path === '/rest/v1/projects'), false);
      assert.deepEqual(writesOf(fake), []);
    } finally {
      await fake.close();
      fs.rmSync(configDir, { recursive: true, force: true });
    }
  }
});

test('AC-CLICOR-001/002: pmo correct project --dry-run shows before → after and sends no write; the real run sends one PATCH by id', async () => {
  const fake = await fakeSupabase({ handler: correctDb('Admin') });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const dry = await runCli(['correct', 'project', '--code', 'ORG-001', '--set', 'end_date=2026-12-31', '--dry-run', '--url', fake.url], { configDir });
    assert.equal(dry.code, 0, dry.err);
    assert.equal(dry.json.dry_run, true);
    assert.deepEqual(dry.json.fields, [{ field: 'end_date', before: '2026-06-30', after: '2026-12-31', status: 'changed' }]);
    assert.deepEqual(writesOf(fake), []);

    const real = await runCli(['correct', 'project', '--code', 'ORG-001', '--set', 'end_date=2026-12-31', '--url', fake.url], { configDir });
    assert.equal(real.code, 0, real.err);
    assert.equal(real.json.applied, true);
    const patches = writesOf(fake);
    assert.equal(patches.length, 1);
    assert.equal(patches[0].method, 'PATCH');
    assert.equal(patches[0].path, '/rest/v1/projects');
    assert.equal(new URLSearchParams(patches[0].search).get('id'), 'eq.p-1');
    assert.deepEqual(JSON.parse(patches[0].body), { end_date: '2026-12-31' });
    assert.equal(patches[0].headers.prefer, 'return=representation', 'projects is not a gated table: the plain header, as before');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLICOR-004/005: an out-of-scope or invalid --set exits 2 before any request', async () => {
  const fake = await fakeSupabase({ handler: correctDb('Admin') });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    for (const set of ['contract_value=1', 'status=Won', 'code=X', 'currency=USD', 'archived_at=2026-01-01', 'end_date=31/12/2026']) {
      const r = await runCli(['correct', 'project', '--code', 'ORG-001', '--set', set, '--url', fake.url], { configDir });
      assert.equal(r.code, 2, `${set}: ${r.err}`);
    }
    for (const argv of [['correct'], ['correct', 'company', '--set', 'name=x'], ['correct', 'project', '--code', 'C'], ['correct', 'project', '--code', 'C', '--set', 'name']]) {
      assert.equal((await runCli([...argv, '--url', fake.url], { configDir })).code, 2, argv.join(' '));
    }
    assert.deepEqual(fake.requests, []);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLICOR-008: pmo correct budget-line reads its --line row from a file and finds the line by its load identity', async () => {
  const seen = [];
  const handler = (ctx) => {
    const { url, req, send } = ctx;
    if (url.pathname === '/rest/v1/profiles') return send(200, [{ full_name: 'Owner', role: 'Admin', status: 'active' }]), true;
    if (url.pathname === '/rest/v1/projects') return send(200, [CORRECT_PROJECT]), true;
    if (url.pathname === '/rest/v1/budget_versions') return send(200, [{ id: 'v-1', status: 'Draft', version: 1, budget_mode: 'per_year' }]), true;
    if (url.pathname === '/rest/v1/budget_line_items' && req.method === 'GET') {
      seen.push(url.searchParams.get('import_key'));
      return send(200, []), true;
    }
    return false;
  };
  const fake = await fakeSupabase({ handler });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const file = path.join(configDir, 'row.json');
    fs.writeFileSync(file, JSON.stringify({ category: 'Labor', description: 'Site crew', fiscal_year: '2026', budgeted_amount: 1000 }));
    const r = await runCli(['correct', 'budget-line', '--code', 'ORG-001', '--line', `@${file}`, '--set', 'budgeted_amount=1200', '--dry-run', '--url', fake.url], { configDir });
    assert.equal(r.code, 2, r.err);
    assert.match(r.errJson.error.message, /No budget line matches/);
    assert.match(seen[0], /^eq\.bimp2:/);
    assert.deepEqual(writesOf(fake), []);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test("#1858: the gated correction PATCHes (boq_items, budget_line_items) carry the guard's one-row request in the same Prefer header", async () => {
  const LINE_ROW = { id: 'l-1', project_id: 'p-1', import_key: 'L-10', description: 'Pipe laying', unit: 'm', quantity: 10, rate: 100, earning_basis: 'unit_rate' };
  const BUDGET_ROW = { id: 'b-1', budget_version_id: 'v-1', category: 'Labor', description: 'Site crew', fiscal_year: '2026', budgeted_amount: 1000, import_key: 'bimp2:test', import_origin: 2 };
  // Resolution reads answer the row that would match (the identity match itself is AC-CLICOR-008); a PATCH echoes its row with the body applied.
  const handler = ({ url, req, body, send }) => {
    if (url.pathname === '/rest/v1/profiles') return send(200, [{ full_name: 'Owner', role: 'Admin', status: 'active' }]), true;
    if (url.pathname === '/rest/v1/projects' && req.method === 'GET') return send(200, [CORRECT_PROJECT]), true;
    if (url.pathname === '/rest/v1/boq_items' && req.method === 'GET') return send(200, [LINE_ROW]), true;
    if (url.pathname === '/rest/v1/budget_versions') return send(200, [{ id: 'v-1', status: 'Draft', version: 1, budget_mode: 'per_year' }]), true;
    if (url.pathname === '/rest/v1/budget_line_items' && req.method === 'GET') return send(200, [BUDGET_ROW]), true;
    if ((url.pathname === '/rest/v1/boq_items' || url.pathname === '/rest/v1/budget_line_items') && req.method === 'PATCH') {
      return send(200, [{ ...(url.pathname === '/rest/v1/boq_items' ? LINE_ROW : BUDGET_ROW), ...JSON.parse(body) }]), true;
    }
    return false;
  };
  const fake = await fakeSupabase({ handler });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const line = await runCli(['correct', 'contract-line', '--code', 'ORG-001', '--line-key', 'L-10', '--set', 'rate=1500.50', '--url', fake.url], { configDir });
    assert.equal(line.code, 0, line.err);
    const row = { category: 'Labor', description: 'Site crew', fiscal_year: '2026', budgeted_amount: 1000 };
    const budget = await runCli(['correct', 'budget-line', '--code', 'ORG-001', '--line', JSON.stringify(row), '--set', 'budgeted_amount=1200', '--url', fake.url], { configDir });
    assert.equal(budget.code, 0, budget.err);
    const patches = fake.requests.filter((q) => q.method === 'PATCH');
    assert.deepEqual(patches.map((p) => p.path), ['/rest/v1/boq_items', '/rest/v1/budget_line_items']);
    // One header, exactly the guard's lower-case tokens, comma-separated in this order — a second Prefer header or any
    // other spelling is refused by migration 0899.
    for (const p of patches) assert.equal(p.headers.prefer, 'return=representation,handling=strict,max-affected=1');
    assert.deepEqual(JSON.parse(patches[0].body), { rate: 1500.5 });
    assert.deepEqual(JSON.parse(patches[1].body), { budgeted_amount: 1200 });
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('AC-CLICOR-012: a PATCH that returns no row ends pmo correct with exit 1 and no_rows', async () => {
  const fake = await fakeSupabase({ handler: (ctx) => (ctx.req.method === 'PATCH' ? (ctx.send(200, []), true) : correctDb('Admin')(ctx)) });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const r = await runCli(['correct', 'project', '--code', 'ORG-001', '--set', 'end_date=2026-12-31', '--url', fake.url], { configDir });
    assert.equal(r.code, 1, r.err);
    assert.equal(r.errJson.error.code, 'no_rows');
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('#1858: pmo correct is in the command list and the help', async () => {
  assert.ok(COMMANDS.includes('correct'));
  const configDir = tmpDir();
  try {
    const help = await runCli(['--help'], { configDir });
    assert.match(help.out, /pmo correct project/);
    assert.match(help.out, /pmo correct contract-line/);
    assert.match(help.out, /pmo correct budget-line/);
  } finally {
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('#1858: pmo correct refuses flags that do not belong to the subcommand, with a plain message, before any request', async () => {
  const fake = await fakeSupabase({ handler: correctDb('Admin') });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const cases = [
      [['correct', 'project', '--code', 'C', '--line-key', 'L-1', '--set', 'name=x'], /--line-key/],
      [['correct', 'project', '--code', 'C', '--line', '{}', '--set', 'name=x'], /--line\b/],
      [['correct', 'contract-line', '--code', 'C', '--line', '{}', '--line-key', 'L-1', '--set', 'rate=1'], /--line\b/],
      [['correct', 'budget-line', '--code', 'C', '--line', '{}', '--line-key', 'L-1', '--set', 'budgeted_amount=1'], /--line-key/],
      [['correct', 'project', '--code', 'C', '--name', 'N', '--set', 'name=x'], /not both/],
      [['correct', 'project', '--code', 'C', '--client', 'A', '--set', 'name=x'], /not both/],
    ];
    for (const [argv, message] of cases) {
      const r = await runCli([...argv, '--url', fake.url], { configDir });
      assert.equal(r.code, 2, argv.join(' '));
      assert.match(r.errJson.error.message, message, argv.join(' '));
    }
    assert.deepEqual(fake.requests, []);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

test('#1858: the load-tier table refusal names pmo correct, and the help uses the glossary terms', async () => {
  const fake = await fakeSupabase();
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const r = await runCli(['update', 'boq_items', '{"rate":1}', '--filter', 'id=eq.x', '--url', fake.url], { configDir });
    assert.equal(r.code, 2);
    assert.match(r.errJson.error.message, /pmo load.*pmo correct|pmo correct.*pmo load/);
    assert.deepEqual(fake.requests, []);
    const help = await runCli(['--help'], { configDir });
    assert.match(help.out, /bill-of-quantities item/);
    assert.match(help.out, /budget line item/);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
});

// ── #1789: pmo bid win|lose|decline records the outcome of an existing bid through transition_project ──

const BID_ID = '17890000-0000-4000-8000-000000000001';
const BID_ROW = { id: BID_ID, name: 'Survey bid', status: 'Negotiation', contract_value: 125000, contract_value_set_at: '2026-10-01T00:00:00Z' };

/** The project read, the signed-in profile, and transition_project (refused when rpcError is given). */
const bidDb = ({ role = 'Admin', status = 'active', project = BID_ROW, rpcError } = {}) => ({ url, req, send }) => {
  if (url.pathname === '/rest/v1/profiles') return send(200, [{ full_name: 'Owner', role, status }]), true;
  if (url.pathname === '/rest/v1/projects' && req.method === 'GET') return send(200, project ? [project] : []), true;
  if (url.pathname === '/rest/v1/rpc/transition_project') {
    if (rpcError) return send(rpcError.status, rpcError.body), true;
    return send(204), true;
  }
  return false;
};

async function withBidCli(db, fn) {
  const fake = await fakeSupabase({ handler: db });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const cli = (args) => runCli(['bid', ...args, '--url', fake.url], { configDir });
    const rpcs = () => fake.requests.filter((q) => q.path === '/rest/v1/rpc/transition_project');
    await fn({ cli, rpcs, fake });
    assert.deepEqual(fake.handlerErrors, []);
  } finally {
    await fake.close();
    fs.rmSync(configDir, { recursive: true, force: true });
  }
}

const WIN = ['win', BID_ID, '--ref', 'SO-77', '--date', '2026-09-12', '--value', '125000'];

test('AC-1789-CLI-001: pmo bid win previews first and writes nothing', async () => {
  await withBidCli(bidDb(), async ({ cli, rpcs, fake }) => {
    const result = await cli(WIN);
    assert.equal(result.code, 0, result.err);
    assert.equal(result.json.applied, false);
    assert.equal(result.json.from, 'Negotiation');
    assert.equal(result.json.to, 'Won, Pending KoM');
    assert.equal(result.json.contract_value, 125000);
    assert.match(result.json.next, /--apply/);
    assert.deepEqual(rpcs(), []);
    const read = fake.requests.find((q) => q.path === '/rest/v1/projects');
    assert.equal(new URLSearchParams(read.search).get('id'), `eq.${BID_ID}`);
  });
});

test('AC-1789-CLI-002: pmo bid win --apply records the win through transition_project with the user token', async () => {
  await withBidCli(bidDb(), async ({ cli, rpcs }) => {
    const result = await cli([...WIN, '--apply']);
    assert.equal(result.code, 0, result.err);
    assert.equal(result.json.applied, true);
    assert.equal(result.json.to, 'Won, Pending KoM');
    const [rpc] = rpcs();
    assert.equal(rpc.method, 'POST');
    assert.equal(rpc.headers.authorization, 'Bearer access-1');
    assert.deepEqual(JSON.parse(rpc.body), { p_id: BID_ID, p_to: 'Won, Pending KoM', p_customer_contract_ref: 'SO-77', p_contract_date: '2026-09-12' });
  });
});

test('AC-1789-CLI-003: a win missing the order number, date or contract value is refused and sends nothing', async () => {
  await withBidCli(bidDb(), async ({ cli, rpcs }) => {
    const drop = (flag) => { const a = [...WIN]; a.splice(a.indexOf(flag), 2); return [...a, '--apply']; };
    for (const [args, message] of [[drop('--ref'), /client order number/], [drop('--date'), /--date/], [drop('--value'), /--value/]]) {
      const result = await cli(args);
      assert.equal(result.code, 2, args.join(' '));
      assert.match(JSON.stringify(result.errJson.error), message);
    }
    assert.deepEqual(rpcs(), []);
  });
  await withBidCli(bidDb({ project: { ...BID_ROW, contract_value: null } }), async ({ cli, rpcs }) => {
    const result = await cli([...WIN, '--apply']);
    assert.equal(result.code, 2);
    assert.match(JSON.stringify(result.errJson.error), /no contract value/);
    assert.deepEqual(rpcs(), []);
  });
});

test('AC-1789-CLI-004: pmo bid lose and decline record the reason through transition_project', async () => {
  await withBidCli(bidDb(), async ({ cli, rpcs }) => {
    const lost = await cli(['lose', BID_ID, '--reason', 'competitor', '--note', 'Lower price', '--apply']);
    assert.equal(lost.code, 0, lost.err);
    assert.equal(lost.json.to, 'Loss Tender');
    const declined = await cli(['decline', BID_ID, '--reason', 'capacity', '--apply']);
    assert.equal(declined.code, 0, declined.err);
    assert.equal(declined.json.to, 'Declined');
    assert.deepEqual(rpcs().map((q) => JSON.parse(q.body)), [
      { p_id: BID_ID, p_to: 'Loss Tender', p_lost_reason: 'competitor', p_lost_note: 'Lower price' },
      { p_id: BID_ID, p_to: 'Declined', p_lost_reason: 'capacity' },
    ]);
    const noReason = await cli(['lose', BID_ID, '--apply']);
    assert.equal(noReason.code, 2);
    assert.match(JSON.stringify(noReason.errJson.error), /--reason/);
    assert.equal(rpcs().length, 2);
  });
});

test('AC-1789-CLI-005: a role other than an active Admin is refused before anything is read or written', async () => {
  for (const [role, status] of [['Project Manager', 'active'], ['Finance', 'active'], ['Admin', 'disabled']]) {
    await withBidCli(bidDb({ role, status }), async ({ cli, rpcs, fake }) => {
      const result = await cli([...WIN, '--apply']);
      assert.equal(result.code, 2);
      assert.match(result.errJson.error.message, /active Admin/);
      assert.deepEqual(rpcs(), []);
      assert.equal(fake.requests.some((q) => q.path === '/rest/v1/projects'), false);
    });
  }
});

test('AC-1789-CLI-006: a refusal from transition_project stays a refusal', async () => {
  const body = { code: '42501', message: "this deal's contract value was not set by anyone senior to you, so you cannot win it" };
  await withBidCli(bidDb({ rpcError: { status: 403, body } }), async ({ cli, rpcs }) => {
    const result = await cli([...WIN, '--apply']);
    assert.notEqual(result.code, 0);
    assert.equal(result.json, null);
    assert.match(result.errJson.error.message, /cannot win it/);
    assert.equal(rpcs().length, 1);
  });
});

test('AC-1789-CLI-007: pmo bid needs a known outcome, a project UUID and a project the user can see', async () => {
  await withBidCli(bidDb({ project: null }), async ({ cli, rpcs }) => {
    for (const args of [['award', BID_ID], ['win', 'not-a-uuid'], ['win']]) {
      const result = await cli(args);
      assert.equal(result.code, 2, args.join(' '));
      assert.match(result.errJson.error.message, /pmo bid/);
    }
    const missing = await cli([...WIN, '--apply']);
    assert.equal(missing.code, 2);
    assert.match(missing.errJson.error.message, /No project/);
    assert.deepEqual(rpcs(), []);
  });
});

test('AC-CLUI-002 purchases undo-import previews by default and applies only with --confirm; the reason travels with it', async () => {
  const calls = [];
  const fake = await fakeSupabase({ handler: ({ url, body, send }) => {
    if (url.pathname === '/rest/v1/rpc/undo_imported_purchase') {
      const b = JSON.parse(body);
      calls.push(b);
      send(200, { outcome: 'undo', dry_run: b.p_dry_run, import_key: b.p_import_key, erp_write: false });
      return true;
    }
    return false;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const preview = await runCli(['purchases', 'undo-import', 'H-1', '--reason', 'Wrong project', '--url', fake.url], { configDir });
    assert.equal(preview.code, 0, preview.err);
    assert.deepEqual(calls[0], { p_import_key: 'H-1', p_reason: 'Wrong project', p_dry_run: true });
    const applied = await runCli(['purchases', 'undo-import', 'H-1', '--reason', 'Wrong project', '--confirm', '--url', fake.url], { configDir });
    assert.equal(applied.code, 0, applied.err);
    assert.deepEqual(calls[1], { p_import_key: 'H-1', p_reason: 'Wrong project', p_dry_run: false });
    assert.equal(JSON.parse(applied.out).dry_run, false);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-CLUI-001 undo-import without a key or a reason sends nothing', async () => {
  const calls = [];
  const fake = await fakeSupabase({ handler: ({ url, send }) => { if (url.pathname.includes('undo_imported_purchase')) { calls.push(1); send(200, {}); return true; } return false; } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    for (const args of [['purchases', 'undo-import', '--reason', 'x'], ['purchases', 'undo-import', 'H-1'], ['purchases', 'undo-import', 'H-1', '--reason', ' ']]) {
      const r = await runCli([...args, '--url', fake.url], { configDir });
      assert.equal(r.code, 2, args.join(' '));
    }
    assert.equal(calls.length, 0);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

test('AC-CLUI-003 undo-import exits 1 when the purchase has later records, naming what blocks it; exit 2 for a non-Admin', async () => {
  let mode = 'refuse';
  const fake = await fakeSupabase({ handler: ({ url, send }) => {
    if (url.pathname === '/rest/v1/rpc/undo_imported_purchase') {
      if (mode === 'deny') send(403, { code: '42501', message: 'Only an active Admin can undo an imported purchase.' });
      else send(200, { outcome: 'refused', reason: 'has_later_records', blocked_by: ['payments'], erp_write: false });
      return true;
    }
    return false;
  } });
  const configDir = tmpDir();
  try {
    seedCredentials(configDir, fake.url);
    const refused = await runCli(['purchases', 'undo-import', 'H-1', '--reason', 'Wrong vendor', '--confirm', '--url', fake.url], { configDir });
    assert.equal(refused.code, 1, refused.err);
    assert.deepEqual(JSON.parse(refused.out).blocked_by, ['payments']);
    mode = 'deny';
    const denied = await runCli(['purchases', 'undo-import', 'H-1', '--reason', 'Wrong vendor', '--url', fake.url], { configDir });
    assert.equal(denied.code, 2, denied.err);
  } finally { await fake.close(); fs.rmSync(configDir, { recursive: true, force: true }); }
});

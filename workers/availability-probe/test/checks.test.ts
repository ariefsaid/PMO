/**
 * checks.test.ts — AC-2/AC-3/AC-4/AC-5: the three checks against scripted fake fetches,
 * including the read-only guarantee (every post-auth request is a GET) and timeout classification.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFrontend, checkApi, runJourney, fetchBounded, CODES } from '../src/checks.ts';
import type { ProbeConfig } from '../src/env.ts';
import type { FetchLike } from '../src/checks.ts';

const CFG: ProbeConfig = {
  frontendUrl: 'https://app.example.dev',
  supabaseUrl: 'https://ref.example.supabase.co',
  anonKey: 'anon-key-for-tests',
  posthogHost: 'https://us.i.posthog.com',
  posthogProjectKey: 'phc_test',
  probeEmail: 'probe@example.test',
  probePassword: 'probe-pass-not-a-real-secret',
  location: 'test-box',
  environment: 'box',
  frontendMarker: 'id="root"',
  journeyTable: 'companies',
};

/** A scripted fetch: pops one handler per call; records every (method, url) it saw. */
function scriptedFetch(handlers: Array<(url: string, init?: RequestInit) => Response | Promise<Response>>) {
  const seen: Array<{ method: string; url: string }> = [];
  const impl: FetchLike = async (url, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    seen.push({ method, url });
    const h = handlers.shift();
    if (!h) throw new Error(`unexpected extra request: ${method} ${url}`);
    return h(url, init);
  };
  return { impl, seen };
}

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

const HTML = '<!DOCTYPE html><html><head><title>PMO Portal</title></head><body><div id="root"></div></body></html>';

test('AC-2: frontend 200 + marker is ok with status_code 200', async () => {
  const { impl } = scriptedFetch([() => new Response(HTML, { status: 200 })]);
  const o = await checkFrontend(CFG, impl);
  assert.equal(o.ok, true);
  assert.equal(o.status_code, 200);
  assert.equal(o.error_code, undefined);
});

test('AC-2: frontend 200 without the mount marker fails MARKER_MISSING', async () => {
  const { impl } = scriptedFetch([() => new Response('<html><body>nothing here</body></html>', { status: 200 })]);
  const o = await checkFrontend(CFG, impl);
  assert.equal(o.ok, false);
  assert.equal(o.error_code, CODES.MARKER_MISSING);
});

test('AC-2: frontend non-200 fails with a stable HTTP_<status> code', async () => {
  const { impl } = scriptedFetch([() => new Response('nope', { status: 503 })]);
  const o = await checkFrontend(CFG, impl);
  assert.equal(o.ok, false);
  assert.equal(o.error_code, 'HTTP_503');
  assert.equal(o.status_code, 503);
});

test('AC-3: api health 200 with the expected shape is ok and carries release=version', async () => {
  const { impl, seen } = scriptedFetch([
    () => jsonRes(200, { ok: true, service: 'pmo-edge', version: 'v0.49.0-12', ts: '2026-12-02T00:00:00Z' }),
  ]);
  const o = await checkApi(CFG, impl);
  assert.equal(o.ok, true);
  assert.equal(o.release, 'v0.49.0-12');
  assert.equal(seen[0].url, 'https://ref.example.supabase.co/functions/v1/health');
  assert.equal(seen[0].method, 'GET');
});

test('AC-3: api wrong shape (200 but not the health body) fails SHAPE', async () => {
  const { impl } = scriptedFetch([() => jsonRes(200, { hello: 'world' })]);
  const o = await checkApi(CFG, impl);
  assert.equal(o.ok, false);
  assert.equal(o.error_code, CODES.SHAPE);
});

test('AC-3: api non-200 fails with HTTP_<status>', async () => {
  const { impl } = scriptedFetch([() => new Response('gateway timeout', { status: 504 })]);
  const o = await checkApi(CFG, impl);
  assert.equal(o.ok, false);
  assert.equal(o.error_code, 'HTTP_504');
});

test('AC-4: journey signs in, reads companies via GET, and issues NO write request', async () => {
  const { impl, seen } = scriptedFetch([
    () => jsonRes(200, { access_token: 'jwt-probe-session-token' }),
    () => jsonRes(200, [{ id: 'not-a-real-record-just-shape' }]),
  ]);
  const o = await runJourney(CFG, impl);
  assert.equal(o.ok, true);
  assert.equal(o.status_code, 200);
  // The only non-GET is the auth grant; the data read is a GET on the journey table.
  assert.equal(seen.length, 2);
  assert.deepEqual(seen.map((r) => r.method), ['POST', 'GET']);
  assert.ok(seen[0].url.endsWith('/auth/v1/token?grant_type=password'));
  assert.ok(seen[1].url.includes('/rest/v1/companies?select=id&limit=1'));
  const writes = seen.filter((r) => ['PATCH', 'PUT', 'DELETE'].includes(r.method));
  assert.deepEqual(writes, [], 'the journey must never issue a business write');
});

test('AC-4: journey auth rejection yields AUTH_REJECTED and no credential text in the outcome', async () => {
  const { impl } = scriptedFetch([() => jsonRes(400, { error: 'invalid_grant', error_description: 'bad creds' })]);
  const o = await runJourney(CFG, impl);
  assert.equal(o.ok, false);
  assert.equal(o.error_code, CODES.AUTH_REJECTED);
  const flat = JSON.stringify(o);
  assert.ok(!flat.includes('probe@example.test'), 'no email in the outcome');
  assert.ok(!flat.includes('probe-pass'), 'no password in the outcome');
});

test('AC-4: journey read non-array body fails READ_SHAPE', async () => {
  const { impl } = scriptedFetch([
    () => jsonRes(200, { access_token: 'jwt' }),
    () => jsonRes(200, { message: 'not an array' }),
  ]);
  const o = await runJourney(CFG, impl);
  assert.equal(o.ok, false);
  assert.equal(o.error_code, CODES.READ_SHAPE);
});

test('AC-4: journey without configured identity reports NOT_CONFIGURED and makes no request', async () => {
  const { impl, seen } = scriptedFetch([]);
  const o = await runJourney({ ...CFG, probeEmail: undefined, probePassword: undefined }, impl);
  assert.equal(o.ok, false);
  assert.equal(o.error_code, CODES.NOT_CONFIGURED);
  assert.deepEqual(seen, [], 'no request at all when the identity is not configured');
});

test('AC-5: a fetch that never settles classifies as TIMEOUT within the deadline', async () => {
  const never: FetchLike = (_url, init) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const e = new Error('The operation was aborted');
        e.name = 'AbortError';
        reject(e);
      });
    });
  const t0 = 1_000;
  let clock = t0;
  const now = () => clock;
  const o = await checkFrontend(CFG, never, now, 25);
  assert.equal(o.ok, false);
  assert.equal(o.error_code, CODES.TIMEOUT);
  assert.ok(o.duration_ms >= 0 && o.duration_ms < 10_000, 'duration stays bounded');
});

test('AC-5: a transport error (DNS/refused) classifies as NETWORK, not a crash', async () => {
  const { impl } = scriptedFetch([]);
  const broken: FetchLike = async () => {
    throw Object.assign(new Error('getaddrinfo EAI_AGAIN'), { name: 'TypeError' });
  };
  void impl;
  const o = await checkApi(CFG, broken);
  assert.equal(o.ok, false);
  assert.equal(o.error_code, CODES.NETWORK);
});

test('Q-1: fetchBounded keeps its abort timer armed until the response body is read (stalling body times out)', async () => {
  let signalAbortedDuringBody = false;
  const stallingBodyFetch: FetchLike = async (_url, init) => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('<html><body>partial...'));
        init?.signal?.addEventListener('abort', () => {
          signalAbortedDuringBody = true;
          controller.error(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        });
      },
    });
    return new Response(stream, { status: 200 });
  };

  const res = await fetchBounded(stallingBodyFetch, CFG.frontendUrl, { method: 'GET' }, 30, {
    readText: true,
    expectedStatus: 200,
  });
  assert.equal(res.err, 'timeout');
  assert.equal(signalAbortedDuringBody, true, 'abort signal must still fire while reading the body');
});

test('Q-1: checkFrontend and checkApi classify a 200 response whose body stalls as TIMEOUT (not NETWORK/SHAPE)', async () => {
  const stallingStreamFetch: FetchLike = async () => {
    // A stream that never closes and does not listen to signal itself — fetchBounded must still abort it.
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"ok":true'));
      },
    });
    return new Response(stream, { status: 200 });
  };

  const fe = await checkFrontend(CFG, stallingStreamFetch, Date.now, 30);
  assert.equal(fe.ok, false);
  assert.equal(fe.error_code, CODES.TIMEOUT);

  const api = await checkApi(CFG, stallingStreamFetch, Date.now, 30);
  assert.equal(api.ok, false);
  assert.equal(api.error_code, CODES.TIMEOUT);
});

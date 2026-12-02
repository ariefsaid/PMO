/**
 * posthog.test.ts — AC-6: the capture-API wire contract and failure tallying.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ingestProbeEvents, captureBody } from '../src/posthog.ts';
import { buildRunEvents } from '../src/probeResult.ts';
import type { ProbeConfig } from '../src/env.ts';
import type { FetchLike } from '../src/checks.ts';

const CFG: ProbeConfig = {
  frontendUrl: 'https://app.example.dev',
  supabaseUrl: 'https://ref.example.supabase.co',
  anonKey: 'anon',
  posthogHost: 'https://us.i.posthog.com',
  posthogProjectKey: 'phc_test_token',
  location: 'test-box',
  environment: 'box',
  frontendMarker: 'id="root"',
  journeyTable: 'companies',
};

const EVENTS = buildRunEvents(
  [
    { check: 'fe', ok: true, duration_ms: 10, status_code: 200 },
    { check: 'api', ok: true, duration_ms: 20, status_code: 200 },
    { check: 'journey', ok: true, duration_ms: 30, status_code: 200 },
  ],
  { location: 'test-box', environment: 'box', run_id: '22222222-2222-4222-8222-222222222222' },
).events;

function recordingFetch(status = 200) {
  const bodies: Array<Record<string, unknown>> = [];
  const impl: FetchLike = async (_url, init) => {
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return new Response('{}', { status });
  };
  return { impl, bodies };
}

test('AC-6: each event POSTs to /i/v0/e/ with api_key, event, distinct_id, $process_person_profile:false', async () => {
  const { impl, bodies } = recordingFetch();
  const r = await ingestProbeEvents(CFG, EVENTS, impl);
  assert.equal(r.sent, 4);
  assert.equal(r.failed, 0);
  assert.deepEqual(r.failures, []);
  assert.equal(bodies.length, 4);
  for (const b of bodies) {
    assert.equal(b.api_key, 'phc_test_token');
    assert.equal(b.event, 'probe_run');
    assert.equal(b.distinct_id, 'probe:availability');
    const props = b.properties as Record<string, unknown>;
    assert.equal(props.$process_person_profile, false);
    assert.equal(props.run_id, '22222222-2222-4222-8222-222222222222');
    for (const key of Object.keys(props)) {
      assert.ok(
        key === '$process_person_profile' ||
          ['check', 'ok', 'duration_ms', 'status_code', 'release', 'location', 'error_code', 'environment', 'failed_checks', 'run_id'].includes(key),
        `wire property outside the allowlist: ${key}`,
      );
    }
  }
});

test('AC-6: captureBody shape is exactly the documented capture-API fields', () => {
  const body = captureBody(CFG, EVENTS[0]);
  assert.deepEqual(Object.keys(body).sort(), ['api_key', 'distinct_id', 'event', 'properties']);
});

test('AC-7: a non-2xx ingest response is counted as a failure with a stable code', async () => {
  const { impl } = recordingFetch(401);
  const r = await ingestProbeEvents(CFG, EVENTS, impl);
  assert.equal(r.sent, 0);
  assert.equal(r.failed, 4);
  assert.deepEqual(r.failures, ['HTTP_401', 'HTTP_401', 'HTTP_401', 'HTTP_401']);
});

test('AC-7: a throwing/timeout ingest is counted, never thrown', async () => {
  const failing: FetchLike = async () => {
    throw new Error('connection reset');
  };
  const r = await ingestProbeEvents(CFG, EVENTS, failing);
  assert.equal(r.failed, 4);
  assert.deepEqual(r.failures, ['NETWORK', 'NETWORK', 'NETWORK', 'NETWORK']);

  const hanging: FetchLike = (_url, init) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const e = new Error('aborted');
        e.name = 'AbortError';
        reject(e);
      });
    });
  const r2 = await ingestProbeEvents(CFG, EVENTS.slice(0, 1), hanging, 20);
  assert.deepEqual(r2.failures, ['TIMEOUT']);
});

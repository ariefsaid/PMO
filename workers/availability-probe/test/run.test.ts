/**
 * run.test.ts — AC-7/AC-8/AC-9: the run orchestration (happy path, PostHog-down notification,
 * missing-key posture, guarded manual trigger through the worker's fetch handler).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runProbe, summarizeForLog } from '../src/run.ts';
import workerDefault from '../src/index.ts';
import type { ProbeEnv } from '../src/env.ts';
import type { FetchLike } from '../src/checks.ts';

const GOOD_ENV: ProbeEnv = {
  FRONTEND_URL: 'https://app.example.dev',
  SUPABASE_URL: 'https://ref.example.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key',
  POSTHOG_HOST: 'https://ph.example.ingest',
  POSTHOG_PROJECT_KEY: 'phc_run_test',
  PROBE_EMAIL: 'probe@example.test',
  PROBE_PASSWORD: 'probe-pass',
  PROBE_LOCATION: 'test-box',
  PROBE_ENVIRONMENT: 'box',
};

const HTML = '<html><body><div id="root"></div></body></html>';

/** A fake fetch serving the three-check happy path plus capture-API / telegram recording. */
function happyFetch(opts: { ingestStatus?: number; telegramCalls?: number } = {}) {
  const calls: Array<{ url: string; method: string; body?: unknown }> = [];
  const impl: FetchLike = async (url, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
    calls.push({ url, method, body });
    if (url === 'https://app.example.dev') return new Response(HTML, { status: 200 });
    if (url === 'https://ref.example.supabase.co/functions/v1/health') {
      return new Response(JSON.stringify({ ok: true, service: 'pmo-edge', version: 'v9', ts: 'x' }), { status: 200 });
    }
    if (url.endsWith('/auth/v1/token?grant_type=password')) {
      return new Response(JSON.stringify({ access_token: 'jwt' }), { status: 200 });
    }
    if (url.includes('/rest/v1/companies')) return new Response(JSON.stringify([{ id: 'x' }]), { status: 200 });
    if (url.endsWith('/i/v0/e/')) return new Response('{}', { status: opts.ingestStatus ?? 200 });
    if (url.startsWith('https://api.telegram.org/bot')) {
      return new Response('{}', { status: 200 });
    }
    throw new Error(`unexpected fetch: ${method} ${url}`);
  };
  return { impl, calls };
}

const DEPS = { uuid: () => '33333333-3333-4333-8333-333333333333' };

test('happy path: three green checks, four events ingested, no notification', async () => {
  const { impl, calls } = happyFetch();
  const s = await runProbe(GOOD_ENV, { ...DEPS, fetchImpl: impl });
  assert.equal(s.configError, undefined);
  assert.equal(s.checks?.length, 3);
  assert.ok(s.checks?.every((c) => c.ok === true), 'all three checks green');
  assert.equal(s.eventsBuilt, 4);
  assert.equal(s.ingest?.sent, 4);
  assert.equal(s.ingest?.failed, 0);
  assert.equal(s.notified, undefined, 'no notification on a healthy ingest');
  const telegram = calls.filter((c) => c.url.startsWith('https://api.telegram.org'));
  assert.deepEqual(telegram, []);
});

test('AC-7: a failing ingest triggers exactly one independent notification (when configured)', async () => {
  const { impl, calls } = happyFetch({ ingestStatus: 500 });
  const s = await runProbe(
    { ...GOOD_ENV, TELEGRAM_BOT_TOKEN: 'bot-tok', TELEGRAM_CHAT_ID: '42' },
    { ...DEPS, fetchImpl: impl },
  );
  assert.equal(s.ingest?.failed, 4);
  assert.deepEqual(s.notified, { sent: true });
  const telegram = calls.filter((c) => c.url.startsWith('https://api.telegram.org'));
  assert.equal(telegram.length, 1, 'exactly one Telegram attempt per run');
  const text = String((telegram[0].body as { text?: string }).text);
  assert.ok(!text.includes('phc_run_test') && !text.includes('example'), 'no secret or URL in the message');
});

test('AC-7: failing ingest with notification UNCONFIGURED sends nothing and reports the reason', async () => {
  const { impl, calls } = happyFetch({ ingestStatus: 503 });
  const s = await runProbe(GOOD_ENV, { ...DEPS, fetchImpl: impl });
  assert.equal(s.ingest?.failed, 4);
  assert.deepEqual(s.notified, { sent: false, reason: 'unconfigured' });
  assert.equal(calls.filter((c) => c.url.startsWith('https://api.telegram.org')).length, 0);
});

test('AC-8: POSTHOG_PROJECT_KEY unset => zero ingest requests, zero notifications, ingest: skipped', async () => {
  const { impl, calls } = happyFetch();
  const env: ProbeEnv = { ...GOOD_ENV };
  delete env.POSTHOG_PROJECT_KEY;
  const s = await runProbe(env, { ...DEPS, fetchImpl: impl });
  assert.equal(s.ingestSkipped, true);
  assert.equal(s.ingest, undefined);
  assert.equal(calls.filter((c) => c.url.endsWith('/i/v0/e/')).length, 0, 'no capture request');
  assert.equal(calls.filter((c) => c.url.startsWith('https://api.telegram.org')).length, 0, 'no notification');
});

test('config error: missing required var => early return naming the VARIABLE, nothing runs', async () => {
  let calls = 0;
  const impl: FetchLike = async () => {
    calls += 1;
    return new Response('', { status: 200 });
  };
  const env: ProbeEnv = { FRONTEND_URL: 'https://app.example.dev' };
  const s = await runProbe(env, { fetchImpl: impl });
  assert.match(String(s.configError), /SUPABASE_URL/);
  assert.equal(s.configError?.includes('anon-key'), false, 'never echoes a value');
  assert.equal(calls, 0);
  assert.equal(s.checks, undefined);
});

test('summarizeForLog is log-safe: no URL, no credential, codes and counts only', async () => {
  const { impl } = happyFetch({ ingestStatus: 500 });
  const s = await runProbe(
    { ...GOOD_ENV, TELEGRAM_BOT_TOKEN: 'bot-tok', TELEGRAM_CHAT_ID: '42' },
    { ...DEPS, fetchImpl: impl },
  );
  const flat = JSON.stringify(summarizeForLog(s));
  assert.ok(!flat.includes('https://'), 'no URL in the log digest');
  assert.ok(!flat.includes('anon-key') && !flat.includes('phc_run_test') && !flat.includes('bot-tok'), 'no secret');
  assert.ok(flat.includes('"ingest_failed":4'));
});

// ── AC-9: the guarded manual trigger (the worker's real fetch handler; the handler uses the
// global fetch exactly as workerd does, so the tests stub globalThis.fetch) ──

function withGlobalFetch<T>(impl: FetchLike, fn: () => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  (globalThis as { fetch: typeof fetch }).fetch = impl as typeof fetch;
  return fn().finally(() => {
    (globalThis as { fetch: typeof fetch }).fetch = orig;
  });
}

function req(path: string, headers: Record<string, string> = {}): Request {
  return new Request(`https://probe.worker.dev${path}`, { headers });
}

const CTX_OK = { waitUntil: (_p: Promise<unknown>) => {} };

test('AC-9: /__probe/run without TRIGGER_SECRET answers 401 and runs nothing', async () => {
  let calls = 0;
  await withGlobalFetch(
    async () => {
      calls += 1;
      return new Response('', { status: 200 });
    },
    async () => {
      const res = await workerDefault.fetch(req('/__probe/run'), GOOD_ENV, CTX_OK);
      assert.equal(res.status, 401);
      assert.equal(calls, 0, 'no probe request made on an unauthorized trigger');
    },
  );
});

test('AC-9: /__probe/run with the correct bearer runs the identical probe path once', async () => {
  const { impl, calls } = happyFetch();
  await withGlobalFetch(impl, async () => {
    const env: ProbeEnv = { ...GOOD_ENV, TRIGGER_SECRET: 'drill-secret' };
    const res = await workerDefault.fetch(
      req('/__probe/run', { Authorization: 'Bearer drill-secret' }),
      env,
      CTX_OK,
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as { checks?: unknown[] };
    assert.equal(body.checks?.length, 3);
    const ingests = calls.filter((c) => c.url.endsWith('/i/v0/e/'));
    assert.equal(ingests.length, 4);
  });
});

test('AC-9: wrong bearer and non-GET on /__probe/run are refused', async () => {
  const { impl } = happyFetch();
  await withGlobalFetch(impl, async () => {
    const env: ProbeEnv = { ...GOOD_ENV, TRIGGER_SECRET: 'drill-secret' };
    const wrong = await workerDefault.fetch(
      req('/__probe/run', { Authorization: 'Bearer nope' }),
      env,
      CTX_OK,
    );
    assert.equal(wrong.status, 401);
    const post = await workerDefault.fetch(
      new Request('https://probe.worker.dev/__probe/run', { method: 'POST' }),
      env,
      CTX_OK,
    );
    assert.equal(post.status, 405);
  });
});

test('the worker root stays a plain liveness body', async () => {
  const res = await workerDefault.fetch(req('/'), {} as ProbeEnv, CTX_OK);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { service?: string };
  assert.equal(body.service, 'pmo-availability-probe');
});

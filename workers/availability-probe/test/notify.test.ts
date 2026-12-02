/**
 * notify.test.ts — AC-7: the independent Telegram path (fixed-format message, strict no-op when
 * unconfigured, no URL/secret/credential in the payload, never throws).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notifyPosthogOutage, posthogOutageMessage } from '../src/notify.ts';
import type { ProbeConfig } from '../src/env.ts';
import type { FetchLike } from '../src/checks.ts';

const BASE: ProbeConfig = {
  frontendUrl: 'https://app.example.dev',
  supabaseUrl: 'https://ref.example.supabase.co',
  anonKey: 'anon',
  posthogHost: 'https://us.i.posthog.com',
  posthogProjectKey: 'phc_test_token',
  location: 'cloudflare-worker',
  environment: 'prod',
  frontendMarker: 'id="root"',
  journeyTable: 'companies',
};

const CTX = { environment: 'prod', location: 'cloudflare-worker', failed: 4, total: 4, atIso: '2026-12-02T10:00:00.000Z' };

test('FR-6: unconfigured path makes NO fetch at all (strict no-op)', async () => {
  let called = 0;
  const impl: FetchLike = async () => {
    called += 1;
    return new Response('{}', { status: 200 });
  };
  const r = await notifyPosthogOutage(BASE, CTX, impl);
  assert.deepEqual(r, { sent: false, reason: 'unconfigured' });
  assert.equal(called, 0, 'no notification request when secrets are unset');
  const half: ProbeConfig = { ...BASE, telegramBotToken: 'tok' };
  const r2 = await notifyPosthogOutage(half, CTX, impl);
  assert.equal(r2.sent, false);
  assert.equal(called, 0, 'chat id missing still no-ops');
});

test('AC-7: configured path sends a fixed-format message with no URL and no secret', async () => {
  const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  const impl: FetchLike = async (url, init) => {
    sent.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    return new Response('{}', { status: 200 });
  };
  const r = await notifyPosthogOutage(
    { ...BASE, telegramBotToken: 'bot-token-for-tests', telegramChatId: '12345' },
    CTX,
    impl,
  );
  assert.deepEqual(r, { sent: true });
  assert.equal(sent.length, 1);
  assert.ok(sent[0].url.startsWith('https://api.telegram.org/bot'), 'telegram Bot API endpoint');
  assert.equal(sent[0].body.chat_id, '12345');
  const text = String(sent[0].body.text);
  assert.ok(text.includes('PostHog delivery failing'), 'the message names the outage');
  assert.ok(text.includes('4/4'), 'the message carries the failure tally');
  assert.ok(!text.includes('example.dev'), 'no URL of the watched app');
  assert.ok(!text.includes('http'), 'no URL at all');
  assert.ok(!text.includes('bot-token-for-tests'), 'no bot token');
  assert.ok(!text.includes('phc_test_token'), 'no project token');
  assert.ok(!text.includes('anon'), 'no anon key');
});

test('AC-7: a Telegram failure is reported, never thrown', async () => {
  const failing: FetchLike = async () => {
    throw new Error('dns death');
  };
  const r = await notifyPosthogOutage(
    { ...BASE, telegramBotToken: 't', telegramChatId: 'c' },
    CTX,
    failing,
    20,
  );
  assert.deepEqual(r, { sent: false, reason: 'send-failed' });
  const non2xx: FetchLike = async () => new Response('too many requests', { status: 429 });
  const r2 = await notifyPosthogOutage({ ...BASE, telegramBotToken: 't', telegramChatId: 'c' }, CTX, non2xx);
  assert.deepEqual(r2, { sent: false, reason: 'send-failed' });
});

test('FR-6: the message is a pure, deterministic, operator-actionable sentence', () => {
  const m = posthogOutageMessage(CTX);
  assert.equal(
    m,
    'PMO availability probe: PostHog delivery failing — 4/4 probe_run events not ingested ' +
      '(environment=prod, location=cloudflare-worker, at=2026-12-02T10:00:00.000Z). ' +
      'The probe keeps running on its cron; check the Worker logs and PostHog ingestion.',
  );
});

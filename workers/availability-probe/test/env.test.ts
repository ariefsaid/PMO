/**
 * env.test.ts — Q-2: envStr must never truncate secrets/keys/URLs (e.g. >256-char JWT
 * SUPABASE_ANON_KEY), while capping free-text and event-dimension values.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseConfig, DEFAULT_JOURNEY_TABLE, type ProbeEnv } from '../src/env.ts';

const BASE_ENV: ProbeEnv = {
  FRONTEND_URL: 'https://app.example.dev',
  SUPABASE_URL: 'https://ref.example.supabase.co',
  SUPABASE_ANON_KEY: 'short-anon-key',
};

test('Q-2: secrets and keys longer than 256 chars are NOT truncated', () => {
  const longJwt = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${'a'.repeat(300)}.sig`;
  const longProjectKey = `phc_${'k'.repeat(300)}`;
  const longPassword = `pw_${'p'.repeat(300)}`;
  const longBotToken = `123456:${'t'.repeat(300)}`;
  const longTriggerSecret = `sec_${'s'.repeat(300)}`;
  const longFrontendUrl = `https://app.example.dev/${'u'.repeat(280)}`;

  assert.ok(longJwt.length > 256);

  const res = parseConfig({
    ...BASE_ENV,
    FRONTEND_URL: longFrontendUrl,
    SUPABASE_ANON_KEY: longJwt,
    POSTHOG_PROJECT_KEY: longProjectKey,
    PROBE_PASSWORD: longPassword,
    TELEGRAM_BOT_TOKEN: longBotToken,
    TRIGGER_SECRET: longTriggerSecret,
  });

  assert.equal(res.error, undefined);
  assert.equal(res.config?.anonKey, longJwt);
  assert.equal(res.config?.posthogProjectKey, longProjectKey);
  assert.equal(res.config?.probePassword, longPassword);
  assert.equal(res.config?.telegramBotToken, longBotToken);
  assert.equal(res.config?.triggerSecret, longTriggerSecret);
  assert.equal(res.config?.frontendUrl, longFrontendUrl);
});

test('Q-2: free-text values and event dimensions ARE length-capped', () => {
  const res = parseConfig({
    ...BASE_ENV,
    PROBE_LOCATION: 'l'.repeat(200),
    PROBE_ENVIRONMENT: 'e'.repeat(200),
    FRONTEND_MARKER: 'm'.repeat(400),
    JOURNEY_TABLE: 't'.repeat(200),
  });

  assert.equal(res.error, undefined);
  assert.equal(res.config?.location.length, 64);
  assert.equal(res.config?.environment.length, 64);
  assert.equal(res.config?.frontendMarker.length, 256);
  assert.equal(res.config?.journeyTable.length, 64);
});

test('Q-4: JOURNEY_TABLE that sanitizes to empty falls back to DEFAULT_JOURNEY_TABLE', () => {
  const res = parseConfig({ ...BASE_ENV, JOURNEY_TABLE: '!!!---///' });
  assert.equal(res.error, undefined);
  assert.equal(res.config?.journeyTable, DEFAULT_JOURNEY_TABLE);
});

/**
 * wranglerConfig.test.mjs — AC-10: the committed wrangler config declares the 15-min cron and
 * commits no secret value (plain structural check, no TOML parser dependency).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const toml = readFileSync(join(HERE, '..', 'wrangler.toml'), 'utf8');

test('AC-10: the cron trigger is exactly every 15 minutes', () => {
  const cronsBlock = toml.slice(toml.indexOf('[triggers]'));
  assert.match(cronsBlock, /crons\s*=\s*\[\s*"\*\/15 \* \* \* \*"\s*\]/, 'crons = ["*/15 * * * *"]');
});

test('AC-10: main points at an existing source file; no deploy target secrets', () => {
  const main = toml.match(/^main\s*=\s*"([^"]+)"/m)?.[1];
  assert.ok(main, 'main is set');
  assert.ok(existsSync(join(HERE, '..', main)), `main file exists: ${main}`);
});

test('AC-10: no credential-shaped literal value is committed', () => {
  // Any `KEY = "value"` or `KEY = 'value'` line whose key looks like a secret AND whose value is non-empty fails.
  const assignments = [...toml.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:"([^"]*)"|'([^']*)')\s*$/gm)];
  for (const [, key, dq, sq] of assignments) {
    const value = dq ?? sq ?? '';
    const looksSecret = /TOKEN|PASSWORD|SECRET|ANON_KEY|PROJECT_KEY|BOT/i.test(key);
    if (looksSecret) {
      assert.equal(value, '', `${key} must not carry a literal value in the committed config`);
    }
  }
  assert.ok(!/phc_[A-Za-z0-9]{10,}/.test(toml), 'no PostHog project token in the file');
  assert.ok(!/eyJ[A-Za-z0-9_-]{20,}/.test(toml), 'no JWT/anon-key-shaped literal in the file');
});

test('AC-10: the secrets block documents every secret the code reads (names only)', () => {
  for (const name of [
    'SUPABASE_ANON_KEY',
    'POSTHOG_PROJECT_KEY',
    'PROBE_EMAIL',
    'PROBE_PASSWORD',
    'TELEGRAM_BOT_TOKEN',
    'TELEGRAM_CHAT_ID',
    'TRIGGER_SECRET',
  ]) {
    assert.ok(new RegExp(`^#\\s*${name}\\b`, 'm').test(toml), `${name} documented as a secret`);
  }
});

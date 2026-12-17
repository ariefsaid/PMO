import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsFreshSignIn, sessionSecondsLeft, REFRESH_MARGIN_S } from './capturedSession.mjs';

const now = Date.UTC(2026, 11, 16, 12, 0, 0);
const entry = (expiresAt) => ({ name: 'sb-127-auth-token', value: JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: expiresAt }) });
const sec = Math.floor(now / 1000);

test('a session captured just now is replayed', () => {
  assert.equal(needsFreshSignIn([entry(sec + 3600)], now), false);
});

test('a session captured more than 45 minutes ago is not replayed', () => {
  // Captured at 11:14 with a one-hour token: 14 minutes left at 12:00.
  assert.equal(needsFreshSignIn([entry(sec + 14 * 60)], now), true);
});

test('an expired session is not replayed', () => {
  assert.equal(needsFreshSignIn([entry(sec - 60)], now), true);
  assert.equal(sessionSecondsLeft([entry(sec - 60)], now), -60);
});

test('the margin leaves room for a run step after the check', () => {
  assert.ok(REFRESH_MARGIN_S >= 10 * 60);
});

test('entries without a session are left to the caller', () => {
  assert.equal(needsFreshSignIn([{ name: 'theme', value: 'dark' }], now), false);
});

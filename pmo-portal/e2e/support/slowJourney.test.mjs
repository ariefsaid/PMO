import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SLOW_JOURNEY_SHARE, isSlowJourney, limitMs, networkSummary, requestPath, slowJourneyShare, stepSummary } from './slowJourney.mjs';

test('limitMs uses the timeout when no time budget is set', () => {
  assert.equal(limitMs(60_000, []), 60_000);
  assert.equal(limitMs(60_000, undefined), 60_000);
});

test('limitMs uses a valid time budget that is lower than the timeout', () => {
  assert.equal(limitMs(60_000, [{ type: 'time-budget-ms', description: '20000' }]), 20_000);
});

test('limitMs ignores a malformed or non-lower budget', () => {
  assert.equal(limitMs(60_000, [{ type: 'time-budget-ms', description: '20s' }]), 60_000);
  assert.equal(limitMs(60_000, [{ type: 'time-budget-ms', description: '60000' }]), 60_000);
  assert.equal(limitMs(60_000, [{ type: 'time-budget-ms', description: '0' }]), 60_000);
});

test('a pass at exactly the share of its limit is slow, just below it is not', () => {
  assert.equal(DEFAULT_SLOW_JOURNEY_SHARE, 0.6);
  assert.equal(slowJourneyShare(undefined), 0.6);
  assert.equal(isSlowJourney(600, 1000), true);
  assert.equal(isSlowJourney(599, 1000), false);
  assert.equal(isSlowJourney(0, 0), false);
});

test('E2E_SLOW_JOURNEY_SHARE lowers or clears the slow threshold; a bad value keeps the default', () => {
  assert.equal(slowJourneyShare('0'), 0);
  assert.equal(slowJourneyShare(' 0.3 '), 0.3);
  assert.equal(slowJourneyShare('1'), 1);
  for (const bad of ['', '  ', '0.2s', '-1', '1.5', 'NaN', 'Infinity']) {
    assert.equal(slowJourneyShare(bad), DEFAULT_SLOW_JOURNEY_SHARE, `bad share rejected: ${bad}`);
  }
  assert.equal(isSlowJourney(1, 60_000, 0), true, 'a share of 0 keeps a summary for every pass');
  assert.equal(isSlowJourney(1, 60_000, 1), false, 'a share of 1 keeps one only at the limit');
});

test('requestPath keeps the path and drops the query string and origin', () => {
  assert.equal(requestPath('https://abc.supabase.co/rest/v1/projects?id=eq.42&apikey=k'), '/rest/v1/projects');
  assert.equal(requestPath('not a url'), '(unparsed)');
});

test('networkSummary lists the slowest requests first and counts failures', () => {
  const samples = [
    { url: 'https://h/a?t=1', method: 'GET', resourceType: 'fetch', startMs: 10.4, durationMs: 100.6, failed: false },
    { url: 'https://h/b', method: 'GET', resourceType: 'script', startMs: 5, durationMs: 900, failed: true },
  ];
  const summary = networkSummary(samples);
  assert.equal(summary.requests, 2);
  assert.equal(summary.failed, 1);
  assert.deepEqual(summary.slowest.map((entry) => entry.path), ['/b', '/a']);
  assert.equal(summary.slowest[1].startMs, 10);
  assert.equal(summary.slowest[1].durationMs, 101);
  assert.equal(JSON.stringify(summary).includes('t=1'), false);
});

test('networkSummary caps the list at twenty requests', () => {
  const samples = Array.from({ length: 25 }, (_, index) => ({
    url: `https://h/${index}`, method: 'GET', resourceType: 'fetch', startMs: 0, durationMs: index, failed: false,
  }));
  assert.equal(networkSummary(samples).slowest.length, 20);
  assert.equal(networkSummary(samples).requests, 25);
});

test('stepSummary keeps each route with its time, gap and no query string', () => {
  const steps = stepSummary([
    { url: 'http://localhost:3000/login', atMs: 12.4 },
    { url: 'http://localhost:3000/terms?from=footer', atMs: 1234.6 },
    { url: 'http://localhost:3000/privacy', atMs: 1300 },
  ]);
  assert.deepEqual(steps, [
    { atMs: 12, sinceMs: 12, path: '/login' },
    { atMs: 1235, sinceMs: 1223, path: '/terms' },
    { atMs: 1300, sinceMs: 65, path: '/privacy' },
  ]);
  assert.equal(stepSummary(Array.from({ length: 250 }, () => ({ url: 'http://h/x', atMs: 1 }))).length, 200);
  assert.deepEqual(stepSummary([]), []);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { SLOW_JOURNEY_SHARE, isSlowJourney, limitMs, networkSummary, requestPath } from './slowJourney.mjs';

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
  assert.equal(SLOW_JOURNEY_SHARE, 0.6);
  assert.equal(isSlowJourney(600, 1000), true);
  assert.equal(isSlowJourney(599, 1000), false);
  assert.equal(isSlowJourney(0, 0), false);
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

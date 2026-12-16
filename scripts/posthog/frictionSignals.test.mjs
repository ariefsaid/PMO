import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCountsQuery, compareReleases, parseSince, releaseCoverage, summarize } from './frictionSignals.mjs';

const row = (release, cohort, event, detail, n) => ({ release, cohort, event, detail, n });
const searchRows = (release, cohort, matches, none, unknown, retried) => [
  row(release, cohort, 'search_used', '', matches + none + unknown),
  row(release, cohort, 'search_outcome', 'matches', matches),
  row(release, cohort, 'search_outcome', 'no_matches', none),
  row(release, cohort, 'search_outcome', 'unknown_count', unknown),
  row(release, cohort, 'search_retried', '', retried),
];

test('query reads only event names, outcome values and counts, in a bounded window', () => {
  const sql = buildCountsQuery('7d');
  assert.match(sql, /interval 7 day/);
  assert.doesNotMatch(sql, /query_text|search_text|email|record_id|\$current_url/);
  assert.throws(() => parseSince('7d; drop'));
  assert.throws(() => parseSince('0d'));
});

test('unknown counts stay out of the rate and rates below the sample floor are unknown', () => {
  const [s] = summarize(searchRows('r1', 'synthetic', 50, 10, 40, 5));
  assert.equal(s.search.unknown_count, 40);
  assert.equal(s.search.no_match_rate, 10 / 60); // 100 settled, 60 known
  const [small] = summarize(searchRows('r1', 'demo', 5, 2, 0, 1));
  assert.equal(small.search.no_match_rate, null);
});

test('cohorts are never summed', () => {
  const s = summarize([...searchRows('r1', 'synthetic', 40, 0, 0, 0), ...searchRows('r1', 'customer', 40, 0, 0, 0)]);
  assert.equal(s.length, 2);
});

test('a release comparison flags a shift only with enough events, otherwise unknown', () => {
  const s = summarize([...searchRows('r1', 'synthetic', 90, 10, 0, 0), ...searchRows('r2', 'synthetic', 60, 40, 0, 0)]);
  const rows = compareReleases(s, 'synthetic', 'r1', 'r2');
  assert.equal(rows.find((r) => r.metric === 'no_match_rate').status, 'investigate');
  assert.equal(rows.find((r) => r.metric === 'completed_rate').status, 'unknown');
  const thin = summarize([...searchRows('r1', 'demo', 9, 1, 0, 0), ...searchRows('r2', 'demo', 6, 4, 0, 0)]);
  assert.equal(compareReleases(thin, 'demo', 'r1', 'r2')[0].status, 'unknown');
});

test('release coverage counts events without a release as unattributed', () => {
  assert.equal(releaseCoverage([row('r1', 'demo', 'search_used', '', 90), row('', 'demo', 'search_used', '', 10)]), 0.9);
  assert.equal(releaseCoverage([]), null);
});

const formRows = (release, cohort, started, completed, exits) => [
  row(release, cohort, 'form_outcome', 'started', started),
  row(release, cohort, 'form_outcome', 'completed', completed),
  row(release, cohort, 'form_outcome', 'unexplained_exit', exits),
];

test('form rates divide by eligible starts, and an exit shift is flagged to investigate', () => {
  const s = summarize([...formRows('r1', 'synthetic', 100, 90, 2), ...formRows('r2', 'synthetic', 100, 70, 22)]);
  assert.equal(s.find((x) => x.release === 'r2').form.unexplained_exit_rate, 0.22);
  const flagged = compareReleases(s, 'synthetic', 'r1', 'r2').filter((r) => r.status === 'investigate').map((r) => r.metric);
  assert.deepEqual(flagged.sort(), ['completed_rate', 'unexplained_exit_rate']);
  const [thin] = summarize(formRows('r1', 'demo', 5, 5, 0));
  assert.equal(thin.form.completed_rate, null);
});

#!/usr/bin/env node
/**
 * Tests for the capacity alert-definition fragment (scripts/posthog/spec/capacity.mjs) and the
 * stored-sample acceptance core (scripts/posthog/storedMetrics.mjs) — #3304, AC-OMR-013/014.
 * Run: node --test scripts/posthog/spec/capacity.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

import capacity from './capacity.mjs';
import { OPS_SERIES, evaluateStoredSamples, validateStoredEnv } from '../storedMetrics.mjs';

const REPO = resolve(fileURLToPath(import.meta.url), '..', '..', '..', '..');
const allowlistTs = readFileSync(resolve(REPO, 'supabase/functions/ops-metrics/allowlist.ts'), 'utf8');

test('AC-OMR-014 OPS_SERIES stays in lockstep with the Deno allowlist (relay set == acceptance set)', () => {
  const denoNames = [...allowlistTs.matchAll(/(?<![a-zA-Z0-9_])name: '([a-zA-Z_:][a-zA-Z0-9_:]*)'/g)].map((m) => m[1]);
  assert.ok(denoNames.length > 0, 'allowlist.ts parsed to no names — the lockstep test is broken');
  assert.deepEqual([...OPS_SERIES].sort(), [...denoNames].sort());
});

test('AC-OMR-014 the capacity fragment is one dashboard with unique [PMO] names (idempotent upsert precondition)', () => {
  assert.equal(capacity.length, 1, 'one dashboard fragment');
  const dash = capacity[0];
  assert.match(dash.dashboard, /^\[PMO\]/);
  assert.ok(dash.description && dash.description.length > 10);
  const names = dash.insights.map((i) => i.name);
  assert.equal(new Set(names).size, names.length, 'insight names must be unique (upsert-by-name)');
  for (const n of names) assert.match(n, /^\[PMO\]/);
  assert.ok(dash.insights.some((i) => i.name.includes('alert source')), 'exactly one alert-source insight');
});

test('AC-OMR-014 the alert-source SQL covers every allowlisted series, every concern row, freshness, and named constants', () => {
  const dash = capacity[0];
  const source = dash.insights.find((i) => i.name.includes('alert source'));
  const sql = source.query.source.query;
  for (const s of OPS_SERIES) assert.ok(sql.includes(`'${s}'`), `SQL must reference ${s}`);
  for (const concern of ['freshness', 'cpu', 'memory', 'connections', 'storage', 'io', 'query', 'size']) {
    const row = concern === 'freshness' ? `'${concern}' as concern` : `select '${concern}',`;
    assert.ok(sql.includes(row), `a ${concern} row must be computed`);
  }
  assert.match(sql, /freshness_max_age_s/, 'a freshness row is part of the any-row alert (FR-OMR-013)');
  assert.match(sql, /interval 30 minute/, 'sustained = 30-minute window inside the query (FR-OMR-012)');
  assert.match(sql, /rollback_ratio_max/, 'thresholds are named constants (FR-OMR-015)');
  assert.match(sql, /mem_avail_min_bytes/, 'memory bound is a named constant');
  assert.match(sql, /breach_margin/, 'rows carry a normalized breach margin for the >0 bound');
  assert.ok(!/where 1 = 0|placeholder/i.test(sql), 'no placeholder or dead rows');
});

test('AC-OMR-014 no record ids, emails, or telemetry-forbidden literals in any SQL text', () => {
  const dash = capacity[0];
  for (const insight of dash.insights) {
    const sql = JSON.stringify(insight.query);
    assert.ok(!/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i.test(sql), 'no uuid literals');
    assert.ok(!/@(?!posthog)[a-z0-9.-]+\.[a-z]{2,}/i.test(sql), 'no email-like literals');
    assert.ok(!/datname|postgres'|mountpoint/i.test(sql.replace(/--.*/g, '')), 'no label values outside comments (labels are dropped at the relay)');
  }
});

// ---- stored-sample acceptance core (AC-OMR-013) ----

const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();

test('AC-OMR-013 all twelve fresh samples exits 0', () => {
  const rows = OPS_SERIES.map((n) => [n, iso(60_000), 10]);
  const r = evaluateStoredSamples(rows, 30);
  assert.equal(r.exitCode, 0);
  assert.equal(r.fresh, OPS_SERIES.length);
});

test('AC-OMR-013 a missing and a stale series exit 1, naming them', () => {
  const rows = OPS_SERIES.filter((n) => n !== 'pg_up').map((n) => [n, iso(60_000), 10]);
  rows.push(['node_load1', iso(90 * 60_000), 3]); // stale
  const r = evaluateStoredSamples(rows, 30);
  assert.equal(r.exitCode, 1);
  assert.ok(r.lines.some((l) => l.includes('missing series: pg_up')));
  assert.ok(r.lines.some((l) => l.includes('stale series: node_load1')));
});

test('AC-OMR-013 an unrecognised shape fails CLOSED with exit 2 (never "ok")', () => {
  assert.equal(evaluateStoredSamples(null, 30).exitCode, 2);
  assert.equal(evaluateStoredSamples('nope', 30).exitCode, 2);
  assert.equal(evaluateStoredSamples([['name']], 30).exitCode, 2); // row too short
  assert.equal(evaluateStoredSamples([[123, iso(0), 1]], 30).exitCode, 2); // non-string name
});

test('validateStoredEnv rejects an http host, a non-numeric project id, and a wild window', () => {
  assert.equal(validateStoredEnv('https://us.i.posthog.com', '465502', 30).length, 0);
  assert.equal(validateStoredEnv('http://us.i.posthog.com', '465502', 30).length, 1);
  assert.equal(validateStoredEnv('https://us.i.posthog.com', 'abc', 30).length, 1);
  assert.equal(validateStoredEnv('https://us.i.posthog.com', '465502', 9999).length, 1);
});

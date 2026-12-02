/**
 * alerts.test.ts — S-1: boundary tests for both HogQL availability probe alert queries
 * (`probe_stale_no_run_in_30m` and `probe_failed_3_consecutive_runs`) plus doc-sync guard
 * asserting the spec and runbook carry the exact tested HogQL verbatim.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  COMPOSITE_ALERT_HOGQL,
  STALE_ALERT_LABEL,
  FAILURE_ALERT_LABEL,
  evaluateStaleAlert,
  evaluateConsecutiveFailureAlert,
  evaluateCompositeAlert,
  type ProbeEventRow,
} from '../src/alerts.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '..', '..', '..');
const MIN = 60_000;
const BASE = Date.UTC(2026, 11, 2, 12, 0, 0); // 12:00:00 UTC

function runEvent(offsetMinutes: number, ok: boolean, check = 'run'): ProbeEventRow {
  return { event: 'probe_run', check, ok, timestampMs: BASE + offsetMinutes * MIN };
}

// ── Stale alert boundary tests (15-min cron, 35-min window, runs < 1) ──

test('S-1 stale boundary: healthy probe evaluated right after a tick before newest event ingests does NOT false-fire', () => {
  // Runs at 12:00 and 12:15; evaluated at 12:30:05 before 12:30 ingests.
  const rows = [runEvent(0, true), runEvent(15, true)];
  const nowMs = BASE + 30 * MIN + 5_000;
  assert.equal(evaluateStaleAlert(rows, nowMs), 0);
});

test('S-1 stale boundary: single missed Cloudflare cron tick with ingestion lag does NOT false-fire', () => {
  // 12:00 ran, 12:15 missed, 12:30 not yet ingested at 12:34 (34 min after 12:00).
  const rows = [runEvent(0, true)];
  const nowMs = BASE + 34 * MIN;
  assert.equal(evaluateStaleAlert(rows, nowMs), 0);
});

test('S-1 stale boundary: exact 35-minute edge — timestamp === now - 35m is excluded (fires); +1ms is included (ok)', () => {
  const rows = [runEvent(0, true)];
  assert.equal(evaluateStaleAlert(rows, BASE + 35 * MIN), 1, 'strict > excludes exact cutoff');
  assert.equal(evaluateStaleAlert(rows, BASE + 35 * MIN - 1), 0, '1 ms inside window keeps alert quiet');
});

test('S-1 stale boundary: two consecutive missed cron periods (>35 min since last run) FIRES', () => {
  // 12:00 ran, 12:15 and 12:30 both missed; evaluated at 12:36.
  const rows = [runEvent(0, true)];
  const nowMs = BASE + 36 * MIN;
  assert.equal(evaluateStaleAlert(rows, nowMs), 1);
});

test('S-1 stale boundary: zero events (dead probe) FIRES', () => {
  assert.equal(evaluateStaleAlert([], BASE + 45 * MIN), 1);
});

test('S-1 stale boundary: non-aggregate check events (fe/api/journey) do not suppress stale alarm', () => {
  const rows = [runEvent(25, true, 'fe'), runEvent(25, true, 'api'), runEvent(25, true, 'journey')];
  assert.equal(evaluateStaleAlert(rows, BASE + 30 * MIN), 1);
});

// ── 3-consecutive-failures boundary tests (latest 3 aggregate runs) ──

test('S-1 3-fail boundary: prior green run at :45 followed by 3 consecutive failures at :00/:15/:30 FIRES at :31', () => {
  // Regression test for the old 46-min window bug where :45 ok suppressed the alarm at :31.
  const rows = [
    runEvent(-15, true),  // 11:45 ok
    runEvent(0, false),   // 12:00 fail
    runEvent(15, false),  // 12:15 fail
    runEvent(30, false),  // 12:30 fail
  ];
  const nowMs = BASE + 31 * MIN;
  assert.equal(evaluateConsecutiveFailureAlert(rows, nowMs), 1);
});

test('S-1 3-fail boundary: 2 consecutive failures after a green run does NOT fire', () => {
  const rows = [runEvent(0, true), runEvent(15, false), runEvent(30, false)];
  assert.equal(evaluateConsecutiveFailureAlert(rows, BASE + 31 * MIN), 0);
});

test('S-1 3-fail boundary: single blip surrounded by green runs does NOT fire', () => {
  const rows = [runEvent(0, true), runEvent(15, false), runEvent(30, true)];
  assert.equal(evaluateConsecutiveFailureAlert(rows, BASE + 31 * MIN), 0);
});

test('S-1 3-fail boundary: green recovery run after 3 failures clears the alarm', () => {
  const rows = [
    runEvent(0, false),
    runEvent(15, false),
    runEvent(30, false),
    runEvent(45, true),
  ];
  assert.equal(evaluateConsecutiveFailureAlert(rows, BASE + 46 * MIN), 0);
});

test('S-1 3-fail boundary: fewer than 3 total runs (2 failures on fresh deploy) does NOT fire', () => {
  const rows = [runEvent(0, false), runEvent(15, false)];
  assert.equal(evaluateConsecutiveFailureAlert(rows, BASE + 16 * MIN), 0);
});

test('S-1 3-fail boundary: non-consecutive failures (fail, ok, fail, fail) does NOT fire', () => {
  const rows = [
    runEvent(0, false),
    runEvent(15, true),
    runEvent(30, false),
    runEvent(45, false),
  ];
  assert.equal(evaluateConsecutiveFailureAlert(rows, BASE + 46 * MIN), 0);
});

test('S-1 3-fail boundary: ignores non-aggregate check events (fe/api/journey)', () => {
  const rows = [
    runEvent(0, false, 'fe'),
    runEvent(0, false, 'api'),
    runEvent(0, false, 'journey'),
    runEvent(0, true, 'run'),
  ];
  assert.equal(evaluateConsecutiveFailureAlert(rows, BASE + 5 * MIN), 0);
});

test('S-1 composite: returns both labelled rows with independent fire flags', () => {
  const rows = [runEvent(-15, true), runEvent(0, false), runEvent(15, false), runEvent(30, false)];
  assert.deepEqual(evaluateCompositeAlert(rows, BASE + 31 * MIN), [
    { label: STALE_ALERT_LABEL, fire: 0 },
    { label: FAILURE_ALERT_LABEL, fire: 1 },
  ]);
});

// ── Doc sync guard: spec and runbook must carry the exact tested HogQL ──

test('S-1 doc sync: spec and runbook contain the exact tested COMPOSITE_ALERT_HOGQL query', () => {
  const spec = readFileSync(join(REPO_ROOT, 'docs', 'specs', 'ph-availability-probe.spec.md'), 'utf8');
  const runbook = readFileSync(join(REPO_ROOT, 'docs', 'runbooks', 'posthog-operations.md'), 'utf8');
  assert.ok(spec.includes(COMPOSITE_ALERT_HOGQL), 'spec must contain exact COMPOSITE_ALERT_HOGQL');
  assert.ok(runbook.includes(COMPOSITE_ALERT_HOGQL), 'runbook must contain exact COMPOSITE_ALERT_HOGQL');
});

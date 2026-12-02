/**
 * probeResult.test.ts — AC-1: the probe_run event contract (allowlist, caps, ok derivation,
 * forbidden keys, aggregate shape). Strict mode = the coding-mistake tripwire.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProbeRunEvent,
  buildRunEvents,
  PROBE_EVENT,
  PROBE_DISTINCT_ID,
  PROBE_RUN_PROPERTIES,
  type CheckOutcome,
} from '../src/probeResult.ts';

const CTX = { location: 'test-box', environment: 'box', run_id: '11111111-1111-4111-8111-111111111111' };
const OK_FE: CheckOutcome = { check: 'fe', ok: true, duration_ms: 120, status_code: 200 };

test('AC-1: happy path event carries only allowlisted properties + $process_person_profile:false', () => {
  const e = buildProbeRunEvent(OK_FE, CTX);
  assert.equal(e.event, PROBE_EVENT);
  assert.equal(e.distinct_id, PROBE_DISTINCT_ID);
  assert.equal(e.properties.$process_person_profile, false);
  for (const key of Object.keys(e.properties)) {
    assert.ok(
      key === '$process_person_profile' || PROBE_RUN_PROPERTIES.has(key),
      `unexpected property key: ${key}`,
    );
  }
  assert.deepEqual(
    {
      check: e.properties.check,
      ok: e.properties.ok,
      duration_ms: e.properties.duration_ms,
      status_code: e.properties.status_code,
      location: e.properties.location,
      environment: e.properties.environment,
      run_id: e.properties.run_id,
    },
    {
      check: 'fe',
      ok: true,
      duration_ms: 120,
      status_code: 200,
      location: CTX.location,
      environment: CTX.environment,
      run_id: CTX.run_id,
    },
  );
});

test('AC-1: forbidden keys (url, email, password, token, body, name, record ids) are rejected in strict mode', () => {
  for (const key of ['url', 'email', 'password', 'token', 'body', 'name', 'company_id', 'project_id']) {
    const smuggled = { ...OK_FE, [key]: 'sneaky-value' } as unknown as CheckOutcome;
    assert.throws(() => buildProbeRunEvent(smuggled, CTX), /not allowlisted/, `key ${key} must trip the allowlist`);
  }
});

test('AC-1: unknown keys are dropped (not thrown) in non-strict mode', () => {
  const smuggled = { ...OK_FE, url: 'https://secret.example/path?x=1' } as unknown as CheckOutcome;
  const e = buildProbeRunEvent(smuggled, CTX, { strict: false });
  assert.equal(e.properties.url, undefined);
  assert.ok(!JSON.stringify(e).includes('secret.example'));
});

test('AC-1: strings are capped at 64 chars; release and ctx dimensions truncate instead of failing', () => {
  const long = 'x'.repeat(500);
  const e = buildProbeRunEvent(
    { ...OK_FE, release: long },
    { location: long, environment: long, run_id: long },
  );
  assert.equal((e.properties.release as string).length, 64);
  assert.equal((e.properties.location as string).length, 64);
  assert.equal((e.properties.environment as string).length, 64);
  assert.equal((e.properties.run_id as string).length, 64);
});

test('Q-3: non-strict mode drops failed_checks on non-run events and omits unknown check names', () => {
  const e1 = buildProbeRunEvent(OK_FE, { ...CTX, failed_checks: 1 }, { strict: false });
  assert.equal(e1.properties.failed_checks, undefined);
  const e2 = buildProbeRunEvent({ ...OK_FE, check: 'db' } as unknown as CheckOutcome, CTX, { strict: false });
  assert.equal(e2.properties.check, undefined);
});

test('AC-1: error_code must be a stable code; free text throws', () => {
  assert.throws(() => buildProbeRunEvent({ ...OK_FE, error_code: 'some erp error text happened' }, CTX), /stable code/);
  const e = buildProbeRunEvent({ ...OK_FE, ok: false, error_code: 'HTTP_503' }, CTX);
  assert.equal(e.properties.error_code, 'HTTP_503');
});

test('AC-1: ok derives from the outcome, not from presence of other fields', () => {
  assert.equal(buildProbeRunEvent({ ...OK_FE, ok: false, error_code: 'TIMEOUT' }, CTX).properties.ok, false);
  assert.equal(buildProbeRunEvent(OK_FE, CTX).properties.ok, true);
});

test('AC-1: bad values throw (negative duration, non-number, out-of-range status, unknown check)', () => {
  assert.throws(() => buildProbeRunEvent({ ...OK_FE, duration_ms: -5 }, CTX), /non-negative finite/);
  assert.throws(() => buildProbeRunEvent({ ...OK_FE, duration_ms: 'fast' } as unknown as CheckOutcome, CTX), /non-negative finite/);
  assert.throws(() => buildProbeRunEvent({ ...OK_FE, status_code: 42 }, CTX), /out of range/);
  assert.throws(() => buildProbeRunEvent({ ...OK_FE, check: 'db' } as unknown as CheckOutcome, CTX), /unknown check name/);
});

test('AC-1/FR-4: buildRunEvents emits one aggregate check="run" event with failed_checks', () => {
  const outcomes: CheckOutcome[] = [
    OK_FE,
    { check: 'api', ok: true, duration_ms: 80, status_code: 200, release: 'v0.49.0' },
    { check: 'journey', ok: false, duration_ms: 900, error_code: 'AUTH_REJECTED', status_code: 400 },
  ];
  const { events, errors } = buildRunEvents(outcomes, CTX);
  assert.deepEqual(errors, []);
  assert.equal(events.length, 4);
  const agg = events.find((e) => e.properties.check === 'run')!;
  assert.ok(agg, 'aggregate event exists');
  assert.equal(agg.properties.ok, false);
  assert.equal(agg.properties.failed_checks, 1);
  for (const e of events) assert.equal(e.properties.run_id, CTX.run_id, 'same run_id on all four events');
});

test('FR-4: an all-green run aggregates ok=true with failed_checks=0', () => {
  const outcomes: CheckOutcome[] = [
    OK_FE,
    { check: 'api', ok: true, duration_ms: 80, status_code: 200 },
    { check: 'journey', ok: true, duration_ms: 300, status_code: 200 },
  ];
  const { events, errors } = buildRunEvents(outcomes, CTX);
  assert.deepEqual(errors, []);
  const agg = events.find((e) => e.properties.check === 'run')!;
  assert.equal(agg.properties.ok, true);
  assert.equal(agg.properties.failed_checks, 0);
});

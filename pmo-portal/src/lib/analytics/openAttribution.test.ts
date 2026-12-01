/**
 * Unit coverage for the slow/failed open attribution (owner ask, 1 Dec 2026): name a read by a
 * STABLE query-key name, classify WHY it failed, and summarise the open into one bounded payload.
 *
 * The privacy assertions here are the point, not decoration: the event goes to PostHog with the
 * whole project's read vocabulary in it, so a single raw id or person name leaking through
 * `queryName` would publish record data for every open.
 */
import { describe, expect, it } from 'vitest';
import {
  MAX_LIST_CHARS,
  OpenReadTracker,
  classifyReadError,
  queryName,
  readOpenEnvironment,
} from './openAttribution';

const fetching = (queryKey: unknown[]) =>
  ({ queryKey, fetchStatus: 'fetching' as const, status: 'pending' as const });
const settled = (queryKey: unknown[]) =>
  ({ queryKey, fetchStatus: 'idle' as const, status: 'success' as const });
const failed = (queryKey: unknown[], error: unknown) =>
  ({ queryKey, fetchStatus: 'idle' as const, status: 'error' as const, error });

describe('queryName — stable, PII-safe read names', () => {
  it('names a read by its key head, dropping org and record ids', () => {
    expect(queryName(['project-billing', 'org-1', 'p1'])).toBe('project-billing');
    expect(queryName(['work-order-lines', 'd0000000-0000-0000-0000-000000000001'])).toBe('work-order-lines');
  });

  it('adds a known second-segment qualifier only (kind, never a value)', () => {
    expect(queryName(['integrations', 'bindings', 'org-1'])).toBe('integrations.bindings');
    // 'org-1' is a safe-looking token but it is a VALUE — never publish it.
    expect(queryName(['projects', 'org-1'])).toBe('projects');
    expect(queryName(['integrations', 'org-1'])).toBe('integrations');
  });

  it('refuses every UUID shape (digit-leading, hex-leading, uppercase, underscored, compact 32-hex)', () => {
    for (const uuid of [
      '550e8400-e29b-41d4-a716-446655440000',
      'd0000000-0000-0000-0000-000000000001',
      'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      'D0000000-0000-0000-0000-000000000001',
      'A1B2C3D4-E5F6-7890-ABCD-EF1234567890',
      'a1b2c3d4_e5f6_7890_abcd_ef1234567890',
      'a1b2c3d4e5f67890abcdef1234567890',
      'd0000000000000000000000000000001',
    ]) {
      expect(queryName([uuid]), uuid).toBeNull();
    }
  });

  it('refuses an unnamed key: an email, a name, a number, an object', () => {
    expect(queryName(['alice@acme.test'])).toBeNull();
    expect(queryName(['Alice Manager'])).toBeNull();
    expect(queryName(['Petronas Carigali'])).toBeNull();
    expect(queryName([42])).toBeNull();
    expect(queryName([])).toBeNull();
    expect(queryName('projects')).toBeNull();
    expect(queryName(undefined)).toBeNull();
  });

  it('caps a hostile long name instead of publishing it whole', () => {
    const name = queryName([`${'a'.repeat(200)}`]);
    expect(name).toBeNull();
  });
});

describe('classifyReadError — tells "hung" apart from "failed"', () => {
  it('classifies an aborted / timed-out read (including HTTP 504 Gateway Timeout) as timeout', () => {
    expect(classifyReadError(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }))).toBe('timeout');
    expect(classifyReadError(Object.assign(new Error('x'), { name: 'TimeoutError' }))).toBe('timeout');
    expect(classifyReadError(new Error('canceling statement due to statement timeout'))).toBe('timeout');
    expect(classifyReadError({ message: 'Gateway Timeout', status: 504 })).toBe('timeout');
  });

  it('classifies a dead session as auth (expired JWT / 401)', () => {
    expect(classifyReadError({ message: 'JWT expired', code: 'PGRST301', status: 401 })).toBe('auth');
    expect(classifyReadError({ message: 'Invalid API key', status: 401 })).toBe('auth');
    expect(classifyReadError({ message: 'not authenticated' })).toBe('auth');
  });

  it('classifies an RLS refusal as rls (42501 / 403 / permission denied)', () => {
    expect(classifyReadError({ message: 'permission denied for table projects', code: '42501' })).toBe('rls');
    expect(classifyReadError({ message: 'new row violates row-level security policy', code: '42501', status: 403 })).toBe('rls');
    expect(classifyReadError({ message: 'insufficient_privilege', status: 403 })).toBe('rls');
  });

  it('classifies a 5xx / database error as server', () => {
    expect(classifyReadError({ message: 'Internal Server Error', status: 500 })).toBe('server');
    expect(classifyReadError({ message: 'Database error saving new user', code: 'PGRST500' })).toBe('server');
    expect(classifyReadError({ message: 'Bad gateway', status: 502 })).toBe('server');
  });

  it('classifies a dropped connection as network', () => {
    expect(classifyReadError(new TypeError('Failed to fetch'))).toBe('network');
    expect(classifyReadError(new Error('NetworkError when attempting to fetch resource.'))).toBe('network');
    expect(classifyReadError(new TypeError('Load failed'))).toBe('network');
    expect(classifyReadError(new TypeError('fetch failed'))).toBe('network');
  });

  it('never mislabels the unclassifiable as a specific cause', () => {
    expect(classifyReadError(new Error('boom'))).toBe('unknown');
    expect(classifyReadError(null)).toBe('unknown');
    expect(classifyReadError(undefined)).toBe('unknown');
  });
});

describe('OpenReadTracker — one bounded summary per open', () => {
  it('counts reads started, and keeps the slowest with duration and outcome', () => {
    const tracker = new OpenReadTracker();
    tracker.observe('a', fetching(['project-billing']), 0);
    tracker.observe('a', settled(['project-billing']), 120);
    tracker.observe('b', fetching(['work-order-lines']), 10);
    tracker.observe('b', settled(['work-order-lines']), 4_200);
    tracker.observe('c', fetching(['approvals-inbox']), 20);
    tracker.observe('c', settled(['approvals-inbox']), 900);

    const summary = tracker.summary(5_000);
    expect(summary.reads_started).toBe(3);
    expect(summary.reads_in_flight).toBe(0);
    expect(summary.slowest_read_ms).toBe(4_190);
    expect(summary.slow_reads).toBe('work-order-lines:4190:ok,approvals-inbox:880:ok,project-billing:120:ok');
    expect(summary.pending_reads).toBe('');
    expect(summary.failed_reads).toBe('');
  });

  it('names what is STILL pending at the cap, so a hung open points at the read', () => {
    const tracker = new OpenReadTracker();
    tracker.observe('a', fetching(['project-billing']), 0);
    tracker.observe('a', settled(['project-billing']), 200);
    tracker.observe('b', fetching(['work-order-sections']), 50);

    const summary = tracker.summary(15_000);
    expect(summary.reads_in_flight).toBe(1);
    expect(summary.pending_reads).toBe('work-order-sections:14950');
    expect(summary.slow_reads).toContain('work-order-sections:14950:pending');
    expect(summary.failed_reads).toBe('');
  });

  it('reports a failed read with its name and error class (not as pending)', () => {
    const tracker = new OpenReadTracker();
    tracker.observe('a', fetching(['procurement-item-eligibility']), 0);
    tracker.observe('a', failed(['procurement-item-eligibility'], { message: 'permission denied', code: '42501' }), 700);

    const summary = tracker.summary(1_000);
    expect(summary.reads_in_flight).toBe(0);
    expect(summary.pending_reads).toBe('');
    expect(summary.failed_reads).toBe('procurement-item-eligibility:rls');
    expect(summary.slow_reads).toBe('procurement-item-eligibility:700:error');
  });

  it('a retried read counts each attempt but keeps the original wait', () => {
    const tracker = new OpenReadTracker();
    tracker.observe('a', fetching(['companies']), 0);
    tracker.observe('a', failed(['companies'], new TypeError('Failed to fetch')), 500);
    tracker.observe('a', fetching(['companies']), 600);
    tracker.observe('a', settled(['companies']), 1_800);

    const summary = tracker.summary(2_000);
    expect(summary.reads_started).toBe(2);
    expect(summary.slow_reads).toBe('companies:1800:ok');
    expect(summary.failed_reads).toBe('');
  });

  it('a read removed mid-flight is cancelled, never claimed as ok or as an error', () => {
    const tracker = new OpenReadTracker();
    tracker.observe('a', fetching(['record-history']), 0);
    tracker.removed('a', 300);
    const summary = tracker.summary(400);
    expect(summary.slow_reads).toBe('record-history:300:cancelled');
    expect(summary.failed_reads).toBe('');
    expect(summary.pending_reads).toBe('');
  });

  it('seeds reads that were already in flight when the open started', () => {
    const tracker = new OpenReadTracker();
    tracker.seed('carried', fetching(['integrations', 'health', 'org-1']), 0);
    const summary = tracker.summary(2_000);
    expect(summary.reads_started).toBe(1);
    expect(summary.pending_reads).toBe('integrations.health:2000');
  });

  it('names an unnameable key (including a hex-leading uuid) "unnamed" rather than publishing it', () => {
    const tracker = new OpenReadTracker();
    tracker.observe('x', fetching(['550e8400-e29b-41d4-a716-446655440000']), 0);
    tracker.observe('y', fetching(['d0000000-0000-0000-0000-000000000001']), 0);
    const summary = tracker.summary(10);
    expect(summary.slow_reads).toBe('unnamed:10:pending,unnamed:10:pending');
    expect(JSON.stringify(summary)).not.toMatch(/d0000000|550e8400/);
  });

  it('a read parked by an offline browser stays pending, never "cancelled"', () => {
    const tracker = new OpenReadTracker();
    tracker.observe('a', fetching(['companies']), 0);
    tracker.observe('a', { queryKey: ['companies'], fetchStatus: 'paused', status: 'pending' }, 2_000);
    const summary = tracker.summary(15_000);
    expect(summary.pending_reads).toBe('companies:15000');
    expect(summary.reads_started).toBe(1);
  });

  it('ignores an idle update for a query this open never fetched (no phantom read)', () => {
    const tracker = new OpenReadTracker();
    tracker.observe('cached', settled(['companies']), 0);
    const summary = tracker.summary(10);
    expect(summary.reads_started).toBe(0);
    expect(summary.slow_reads).toBe('');
    expect(summary.slowest_read_ms).toBe(0);
  });

  it('keeps the payload bounded: at most 5 slow entries and one capped string', () => {
    const tracker = new OpenReadTracker();
    for (let i = 0; i < 40; i++) {
      tracker.observe(`k${i}`, fetching([`read-number-${i}`]), 0);
    }
    const summary = tracker.summary(9_000);
    expect(summary.reads_started).toBe(40);
    expect(summary.slow_reads.split(',')).toHaveLength(5);
    expect(summary.pending_reads.split(',')).toHaveLength(6);
    expect(summary.pending_reads.length).toBeLessThanOrEqual(MAX_LIST_CHARS);
    expect(JSON.stringify(summary).length).toBeLessThan(900);
  });

  it('leaks no id, url or email through the whole summary', () => {
    const tracker = new OpenReadTracker();
    tracker.observe('a', fetching(['projects', 'org-1', 'd0000000-0000-0000-0000-000000000001']), 0);
    tracker.observe('b', fetching(['alice@acme.test']), 0);
    tracker.observe('c', fetching(['project-documents', 'org-1', 'p1']), 0);
    tracker.observe('d', fetching(['https://abc.supabase.co/rest/v1/projects']), 0);
    const text = JSON.stringify(tracker.summary(4_000));
    expect(text).not.toMatch(/d0000000|acme\.test|org-1|supabase\.co/);
  });
});

describe('readOpenEnvironment — ambient context, fixed vocabularies', () => {
  it('reports a hidden tab', () => {
    const win = { document: { visibilityState: 'hidden' }, navigator: {} };
    expect(readOpenEnvironment(win as unknown as Window)).toEqual({ tab_hidden: true });
  });

  it('reports the effective network type when the browser gives one', () => {
    const win = { document: { visibilityState: 'visible' }, navigator: { connection: { effectiveType: '3g' } } };
    expect(readOpenEnvironment(win as unknown as Window)).toEqual({ tab_hidden: false, network: '3g' });
  });

  it('never forwards an unrecognised network string', () => {
    const win = { document: { visibilityState: 'visible' }, navigator: { connection: { effectiveType: 'warp-9' } } };
    expect(readOpenEnvironment(win as unknown as Window)).toEqual({ tab_hidden: false });
  });

  it('survives a browser with no document or navigator at all', () => {
    expect(readOpenEnvironment(undefined)).toEqual({ tab_hidden: false });
  });
});

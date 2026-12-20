// @vitest-environment jsdom
//
// Story 13.3: the managers lane registry against docs/jtbd.md §6, and the engine over every wired row.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyticsClient } from '../client';
import { MANAGER_JOBS } from './managers';
import { trackJobDone, trackJobStarted, __resetJobsForTests, type JobId } from './index';

/** The manager-lane §6 ids of docs/jtbd.md: PM, PUR, CF-PM and CF-AP. */
function guideManagerIds(): string[] {
  const guide = readFileSync(resolve(process.cwd(), '..', 'docs/jtbd.md'), 'utf8');
  const section = guide.slice(guide.indexOf('## 6. Jobs by function'));
  const ids: string[] = [];
  for (const line of section.split('\n')) {
    const m = line.match(/^- \*\*((?:PM|PUR|CF-PM|CF-AP)-\d+)\*\*/);
    if (m) ids.push(m[1]);
  }
  return ids;
}

const rows = Object.entries(MANAGER_JOBS) as [JobId, { status: string }][];
const withStatus = (status: string) => rows.filter(([, row]) => row.status === status).map(([id]) => id);

let capture: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  __resetJobsForTests();
  capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('E13-REQ-15 managers registry is complete', () => {
  it('has one row per manager-lane id of the guide, and no pending row', () => {
    const guide = guideManagerIds();
    const registry = Object.keys(MANAGER_JOBS);
    expect(registry.filter((id) => !guide.includes(id)), 'in the registry, not in the guide').toEqual([]);
    expect(guide.filter((id) => !registry.includes(id)), 'in the guide, not in the registry').toEqual([]);
    expect(withStatus('pending'), 'still pending').toEqual([]);
  });
});

describe('E13-REQ-01/02 every wired manager row', () => {
  it.each(withStatus('wired'))('%s sends one start with job_id, then one done with duration_ms', (id) => {
    trackJobStarted(id);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenLastCalledWith('user_job_started', { job_id: id });
    trackJobDone(id);
    expect(capture).toHaveBeenCalledTimes(2);
    const [event, props] = capture.mock.calls[1] as [string, { job_id: string; duration_ms: number }];
    expect(event).toBe('user_job_done');
    expect(props.job_id).toBe(id);
    expect(props.duration_ms).toBeGreaterThanOrEqual(0);
  });

  it('a wired row has start and done text and binds no form', () => {
    for (const [id, row] of Object.entries(MANAGER_JOBS)) {
      if (row.status !== 'wired') continue;
      expect(row.start.length, `${id} start`).toBeGreaterThan(0);
      expect(row.done.length, `${id} done`).toBeGreaterThan(0);
      expect('form' in row, `${id} form`).toBe(false);
    }
  });
});

describe('E13-REQ-09 waiting and partly rows', () => {
  it.each([...withStatus('waiting'), ...withStatus('partly')])('%s sends nothing on start then done', (id) => {
    trackJobStarted(id);
    trackJobDone(id);
    expect(capture).not.toHaveBeenCalled();
  });
});

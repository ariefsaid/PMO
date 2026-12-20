// @vitest-environment jsdom
//
// Story 13.1: the job engine, the registry against docs/jtbd.md §6, and the capture tap.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyticsClient } from '../client';
import { EVENT_PRODUCERS } from '../eventCallSites';
import { MANAGER_JOBS } from './managers';
import { JOBS, isJobId, trackJobDone, trackJobStarted, __resetJobsForTests, type JobId } from './index';

const repoFile = (rel: string) => readFileSync(resolve(process.cwd(), '..', rel), 'utf8');

/** The §6 job lines of docs/jtbd.md: id and whether the line says `*Today:* **waiting**`. */
function guideJobs(): Map<string, boolean> {
  const guide = repoFile('docs/jtbd.md');
  const section = guide.slice(guide.indexOf('## 6. Jobs by function'));
  const jobs = new Map<string, boolean>();
  for (const line of section.split('\n')) {
    const m = line.match(/^- \*\*([A-Z]+(?:-[A-Z]+)?-\d+)\*\*/);
    if (m) jobs.set(m[1], line.includes('*Today:* **waiting**'));
  }
  return jobs;
}

let capture: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  __resetJobsForTests();
  capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('E13-REQ-01/02 start and done', () => {
  it.each(['ENG-1', 'PM-2', 'STO-1'] as const)('%s sends one start with only job_id, then one done with duration_ms', (id) => {
    trackJobStarted(id);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenLastCalledWith('user_job_started', { job_id: id });
    trackJobDone(id);
    expect(capture).toHaveBeenCalledTimes(2);
    const [event, props] = capture.mock.calls[1] as [string, { job_id: string; duration_ms: number }];
    expect(event).toBe('user_job_done');
    expect(Object.keys(props).sort()).toEqual(['duration_ms', 'job_id']);
    expect(props.job_id).toBe(id);
    expect(typeof props.duration_ms).toBe('number');
    expect(props.duration_ms).toBeGreaterThanOrEqual(0);
  });
});

describe('E13-REQ-04 one pair', () => {
  it('start, start, done, done sends two starts and one done', () => {
    trackJobStarted('ENG-1');
    trackJobStarted('ENG-1');
    trackJobDone('ENG-1');
    trackJobDone('ENG-1');
    expect(capture.mock.calls.map((c: unknown[]) => c[0])).toEqual(['user_job_started', 'user_job_started', 'user_job_done']);
  });

  it('a done without a start sends nothing', () => {
    trackJobDone('ENG-1');
    expect(capture).not.toHaveBeenCalled();
  });
});

describe('E13-REQ-05 closed ids', () => {
  it('an id outside the registry sends nothing', () => {
    trackJobStarted('NOPE-9' as JobId);
    trackJobDone('NOPE-9' as JobId);
    expect(isJobId('NOPE-9')).toBe(false);
    expect(capture).not.toHaveBeenCalled();
  });

  it('registry ids equal the §6 ids of docs/jtbd.md', () => {
    const guide = [...guideJobs().keys()].sort();
    const registry = Object.keys(JOBS).sort();
    expect(registry.filter((id) => !guide.includes(id)), 'in the registry, not in the guide').toEqual([]);
    expect(guide.filter((id) => !registry.includes(id)), 'in the guide, not in the registry').toEqual([]);
  });
});

describe('E13-REQ-08/09 registry rows', () => {
  it('every guide job has a row, and a waiting job has status waiting', () => {
    for (const [id, waiting] of guideJobs()) {
      expect(isJobId(id), `registry row missing for ${id}`).toBe(true);
      if (waiting) expect(JOBS[id as JobId].status, `${id} is waiting in the guide`).toBe('waiting');
    }
  });

  it('a waiting row sends nothing on start or done', () => {
    const waitingId = [...guideJobs()].find(([, w]) => w)![0] as JobId;
    trackJobStarted(waitingId);
    trackJobDone(waitingId);
    expect(capture).not.toHaveBeenCalled();
  });

  it('keeps partly implemented jobs silent and tracks the wired jobs', () => {
    const partial = (Object.keys(JOBS) as JobId[]).filter((id) => JOBS[id].status === 'partly');
    expect(partial.length).toBeGreaterThan(0);
    for (const id of partial) {
      trackJobStarted(id);
      trackJobDone(id);
    }
    expect(capture).not.toHaveBeenCalled();
    const wired = (Object.keys(JOBS) as JobId[]).filter((id) => JOBS[id].status === 'wired');
    const managerWired = (Object.keys(MANAGER_JOBS) as JobId[]).filter((id) => JOBS[id].status === 'wired');
    expect(wired).toEqual(expect.arrayContaining(['ENG-1', 'PM-2', 'STO-1', ...managerWired]));
  });
});

describe('E13-REQ-11/12 producers and docs', () => {
  it('both events have a facade producer', () => {
    expect(EVENT_PRODUCERS.user_job_started).toEqual({ producer: 'trackJobStarted', kind: 'facade' });
    expect(EVENT_PRODUCERS.user_job_done).toEqual({ producer: 'trackJobDone', kind: 'facade' });
  });

  it('docs/analytics-events.md lists both events with job_id and duration_ms', () => {
    const doc = repoFile('docs/analytics-events.md');
    const section = doc.slice(doc.indexOf('## Job events'));
    expect(section).toContain('`user_job_started`');
    expect(section).toContain('`user_job_done`');
    expect(section).toContain('`job_id`');
    expect(section).toContain('`duration_ms`');
  });
});

describe('capture tap (browser proof stub)', () => {
  type Tap = { event: string; properties: Record<string, unknown> };
  const win = window as unknown as { __pmoAnalyticsTap?: Tap[] };
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    analyticsClient.__resetForTests();
  });
  afterEach(() => {
    delete win.__pmoAnalyticsTap;
    window.localStorage.clear();
  });

  it('records sanitized events when the page created the array and the person is opted in', () => {
    win.__pmoAnalyticsTap = [];
    analyticsClient.capture('user_job_done', { job_id: 'ENG-1', duration_ms: 5, record_id: 'x' });
    expect(win.__pmoAnalyticsTap).toEqual([{ event: 'user_job_done', properties: { job_id: 'ENG-1', duration_ms: 5 } }]);
  });

  it('records nothing when the person opted out, or when the page made no array', () => {
    win.__pmoAnalyticsTap = [];
    analyticsClient.optOut();
    analyticsClient.capture('user_job_started', { job_id: 'ENG-1' });
    expect(win.__pmoAnalyticsTap).toEqual([]);
    delete win.__pmoAnalyticsTap;
    expect(() => analyticsClient.capture('user_job_started', { job_id: 'ENG-1' })).not.toThrow();
  });
});

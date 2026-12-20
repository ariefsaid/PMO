// @vitest-environment jsdom
//
// Story 13.2: the field lane rows against docs/jtbd.md §6, the waiting rows, the form bindings and the shared ids.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyticsClient } from '../client';
import { trackFormOutcome } from '../index';
import { FIELD_JOBS } from './field';
import { JOBS, trackJobDone, trackJobStarted, __resetJobsForTests, type JobId } from './index';

/** The field ids of docs/jtbd.md §6: the three field sections and the contractor field functions. */
function guideFieldJobs(): Map<string, boolean> {
  const guide = readFileSync(resolve(process.cwd(), '..', 'docs/jtbd.md'), 'utf8');
  const section = guide.slice(guide.indexOf('## 6. Jobs by function'));
  const jobs = new Map<string, boolean>();
  for (const line of section.split('\n')) {
    const m = line.match(/^- \*\*((?:ENG|STO|CF-FC|CF-SK|CF-EQ|CF-FM|CF-FU)-\d+)\*\*/);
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

const events = () => capture.mock.calls.filter((c: unknown[]) => String(c[0]).startsWith('user_job_')).map((c: unknown[]) => [c[0], (c[1] as { job_id: string }).job_id]);

describe('E13-REQ-15 lane completeness', () => {
  it('field.ts has the field ids of the guide, no more and no fewer', () => {
    const guide = [...guideFieldJobs().keys()].sort();
    const lane = Object.keys(FIELD_JOBS).sort();
    expect(guide.filter((id) => !lane.includes(id)), 'in the guide, missing from field.ts').toEqual([]);
    expect(lane.filter((id) => !guide.includes(id)), 'in field.ts, not a field id of the guide').toEqual([]);
  });

  it('every row the guide does not mark waiting is wired, and every waiting row is waiting', () => {
    const notWired: string[] = [];
    for (const [id, waiting] of guideFieldJobs()) {
      const row = JOBS[id as JobId];
      if (waiting ? row.status !== 'waiting' : row.status !== 'wired') notWired.push(`${id} (${row.status})`);
    }
    expect(notWired, 'rows with the wrong status').toEqual([]);
  });

  it('a wired row names its start and done in words', () => {
    for (const [id, row] of Object.entries(FIELD_JOBS)) {
      if (row.status !== 'wired') continue;
      expect(row.start.length, `${id} start`).toBeGreaterThan(0);
      expect(row.done.length, `${id} done`).toBeGreaterThan(0);
    }
  });

  it('exactly the planned rows are partly', () => {
    const partly = Object.entries(FIELD_JOBS).filter(([, r]) => r.status === 'wired' && (r as { partly?: true }).partly).map(([id]) => id).sort();
    expect(partly).toEqual(['CF-EQ-2', 'CF-FC-3', 'CF-SK-1', 'CF-SK-3', 'CF-SK-4', 'ENG-12', 'ENG-5', 'STO-6']);
  });
});

describe('E13-REQ-09 waiting rows', () => {
  it.each(['CF-FC-7', 'CF-FM-1', 'CF-FU-1'] as const)('%s sends nothing on start or done', (id) => {
    trackJobStarted(id);
    trackJobDone(id);
    expect(capture).not.toHaveBeenCalled();
  });
});

describe('E13-REQ-10 form bindings', () => {
  it('material-request-form completed finishes CF-FC-4 after its start', () => {
    trackJobStarted('CF-FC-4');
    trackFormOutcome('material-request-form', 'material-requests', 'completed');
    expect(events()).toEqual([['user_job_started', 'CF-FC-4'], ['user_job_done', 'CF-FC-4']]);
  });

  it('site-report-detail completed finishes CF-FC-1 after its start', () => {
    trackJobStarted('CF-FC-1');
    trackFormOutcome('site-report-detail', 'site-reports', 'completed');
    expect(events()).toEqual([['user_job_started', 'CF-FC-1'], ['user_job_done', 'CF-FC-1']]);
  });

  it('a completed form with no start sends nothing', () => {
    trackFormOutcome('material-request-form', 'material-requests', 'completed');
    expect(events()).toEqual([]);
  });
});

describe('one boundary, several ids', () => {
  it('sends one start and one done per id', () => {
    trackJobStarted('ENG-10', 'CF-FC-5', 'CF-EQ-4');
    trackJobDone('ENG-10', 'CF-FC-5', 'CF-EQ-4');
    expect(events()).toEqual([
      ['user_job_started', 'ENG-10'], ['user_job_started', 'CF-FC-5'], ['user_job_started', 'CF-EQ-4'],
      ['user_job_done', 'ENG-10'], ['user_job_done', 'CF-FC-5'], ['user_job_done', 'CF-EQ-4'],
    ]);
  });

  it('a done id with no open start is skipped while the others send', () => {
    trackJobStarted('ENG-1');
    trackJobDone('ENG-1', 'ENG-2', 'CF-FC-6');
    expect(events()).toEqual([['user_job_started', 'ENG-1'], ['user_job_done', 'ENG-1']]);
  });
});

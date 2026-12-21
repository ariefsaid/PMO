import { analyticsClient } from '../client';
import { isJobId, JOBS, type JobId, type JobRow } from './registry';

export type { JobId, JobRow } from './registry';
export { JOBS, isJobId } from './registry';

/** Open starts by job id: the time each job began. Local only, never sent. */
const openStarts = new Map<string, { startedAt: number }>();
const scopedStarts = new Map<symbol, { id: JobId; startedAt: number }>();

function wiredRow(id: string): Extract<JobRow, { status: 'wired' }> | null {
  if (!isJobId(id)) return null;
  const row: JobRow = JOBS[id];
  return row.status === 'wired' ? row : null;
}

/** A person began one or more jobs of `docs/jtbd.md` §6 (one boundary may start several ids). An unknown or non-wired id sends nothing. */
export function trackJobStarted(...ids: JobId[]): void {
  for (const id of ids) {
    if (!wiredRow(id)) continue;
    openStarts.set(id, { startedAt: Date.now() });
    analyticsClient.capture('user_job_started', { job_id: id });
  }
}

/** Start only if this job has no unfinished attempt. */
export function trackJobStartedOnce(id: JobId): void {
  if (!openStarts.has(id)) trackJobStarted(id);
}

/** Forget an abandoned attempt without sending an event. */
export function cancelJobStarted(id: JobId): void {
  openStarts.delete(id);
}

/** Keep independent attempts on the same screen separate without sending their identity. */
export function createJobAttempt(id: JobId) {
  const key = Symbol();
  return {
    start() {
      if (!wiredRow(id) || scopedStarts.has(key)) return;
      scopedStarts.set(key, { id, startedAt: Date.now() });
      analyticsClient.capture('user_job_started', { job_id: id });
    },
    done() {
      const attempt = scopedStarts.get(key);
      if (!attempt) return;
      scopedStarts.delete(key);
      analyticsClient.capture('user_job_done', { job_id: id, duration_ms: Math.max(0, Date.now() - attempt.startedAt) });
    },
    cancel() { scopedStarts.delete(key); },
  };
}

/** The job finished. Sends only when a start is open, then closes it: one done per start. */
export function trackJobDone(...ids: JobId[]): void {
  for (const id of ids) {
    if (!wiredRow(id)) continue;
    const attempt = openStarts.get(id);
    if (!attempt) continue;
    const { startedAt } = attempt;
    openStarts.delete(id);
    analyticsClient.capture('user_job_done', { job_id: id, duration_ms: Math.max(0, Date.now() - startedAt) });
  }
}

/** A form surface reports `started` or `completed`: start or finish the wired job bound to it. */
export function trackJobForm(formSurface: string, outcome: 'started' | 'completed'): void {
  for (const [id, row] of Object.entries(JOBS) as [JobId, JobRow][]) {
    if (row.status !== 'wired' || row.form !== formSurface) continue;
    if (outcome === 'started') trackJobStarted(id);
    else trackJobDone(id);
  }
}

/** Bind a delayed write to the start that existed at submission, even if another form opens. */
export function completionForOpenJob(id: JobId) {
  const attempt = openStarts.get(id);
  return () => {
    if (attempt && openStarts.get(id) === attempt) trackJobDone(id);
  };
}

export function clearJobAttempts(): void {
  openStarts.clear();
  scopedStarts.clear();
}

export const __resetJobsForTests = clearJobAttempts;

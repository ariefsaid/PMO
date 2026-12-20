import { __resetJobsForTests } from '@/src/lib/analytics/jobs';

type Tapped = { event: string; properties: Record<string, unknown> };

/**
 * Unit-test view of the job events a screen sends (story 13.2). It reads the same capture tap the browser proof uses, so the real
 * engine runs and the test sees what would reach analytics. Call `resetJobTap()` in `beforeEach`.
 */
const tapOf = (): Tapped[] => {
  const g = globalThis as { __pmoAnalyticsTap?: Tapped[] };
  if (!Array.isArray(g.__pmoAnalyticsTap)) g.__pmoAnalyticsTap = [];
  return g.__pmoAnalyticsTap;
};

/** Forget the events so far and every open start. */
export function resetJobTap(): void {
  __resetJobsForTests();
  (globalThis as { __pmoAnalyticsTap?: Tapped[] }).__pmoAnalyticsTap = [];
}

/** The job events so far, in order: `started:<id>` and `done:<id>`. */
export function jobTap(): string[] {
  return tapOf()
    .filter((e) => e.event === 'user_job_started' || e.event === 'user_job_done')
    .map((e) => `${e.event === 'user_job_started' ? 'started' : 'done'}:${String(e.properties.job_id)}`);
}

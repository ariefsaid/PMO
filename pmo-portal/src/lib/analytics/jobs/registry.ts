import { FIELD_JOBS } from './field';
import { FINANCE_JOBS } from './finance';
import { MANAGER_JOBS } from './managers';

/**
 * One row per job of `docs/jtbd.md` §6. Data only.
 * - `wired`: the job sends `user_job_started` and `user_job_done`. `start` and `done` say in words
 *   which boundary does it. `partly` marks a done that is the first use of a control or a job the guide marks partly.
 *   `form` binds the job to a form surface (see `trackJobForm`).
 * - `partly`: the job has no saved outcome, so it never sends. `reason` says why.
 * - `pending`: a lane story wires it later.
 * - `waiting`: the guide marks it waiting. It never sends.
 */
export type JobRow =
  | { status: 'wired'; start: string; done: string; form?: string; partly?: true }
  | { status: 'partly'; reason: string }
  | { status: 'pending' }
  | { status: 'waiting' };

export const JOBS = { ...FIELD_JOBS, ...MANAGER_JOBS, ...FINANCE_JOBS } as const satisfies Record<string, JobRow>;

export type JobId = keyof typeof JOBS;

export function isJobId(id: string): id is JobId {
  return Object.prototype.hasOwnProperty.call(JOBS, id);
}

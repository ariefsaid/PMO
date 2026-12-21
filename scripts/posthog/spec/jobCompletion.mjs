import { hogql, NS, trend } from '../queryBuilders.mjs';

const started = { event: 'user_job_started', label: 'Starts' };
const done = { event: 'user_job_done', label: 'Completions' };

// Counts and durations follow the event timestamp. Only the rate uses inferred starts.
const duration = "toFloatOrZero(coalesce(properties.duration_ms, '-1'))";
const timed = `event = '${done.event}' AND properties.duration_ms IS NOT NULL AND ${duration} >= 0`;
const inWindow = `${timed} AND ${duration} <= dateDiff('millisecond', now() - INTERVAL 30 DAY, timestamp)`;

export default [{
  dashboard: `${NS} User job completion`,
  description: 'Counts and median time cover events in the last 30 days. The rate estimates which completions started in that window using elapsed time. A blank rate means no starts or inconsistent data.',
  insights: [
    {
      name: `${NS} Starts, completions, completion rate and median time by job`,
      query: hogql(`SELECT properties.job_id AS job,
  countIf(event = '${started.event}') AS starts,
  countIf(event = '${done.event}') AS dones,
  countIf(${timed}) AS timed_dones,
  countIf(${inWindow}) AS cohort_dones,
  if(cohort_dones <= starts AND timed_dones = dones,
    round(100.0 * cohort_dones / nullIf(starts, 0), 2), null) AS estimated_completion_percent,
  if(timed_dones > 0, quantileIf(0.5)(${duration}, ${timed}), null) AS median_ms
FROM events
WHERE event IN ('${started.event}', '${done.event}')
  AND timestamp >= now() - INTERVAL 30 DAY
  AND timestamp <= now()
  AND properties.job_id IS NOT NULL
GROUP BY properties.job_id
ORDER BY starts DESC, job`),
    },
    {
      name: `${NS} Daily user job starts and completions`,
      query: trend([started, done], { breakdown: 'job_id', display: 'ActionsTable' }),
    },
  ],
}];

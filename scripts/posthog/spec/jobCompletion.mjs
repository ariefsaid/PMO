import { hogql, NS, trend } from '../queryBuilders.mjs';

const started = { event: 'user_job_started', label: 'Starts' };
const done = { event: 'user_job_done', label: 'Completions' };

// Each completion closes one start. Exclude a completion carried in from before
// the window without collecting a person or attempt identifier.
const duration = "toFloatOrZero(coalesce(properties.duration_ms, '0'))";
const inWindow = `event = '${done.event}' AND properties.duration_ms IS NOT NULL AND ${duration} >= 0 AND ${duration} <= dateDiff('second', now() - INTERVAL 30 DAY, timestamp) * 1000`;

export default [{
  dashboard: `${NS} User job completion`,
  description: 'The table follows jobs started in the last 30 days. The daily chart counts events on the day they occurred.',
  insights: [
    {
      name: `${NS} Starts, completions, completion rate and median time by job`,
      query: hogql(`SELECT properties.job_id AS job,
  countIf(event = '${started.event}') AS starts,
  countIf(${inWindow}) AS dones,
  round(100.0 * dones / nullIf(starts, 0), 2) AS completion_percent,
  if(dones > 0, quantileIf(0.5)(${duration}, ${inWindow}), null) AS median_ms
FROM events
WHERE event IN ('${started.event}', '${done.event}')
  AND timestamp >= now() - INTERVAL 30 DAY
  AND timestamp <= now()
  AND properties.job_id IS NOT NULL
GROUP BY properties.job_id
HAVING starts > 0
ORDER BY starts DESC, job`),
    },
    {
      name: `${NS} Daily user job starts and completions`,
      query: trend([started, done], { breakdown: 'job_id', display: 'ActionsTable' }),
    },
  ],
}];

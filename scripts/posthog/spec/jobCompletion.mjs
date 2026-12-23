import { hogql, NS, trend } from '../queryBuilders.mjs';

const started = { event: 'user_job_started', label: 'Starts' };
const done = { event: 'user_job_done', label: 'Completions' };

// Producer sends only job_id and duration_ms. No attempt identifier is sent, so a start cannot be
// paired with a done event. Counts follow the event timestamp.
const durationText = "toString(coalesce(properties.duration_ms, ''))";
const duration = `toFloatOrZero(${durationText})`;
// toFloatOrZero turns empty or non-numeric text into 0; require a non-empty canonical number,
// a finite value (x * 0 = 0 rejects NaN and infinity) and a non-negative value.
const validDuration = `${durationText} != '' AND toString(${duration}) = ${durationText} AND ${duration} * 0 = 0 AND ${duration} >= 0`;
const timed = `event = '${done.event}' AND ${validDuration}`;
// A done started in the window only if its valid duration is no longer than the elapsed time
// since the window opened. This estimates the in-window start cohort; it is not exact pairing.
const inWindow = `${timed} AND ${duration} <= dateDiff('millisecond', now() - INTERVAL 30 DAY, timestamp)`;

export default [{
  dashboard: `${NS} User job completion`,
  description: 'Counts cover events in the last 30 days. The rate estimates which completions started in that window from elapsed time; no attempt identifier is sent, so it does not pair a start with a done. A start with no done event counts as not done. Such a start may be still open, abandoned or overwritten, or its done event may not have arrived. A done whose start was not delivered counts as a completion. The median covers completions with a valid duration only. A blank rate means no starts, inconsistent data or an invalid duration.',
  insights: [
    {
      name: `${NS} Starts, completions, completion rate and median time by job`,
      query: hogql(`SELECT properties.job_id AS job,
  countIf(event = '${started.event}') AS starts,
  countIf(event = '${done.event}') AS dones,
  countIf(${timed}) AS timed_dones,
  countIf(${inWindow}) AS estimated_in_window_dones,
  if(starts > 0 AND estimated_in_window_dones <= starts AND timed_dones = dones,
    round(100.0 * estimated_in_window_dones / nullIf(starts, 0), 2), null) AS estimated_completion_percent,
  if(timed_dones > 0, quantileIf(0.5)(${duration}, ${timed}), null) AS median_ms
FROM events
WHERE event IN ('${started.event}', '${done.event}')
  AND timestamp >= now() - INTERVAL 30 DAY
  AND timestamp <= now()
  AND coalesce(properties.job_id, '') != ''
GROUP BY properties.job_id
ORDER BY starts DESC, job`),
    },
    {
      name: `${NS} Daily user job starts and completions`,
      query: trend([started, done], { breakdown: 'job_id', display: 'ActionsTable' }),
    },
  ],
}];

// Slow-journey evidence (#2958). A passing journey that uses at least SLOW_JOURNEY_SHARE of its
// time limit keeps a small JSON summary: request timings and page navigation timings. A full trace
// for every pass would cost too much storage, so only the slow passes keep anything.
// The timing audit (scripts/check-e2e-time-budget.mjs) reads SLOW_JOURNEY_FILE from the report and
// names it in its output. Keep SLOW_JOURNEY_SHARE equal to the audit's SLOW_SHARE.

export const SLOW_JOURNEY_SHARE = 0.6;
export const SLOW_JOURNEY_FILE = 'slow-journey-summary.json';

const SLOWEST_REQUESTS = 20;

/** The limit the audit uses: the `time-budget-ms` annotation when it is valid and lower, else the timeout. */
export function limitMs(timeoutMs, annotations = []) {
  const budget = annotations.find((annotation) => annotation?.type === 'time-budget-ms');
  const description = budget?.description;
  if (typeof description !== 'string' || !/^[1-9]\d*$/.test(description)) return timeoutMs;
  const value = Number(description);
  return value < timeoutMs ? value : timeoutMs;
}

export function isSlowJourney(durationMs, limit) {
  return limit > 0 && durationMs / limit >= SLOW_JOURNEY_SHARE;
}

/** Path only: a query string can carry tokens or record ids, and the summary is a CI artifact. */
export function requestPath(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return '(unparsed)';
  }
}

/** samples: [{ url, method, resourceType, startMs, durationMs, failed }] */
export function networkSummary(samples) {
  const slowest = [...samples]
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, SLOWEST_REQUESTS)
    .map((sample) => ({
      path: requestPath(sample.url),
      method: sample.method,
      resourceType: sample.resourceType,
      startMs: Math.round(sample.startMs),
      durationMs: Math.round(sample.durationMs),
      failed: sample.failed === true,
    }));
  return {
    requests: samples.length,
    failed: samples.filter((sample) => sample.failed === true).length,
    slowest,
  };
}

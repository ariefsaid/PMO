// Slow-journey evidence (#2958). A passing journey that uses at least SLOW_JOURNEY_SHARE of its
// time limit keeps a small JSON summary: the route steps with their times and gaps, request timings
// and page navigation timings. A full trace for every pass would cost too much storage, so only the
// slow passes keep anything.
// The timing audit (scripts/check-e2e-time-budget.mjs) reads SLOW_JOURNEY_FILE from the report and
// names it in its output. Keep DEFAULT_SLOW_JOURNEY_SHARE equal to the audit's SLOW_SHARE.
// E2E_SLOW_JOURNEY_SHARE overrides the share so a local run can keep a summary for a fast journey
// (0 keeps one for every pass); CI never sets it and so keeps the default.

export const DEFAULT_SLOW_JOURNEY_SHARE = 0.6;
export const SLOW_JOURNEY_FILE = 'slow-journey-summary.json';

/** The share from E2E_SLOW_JOURNEY_SHARE, or the default when it is absent or not a number from 0 to 1. */
export function slowJourneyShare(raw) {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (text === '') return DEFAULT_SLOW_JOURNEY_SHARE;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : DEFAULT_SLOW_JOURNEY_SHARE;
}

export const SLOW_JOURNEY_SHARE = slowJourneyShare(process.env.E2E_SLOW_JOURNEY_SHARE);

const SLOWEST_REQUESTS = 20;
export const MAX_STEPS = 200;

/** The limit the audit uses: the `time-budget-ms` annotation when it is valid and lower, else the timeout. */
export function limitMs(timeoutMs, annotations = []) {
  const budget = annotations.find((annotation) => annotation?.type === 'time-budget-ms');
  const description = budget?.description;
  if (typeof description !== 'string' || !/^[1-9]\d*$/.test(description)) return timeoutMs;
  const value = Number(description);
  return value < timeoutMs ? value : timeoutMs;
}

export function isSlowJourney(durationMs, limit, share = SLOW_JOURNEY_SHARE) {
  return limit > 0 && durationMs / limit >= share;
}

/** Path only: a query string can carry tokens or record ids, and the summary is a CI artifact. */
export function requestPath(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return '(unparsed)';
  }
}

/** steps: [{ url, atMs }] → each route with its time and its gap from the previous step, capped. */
export function stepSummary(steps) {
  let previous = 0;
  return steps.slice(0, MAX_STEPS).map((step) => {
    const atMs = Math.round(step.atMs);
    const sinceMs = atMs - previous;
    previous = atMs;
    return { atMs, sinceMs, path: requestPath(step.url) };
  });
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

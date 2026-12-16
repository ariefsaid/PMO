/**
 * frictionSignals — read side of the search and form outcome events (#3584, built on #3572).
 * Pure functions only (no fetch, no env). The CLI is scripts/posthog/friction-signals.mjs.
 *
 * Rules this file enforces so a reviewer cannot over-read the numbers:
 *   - A flag means "investigate". It never means "users are confused": repeat searches, long
 *     decisions and no-match results can be legitimate deliberation.
 *   - Every rate carries its denominator. Below MIN_SAMPLES the rate is `null` (unknown).
 *   - Unknown counts (`unknown_count`, missing release) are reported, never folded into a rate.
 *   - Synthetic, demo and customer traffic are separate cohorts and are never summed.
 *   - Only event names, bounded outcome values and counts are read. No query text, no ids.
 */

export const MIN_SAMPLES = 30;
/** Smallest absolute change (in rate) between two releases that is worth a human look. */
export const MIN_RATE_SHIFT = 0.1;
export const RELEASE_COVERAGE_MIN = 0.9;

const SINCE_SHAPE = /^(\d{1,4})(h|d)$/;
const UNIT = { h: 'hour', d: 'day' };
export function parseSince(value = '7d') {
  const m = SINCE_SHAPE.exec(String(value).trim());
  if (!m || Number(m[1]) <= 0) throw new Error(`--since must look like 12h or 7d (got "${value}")`);
  return `interval ${Number(m[1])} ${UNIT[m[2]]}`;
}

/** Traffic cohort from the super-properties every event carries. Order matters: synthetic wins. */
export const COHORT = `multiIf(
  coalesce(properties.environment, '') in ('local', 'test', 'ci') or coalesce(properties.demo_account, '') = 'local', 'synthetic',
  coalesce(properties.demo_audience, '') != '', 'demo',
  coalesce(properties.environment, '') = 'prod', 'customer',
  'unattributed')`;

const EVENTS = ['search_used', 'search_outcome', 'search_result_selected', 'search_retried', 'form_validation_failed', 'form_outcome'];

export function buildCountsQuery(since = '7d') {
  return `select
  coalesce(properties.release, '') as release,
  ${COHORT} as cohort,
  event,
  multiIf(event = 'search_outcome', coalesce(properties.result_state, ''), event = 'form_outcome', coalesce(properties.outcome, ''), '') as detail,
  count() as n
from events
where event in (${EVENTS.map((e) => `'${e}'`).join(', ')})
  and timestamp > now() - ${parseSince(since)}
group by release, cohort, event, detail
order by release, cohort, event, detail
limit 2000`;
}

const rate = (num, den) => (den >= MIN_SAMPLES ? num / den : null);

/** Rows ({release, cohort, event, detail, n}) to one record per release and cohort. */
export function summarize(rows) {
  const groups = new Map();
  for (const r of rows) {
    const key = `${r.release}\u0000${r.cohort}`;
    if (!groups.has(key)) groups.set(key, { release: r.release || null, cohort: r.cohort, c: {} });
    const c = groups.get(key).c;
    const k = r.detail ? `${r.event}:${r.detail}` : r.event;
    c[k] = (c[k] ?? 0) + Number(r.n);
  }
  return [...groups.values()].map(({ release, cohort, c }) => {
    const g = (k) => c[k] ?? 0;
    const outcomes = ['matches', 'no_matches', 'unknown_count', 'failed'].reduce((s, d) => s + g(`search_outcome:${d}`), 0);
    const known = outcomes - g('search_outcome:unknown_count');
    const terminal = ['completed', 'cancelled', 'draft_saved', 'unexplained_exit'].reduce((s, d) => s + g(`form_outcome:${d}`), 0);
    return {
      release,
      cohort,
      search: {
        intents: g('search_used'),
        settled: outcomes,
        unknown_count: g('search_outcome:unknown_count'),
        no_match_rate: rate(g('search_outcome:no_matches'), known),
        failed_rate: rate(g('search_outcome:failed'), known),
        retries_per_settled: rate(g('search_retried'), outcomes),
        selected_per_match: rate(g('search_result_selected'), g('search_outcome:matches')),
      },
      form: {
        // ponytail: no form-start event exists, so terminal outcomes are the denominator.
        // An open that leaves no event is invisible here. Treat these rates as "of forms that ended".
        ended: terminal,
        validation_failures: g('form_validation_failed'),
        completed_rate: rate(g('form_outcome:completed'), terminal),
        cancelled_rate: rate(g('form_outcome:cancelled'), terminal),
        unexplained_exit_rate: rate(g('form_outcome:unexplained_exit'), terminal),
        recovered: g('form_outcome:recovered'),
      },
    };
  });
}

/** Share of events that carry a release. Below RELEASE_COVERAGE_MIN no release claim is allowed. */
export function releaseCoverage(rows) {
  const total = rows.reduce((s, r) => s + Number(r.n), 0);
  const attributed = rows.filter((r) => r.release).reduce((s, r) => s + Number(r.n), 0);
  return total === 0 ? null : attributed / total;
}

const METRICS = [
  ['search', 'no_match_rate', 'settled'],
  ['search', 'failed_rate', 'settled'],
  ['search', 'retries_per_settled', 'settled'],
  ['form', 'completed_rate', 'ended'],
  ['form', 'unexplained_exit_rate', 'ended'],
];

/**
 * Compare two releases inside one cohort. Returns one row per metric with a status:
 *   unknown      a rate is missing (too few events): no claim either way
 *   no_shift     moved less than MIN_RATE_SHIFT
 *   investigate  moved by at least MIN_RATE_SHIFT with enough events on both sides
 */
export function compareReleases(summary, cohort, from, to) {
  const find = (rel) => summary.find((s) => s.cohort === cohort && s.release === rel);
  const a = find(from);
  const b = find(to);
  if (!a || !b) return [{ status: 'unknown', reason: 'release or cohort has no events' }];
  return METRICS.map(([area, metric, den]) => {
    const before = a[area][metric];
    const after = b[area][metric];
    const row = { area, metric, cohort, before, after, n_before: a[area][den], n_after: b[area][den] };
    if (before === null || after === null) return { ...row, status: 'unknown', reason: `fewer than ${MIN_SAMPLES} events on one side` };
    return { ...row, status: Math.abs(after - before) >= MIN_RATE_SHIFT ? 'investigate' : 'no_shift' };
  });
}

/** The questions a reviewer answers before any flag becomes a finding. */
export const REVIEW_CHECKS = [
  'Is the shift in one cohort only, or in synthetic, demo and customer alike?',
  'Did a retry end in a selection or completion? If yes, the repeat is likely deliberation, not failure.',
  'Is unknown_count or an unattributed release growing? Then the data changed, not the behaviour.',
  'Did traffic mix (role, route, device) change between the releases?',
];

const pct = (v) => (v === null ? 'unknown' : `${(v * 100).toFixed(1)}%`);
export function formatReport({ summary, coverage, since }) {
  const lines = [`Friction signals, last ${since}. Flags mean investigate, not confused.`];
  lines.push(`Release coverage: ${coverage === null ? 'no events' : pct(coverage)} (a release claim needs ${RELEASE_COVERAGE_MIN * 100}%).`);
  for (const s of summary) {
    lines.push(`\n${s.release ?? '(no release)'} / ${s.cohort}`);
    lines.push(`  search  intents ${s.search.intents}, settled ${s.search.settled}, unknown count ${s.search.unknown_count}, no match ${pct(s.search.no_match_rate)}, failed ${pct(s.search.failed_rate)}, retries/settled ${pct(s.search.retries_per_settled)}, selected/match ${pct(s.search.selected_per_match)}`);
    lines.push(`  form    ended ${s.form.ended}, validation failures ${s.form.validation_failures}, completed ${pct(s.form.completed_rate)}, cancelled ${pct(s.form.cancelled_rate)}, unexplained exit ${pct(s.form.unexplained_exit_rate)}`);
  }
  return lines.join('\n');
}

export function toObjects({ columns = [], results = [] }) {
  return results.map((row) => Object.fromEntries(columns.map((c, i) => [c, row[i]])));
}

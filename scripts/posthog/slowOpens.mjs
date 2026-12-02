/**
 * slowOpens — the read side of the slow/failed-open attribution (owner ask, 1 Dec 2026: "pinpoint
 * and attribute failure points … and react promptly"). Pure functions only (no fetch, no env) so
 * `pmo-portal/src/lib/analytics/slowOpens.test.ts` owns the behaviour at the unit layer; the CLI is
 * scripts/posthog/slow-opens.mjs.
 *
 * Follows docs/specs/measurement-contract.spec.md (TM-3, CP-1..CP-6, FR-MC-010, AC-MC-009):
 *   - completed opens, timeouts, and abandonments are always reported separately;
 *   - duration statistics (avg, p90) are computed over COMPLETED opens only;
 *   - cohorts carry release, route, temperature, tab_hidden, network, and sample counts;
 *   - percentiles are suppressed below MIN_PERCENTILE_SAMPLES (30 completed opens);
 *   - release coverage is computed against the >= 90% release-claim gate (CP-5).
 *
 * Two queries, deliberately:
 *   1. an AGGREGATE per release × page × cohort (opens, completed, over-10 s, timeouts, abandoned,
 *      completed avg, completed p90) — "is this release worse than the last one";
 *   2. the raw SLOW / TIMED-OUT / FAILED rows only (bounded), summarised in JS — "which read" — so
 *      the breakdown does not depend on a HogQL string-splitting function.
 */

/** Minimum completed opens in a cohort before p90 is reported (measurement-contract.spec.md CP-4). */
export const MIN_PERCENTILE_SAMPLES = 30;
/** Minimum attributed-release share (%) required for before/after release claims (CP-5). */
export const RELEASE_COVERAGE_CLAIM_MIN_PCT = 90;

/** Only these shapes reach the SQL: a positive integer plus a unit suffix. Nothing is interpolated raw. */
const SINCE_SHAPE = /^(\d{1,4})(m|h|d)$/;
const SINCE_UNIT = { m: 'minute', h: 'hour', d: 'day' };

/**
 * Parse `--since` (default 2h) into a HogQL interval. A rejected value THROWS rather than being
 * sanitised away: a silently wrong window (e.g. 30 days instead of 30 minutes) reads as "all quiet".
 */
export function parseSince(value = '2h') {
  const match = SINCE_SHAPE.exec(String(value).trim());
  if (!match || Number(match[1]) <= 0) throw new Error(`--since must look like 30m, 2h or 7d (got "${value}")`);
  return `interval ${Number(match[1])} ${SINCE_UNIT[match[2]]}`;
}

const interval = (since) => parseSince(since);
const num = (property) => `toFloatOrZero(coalesce(properties.${property}, '0'))`;
const flag = (property) => `toString(coalesce(properties.${property}, 'false')) = 'true'`;

/** Shared HogQL expressions used by both the CLI report and the PostHog dashboard spec. */
export const DURATION_MS = num('duration_ms');
export const OVER_10S = `${DURATION_MS} >= 10000`;
export const TIMED_OUT = flag('timed_out');
export const ABANDONED = flag('abandoned');
export const TAB_HIDDEN = flag('tab_hidden');
export const COMPLETED = `not (${TIMED_OUT}) and not (${ABANDONED})`;

/**
 * The per-release × per-page × per-cohort rollup.
 * Names follow the agreed hierarchy (map #3277); duration stats count completed opens only (CP-2).
 */
export function buildSummaryQuery(since = '2h') {
  return `select
  coalesce(properties.release, '') as release,
  coalesce(properties.nav_group, '') as nav_group,
  coalesce(properties.module, '') as module,
  coalesce(properties.page_type, '') as page_type,
  coalesce(properties.route, '') as route,
  coalesce(properties.temperature, '') as temperature,
  ${TAB_HIDDEN} as tab_hidden,
  coalesce(properties.network, '') as network,
  count() as opens,
  countIf(${COMPLETED}) as completed,
  countIf(${OVER_10S}) as over_10s,
  countIf(${TIMED_OUT}) as timeouts,
  countIf(${ABANDONED}) as abandoned,
  if(countIf(${COMPLETED}) > 0, round(avgIf(${DURATION_MS}, ${COMPLETED})), null) as avg_ms,
  if(countIf(${COMPLETED}) >= ${MIN_PERCENTILE_SAMPLES}, round(quantileIf(0.9)(${DURATION_MS}, ${COMPLETED})), null) as p90_ms
from events
where event = 'route_first_data' and timestamp >= now() - ${interval(since)}
group by release, nav_group, module, page_type, route, temperature, tab_hidden, network
order by over_10s desc, opens desc
limit 200`;
}

/** The slow, timed-out, or failed rows themselves, bounded — the attribution detail behind the aggregate. */
export function buildSlowRowsQuery(since = '2h') {
  return `select
  coalesce(properties.release, '') as release,
  coalesce(properties.module, '') as module,
  coalesce(properties.page_type, '') as page_type,
  coalesce(properties.section, '') as section,
  coalesce(properties.route, '') as route,
  ${DURATION_MS} as duration_ms,
  coalesce(properties.pending_reads, '') as pending_reads,
  coalesce(properties.slow_reads, '') as slow_reads,
  coalesce(properties.failed_reads, '') as failed_reads,
  ${num('reads_started')} as reads_started,
  ${num('since_boot_ms')} as since_boot_ms
from events
where event = 'route_first_data'
  and timestamp >= now() - ${interval(since)}
  and (${TIMED_OUT} or ${OVER_10S} or coalesce(properties.failed_reads, '') != '')
order by duration_ms desc
limit 500`;
}

/** Read entries are `name:ms:outcome` (slow), `name:ms` (pending) or `name:class` (failed). */
function entries(list) {
  return String(list ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

const ERROR_CLASSES = new Set(['network', 'auth', 'rls', 'server', 'timeout', 'unknown']);
const isMs = (value) => value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;

/** Split one entry and reject anything that is not exactly the shape it claims to be. */
function entry(entryText, count) {
  const pieces = entryText.split(':');
  if (pieces.length !== count) return null;
  const [name, ...rest] = pieces;
  if (!name) return null;
  return { name, rest };
}

/**
 * Attribute the slow/failed rows to READS: which read was still pending, which was slowest, and
 * which failed and how. Counted per name across the window so one bad read does not hide behind
 * the screen it sits on.
 */
export function summarizeReads(rows) {
  const slow = new Map();
  const pending = new Map();
  const failed = new Map();

  for (const row of rows) {
    for (const text of entries(row.slow_reads)) {
      const parsed = entry(text, 3);
      if (!parsed || !isMs(parsed.rest[0])) continue;
      const previous = slow.get(parsed.name) ?? { count: 0, max_ms: 0, outcome: '' };
      slow.set(parsed.name, {
        count: previous.count + 1,
        max_ms: Math.max(previous.max_ms, Number(parsed.rest[0])),
        outcome: parsed.rest[1] || previous.outcome,
      });
    }
    for (const text of entries(row.pending_reads)) {
      const parsed = entry(text, 2);
      if (!parsed || !isMs(parsed.rest[0])) continue;
      const previous = pending.get(parsed.name) ?? { count: 0, max_ms: 0, outcome: 'pending' };
      pending.set(parsed.name, {
        count: previous.count + 1,
        max_ms: Math.max(previous.max_ms, Number(parsed.rest[0])),
        outcome: 'pending',
      });
    }
    for (const text of entries(row.failed_reads)) {
      const parsed = entry(text, 2);
      const errorClass = parsed ? parsed.rest[0] : '';
      if (!parsed || !ERROR_CLASSES.has(errorClass)) continue;
      const key = `${parsed.name}:${errorClass}`;
      const previous = failed.get(key) ?? { count: 0, outcome: 'error' };
      failed.set(key, {
        count: previous.count + 1,
        outcome: 'error',
      });
    }
  }

  const rank = (map) => [...map.entries()]
    .map(([name, value]) => ({ read: name, ...value }))
    .sort((a, b) => b.count - a.count || (b.max_ms ?? 0) - (a.max_ms ?? 0));

  return { slow: rank(slow), pending: rank(pending), failed: rank(failed) };
}

/** Percentage with one decimal, guarded against a zero denominator. */
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

const asBool = (value) => value === true || value === 'true' || value === 1 || value === '1';
const asOptionalMs = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/**
 * Add the derived percentages and low-volume guards the operator actually reacts to.
 * Completed opens, timeouts, and abandonments stay separate; p90_ms is suppressed below N=30.
 */
export function summarizeOpens(summary) {
  const rows = (summary?.columns ? toObjects(summary) : summary ?? []).map((row) => {
    const opens = Number(row.opens) || 0;
    const over10s = Number(row.over_10s) || 0;
    const timeouts = Number(row.timeouts) || 0;
    const abandoned = Number(row.abandoned) || 0;
    const completed = row.completed !== undefined && row.completed !== null
      ? Number(row.completed) || 0
      : Math.max(0, opens - timeouts - abandoned);
    const lowVolume = completed < MIN_PERCENTILE_SAMPLES;
    const avgMs = completed > 0 ? asOptionalMs(row.avg_ms) : null;
    const p90Ms = lowVolume ? null : asOptionalMs(row.p90_ms);
    return {
      release: String(row.release ?? ''),
      nav_group: String(row.nav_group ?? ''),
      module: String(row.module ?? ''),
      page_type: String(row.page_type ?? ''),
      route: String(row.route ?? ''),
      temperature: String(row.temperature ?? ''),
      tab_hidden: asBool(row.tab_hidden),
      network: String(row.network ?? ''),
      opens,
      completed,
      over_10s: over10s,
      timeouts,
      abandoned,
      avg_ms: avgMs,
      p90_ms: p90Ms,
      low_volume: lowVolume,
      over_10s_pct: pct(over10s, opens),
      timeout_pct: pct(timeouts, opens),
      abandoned_pct: pct(abandoned, opens),
    };
  });
  return rows.sort((a, b) => b.over_10s - a.over_10s || b.opens - a.opens || (b.p90_ms ?? -1) - (a.p90_ms ?? -1));
}

/** Release-coverage share across the window (CP-5 / RS-4: >= 90% required for release claims). */
export function releaseCoverage(summaryRows) {
  let total = 0;
  let attributed = 0;
  for (const row of summaryRows ?? []) {
    const opens = Number(row.opens) || 0;
    total += opens;
    if (row.release) attributed += opens;
  }
  const missing = total - attributed;
  const coveragePct = pct(attributed, total);
  return {
    total_opens: total,
    with_release_opens: attributed,
    missing_release_opens: missing,
    coverage_pct: coveragePct,
    meets_claim_gate: total > 0 && coveragePct >= RELEASE_COVERAGE_CLAIM_MIN_PCT,
  };
}

/**
 * PostHog's /query answers `{ columns, results }`; the CLI and tests may hand rows directly.
 * @param {{ columns?: any[], results?: any[][] }} [payload]
 */
export function toObjects({ columns = [], results = [] } = {}) {
  return results.map((row) => Object.fromEntries(columns.map((column, index) => [column, row[index]])));
}

/** `release` is printed as `(none)` when null — an attributed-null release is itself a finding. */
const releaseLabel = (release) => (release ? release : '(none)');
const msCell = (value) => (value === null || value === undefined ? '—' : String(value));

/** Console rendering: release coverage, one line per release × page × cohort, then read attribution. */
export function formatReport({ summary, reads, since = '2h' }) {
  const lines = [`route_first_data — last ${since}`, ''];
  if (summary.length === 0) {
    lines.push('  no opens in the window');
  } else {
    const cov = releaseCoverage(summary);
    lines.push(
      `release coverage: ${cov.coverage_pct}% (${cov.with_release_opens}/${cov.total_opens} opens attributed; ` +
        `>=${RELEASE_COVERAGE_CLAIM_MIN_PCT}% required for release claims)`,
      '',
      'release          nav group  module               page      route                                  temp  hidden  net     opens    ok  >10s  t/o  abnd   avg   p90',
    );
    for (const row of summary) {
      lines.push(
        `${releaseLabel(row.release).padEnd(16)} ${(row.nav_group || '—').padEnd(10)} ` +
          `${(row.module || '—').padEnd(20)} ${(row.page_type || '—').padEnd(9)} ` +
          `${(row.route || '—').padEnd(38)} ${(row.temperature || '—').padEnd(5)} ` +
          `${(row.tab_hidden ? 'yes' : 'no').padEnd(7)} ${(row.network || '—').padEnd(7)} ` +
          `${String(row.opens).padStart(5)} ${String(row.completed).padStart(5)} ` +
          `${String(row.over_10s).padStart(5)} ${String(row.timeouts).padStart(4)} ` +
          `${String(row.abandoned).padStart(5)} ${msCell(row.avg_ms).padStart(5)} ` +
          `${msCell(row.p90_ms).padStart(5)}`,
      );
    }
    lines.push(
      `  note: avg/p90 count completed opens only; p90 is shown only for cohorts with >=${MIN_PERCENTILE_SAMPLES} completed opens`,
    );
  }
  const section = (title, rows, format) => {
    lines.push('', title);
    if (rows.length === 0) lines.push('  none');
    for (const row of rows.slice(0, 10)) lines.push(`  ${format(row)}`);
  };
  section('still pending at the cap', reads.pending, (r) => `${r.read}  ×${r.count}  longest ${r.max_ms} ms`);
  section('slowest reads', reads.slow, (r) => `${r.read}  ×${r.count}  longest ${r.max_ms} ms (${r.outcome})`);
  section('failed reads', reads.failed, (r) => `${r.read}  ×${r.count}`);
  return lines.join('\n');
}

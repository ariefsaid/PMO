/**
 * slowOpens — the read side of the slow/failed-open attribution (owner ask, 1 Dec 2026: "pinpoint
 * and attribute failure points … and react promptly"). Pure functions only (no fetch, no env) so
 * `pmo-portal/src/lib/analytics/slowOpens.test.ts` owns the behaviour at the unit layer; the CLI is
 * scripts/posthog/slow-opens.mjs.
 *
 * Two queries, deliberately:
 *   1. an AGGREGATE per release × route (opens, over-10 s, timeouts, abandoned, avg, p90) — the
 *      "is this release worse than the last one" question, answered in one row per screen;
 *   2. the raw SLOW rows only (bounded), summarised in JS — "which read" — so the breakdown does
 *      not depend on a HogQL string-splitting function that may not exist in the project's dialect.
 */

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

/** The per-release × per-page rollup. Names follow the agreed hierarchy (map #3277). */
export function buildSummaryQuery(since = '2h') {
  return `select
  coalesce(properties.release, '') as release,
  coalesce(properties.nav_group, '') as nav_group,
  coalesce(properties.module, '') as module,
  coalesce(properties.page_type, '') as page_type,
  coalesce(properties.route, '') as route,
  count() as opens,
  countIf(${num('duration_ms')} >= 10000) as over_10s,
  countIf(${flag('timed_out')}) as timeouts,
  countIf(${flag('abandoned')}) as abandoned,
  countIf(${flag('tab_hidden')}) as hidden,
  round(avg(${num('duration_ms')})) as avg_ms,
  round(quantile(0.9)(${num('duration_ms')})) as p90_ms
from events
where event = 'route_first_data' and timestamp >= now() - ${interval(since)}
group by release, nav_group, module, page_type, route
order by over_10s desc, opens desc
limit 200`;
}

/** The slow rows themselves, bounded — the attribution detail behind the aggregate. */
export function buildSlowRowsQuery(since = '2h') {
  return `select
  coalesce(properties.release, '') as release,
  coalesce(properties.module, '') as module,
  coalesce(properties.page_type, '') as page_type,
  coalesce(properties.section, '') as section,
  coalesce(properties.route, '') as route,
  ${num('duration_ms')} as duration_ms,
  coalesce(properties.pending_reads, '') as pending_reads,
  coalesce(properties.slow_reads, '') as slow_reads,
  coalesce(properties.failed_reads, '') as failed_reads,
  ${num('reads_started')} as reads_started,
  ${num('since_boot_ms')} as since_boot_ms
from events
where event = 'route_first_data'
  and timestamp >= now() - ${interval(since)}
  and (${flag('timed_out')} or ${num('duration_ms')} >= 10000)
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
 * Attribute the slow rows to READS: which read was still pending, which was slowest, and which
 * failed and how. Counted per name across the window so one bad read does not hide behind the
 * screen it sits on.
 */
export function summarizeReads(rows) {
  const slow = new Map();
  const pending = new Map();
  const failed = new Map();
  const bump = (map, key, patch) => {
    const previous = map.get(key) ?? { count: 0, max_ms: 0, outcome: '', classes: {} };
    map.set(key, patch(previous));
  };

  for (const row of rows) {
    for (const text of entries(row.slow_reads)) {
      const parsed = entry(text, 3);
      if (!parsed || !isMs(parsed.rest[0])) continue;
      bump(slow, parsed.name, (previous) => ({
        count: previous.count + 1,
        max_ms: Math.max(previous.max_ms, Number(parsed.rest[0])),
        outcome: parsed.rest[1] || previous.outcome,
        classes: previous.classes,
      }));
    }
    for (const text of entries(row.pending_reads)) {
      const parsed = entry(text, 2);
      if (!parsed || !isMs(parsed.rest[0])) continue;
      bump(pending, parsed.name, (previous) => ({
        count: previous.count + 1,
        max_ms: Math.max(previous.max_ms, Number(parsed.rest[0])),
        outcome: 'pending',
        classes: previous.classes,
      }));
    }
    for (const text of entries(row.failed_reads)) {
      const parsed = entry(text, 2);
      const errorClass = parsed ? parsed.rest[0] : '';
      if (!parsed || !ERROR_CLASSES.has(errorClass)) continue;
      bump(failed, `${parsed.name}:${errorClass}`, (previous) => ({
        count: previous.count + 1,
        max_ms: previous.max_ms,
        outcome: 'error',
        classes: { [errorClass]: (previous.classes[errorClass] ?? 0) + 1 },
      }));
    }
  }

  const rank = (map) => [...map.entries()]
    .map(([name, value]) => ({ read: name, ...value }))
    .sort((a, b) => b.count - a.count || b.max_ms - a.max_ms);

  return { slow: rank(slow), pending: rank(pending), failed: rank(failed) };
}

/** Percentage with one decimal, guarded against a zero denominator. */
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

/** Add the derived percentages the operator actually reacts to, and flag the worst rows. */
export function summarizeOpens(summary) {
  const rows = (summary?.columns ? toObjects(summary) : summary ?? []).map((row) => {
    const opens = Number(row.opens) || 0;
    const over10s = Number(row.over_10s) || 0;
    const timeouts = Number(row.timeouts) || 0;
    return {
      release: String(row.release ?? ''),
      nav_group: String(row.nav_group ?? ''),
      module: String(row.module ?? ''),
      page_type: String(row.page_type ?? ''),
      route: String(row.route ?? ''),
      opens,
      over_10s: over10s,
      timeouts,
      abandoned: Number(row.abandoned) || 0,
      hidden: Number(row.hidden) || 0,
      avg_ms: Number(row.avg_ms) || 0,
      p90_ms: Number(row.p90_ms) || 0,
      over_10s_pct: pct(over10s, opens),
      timeout_pct: pct(timeouts, opens),
    };
  });
  return rows.sort((a, b) => b.over_10s - a.over_10s || b.opens - a.opens || b.p90_ms - a.p90_ms);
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

/** Console rendering: one line per release × page, then the read attribution. */
export function formatReport({ summary, reads, since = '2h' }) {
  const lines = [`route_first_data — last ${since}`, ''];
  if (summary.length === 0) {
    lines.push('  no opens in the window');
  } else {
    lines.push(
      'release          nav group  module               page      route                                  opens  >10s  t/o  avg   p90',
    );
    for (const row of summary) {
      lines.push(
        `${releaseLabel(row.release).padEnd(16)} ${(row.nav_group || '—').padEnd(10)} ` +
          `${(row.module || '—').padEnd(20)} ${(row.page_type || '—').padEnd(9)} ` +
          `${(row.route || '—').padEnd(38)} ${String(row.opens).padStart(5)} ` +
          `${String(row.over_10s).padStart(5)} ${String(row.timeouts).padStart(4)} ` +
          `${String(row.avg_ms).padStart(5)} ${String(row.p90_ms).padStart(5)}`,
      );
    }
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

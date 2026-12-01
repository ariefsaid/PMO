#!/usr/bin/env node
/**
 * slow-opens.mjs — "which page open is slow or failing right now, on which release, because of
 * which read?" (owner ask, 1 Dec 2026: react promptly when real users hit it).
 *
 *   node scripts/posthog/slow-opens.mjs [--since 2h] [--json] [--print-sql]
 *
 * Prints, per release and route: opens, opens over 10 s, timeouts, 90th-percentile duration, and
 * then the reads that were still pending / slowest / failed. `--json` for a dashboard/cron payload.
 * `--print-sql` prints the two HogQL statements and exits — no key needed, for review before a run.
 *
 * Auth (never hard-code secrets) — read from environment variables:
 *   POSTHOG_API_KEY     personal API key with query:read
 *   POSTHOG_PROJECT_ID  numeric PostHog project id
 *   POSTHOG_HOST        default https://us.i.posthog.com
 *
 * Run:
 *   POSTHOG_API_KEY=... POSTHOG_PROJECT_ID=... \
 *     node scripts/posthog/slow-opens.mjs --since 2h
 *
 * ponytail: two queries, one screen of output. No paging, no caching: the window is hours, the
 * volume is dozens of events, and the slow rows are capped server-side (limit 500).
 */
import {
  buildSlowRowsQuery,
  buildSummaryQuery,
  formatReport,
  parseSince,
  releaseCoverage,
  summarizeOpens,
  summarizeReads,
  toObjects,
} from './slowOpens.mjs';

const HOST = (process.env.POSTHOG_HOST || 'https://us.i.posthog.com').replace(/\/$/, '');
const KEY = process.env.POSTHOG_API_KEY;
const PID = process.env.POSTHOG_PROJECT_ID || '';

const args = process.argv.slice(2);
const sinceFlag = args.find((a) => a.startsWith('--since='));
const sinceIndex = args.indexOf('--since');
const sinceArg = sinceFlag ? sinceFlag.slice('--since='.length)
  : sinceIndex >= 0 ? args[sinceIndex + 1]
  : '2h';
const asJson = args.includes('--json');

try {
  // Validate once here so a bad --since fails before any network call; the builders re-parse.
  parseSince(sinceArg);
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

const summarySql = buildSummaryQuery(sinceArg);
const slowRowsSql = buildSlowRowsQuery(sinceArg);

if (args.includes('--print-sql')) {
  console.log(`${summarySql}\n;\n${slowRowsSql}`);
  process.exit(0);
}

if (!KEY) {
  console.error('set POSTHOG_API_KEY');
  process.exit(2);
}
if (!/^\d+$/.test(PID)) {
  console.error('set numeric POSTHOG_PROJECT_ID');
  process.exit(2);
}

async function runQuery(sql) {
  const res = await fetch(`${HOST}/api/projects/${PID}/query/`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query: sql } }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status}: ${text.slice(0, 600)}`);
  return JSON.parse(text);
}

const summaryPayload = await runQuery(summarySql);
const slowPayload = await runQuery(slowRowsSql);

const summary = summarizeOpens(summaryPayload);
const reads = summarizeReads(toObjects(slowPayload));

if (asJson) {
  console.log(JSON.stringify({
    since: sinceArg,
    release_coverage: releaseCoverage(summary),
    summary,
    reads,
  }, null, 2));
} else {
  console.log(formatReport({ summary, reads, since: sinceArg }));
}

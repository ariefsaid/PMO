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
 * Auth (never hard-code secrets) — env, same as query.mjs / provision-dashboards.mjs:
 *   POSTHOG_API_KEY     personal API key with query:read (phx_…), 1Password `posthog-personal-api`
 *   POSTHOG_PROJECT_ID  numeric project id (default 465502)
 *   POSTHOG_HOST        default https://us.i.posthog.com
 *
 * Run (key never touches disk):
 *   POSTHOG_API_KEY=$(op-get.sh posthog-personal-api AS credential) \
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
  summarizeOpens,
  summarizeReads,
  toObjects,
} from './slowOpens.mjs';

const HOST = (process.env.POSTHOG_HOST || 'https://us.i.posthog.com').replace(/\/$/, '');
const KEY = process.env.POSTHOG_API_KEY;
const PID = process.env.POSTHOG_PROJECT_ID || '465502';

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
  console.error('Missing POSTHOG_API_KEY env (1Password item `posthog-personal-api`, vault AS).');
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
  console.log(JSON.stringify({ since: sinceArg, summary, reads }, null, 2));
} else {
  console.log(formatReport({ summary, reads, since: sinceArg }));
}

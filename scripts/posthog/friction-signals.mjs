#!/usr/bin/env node
/**
 * friction-signals.mjs — search and form outcomes per release and traffic cohort (#3584).
 *
 *   node scripts/posthog/friction-signals.mjs [--since 7d] [--from <release> --to <release>] [--json] [--print-sql]
 *
 * Auth and host come from the same environment variables as slow-opens.mjs
 * (POSTHOG_API_KEY, POSTHOG_PROJECT_ID, POSTHOG_HOST). `--print-sql` needs no key.
 * Reads event names, bounded outcome values and counts only.
 */
import { buildCountsQuery, compareReleases, formatReport, releaseCoverage, summarize, toObjects, parseSince, REVIEW_CHECKS } from './frictionSignals.mjs';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const since = opt('--since', '7d');
try { parseSince(since); } catch (e) { console.error(e.message); process.exit(2); }
const sql = buildCountsQuery(since);
if (args.includes('--print-sql')) { console.log(sql); process.exit(0); }

const KEY = process.env.POSTHOG_API_KEY;
const PID = process.env.POSTHOG_PROJECT_ID || '465502';
const HOST = (process.env.POSTHOG_HOST || 'https://us.i.posthog.com').replace(/\/$/, '');
if (!KEY) { console.error('set POSTHOG_API_KEY'); process.exit(2); }

const res = await fetch(`${HOST}/api/projects/${PID}/query/`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: { kind: 'HogQLQuery', query: sql } }),
});
const text = await res.text();
if (!res.ok) { console.error(`${res.status}: ${text.slice(0, 300)}`); process.exit(1); }
const rows = toObjects(JSON.parse(text));
const summary = summarize(rows);
const coverage = releaseCoverage(rows);
const from = opt('--from');
const to = opt('--to');
const comparison = from && to
  ? [...new Set(summary.map((s) => s.cohort))].flatMap((c) => compareReleases(summary, c, from, to))
  : [];
if (args.includes('--json')) console.log(JSON.stringify({ since, coverage, summary, comparison, review_checks: REVIEW_CHECKS }, null, 2));
else {
  console.log(formatReport({ summary, coverage, since }));
  for (const r of comparison) console.log(`${r.cohort ?? ''} ${r.area ?? ''} ${r.metric ?? ''}: ${r.status}${r.reason ? ` (${r.reason})` : ''}`);
}

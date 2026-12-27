#!/usr/bin/env node
/**
 * Guard: a screen's default day comes from the organisation's timezone, never the device's clock (#1126).
 * Why: a person whose device timezone differs from the organisation's sees the wrong "today" for part
 * of every day — a form starts on the wrong date, a week grid opens the wrong week. The one source is
 * `useOrgToday()` (`src/hooks/useOrgToday.ts`); pure helpers take the day as a parameter.
 *
 * Scope: pmo-portal/pages and pmo-portal/src/components, tests excluded. Two literal shapes are the
 * tell of the pattern:
 *   `toIso(new Date())`                    — the local-date helper fed the device clock;
 *   `new Date().toISOString().slice(0, 10)` — the UTC day, wrong even on a device in the org's zone.
 * Grep-level on purpose (comments blanked, nothing parsed), same as check-date-formatting.mjs.
 *
 * A place that TRULY means the device's day (and there is one) sits in
 * scripts/org-today-allowlist.json as { "<file>": { "rule", "count", "reason", "verified" } } —
 * `reason` must say why the device's day is correct there, `verified` (YYYY-MM-DD) the day someone
 * last READ the place and confirmed it. The list may only SHRINK: an uncovered offender fails, and a
 * stale entry (the code is gone) fails too — lower or delete the entry in the same change.
 *
 * Migrations (#3804): a new migration (number 3103 or higher) may not take the day from the database
 * clock, which runs in UTC: `current_date`, `now()::date`, `current_timestamp::date`, or the UTC day of
 * now(). A function that stores, numbers or decides something for an organisation takes the day from
 * `org_today(org)` (or `org_date(org, instant)`). Same allowlist; the key is the path from the repository root.
 *
 * Run: node scripts/check-org-today.mjs [--self-test]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join, relative } from 'node:path';

const MIGRATIONS = resolve(dirname(fileURLToPath(import.meta.url)), '../supabase/migrations');
/** Migrations before this number predate the guard and are not scanned. */
export const FIRST_CHECKED_MIGRATION = 3103;

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = resolve(HERE, '../pmo-portal');
const ALLOWLIST = join(HERE, 'org-today-allowlist.json');
const ROOTS = ['pages', 'src/components', 'components'];

export const RULES = {
  'toIso-new-date': (code) => (code.match(/(?<![\w.$])toIso\s*\(\s*new\s+Date\s*\(\s*\)\s*\)/g) ?? []).length,
  'iso-slice-0-10': (code) => (code.match(/new\s+Date\s*\(\s*\)\s*\.toISOString\(\)\s*\.slice\(\s*0\s*,\s*10\s*\)/g) ?? []).length,
  // The person's own timezone decides which day a RECORD belongs to nowhere: it only renders instants (#2914).
  'person-tz-day': (code) => (code.match(/formatCalendarDayInTimeZone\s*\(\s*new\s+Date\s*\(\s*\)\s*,\s*getActiveLocale\s*\(\s*\)\s*\.timezone/g) ?? []).length,
  // A day assembled from the browser's calendar fields of a fresh clock reading: `const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-...``.
  'local-day-template': (code) => (code.match(/new\s+Date\s*\(\s*\)[^`]{0,160}`\s*\$\{[^}]*getFullYear\(\)\s*\}\s*-\s*\$\{[^`]*getMonth\(\)[^`]*getDate\(\)/g) ?? []).length,
  // The device clock read into a variable and then cut into calendar fields: `const now = new Date(); ... now.getFullYear()` (a month, week or range default).
  'device-now-calendar-fields': (code) => (code.match(/\b(\w+)\s*=\s*new\s+Date\s*\(\s*\)\s*;[\s\S]{0,250}?\b\1\.(?:getFullYear|getMonth|getDate|setDate)\s*\(/g) ?? []).length,
};

export const SQL_RULES = {
  'sql-current-date': (code) => (code.match(/\bcurrent_date\b/gi) ?? []).length,
  'sql-now-as-date': (code) => (code.match(/\bnow\s*\(\s*\)\s*::\s*date\b|\bcurrent_timestamp\s*::\s*date\b|\bnow\s*\(\s*\)\s+at\s+time\s+zone\s+'utc'\s*\)\s*::\s*date\b/gi) ?? []).length,
};

const blankSqlComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/--[^\n]*/g, '');

/** files: { 'supabase/migrations/<n>_x.sql': source } -> offences, for migrations numbered FIRST_CHECKED_MIGRATION or higher. */
export function scanSql(files) {
  const found = {};
  for (const [path, src] of Object.entries(files)) {
    const n = Number(/(?:^|\/)(\d+)_[^/]*\.sql$/.exec(path)?.[1] ?? NaN);
    if (!(n >= FIRST_CHECKED_MIGRATION) || /\/rollback\//.test(path)) continue;
    const code = blankSqlComments(src);
    for (const [rule, count] of Object.entries(SQL_RULES)) {
      const c = count(code);
      if (c > 0) (found[path] ??= {})[rule] = c;
    }
  }
  return found;
}

const blankComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');

/** files: { path: source } -> { path: { rule: count } } for every file with at least one offence. */
export function scan(files, rules = RULES) {
  const found = {};
  for (const [path, src] of Object.entries(files)) {
    if (/\.test\.[tj]sx?$|__tests__/.test(path)) continue;
    const code = blankComments(src);
    for (const [rule, count] of Object.entries(rules)) {
      const n = count(code);
      if (n > 0) (found[path] ??= {})[rule] = n;
    }
  }
  return found;
}

/** -> human-readable failures; [] means pass. Every allowlist entry needs a non-empty reason. */
export function compare(found, allowed, fixHint = "take the day from useOrgToday() (src/hooks/useOrgToday.ts); a pure helper takes it as a parameter", allowlistName = 'scripts/org-today-allowlist.json') {
  const errors = [];
  for (const [path, entry] of Object.entries(allowed ?? {})) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) { errors.push(`${path}: allowlist entry must be { rule, count, reason, verified } — ${allowlistName}`); continue; }
    if (!String(entry.reason ?? '').trim()) errors.push(`${path}: allowlist entry needs a reason that says why the device's day is correct there — ${allowlistName}`);
    if (!/\d{4}-\d{2}-\d{2}$/.test(String(entry.verified ?? ''))) errors.push(`${path}: allowlist entry needs a verified YYYY-MM-DD — ${allowlistName}`);
    const rule = String(entry.rule ?? '');
    const have = found[path]?.[rule] ?? 0;
    const may = Number(entry.count ?? 0);
    if (have > may) errors.push(`${path}: ${have} ${rule} (allowed ${may}) — ${fixHint}`);
    else if (have < may) errors.push(`${path}: stale allowlist, ${rule} is ${have} now (entry says ${may}) — lower or delete the entry in ${allowlistName}`);
    delete found[path]?.[rule];
  }
  for (const [path, rules] of Object.entries(found)) {
    for (const [rule, n] of Object.entries(rules)) errors.push(`${path}: ${n} ${rule} — ${fixHint} (or, only if it truly means the device's day, allow-list it with a reason in ${allowlistName})`);
  }
  return errors;
}

function walk(dir, out = {}) {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) { if (name !== 'node_modules') walk(abs, out); }
    else if (/\.[tj]sx?$/.test(name)) out[relative(APP, abs)] = readFileSync(abs, 'utf8');
  }
  return out;
}

function walkSql() {
  const out = {};
  for (const name of readdirSync(MIGRATIONS)) if (/\.sql$/.test(name)) out[`supabase/migrations/${name}`] = readFileSync(join(MIGRATIONS, name), 'utf8');
  return out;
}

const SQL_HINT = "take the day from org_today(org) or org_date(org, instant), not the database clock (UTC)";

function selfTest() {
  const bad = (src) => scan({ 'pages/X.tsx': src })['pages/X.tsx'] ?? {};
  const allow = (entry) => ({ 'pages/X.tsx': entry });
  const checks = [
    ['toIso(new Date()) is flagged', bad('const d = toIso(new Date());')['toIso-new-date'] === 1],
    ['spacing variants are flagged', bad('toIso( new Date() )')['toIso-new-date'] === 1],
    ['toIso on another value is not flagged', Object.keys(bad('const d = toIso(fromIso(x));')).length === 0],
    ['a namespaced or method toIso is not flagged', Object.keys(bad('const d = week.toIso(new Date());')).length === 0],
    ['new Date().toISOString().slice(0, 10) is flagged', bad('const d = new Date().toISOString().slice(0, 10);')['iso-slice-0-10'] === 1],
    ['an ISO string without the day slice is not flagged', Object.keys(bad('const t = new Date().toISOString();')).length === 0],
    ['a slice on another Date is not flagged (the rule is the default-day literal)', Object.keys(bad('const d = d2.toISOString().slice(0, 10);')).length === 0],
    ['a comment mention is not flagged', Object.keys(bad('// was toIso(new Date())\n/* new Date().toISOString().slice(0, 10) */')).length === 0],
    ['a test file is skipped', Object.keys(scan({ 'pages/X.test.tsx': 'toIso(new Date())' })).length === 0],
    ['a day from the person timezone is flagged', bad('formatCalendarDayInTimeZone(new Date(), getActiveLocale().timezone)')['person-tz-day'] === 1],
    ['a local-fields day template is flagged', bad('const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;')['local-day-template'] === 1],
    ['a template over a passed-in date is not flagged', Object.keys(bad('function f(d: Date) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }')).length === 0],
    ['a path under components/ is scanned', Object.keys(scan({ 'components/X.tsx': 'toIso(new Date())' })).length === 1],
    ['a month default cut from the device clock is flagged', bad("const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;")['device-now-calendar-fields'] === 1],
    ['a range from the device clock is flagged', bad('const now = new Date(); const from = new Date(now); from.setDate(now.getDate() - 30);')['device-now-calendar-fields'] === 1],
    ['calendar fields of a passed-in date are not flagged', Object.keys(bad('function f(d: Date) { const x = d.getFullYear(); }')).length === 0],
    ['a timestamp from a fresh clock is not flagged', Object.keys(bad('const now = new Date(); save(now.toISOString());')).length === 0],
    ['useOrgToday passes', Object.keys(bad("const today = useOrgToday();")).length === 0],
    ['an unlisted offender fails', compare({ 'pages/X.tsx': { 'toIso-new-date': 1 } }, {}).length === 1],
    ['a listed offender passes', compare({ 'pages/X.tsx': { 'toIso-new-date': 1 } }, allow({ rule: 'toIso-new-date', count: 1, reason: 'this widget shows the viewer\'s own device day by design', verified: '2026-11-26' })).length === 0],
    ['one more than listed fails', compare({ 'pages/X.tsx': { 'toIso-new-date': 2 } }, allow({ rule: 'toIso-new-date', count: 1, reason: 'r', verified: '2026-11-26' })).length === 1],
    ['a fixed caller leaves a stale entry that fails', compare({}, allow({ rule: 'iso-slice-0-10', count: 1, reason: 'r', verified: '2026-11-26' })).some((e) => e.includes('stale'))],
    ['an entry without a reason fails', compare({}, allow({ rule: 'toIso-new-date', count: 1, verified: '2026-11-26' })).some((e) => e.includes('reason'))],
    ['an entry without a verified day fails', compare({}, allow({ rule: 'toIso-new-date', count: 1, reason: 'r' })).some((e) => e.includes('verified'))],
    ['a new migration with current_date is flagged', scanSql({ 'supabase/migrations/3200_x.sql': 'select current_date;' })['supabase/migrations/3200_x.sql']?.['sql-current-date'] === 1],
    ['a parameter default of CURRENT_DATE is flagged', scanSql({ 'supabase/migrations/3200_x.sql': 'create function f(p date default CURRENT_DATE) returns int as $$ select 1 $$ language sql;' })['supabase/migrations/3200_x.sql']?.['sql-current-date'] === 1],
    ['now()::date is flagged', scanSql({ 'supabase/migrations/3200_x.sql': 'select now()::date;' })['supabase/migrations/3200_x.sql']?.['sql-now-as-date'] === 1],
    ['the UTC day of now() is flagged', scanSql({ 'supabase/migrations/3200_x.sql': "select (now() at time zone 'utc')::date;" })['supabase/migrations/3200_x.sql']?.['sql-now-as-date'] === 1],
    ['the organisation day passes', Object.keys(scanSql({ 'supabase/migrations/3200_x.sql': 'select org_today(p_org);' })).length === 0],
    ['a comment mention in a new migration is not flagged', Object.keys(scanSql({ 'supabase/migrations/3200_x.sql': '-- not current_date\n/* now()::date */ select 1;' })).length === 0],
    ['an old migration is not scanned', Object.keys(scanSql({ 'supabase/migrations/3102_x.sql': 'select current_date;' })).length === 0],
    ['a rollback file is not scanned', Object.keys(scanSql({ 'supabase/migrations/rollback/3200_x_down.sql': 'select current_date;' })).length === 0],
    ['an unlisted migration offender fails', compare(scanSql({ 'supabase/migrations/3200_x.sql': 'select current_date;' }), {}, SQL_HINT).length === 1],
    ['a listed migration offender passes', compare(scanSql({ 'supabase/migrations/3200_x.sql': 'select current_date;' }), { 'supabase/migrations/3200_x.sql': { rule: 'sql-current-date', count: 1, reason: 'a database-wide job, not an organisation', verified: '2026-12-27' } }, SQL_HINT).length === 0],
  ];
  const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
  if (failed.length) { console.error(`✗ org-today guard self-test: ${failed.join('; ')}`); process.exit(1); }
  console.log(`✓ org-today guard self-test: ${checks.length}/${checks.length}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) selfTest();
  else {
    const files = Object.assign({}, ...ROOTS.map((r) => walk(join(APP, r))));
    const allowed = JSON.parse(readFileSync(ALLOWLIST, 'utf8'));
    const errors = [...compare({ ...scan(files), ...scanSql(walkSql()) }, allowed, `a screen takes the day from useOrgToday(); a migration from org_today(org) or org_date(org, instant), never the database clock (UTC)`)];
    if (errors.length) { console.error(errors.map((e) => `✗ ${e}`).join('\n')); process.exit(1); }
    console.log(`✓ org today: no screen takes its default day from the device's clock and no new migration from the database's clock, beyond the allowlist (${Object.keys(allowed).length} file(s) left to fix).`);
  }
}

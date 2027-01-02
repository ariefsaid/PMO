#!/usr/bin/env node
/**
 * Compare the daily profit of one project with hand-checked figures, and list every difference by day and cost group (REQ-46). Or print the
 * settings that form the cost of a day, so that two organisations on one build can be put side by side (REQ-47).
 *
 *   node scripts/daily-profit-compare.mjs --page <page.json> --checked <file.xlsx|file.csv> --columns <columns.json> --out <list.csv> --build <commit> [--reasons <file>]
 *   node scripts/daily-profit-compare.mjs --settings <settings.json> --build <commit> [--same-build-as <commit>]
 *
 * The comparison, the reading of the checked file, the list and the exit codes are those of scripts/compare-daily-sales.mjs. Its other options
 * work here too: --checked-sheet, --checked-heading-row, --checked-separator, --checked-numbers, --no-amount. Its header explains them.
 * Keep real files outside this repository: it is public.
 *
 * --build is the commit of the app and database that gave the answer, and not the commit of this script. The tool prints it. --same-build-as is the
 * commit of the first organisation's run: with another commit the tool ends with code 2, because the two runs then prove nothing together.
 *
 * --page is the saved answer of daily_profit_page. The checked file has one row for each day and one column for each figure. --columns names them,
 * the app's figure on the left and the heading of the checked file on the right:
 *
 *   { "date": "Day", "amounts": { "revenue": "Sales", "fuel": "Diesel", "profit": "Result" } }
 *
 * Figures: revenue, fixed, variable, profit, and the key of each cost group (people_monthly, fuel, ...). A figure without a column is not compared,
 * and the tool says which. In the list, the line is the day and the field is the figure with "extra:" before it. An empty amount is "not known" on
 * both sides and never 0: write 0 in the checked file where the cost was 0.
 *
 * A difference gets a reason from a person: fill in the column Reason of the list, and give the file back with --reasons. The reasons that are known
 * before the comparison stand in daily-profit-compare.reasons.json. The tool prints them, and it never fills one in, because a wrong amount in the
 * same cost group would then have a reason too.
 *
 * --settings holds {"setup": the answer of get_daily_profit_setup, "organization": {"default_currency", "equipment_working_hours"},
 * "weekdays": [1, 2, ...] or null, "nonWorkingDates": [{"work_date", "label"}]}.
 *
 * Both files from a local stack with the seeded demo Admin (`supabase start`, `supabase db reset` first):
 *
 *   URL=http://127.0.0.1:54321; KEY="$(supabase status -o env | sed -n 's/^ANON_KEY="\(.*\)"$/\1/p')"
 *   TOKEN="$(curl -s "$URL/auth/v1/token?grant_type=password" -H "apikey: $KEY" -H 'content-type: application/json' \
 *     -d '{"email":"admin@acme.test","password":"Passw0rd!dev"}' | jq -r .access_token)"
 *   ask() { curl -sf "$URL/rest/v1/$1" -H "apikey: $KEY" -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' "${@:2}"; }
 *   ask rpc/daily_profit_page -d '{"p":{"project_id":"<id>","from":"2026-10-01","to":"2026-10-31"}}' > page.json
 *   jq -n --argjson setup "$(ask rpc/get_daily_profit_setup -d '{}')" \
 *     --argjson org "$(ask 'organizations?select=default_currency,equipment_working_hours')" \
 *     --argjson week "$(ask 'org_revenue_plan_settings?select=working_weekdays')" \
 *     --argjson dates "$(ask 'org_non_working_dates?select=work_date,label')" \
 *     '{setup: $setup, organization: $org[0], weekdays: $week[0].working_weekdays, nonWorkingDates: $dates}' > settings.json
 *
 * That sign-in is the made-up local one of supabase/seed.sql. Exit code 0: no difference, or every difference has a reason, or the settings are
 * printed. 1: a difference has no reason. 2: the input cannot be used. Needs `npm ci` in pmo-portal/.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { profitCompareColumns, profitRowsForCompare } from '../pmo-portal/src/lib/dailyProfit/compareRows.ts';
import { toCsv } from '../pmo-portal/src/lib/export/toCsv.ts';
import { main as compareFiles } from './compare-daily-sales.mjs';
import { InputError } from './lib/compare-rows.mjs';

const KNOWN_REASONS = JSON.parse(fs.readFileSync(new URL('./daily-profit-compare.reasons.json', import.meta.url), 'utf8'));
/** compare-daily-sales.mjs takes a column that is not its own as "extra:<heading>". */
const extra = (column) => `extra:${column}`;

/** Take one option and its value out of the arguments. What stays goes to the daily sales tool. */
function take(args, name) {
  const at = args.indexOf(`--${name}`);
  if (at < 0) return undefined;
  const value = args[at + 1];
  if (value === undefined || value.startsWith('--')) throw new InputError([`--${name} needs a file`]);
  args.splice(at, 2);
  return value;
}

function readJson(name, file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    throw new InputError([e.code ? `the ${name} file cannot be opened (${e.code})` : `the ${name} file is not valid JSON`]);
  }
}

const isText = (v) => typeof v === 'string' && v.trim() !== '';

function readPage(file) {
  const page = readJson('page', file);
  try {
    const rows = profitRowsForCompare(page);
    if (rows.length > 0 && rows.every((r) => isText(r.values.date))) return { page, rows };
  } catch { /* the answer has another shape */ }
  throw new InputError(['the page file is not an answer of daily_profit_page']);
}

/** The columns file in the form of the daily sales tool, and the figures that it leaves out. */
function readColumns(file, page) {
  const { date, amounts } = readJson('columns', file) ?? {};
  const known = profitCompareColumns(page);
  const named = Object.entries(amounts && typeof amounts === 'object' ? amounts : {});
  const problems = named.filter(([figure]) => !known.includes(figure)).map(([figure]) => `columns file: "${figure}" is not a figure of daily profit (${known.join(', ')})`);
  if (!isText(date)) problems.push('columns file: "date" needs the heading of the day in the checked file');
  if (named.length === 0) problems.push('columns file: "amounts" must name at least one figure');
  if (problems.length > 0) throw new InputError(problems);
  return {
    mapping: { key: { [extra('date')]: date }, compare: Object.fromEntries(named.map(([figure, heading]) => [extra(figure), heading])) },
    left: known.filter((figure) => !Object.hasOwn(amounts, figure)),
  };
}

async function compare(pageFile, columnsFile, rest, { out, err }) {
  const { page, rows } = readPage(pageFile);
  const { mapping, left } = readColumns(columnsFile, page);
  const header = ['date', ...profitCompareColumns(page)];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-profit-compare-'));
  try {
    const appFile = path.join(dir, 'app.csv'), mappingFile = path.join(dir, 'columns.json');
    fs.writeFileSync(appFile, toCsv({ header, body: rows.map(({ values }) => header.map((column) => values[column])) }));
    fs.writeFileSync(mappingFile, JSON.stringify(mapping));
    const code = await compareFiles(['--app', appFile, '--app-numbers', 'dot', '--no-amount', '', '--columns', mappingFile, ...rest], { out, err });
    if (code < 2 && left.length > 0) out(`Not compared, because the columns file does not name them: ${left.join(', ')}.`);
    if (code < 2) out('Acceptance of the reasons by the customer: open. This tool does not record it.');
    if (code === 1) out(['Known reasons, for the column Reason:', ...KNOWN_REASONS.map((reason) => `  ${reason}`)].join('\n'));
    return code;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const quote = (text) => JSON.stringify(text);
const list = (values) => [...values].sort().join(', ') || '(none)';

/** One line for each setting, in one fixed order, so that two lists can be put through diff. */
function settingLines({ setup, organization, weekdays, nonWorkingDates }) {
  const { settings, groups, fuelPrices } = setup;
  return [
    `setting | currency | ${organization.default_currency}`,
    `setting | hours of a day in a record in days | ${organization.equipment_working_hours ?? 8}`,
    `setting | working weekdays, 1 is Monday | ${list(weekdays ?? [1, 2, 3, 4, 5])}`,
    `setting | fuel method | ${settings.fuelMethod}`,
    `setting | fuel items | ${list(settings.fuelItemIds)}`,
    `setting | ledger accounts not in daily profit | ${list(settings.erpOnlyAccounts)}`,
    ...groups.map((g) => `cost group | ${g.key} | ${g.mark}, ${g.name === null ? 'name of the app' : quote(g.name)}`),
    ...(fuelPrices.length > 0 ? fuelPrices.map((f) => `fuel price | ${f.startsOn} | ${f.pricePerLitre} ${f.currency}`) : ['fuel price | (none)']),
    ...(nonWorkingDates.length > 0 ? nonWorkingDates.map((d) => `non-working date | ${d.work_date} | ${d.label === null ? '(no label)' : quote(d.label)}`) : ['non-working date | (none)']),
  ].sort(); // by character code, so the order is the same on every computer
}

/** The commit that the caller names. The tool cannot know which build gave a saved answer. */
function takeBuild(rest, out) {
  const build = take(rest, 'build'), first = take(rest, 'same-build-as');
  if (!/^[0-9a-f]{7,40}$/.test(build ?? '')) throw new InputError(['--build is needed: the commit of the build that gave the answer']);
  if (first !== undefined && !(first.length >= 7 && (build.startsWith(first) || first.startsWith(build)))) throw new InputError([`the builds differ: ${build} and ${first}`]);
  out(`Build: ${build}${first === undefined ? '' : ', the same as the first run'}`);
}

export async function main(argv, { out = console.log, err = console.error } = {}) {
  try {
    const rest = [...argv];
    const settingsFile = take(rest, 'settings');
    if (settingsFile !== undefined) {
      takeBuild(rest, out);
      if (rest.length > 0) throw new InputError(['--settings stands alone']);
      const settings = readJson('settings', settingsFile);
      let lines;
      try { lines = settingLines(settings); } catch { throw new InputError(['the settings file does not have the form that the header of this script shows']); }
      out(lines.join('\n'));
      return 0;
    }
    const page = take(rest, 'page'), columns = take(rest, 'columns');
    const problems = [[page, 'page'], [columns, 'columns']].filter(([file]) => file === undefined).map(([, name]) => `--${name} is needed`);
    if (rest.some((a) => /^--(app|app-numbers|language)(=|$)/.test(a))) problems.push('--app, --app-numbers and --language belong to the daily sales tool: the app side is --page');
    if (problems.length > 0) throw new InputError(problems);
    takeBuild(rest, out);
    return await compare(page, columns, rest, { out, err });
  } catch (e) {
    if (!(e instanceof InputError)) throw e;
    for (const problem of e.problems) err(problem);
    return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // An unexpected fault must not look like "a difference has no reason" (1).
  process.exitCode = await main(process.argv.slice(2)).catch((e) => { console.error(e); return 2; });
}

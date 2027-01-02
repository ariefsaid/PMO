#!/usr/bin/env node
/**
 * Compare the daily sales file that the app writes with a hand-checked file, and list every difference (#3954).
 *
 *   node scripts/compare-daily-sales.mjs --app <export.xlsx> --checked <file.xlsx|file.csv> \
 *     --columns <columns.json> --out <list.csv> [--reasons <file.csv|file.xlsx>]
 *
 * The app file is the XLSX of the Export button on Daily sales. Export it as a person who sees the money, with every
 * column of the comparison shown. Keep real files outside this repository: it is public.
 *
 * --columns names the key and the amounts. The left side is the app's column, the right side the heading in the checked file:
 *
 *   { "key":     { "date": "Day", "workOrder": "Job", "item": "Work", "extra:Zone": "Zone" },
 *     "compare": { "quantity": "Count", "rate": "Price", "revenue": "Total" } }
 *
 * App columns: date, item, code, stage, project, workOrder, foreman, crew, times, reported, quantity, unit, subArea, scope,
 * remark, rate, revenue, status. An organisation's own column is "extra:<its name in the app>". The key must name one line:
 * add columns until no key is there twice. A date in a CSV is written as 2026-10-31. A workbook date is read as it is.
 *
 *   --language en|id             the language the app file was exported in (default en)
 *   --app-numbers, --checked-numbers dot|comma
 *                                how the file writes an amount as text: 1,234.50 is dot, 1.234,50 is comma. Never guessed: without
 *                                it, a text with a dot or a comma is refused. A number cell of a workbook does not need it.
 *   --no-amount <text>           a text that means "no amount", such as "No rate". Repeat it for more, and use "" for an
 *                                empty cell. It is never read as zero, and it is a difference from every amount.
 *   --checked-sheet <name>       the sheet, when the workbook has more than one
 *   --checked-heading-row <n>    the row of the headings (default 1)
 *   --checked-separator <c>      the separator of a CSV (default a comma)
 *
 * The list has the columns Line, Field, App, Checked, Difference (app minus checked) and Reason. Fill in Reason, save it under
 * another name and give it back with --reasons. Only Line, Field and Reason are read there.
 *
 * Exit code 0: no difference, or every difference has a reason. 1: a difference has no reason. 2: the input cannot be compared.
 * Needs `npm ci` in pmo-portal/ (exceljs reads the workbook).
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { toCsv } from '../pmo-portal/src/lib/export/toCsv.ts';
import { compareRows, explain, InputError, NUMBER_FORMS } from './lib/compare-rows.mjs';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'pmo-portal');

/** The columns of dailySalesColumns.tsx. Their headings come from the app's own word files. */
export const DAILY_SALES_COLUMNS = Object.freeze(['date', 'item', 'code', 'stage', 'project', 'workOrder', 'foreman', 'crew', 'times', 'reported',
  'quantity', 'unit', 'subArea', 'scope', 'remark', 'rate', 'revenue', 'status']);
const LANGUAGES = ['en', 'id'];

// ── reading a file ────────────────────────────────────────────────────────────────────────────────────

/** Strict CSV: a quote in the middle of a cell or an open quote is an error. Blank rows stay, so row numbers are true. */
function parseCsv(text, separator, name) {
  const rows = [];
  let row = [], cell = '', state = 'start';
  const endCell = () => { row.push(cell); cell = ''; state = 'start'; };
  const bad = () => new InputError([`${name}, row ${rows.length + 1}: a quote is not closed or stands in the middle of a cell`]);
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (state === 'quoted') {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i += 1; }
      else state = 'closed';
    } else if (c === separator) endCell();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      endCell(); rows.push(row); row = [];
    } else if (c === '"' && state === 'start') state = 'quoted';
    else if (c === '"' || state === 'closed') throw bad();
    else { cell += c; state = 'open'; }
  }
  if (state === 'quoted') throw bad();
  if (row.length > 0 || state !== 'start') { endCell(); rows.push(row); }
  return rows;
}

const dayOf = (date) => (Number.isNaN(date.getTime()) ? { problem: 'is not a date' } : date.toISOString().replace(/T00:00:00\.000Z$/, ''));

/** A workbook cell as a text, a number or { problem }. */
function cellValue(cell) {
  // exceljs answers the first cell's value for every cell of a merged block. Taking it would repeat an amount.
  if (cell.isMerged && cell.master !== cell) return { problem: 'is part of a merged cell: split it and fill in every row' };
  let value = cell.value;
  if (value && typeof value === 'object' && ('formula' in value || 'sharedFormula' in value)) {
    value = cell.result;
    if (value === undefined || value === null) return { problem: 'is a formula without a saved result: open the file, calculate and save it' };
  }
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return dayOf(value);
  if (typeof value === 'object') return value.error ? { problem: `"${value.error}" is an error of the workbook` } : cell.text;
  return typeof value === 'number' ? value : String(value);
}

async function readWorkbook(file, sheet, name) {
  const ExcelJS = createRequire(path.join(app, 'package.json'))('exceljs');
  const workbook = new ExcelJS.Workbook();
  try { await workbook.xlsx.readFile(file); } catch { throw new InputError([`${name}: this is not a workbook that can be read`]); }
  const names = workbook.worksheets.map((s) => s.name);
  if (!sheet && names.length !== 1) throw new InputError([`${name} has ${names.length} sheets (${names.join(', ')}): name one with --checked-sheet`]);
  const found = workbook.worksheets[sheet ? names.indexOf(sheet) : 0];
  if (!found) throw new InputError([`${name}: there is no sheet "${sheet}" (${names.join(', ')})`]);
  const rows = [];
  for (let r = 1; r <= found.rowCount; r += 1) {
    rows.push(Array.from({ length: found.columnCount }, (_, c) => cellValue(found.getRow(r).getCell(c + 1))));
  }
  return rows;
}

const isBlank = (cell) => typeof cell === 'string' && cell.trim() === '';

/**
 * The named columns of a file as rows of the comparison. `columns` is { field: heading }. A heading that is absent or there
 * twice, and a CSV row with another number of cells than the heading, are errors.
 */
async function readRows(name, file, columns, { separator = ',', sheet, headingRow = 1 } = {}) {
  const kind = path.extname(file).toLowerCase();
  if (kind !== '.csv' && kind !== '.xlsx') throw new InputError([`${name}: only .csv and .xlsx files can be read`]);
  let bytes;
  try { bytes = fs.readFileSync(file); } catch (e) { throw new InputError([`${name} cannot be opened (${e.code})`]); }
  let table;
  if (kind === '.xlsx') table = await readWorkbook(file, sheet, name);
  else {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new InputError([`${name}: save the CSV as UTF-8`]); }
    table = parseCsv(text, separator, name);
  }

  const heading = (table[headingRow - 1] ?? []).map((h) => (typeof h === 'object' ? '' : String(h).trim()));
  const problems = [];
  const places = {};
  for (const [field, wanted] of Object.entries(columns)) {
    const count = heading.filter((h) => h === wanted).length;
    if (count === 0) problems.push(`${name}, row ${headingRow}: there is no column "${wanted}"`);
    if (count > 1) problems.push(`${name}, row ${headingRow}: the column "${wanted}" is there ${count} times`);
    places[field] = heading.indexOf(wanted);
  }
  const rows = [];
  table.forEach((cells, i) => {
    if (i < headingRow || cells.every(isBlank)) return;
    if (kind === '.csv' && cells.length !== heading.length) {
      problems.push(`${name}, row ${i + 1}: ${cells.length} cells, and the heading has ${heading.length}`);
      return;
    }
    rows.push({ row: i + 1, values: Object.fromEntries(Object.entries(places).map(([field, at]) => [field, cells[at]])) });
  });
  if (problems.length > 0) throw new InputError(problems);
  return rows;
}

// ── daily sales: the columns ──────────────────────────────────────────────────────────────────────────

/** Read the columns file. Returns the fields of the key and of the amounts, and the headings of both files. */
function readColumns(file, language) {
  let mapping;
  try { mapping = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    throw new InputError([e.code ? `the columns file cannot be opened (${e.code})` : 'the columns file is not valid JSON']);
  }
  const problems = [];
  const part = (name) => {
    const columns = mapping?.[name];
    if (!columns || typeof columns !== 'object' || Array.isArray(columns) || Object.keys(columns).length === 0) {
      problems.push(`columns file: "${name}" must name at least one column`);
      return {};
    }
    return columns;
  };
  const key = part('key'), compare = part('compare');
  const words = JSON.parse(fs.readFileSync(path.join(app, 'public/locales', language, 'dailySales.json'), 'utf8')).columns;
  const inApp = {};
  for (const [field, heading] of [...Object.entries(key), ...Object.entries(compare)]) {
    if (typeof heading !== 'string' || heading.trim() === '') problems.push(`columns file: "${field}" needs the heading of the checked file`);
    if (field.startsWith('extra:') && field.length > 6) inApp[field] = field.slice(6).trim();
    else if (DAILY_SALES_COLUMNS.includes(field)) inApp[field] = words[field];
    else problems.push(`columns file: "${field}" is not a column of the daily sales file (${DAILY_SALES_COLUMNS.join(', ')}, or extra:<name>)`);
  }
  for (const field of Object.keys(compare)) if (Object.hasOwn(key, field)) problems.push(`columns file: "${field}" is a key column and a compared column`);
  if (problems.length > 0) throw new InputError(problems);
  const inChecked = Object.fromEntries(Object.entries({ ...key, ...compare }).map(([field, heading]) => [field, heading.trim()]));
  return { key: Object.keys(key), compare: Object.keys(compare), inApp, inChecked };
}

// ── the command ───────────────────────────────────────────────────────────────────────────────────────

const HEADING = ['Line', 'Field', 'App', 'Checked', 'Difference', 'Reason'];

function table(rows) {
  // eslint-disable-next-line no-control-regex -- a cell must not move the cursor or start a new line
  const clean = [HEADING, ...rows].map((r) => r.map((c) => c.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')));
  const widths = HEADING.map((_, i) => Math.max(...clean.map((r) => r[i].length)));
  return clean.map((r) => r.map((c, i) => (i >= 2 && i <= 4 ? c.padStart(widths[i]) : c.padEnd(widths[i]))).join('  ').trimEnd()).join('\n');
}

function readOptions(argv) {
  const text = { type: 'string' };
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        app: text, checked: text, columns: text, reasons: text, out: text, language: { type: 'string', default: 'en' },
        'app-numbers': text, 'checked-numbers': text, 'no-amount': { type: 'string', multiple: true, default: [] },
        'checked-sheet': text, 'checked-heading-row': { type: 'string', default: '1' }, 'checked-separator': { type: 'string', default: ',' },
      },
    }));
  } catch (e) { throw new InputError([e.message]); }
  const problems = ['app', 'checked', 'columns', 'out'].filter((o) => !values[o]).map((o) => `--${o} is needed`);
  if (!LANGUAGES.includes(values.language)) problems.push(`--language is one of ${LANGUAGES.join(', ')}`);
  for (const o of ['app-numbers', 'checked-numbers']) {
    if (values[o] !== undefined && !NUMBER_FORMS.includes(values[o])) problems.push(`--${o} is one of ${NUMBER_FORMS.join(', ')}`);
  }
  if (!/^[1-9]\d{0,5}$/.test(values['checked-heading-row'])) problems.push('--checked-heading-row is a row number');
  if (values['checked-separator'].length !== 1 || /["\r\n]/.test(values['checked-separator'])) problems.push('--checked-separator is one character');
  const real = (file) => { try { return fs.realpathSync(file); } catch { return path.resolve(file); } };
  const sameFile = (a, b) => {
    if (real(a) === real(b)) return true;
    try { const x = fs.statSync(a), y = fs.statSync(b); return x.dev === y.dev && x.ino === y.ino; } catch { return false; }
  };
  if (values.out && ['app', 'checked', 'columns', 'reasons'].some((o) => values[o] && sameFile(values[o], values.out))) {
    problems.push('--out names an input file: choose another name');
  }
  if (problems.length > 0) throw new InputError(problems);
  return values;
}

export async function main(argv, { out = console.log, err = console.error } = {}) {
  try {
    const o = readOptions(argv);
    const columns = readColumns(o.columns, o.language);
    const appRows = await readRows('app file', o.app, columns.inApp);
    const checkedRows = await readRows('checked file', o.checked, columns.inChecked,
      { separator: o['checked-separator'], sheet: o['checked-sheet'], headingRow: Number(o['checked-heading-row']) });
    const reasonRows = o.reasons ? await readRows('reasons file', o.reasons, { line: 'Line', field: 'Field', reason: 'Reason' }) : [];
    const unreadable = reasonRows.flatMap(({ row, values }) => Object.entries(values).filter(([, v]) => typeof v === 'object').map(([c, v]) => `reasons file, row ${row}: ${c} ${v.problem}`));
    if (unreadable.length > 0) throw new InputError(unreadable);
    const reasons = reasonRows.map(({ row, values }) => ({ row, ...Object.fromEntries(Object.entries(values).map(([c, v]) => [c, String(v).trim()])) }));

    const { differences, lines } = compareRows(appRows, checkedRows, columns.key, columns.compare,
      { numbers: { app: o['app-numbers'], checked: o['checked-numbers'] }, noAmount: o['no-amount'].map((s) => s.trim()) });
    const { explained, unused, withoutReason } = explain(differences, reasons);

    const body = explained.map((d) => [d.line, d.field, d.app, d.checked, d.difference, d.reason]);
    try { fs.writeFileSync(o.out, toCsv({ header: HEADING, body })); } catch (e) { throw new InputError([`--out cannot be written (${e.code})`]); }
    if (body.length > 0) out(`${table(body)}\n`);
    for (const u of unused) out(`Unused reason, row ${u.row}: ${u.line}, ${u.field}: ${u.reason}`);
    out(`${lines.app} lines in the app file, ${lines.checked} lines in the checked file, ${differences.length} differences, ${withoutReason} without a reason.`);
    return withoutReason > 0 ? 1 : 0;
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

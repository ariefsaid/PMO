/**
 * compare-daily-sales.test.mjs: the comparison of a report export with a hand-checked file (#3954).
 * Every name and amount here is made up. Two organisations with different headings, languages, number forms and file
 * types go through the same code, so nothing in the tool can depend on one of them.
 *
 * Run: node --test scripts/compare-daily-sales.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { compareRows, explain } from './lib/compare-rows.mjs';
import { DAILY_SALES_COLUMNS, main } from './compare-daily-sales.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ExcelJS = createRequire(path.join(here, '..', 'pmo-portal', 'package.json'))('exceljs');

// ── the two made-up organisations ─────────────────────────────────────────────────────────────────────

/** Organisation A: an English export, a hand-checked workbook with typed cells. */
const ORG_A = {
  language: 'en',
  heading: ['Date', 'Contract item', 'Stage', 'Work order', 'Quantity', 'Unit', 'Rate', 'Revenue', 'Currency', 'Status'],
  lines: [
    ['2026-10-01', 'Alpha bracket', '', 'WO-1 · North yard', 10, 'pcs', 1250.5, 12505, 'USD', 'Validated'],
    ['2026-10-01', 'Beta plate', '', 'WO-1 · North yard', 2.5, 'm2', 400, 1000, 'USD', 'Validated'],
    ['2026-10-02', 'Alpha bracket', '', 'WO-2 · South yard', 4, 'pcs', 1250.5, 5002, 'USD', 'Not checked'],
  ],
  mapping: {
    key: { date: 'Day', workOrder: 'Job', item: 'Work' },
    compare: { quantity: 'Count', rate: 'Price', revenue: 'Total' },
  },
  checkedHeading: ['Job', 'Day', 'Work', 'Count', 'Price', 'Total', 'Initials'],
  checkedLine: ([date, item, , job, quantity, , rate, revenue]) => [job, date, item, quantity, rate, revenue, 'xx'],
  args: [],
};

/** Organisation B: an Indonesian export with a column of its own in the key, and a hand-checked CSV with decimal commas. */
const indonesian = (n) => {
  const [whole, fraction] = String(n).split('.');
  return whole.replace(/\B(?=(\d{3})+$)/g, '.') + (fraction ? `,${fraction}` : '');
};
const ORG_B = {
  language: 'id',
  heading: ['Tanggal', 'Item kontrak', 'Perintah kerja', 'Jumlah', 'Satuan', 'Pendapatan', 'Currency', 'Blok', 'Status'],
  lines: [
    ['2026-11-03', 'Gamma seam', 'SPK 7', 1234.5, 'm', 9876543.25, 'IDR', 'B-1', 'Tervalidasi'],
    ['2026-11-03', 'Gamma seam', 'SPK 7', 20, 'm', 160000, 'IDR', 'B-2', 'Tervalidasi'],
    ['2026-11-04', 'Delta coat', 'SPK 8', 3, 'm2', 45000, 'IDR', 'B-1', 'Belum dicek'],
  ],
  mapping: {
    key: { date: 'Tgl', item: 'Uraian', 'extra:Blok': 'Petak' },
    compare: { quantity: 'Volume', revenue: 'Nilai' },
  },
  checkedHeading: ['Tgl', 'Petak', 'Uraian', 'Volume', 'Nilai'],
  checkedLine: ([date, item, , quantity, , revenue, , block]) => [date, block, item, indonesian(quantity), indonesian(revenue)],
  args: ['--checked-numbers', 'comma', '--checked-separator', ';'],
};

const quantityAt = (org) => org.heading.findIndex((h) => h === 'Quantity' || h === 'Jumlah');
const revenueAt = (org) => org.heading.findIndex((h) => h === 'Revenue' || h === 'Pendapatan');
const changed = (lines, at, column, value) => lines.map((line, i) => (i === at ? line.map((v, j) => (j === column ? value : v)) : line));

// ── files ─────────────────────────────────────────────────────────────────────────────────────────────

const quote = (v, separator) => (/["\r\n]/.test(String(v)) || String(v).includes(separator) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
const csv = (rows, separator = ',') => rows.map((r) => r.map((v) => quote(v, separator)).join(separator)).join('\r\n') + '\r\n';

/** A workbook as the app writes it: numbers as numbers, work dates as real date cells. */
async function workbook(file, rows, { sheets = ['Daily sales'], edit } = {}) {
  const wb = new ExcelJS.Workbook();
  for (const name of sheets) {
    const ws = wb.addWorksheet(name);
    for (const r of rows) {
      const row = ws.addRow(r);
      r.forEach((v, i) => {
        if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
        row.getCell(i + 1).value = Date.parse(v) / 86_400_000 + 25_569;
        row.getCell(i + 1).numFmt = 'yyyy-mm-dd';
      });
    }
    edit?.(ws);
  }
  await wb.xlsx.writeFile(file);
}

/** Write the files of one comparison, run the tool, and give back what it printed, wrote and answered. */
async function run(t, org, { app = org.lines, checked = org.lines, appRows, checkedRows, reasons, args = [], checkedXlsx, mapping = org.mapping, edit, sheets } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compare-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const at = (name) => path.join(dir, name);
  await workbook(at('app.xlsx'), appRows ?? [org.heading, ...app]);
  const rows = checkedRows ?? [org.checkedHeading, ...checked.map(org.checkedLine)];
  const typed = checkedXlsx ?? org === ORG_A;
  const checkedFile = at(typed ? 'checked.xlsx' : 'checked.csv');
  if (typed) await workbook(checkedFile, rows, { edit, sheets });
  else fs.writeFileSync(checkedFile, csv(rows, org === ORG_B ? ';' : ','));
  fs.writeFileSync(at('columns.json'), typeof mapping === 'string' ? mapping : JSON.stringify(mapping));
  if (reasons) fs.writeFileSync(at('reasons.csv'), typeof reasons === 'string' ? reasons : csv([['Line', 'Field', 'Reason'], ...reasons]));
  const out = [], err = [];
  const code = await main([
    '--app', at('app.xlsx'), '--checked', checkedFile, '--columns', at('columns.json'), '--out', at('list.csv'),
    '--language', org.language, ...org.args, ...(reasons ? ['--reasons', at('reasons.csv')] : []), ...args,
  ], { out: (s) => out.push(s), err: (s) => err.push(s) });
  return {
    code, out: out.join('\n'), err: err.join('\n'), at,
    list: fs.existsSync(at('list.csv')) ? fs.readFileSync(at('list.csv'), 'utf8').replace(/^\uFEFF/, '').trimEnd().split('\r\n').slice(1) : null,
  };
}

const A1 = '2026-10-01 | WO-1 · North yard | Alpha bracket';
const B2 = '2026-11-03 | Gamma seam | B-2';

// ── the same code for both organisations ──────────────────────────────────────────────────────────────

for (const [name, org] of [['organisation A', ORG_A], ['organisation B', ORG_B]]) {
  test(`${name}: a clean pair gives an empty list and exit code 0`, async (t) => {
    const r = await run(t, org);
    assert.equal(r.err, '');
    assert.equal(r.code, 0);
    assert.deepEqual(r.list, []);
    assert.match(r.out, /3 lines in the app file, 3 lines in the checked file, 0 differences/);
  });

  test(`${name}: a missing line and an extra line are differences with their amounts`, async (t) => {
    const r = await run(t, org, { checked: org.lines.slice(1) });
    assert.equal(r.code, 1);
    assert.equal(r.list.length, Object.keys(org.mapping.compare).length);
    assert.ok(r.list.every((row) => row.includes(',no line,') && row.endsWith(',no reason')), r.list.join('\n'));
    const quantity = String(org.lines[0][quantityAt(org)]);
    assert.ok(r.list.some((row) => row.endsWith(`,quantity,${quantity},no line,${quantity},no reason`)), r.list.join('\n'));

    const extra = await run(t, org, { app: org.lines.slice(1) });
    assert.equal(extra.code, 1);
    assert.ok(extra.list.some((row) => row.endsWith(`,quantity,no line,${quantity},-${quantity},no reason`)), extra.list.join('\n'));
  });

  test(`${name}: a duplicate key is refused with both row numbers`, async (t) => {
    const r = await run(t, org, { checked: [...org.lines, org.lines[0]] });
    assert.equal(r.code, 2);
    assert.match(r.err, /checked file, row 5: .*also on row 2/);
    assert.equal(r.list, null, 'bad input writes no list');
  });

  test(`${name}: an amount that is not a number is refused with its row number`, async (t) => {
    for (const bad of ['about ten', '', '12..5', '1e3', '(10)']) {
      const r = await run(t, org, { app: changed(org.lines, 1, quantityAt(org), bad) });
      assert.equal(r.code, 2, `"${bad}"`);
      assert.match(r.err, /app file, row 3: quantity/);
      assert.equal(r.list, null);
    }
  });
}

test('a planted quantity difference names the line, the field, both amounts and the difference', async (t) => {
  const r = await run(t, ORG_A, { checked: changed(ORG_A.lines, 0, quantityAt(ORG_A), 9.75) });
  assert.equal(r.code, 1);
  assert.deepEqual(r.list, [`${A1},quantity,10,9.75,0.25,no reason`]);
  assert.match(r.out, /Alpha bracket.*quantity.*10.*9\.75.*0\.25.*no reason/);
});

test('a planted price difference is found in the other organisation, with decimal commas', async (t) => {
  const r = await run(t, ORG_B, { checked: changed(ORG_B.lines, 1, revenueAt(ORG_B), 160000.5) });
  assert.equal(r.code, 1);
  assert.deepEqual(r.list, [`${B2},revenue,160000,160000.5,-0.5,no reason`]);
});

test('a planted price difference is found in the rate column too', async (t) => {
  const r = await run(t, ORG_A, { checked: changed(ORG_A.lines, 2, 6, 1250.49) });
  assert.deepEqual(r.list, ['2026-10-02 | WO-2 · South yard | Alpha bracket,rate,1250.5,1250.49,0.01,no reason']);
});

// ── reasons ───────────────────────────────────────────────────────────────────────────────────────────

test('exit code 0 needs a reason for every difference, and an unused reason is reported', async (t) => {
  const checked = changed(changed(ORG_A.lines, 0, 4, 9), 0, 7, 11254.5);
  const one = await run(t, ORG_A, { checked, reasons: [[A1, 'quantity', 'Counted again, one was scrap']] });
  assert.equal(one.code, 1);
  assert.deepEqual(one.list.map((row) => row.split(',').at(-1)), [' one was scrap"', 'no reason']);

  const all = await run(t, ORG_A, { checked, reasons: [[A1, 'quantity', 'Scrap'], [A1, 'revenue', 'Scrap'], [A1, 'rate', 'Old note']] });
  assert.equal(all.code, 0);
  assert.match(all.out, /Unused reason, row 4: .*Alpha bracket, rate: Old note/);
});

test('a blank reason and the words "no reason" explain nothing', async (t) => {
  const checked = changed(ORG_A.lines, 0, 4, 9);
  for (const words of ['', '  ', 'no reason', 'No Reason']) {
    const r = await run(t, ORG_A, { checked, reasons: [[A1, 'quantity', words]] });
    assert.equal(r.code, 1, `"${words}"`);
    assert.match(r.list[0], /,no reason$/);
  }
});

test('the list itself, with its reasons filled in, is a reasons file', async (t) => {
  const checked = changed(ORG_A.lines, 0, 4, 9);
  const first = await run(t, ORG_A, { checked });
  const filled = fs.readFileSync(first.at('list.csv'), 'utf8').replace('no reason', 'Scrap');
  const second = await run(t, ORG_A, { checked, reasons: filled });
  assert.equal(second.err, '');
  assert.equal(second.code, 0);
});

test('two reasons for one difference, and a reasons file without its headings, are refused', async (t) => {
  const twice = await run(t, ORG_A, { reasons: [[A1, 'quantity', 'a'], [A1, 'quantity', 'b']] });
  assert.equal(twice.code, 2);
  assert.match(twice.err, /reasons file, row 3: .*also on row 2/);
  const bare = await run(t, ORG_A, { reasons: 'x,y\r\n1,2\r\n' });
  assert.equal(bare.code, 2);
  assert.match(bare.err, /reasons file, row 1: there is no column "Line"/);
});

// ── number forms ──────────────────────────────────────────────────────────────────────────────────────

const pair = (app, checked, options) => compareRows([{ row: 2, values: { id: 'x', n: app } }], [{ row: 2, values: { id: 'x', n: checked } }], ['id'], ['n'], options);
const refused = (fn) => { try { fn(); } catch (e) { return e.problems.join('\n'); } return assert.fail('not refused'); };

test('1,234.50 and 1.234,50 are read only in the form that is named', () => {
  assert.deepEqual(pair('1,234.50', '1.234,50', { numbers: { app: 'dot', checked: 'comma' } }).differences, []);
  assert.equal(pair('1.234', '1.234', { numbers: { app: 'dot', checked: 'comma' } }).differences[0].difference, '-1232.766');
  assert.match(refused(() => pair('1,234.50', '5')), /app file, row 2: n "1,234\.50" .*dot or comma/);
  assert.match(refused(() => pair('5', '1.234')), /checked file, row 2: n "1\.234"/);
  for (const [form, text] of [['dot', '1.234,50'], ['comma', '1,234.50'], ['dot', '1,23'], ['dot', '0,123'], ['comma', '12.5'], ['dot', '12,34.5']]) {
    assert.match(refused(() => pair(text, '5', { numbers: { app: form } })), /is not a number/, `${form} ${text}`);
  }
});

test('amounts are compared exactly, without floating point drift', () => {
  const dot = { numbers: { app: 'dot', checked: 'dot' } };
  assert.equal(pair('0.3', '0.1', dot).differences[0].difference, '0.2');
  assert.equal(pair('90071992547409930.01', '90071992547409930.02', dot).differences[0].difference, '-0.01');
  assert.deepEqual(pair('12.50', '12.5', dot).differences, []);
  assert.deepEqual(pair('-0', '0').differences, []);
  // A formula cell holds 0.30000000000000004 and 1234567890.1200001. A spreadsheet program keeps 15 digits and shows 0.3.
  assert.deepEqual(pair(0.1 + 0.2, 0.3).differences, []);
  assert.deepEqual(pair(1234567890.1200001, 1234567890.12).differences, []);
  assert.equal(pair(12345678901234.56, 12345678901234.6).differences[0].difference, '-0.04', 'a cent is never rounded away');
  assert.equal(pair(9007199254740991, 9007199254740990).differences[0].difference, '1');
  assert.equal(pair(1e-7, 0).differences[0].difference, '0.0000001');
  assert.match(refused(() => pair(Number.NaN, 1)), /is not a number/);
});

test('a text stands for "no amount" only when it is named, and then it is never read as zero', async (t) => {
  const app = changed(ORG_A.lines, 0, 6, 'No rate');
  const bare = await run(t, ORG_A, { app });
  assert.equal(bare.code, 2);
  assert.match(bare.err, /app file, row 2: rate "No rate" is not a number/);
  const named = await run(t, ORG_A, { app, args: ['--no-amount', 'No rate'] });
  assert.equal(named.code, 1);
  assert.deepEqual(named.list, [`${A1},rate,No rate,1250.5,,no reason`]);
  const zero = await run(t, ORG_A, { app, checked: changed(ORG_A.lines, 0, 6, 0), args: ['--no-amount', 'No rate'] });
  assert.equal(zero.list.length, 1);
  const both = await run(t, ORG_A, { app, checked: changed(ORG_A.lines, 0, 6, ''), args: ['--no-amount', 'No rate', '--no-amount', ''] });
  assert.equal(both.code, 0);
});

// ── the comparison alone ──────────────────────────────────────────────────────────────────────────────

test('the comparison knows no report: other rows, other keys, other columns', () => {
  const app = [{ row: 9, values: { asset: 'Crane 1', month: '2026-10', hours: 7, cost: 70 } }];
  const checked = [{ row: 4, values: { asset: 'Crane 1', month: '2026-10', hours: 8, cost: 70 } }];
  const { differences } = compareRows(app, checked, ['month', 'asset'], ['hours', 'cost']);
  assert.deepEqual(differences, [{ line: '2026-10 | Crane 1', field: 'hours', app: '7', checked: '8', difference: '-1' }]);
  assert.equal(explain(differences, [{ row: 2, line: '2026-10 | Crane 1', field: 'hours', reason: 'Meter' }]).withoutReason, 0);
});

test('lines with different keys never share a name', () => {
  const rows = [{ row: 2, values: { a: 'x | y', b: 'z', n: 1 } }, { row: 3, values: { a: 'x', b: 'y | z', n: 1 } }];
  const { differences } = compareRows(rows, [], ['a', 'b'], ['n']);
  assert.equal(new Set(differences.map((d) => d.line)).size, 2);
});

test('a column that a row does not have, and a key without any text, are refused with the row number', () => {
  const problems = refused(() => compareRows([{ row: 6, values: { id: 'x' } }, { row: 7, values: { id: ' ', n: 1 } }], [], ['id'], ['n']));
  assert.match(problems, /app file, row 6: there is no column "n"/);
  assert.match(problems, /app file, row 7: every key column is empty/);
});

// ── files ─────────────────────────────────────────────────────────────────────────────────────────────

test('a missing column and a column that is there twice are refused', async (t) => {
  const missing = await run(t, ORG_A, { mapping: { ...ORG_A.mapping, compare: { quantity: 'Amount' } } });
  assert.equal(missing.code, 2);
  assert.match(missing.err, /checked file, row 1: there is no column "Amount"/);
  const twice = await run(t, ORG_A, { appRows: [[...ORG_A.heading, 'Quantity'], ...ORG_A.lines.map((l) => [...l, 1])] });
  assert.equal(twice.code, 2);
  assert.match(twice.err, /app file, row 1: the column "Quantity" is there 2 times/);
  const language = await run(t, ORG_A, { args: ['--language', 'id'] });
  assert.equal(language.code, 2);
  assert.match(language.err, /app file, row 1: there is no column "Tanggal"/);
});

test('a wrong mapping is refused', async (t) => {
  for (const [mapping, words] of [
    ['{', /columns file is not valid JSON/],
    [{ key: {}, compare: { quantity: 'Count' } }, /"key" must name at least one column/],
    [{ key: { date: 'Day' }, compare: { date: 'Day' } }, /"date" is a key column and a compared column/],
    [{ key: { day: 'Day' }, compare: { quantity: 'Count' } }, /"day" is not a column of the daily sales file/],
    [{ key: { date: 'Day' }, compare: { quantity: 3 } }, /"quantity" needs the heading/],
  ]) {
    const r = await run(t, ORG_A, { mapping });
    assert.equal(r.code, 2);
    assert.match(r.err, words);
  }
});

test('a CSV row with too many or too few cells is refused: a decimal comma without quotes moves every cell', async (t) => {
  const r = await run(t, ORG_A, { checkedXlsx: false, args: ['--checked-numbers', 'comma'], checkedRows: [ORG_A.checkedHeading, ['a', 'b', 'c', '1', '2', '3', '4', '5'], ['a', 'b']] });
  assert.equal(r.code, 2);
  assert.match(r.err, /checked file, row 2: 8 cells, and the heading has 7/);
  assert.match(r.err, /checked file, row 3: 2 cells, and the heading has 7/);
});

test('blank rows are passed over and do not move the row numbers', async (t) => {
  const rows = ORG_A.lines.map(ORG_A.checkedLine);
  const r = await run(t, ORG_A, { checkedRows: [ORG_A.checkedHeading, rows[0], [], rows[1], ['', '', 'Beta', 'x', 1, 1, '']] });
  assert.match(r.err, /checked file, row 5: quantity "x"/);
});

test('a workbook formula gives its saved result, and one without a result, an error and a merged cell are refused', async (t) => {
  const formula = (value) => (ws) => { ws.getCell('D2').value = value; };
  const ok = await run(t, ORG_A, { edit: formula({ formula: '4+6', result: 10 }) });
  assert.equal(ok.err, '');
  assert.equal(ok.code, 0);
  const zero = await run(t, ORG_A, { app: changed(ORG_A.lines, 0, 4, 0), edit: formula({ formula: '1-1', result: 0 }) });
  assert.equal(zero.err, '');
  assert.equal(zero.code, 0);
  for (const [value, words] of [[{ formula: '4+6' }, /formula without a saved result/], [{ formula: '1/0', result: { error: '#DIV/0!' } }, /#DIV\/0!/], [{ error: '#REF!' }, /#REF!/]]) {
    const r = await run(t, ORG_A, { edit: formula(value) });
    assert.equal(r.code, 2);
    assert.match(r.err, words);
    assert.match(r.err, /checked file, row 2: quantity/);
  }
  const merged = await run(t, ORG_A, { edit: (ws) => ws.mergeCells('D2:D3') });
  assert.equal(merged.code, 2);
  assert.match(merged.err, /checked file, row 3: quantity .*merged cell/);
});

test('a workbook with several sheets needs the name of the sheet, and the heading can stand lower', async (t) => {
  const two = await run(t, ORG_A, { sheets: ['One', 'Two'] });
  assert.equal(two.code, 2);
  assert.match(two.err, /checked file has 2 sheets \(One, Two\): name one with --checked-sheet/);
  assert.equal((await run(t, ORG_A, { sheets: ['One', 'Two'], args: ['--checked-sheet', 'Two'] })).code, 0);
  const lower = { checkedRows: [['Made-up title'], [], ORG_A.checkedHeading, ...ORG_A.lines.map(ORG_A.checkedLine)] };
  assert.equal((await run(t, ORG_A, { ...lower, args: ['--checked-heading-row', '3'] })).code, 0);
  assert.equal((await run(t, ORG_A, lower)).code, 2);
});

test('a cell that starts like a formula is safe to open, and its reason is still found', async (t) => {
  const lines = ['=1+1', '+plus', '-minus', '@at'].map((item, i) => ['2026-10-05', item, '', 'WO-3', i + 1, 'pcs', 1, 1, 'USD', 'Validated']);
  const mapping = { key: { item: 'Work' }, compare: { quantity: 'Count' } };
  const r = await run(t, ORG_A, { app: lines, checked: [], mapping });
  assert.equal(r.code, 1);
  assert.deepEqual(r.list.map((row) => row.split(',')[0]), ["'=1+1", "'+plus", "'-minus", "'@at"]);
  const reasons = fs.readFileSync(r.at('list.csv'), 'utf8').replaceAll('no reason', '=Planned');
  const again = await run(t, ORG_A, { app: lines, checked: [], mapping, reasons });
  assert.equal(again.code, 0);
  assert.match(again.list[0], /,'=Planned$/);
});

test('bad options, an unreadable file and an output over an input are exit code 2', async (t) => {
  for (const args of [['--colour', 'red'], ['--checked-numbers', 'guess'], ['--language', 'fr'], ['--checked', '/nowhere/x.csv'], ['--checked', 'x.pdf'], ['--checked-heading-row', '0']]) {
    const r = await run(t, ORG_A, { args });
    assert.equal(r.code, 2, args.join(' '));
    assert.notEqual(r.err, '');
  }
  const r = await run(t, ORG_A, { reasons: [[A1, 'quantity', 'Keep me']] });
  const before = fs.readFileSync(r.at('reasons.csv'), 'utf8');
  const err = [];
  const code = await main(['--app', r.at('app.xlsx'), '--checked', r.at('checked.xlsx'), '--columns', r.at('columns.json'), '--reasons', r.at('reasons.csv'), '--out', r.at('reasons.csv')],
    { out: () => {}, err: (s) => err.push(s) });
  assert.equal(code, 2);
  assert.match(err.join('\n'), /--out names an input file/);
  assert.equal(fs.readFileSync(r.at('reasons.csv'), 'utf8'), before);
});

test('the columns the tool knows are the columns the app writes', () => {
  const source = fs.readFileSync(path.join(here, '../pmo-portal/pages/dailySales/dailySalesColumns.tsx'), 'utf8');
  const written = new Set([...source.matchAll(/key: '(\w+)', header: t\('columns\.(\w+)'\)/g)].map(([, key, word]) => { assert.equal(key, word); return key; }));
  for (const language of ['en', 'id']) {
    const words = JSON.parse(fs.readFileSync(path.join(here, `../pmo-portal/public/locales/${language}/dailySales.json`), 'utf8')).columns;
    for (const key of written) assert.ok(words[key], `${language} ${key}`);
  }
  assert.ok(written.size > 15);
  assert.deepEqual([...DAILY_SALES_COLUMNS].sort(), [...written].sort());
});

test('one reason cannot explain two apostrophe-related names', () => {
  const rows = (names) => names.map((name, i) => ({ row: i + 1, values: { name, amount: 1 } }));
  const { differences } = compareRows(rows(['=x', "'=x"]), [], ['name'], ['amount']);
  const result = explain(differences, [{ row: 2, line: "'=x", field: 'amount', reason: 'Checked' }]);
  assert.equal(result.withoutReason, 1);
});

test('output cannot be a hard link to an input', async (t) => {
  const r = await run(t, ORG_A);
  const input = r.at('columns.json');
  const before = fs.readFileSync(input, 'utf8');
  const output = r.at('hardlink.csv');
  fs.linkSync(input, output);
  const code = await main(['--app', r.at('app.xlsx'), '--checked', r.at('checked.xlsx'), '--columns', input, '--out', output], { out: () => {}, err: () => {} });
  assert.equal(code, 2);
  assert.equal(fs.readFileSync(input, 'utf8'), before);
});

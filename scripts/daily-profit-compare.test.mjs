/**
 * daily-profit-compare.test.mjs: the comparison of daily profit with hand-checked figures (REQ-46) and the list of settings (REQ-47).
 * Every name and amount here is made up. Two organisations with other headings, number forms and cost groups go through the same code.
 *
 * Run: node --test scripts/daily-profit-compare.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { main } from './daily-profit-compare.mjs';

const ExcelJS = createRequire(new URL('../pmo-portal/package.json', import.meta.url))('exceljs');
const KEYS = ['people_monthly', 'machines_monthly', 'people_day_hour', 'machines_day_hour', 'subcontractors', 'fuel', 'materials', 'expenses'];

const day = (date, revenue, groups = {}) => {
  const byGroup = Object.fromEntries(KEYS.map((key) => [key, { amount: groups[key] === undefined ? 0 : groups[key] }]));
  const sum = (keys) => keys.reduce((t, k) => (t === null || byGroup[k].amount === null ? null : t + byGroup[k].amount), 0);
  const fixed = sum(KEYS.slice(0, 2)), variable = sum(KEYS.slice(2));
  return { date, revenueValidated: revenue, fixed, variable, profit: revenue === null || fixed === null || variable === null ? null : revenue - fixed - variable, byGroup };
};
const PAGE = {
  groups: KEYS.map((key) => ({ key, name: null, mark: 'fixed' })),
  days: [day('2026-10-01', 5000000, { machines_monthly: 454545.45, fuel: 120000 }), day('2026-10-02', 4000000, { fuel: 80000.5 }), day('2026-10-03', null, { fuel: 7 })],
};
const COLUMNS = { date: 'Day', amounts: { revenue: 'Sales', fuel: 'Diesel', profit: 'Result' } };
const CHECKED = [['Day', 'Diesel', 'Sales', 'Result', 'Initials'], ['2026-10-01', 120000, 5000000, 4425454.55, 'xx'], ['2026-10-02', 80000.5, 4000000, 3919999.5, 'xx'], ['2026-10-03', 7, '', '', 'xx']];
const edited = (row, column, value) => CHECKED.map((r, i) => (i === row ? r.map((v, j) => (j === column ? value : v)) : r));

/** A workbook with real date cells, as a person keeps it. */
async function workbook(file, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('October');
  for (const r of rows) ws.addRow(r.map((v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : v)));
  await wb.xlsx.writeFile(file);
}
const csv = (rows, separator = ',') => rows.map((r) => r.join(separator)).join('\r\n') + '\r\n';

const BUILD = 'abc1234';
async function run(t, { page = PAGE, columns = COLUMNS, checked = CHECKED, checkedCsv, reasons, args = [] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'profit-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const at = (name) => path.join(dir, name);
  fs.writeFileSync(at('page.json'), typeof page === 'string' ? page : JSON.stringify(page));
  fs.writeFileSync(at('columns.json'), JSON.stringify(columns));
  const file = at(checkedCsv ? 'checked.csv' : 'checked.xlsx');
  if (checkedCsv) fs.writeFileSync(file, checkedCsv); else await workbook(file, checked);
  if (reasons) fs.writeFileSync(at('reasons.csv'), csv([['Line', 'Field', 'Reason'], ...reasons]));
  const out = [], err = [];
  const code = await main(['--page', at('page.json'), '--checked', file, '--columns', at('columns.json'), '--out', at('list.csv'), '--build', BUILD, ...(reasons ? ['--reasons', at('reasons.csv')] : []), ...args],
    { out: (s) => out.push(s), err: (s) => err.push(s) });
  return { code, out: out.join('\n'), err: err.join('\n'), list: fs.existsSync(at('list.csv')) ? fs.readFileSync(at('list.csv'), 'utf8').replace(/^\uFEFF/, '').trimEnd().split('\r\n').slice(1) : null };
}

test('equal figures give no difference, and a day without a profit equals an empty cell', async (t) => {
  const r = await run(t);
  assert.equal(r.err, '');
  assert.equal(r.code, 0);
  assert.deepEqual(r.list, []);
  assert.match(r.out, /3 lines in the app file, 3 lines in the checked file, 0 differences/);
});

test('the figures without a column are named, so nobody takes them for equal', async (t) => {
  assert.match((await run(t)).out, /Not compared, .*: fixed, variable, people_monthly, machines_monthly, people_day_hour, machines_day_hour, subcontractors, materials, expenses\./);
});

test('REQ-46 each difference names its day, its cost group and its amount, to the cent', async (t) => {
  const r = await run(t, { checked: edited(2, 1, 80000.25) });
  assert.equal(r.code, 1);
  assert.deepEqual(r.list, ['2026-10-02,extra:fuel,80000.5,80000.25,0.25,no reason']);
});

test('REQ-46 a difference with a reason passes, and the known reasons are printed but never filled in', async (t) => {
  const checked = edited(2, 1, 0);
  const without = await run(t, { checked });
  assert.equal(without.code, 1);
  assert.match(without.out, /Known reasons.*\n {2}The checked file counts the day of payment\./);
  assert.ok(without.list[0].endsWith(',no reason'));
  const reason = 'The checked file counts the day of payment. PMO counts the day of use.';
  const r = await run(t, { checked, reasons: [['2026-10-02', 'extra:fuel', reason]] });
  assert.equal(r.code, 0);
  assert.ok(r.list[0].endsWith(reason));
  assert.doesNotMatch(r.out, /Known reasons/);
});

test('an amount that is not known is a difference from 0', async (t) => {
  const r = await run(t, { checked: edited(3, 3, 0) });
  assert.equal(r.code, 1);
  assert.deepEqual(r.list, ['2026-10-03,extra:profit,no amount,0,,no reason']);
});

test('a day that is only on one side is a difference', async (t) => {
  const r = await run(t, { checked: CHECKED.slice(0, 3) });
  assert.equal(r.code, 1);
  assert.ok(r.list.includes('2026-10-03,extra:fuel,7,no line,7,no reason'), r.list.join('\n'));
});

test('REQ-47 a second organisation with other headings, decimal commas and a CSV goes through the same code', async (t) => {
  const columns = { date: 'Tgl', amounts: { machines_monthly: 'Alat', fuel: 'Solar' } };
  const checkedCsv = csv([['Tgl', 'Alat', 'Solar'], ['2026-10-01', '454.545,45', '120.000'], ['2026-10-02', '0', '80.000,50'], ['2026-10-03', '0', '8']], ';');
  const r = await run(t, { columns, checkedCsv, args: ['--checked-numbers', 'comma', '--checked-separator', ';'] });
  assert.equal(r.err, '');
  assert.deepEqual(r.list, ['2026-10-03,extra:fuel,7,8,-1,no reason']);
});

test('input that cannot be used gives exit code 2 and no list', async (t) => {
  for (const [options, message] of [
    [{ page: 'no json' }, /page file is not valid JSON/], [{ page: { days: [] } }, /not an answer of daily_profit_page/], [{ page: { ...PAGE, days: [] } }, /not an answer of daily_profit_page/],
    [{ columns: { date: 'Day', amounts: { diesel: 'Diesel' } } }, /"diesel" is not a figure of daily profit/], [{ columns: { amounts: { fuel: 'Diesel' } } }, /"date" needs the heading/],
    [{ columns: { date: 'Day' } }, /at least one figure/], [{ checked: edited(0, 1, 'Petrol') }, /there is no column "Diesel"/], [{ args: ['--language', 'id'] }, /belong to the daily sales tool/],
  ]) {
    const r = await run(t, options);
    assert.equal(r.code, 2, String(message));
    assert.match(r.err, message);
    assert.equal(r.list, null);
  }
  const err = [];
  assert.equal(await main([], { out: () => {}, err: (s) => err.push(s) }), 2);
  assert.deepEqual(err, ['--page is needed', '--columns is needed']);
});

test('REQ-47 the settings of two organisations differ only in the lines that differ', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'profit-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'settings.json');
  const print = async (settings) => {
    fs.writeFileSync(file, JSON.stringify(settings));
    const out = [], err = [];
    const code = await main(['--settings', file, '--build', BUILD], { out: (s) => out.push(s), err: (s) => err.push(s) });
    return { code, lines: out.join('\n').split('\n'), err: err.join('\n') };
  };
  const one = {
    setup: { settings: { fuelMethod: 'stock', fuelItemIds: ['b', 'a'], erpOnlyAccounts: [] }, groups: PAGE.groups, fuelPrices: [] },
    organization: { default_currency: 'IDR', equipment_working_hours: 8 }, weekdays: null, nonWorkingDates: [],
  };
  const two = {
    setup: { settings: { fuelMethod: 'price', fuelItemIds: ['a', 'b'], erpOnlyAccounts: [] }, groups: PAGE.groups.map((g) => (g.key === 'fuel' ? { ...g, name: 'Diesel', mark: 'variable' } : g)), fuelPrices: [{ startsOn: '2026-10-01', pricePerLitre: 6800.5, currency: 'IDR' }] },
    organization: { default_currency: 'IDR', equipment_working_hours: 8 }, weekdays: [1, 2, 3, 4, 5, 6], nonWorkingDates: [{ work_date: '2026-10-28', label: null }],
  };
  const a = await print(one), b = await print(two);
  assert.equal(a.code + b.code, 0);
  assert.deepEqual(a.lines.filter((l) => !b.lines.includes(l)), ['cost group | fuel | fixed, name of the app', 'fuel price | (none)', 'non-working date | (none)', 'setting | fuel method | stock', 'setting | working weekdays, 1 is Monday | 1, 2, 3, 4, 5']);
  assert.deepEqual(b.lines.filter((l) => !a.lines.includes(l)), ['cost group | fuel | variable, "Diesel"', 'fuel price | 2026-10-01 | 6800.5 IDR', 'non-working date | 2026-10-28 | (no label)', 'setting | fuel method | price', 'setting | working weekdays, 1 is Monday | 1, 2, 3, 4, 5, 6']);
  const bad = await print({ setup: {} });
  assert.equal(bad.code, 2);
  assert.match(bad.err, /does not have the form/);
});

test('the run names its build, and two runs of different builds do not count together', async (t) => {
  assert.match((await run(t)).out, /^Build: abc1234$/m);
  assert.match((await run(t, { args: ['--same-build-as', 'abc12345'] })).out, /^Build: abc1234, the same as the first run$/m);
  const other = await run(t, { args: ['--same-build-as', 'def5678'] });
  assert.equal(other.code, 2);
  assert.match(other.err, /the builds differ/);
  const err = [];
  assert.equal(await main(['--settings', 'none.json'], { out: () => {}, err: (s) => err.push(s) }), 2);
  assert.match(err.join('\n'), /--build is needed/);
});

test('each finished comparison says that the customer has not accepted the reasons', async (t) => {
  assert.match((await run(t)).out, /Acceptance of the reasons by the customer: open/);
});

// The timed run of payment requests: the seed, the screens of the load mix, the route lists and the one command.
// It reads the text of the files and the exported functions. It runs no SQL and needs no database.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { namedFirst, ROLES, seedVars, shellCalls, screenRows, weekWindow } from './perf/load-mix.mjs';
import { seedId } from './perf/load-run.mjs';

const read = (name) => fs.readFileSync(new URL(name, import.meta.url), 'utf8');
const json = (name) => JSON.parse(read(name));
const seed = () => read('./perf/payment-requests-seed.sql').replace(/^\s*--.*$/gmu, '');
const REQUEST_ROLES = ['site', 'pm', 'fin', 'exec'];
const NEW_SCREENS = [...REQUEST_ROLES.flatMap((r) => [`${r}-payment-requests`, `${r}-payment-request`]), 'fin-payment-lists', 'fin-payment-list', 'fin-purchase', 'exec-payment-lists', 'exec-payment-list', 'exec-payables', 'pm-purchase'];

test('the seed checks its own counts before it commits', () => {
  const sql = seed();
  const check = sql.slice(sql.indexOf('do $check$'));
  assert.ok(sql.indexOf('do $check$') > 0 && sql.indexOf('do $check$') < sql.lastIndexOf('commit;'));
  assert.match(check, /<> 20000/u);
  assert.match(check, /<> 300\b/u);
  assert.match(check, /<> 200\b/u);
  assert.match(sql, /payment_requests_enabled = true/u);
});

test('the seed asks the real functions who holds a step and who reads a request', () => {
  const sql = seed();
  for (const name of ['payment_request_step_holders', 'payment_request_step_team', 'payment_request_step_facts', 'payment_request_refresh_readers']) assert.ok(sql.includes(`public.${name}(`), name);
});

test('the mix opens the payment screens and keeps the share of every role', () => {
  const shares = Object.fromEntries(Object.entries(ROLES).map(([role, r]) => [role, r.share]));
  assert.deepEqual(shares, { field_user: 0.44, foreman: 0.30, site_supervisor: 0.09, storekeeper: 0.04, project_manager: 0.06, finance_officer: 0.04, executive: 0.02, administrator: 0.01 });
  const named = Object.values(ROLES).flatMap((r) => Object.keys(r.screens));
  for (const key of [...NEW_SCREENS, 'fin-payables']) assert.ok(named.includes(key), key);
});

test('each payment screen of the fixture asks for the record of the account that plays it', () => {
  const fixture = json('./perf/load-mix-routes.json');
  const calls = (key) => fixture[key].calls.map((c) => `${c.path} ${c.body ?? ''}`).join('\n');
  for (const r of REQUEST_ROLES) {
    assert.match(calls(`${r}-payment-requests`), /rpc\/payment_requests_list/u, r);
    assert.match(calls(`${r}-payment-request`), /rpc\/payment_request_detail .*\{paymentRequestId\}/u, r);
  }
  for (const key of ['fin-payment-list', 'exec-payment-list']) assert.match(calls(key), /rpc\/payment_list_detail .*\{paymentListId\}/u, key);
  for (const key of ['fin-payment-lists', 'exec-payment-lists']) assert.match(calls(key), /rpc\/payment_list_index/u, key);
  for (const key of ['fin-payables', 'exec-payables']) assert.match(calls(key), /rpc\/payment_request_fast_track_bills/u, key);
  for (const key of ['fin-purchase', 'pm-purchase']) assert.match(calls(key), /\{procurementId\}/u, key);
  // A read of another person's record would answer fast with a refusal, or be the same row for everyone.
  for (const key of NEW_SCREENS) for (const id of [1, 285].flatMap((n) => [seedId(`lf-pl-${n}`), seedId(`lf-pp-${n}`)])) assert.ok(!calls(key).includes(id), key);
});

test('seedVars names a list, a purchase and a request that the seed writes', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => seedVars('finance_officer', n).paymentListId), [285, 290, 295, 300, 285].map((l) => seedId(`lf-pl-${l}`)));
  assert.equal(seedVars('project_manager', 7).procurementId, seedId('lf-pp-7'));
  assert.equal(seedVars('site_supervisor', 45).paymentRequestId, seedId('lf-pr-45'));
  const sql = seed();
  for (const name of ['lf-pl-', 'lf-pp-', 'lf-pr-']) assert.ok(sql.includes(`md5('${name}' ||`), name);
});

test('weekWindow gives the Monday four weeks before this week', () => {
  assert.deepEqual(['2026-12-28', '2027-01-02', '2027-01-03', '2027-01-04'].map((d) => weekWindow(d).weekStartMinus28), ['2026-11-30', '2026-11-30', '2026-11-30', '2026-12-07']);
});

test('the fixture keeps month windows as month windows', () => {
  // On 1 January and for the rest of that month the year start and the month start are the same date, so a recording can take one for the other.
  const fixture = json('./perf/load-mix-routes.json');
  for (const [key, r] of Object.entries(fixture)) if (key.endsWith('-daily-sales')) for (const c of r.calls) if (/rpc\/daily_sales_/u.test(c.path)) assert.match(c.body, /"from":"\{monthStart\}","to":"\{monthEnd\}"/u, key);
});

test('the waiting count and the bell are reads of the session, also when one screen of the login did not ask', () => {
  const c = (path) => ({ method: 'POST', path });
  const count = c('/rest/v1/rpc/my_waiting_for_you_count'), bell = c('/rest/v1/notifications?select=*&read_at=is.null');
  const { sig, shell, refresh } = shellCalls({ home: { email: 'x', calls: [c('/p'), c('/h')] }, list: { email: 'x', calls: [c('/p'), count, bell, c('/l')] }, other: { email: 'y', calls: [c('/p')] } });
  assert.deepEqual([...shell.x].sort(), [c('/p'), count, bell].map(sig).sort());
  assert.ok(!shell.y.has(sig(count)));
  // The five-minute refresh asks for all of them, whichever screen was recorded with them.
  assert.deepEqual(refresh.x.map(sig).sort(), [...shell.x].sort());
});

test('each named screen is opened once by its own role before the random picks start', () => {
  const next = namedFirst(['fin-payables', 'exec-payables', 'fin-payment-lists']);
  assert.deepEqual([next('finance_officer'), next('finance_officer'), next('finance_officer'), next('executive'), next('executive'), next('foreman')],
    ['fin-payables', 'fin-payment-lists', undefined, 'exec-payables', undefined, undefined]);
});

test('screenRows gives the time of a screen that failed beside its error, never as a time of the screen', () => {
  const [line] = screenRows({ a: { n: 2, err: 2, ms: [], failMs: [400, 300], codes: { 414: 2 } } }, ['a']);
  assert.match(line, /^\| a \| 2 \| n\/a \| n\/a \| n\/a \| 2 \| 414 x2, failed after 300 to 400 ms \|$/u);
});

test('screenRows gives the named screens in order, and says when one was not opened', () => {
  const pages = { a: { n: 2, err: 0, ms: [100, 300], codes: {} }, 'a (cold)': { n: 1, err: 0, ms: [900], codes: {} }, b: { n: 1, err: 1, ms: [], codes: { 500: 1 } } };
  const rows = screenRows(pages, ['b', 'a', 'c']);
  assert.equal(rows.length, 4);
  assert.match(rows[0], /^\| b \| 1 \| n\/a \| n\/a \| n\/a \| 1 \| 500 x1 \|$/u);
  assert.match(rows[1], /^\| a \| 2 \| 100 \| 300 \| 300 \| 0 \| - \|$/u);
  assert.match(rows[2], /^\| a \(cold\) \|/u);
  assert.match(rows[3], /^\| c \| 0 \| not opened/u);
});

test('the read budget and the route sweep both list the payment routes', async () => {
  process.env.PERF_OUTPUT ??= '/tmp';
  const { buildRoutes } = await import('./perf/read-budget-routes.mjs');
  const sweep = read('./perf/route-sweep.mjs');
  const paths = buildRoutes({ paymentRequest: 'r1', paymentList: 'l1' }).map((r) => r.path);
  for (const path of ['/payment-requests', '/payment-requests/new', '/payment-requests/r1', '/finance/payment-lists', '/finance/payment-lists/l1']) assert.ok(paths.includes(path), path);
  for (const path of ['/payment-requests', '/payment-requests/new', '/finance/payment-lists']) assert.ok(sweep.includes(`'${path}'`), path);
  const missing = buildRoutes({}).filter((r) => ['/payment-requests/:id', '/finance/payment-lists/:id'].includes(r.label));
  assert.deepEqual(missing.map((r) => r.missing), [true, true]);
});

test('the read budget and its baseline hold the same limits for the payment pages', () => {
  const PAYMENT = /^\/(finance\/payment-lists|payment-requests)/u;
  const pairs = (rows) => rows.filter((r) => PAYMENT.test(r.route)).map((r) => `${r.route} ${r.role} ${r.first} ${r.total}`).sort();
  const budget = json('../docs/perf/read-budget.json').routes, baseline = json('./perf/read-budget-baseline.json').routes;
  assert.ok(pairs(budget).length >= 25);
  assert.deepEqual(pairs(budget), pairs(baseline));
  for (const rows of [budget, baseline]) for (const r of rows.filter((x) => PAYMENT.test(x.route))) assert.ok(r.first <= 8 && r.total <= 15, `${r.route} ${r.role}`);
});

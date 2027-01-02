import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROLES, parseArgs, assignRoles, seedVars, crewWorkers, shellCalls, remapProjectIds, pool, mixRoles, mixVars, failedRead, profitReads, fullRunSteps, withoutRetries, shortStatement } from './perf/load-mix.mjs';
import { seedId, dateVars } from './perf/load-run.mjs';

test('seedId is the uuid Postgres md5(name)::uuid gives', () => {
  assert.match(seedId('x'), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(seedId('x').replaceAll('-', ''), '9dd4e461268c8034f5c8564e155c67a6'); // md5('x')
});
test('role shares add up to the whole', () => {
  assert.equal(Math.round(Object.values(ROLES).reduce((s, r) => s + r.share, 0) * 100), 100);
});
test('assignRoles: 500 users is the seeded account set exactly; 100 keeps the proportions', () => {
  const count = (vus) => vus.reduce((m, v) => ({ ...m, [v.role]: (m[v.role] || 0) + 1 }), {});
  assert.deepEqual(count(assignRoles(500)), { field_user: 220, foreman: 150, site_supervisor: 45, storekeeper: 20, project_manager: 30, finance_officer: 20, executive: 10, administrator: 5 });
  assert.deepEqual(count(assignRoles(100)), { field_user: 44, foreman: 30, site_supervisor: 9, storekeeper: 4, project_manager: 6, finance_officer: 4, executive: 2, administrator: 1 });
  assert.equal(assignRoles(7).length, 7);
  const v = assignRoles(500);
  assert.equal(new Set(v.map((x) => `${x.role}-${x.n}`)).size, 500); // every user its own account
});
test('seedVars names the account\'s own seeded rows', () => {
  const f = seedVars('field_user', 301);
  assert.equal(f.wo, 1); assert.equal(f.workOrderId, seedId('lf-wo-1')); assert.equal(f.crewId, seedId('lf-crew-1'));
  assert.equal(f.personId, seedId(`lf-person-${seedId('lf-user-field_user-301')}`));
  const fm = seedVars('foreman', 7);
  assert.deepEqual([fm.wo, fm.wo2], [7, 157]);
  assert.equal(seedVars('project_manager', 3).warehouseId, seedId('lf-wh-3'));
});
test('crewWorkers lists the crew\'s 10 workers and its field users', () => {
  assert.equal(crewWorkers(1).length, 11); // field user 1
  assert.equal(crewWorkers(221).length, 10); // no field user lands in crews past 220
  assert.equal(crewWorkers(2)[0], seedId('lf-person-11'));
});
test('shellCalls: calls every screen of a login makes are its shell', () => {
  const c = (path) => ({ method: 'GET', path });
  const fx = {
    a: { email: 'x', calls: [c('/p'), c('/a')] }, b: { email: 'x', calls: [c('/p'), c('/b')] },
    s: { email: 'y', calls: [c('/p'), c('/s')] },
  };
  const { sig, shell } = shellCalls(fx);
  assert.deepEqual([...shell.x], [sig(c('/p'))]);
  assert.deepEqual([...shell.y], [sig(c('/p'))]); // one screen: calls that 80% of all screens make
});
test('parseArgs refuses a remote target', () => {
  assert.throws(() => parseArgs(['--url', 'https://example.supabase.co']), /non-localhost/);
  assert.equal(parseArgs(['--users', '500']).users, 500);
  assert.throws(() => parseArgs(['--users', '0']));
});
test('every screen the mix names is in the captured fixture, with no capture-time ids', () => {
  const fx = JSON.parse(fs.readFileSync(new URL('./perf/load-mix-routes.json', import.meta.url), 'utf8'));
  for (const r of Object.values(ROLES)) for (const k of Object.keys(r.screens)) assert.ok(fx[k], k);
  const raw = JSON.stringify(fx);
  for (const id of [seedId('lf-wo-1'), seedId('lf-user-field_user-1'), '00000000-0000-0000-0000-000000000001']) assert.ok(!raw.includes(id), id);
  assert.doesNotMatch(raw, /\b20\d\d-\d\d-\d\d\b/);
});

test('remapProjectIds swaps each captured project id for a real one, consistently', () => {
  const body = (id) => JSON.stringify({ p_project_id: id });
  const fx = { a: { calls: [{ body: body('a'.repeat(8) + '-0000-0000-0000-' + '0'.repeat(12)) }, { body: body('b'.repeat(8) + '-0000-0000-0000-' + '0'.repeat(12)) }, { body: body('a'.repeat(8) + '-0000-0000-0000-' + '0'.repeat(12)) }, { body: undefined }] } };
  remapProjectIds(fx, ['r1', 'r2']);
  assert.deepEqual(fx.a.calls.map((c) => c.body && JSON.parse(c.body).p_project_id), ['r1', 'r2', 'r1', undefined]);
  const keep = { a: { calls: [{ body: body('c'.repeat(8) + '-0000-0000-0000-' + '0'.repeat(12)) }] } };
  remapProjectIds(keep, []); // no real ids found: leave the fixture alone
  assert.match(keep.a.calls[0].body, /cccccccc/);
});
test('pool merges samples and failures of every entry', () => {
  const p = pool([{ ms: [1, 2], n: 3, err: 1 }, { ms: [10], n: 1, err: 0 }]);
  assert.deepEqual([p.ms.length, p.n, p.err, p.rate], [3, 4, 1, 0.25]);
});

test('the verdict counts a failed screen as late, never as fast', async () => {
  const { verdict } = await import('./perf/load-mix.mjs');
  assert.deepEqual(verdict({ n: 200, err: 1, ms: [...Array(198).fill(100), 3501] }, 1), { late: 1, pct: 1, ok: true });
  assert.equal(verdict({ n: 200, err: 2, ms: [...Array(197).fill(100), 3501] }, 1).ok, false);
  assert.equal(verdict({ n: 0, err: 0, ms: [] }, 1).ok, false);
});

const PROFIT_SCREENS = ['daily-profit', 'daily-profit-list', 'daily-profit-day', 'daily-profit-left-out'];
test('the daily profit screens are in the mix of the three roles that read them, each with the weight of a daily sales screen', () => {
  const weight = ROLES.executive.screens['exec-daily-sales'];
  assert.equal(ROLES.project_manager.screens['pm-daily-sales'], weight);
  for (const [role, prefix] of [['executive', 'exec'], ['finance_officer', 'fin'], ['project_manager', 'pm']]) {
    for (const s of PROFIT_SCREENS) assert.equal(ROLES[role].screens[`${prefix}-${s}`], weight, `${prefix}-${s}`);
  }
});
test('each captured daily profit screen makes its own read', () => {
  const fx = JSON.parse(fs.readFileSync(new URL('./perf/load-mix-routes.json', import.meta.url), 'utf8'));
  const own = { 'daily-profit': 'daily_profit_page', 'daily-profit-list': 'daily_profit_projects', 'daily-profit-day': 'daily_profit_day', 'daily-profit-left-out': 'daily_profit_left_out' };
  const { sig, shell } = shellCalls(fx);
  for (const prefix of ['exec', 'fin', 'pm']) for (const [s, rpc] of Object.entries(own)) {
    const r = fx[`${prefix}-${s}`];
    const call = r.calls.find((c) => c.path === `/rest/v1/rpc/${rpc}`);
    assert.ok(call, `${prefix}-${s}`);
    assert.ok(!shell[r.email].has(sig(call)), 'a read of one screen is not a call of the shell');
    assert.match(call.body, s === 'daily-profit-day' ? /\{profitDay\}/ : /\{monthStartMinus1\}.*\{lastMonthEnd\}/);
  }
});
test('--without-daily-profit takes the daily profit screens out of the mix and leaves the rest as it is', () => {
  assert.equal(parseArgs([]).dailyProfit, true);
  const o = parseArgs(['--without-daily-profit']);
  assert.equal(o.dailyProfit, false);
  const roles = mixRoles(o);
  assert.ok(!Object.values(roles).some((r) => Object.keys(r.screens).some((k) => k.includes('daily-profit'))));
  assert.deepEqual(roles.executive.screens, { 'exec-home': 3, 'exec-reports': 1, 'exec-work-orders': 1, 'exec-daily-sales': 1,
    'exec-payment-lists': 1, 'exec-payment-list': 1, 'exec-payables': 1, 'exec-payment-requests': 1, 'exec-payment-request': 1 });
  assert.deepEqual(roles.field_user, ROLES.field_user);
  assert.deepEqual(mixRoles(parseArgs([])), ROLES);
});
test('--roles splits the users over the named roles only, in the proportions of the mix', () => {
  const roles = mixRoles(parseArgs(['--roles', 'executive,finance_officer,project_manager']));
  const count = assignRoles(12, roles).reduce((m, v) => ({ ...m, [v.role]: (m[v.role] || 0) + 1 }), {});
  assert.deepEqual(count, { project_manager: 6, finance_officer: 4, executive: 2 });
  assert.throws(() => parseArgs(['--roles', 'executive,director']), /director/);
  assert.throws(() => parseArgs(['--roles', '']), /--roles/);
});
test('mixVars: the last complete month with a weekday in it, and the Monday of four weeks ago', () => {
  const at = (d) => mixVars(dateVars(new Date(`${d}T05:00:00Z`)));
  assert.deepEqual(at('2027-01-02'), { lastMonthEnd: '2026-12-31', profitDay: '2026-12-18', weekStartMinus4: '2026-11-30' }); // the 20th is a Sunday
  assert.deepEqual(at('2027-03-31'), { lastMonthEnd: '2027-02-28', profitDay: '2027-02-19', weekStartMinus4: '2027-03-01' }); // the 20th is a Saturday
  assert.deepEqual(at('2026-11-15'), { lastMonthEnd: '2026-10-31', profitDay: '2026-10-20', weekStartMinus4: '2026-10-12' });
});
test('failedRead: a daily profit answer that says a part failed is a failure, although its status is 200', () => {
  const rpc = (name) => ({ path: `/rest/v1/rpc/${name}` });
  assert.equal(failedRead(rpc('daily_profit_page'), '{"days": [{"failed": false}, {"failed": true}]}'), true);
  assert.equal(failedRead(rpc('daily_profit_day'), '{"cells":{"failed":true}}'), true);
  assert.equal(failedRead(rpc('daily_profit_page'), '{"days": [{"failed": false}]}'), false);
  assert.equal(failedRead(rpc('daily_profit_projects'), '{"rows": [{"profit": null}], "total": {"profit": null, "revenue": null}}'), true);
  assert.equal(failedRead(rpc('daily_profit_projects'), '{"rows": [{"profit": null}], "total": {"profit": -5, "revenue": 3}}'), false);
  const total = '"total": {"margin": null, "revenue": null, "profit": null, "lossDays": 0, "notCompleteDays": 0}';
  assert.equal(failedRead(rpc('daily_profit_projects'), `{"rows": [{"profit": null}], ${total}}`), true, 'the whole total, in any order');
  assert.equal(failedRead(rpc('daily_profit_projects'), `{"rows": [], ${total}}`), false, 'a period without projects has no total');
  assert.equal(failedRead(rpc('daily_profit_page'), '{"days": ['), true, 'an answer that breaks off');
  assert.equal(failedRead(rpc('daily_sales_page'), '{"failed": true}'), false);
});
test('profitReads: one row for each daily profit read, over every screen that makes it', () => {
  const e = (ms, err = 0) => ({ ms, err, n: ms.length + err, codes: err ? { '500:57014': err } : {} });
  const rows = profitReads({
    'exec-daily-profit POST rpc/daily_profit_page': e([10, 20]), 'pm-daily-profit-day POST rpc/daily_profit_page': e([30], 1),
    'pm-daily-sales POST rpc/daily_sales_page': e([5]), 'pm-daily-profit-list POST rpc/daily_profit_projects': e([7]),
  });
  assert.deepEqual(Object.keys(rows).sort(), ['daily_profit_page', 'daily_profit_projects']);
  assert.deepEqual(rows.daily_profit_page, { ms: [10, 20, 30], n: 4, err: 1, codes: { '500:57014': 1 } });
});
test('--full-run: reset, the four seeds in order, the run without and the run with daily profit, with the same load', () => {
  const steps = fullRunSteps(parseArgs(['--full-run', '--users', '10', '--ramp', '5', '--duration', '180', '--out', '/tmp/x']));
  assert.deepEqual(steps.map((s) => s.name), ['reset', 'large-org-seed.sql', 'large-org-field-seed.sql', 'daily-sales-seed.sql', 'daily-profit-seed.sql', 'vacuum analyze', 'run without daily profit', 'run with daily profit']);
  for (const s of steps.filter((x) => x.sql)) assert.ok(fs.existsSync(new URL(`./perf/${s.sql}`, import.meta.url)), s.sql);
  const [without, withIt] = steps.slice(-2).map((s) => parseArgs(s.load));
  assert.deepEqual([without.users, without.ramp, without.duration, without.dailyProfit, without.out], [10, 5, 180, false, '/tmp/x/without']);
  assert.deepEqual({ ...withIt, dailyProfit: false, out: without.out }, without);
  assert.equal(withIt.fullRun, false);
});
test('--full-run erases the database, so it takes no other target than this machine', () => {
  assert.throws(() => parseArgs(['--full-run', '--allow-remote']), /--full-run/);
  assert.throws(() => parseArgs(['--full-run', '--url', 'http://127.0.0.1:1']), /--full-run/);
});
test('withoutRetries: a call that failed and was sent again is stored once, a call that never worked stays', () => {
  const c = (path, body) => ({ method: 'POST', path, body });
  const [a1, b, a2, d, e1, e2] = [c('/a', '1'), c('/a', '2'), c('/a', '1'), c('/d'), c('/e'), c('/e')];
  assert.deepEqual(withoutRetries([a1, b, a2, d, e1, e2], new Set([a1, d])), [b, a2, d, e1, e2]);
});
test('shortStatement: a call of a function is named by it, another statement keeps its start', () => {
  const rpc = `WITH pgrst_source AS (SELECT pgrst_call.pgrst_scalar FROM (SELECT $1 AS json_data) pgrst_payload, ${' '.repeat(200)}LATERAL (SELECT "public"."daily_profit_page"("p" := pgrst_body.p) pgrst_scalar) pgrst_call) SELECT 1`;
  assert.equal(shortStatement(rpc), 'function daily_profit_page');
  assert.equal(shortStatement('select a|b from x'), 'select a/b from x');
  assert.equal(shortStatement('x'.repeat(300)).length, 220);
});
// The development server mounts each part twice, so a recording of it can hold a call twice that the built app sends once.
// Then the load counts a cost that no person makes. When the built app itself sends a call twice, correct the app.
test('no recorded screen sends the same call twice', () => {
  const fixture = JSON.parse(fs.readFileSync(new URL('./perf/load-mix-routes.json', import.meta.url), 'utf8'));
  const twice = Object.entries(fixture).flatMap(([screen, { calls }]) => {
    const keys = calls.map((c) => `${c.method} ${c.path} ${c.body ?? ''}`);
    return keys.filter((k, i) => keys.indexOf(k) !== i).map((k) => `${screen}: ${k.slice(0, 120)}`);
  });
  assert.deepEqual(twice, []);
});

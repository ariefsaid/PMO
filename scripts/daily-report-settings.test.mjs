/**
 * daily-report-settings.test.mjs: the list of settings that the daily site report and the daily sales report read (#3954).
 * A pretend client answers the reads. Every name here is made up. The real reads need a local stack: see the script header.
 *
 * Run: node --test scripts/daily-report-settings.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { main, ORGANISATION_COLUMNS, STANDARD_FIELDS } from './daily-report-settings.mjs';

const jwt = (role) => `h.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.s`;
const ENV = {
  PMO_SUPABASE_URL: 'http://127.0.0.1:54321', PMO_SUPABASE_KEY: jwt('anon'),
  PMO_ADMIN_EMAIL: 'pretend-admin@example.test', PMO_ADMIN_PASSWORD: 'pretend-words',
};

const ORG_A = {
  steps: { check_step: true, enter_roles: ['planner', 'engineer'], check_roles: ['surveyor'], validate_roles: [], checker_sees_revenue: false, built_in_roles_enabled: true },
  tables: {
    profiles: [{ id: 'u1', role: 'Admin', status: 'active', org_id: 'o1' }],
    organizations: [{ id: 'o1', name: 'Pretend A', qs_report_revenue_enabled: true, dsr_stock_issue: false, dsr_stock_issue_items: 'all', default_currency: 'USD', default_timezone: 'UTC' }],
    dsr_line_columns: [
      { id: 'c2', label: 'Zone', kind: 'choice', options: ['West', 'East'], sort_order: 2, archived_at: null },
      { id: 'c1', label: 'Depth', kind: 'number', options: null, sort_order: 1, archived_at: '2026-01-01' },
    ],
    work_order_types: [{ id: 't2', label: 'Repair', archived_at: null }, { id: 't1', label: 'Build', archived_at: null }],
    work_order_areas: [{ id: 'a1', code: 'N', name: 'North', description: null, archived_at: null }],
    dsr_idle_reasons: [{ id: 'i1', label: 'Rain', archived_at: null }],
    dsr_weather_conditions: [],
    site_checkpoint_templates: [{ id: 'p1', position: 1, name: 'Start', marks_work_start: true, due_time: '07:00:00', grace_minutes: 10, photo_required: false }],
    rate_catalogue_variants: [{ id: 'v1', name: 'Day', is_default: true, projects: { name: 'Job one' } }],
    rate_catalogue_stage_weights: [{ id: 's1', stage: 'Weld', weight: '60', position: 1, effective_from: '2026-01-01', rate_catalogue_items: { item_code: 'X-1', projects: { name: 'Job one' } } }],
  },
};
/** The second organisation: the step is off, every list is empty, and the ids and the order of the rows differ. */
const ORG_B = {
  steps: { check_step: false, enter_roles: [], check_roles: [], validate_roles: [], checker_sees_revenue: false, built_in_roles_enabled: false },
  tables: {
    ...Object.fromEntries(Object.keys(ORG_A.tables).map((t) => [t, []])),
    profiles: [{ id: 'u1', role: 'Admin', status: 'active', org_id: 'o2' }],
    organizations: [{ id: 'o2', name: 'Pretend B', qs_report_revenue_enabled: false, dsr_stock_issue: true, dsr_stock_issue_items: 'consumables', default_currency: 'IDR', default_timezone: 'Asia/Jakarta' }],
  },
};

/** A pretend client. It can only sign in, read and sign out: a write has no method to call. */
function pretend(org, { signIn, broken } = {}) {
  const calls = [];
  const client = {
    auth: {
      signInWithPassword: async (words) => { calls.push(['sign in', words]); return signIn ?? { data: { user: { id: 'u1' } }, error: null }; },
      signOut: async (o) => { calls.push(['sign out', o.scope]); return { error: null }; },
    },
    rpc: async (name) => { calls.push(['rpc', name]); return broken === name ? { data: null, error: { code: '42501', message: 'refused at 127.0.0.1' } } : { data: org.steps, error: null }; },
    from(table) {
      let rows = org.tables[table];
      assert.ok(rows, `unexpected table ${table}`);
      const answer = (data) => (broken === table ? { data: null, error: { code: '42501', message: 'refused' } } : { data, error: null });
      const query = {
        select: (columns) => { calls.push(['select', table, columns]); return query; },
        eq: (column, value) => { rows = rows.filter((r) => r[column] === value); return query; },
        order: (column) => { assert.equal(column, 'id'); rows = [...rows].sort((a, b) => (a.id < b.id ? -1 : 1)); return query; },
        range: async (from, to) => answer(rows.slice(from, to + 1)),
        maybeSingle: async () => answer(rows[0] ?? null),
      };
      return query;
    },
  };
  return { client, calls };
}

async function run(org, { env = ENV, ...options } = {}) {
  const { client, calls } = pretend(org, options);
  const out = [], err = [], made = [];
  const code = await main({ ...env }, {
    makeClient: (url, key) => { made.push([url, key]); return client; }, readCommit: () => 'abc123', out: (s) => out.push(s), err: (s) => err.push(s),
  });
  return { code, out: out.join('\n'), err: err.join('\n'), calls, made };
}

test('prints every setting and list of the organisation, with the commit of the build', async () => {
  const r = await run(ORG_A);
  assert.equal(r.err, '');
  assert.equal(r.code, 0);
  const [head, ...lines] = r.out.split('\n');
  assert.equal(head, 'Build commit: abc123');
  for (const line of [
    'organisation | name | "Pretend A"',
    'setting | check step | on',
    'setting | roles that enter | engineer, planner',
    'setting | roles that check | surveyor',
    'setting | roles that validate | (none)',
    'setting | a checker sees revenue | off',
    'setting | built-in roles | on',
    'setting | a quantity surveyor sees validated revenue | on',
    'setting | stock issue from a validated report | off',
    'setting | stock issue items | all',
    'setting | default currency | USD',
    'setting | time zone | UTC',
    'organisation column | "Zone" | choice, order 2, live, choices "West", "East"',
    'organisation column | "Depth" | number, order 1, archived',
    'work order type | "Build" | live',
    'area | "N" "North" | live',
    'sub area | (none) | there is no list: a person writes it on each line',
    'idle reason | "Rain" | live',
    'weather condition | (none)',
    'site checkpoint | 1 "Start" | due 07:00, 10 minutes of grace, marks the start of work',
    'rate variant | "Job one" "Day" | default',
    'stage weight | "Job one" "X-1" "Weld" | 60%, order 1, from 2026-01-01',
    'standard field | remark | text, at most 500 characters',
  ]) assert.ok(lines.includes(line), `${line}\n---\n${r.out}`);
});

test('the lines are sorted and carry no id, so two lists can be compared', async () => {
  const lines = (await run(ORG_A)).out.split('\n').slice(1);
  assert.ok(lines.length > 20);
  assert.deepEqual(lines, [...lines].sort());
  const moved = structuredClone(ORG_A);
  for (const rows of Object.values(moved.tables)) { rows.reverse(); rows.forEach((row, i) => { if (row.id && !/^[uo]/.test(row.id)) row.id = `z${i}`; }); }
  assert.deepEqual((await run(moved)).out.split('\n').slice(1), lines);
});

test('the second organisation goes through the same code, and an empty list is named', async () => {
  const r = await run(ORG_B);
  assert.equal(r.code, 0);
  for (const line of ['setting | check step | off', 'setting | stock issue items | consumables', 'setting | roles that enter | (none)', 'organisation column | (none)',
    'work order type | (none)', 'area | (none)', 'idle reason | (none)', 'rate variant | (none)', 'stage weight | (none)', 'site checkpoint | (none)']) {
    assert.ok(r.out.split('\n').includes(line), line);
  }
});

test('a list longer than one answer of the API is read to its end', async () => {
  const org = structuredClone(ORG_A);
  org.tables.work_order_types = Array.from({ length: 2300 }, (_, i) => ({ id: `t${String(i).padStart(5, '0')}`, label: `Type ${i}`, archived_at: null }));
  const r = await run(org);
  assert.equal(r.out.split('\n').filter((l) => l.startsWith('work order type |')).length, 2300);
});

test('it accepts only a local address, and signs in nowhere else', async () => {
  for (const url of ['https://abc.supabase.co', 'http://localhost.example.test', 'http://127.0.0.1.example.test', 'http://127.0.0.2:54321', 'http://0.0.0.0:54321', 'http://[::1]:54321',
    'http://localhost:54321@example.test', 'http://user:words@localhost:54321', 'ftp://localhost', 'localhost:54321', 'not an address']) {
    const r = await run(ORG_A, { env: { ...ENV, PMO_SUPABASE_URL: url } });
    assert.equal(r.code, 2, url);
    assert.deepEqual(r.made, [], url);
    assert.match(r.err, /local address/);
    assert.ok(!r.err.includes(url), 'the address is not printed');
  }
  for (const url of ['http://localhost:54321', 'http://127.0.0.1:54321/', 'https://localhost']) {
    const r = await run(ORG_A, { env: { ...ENV, PMO_SUPABASE_URL: url } });
    assert.equal(r.code, 0, url);
    assert.equal(r.made.length, 1);
  }
});

test('it accepts only the public key', async () => {
  for (const key of [jwt('service_role'), jwt('authenticated'), 'sb_secret_pretend', 'anything']) {
    const r = await run(ORG_A, { env: { ...ENV, PMO_SUPABASE_KEY: key } });
    assert.equal(r.code, 2);
    assert.deepEqual(r.made, []);
    assert.match(r.err, /public key/);
    assert.ok(!r.err.includes(key));
  }
  assert.equal((await run(ORG_A, { env: { ...ENV, PMO_SUPABASE_KEY: 'sb_publishable_pretend' } })).code, 0);
});

test('a missing variable is named, and nothing is read', async () => {
  for (const name of Object.keys(ENV)) {
    const r = await run(ORG_A, { env: { ...ENV, [name]: '' } });
    assert.equal(r.code, 2);
    assert.ok(r.err.includes(name));
    assert.deepEqual(r.made, []);
  }
});

test('the address, the email, the password and the key are never printed', async () => {
  const cases = [{}, { signIn: { data: {}, error: { code: 'invalid_credentials', message: `bad ${ENV.PMO_ADMIN_EMAIL} ${ENV.PMO_ADMIN_PASSWORD}` } } },
    { broken: 'get_daily_report_steps' }, { broken: 'work_order_areas' }, { broken: 'organizations' }, { broken: 'profiles' }];
  for (const options of cases) {
    const r = await run(ORG_A, options);
    assert.ok((r.out + r.err).length > 0);
    for (const secret of [...Object.values(ENV), '127.0.0.1']) assert.ok(!(r.out + r.err).includes(secret));
  }
});

/** The script as a person runs it, with the real client library, against a pretend local address. */
function runScript(port) {
  const url = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('./daily-report-settings.mjs', import.meta.url))], { env: { PATH: process.env.PATH, ...ENV, PMO_SUPABASE_URL: url } });
  let text = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { text += d; });
  return new Promise((resolve) => child.on('close', (code) => resolve({ code, text })));
}
const listen = (answer) => new Promise((resolve) => { const server = http.createServer(answer); server.listen(0, '127.0.0.1', () => resolve(server)); });

test('the client library prints no address when nothing answers', async () => {
  const server = await listen(() => {});
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  const r = await runScript(port);
  assert.equal(r.code, 1);
  assert.match(r.text, /sign-in was refused \(no_connection\)/);
  for (const secret of ['127.0.0.1', String(port), ENV.PMO_ADMIN_EMAIL, ENV.PMO_ADMIN_PASSWORD]) assert.ok(!r.text.includes(secret), r.text);
});

test('a local address that forwards to another one is not followed', async (t) => {
  let reached = 0;
  const other = await listen((_, res) => { reached += 1; res.end('{}'); });
  const local = await listen((_, res) => { res.writeHead(307, { location: `http://127.0.0.1:${other.address().port}/` }); res.end(); });
  t.after(() => { other.close(); local.close(); });
  const r = await runScript(local.address().port);
  assert.equal(r.code, 1);
  assert.equal(reached, 0);
  assert.ok(!r.text.includes('127.0.0.1'), r.text);
});

test('a failed read gives no list at all: a part of a list would look like the whole', async () => {
  for (const broken of ['profiles', 'organizations', 'get_daily_report_steps', 'dsr_line_columns', 'work_order_types', 'work_order_areas', 'dsr_idle_reasons', 'dsr_weather_conditions',
    'site_checkpoint_templates', 'rate_catalogue_variants', 'rate_catalogue_stage_weights']) {
    const r = await run(ORG_A, { broken });
    assert.equal(r.code, 1, broken);
    assert.equal(r.out, '');
    assert.match(r.err, /could not be read \(42501\)/);
    assert.deepEqual(r.calls.at(-1), ['sign out', 'local'], 'the session is closed');
  }
  const r = await run({ ...ORG_A, steps: { check_step: 'yes' } });
  assert.equal(r.code, 1);
  assert.match(r.err, /check step settings .*not in the expected form/);
});

test('only an active Admin gets the list: another role would read a part of it', async () => {
  for (const change of [{ role: 'Finance' }, { status: 'inactive' }]) {
    const org = structuredClone(ORG_A);
    Object.assign(org.tables.profiles[0], change);
    const r = await run(org);
    assert.equal(r.code, 1);
    assert.equal(r.out, '');
    assert.match(r.err, /active Admin/);
  }
  const refusedSignIn = await run(ORG_A, { signIn: { data: {}, error: { code: 'invalid_credentials', message: 'x' } } });
  assert.equal(refusedSignIn.code, 1);
  assert.match(refusedSignIn.err, /sign-in was refused \(invalid_credentials\)/);
});

test('the reads and the standard fields are those of the app', () => {
  const read = (file) => fs.readFileSync(new URL(`../pmo-portal/${file}`, import.meta.url), 'utf8');
  const types = read('src/lib/supabase/database.types.ts');
  const organizations = types.slice(types.indexOf('\n      organizations: {'), types.indexOf('Insert:', types.indexOf('\n      organizations: {')));
  assert.ok(ORGANISATION_COLUMNS.length > 5);
  for (const column of ORGANISATION_COLUMNS) assert.match(organizations, new RegExp(`\\n +${column}: `), column);
  const form = read('pages/siteReports/SiteReportLineFields.tsx');
  assert.deepEqual(STANDARD_FIELDS.map((f) => f.name), ['sub area', 'scope of work', 'remark']);
  for (const { key, max } of STANDARD_FIELDS) assert.match(form, new RegExp(`value=\\{line\\.${key} \\?\\? ''\\} maxLength=\\{${max}\\}`), key);
});

test('a silent local server times out and keeps caller cancellation', async (t) => {
  const { fetchLocal } = await import('./daily-report-settings.mjs');
  const server = http.createServer(() => {});
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const started = Date.now();
  const response = await fetchLocal(url, { signal: AbortSignal.timeout(500) }, 30);
  assert.ok(Date.now() - started < 400);
  assert.equal(response.status, 421);
  assert.equal((await response.json()).code, 'no_connection');
  const controller = new AbortController();
  controller.abort();
  assert.equal((await fetchLocal(url, { signal: controller.signal }, 1000)).status, 421);
});

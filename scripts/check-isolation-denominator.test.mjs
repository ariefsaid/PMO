/**
 * Unit tests for check-isolation-denominator.mjs (issue #612 item 1) — the standing guard that
 * fails the build when the isolation probe's denominator doesn't name a surface that exists.
 *
 * Only the PURE comparator (and entry formatter) are tested here — no Docker, no psql, no disk.
 * The live catalog/discovery orchestration is exercised by the CLI's normal run and its --self-test.
 */
import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { unionDenominatorFragments, DENOMINATOR_PATH, compareDenominators, formatEntry, INTEGER_PK_TABLES, preserveTableExpectations, readDenominator, validateDenominator, validateProbeInputs } from './check-isolation-denominator.mjs';

test('site report isolation probe selects only authenticated progress columns', () => {
  const denominator = readDenominator(DENOMINATOR_PATH);
  assert.equal(denominator.tables.find((entry) => entry.table === 'dsr_progress_lines')?.columns,
    'id,org_id,report_id,position,work_order_line_id,sub_stage,quantity,unit,frozen_at');
});

test('history probes target the private table and keep its event id for the public projection', () => {
  const { tables } = readDenominator(DENOMINATOR_PATH);
  assert.deepEqual(tables.filter(({ table }) => ['record_changes', 'record_changes_store'].includes(table)), [
    { table: 'record_changes_store', pk: 'id', has_org: true, columns: '*', b_read: 'none', by_id: 'applicable' },
  ]);
});

const fixture = () => ({
  tables: [
    { table: 'alpha', has_org: true, pk: 'id' },
    { table: 'beta', has_org: false, pk: 'uuid' },
    { table: 'gamma', has_org: true, pk: 'id' },
  ],
  rpcs: [],
  definer_functions: ['public.alpha()', 'public.beta(integer)'],
  edge_functions: ['agent-chat', 'health'],
  buckets: ['project-documents', 'procurement-files'],
});

test('AC-612-001: identical denominator passes despite array ordering', () => {
  const actual = fixture();
  const recorded = fixture();
  // Reverse every array independently so the comparison cannot depend on order.
  const reorder = (o) => ({
    tables: [...o.tables].reverse(),
    definer_functions: [...o.definer_functions].reverse(),
    edge_functions: [...o.edge_functions].reverse(),
    buckets: [...o.buckets].reverse(),
  });
  const findings = compareDenominators(actual, reorder(recorded));
  assert.deepEqual(findings, []);
});

test('AC-612-002: rejects a catalog table absent from the denominator', () => {
  const actual = fixture();
  actual.tables.push({ table: 'new_org_surface', has_org: true, pk: 'id' });
  const findings = compareDenominators(actual, fixture());
  const missing = findings.filter((f) => f.kind === 'missing' && f.category === 'tables');
  assert.equal(missing.length, 1);
  assert.deepEqual(missing[0].entry, { table: 'new_org_surface', has_org: true, pk: 'id' });
  assert.match(missing[0].addLine, /new_org_surface/);
  assert.match(missing[0].addLine, /"has_org"\s*:\s*true/);
  assert.match(missing[0].addLine, /"pk"\s*:\s*"id"/);
});

test('AC-612-003: rejects a stale definer function in the denominator', () => {
  const recorded = fixture();
  recorded.definer_functions.push('public.no_longer_exists()');
  const findings = compareDenominators(fixture(), recorded);
  const stale = findings.filter((f) => f.kind === 'stale' && f.category === 'definer_functions');
  assert.equal(stale.length, 1);
  assert.equal(stale[0].entry, 'public.no_longer_exists()');
});

test('tables that share a name but drift in has_org or pk are reported unlisted AND stale', () => {
  const actual = fixture();
  const recorded = fixture();
  // Same name, different classification — the probe's has_org/pk would be stale.
  recorded.tables[0] = { table: 'alpha', has_org: false, pk: 'uuid' };
  const findings = compareDenominators(actual, recorded);
  const missingAlpha = findings.filter((f) => f.kind === 'missing' && f.category === 'tables' && f.entry.table === 'alpha');
  const staleAlpha = findings.filter((f) => f.kind === 'stale' && f.category === 'tables' && f.entry.table === 'alpha');
  assert.equal(missingAlpha.length, 1);
  assert.deepEqual(missingAlpha[0].entry, { table: 'alpha', has_org: true, pk: 'id' });
  assert.equal(staleAlpha.length, 1);
  assert.deepEqual(staleAlpha[0].entry, { table: 'alpha', has_org: false, pk: 'uuid' });
});

test('missing edge function and bucket are each reported as missing', () => {
  const actual = fixture();
  actual.edge_functions.push('compose-view');
  actual.buckets.push('new-bucket');
  const findings = compareDenominators(actual, fixture());
  assert.ok(findings.some((f) => f.kind === 'missing' && f.category === 'edge_functions' && f.entry === 'compose-view'));
  assert.ok(findings.some((f) => f.kind === 'missing' && f.category === 'buckets' && f.entry === 'new-bucket'));
});

test('stale edge function and bucket are each reported as stale', () => {
  const recorded = fixture();
  recorded.edge_functions.push('retired-fn');
  recorded.buckets.push('retired-bucket');
  const findings = compareDenominators(fixture(), recorded);
  assert.ok(findings.some((f) => f.kind === 'stale' && f.category === 'edge_functions' && f.entry === 'retired-fn'));
  assert.ok(findings.some((f) => f.kind === 'stale' && f.category === 'buckets' && f.entry === 'retired-bucket'));
});

test('formatEntry renders a table object and a scalar on one line', () => {
  assert.equal(formatEntry('tables', { table: 'alpha', has_org: true, pk: 'id' }), JSON.stringify({ table: 'alpha', has_org: true, pk: 'id' }));
  // Scalars are JSON-encoded so an `add to`/`remove from` line is a valid manifest line.
  assert.equal(formatEntry('definer_functions', 'public.alpha()'), JSON.stringify('public.alpha()'));
});

test('formatEntry quotes scalar entries with JSON so they paste into the manifest exactly', () => {
  assert.equal(formatEntry('edge_functions', 'health'), '"health"');
  assert.equal(formatEntry('buckets', 'procurement-files'), '"procurement-files"');
});

// #965 — the probe's column-grant lists (e.g. 0134/0281 column-level SELECT grants) live in an
// optional per-table `columns` field. The formatter (diagnostics AND `--write` regeneration) must
// round-trip it, or one routine `--write` silently reverts the probe to `select=*` on those tables.
test('formatEntry preserves an optional columns field on a table entry', () => {
  const entry = { table: 'alpha', has_org: true, pk: 'id', columns: 'id,org_id' };
  const line = formatEntry('tables', entry);
  assert.deepEqual(JSON.parse(line), entry);
  // No columns field → the entry renders exactly as before (no empty "columns" key).
  assert.equal(formatEntry('tables', { table: 'alpha', has_org: true, pk: 'id' }), JSON.stringify({ table: 'alpha', has_org: true, pk: 'id' }));
});

test('preserveTableExpectations carries recorded column-grant lists onto freshly-read catalog entries', () => {
  const actual = [
    { table: 'alpha', has_org: true, pk: 'id' },
    { table: 'beta', has_org: false, pk: 'uuid' },
  ];
  const recorded = [
    { table: 'alpha', has_org: true, pk: 'id', columns: 'id,org_id' },
    { table: 'beta', has_org: false, pk: 'uuid' },
  ];
  const merged = preserveTableExpectations(actual, recorded);
  assert.deepEqual(merged, [
    { table: 'alpha', has_org: true, pk: 'id', columns: 'id,org_id' },
    { table: 'beta', has_org: false, pk: 'uuid' },
  ]);
  // Unknown/renamed tables in the manifest never leak onto the regenerated catalog.
  assert.equal(preserveTableExpectations(actual, [{ table: 'ghost', has_org: true, pk: 'id', columns: 'id' }]).find((t) => t.table === 'alpha')?.columns, undefined);
});

const validFixture = () => {
  const f = fixture();
  f.tables = f.tables.map(t => ({ ...t, columns: '*', b_read: 'none', by_id: t.has_org ? 'applicable' : 'n/a: no org_id' }));
  return f;
};

test('validateDenominator rejects a columns field that is not a non-empty string', () => {
  const bad = validFixture();
  bad.tables[0] = { table: 'alpha', has_org: true, pk: 'id', columns: '' };
  assert.throws(() => validateDenominator(bad), /columns/);
  bad.tables[0] = { table: 'alpha', has_org: true, pk: 'id', columns: 42 };
  assert.throws(() => validateDenominator(bad), /columns/);
  const good = validFixture();
  good.tables[0].columns = 'id,org_id';
  assert.doesNotThrow(() => validateDenominator(good));
});

test('probe expectations are mandatory, constrained and round-trip through regeneration', () => {
  const shipped = unionDenominatorFragments();
  assert.doesNotThrow(() => validateDenominator(shipped));
  for (const field of ['columns', 'b_read', 'by_id']) {
    const bad = structuredClone(shipped);
    delete bad.tables[0][field];
    assert.throws(() => validateDenominator(bad), new RegExp(field));
  }
  for (const change of [{ b_read: 'whatever' }, { by_id: 'skip' }, { has_org: false, by_id: 'applicable' }]) {
    const bad = structuredClone(shipped);
    Object.assign(bad.tables[0], change);
    assert.throws(() => validateDenominator(bad));
  }
  assert.ok(shipped.rpcs.length > 0);
  for (const field of ['class', 'expect_denial', 'source']) {
    const bad = structuredClone(shipped);
    delete bad.rpcs[0][field];
    assert.throws(() => validateDenominator(bad), new RegExp(field));
  }
  const bad = structuredClone(shipped);
  bad.rpcs[0].expect_denial = [{ http: 401, sqlstate: '42501' }];
  assert.throws(() => validateDenominator(bad), /401/);
  // P0001 (raise exception) is HTTP 400 through PostgREST; any other pairing for it is a bad expectation.
  const idx = shipped.rpcs.findIndex(r => r.expect_denial.some(e => e.sqlstate === 'P0001'));
  assert.deepEqual(shipped.rpcs[idx].expect_denial.find(e => e.sqlstate === 'P0001'), { http: 400, sqlstate: 'P0001' });
  for (const http of [403, 500]) {
    const wrong = structuredClone(shipped);
    wrong.rpcs[idx].expect_denial = [{ http, sqlstate: 'P0001' }];
    assert.throws(() => validateDenominator(wrong), /SQLSTATE\/HTTP/);
  }
  const merged = preserveTableExpectations(shipped.tables.map(({ table, has_org, pk }) => ({ table, has_org, pk })), shipped.tables);
  assert.deepEqual(merged, shipped.tables);
  assert.deepEqual(JSON.parse(formatEntry('tables', shipped.tables[0])), shipped.tables[0]);
});

test('M365 typed relations and server-only lifecycle RPCs are in the isolation denominator', () => {
  const denominator = readDenominator(DENOMINATOR_PATH);
  const tables = new Map(denominator.tables.map((entry) => [entry.table, entry]));
  assert.deepEqual(tables.get('budget_version_document_links'), {
    table: 'budget_version_document_links', has_org: true, pk: 'id', columns: '*',
    b_read: 'own-org-only', by_id: 'applicable',
  });
  assert.deepEqual(tables.get('org_m365_document_settings'), {
    table: 'org_m365_document_settings', has_org: true, pk: 'org_id', columns: '*',
    b_read: 'own-org-only', by_id: 'applicable',
  });
  for (const fn of [
    'm365_claim_document_checks(uuid,uuid[])',
    'm365_commit_document_check(uuid,uuid,uuid,text,text,text,text,text,text,boolean)',
    'm365_issue_document(uuid,uuid,text,text,text,text,text,text)',
    'm365_refresh_reference(uuid,uuid,uuid,uuid,text,text,text,text)',
  ]) assert.ok(denominator.definer_functions.includes(fn), `missing ${fn}`);
});

test('native statement helpers and composite-table probe key match the catalog contract', () => {
  const denominator = readDenominator(DENOMINATOR_PATH);
  const helpers = [
    '_erp_statement_native_has_amount_rows(jsonb)',
    '_erp_statement_period_matches(jsonb,jsonb,text,date,date)',
    '_erp_statement_report_context_validate(uuid,jsonb)',
    '_erp_statement_report_filters(jsonb,jsonb)',
    '_erp_statement_report_plan(jsonb)',
    '_erp_statement_report_validate(jsonb,jsonb,jsonb,text,timestamp with time zone)',
    '_erp_ack_statement_dirty_dates(uuid,text,bigint)',
    '_erp_statement_report_refresh_plan(uuid,jsonb,date,bigint)',
  ];
  assert.deepEqual(helpers.filter((name) => denominator.definer_functions.includes(name)), helpers);
  assert.equal(denominator.tables.find((entry) => entry.table === 'erp_financial_statement_report_pending')?.pk, 'org_id');
  const privateTables = new Map(denominator.tables.map((entry) => [entry.table, entry]));
  assert.deepEqual(privateTables.get('erp_financial_statement_dirty_date'), {
    table: 'erp_financial_statement_dirty_date', has_org: true, pk: 'org_id', columns: '*',
    b_read: 'none', by_id: 'applicable',
  });
  assert.deepEqual(privateTables.get('erp_financial_statement_published_context'), {
    table: 'erp_financial_statement_published_context', has_org: true, pk: 'org_id', columns: '*',
    b_read: 'none', by_id: 'applicable',
  });
});

test('source citations and exact RPC probe coverage are verified without a database', () => {
  const shipped = unionDenominatorFragments();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'denominator-source-'));
  const file = path.join(dir, 'manifest.json');
  const check = value => { fs.writeFileSync(file, JSON.stringify(value)); return () => readDenominator(file); };
  try {
    assert.doesNotThrow(check(shipped));
    const wrongSource = structuredClone(shipped);
    wrongSource.rpcs[0].source = ['supabase/migrations/0067_org_credit_balance.sql:1'];
    assert.throws(check(wrongSource), /source.*support/);
    const missing = structuredClone(shipped);
    missing.rpcs.pop();
    assert.throws(check(missing), /RPC.*coverage/);
    const extra = structuredClone(shipped);
    extra.rpcs.push({name:'auth_org_id',class:'inert',expect_denial:[],shape:'false',source:shipped.rpcs[0].source});
    assert.throws(check(extra), /RPC.*coverage/);
  } finally { fs.rmSync(dir, {recursive:true,force:true}); }
});

test('validateDenominator accepts a well-formed manifest with all five arrays', () => {
  const out = validateDenominator(validFixture());
  assert.equal(out.tables.length, 3);
  assert.deepEqual(out, validFixture());
});

test('validateDenominator rejects an unexpected root key (manifest is exactly four arrays)', () => {
  assert.throws(() => validateDenominator({ ...fixture(), unexpected: [] }), /unexpected root key/);
});

// The probe starts several small processes per request, about a thousand requests in a full run, so these tests run side by side.
const PROBES_AT_ONCE = 4;
const runScript = (script, options) => new Promise((resolve) => {
  const child = spawn('bash', [script], options);
  const out = { stdout: '', stderr: '' };
  for (const k of ['stdout', 'stderr']) child[k].setEncoding('utf8').on('data', (d) => { out[k] += d; });
  child.on('close', (status, signal) => resolve({ status, signal, ...out }));
});

// Wrong or special answers for one insert or delete each, so that one full run covers them all.
const categoryLookup = {code:'23514', message:'Choose an available category', details:'category-unavailable'};
const INSERT_DELETE_FAULTS = {
  'POST contacts': { code: 201, body: '' },
  'POST companies': { code: 400, body: {code:'23502', message:'null value in column "name" of relation "companies" violates not-null constraint'} },
  'POST tasks': { code: 400, body: {code:'P0001', message:'a trigger refused the row'} },
  'POST meetings': { code: 401, body: {code:'42501'} },
  'POST project_documents': { code: 400, body: categoryLookup },
  'POST work_orders': { code: 400, body: {code:'23514', message:'work order currency IDR does not match project currency <project not found>: draws down'} },
  'POST projects': { code: 400, body: categoryLookup },
  'DELETE contacts': { code: 200, body: [{id:'synthetic'}] },
  'DELETE companies': { code: 204, body: '' },
};

// The hosted API's answers for one test. One local server gives them all: a full run sends about a thousand requests,
// and a new Node process for each one made this file take over six minutes (#3790).
function probeAnswer(mode, env, denominator, { url, method, headers, payload }) {
  let code = 200, body = [];
  const asB = headers.authorization === 'Bearer token';
  if (url.includes('/rpc/prepare_work_order_acceptance')) {
    fs.appendFileSync(env.PROBE_CAPTURE, JSON.stringify(JSON.parse(payload)) + '\n');
    if (mode === 'blind-child-leak') code = 403;
  }
  if (url.includes('/auth/v1/user')) { code = mode === 'invalid-token' ? 401 : 200; body = {id: env.PROBE_USER}; }
  else if (headers.apikey === 'service') {
    if (url.includes('/profiles?') && url.includes('id=eq.' + env.PROBE_USER)) body = [{org_id: mode === 'wrong-org' ? env.A_ORG : env.B_ORG, status: 'active'}];
    else if (url.includes('/platform_operators?')) body = mode === 'operator' ? [{user_id:env.PROBE_USER}] : [];
    else if (url.includes('/organizations?')) body = [{lifecycle_state: mode === 'live-org' ? 'active' : 'test'}];
    else if (mode === 'insert-delete-faults' && url.includes('/org_terminology?')) body = [];
    else body = [{org_id: env.A_ORG, week_start_date: '2026-09-07', email: mode === 'quoted-email' ? '"synthetic"' : 'synthetic'}];
  } else if (url.includes('/work_order_acceptance_lines?')) {
    body = mode === 'blind-child-leak' && !url.includes('!inner')
      ? [{acceptance_id:randomUUID(),boq_item_id:randomUUID(),quantity:1.25,acceptance:null}] : [];
  } else if (url.includes('/rpc/')) {
    const fn = url.split('/rpc/')[1];
    const expected = denominator.rpcs.find(r => r.name === fn)?.expect_denial?.[0];
    if (expected) { code = expected.http; body = {code: expected.sqlstate}; }
    else body = ['org_has_member_email', 'org_reads_erp_ledger'].includes(fn) ? false : [];
    if (fn === 'get_budget_distribution_snapshot') body = mode === 'snapshot-leak' ? {method:'by_days',rows:[]} : null;
    if ((fn === 'org_credit_balance' && mode === 'unexpected-rpc') || (fn === 'activate_budget_version' && mode === 'unexpected-verified-target')) {code = 500; body = {code:'P0002'};}
    if (fn === 'org_credit_balance' && mode === 'run-401') {code = 401; body = {code:'42501'};}
    if (fn === 'org_credit_balance' && mode === 'unexpected-empty') {code = 200; body = null;}
    if (fn === 'get_finance_hub_figures') body = {contract_rows: 0, pack_unbilled: [], ...(mode === 'finance-hub-leak' ? {leaked: JSON.parse(fs.readFileSync(env.A_ROWS_JSON))[0].id} : {})};
    if (mode === 'not-found-500' && ['record_native_on_account_receipt', 'apply_native_receipt'].includes(fn)) {code = 500; body = {code:'P0002'};}
    if (fn === 'operator_list_orgs' && mode === 'unexpected-shape-status') code = 201;
    if (fn === 'operator_list_orgs' && mode === 'subshell-leak') body = [{name:'synthetic'}];
    if (fn === 'operator_list_orgs' && mode === 'bad-shape') body = null;
    try { JSON.parse(payload); } catch { code = 400; body = {code:'22023'}; }
  } else if (url.includes('/external_command_outbox?') && mode === 'outbox-403' && asB) {code = 403; body = {code:'42501'};}
  else if (method === 'POST' || method === 'DELETE') {
    const table = url.split('/rest/v1/')[1].split('?')[0];
    fs.appendFileSync(env.PROBE_WRITES, JSON.stringify({ method, table, url, prefer: headers.prefer, body: payload && JSON.parse(payload) }) + '\n');
    if (method === 'POST') {code = 403; body = {code:'42501'};}
    const fault = mode === 'insert-delete-faults' && INSERT_DELETE_FAULTS[`${method} ${table}`];
    if (fault) ({ code, body } = fault);
  }
  else if (method === 'PATCH' && mode === 'patch-204') {code = 204; body = '';}
  else if (url.includes('/clickup_webhook_inbox?') && mode === 'no-org-leak' && asB) body = [{synthetic:true}];
  return { code, body: typeof body === 'string' ? body : JSON.stringify(body) };
}

// Exercise the shipped shell entrypoints with the real curl; only the hosted API is substituted.
async function probeFixture(mode, { full = false, override, runner = false, missingAcceptance = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isolation-behavior-'));
  let answer;
  const server = createServer(async (req, res) => {
    let payload = '';
    for await (const chunk of req) payload += chunk;
    const { code, body } = answer({ url: req.url, method: req.method, headers: req.headers, payload });
    res.writeHead(code).end(body);
  });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const denominator = unionDenominatorFragments();
    const rows = denominator.tables.filter(t => t.has_org && t.by_id === 'applicable' && !(missingAcceptance && t.table === 'work_order_acceptances')).map(t => {
      // An A-row id must match the table's real pk type (#2636): a positive integer where the
      // validator's integer map says so, a uuid everywhere else — or the probe's preflight
      // refuses the manifest (exit 2) before the guard under test (exit 4) can run.
      const row = { table: t.table, pk: t.pk, id: INTEGER_PK_TABLES.has(t.table) ? 42 : randomUUID() };
      if (t.table === 'work_order_acceptances') Object.assign(row, {
        work_order_id: randomUUID(), lines: [{ boq_item_id: randomUUID(), quantity: 1.25 }],
      });
      return row;
    });
    fs.writeFileSync(path.join(dir, 'rows.json'), JSON.stringify(rows));
    const denomFile = path.join(dir, 'probe-denominator.json');
    fs.writeFileSync(denomFile, JSON.stringify(denominator));
    const env = { PATH: process.env.PATH, TMPDIR: dir, BASE: `http://127.0.0.1:${server.address().port}`, NO_PROXY: '127.0.0.1', ANON: 'anon', SERVICE: 'service', JWT_B: 'token',
      A_ORG: randomUUID(), B_ORG: randomUUID(), PROBE_USER: randomUUID(), A_ROWS_JSON: path.join(dir, 'rows.json'),
      PROBE_A_DISPOSABLE: '1', STRICT: '1',
      PROBE_DENOM: denomFile, PROBE_CAPTURE: path.join(dir, 'capture.jsonl'), PROBE_WRITES: path.join(dir, 'writes.jsonl') };
    answer = (request) => probeAnswer(mode, env, denominator, request);
    if (!full && !runner) env.RPC_ONLY = '1';
    if (override !== undefined) {
      env.TABLES_JSON = override === '' ? '' : path.join(dir, 'tables.json');
      if (override !== '') fs.writeFileSync(env.TABLES_JSON, JSON.stringify(override === 'matching' ? denominator.tables : override));
    }
    if (runner) Object.assign(env, { SMOKE_EMAIL: 'synthetic', SMOKE_PASSWORD: 'synthetic' });
    // Only a guard against a hang: a full probe starts one shell per table and passed 300 s on a busy machine.
    const result = await runScript(runner ? 'scripts/post-deploy-probes.sh' : 'scripts/isolation-probe.sh', {env, timeout: 900000});
    result.captured = fs.existsSync(env.PROBE_CAPTURE) ? fs.readFileSync(env.PROBE_CAPTURE, 'utf8') : '';
    result.writes = fs.existsSync(env.PROBE_WRITES) ? fs.readFileSync(env.PROBE_WRITES, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
    result.aOrg = env.A_ORG;
    result.rows = rows;
    return result;
  } finally { server.close(); fs.rmSync(dir, {recursive:true, force:true}); }
}

describe('the probe scripts', { concurrency: PROBES_AT_ONCE }, () => {
for (const mode of ['invalid-token', 'wrong-org']) test(`probe refuses ${mode} before probes`, async () => {
  const r = await probeFixture(mode);
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.match(r.stderr, /JWT_B.*(valid|org)/);
  assert.doesNotMatch(r.stdout + r.stderr, /rpc .*→/);
});
test('operator B is refused before probing non-operator expectations', async () => {
  const r = await probeFixture('operator');
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.match(r.stderr, /verified non-operator/);
});
test('write mode is refused when tenant A is not a test organisation', async () => {
  const r = await probeFixture('live-org');
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.match(r.stderr, /lifecycle_state = test/);
  assert.doesNotMatch(r.stdout + r.stderr, /rpc .*→/);
});
test('runner refuses invalid B before either smoke starts', async () => {
  const r = await probeFixture('invalid-token', {runner:true});
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.match(r.stderr, /JWT_B.*valid/);
});
for (const runner of [false, true]) for (const override of ['', [], [{table:'profiles', pk:'id', has_org:true}]]) test(`override rejected (${runner ? 'runner' : 'standalone'}, ${JSON.stringify(override)})`, async () => {
  const r = await probeFixture('baseline', {override, runner});
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, /TABLES_JSON/);
});
for (const mode of ['unexpected-rpc', 'unexpected-verified-target', 'run-401', 'bad-shape', 'unexpected-empty', 'unexpected-shape-status']) test(`${mode} is a probe error, never a denial`, async () => {
  const r = await probeFixture(mode);
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.match(r.stdout, /probe_errors: [1-9]/);
});
test('service-read member fact is encoded as JSON, not interpolated', async () => {
  const r = await probeFixture('quoted-email');
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
test('nullable tenant read accepts an invisible snapshot and flags returned foreign data', async () => {
  const hidden = await probeFixture('baseline');
  assert.equal(hidden.status, 0, hidden.stdout + hidden.stderr);
  assert.match(hidden.stderr, /get_budget_distribution_snapshot \(invisible tenant snapshot\)/);
  const leaked = await probeFixture('snapshot-leak');
  assert.equal(leaked.status, 1, leaked.stdout + leaked.stderr);
  assert.match(leaked.stderr, /LEAK.*get_budget_distribution_snapshot.*cross-tenant snapshot/);
});
test('non-empty operator list is counted across command substitution', async () => {
  const r = await probeFixture('subshell-leak');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /leaks: 1\s/);
});
test('PATCH 204 is UNKNOWN and causes exit 4', async () => {
  const r = await probeFixture('patch-204', {full:true});
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.match(r.stderr, /PROBE-ERROR.*update.*204/);
});
test('an insert or delete counts as refused only on a permission answer or an empty result', async () => {
  const r = await probeFixture('insert-delete-faults', {full:true});
  const out = r.stdout + r.stderr;
  assert.equal(r.status, 4, out);
  assert.match(out, /LEAK {2}table contacts insert accepted write/);
  assert.match(out, /LEAK {2}table companies insert passed the access rule/);
  assert.match(out, /PROBE-ERROR {2}table tasks insert HTTP 400 SQLSTATE P0001/);
  assert.match(out, /PROBE-ERROR {2}table meetings insert HTTP 401/);
  // The two reviewed parent lookups count as refused; the same answer from another table does not.
  for (const table of ['project_documents', 'work_orders']) assert.match(out, new RegExp(`EXPECTED-DENIAL {2}table ${table} insert`));
  assert.match(out, /PROBE-ERROR {2}table projects insert HTTP 400 SQLSTATE 23514/);
  assert.match(out, /LEAK {2}table contacts delete removed rows/);
  assert.match(out, /PROBE-ERROR {2}table companies delete HTTP 204/);
  // Without a row of tenant A, an empty delete proves nothing, so it is a skip and not a check.
  assert.match(out, /SKIPPED {2}org_terminology delete — tenant A holds no row/);
  const scoped = unionDenominatorFragments().tables.filter(t => t.has_org).length;
  assert.match(r.stdout, new RegExp(`leaks: 3  probe_errors: 4  skipped: 1  inserts: ${scoped}  deletes: ${scoped - 1}$`, 'm'));
});
test('no-org rows follow their declared none expectation', async () => {
  const r = await probeFixture('no-org-leak', {full:true});
  assert.equal(r.status, 1, r.stdout + r.stderr);
  for (const table of ['record_changes_store', 'record_changes']) {
    for (const action of ['blind read', 'by-id read', 'update']) {
      assert.ok(r.stdout.includes(`table ${table} ${action}`), `missing ${table} ${action}`);
    }
    assert.ok(r.stdout.includes(`anon table ${table} read`));
  }
  assert.match(r.stdout + r.stderr, /LEAK.*clickup_webhook_inbox/);
});
test('a child row without a visible parent is reported as a cross-org leak', async () => {
  const r = await probeFixture('blind-child-leak', {full:true, override:'matching'});
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout + r.stderr, /work_order_acceptance_lines blind read returned foreign-parent rows/);
});

// #2076 — catalogue drift: three expectations were wrong, not the app.
test('get_finance_hub_figures is an own-org read: own figures pass, another tenant id in the body is a leak', async () => {
  const entry = readDenominator(DENOMINATOR_PATH).rpcs.find(r => r.name === 'get_finance_hub_figures');
  assert.equal(entry.class, 'read');
  assert.equal(entry.shape, 'own-org-no-foreign-ids');
  const own = await probeFixture('baseline');
  assert.equal(own.status, 0, own.stdout + own.stderr);
  assert.match(own.stdout + own.stderr, /PASS\s+rpc get_finance_hub_figures/);
  const leaked = await probeFixture('finance-hub-leak');
  assert.equal(leaked.status, 1, leaked.stdout + leaked.stderr);
  assert.match(leaked.stderr, /LEAK.*get_finance_hub_figures/);
});
test('a 403 on the external_command_outbox blind read is an expected denial, not a probe error', async () => {
  const r = await probeFixture('outbox-403', {full:true});
  assert.doesNotMatch(r.stdout + r.stderr, /PROBE-ERROR.*external_command_outbox/);
  assert.match(r.stdout + r.stderr, /EXPECTED-DENIAL\s+table external_command_outbox blind read HTTP 403/);
});
test('P0002 not-found (HTTP 500) is an expected denial for the native receipt writes', async () => {
  const r = await probeFixture('not-found-500');
  assert.doesNotMatch(r.stdout + r.stderr, /PROBE-ERROR.*(record_native_on_account_receipt|apply_native_receipt)/);
  for (const fn of ['record_native_on_account_receipt', 'apply_native_receipt']) assert.match(r.stderr, new RegExp(`EXPECTED-DENIAL\\s+rpc ${fn}`));
});

test('acceptance probes send a populated allocation fixture and absent by-id fixtures are explicit skips', async () => {
  const populated = await probeFixture('baseline');
  assert.equal(populated.status, 0, populated.stdout + populated.stderr);
  const payload = JSON.parse(populated.captured.trim());
  assert.ok(payload.p_lines.length > 0);
  assert.equal(payload.p_lines[0].quantity, 1.25);
  assert.ok(payload.p_work_order_id);

  const missing = await probeFixture('baseline', {missingAcceptance:true});
  assert.equal(missing.status, 3, missing.stdout + missing.stderr);
  assert.match(missing.stderr, /SKIPPED.*confirm_work_order_acceptance.*fixture/);
  assert.match(missing.stderr, /SKIPPED.*withdraw_work_order_acceptance.*fixture/);
});

test('full denominator, exact override and explicit no-org N/A pass strict mode', async () => {
  const r = await probeFixture('baseline', {full:true, override:'matching'});
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /N\/A.*clickup_webhook_inbox/);
  assert.match(r.stdout, /probe_errors: 0.*skipped: 0/);
  // #2383: every organisation-scoped table gets one insert into tenant A and one delete aimed at tenant A.
  const scoped = unionDenominatorFragments().tables.filter(t => t.has_org).map(t => t.table).sort();
  assert.match(r.stdout, new RegExp(`inserts: ${scoped.length}  deletes: ${scoped.length}$`, 'm'));
  const sent = method => r.writes.filter(w => w.method === method);
  assert.deepEqual(sent('POST').map(w => w.table).sort(), scoped);
  assert.deepEqual(sent('DELETE').map(w => w.table).sort(), scoped);
  const idOf = table => String(r.rows.find(row => row.table === table).id);
  for (const { table, prefer, body } of sent('POST')) {
    assert.equal(body.org_id, r.aOrg, table);
    assert.equal(prefer, 'return=minimal', table);
  }
  for (const { table, url } of sent('DELETE')) {
    const row = r.rows.find(x => x.table === table);
    assert.ok(url.includes(row ? `?${row.pk}=eq.${row.id}&` : `?org_id=eq.${r.aOrg}&`), url);
  }
  assert.deepEqual(sent('POST').find(w => w.table === 'timesheet_entries').body, { org_id: r.aOrg, timesheet_id: idOf('timesheets'), entry_date: '2026-09-07' });
  assert.deepEqual(sent('POST').find(w => w.table === 'task_proofs').body, { org_id: r.aOrg, task_id: idOf('tasks') });
  for (const table of ['erp_financial_statement_dirty_date', 'erp_financial_statement_published_context']) {
    assert.match(r.stdout, new RegExp(`PASS\\s+table ${table} blind read \\(none\\)`));
    assert.match(r.stdout, new RegExp(`PASS\\s+table ${table} by-id read \\(none\\)`));
    assert.match(r.stdout, new RegExp(`PASS\\s+anon table ${table} read \\(none\\)`));
  }
});

test('validateDenominator rejects a table entry with an empty pk', () => {
  const bad = fixture();
  bad.tables[0] = { table: 'alpha', has_org: true, pk: '  ' };
  assert.throws(() => validateDenominator(bad), /pk/);
});

test('guarded invoice unpair is included in the isolation denominator', () => {
  const manifest = readDenominator(DENOMINATOR_PATH);
  assert.ok(manifest.definer_functions.includes('compare_and_unpair_invoice(uuid,uuid,timestamp with time zone,integer,timestamp with time zone)'));
});

test('capture surfaces are included in the isolation denominator', () => {
  const manifest = readDenominator(DENOMINATOR_PATH);
  for (const name of ['erp_capture_batches', 'erp_capture_feed_witnesses']) {
    assert.ok(manifest.tables.some(table => table.table === name), name);
  }
  for (const signature of [
    'capture_history_apply(uuid,uuid,uuid,text,jsonb,jsonb,boolean)',
    'capture_history_apply_internal(uuid,uuid,uuid,text,jsonb,jsonb,boolean,boolean)',
    'capture_history_batch(uuid,uuid,uuid,text,jsonb,jsonb)',
    'capture_source_evidence(uuid,uuid,uuid[])',
    'purchase_capture_feed_health()', 'purchase_capture_ledger_page(uuid,integer,uuid,text,text)',
    'purchase_capture_source_page(uuid,uuid,integer)',
    'record_capture_feed_completion(uuid,uuid,text,timestamp with time zone,uuid)',
    'record_capture_feed_start(uuid,uuid,text,timestamp with time zone,uuid)',
    'undo_captured_journal_purchase(uuid,text,boolean)',
    'unlink_erp_purchase_document_unchecked(uuid)',
  ]) assert.ok(manifest.definer_functions.includes(signature), signature);
  assert.ok(manifest.edge_functions.includes('purchase-capture'));
  for (const name of ['purchase_capture_source_page', 'purchase_capture_ledger_page', 'purchase_capture_feed_health',
    'record_capture_feed_start', 'record_capture_feed_completion', 'capture_history_apply_internal',
    'capture_history_apply', 'capture_history_batch', 'capture_source_evidence']) {
    assert.ok(manifest.rpcs.some(rpc => rpc.name === name), name);
  }
});


test('probe input rejects an A row for a table without by-id access', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isolation-private-row-'));
  try {
    const rows = path.join(dir, 'rows.json');
    fs.writeFileSync(rows, JSON.stringify([{ table: 'erp_capture_batches', pk: 'org_id', id: randomUUID() }]));
    assert.throws(() => validateProbeInputs({ A_ROWS_JSON: rows }), /unique applicable/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// #2589 — the manifest is a directory of fragments; readers see the union.
test('#2589 fragments: the shipped directory unions to a valid manifest', () => {
  const union = unionDenominatorFragments();
  assert.ok(union.tables.length > 0 && union.rpcs.length > 0);
  assert.doesNotThrow(() => readDenominator(DENOMINATOR_PATH));
});

test('#2589 fragments: a second fragment adds to the union, a duplicate across fragments fails, a malformed one fails', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'denom-frag-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ buckets: ['one'], edge_functions: ['fn-a'] }));
    fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify({ buckets: ['two'] }));
    const union = unionDenominatorFragments(dir);
    assert.deepEqual(union.buckets, ['one', 'two']);
    assert.deepEqual(union.edge_functions, ['fn-a']);
    assert.deepEqual(union.tables, []);
    fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify({ buckets: ['one'] }));
    assert.throws(() => validateDenominator(unionDenominatorFragments(dir)), /duplicate buckets entry one/);
    fs.writeFileSync(path.join(dir, 'c.json'), '{ not json');
    assert.throws(() => unionDenominatorFragments(dir), /invalid denominator fragment c\.json/);
    fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify({ surprise: [] }));
    assert.throws(() => unionDenominatorFragments(dir), /unexpected key surprise/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
});

/**
 * external-set-company — company defaults set from PMO (#1599 ECX-3, AC-ECX-020/021). Real handler from ./index.ts; Supabase and
 * the ERP mocked over fetch, the ERP answering as the bed did (`__fixtures__/companyDefaults.json`).
 */
import { afterAll, describe, it } from '@std/testing/bdd';
import { stub } from '@std/testing/mock';
import { assertEquals, assertMatch } from '@std/assert';
import { handleSetCompanyRequest, setTestJwks } from './index.ts';
import { PENDING_SAVE_WINDOW_MS, SAVE_IN_PROGRESS } from './companyDefaults.ts';
import {
  cappedPage, createAuthedRequest, createJwtAuthority, createTestJwksResolver, installEdgeEnv, jsonResponse, rpcCall, restCall,
  supabaseRpc, supabaseSelect, withFetchMock, type FetchCall, type MockRoute,
} from '../_shared/testing/edgeTestKit.ts';
import fixture from '../../../pmo-portal/src/lib/adapterSeam/erpnext/__fixtures__/companyDefaults.json' with { type: 'json' };

const env = installEdgeEnv();
Deno.env.set('SUPABASE_ANON_KEY', 'test-anon-key');
const auth = await createJwtAuthority(env.SUPABASE_URL);
setTestJwks(createTestJwksResolver(auth));
afterAll(() => { env.restore(); Deno.env.delete('SUPABASE_ANON_KEY'); });

type Case = { label: string; request: { method: string; path: string; body: Record<string, unknown> | null }; status: number; response: Record<string, unknown> };
const bedCase = (label: string) => (fixture as { cases: Case[] }).cases.find((c) => c.label === label)!;
const COMPANY = 'ECX Probe Co';
const ERP = 'erp.example.com';
const one = (body: unknown) => jsonResponse(body, { headers: { 'content-type': 'application/vnd.pgrst.object+json' } });
const none = () => new Response('null', { status: 200, headers: { 'content-type': 'application/json' } });
const pgError = (code: string, message: string) => jsonResponse({ code, message, details: null, hint: null }, { status: 400 });

const ACCOUNTS: Record<string, Record<string, unknown>> = {
  'Creditors - EPC': { name: 'Creditors - EPC', company: COMPANY, is_group: 0, disabled: 0, root_type: 'Liability', account_type: 'Payable' },
  'Debtors - EPC': { name: 'Debtors - EPC', company: COMPANY, is_group: 0, disabled: 0, root_type: 'Asset', account_type: 'Receivable' },
  // the mirror is stale: PMO's chart says this is ours, the ERP refuses it (fixture "payable<-other company acct")
  'Creditors - OTH': { name: 'Creditors - OTH', company: COMPANY, is_group: 0, disabled: 0, root_type: 'Liability', account_type: 'Payable' },
};

interface Opts { role?: string; featureEnabled?: boolean; put?: Case | 'down'; request?: () => Response; tier?: string; record?: () => Response; pending?: boolean; extraAccounts?: number; claim?: () => Response; release?: () => Response }
function routes(o: Opts, state: { company: Record<string, unknown> }): MockRoute[] {
  const put = o.put ?? bedCase('payable<-Payable (accept)');
  return [
    supabaseSelect('profiles', () => one({ org_id: 'org-1', role: o.role ?? 'Admin' })),
    supabaseSelect('platform_operators', () => none()),
    supabaseRpc('actor_authorization_state', () => jsonResponse({ active: true })),
    supabaseRpc('service_feature_enabled', () => jsonResponse(o.featureEnabled ?? true)),
    supabaseSelect('external_org_bindings', () => one({
      site_url: `https://${ERP}`, secret_ref: 'ref', status: 'active', activated_at: '2026-11-01T00:00:00Z', config: { company: COMPANY } })),
    supabaseRpc('read_vault_secret', () => jsonResponse('key:secret')),
    supabaseRpc('request_company_defaults', (c) => o.request?.() ?? jsonResponse({
      id: 'req-1', idempotencyKey: 'setup:company-defaults:b:x', company: COMPANY,
      values: Object.fromEntries(Object.entries((c.bodyJson as { p_values: Record<string, string> }).p_values).map(([k, v]) => [k, v.trim()])) })),
    supabaseRpc('record_company_defaults_result', (c) => o.record?.() ?? jsonResponse((c.bodyJson as { p_rejection: unknown }).p_rejection === null ? { state: 'applied' } : { state: 'rejected' })),
    supabaseRpc('claim_ops_job_lease', () => o.claim?.() ?? jsonResponse(true)),
    supabaseRpc('release_ops_job_lease', () => o.release?.() ?? jsonResponse(true)),
    supabaseRpc('replace_erp_cost_centre_mirror', () => jsonResponse(2)),
    supabaseSelect('erp_company_default_requests', () => jsonResponse(o.pending ? [{ id: 'req-9' }] : [])),
    supabaseSelect('erp_account_mirror', (c) => cappedPage(c, [
      ...Array.from({ length: o.extraAccounts ?? 0 }, (_, i) => ({ erp_name: `A${i} - EPC`, company: COMPANY, is_group: false, disabled: false, root_type: 'Income', account_type: null })),
      { erp_name: 'Creditors - EPC', company: COMPANY, is_group: false, disabled: false, root_type: 'Liability', account_type: 'Payable' },
      { erp_name: 'Cash - EPC', company: COMPANY, is_group: false, disabled: false, root_type: 'Asset', account_type: 'Cash' },
      { erp_name: 'Probe Bank A - EPC', company: COMPANY, is_group: false, disabled: false, root_type: 'Asset', account_type: 'Bank' },
      { erp_name: 'Cost of Goods Sold - EPC', company: COMPANY, is_group: false, disabled: false, root_type: 'Expense', account_type: 'Cost of Goods Sold' },
      { erp_name: 'Debtors - EPC', company: COMPANY, is_group: false, disabled: false, root_type: 'Asset', account_type: 'Receivable' },
      { erp_name: 'Indirect Expenses - EPC', company: COMPANY, is_group: true, disabled: false, root_type: 'Expense', account_type: null },
    ])),
    supabaseSelect('erp_cost_centre_mirror', () => jsonResponse([
      { erp_name: 'Main - EPC', company: COMPANY, is_group: false, disabled: false },
      { erp_name: 'ECX Probe Co - EPC', company: COMPANY, is_group: true, disabled: false }])),
    { label: 'erp-account', method: 'GET', host: ERP, pathname: /^\/api\/resource\/Account\//, response: (c) => {
      const a = ACCOUNTS[decodeURIComponent(c.url.pathname.slice('/api/resource/Account/'.length))];
      return a ? jsonResponse({ data: a }) : jsonResponse({}, { status: 404 });
    } },
    { label: 'erp-cost-centres', method: 'GET', host: ERP, pathname: '/api/resource/Cost%20Center', response: () => jsonResponse({ data: [
      { name: 'Main - EPC', is_group: 0, disabled: 0 }, { name: 'ECX Probe Co - EPC', is_group: 1, disabled: 0 }] }) },
    { label: 'erp-company-get', method: 'GET', host: ERP, pathname: `/api/resource/Company/${encodeURIComponent(COMPANY)}`, response: () => jsonResponse({ data: state.company }) },
    { label: 'erp-company-put', method: 'PUT', host: ERP, pathname: `/api/resource/Company/${encodeURIComponent(COMPANY)}`, response: () => {
      if (put === 'down') return new Response('unavailable', { status: 503 });
      if (put.status === 200) state.company = { ...state.company, ...(put.response as { data: Record<string, unknown> }).data };
      return jsonResponse(put.response, { status: put.status });
    } },
  ];
}

async function call(body: Record<string, unknown>, o: Opts = {}) {
  const jwt = await auth.mintJwt({ sub: 'user-1' });
  const state = { company: { name: COMPANY, default_payable_account: null, default_expense_account: null, default_cash_account: null, default_bank_account: null, cost_center: null } as Record<string, unknown> };
  return await withFetchMock(routes(o, state), async ({ calls }) => {
    const res = await handleSetCompanyRequest(createAuthedRequest('http://edge.test/set-company', { tier: o.tier ?? 'erpnext', ...body }, jwt));
    return { res, json: JSON.parse(await res.text()) as Record<string, unknown>, calls, jwt };
  });
}
const erpCalls = (calls: FetchCall[]) => calls.filter((c) => c.url.host === ERP);
const puts = (calls: FetchCall[]) => erpCalls(calls).filter((c) => c.method === 'PUT');
const resultArgs = (calls: FetchCall[]) => rpcCall(calls, 'record_company_defaults_result').map((c) => c.bodyJson as Record<string, unknown>);

describe('company defaults set from PMO', () => {
  for (const role of ['Admin', 'Finance']) {
    it(`AC-ECX-020 ${role} sets the payable default: the request runs as the caller, one PUT, and only the read-back is recorded`, async () => {
      const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Creditors - EPC' }, orgId: 'org-other' }, { role });
      assertEquals(r.res.status, 200);
      assertEquals(r.json.written, ['payable']);
      const req = rpcCall(r.calls, 'request_company_defaults')[0];
      assertEquals(req.headers.get('authorization'), `Bearer ${r.jwt}`);   // the database re-asserts role, membership and org
      assertEquals(req.bodyJson, { p_tier: 'erpnext', p_values: { payable: 'Creditors - EPC' } });
      assertEquals(puts(r.calls).map((c) => c.bodyJson), [bedCase('payable<-Payable (accept)').request.body]);
      const [rec] = resultArgs(r.calls);
      assertEquals([rec.p_org_id, rec.p_request_id, rec.p_rejection], ['org-1', 'req-1', null]);
      assertEquals((rec.p_read_back as Record<string, unknown>).payable, 'Creditors - EPC');
      assertEquals(JSON.stringify(r.calls.map((c) => c.url.toString())).includes('org-other'), false);
    });
  }

  it('AC-ECX-021 a Project Manager is refused before the database or the ERP is asked', async () => {
    const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Creditors - EPC' } }, { role: 'Project Manager' });
    assertEquals(r.res.status, 403);
    assertEquals(rpcCall(r.calls, 'request_company_defaults').length, 0);
    assertEquals(erpCalls(r.calls).length, 0);
  });

  it('AC-ECX-021 a choice the database refuses reaches the ERP not at all, and the reason is shown', async () => {
    const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Debtors - EPC' } },
      { request: () => pgError('22023', 'Debtors - EPC is not a payable account, so it cannot be the vendor payable account.') });
    assertEquals(r.res.status, 400);
    assertMatch(String(r.json.message), /not a payable account/);
    assertEquals(erpCalls(r.calls).length, 0);
  });

  it('AC-ECX-020 a wrong-type account the stale mirror let through is refused by the ERP record check, with no PUT; the refusal is recorded', async () => {
    const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Debtors - EPC' } });
    assertEquals(r.res.status, 422);
    assertEquals(puts(r.calls).length, 0);
    assertMatch(String(resultArgs(r.calls)[0].p_rejection), /not a payable account/);
  });

  it('AC-ECX-020 the ERP\'s own refusal (417) is recorded in plain words and nothing is recorded as set', async () => {
    const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Creditors - OTH' } }, { put: bedCase('payable<-other company acct') });
    assertEquals(r.res.status, 422);
    const [rec] = resultArgs(r.calls);
    assertEquals(rec.p_read_back, null);
    assertMatch(String(rec.p_rejection), /does not belong to company/);
    assertEquals(/<strong>/.test(String(r.json.message)), false);
  });

  it('AC-ECX-020 a refusal because the ERP company changed since PMO read it (bed: 417 TimestampMismatchError) is recorded and says reload', async () => {
    const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Creditors - EPC' } }, { put: bedCase('stale modified') });
    assertEquals([r.res.status, r.json.error], [422, 'config-rejected']);
    const reload = 'The company accounts were changed in the ERP after PMO read them, so nothing was saved. Reload and try again.';
    assertEquals(r.json.message, reload);
    const [rec] = resultArgs(r.calls);
    assertEquals([rec.p_read_back, rec.p_rejection], [null, reload]);
  });

  it('AC-ECX-021 a request overtaken by a newer one for the connection is refused when its read-back is recorded, in plain words', async () => {
    const newer = 'A newer change to the company accounts was saved for this connection, so this one was not recorded.';
    const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Creditors - EPC' } },
      { record: () => jsonResponse({ state: 'rejected', reason: newer }) });
    assertEquals([r.res.status, r.json.error, r.json.message], [422, 'config-rejected', newer]);
  });

  it('fail closed: an unreachable ERP records nothing (the request stays pending) and says so', async () => {
    const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Creditors - EPC' } }, { put: 'down' });
    assertEquals(r.res.status, 502);
    assertEquals(resultArgs(r.calls).length, 0);
  });

  it('nothing is written while ERP sync is off for the org', async () => {
    const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Creditors - EPC' } }, { featureEnabled: false });
    assertEquals([r.res.status, r.json.error], [409, 'feature_off']);
    assertEquals(rpcCall(r.calls, 'request_company_defaults').length, 0);
    assertEquals(erpCalls(r.calls).length, 0);
  });

  it('a tier without a writer yet is refused before the database or the ERP is asked', async () => {
    const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'x' } }, { tier: 'odoo' });
    assertEquals(r.res.status, 400);
    assertEquals(rpcCall(r.calls, 'request_company_defaults').length, 0);
    assertEquals(erpCalls(r.calls).length, 0);
  });

  it('#3793 an account past the 1,000-row cap is still offered', async () => {
    const r = await call({ setupAction: 'company-defaults-options' }, { role: 'Finance', extraAccounts: 1500 });
    assertEquals((r.json.options as Record<string, unknown>).payable, ['Creditors - EPC']);
  });

  it('the options read lists the company\'s cost centres from the ERP into the mirror and offers each slot only accounts of its kind', async () => {
    const r = await call({ setupAction: 'company-defaults-options' }, { role: 'Finance' });
    assertEquals(r.res.status, 200);
    const mirror = rpcCall(r.calls, 'replace_erp_cost_centre_mirror')[0].bodyJson as Record<string, unknown>;
    assertEquals([mirror.p_org_id, mirror.p_company], ['org-1', COMPANY]);
    assertEquals(mirror.p_rows, [{ name: 'Main - EPC', isGroup: false, disabled: false }, { name: 'ECX Probe Co - EPC', isGroup: true, disabled: false }]);
    const filters = new URL(erpCalls(r.calls).find((c) => c.url.pathname === '/api/resource/Cost%20Center')!.url).searchParams.get('filters');
    assertEquals(JSON.parse(filters!), [['company', '=', COMPANY]]);
    assertEquals(r.json.options, {
      payable: ['Creditors - EPC'], cash: ['Cash - EPC'], bank: ['Probe Bank A - EPC'], expense: ['Cost of Goods Sold - EPC'], cost_centre: ['Main - EPC'],
    });
    const reads = restCall(r.calls, 'erp_account_mirror');
    assertEquals(reads[0].url.searchParams.get('org_id'), 'eq.org-1');
    assertEquals(reads[0].url.searchParams.get('company'), `eq.${COMPANY}`);
    assertEquals(erpCalls(r.calls).every((c) => c.method === 'GET'), true);
    assertEquals(r.json.pending, false);
  });

  it('the options read says when a request for the connection is still pending, so Save waits for it', async () => {
    const r = await call({ setupAction: 'company-defaults-options' }, { pending: true });
    assertEquals([r.res.status, r.json.pending], [200, true]);
    const [read] = restCall(r.calls, 'erp_company_default_requests');
    assertEquals([read.url.searchParams.get('org_id'), read.url.searchParams.get('external_tier'), read.url.searchParams.get('state')],
      ['eq.org-1', 'eq.erpnext', 'eq.pending']);
    assertEquals(read.url.searchParams.get('company'), `eq.${COMPANY}`);
    const since = Date.parse(read.url.searchParams.get('requested_at')!.replace(/^gte\./, ''));
    assertEquals(Math.abs(Date.now() - PENDING_SAVE_WINDOW_MS - since) < 60_000, true);   // a long-stuck request does not count
  });
});

// #2425: saves for one connection run one at a time, on the expiring lease of migration 0490.
const SECOND = 'Creditors Two - EPC';
const leaseArgs = (calls: FetchCall[], fn: 'claim_ops_job_lease' | 'release_ops_job_lease') => rpcCall(calls, fn).map((c) => c.bodyJson as Record<string, unknown>);
const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One connection as the database and the ERP hold it: the lease (0490), the request order and the recorded defaults (0910), the ERP company. */
function connection() {
  const FIELD: Record<string, string> = { payable: 'default_payable_account', expense: 'default_expense_account', cash: 'default_cash_account', bank: 'default_bank_account', cost_centre: 'cost_center' };
  const s = {
    erp: { name: COMPANY, default_payable_account: null, default_expense_account: null, default_cash_account: null, default_bank_account: null, cost_center: null } as Record<string, unknown>,
    pmo: null as Record<string, unknown> | null,
    holder: null as unknown,
    requests: 0,
  };
  const firstAsked = Promise.withResolvers<void>();
  const accounts: Record<string, Record<string, unknown>> = {
    ...ACCOUNTS,
    [SECOND]: { ...ACCOUNTS['Creditors - EPC'], name: SECOND },
    'Cash - EPC': { name: 'Cash - EPC', company: COMPANY, is_group: 0, disabled: 0, root_type: 'Asset', account_type: 'Cash' },
  };
  const own: MockRoute[] = [
    supabaseRpc('claim_ops_job_lease', (c) => {
      if (s.holder !== null) return jsonResponse(false);
      s.holder = (c.bodyJson as { p_holder: string }).p_holder;
      return jsonResponse(true);
    }),
    supabaseRpc('release_ops_job_lease', (c) => {
      const mine = s.holder === (c.bodyJson as { p_holder: string }).p_holder;
      if (mine) s.holder = null;
      return jsonResponse(mine);
    }),
    supabaseRpc('request_company_defaults', (c) => {
      firstAsked.resolve();
      return jsonResponse({ id: `req-${++s.requests}`, company: COMPANY, values: (c.bodyJson as { p_values: unknown }).p_values });
    }),
    supabaseRpc('record_company_defaults_result', (c) => {
      const a = c.bodyJson as { p_request_id: string; p_read_back: Record<string, unknown> | null };
      if (a.p_read_back === null || a.p_request_id !== `req-${s.requests}`) return jsonResponse({ state: 'rejected', reason: 'A newer change was saved.' });
      s.pmo = Object.fromEntries(Object.entries(a.p_read_back).map(([slot, v]) => [FIELD[slot], v]));
      return jsonResponse({ state: 'applied' });
    }),
    { label: 'erp-account', method: 'GET', host: ERP, pathname: /^\/api\/resource\/Account\//, response: (c) =>
      jsonResponse({ data: accounts[decodeURIComponent(c.url.pathname.slice('/api/resource/Account/'.length))] }) },
    { label: 'erp-company-get', method: 'GET', host: ERP, pathname: `/api/resource/Company/${encodeURIComponent(COMPANY)}`, response: () => jsonResponse({ data: s.erp }) },
    { label: 'erp-company-put', method: 'PUT', host: ERP, pathname: `/api/resource/Company/${encodeURIComponent(COMPANY)}`, response: async (c) => {
      const change = c.bodyJson as Record<string, unknown>;
      if (change.default_payable_account === 'Creditors - EPC') await after(100);   // the first save's write is slow, so the second could overtake it
      s.erp = { ...s.erp, ...change };
      return jsonResponse({ data: s.erp });
    } },
  ];
  return { s, firstAsked: firstAsked.promise, routes: [...own, ...routes({}, { company: {} })] };
}

describe('#2425 saves of the company defaults for one connection run one at a time', () => {
  for (const [label, second] of [['the same account', { payable: SECOND }], ['different accounts', { cash: 'Cash - EPC' }]] as const) {
    it(`two saves fired together that set ${label} leave PMO and the ERP holding the same defaults`, async () => {
      const { s, firstAsked, routes: all } = connection();
      const jwt = await auth.mintJwt({ sub: 'user-1' });
      const save = (values: Record<string, string>) => handleSetCompanyRequest(
        createAuthedRequest('http://edge.test/set-company', { tier: 'erpnext', setupAction: 'set-company-defaults', values }, jwt));
      await withFetchMock(all, async () => {
        const first = save({ payable: 'Creditors - EPC' });
        await firstAsked;   // the second save starts while the first is still writing
        const answers = await Promise.all([first, save(second)]);
        assertEquals(await Promise.all(answers.map(async (r) => [r.status, (await r.json()).ok])), [[200, true], [200, true]]);
      });
      const { name: _name, ...erp } = s.erp;
      assertEquals(s.pmo, erp);
      assertEquals(s.holder, null);
    });
  }

  it('the turn belongs to one org and one ERP, and outlives the longest run of the function', async () => {
    const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Creditors - EPC' }, orgId: 'org-other' });
    const [claim] = leaseArgs(r.calls, 'claim_ops_job_lease');
    assertEquals([claim.p_job, claim.p_ttl], ['company-defaults:org-1:erpnext', '7 minutes']);
    assertEquals(leaseArgs(r.calls, 'release_ops_job_lease'), [{ p_job: claim.p_job, p_holder: claim.p_holder }]);
  });

  it('a save that waited and got no turn is refused in plain words, before the database or the ERP is asked', async () => {
    const realSetTimeout = globalThis.setTimeout;
    using _wait = stub(globalThis, 'setTimeout', ((run: () => void) => realSetTimeout(run, 0)) as unknown as typeof setTimeout);   // the wait itself is not under test
    const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Creditors - EPC' } }, { claim: () => jsonResponse(false) });
    assertEquals([r.res.status, r.json.error, r.json.message], [422, 'config-rejected', SAVE_IN_PROGRESS]);
    assertEquals(leaseArgs(r.calls, 'claim_ops_job_lease').length > 1, true);
    assertEquals(rpcCall(r.calls, 'request_company_defaults').length, 0);
    assertEquals(erpCalls(r.calls).length, 0);
  });

  it('fail closed: a turn that cannot be asked for saves nothing', async () => {
    const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Creditors - EPC' } }, { claim: () => pgError('XX000', 'lease store failed') });
    assertEquals([r.res.status, r.json.message], [500, 'The request could not be completed']);
    assertEquals(rpcCall(r.calls, 'request_company_defaults').length, 0);
    assertEquals(erpCalls(r.calls).length, 0);
  });

  const failures: Array<[string, Opts, number]> = [
    ['the database refuses the choice', { request: () => pgError('22023', 'Choose at least one company default.') }, 400],
    ['the ERP cannot be reached', { put: 'down' }, 502],
    ['the ERP refuses the change', { put: bedCase('stale modified') }, 422],
    ['the result cannot be recorded', { record: () => pgError('XX000', 'record failed') }, 500],
  ];
  for (const [label, o, status] of failures) {
    it(`the turn is given back when ${label}`, async () => {
      const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Creditors - EPC' } }, o);
      assertEquals(r.res.status, status);
      const [claim] = leaseArgs(r.calls, 'claim_ops_job_lease');
      assertEquals(leaseArgs(r.calls, 'release_ops_job_lease'), [{ p_job: claim.p_job, p_holder: claim.p_holder }]);
    });
  }

  it('a turn that could not be given back does not turn a finished save into a failure', async () => {
    const r = await call({ setupAction: 'set-company-defaults', values: { payable: 'Creditors - EPC' } }, { release: () => pgError('XX000', 'release failed') });
    assertEquals([r.res.status, r.json.ok], [200, true]);
  });
});

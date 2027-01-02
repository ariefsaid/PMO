/**
 * #2558 — two refusals of the ERPNext transaction path, proven through the SHIPPED served `adapter-dispatch` handler
 * (index.ts via the Deno.serve stub) with `globalThis.fetch` mocked:
 *   1. A connection that names no ERP company: the document is refused as `erp-company-unset` (422, naming the setting),
 *      and ERPNext receives no write and no cancel.
 *   2. An amendment whose replacement is invalid: it is refused before the existing document is cancelled, so ERPNext
 *      receives no write and no cancel.
 * Every refusal has a control: the same command with a company, or with a valid replacement, does reach ERPNext. A
 * timesheet has no amendment through this handler (no caller may name its ERP document), so part 2 covers purchases
 * and payments, and one test pins that a timesheet amendment never reaches ERPNext.
 */
import { describe, it } from '@std/testing/bdd';
import { assert, assertEquals } from '@std/assert';
import {
  createJwtAuthority, createTestJwksResolver, installEdgeEnv, jsonResponse, supabaseRpc, supabaseSelect, withFetchMock,
  type FetchCall, type MockRoute,
} from '../_shared/testing/edgeTestKit.ts';
import { COMPANY, ERP_HOST, ERP_SITE_URL, installErpCredentials, SECRET_REF } from './bfyServedFixture.ts';
import { eqParam, nullObjectResponse, objectResponse } from './billOrderLinkFixture.ts';

const env = installEdgeEnv();
Deno.env.set('SUPABASE_ANON_KEY', 'test-anon-key');
const restoreCreds = installErpCredentials();
const auth = await createJwtAuthority(env.SUPABASE_URL);

let servedHandler: ((req: Request) => Promise<Response>) | null = null;
(Deno as unknown as { serve: (h: unknown) => unknown }).serve = (h: unknown) => {
  servedHandler = h as (req: Request) => Promise<Response>;
  return { finished: Promise.resolve() };
};
const { setTestJwks } = await import('./index.ts');
setTestJwks(createTestJwksResolver(auth));
addEventListener('unload', () => {
  restoreCreds();
  env.restore();
});

const ORG_ID = '25580000-0000-4000-8000-000000000001';
const USER_ID = '25580000-0000-4000-8000-000000000002';
const PROC_ID = '25580000-0000-4000-8000-000000000003';
const VENDOR_ID = '25580000-0000-4000-8000-000000000004';
const BILL_ID = '25580000-0000-4000-8000-000000000005';
const RECORD_ID = '25580000-0000-4000-8000-000000000006';
const PROJECT_ID = '25580000-0000-4000-8000-000000000007';
const EMPLOYEE_ID = '25580000-0000-4000-8000-000000000008';
const KEY = '25580000-0000-4000-8000-000000000009';
const EXISTING = 'ERP-DOC-1';
const TAX_TEMPLATE = 'Purchase VAT';

const DOCTYPES = {
  'purchase-request': 'Material Request', rfq: 'Request for Quotation', quotation: 'Supplier Quotation',
  'purchase-order': 'Purchase Order', 'goods-receipt': 'Purchase Receipt', 'purchase-invoice': 'Purchase Invoice',
  payment: 'Payment Entry', timesheet: 'Timesheet',
} as const;
type Kind = keyof typeof DOCTYPES;
const KINDS = Object.keys(DOCTYPES) as Kind[];

/** The totals PMO needs on a bill it reads back. */
const BILL_TOTALS = { grand_total: 100, total_taxes_and_charges: 0, taxes_and_charges_deducted: 0, outstanding_amount: 100 };

interface World {
  /** `external_org_bindings.config.company`; `undefined` leaves the setting out. */
  company?: unknown;
  /** The record is already in ERPNext as EXISTING, submitted. */
  mapped?: boolean;
  /** The purchase's own lines. */
  caseItems?: Array<Record<string, unknown>>;
  /** ERPNext's default purchase tax template carries a row PMO refuses. */
  badDefaultTax?: boolean;
}

const LINE = { item_code: 'DEMO-ITEM', qty: 1, rate: 100, schedule_date: '2026-11-20' };

/** The record a caller sends. The purchase's own lines fill an order, a receipt and a bill. */
function recordOf(kind: Kind): Record<string, unknown> {
  const base = { id: RECORD_ID, erp_doc_kind: kind };
  if (kind === 'timesheet') return base;
  if (kind === 'payment') {
    return { ...base, procurementId: PROC_ID, invoiceId: BILL_ID, supplier: VENDOR_ID, paid_amount: 100, date: '2026-11-20' };
  }
  if (kind === 'purchase-request' || kind === 'rfq' || kind === 'quotation') return { ...base, procurementId: PROC_ID, vendorId: VENDOR_ID, items: [LINE] };
  return { ...base, procurementId: PROC_ID };
}

function routes(unexpected: FetchCall[], world: World): MockRoute[] {
  let outbox: Record<string, unknown> | null = null;
  return [
    supabaseSelect('profiles', (call) =>
      call.url.searchParams.has('role') ? jsonResponse([{ id: USER_ID }]) : objectResponse({ org_id: ORG_ID })),
    supabaseRpc('domain_owned_by_tier', () => jsonResponse(true)),
    supabaseRpc('org_has_active_erpnext_binding', () => jsonResponse(true)),
    supabaseRpc('actor_authorization_state', () => jsonResponse({ role: 'Admin', active: true })),
    supabaseRpc('pre_cutover_procurement', () => jsonResponse(false)),
    supabaseRpc('payment_request_erp_bill_refusal', () => jsonResponse(null)), // no payment request on this purchase
    supabaseRpc('linked_step_state', () => jsonResponse('new_step')),
    supabaseRpc('record_only_step_refusal', () => jsonResponse(null)),
    supabaseRpc('procurement_gate_violation', () => jsonResponse(null)),
    supabaseRpc('payment_request_payer_refusal', () => jsonResponse(null)), // no payment request on this purchase
    supabaseRpc('procurement_payment_allowed', () => jsonResponse(null)),
    supabaseRpc('procurement_amount_approver', () => jsonResponse(false)),
    supabaseSelect('payments', (call) => call.method === 'GET' && call.url.searchParams.get('select') === 'procurement_id,invoice_id' ? objectResponse({ procurement_id: PROC_ID, invoice_id: BILL_ID }) : jsonResponse([])),
    supabaseRpc('procurement_payment_within_ceiling', () => jsonResponse([{ ok: true, reason: null, billed_net: 100, approved_amount: 100 }])),
    supabaseRpc('approved_timesheet_for_push', () => jsonResponse([{
      timesheet_id: RECORD_ID, user_id: USER_ID, approved_at: '2026-11-20T10:00:00.000000+00:00',
      entries: [{ project_id: PROJECT_ID, entry_date: '2026-11-20', hours: '2.50', project_org_id: ORG_ID }],
    }])),
    supabaseRpc('read_vault_secret', () => jsonResponse(null)),
    supabaseSelect('external_org_bindings', () => objectResponse({
      site_url: ERP_SITE_URL, secret_ref: SECRET_REF, activated_at: '2026-01-01T00:00:00+00:00', version_major: 15,
      config: {
        ...(world.company === undefined ? {} : { company: world.company }),
        default_cash_account: 'Cash - DEMO', default_payable_account: 'Creditors - DEMO',
        default_activity_type: 'Execution', project_map: { [PROJECT_ID]: 'PROJ-0001' },
      },
    })),
    supabaseSelect('organizations', () => objectResponse({ default_currency: 'IDR', default_timezone: 'Asia/Jakarta' })),
    supabaseSelect('procurements', () => objectResponse({
      id: PROC_ID, org_id: ORG_ID, vendor_id: VENDOR_ID, project_id: null, status: 'Vendor Invoiced',
      approved_by_id: null, amount_approved_by_id: null, approved_total_value: null,
    })),
    supabaseSelect('companies', () => objectResponse({ id: VENDOR_ID, org_id: ORG_ID })),
    supabaseSelect('procurement_invoices', () => objectResponse({
      org_id: ORG_ID, procurement_id: PROC_ID, erp_outstanding_amount: 100, vi_number: 'BILL-1', currency: 'IDR',
    })),
    supabaseSelect('procurement_items', () => jsonResponse(world.caseItems ?? [{ name: 'DEMO-ITEM', quantity: 1, rate: 100, description: null }])),
    supabaseSelect('purchase_orders', () => jsonResponse([])),
    supabaseSelect('procurement_erp_links', () => jsonResponse([])),
    supabaseSelect('erp_employees', () => objectResponse({ id: EMPLOYEE_ID, employee_number: 'E-1', org_id: ORG_ID })),
    supabaseSelect('external_refs', (call) => {
      const name = {
        [VENDOR_ID]: 'Supplier:Demo Supplier', [BILL_ID]: 'BILL-1', [EMPLOYEE_ID]: 'Employee:HR-EMP-1',
        ...(world.mapped ? { [RECORD_ID]: EXISTING } : {}),
      }[eqParam(call, 'pmo_record_id') ?? ''];
      return name ? objectResponse({ external_record_id: name }) : nullObjectResponse();
    }),
    { label: 'outbox read', method: 'GET', pathname: '/rest/v1/external_command_outbox',
      response: () => outbox ? objectResponse(outbox) : nullObjectResponse() },
    { label: 'outbox insert', method: 'POST', pathname: '/rest/v1/external_command_outbox',
      response: (call) => {
        outbox = { id: 'outbox-1', external_record_id: null, canonical: null, claim_generation: 0,
          ...(call.bodyJson as Record<string, unknown>), state: 'pending' };
        return objectResponse(outbox);
      } },
    { label: 'outbox update', method: 'PATCH', pathname: '/rest/v1/external_command_outbox', response: () => jsonResponse([{ id: 'outbox-1' }]) },
    ...['insert_procurement_outbox_pending', 'insert_timesheet_outbox_pending'].map((fn) => supabaseRpc(fn, (call) => {
      const a = call.bodyJson as Record<string, unknown>;
      outbox = { id: 'outbox-1', domain: fn.includes('timesheet') ? 'timesheets' : 'procurement', pmo_record_id: a.p_record_id,
        idempotency_key: a.p_key, state: 'pending', external_record_id: null, canonical: null, claim_generation: 0,
        payload: a.p_payload, payload_digest: a.p_digest };
      return objectResponse(outbox);
    })),
    supabaseRpc('claim_outbox_for_commit', () => jsonResponse({ ...outbox, state: 'committing', claim_generation: 1 })),
    supabaseRpc('fail_outbox_setup_refusal', () => jsonResponse(1)),
    supabaseRpc('record_outbox_ref', () => jsonResponse(1)),
    supabaseRpc('confirm_outbox', () => jsonResponse(1)),
    supabaseRpc('surface_action_required', () => jsonResponse(null)),
    { label: 'PMO mirrors', response: () => jsonResponse([]),
      pathname: /^\/rest\/v1\/(purchase_requests|rfqs|procurement_quotations|purchase_orders|procurement_receipts|procurement_invoices|payments|timesheet_erp_mirror|notifications)$/ },
    { label: 'ERP items', method: 'GET', host: ERP_HOST, pathname: '/api/resource/Item',
      response: () => jsonResponse({ data: [{ name: 'DEMO-ITEM', disabled: 0, is_sales_item: 0, is_purchase_item: 1 }] }) },
    { label: 'ERP default purchase tax template', method: 'GET', host: ERP_HOST, pathname: '/api/resource/Purchase%20Taxes%20and%20Charges%20Template',
      response: () => jsonResponse({ data: world.badDefaultTax ? [{ name: TAX_TEMPLATE }] : [] }) },
    { label: 'ERP purchase tax template', method: 'GET', host: ERP_HOST, pathname: `/api/resource/Purchase%20Taxes%20and%20Charges%20Template/${encodeURIComponent(TAX_TEMPLATE)}`,
      response: () => jsonResponse({ data: { name: TAX_TEMPLATE, company: COMPANY, disabled: 0, taxes: [{ charge_type: 'Actual', account_head: 'VAT - DEMO', rate: 0 }] } }) },
    { label: 'ERP document list', method: 'GET', host: ERP_HOST, pathname: /^\/api\/resource\/[^/]+$/, response: () => jsonResponse({ data: [] }) },
    // Reads and writes both succeed: a guard that let a write through would be seen here, never masked by an ERPNext error.
    { label: 'ERP document', host: ERP_HOST, pathname: /^\/api\/resource\/[^/]+(\/[^/]+)?$/,
      response: (call) => jsonResponse({ data: { ...(call.bodyJson as Record<string, unknown> | undefined),
        name: call.method === 'POST' ? 'ERP-DOC-2' : decodeURIComponent(call.url.pathname.split('/').at(-1)!),
        docstatus: call.method === 'POST' ? 0 : 1, modified: '2026-11-20 00:00:00', ...BILL_TOTALS } }) },
    { label: 'unexpected', response: (call) => { unexpected.push(call); return jsonResponse({ message: 'unmocked' }, { status: 404 }); } },
  ];
}

async function dispatch(world: World, operation: string, record: Record<string, unknown>) {
  const unexpected: FetchCall[] = [];
  const result = await withFetchMock(routes(unexpected, world), async ({ calls }) => {
    const jwt = await auth.mintJwt({ sub: USER_ID });
    const res = await servedHandler!(new Request('http://edge.test/adapter-dispatch', {
      method: 'POST',
      headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json' },
      body: JSON.stringify({ domain: record.erp_doc_kind === 'timesheet' ? 'timesheets' : 'procurement', operation, idempotencyKey: KEY, record }),
    }));
    return { status: res.status, body: await res.json() as { error?: string; message?: string }, calls };
  });
  assertEquals(unexpected.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`), [], 'every request is mocked');
  /** Every request that could change ERPNext: a create, an edit, a submit, a cancel or a delete. */
  const erpWrites = result.calls.filter((c) => c.url.host === ERP_HOST && c.method !== 'GET')
    .map((c) => ({ method: c.method, path: decodeURIComponent(c.url.pathname), body: c.bodyJson as Record<string, unknown> }));
  return { ...result, erpWrites };
}

/** The two ways a caller changes a submitted ERPNext document; both cancel it and post a replacement. */
const AMENDMENTS = [['transition', { verb: 'amend' }], ['update', {}]] as const;
const amendmentOf = (kind: Kind, extra: Record<string, unknown>) => ({ ...recordOf(kind), externalRecordId: EXISTING, ...extra });

function assertCompanyRefusal(r: Awaited<ReturnType<typeof dispatch>>, kind: Kind) {
  assertEquals(r.erpWrites, [], 'ERPNext received no write and no cancel');
  assertEquals(r.status, 422, JSON.stringify(r.body));
  assertEquals(r.body.error, 'erp-company-unset');
  assertEquals(r.body.message, `${DOCTYPES[kind]}: set the ERP company in Administration → Integrations before sending this document`);
  const failed = r.calls.filter((c) => c.url.pathname === '/rest/v1/rpc/fail_outbox_setup_refusal');
  assertEquals(failed.length, 1, 'the saved command is failed once as a setup refusal, so no automatic retry sends it');
  assert(String((failed[0].bodyJson as { p_error?: unknown }).p_error).startsWith('erp-company-unset: '));
}

describe('#2558 a connection with no ERP company through the served adapter-dispatch', () => {
  for (const kind of KINDS) {
    it(`a new ${kind} is refused as erp-company-unset, with no ERPNext write`, async () => {
      for (const company of [undefined, '   ']) {
        const r = await dispatch({ company }, 'create', recordOf(kind));
        assertCompanyRefusal(r, kind);
        if (kind === 'timesheet') {
          const mirror = r.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/rest/v1/timesheet_erp_mirror')
            .map((c) => c.bodyJson as { push_state?: string; push_error?: string });
          assertEquals(mirror.map((m) => m.push_state), ['held'], 'the timesheet waits for an Admin');
          assert(mirror[0].push_error?.startsWith('erp-company-unset: '), 'the screen reads its text from this code');
        }
      }
    });

    it(`control: the same ${kind} on a connection with a company is posted to that company`, async () => {
      const r = await dispatch({ company: COMPANY }, 'create', recordOf(kind));
      assertEquals(r.status, 200, JSON.stringify(r.body));
      const posts = r.erpWrites.filter((w) => w.method === 'POST');
      assertEquals(posts.map((p) => [p.path, p.body.company]), [[`/api/resource/${DOCTYPES[kind]}`, COMPANY]]);
    });
  }

  for (const kind of KINDS.filter((k) => k !== 'timesheet')) {
    for (const [operation, extra] of AMENDMENTS) {
      it(`an amendment (${operation}) of a submitted ${kind} is refused with the existing document still live`, async () => {
        assertCompanyRefusal(await dispatch({ mapped: true }, operation, amendmentOf(kind, extra)), kind);
      });
    }
  }
});

describe('#2558 an amendment with an invalid replacement through the served adapter-dispatch', () => {
  const NO_LINES = 'requires at least one line item';
  const cases: Array<{ kind: Kind; what: string; change: Record<string, unknown>; world?: World; message: string }> = [
    ...KINDS.filter((k) => k !== 'timesheet' && k !== 'payment')
      .map((kind) => ({ kind, what: 'no lines', change: { items: [] }, world: { caseItems: [] }, message: NO_LINES })),
    { kind: 'purchase-invoice', what: 'a default tax row PMO cannot send', change: {}, world: { badDefaultTax: true }, message: `"${TAX_TEMPLATE}" has a "Actual" row` },
    { kind: 'payment', what: 'an amount of zero', change: { paid_amount: 0 }, message: 'must be a positive figure' },
    { kind: 'payment', what: 'no date', change: { date: null }, message: 'date is required' },
  ];
  for (const [operation, extra] of AMENDMENTS) {
    for (const { kind, what, change, world, message } of cases) {
      it(`${operation}: a ${kind} with ${what} is refused before the cancel, with no ERPNext write`, async () => {
        const r = await dispatch({ company: COMPANY, mapped: true, ...world }, operation, amendmentOf(kind, { ...extra, ...change }));
        assertEquals(r.erpWrites, [], 'ERPNext received no write and no cancel');
        assertEquals(r.status, 422, JSON.stringify(r.body));
        assertEquals(r.body.error, 'commit-rejected');
        assert(r.body.message?.includes(message), r.body.message);
        assert(!r.body.message?.includes('CANCELLED'), r.body.message);
      });
    }

    for (const kind of KINDS.filter((k) => k !== 'timesheet')) {
      it(`control: ${operation} of a ${kind} with a valid replacement cancels, then posts it`, async () => {
        const r = await dispatch({ company: COMPANY, mapped: true }, operation, amendmentOf(kind, extra));
        assertEquals(r.status, 200, JSON.stringify(r.body));
        const doc = `/api/resource/${DOCTYPES[kind]}`;
        assertEquals(r.erpWrites.slice(0, 2).map((w) => [w.method, w.path, w.body.docstatus, w.body.amended_from]),
          [['PUT', `${doc}/${EXISTING}`, 2, undefined], ['POST', doc, undefined, EXISTING]]);
      });
    }

    it(`${operation}: a timesheet amendment never reaches ERPNext`, async () => {
      for (const target of [{ externalRecordId: EXISTING }, {}]) {
        const r = await dispatch({ company: COMPANY, mapped: true }, operation, { ...recordOf('timesheet'), ...extra, ...target });
        assertEquals(r.erpWrites, []);
        assertEquals([r.status, r.body.error], [422, 'commit-rejected'], JSON.stringify(r.body));
      }
    });
  }
});

/**
 * The ERP bill of an approved payment request, through the SHIPPED served `adapter-dispatch` handler with `globalThis.fetch` mocked. ERPNext and
 * the two functions of the database are test doubles; the outbox double keeps its rows between two presses, like the table does.
 */
import { describe, it } from '@std/testing/bdd';
import { assert, assertEquals } from '@std/assert';
import { createJwtAuthority, createTestJwksResolver, installEdgeEnv, jsonResponse, supabaseRpc, withFetchMock, type FetchCall, type MockRoute } from '../_shared/testing/edgeTestKit.ts';
import { installErpCredentials, ERP_HOST, ERP_SITE_URL } from './bfyServedFixture.ts';
import { ORG_ID, PROC_ID, supabaseBillRoutes, USER_ID } from './billOrderLinkFixture.ts';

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
addEventListener('unload', () => { restoreCreds(); env.restore(); });

const REQUEST = '77777777-7777-4777-8777-777777777777';
const OTHER = '88888888-8888-4888-8888-888888888888';
const ERP_PI = 'ACC-PINV-2026-00777';
const FACTS = { request_id: REQUEST, procurement_id: PROC_ID, amount: 300000, tax_treatment: 'exclusive', tax_amount: 0, withheld_type: null, withheld_amount: 0,
  invoice_number: 'INV-777', invoice_date: '2026-12-01', currency: 'IDR', description: 'First half' };
const PI_HEADER = { name: ERP_PI, docstatus: 1, grand_total: 300000, total_taxes_and_charges: 0, taxes_and_charges_deducted: 0, outstanding_amount: 300000, taxes_and_charges: '' };

interface World {
  facts?: { status: number; body: unknown };
  /** The purchase was made by the request: one line with its description, which is no ERP item. */
  ownPurchase?: boolean;
  /** ERPNext refuses the next insert. */
  refuseInsert?: boolean;
  /** The link function fails once. */
  linkFails?: boolean;
  outbox: Map<string, Record<string, unknown>>;
  invoices: Map<string, Record<string, unknown>>;
  /** What linked_step_state answers. */
  step: string;
  /** What payment_request_erp_bill_refusal answers: null lets the bill go on. */
  billRefusal?: string | null;
  /** The outbox refuses the next insert. */
  refuseStore?: boolean;
  /** The history refuses each write. */
  historyFails?: boolean;
  /** Each write in its order: 'stored', 'history' or 'erp'. */
  order: string[];
}
const newWorld = (over: Partial<World> = {}): World => ({ outbox: new Map(), invoices: new Map(), step: 'new_step', order: [], ...over });
const keyOf = (call: FetchCall) => `${call.url.searchParams.get('pmo_record_id')?.slice(3)}|${call.url.searchParams.get('idempotency_key')?.slice(3)}`;

function routes(unexpected: FetchCall[], w: World): MockRoute[] {
  const one = (row: unknown) => row
    ? jsonResponse(row, { headers: { 'content-type': 'application/vnd.pgrst.object+json' } }) : new Response('null', { status: 200, headers: { 'content-type': 'application/json' } });
  const current = () => [...w.outbox.values()][0];
  const outboxRow = (body: Record<string, unknown>): Record<string, unknown> => ({ ...body, id: `outbox-${w.outbox.size + 1}`, state: 'pending', external_record_id: null, canonical: null, claim_generation: 0 });
  return [
    supabaseRpc('payment_request_erp_bill_facts', () => jsonResponse(w.facts?.body ?? FACTS, { status: w.facts?.status ?? 200 })),
    supabaseRpc('payment_request_link_erp_bill', () => {
      if (!w.linkFails) return jsonResponse(null);
      w.linkFails = false;
      return jsonResponse({ code: '57014', message: 'canceling statement' }, { status: 500 });
    }),
    supabaseRpc('payment_request_erp_bill_refusal', () => jsonResponse(w.billRefusal ?? null)),
    { label: 'history', method: 'POST', pathname: '/rest/v1/payment_request_events', response: () => {
      w.order.push('history');
      return w.historyFails ? jsonResponse({ code: '57014', message: 'canceling statement' }, { status: 500 }) : new Response(null, { status: 201 });
    } },
    supabaseRpc('linked_step_state', () => jsonResponse(w.step)),
    { label: 'outbox read', method: 'GET', pathname: '/rest/v1/external_command_outbox',
      response: (call) => one(call.url.searchParams.has('id') ? current() : w.outbox.get(keyOf(call))) },
    supabaseRpc('insert_procurement_outbox_pending', (call) => {
      if (w.refuseStore) return jsonResponse({ code: 'P0001', message: 'the purchase changed' }, { status: 400 });
      w.order.push('stored');
      const a = call.bodyJson as Record<string, unknown>;
      const row = outboxRow({ org_id: a.p_org, domain: 'procurement', pmo_record_id: a.p_record_id, idempotency_key: a.p_key, external_tier: a.p_tier, operation: a.p_operation,
        payload: a.p_payload, payload_digest: a.p_digest, actor_user_id: a.p_actor });
      w.outbox.set(`${row.pmo_record_id}|${row.idempotency_key}`, row);
      return one(row);
    }),
    { label: 'outbox insert', method: 'POST', pathname: '/rest/v1/external_command_outbox', response: (call) => {
      if (w.refuseStore) return jsonResponse({ code: 'P0001', message: 'the purchase changed' }, { status: 400 });
      w.order.push('stored');
      const row = outboxRow(call.bodyJson as Record<string, unknown>);
      w.outbox.set(`${row.pmo_record_id}|${row.idempotency_key}`, row);
      return one(row);
    } },
    { label: 'outbox update', method: 'PATCH', pathname: '/rest/v1/external_command_outbox', response: (call) => {
      Object.assign(current(), call.bodyJson as Record<string, unknown>);
      return jsonResponse([{ id: 'outbox-1' }]);
    } },
    supabaseRpc('claim_outbox_for_commit', () => {
      const row = current();
      Object.assign(row, { state: 'committing', claim_generation: Number(row.claim_generation) + 1 });
      return jsonResponse(row);
    }),
    supabaseRpc('confirm_outbox', () => { current().state = 'confirmed'; return jsonResponse(1); }),
    { label: 'invoice mirror insert', method: 'POST', pathname: '/rest/v1/procurement_invoices', response: (call) => {
      const row = call.bodyJson as Record<string, unknown>;
      if (w.invoices.has(String(row.id))) return jsonResponse({ code: '23505', message: 'duplicate key value violates unique constraint' }, { status: 409 });
      w.invoices.set(String(row.id), row);
      w.step = 'already_in_erp';
      return new Response(null, { status: 201 });
    } },
    { label: 'ERP Item catalog', host: ERP_HOST, pathname: '/api/resource/Item', response: () => jsonResponse({ data: [
      { name: 'DEMO-ITEM', disabled: 0, is_sales_item: 0, is_purchase_item: 1 }, { name: 'FREIGHT', disabled: 0, is_sales_item: 0, is_purchase_item: 1 }] }) },
    { label: 'ERP tax templates (none)', host: ERP_HOST, pathname: '/api/resource/Purchase%20Taxes%20and%20Charges%20Template', response: () => jsonResponse({ data: [] }) },
    // The purchase has two lines worth 1,050,000. The request bills 300,000 of it.
    { label: 'purchase lines', method: 'GET', pathname: '/rest/v1/procurement_items', response: () => jsonResponse(w.ownPurchase ? [{ id: 'i1', name: 'First half', quantity: 1, rate: 300000 }] : [
      { id: 'i1', name: 'DEMO-ITEM', item_code: 'DEMO-ITEM', erp_item_code: 'DEMO-ITEM', quantity: 1, rate: 1000000, unit: 'Unit' },
      { id: 'i2', name: 'FREIGHT', item_code: 'FREIGHT', erp_item_code: 'FREIGHT', quantity: 1, rate: 50000, unit: 'Unit' }]) },
    { label: 'ERP bill list / create', host: ERP_HOST, pathname: '/api/resource/Purchase%20Invoice', response: (call) => {
      if (call.method !== 'POST') return jsonResponse({ data: [] });
      w.order.push('erp');
      if (w.refuseInsert) { w.refuseInsert = false; return jsonResponse({ exc_type: 'ValidationError', message: 'closed period' }, { status: 417 }); }
      return jsonResponse({ data: { ...(call.bodyJson as Record<string, unknown>), ...PI_HEADER, docstatus: 0 } });
    } },
    { label: 'ERP bill submit / read', host: ERP_HOST, pathname: /^\/api\/resource\/Purchase%20Invoice\/.+$/, response: () => jsonResponse({ data: PI_HEADER }) },
    ...supabaseBillRoutes({ po: null, site: ERP_SITE_URL, version: 15 }),
    { label: 'unexpected', response: (call) => { unexpected.push(call); return jsonResponse({ message: 'unmocked' }, { status: 404 }); } },
  ];
}

const BILL = { id: REQUEST, erp_doc_kind: 'purchase-invoice', paymentRequestId: REQUEST, procurementId: PROC_ID, amount: 300000 };
async function press(w: World, record: Record<string, unknown> = BILL, key = REQUEST, operation = 'create') {
  const unexpected: FetchCall[] = [];
  return await withFetchMock(routes(unexpected, w), async ({ calls }) => {
    const res = await servedHandler!(new Request('http://edge.test/adapter-dispatch', {
      method: 'POST', headers: { authorization: `Bearer ${await auth.mintJwt({ sub: USER_ID })}`, 'content-type': 'application/json' },
      body: JSON.stringify({ domain: 'procurement', operation, idempotencyKey: key, record }),
    }));
    const body = await res.text();
    const posts = (path: string) => calls.filter((c) => c.method === 'POST' && c.url.pathname === path).map((c) => c.bodyJson as Record<string, unknown>);
    return {
      status: res.status, body, unexpected: unexpected.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`),
      bills: posts('/api/resource/Purchase%20Invoice'), stored: [...posts('/rest/v1/external_command_outbox'), ...posts('/rest/v1/rpc/insert_procurement_outbox_pending')], links: posts('/rest/v1/rpc/payment_request_link_erp_bill'),
      history: posts('/rest/v1/payment_request_events'), steps: posts('/rest/v1/rpc/linked_step_state'),
      asked: posts('/rest/v1/rpc/payment_request_erp_bill_refusal'), erpCalls: calls.filter((c) => c.url.host === ERP_HOST).length,
    };
  });
}

describe('the ERP bill of a payment request through the served adapter-dispatch', () => {
  it('one bill of the request amount goes to the ERP and is linked on the server', async () => {
    const w = newWorld();
    const r = await press(w, { ...BILL, amount: 999999999, items: [{ item_code: 'DEMO-ITEM', qty: 9, rate: 9 }] });
    assertEquals(r.unexpected, [], 'every read is mocked');
    assertEquals(r.status, 200, r.body);
    assertEquals(r.bills.length, 1);
    const lines = r.bills[0].items as Array<Record<string, unknown>>;
    assertEquals(lines.map((l) => [l.qty, l.rate]), [[1, 300000]]);
    assertEquals(r.links, [{ p_request_id: REQUEST, p_invoice_id: REQUEST }]);
    assertEquals(r.history, [{ org_id: ORG_ID, request_id: REQUEST, kind: 'bill_sent', actor_id: USER_ID, data: {} }]);
    assertEquals(w.invoices.size, 1);
  });

  it('a request without an order goes to the ERP as one line on the account of the database, without an item', async () => {
    const w = newWorld({ ownPurchase: true, facts: { status: 200, body: { ...FACTS, expense_account: 'Materials - SC' } } });
    const r = await press(w, { ...BILL, expenseAccount: 'Chosen by the caller', items: [{ item_code: 'DEMO-ITEM', qty: 9, rate: 9 }] });
    assertEquals([r.unexpected, r.status], [[], 200], r.body);
    const [line, ...more] = r.bills[0].items as Array<Record<string, unknown>>;
    assertEquals([line.item_code, line.item_name, line.qty, line.rate, line.expense_account, more], [undefined, 'First half', 1, 300000, 'Materials - SC', []]);
    assertEquals(r.links, [{ p_request_id: REQUEST, p_invoice_id: REQUEST }]);
  });

  it('a failed command is sent again with the same key and the same amounts, and leaves one bill', async () => {
    const w = newWorld({ refuseInsert: true });
    const first = await press(w);
    assert(first.status >= 400, first.body);
    assertEquals([w.outbox.size, w.invoices.size, first.links.length], [1, 0, 0]);
    const second = await press(w);
    assertEquals(second.unexpected, [], 'every read is mocked');
    assertEquals(second.status, 200, second.body);
    assertEquals([second.bills.length, second.stored.length, w.outbox.size, w.invoices.size], [1, 0, 1, 1]);
    assertEquals(second.bills[0], first.bills[0]);
    assertEquals(second.history.map((e) => [e.kind, e.actor_id]), [['bill_sent_again', USER_ID]]);
  });

  it('a retry after the link failed repeats only the link, also when the bill is already recorded', async () => {
    const w = newWorld({ linkFails: true });
    const first = await press(w);
    assert(first.status >= 400, first.body);
    assertEquals([first.bills.length, w.invoices.size, w.step], [1, 1, 'already_in_erp']);
    const second = await press(w);
    assertEquals(second.status, 200, second.body);
    assertEquals([second.bills.length, second.steps.length, w.invoices.size], [0, 0, 1]);
    assertEquals(second.links, [{ p_request_id: REQUEST, p_invoice_id: REQUEST }]);
    const third = await press(w);
    assertEquals([third.status, third.bills.length, w.invoices.size], [200, 0, 1], third.body);
  });

  it('a different command for a recorded bill stays refused', async () => {
    const r = await press(newWorld({ step: 'already_in_erp' }));
    assert(r.status >= 400);
    assert(r.body.includes('step_already_recorded'), r.body);
    assertEquals([r.bills.length, r.stored.length], [0, 0]);
  });

  it('a request id with another key or another record is refused before a read', async () => {
    for (const [record, key] of [[BILL, OTHER], [{ ...BILL, id: OTHER }, REQUEST]] as const) {
      const r = await press(newWorld(), record, key);
      assertEquals(r.status, 422, r.body);
      assertEquals([r.bills.length, r.stored.length, r.history.length], [0, 0, 0]);
    }
  });

  for (const [who, code, sqlstate, http, status] of [
    ['a person who may not send it', 'PR_NOT_HOLDER: this request is not yours to decide', '42501', 403, 403],
    ['a request that does not wait for a bill', 'PR_BAD_STATE: the request does not wait for its bill', '23514', 400, 422],
  ] as const) {
    it(`is refused for ${who}, also when a command is stored`, async () => {
      const w = newWorld({ refuseInsert: true });
      await press(w);
      w.facts = { status: http, body: { code: sqlstate, message: code, details: null, hint: null } };
      const r = await press(w);
      assertEquals(r.status, status, r.body);
      assert(r.body.includes(code), r.body);
      assertEquals([r.bills.length, r.links.length, r.history.length], [0, 0, 0]);
    });
  }

  // ── the rule for each bill command ──
  const DIRECT = { id: OTHER, erp_doc_kind: 'purchase-invoice', procurementId: PROC_ID, items: [{ item_code: 'DEMO-ITEM', qty: 1, rate: 1000000 }] };
  const LINKED = 'PR_BILL_LINKED: a payment request made this bill';
  const ONE = 'PR_ERP_ONE_BILL: the purchase takes one bill in the connected system';

  it('a direct bill that the database lets through goes on as it was sent', async () => {
    const r = await press(newWorld(), DIRECT, OTHER);
    assertEquals(r.status, 200, r.body);
    assertEquals(r.asked, [{ p_org_id: ORG_ID, p_creates: true, p_record_id: OTHER, p_key: OTHER, p_procurement_id: PROC_ID, p_payment_request_id: null }]);
    assertEquals([r.links.length, r.history.length, r.steps.length], [0, 0, 1]);
    assertEquals((r.bills[0].items as unknown[]), [{ item_code: 'DEMO-ITEM', qty: 1, rate: 1000000 }]);
  });

  for (const [what, operation, record, key, refusal] of [
    ['a direct bill on a purchase with a request', 'create', DIRECT, OTHER, ONE],
    ['a direct bill with the key of a request', 'create', DIRECT, REQUEST, LINKED],
    ['a new create of the bill of a request', 'create', { ...DIRECT, id: REQUEST }, OTHER, LINKED],
    ['an update of the bill of a request', 'update', { ...DIRECT, id: REQUEST, externalRecordId: ERP_PI }, OTHER, LINKED],
    ['an amend of the bill of a request', 'transition', { ...DIRECT, id: REQUEST, externalRecordId: ERP_PI, verb: 'amend' }, OTHER, LINKED],
  ] as const) {
    it(`is refused before a command is stored: ${what}`, async () => {
      const r = await press(newWorld({ billRefusal: refusal, step: 'already_in_erp' }), record, key, operation);
      assertEquals(r.status, 422, r.body);
      assertEquals(JSON.parse(r.body), { error: 'commit-rejected', message: refusal });
      assertEquals([r.stored.length, r.erpCalls, r.history.length], [0, 0, 0]);
      assertEquals([r.asked[0].p_record_id, r.asked[0].p_key, r.asked[0].p_creates], [record.id, key, operation === 'create']);
    });
  }

  it('the bill of a request can be cancelled under the rules of every bill', async () => {
    const r = await press(newWorld({ billRefusal: LINKED }), { id: REQUEST, erp_doc_kind: 'purchase-invoice', procurementId: PROC_ID, externalRecordId: ERP_PI, verb: 'cancel' }, OTHER, 'transition');
    assertEquals(r.asked, []);
    assert(!r.body.includes('PR_BILL_LINKED'), r.body);
  });

  it('a queued request bill asks the rule again when it is pressed again, and a bill that is in the ERP does not', async () => {
    const w = newWorld({ refuseInsert: true });
    const first = await press(w);
    assertEquals(first.asked.map((a) => [a.p_creates, a.p_payment_request_id]), [[true, REQUEST]]);
    w.billRefusal = 'PR_ERP_OWNED: a connected system owns purchases in this organisation';
    const refused = await press(w);
    assertEquals([refused.status, refused.erpCalls, refused.history.length], [422, 0, 0], refused.body);
    w.billRefusal = null;
    w.linkFails = true;
    await press(w);
    w.billRefusal = ONE;
    const linked = await press(w);
    assertEquals([linked.status, linked.asked.length, linked.links.length], [200, 0, 1], linked.body);
  });

  // ── the history of a press ──
  it('the history records a bill after its command is stored and before the ERP gets it', async () => {
    const w = newWorld();
    await press(w);
    assertEquals(w.order, ['stored', 'history', 'erp']);
  });
  it('a command that the outbox refuses leaves no event', async () => {
    const r = await press(newWorld({ refuseStore: true }));
    assert(r.status >= 400, r.body);
    assertEquals([r.history.length, r.bills.length], [0, 0]);
  });
  it('a press that the history cannot record reaches no ERP', async () => {
    const r = await press(newWorld({ historyFails: true }));
    assertEquals([r.status, r.bills.length], [422, 0], r.body);
    assert(r.body.includes('payment-request-check-failed'), r.body);
  });
});

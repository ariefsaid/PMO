// @e2e-isolation: serial — links the seed organisation to the shared bench, turns payment requests and the ERPNext release row on, and puts back what it found.
/**
 * AC-PRQ-ERP — payment requests of an organisation whose ERPNext owns the supplier bills, through the REAL served
 * `adapter-dispatch` and a real ERPNext v15 bench. Never `page.route` (money-command rule).
 *
 * Every person signs in with a seeded account and makes the calls of their own screen: the requester sends, each holder
 * decides, the Finance approver sends the bill, another person pays. Every case makes its own purchase and request, so a
 * failed case never hides or causes the result of a later one.
 *
 * Money facts: everything is in IDR, the currency of the bench company. The order is 2,000,000 and a request is for
 * 800,000 of it unless the case states its own amounts.
 *
 * Run (docs/environments.md "Running the served ERPNext lane") with ERPNEXT_TEST_FAULTS=1 and a local
 * ERPNEXT_TEST_FAULTS_ALLOW_HOST for the lost answer:
 *   scripts/with-erpnext-lock.sh scripts/serve-functions.sh -- \
 *     scripts/e2e-local.sh --project=serial --workers=1 e2e/serial/AC-PRQ-ERP
 */
import { test, expect } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { paymentRequestBillCommand, type PaymentRequestBillFacts } from '../../src/lib/adapterSeam/paymentRequestBill';
import { SEED_PASSWORD } from '../helpers';
import { asUser, call } from '../support/dsrFixtures';
import { ORG_ID, need, ok, profileId, runId, serviceClient, sqlAsOwner } from '../support/jobFixtures';
import { orgToday } from '../support/jobJourney';
import { captureErpLink, linkBenchLikeSeed, restoreErpLink, type ErpLinkState } from './_erpLinkState';
import { laneIncomplete } from './_laneSettings';
import { READY, FUNCTIONS_URL, ANON_KEY, benchCreate, benchDoc, benchList } from './_ecaHelpers';
import { SAR_CURRENCY } from './_sarHelpers';

if (FUNCTIONS_URL && !READY) throw new Error(laneIncomplete('AC-PRQ-ERP'));
test.skip(!READY, 'AC-PRQ-ERP requires the local served-functions lane and the throwaway ERPNext bench.');
test.setTimeout(180_000);

const COMPANY = 'PMO Smoke Co';
const SUPPLIER = 'Spike Supplier';
const ITEM = 'SPIKE-ITEM-1';
const TAX_PARENT = 'Duties and Taxes - PSC';
const VAT_ACCOUNT = 'Spike PPN Masukan - PSC';
const PPH_ACCOUNT = 'Spike PPh 23 Payable - PSC';
const ORDER_VALUE = 2_000_000;
const PART = 800_000;

type Who = 'admin' | 'exec' | 'pm' | 'finance' | 'engineer';
type Json = Record<string, unknown>;
interface Sent { id: string; purchaseId: string; invoiceNumber: string }
interface Answer { status: number; body: { externalRecordId?: string; error?: string; message?: string } }

let admin: SupabaseClient;
const people = {} as Record<Who, SupabaseClient>;
const ids = {} as Record<Who, string>;
let supplierId = '';
let run = '';
let link: ErpLinkState | undefined;
let orgBefore: Json | undefined;
let settingsBefore: Json | null = null;
let releaseBefore = false;
let financeStepBefore: string[] = [];
const requestIds: string[] = [];
const purchaseIds: string[] = [];

// ── The connected test organisation ─────────────────────────────────────────────────────────────────

/** A bench account is made once and used again by later runs. */
async function ensureTaxAccount(name: string, accountName: string): Promise<void> {
  if ((await benchList('Account', [['name', '=', name]], ['name'])).length) return;
  await benchCreate('Account', { account_name: accountName, parent_account: TAX_PARENT, company: COMPANY, account_type: 'Tax', is_group: 0 });
}

test.beforeAll(async () => {
  admin = serviceClient('AC-PRQ-ERP');
  run = runId('PRQ-ERP');
  expect((await benchDoc('Company', COMPANY)).default_currency, 'the bench company bills in IDR').toBe(SAR_CURRENCY);
  await ensureTaxAccount(VAT_ACCOUNT, 'Spike PPN Masukan');
  await ensureTaxAccount(PPH_ACCOUNT, 'Spike PPh 23 Payable');
  for (const who of ['admin', 'exec', 'pm', 'finance', 'engineer'] as const) {
    people[who] = await asUser({ email: `${who}@acme.test`, password: SEED_PASSWORD });
    ids[who] = await profileId(admin, `${who}@acme.test`);
  }

  link = await captureErpLink(admin);
  orgBefore = need('organisation', await admin.from('organizations').select('payment_requests_enabled,input_vat_account,pph23_payable_account').eq('id', ORG_ID).single());
  const settings = await admin.from('payment_request_settings').select('*').eq('org_id', ORG_ID).maybeSingle();
  ok('settings', settings);
  settingsBefore = settings.data as Json | null;
  releaseBefore = need('release row', await admin.from('payment_request_erp_release').select('ready').eq('kind', 'erpnext').single()).ready as boolean;
  const held = need('step people', await admin.from('payment_request_step_people').select('user_id').eq('org_id', ORG_ID).eq('step', 'finance'));
  financeStepBefore = held.map((h) => h.user_id as string);

  await linkBenchLikeSeed(admin);
  ok('binding accounts', await admin.from('external_org_bindings')
    .update({ config: { company: COMPANY, default_cash_account: 'Cash - PSC', default_payable_account: 'Creditors - PSC' } })
    .eq('org_id', ORG_ID).eq('external_tier', 'erpnext'));
  ok('ownership', await admin.from('external_domain_ownership').insert({ org_id: ORG_ID, external_tier: 'erpnext', domain: 'procurement' }));
  ok('currency and tax accounts', await admin.from('organizations')
    .update({ default_currency: SAR_CURRENCY, input_vat_account: VAT_ACCOUNT, pph23_payable_account: PPH_ACCOUNT }).eq('id', ORG_ID));
  supplierId = need('supplier', await admin.from('companies').insert({ org_id: ORG_ID, name: `${run} supplier`, type: 'Vendor' }).select('id').single()).id as string;
  ok('supplier link', await admin.from('external_refs').insert({
    org_id: ORG_ID, domain: 'companies', pmo_record_id: supplierId, external_tier: 'erpnext', external_record_id: `Supplier:${SUPPLIER}`,
  }));

  await call(admin, 'operator_set_payment_request_erp_ready', { p_kind: 'erpnext', p_ready: true });
  await call(people.admin, 'set_payment_request_settings', { p_enabled: true });
  // Both may give the Finance approval, so one can approve and the other can pay.
  await call(people.admin, 'payment_request_step_people_save', { p_step: 'finance', p_user_ids: [ids.finance, ids.exec] });
});

test.afterAll(async () => {
  if (!link) return;
  const list = (values: string[]) => (values.length ? values : [crypto.randomUUID()]).map((v) => `'${v}'`).join(',');
  const requests = list(requestIds);
  const purchases = list(purchaseIds);
  const bills = `(select id from public.procurement_invoices where procurement_id in (${purchases}))`;
  const orders = `(select id from public.purchase_orders where procurement_id in (${purchases}))`;
  const pays = `(select id from public.payments where procurement_id in (${purchases}))`;
  // The history of a request and a mirrored bill are append-only or guarded for every app role. Owner SQL runs without
  // triggers, so children are named one by one.
  sqlAsOwner(`
    delete from public.external_command_outbox where org_id = '${ORG_ID}' and (pmo_record_id::text in (${requests})
      or pmo_record_id::text in (select id::text from ${orders} o) or pmo_record_id::text in (select id::text from ${pays} p));
    delete from public.external_refs where org_id = '${ORG_ID}' and (pmo_record_id::text in (${requests}) or pmo_record_id::text = '${supplierId}'
      or pmo_record_id::text in (select id::text from ${orders} o) or pmo_record_id::text in (select id::text from ${pays} p));
    ${['documents', 'files', 'steps', 'events', 'readers', 'match_lines'].map((t) => `delete from public.payment_request_${t} where request_id in (${requests});`).join('\n')}
    delete from public.notifications where org_id = '${ORG_ID}' and metadata->'entity'->>'id' in (${requests}, ${purchases});
    delete from public.payment_requests where id in (${requests});
    delete from public.payments where procurement_id in (${purchases});
    delete from public.procurement_invoice_lines where invoice_id in ${bills};
    delete from public.procurement_bill_matches where invoice_id in ${bills};
    delete from public.procurement_invoices where procurement_id in (${purchases});
    delete from public.purchase_order_lines where po_id in ${orders};
    delete from public.purchase_orders where procurement_id in (${purchases});
    ${['procurement_items', 'procurement_status_events', 'procurement_erp_links', 'procurement_create_intents'].map((t) => `delete from public.${t} where procurement_id in (${purchases});`).join('\n')}
    delete from public.procurements where id in (${purchases});
    delete from public.companies where id = '${supplierId}';`);
  await call(people.admin, 'payment_request_step_people_save', { p_step: 'finance', p_user_ids: financeStepBefore });
  ok('organisation', await admin.from('organizations').update(orgBefore!).eq('id', ORG_ID));
  sqlAsOwner(`delete from public.payment_request_settings where org_id = '${ORG_ID}';`);
  if (settingsBefore) ok('settings', await admin.from('payment_request_settings').insert(settingsBefore));
  await call(admin, 'operator_set_payment_request_erp_ready', { p_kind: 'erpnext', p_ready: releaseBefore });
  await restoreErpLink(admin, link);
});

// ── What a person does ──────────────────────────────────────────────────────────────────────────────

/** The command a screen gives to the served dispatch, as the signed-in person. */
async function dispatch(who: Who, record: Json & { id: string }, idempotencyKey: string, headers: Record<string, string> = {}): Promise<Answer> {
  const { data } = await people[who].auth.getSession();
  const res = await fetch(`${FUNCTIONS_URL}/functions/v1/adapter-dispatch`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${data.session?.access_token}`, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ domain: 'procurement', operation: 'create', idempotencyKey, record }),
  });
  return { status: res.status, body: (await res.json()) as Answer['body'] };
}

/** An approved purchase with its order in ERPNext. */
async function purchaseWithOrder(): Promise<string> {
  const purchase = need('purchase', await admin.from('procurements').insert({
    org_id: ORG_ID, title: `${run} pumps`, vendor_id: supplierId, requested_by_id: ids.engineer, status: 'Ordered', currency: SAR_CURRENCY,
    total_value: ORDER_VALUE, approved_by_id: ids.pm, approved_total_value: ORDER_VALUE,
  }).select('id').single()).id as string;
  purchaseIds.push(purchase);
  ok('purchase line', await admin.from('procurement_items').insert({ org_id: ORG_ID, procurement_id: purchase, name: ITEM, quantity: 2, rate: ORDER_VALUE / 2 }));
  const orderId = crypto.randomUUID();
  const order = await dispatch('pm', {
    id: orderId, procurementId: purchase, referenceNumber: `${run}-PO`, status: 'Draft', date: orgToday(), amount: ORDER_VALUE, erp_doc_kind: 'purchase-order',
  }, crypto.randomUUID());
  expect(order.status, `the order of the purchase: ${order.body.message}`).toBe(200);
  expect(await benchDoc('Purchase Order', order.body.externalRecordId!)).toMatchObject({ docstatus: 1, net_total: ORDER_VALUE });
  return purchase;
}

async function draft(requester: Who, purchaseId: string | null, fields: Json = {}): Promise<{ id: string; invoiceNumber: string }> {
  const invoiceNumber = `${run}-${crypto.randomUUID().slice(0, 8)}`;
  const saved = (await call(people[requester], 'payment_request_save_draft', {
    p_fields: {
      ...(purchaseId ? { procurement_id: purchaseId } : { supplier_id: supplierId }),
      doc_kind: 'goods', invoice_number: invoiceNumber, invoice_date: orgToday(), amount: PART, tax_treatment: 'exclusive', tax_amount: 0,
      currency: SAR_CURRENCY, description: 'Two pumps for the site office', ...fields,
    },
    p_client_request_id: crypto.randomUUID(),
  })) as { id: string };
  requestIds.push(saved.id);
  return { id: saved.id, invoiceNumber };
}

async function send(requester: Who, purchaseId: string | null, fields: Json = {}): Promise<Sent> {
  const { id, invoiceNumber } = await draft(requester, purchaseId, fields);
  const sent = (await call(people[requester], 'payment_request_send', { p_request_id: id })) as { status: string; procurement_id: string };
  expect(sent.status).toBe('waiting');
  if (!purchaseId) purchaseIds.push(sent.procurement_id);
  return { id, purchaseId: sent.procurement_id, invoiceNumber };
}

/** The text of a waiting step as the person who decides it reads it. The decision sends it back (migration 3239). */
async function stepSeen(who: Who, requestId: string, stepId: string): Promise<string> {
  const detail = (await call(people[who], 'payment_request_detail', { p_request_id: requestId })) as { steps: { id: string; seen: string | null }[] };
  const seen = detail.steps.find((s) => s.id === stepId)?.seen;
  expect(seen, `${who} may decide the step`).toEqual(expect.any(String));
  return seen!;
}

/** Every step up to the Finance approval: the project manager, the Finance checks, then the named approver. */
async function approve(request: Sent, financeApprover: 'finance' | 'exec', withheld?: { type: string; amount: number }): Promise<void> {
  for (let turn = 0; turn < 4; turn += 1) {
    const waiting = need('steps', await admin.from('payment_request_steps').select('id,step').eq('request_id', request.id).eq('status', 'waiting').order('step'));
    for (const step of waiting) {
      const who: Who = step.step === 'project' ? 'pm' : step.step === 'finance' ? financeApprover : 'finance';
      await call(people[who], 'payment_request_decide', {
        p_step_id: step.id, p_decision: 'approve', p_seen: await stepSeen(who, request.id, step.id as string), p_comment: 'Checked against the order',
        ...(step.step === 'tax' && withheld ? { p_tax_type: withheld.type, p_tax_amount: withheld.amount } : {}),
      });
    }
    if (waiting.some((s) => s.step === 'finance')) break;
  }
  expect(await requestRow(request.id), 'the approved request waits for its bill in the ERP').toMatchObject({
    status: 'approved', bill_state: 'to_push', bill_id: null, finance_approver_id: ids[financeApprover],
  });
}

/** The approver sends the bill, with the facts and the command builder of the screen. */
async function sendBill(request: Sent, approver: 'finance' | 'exec', headers?: Record<string, string>): Promise<Answer> {
  const facts = (await call(people[approver], 'payment_request_erp_bill_facts', { p_request_id: request.id })) as PaymentRequestBillFacts;
  return dispatch(approver, { id: request.id, ...paymentRequestBillCommand(facts) }, request.id, headers);
}

async function pay(who: Who, request: Sent, invoiceId: string | null, amount = PART): Promise<Answer & { id: string; key: string }> {
  const id = crypto.randomUUID();
  const key = crypto.randomUUID();
  return { ...(await dispatch(who, { id, procurementId: request.purchaseId, invoiceId, paid_amount: amount, date: orgToday(), erp_doc_kind: 'payment' }, key)), id, key };
}

// ── What is true after it ───────────────────────────────────────────────────────────────────────────

async function requestRow(id: string): Promise<Json> {
  return need('request', await admin.from('payment_requests').select('status,bill_state,bill_id,finance_approver_id').eq('id', id).single());
}

/** One live ERPNext invoice carries the request, its bill is mirrored once, and each names the other. Returns the two. */
async function expectOneBill(request: Sent): Promise<{ bill: Json & { id: string }; invoice: Json }> {
  const found = await benchList('Purchase Invoice', [['remarks', 'like', `%${request.id}%`]], ['name', 'docstatus']);
  expect(found, 'ERPNext holds one invoice of the request').toEqual([{ name: expect.any(String), docstatus: 1 }]);
  const invoice = await benchDoc('Purchase Invoice', found[0].name as string);
  const bills = need('mirrored bills', await admin.from('procurement_invoices')
    .select('id,vi_number,amount,tax_amount,withheld_amount,withheld_pph_type,currency,payment_request_id').eq('procurement_id', request.purchaseId));
  expect(bills, 'the purchase has one mirrored bill').toHaveLength(1);
  const bill = bills[0] as Json & { id: string };
  expect(bill.payment_request_id, 'the bill names its request').toBe(request.id);
  expect(await requestRow(request.id), 'the request names its bill').toMatchObject({ status: 'approved', bill_state: 'done', bill_id: bill.id });
  const refs = need('links', await admin.from('external_refs').select('external_record_id').eq('org_id', ORG_ID).eq('domain', 'procurement').eq('pmo_record_id', bill.id));
  expect(refs, 'one link to the ERPNext invoice').toHaveLength(1);
  expect(refs[0].external_record_id).toContain(found[0].name as string);
  return { bill, invoice };
}

/** An approved request of an ordered purchase, with its bill in ERPNext and in PMO. */
async function billed(requester: Who, approver: 'finance' | 'exec'): Promise<{ request: Sent; billId: string }> {
  const request = await send(requester, await purchaseWithOrder());
  await approve(request, approver);
  const answer = await sendBill(request, approver);
  expect(answer.status, `the bill of the request: ${answer.body.message}`).toBe(200);
  return { request, billId: (await expectOneBill(request)).bill.id };
}

/** A refused payment leaves nothing behind: no outbox row, no payment in PMO and none in ERPNext. */
async function expectNotPaid(answer: Awaited<ReturnType<typeof pay>>, request: Sent, code: string): Promise<void> {
  expect(answer.status, `a refusal, not ${JSON.stringify(answer.body)}`).toBe(code === 'PR_BILL_PENDING' ? 422 : 403);
  expect(answer.body).toMatchObject({ error: 'commit-rejected', message: expect.stringMatching(new RegExp(`^${code}:`)) });
  expect(need('outbox', await admin.from('external_command_outbox').select('id').eq('idempotency_key', answer.key)), 'no outbox row').toEqual([]);
  expect(need('payments', await admin.from('payments').select('id').eq('procurement_id', request.purchaseId)), 'no payment in PMO').toEqual([]);
  expect(await benchList('Payment Entry', [['reference_no', 'like', `%${answer.key}%`]], ['name']), 'no payment in ERPNext').toEqual([]);
}

// ── The cases ───────────────────────────────────────────────────────────────────────────────────────

test('AC-PRQ-ERP-001 a request for a part of an ordered purchase makes one ERPNext invoice of its net amount', async () => {
  const request = await send('engineer', await purchaseWithOrder());
  await approve(request, 'finance');
  const answer = await sendBill(request, 'finance');
  expect(answer.status, `the bill of the request: ${answer.body.message}`).toBe(200);
  const { bill, invoice } = await expectOneBill(request);
  expect(invoice).toMatchObject({ supplier: SUPPLIER, currency: SAR_CURRENCY, bill_no: request.invoiceNumber, net_total: PART, grand_total: PART });
  expect(bill).toMatchObject({ amount: PART, currency: SAR_CURRENCY });
});

test('AC-PRQ-ERP-002 a request without an order approves its purchase, then makes one ERPNext invoice of the request amount', async () => {
  const account = need('push account', await admin.from('budget_category_account_map').select('erp_account')
    .eq('org_id', ORG_ID).eq('category', 'Materials').eq('is_push_target', true).single()).erp_account as string;
  const request = await send('engineer', null, { budget_category: 'Materials' });
  await approve(request, 'finance');
  expect(need('purchase', await admin.from('procurements').select('status,approved_by_id').eq('id', request.purchaseId).single()), 'the purchase of the request is approved')
    .toMatchObject({ status: 'Approved', approved_by_id: ids.pm });
  const answer = await sendBill(request, 'finance');
  expect(answer.status, `the bill of the request: ${JSON.stringify(answer.body)}`).toBe(200);
  const { bill, invoice } = await expectOneBill(request);
  expect(invoice).toMatchObject({ supplier: SUPPLIER, currency: SAR_CURRENCY, bill_no: request.invoiceNumber, net_total: PART, grand_total: PART });
  expect(invoice.items, 'one line on the account of the budget category, without an item').toEqual([expect.objectContaining({
    item_name: 'Two pumps for the site office', description: 'Two pumps for the site office', qty: 1, rate: PART, amount: PART, expense_account: account,
  })]);
  expect((invoice.items as Json[])[0].item_code ?? null).toBeNull();
  expect(bill).toMatchObject({ amount: PART, currency: SAR_CURRENCY });
});

test('AC-PRQ-ERP-003 a retry after a lost answer keeps one ERPNext invoice and one link', async () => {
  const request = await send('engineer', await purchaseWithOrder());
  await approve(request, 'finance');
  const lost = await sendBill(request, 'finance', { 'x-erpnext-test-fault': 'after-commit-before-mirror' });
  expect(lost.status, 'the first answer is lost').toBe(500);
  expect(await benchList('Purchase Invoice', [['remarks', 'like', `%${request.id}%`]], ['docstatus']), 'ERPNext took the invoice').toEqual([{ docstatus: 1 }]);
  expect(await requestRow(request.id), 'PMO did not see it').toMatchObject({ bill_state: 'to_push', bill_id: null });
  const retry = await sendBill(request, 'finance');
  expect(retry.status, `the retry: ${retry.body.message}`).toBe(200);
  await expectOneBill(request);
});

test('AC-PRQ-ERP-004 the VAT and the withheld tax of a request are on the ERPNext invoice with its amounts', async () => {
  const request = await send('engineer', await purchaseWithOrder(), { amount: 1_000_000, tax_amount: 110_000 });
  await approve(request, 'finance', { type: 'pph23', amount: 20_000 });
  const answer = await sendBill(request, 'finance');
  expect(answer.status, `the bill of the request: ${answer.body.message}`).toBe(200);
  const { bill, invoice } = await expectOneBill(request);
  expect(invoice).toMatchObject({ net_total: 1_000_000, taxes_and_charges_added: 110_000, taxes_and_charges_deducted: 20_000, grand_total: 1_090_000 });
  expect((invoice.taxes as Json[]).map((t) => [t.charge_type, t.account_head, t.add_deduct_tax, Number(t.tax_amount)])).toEqual([
    ['Actual', VAT_ACCOUNT, 'Add', 110_000],
    ['Actual', PPH_ACCOUNT, 'Deduct', 20_000],
  ]);
  expect(bill).toMatchObject({ amount: 1_110_000, tax_amount: 110_000, withheld_amount: 20_000, withheld_pph_type: 'pph23' });
});

test('AC-PRQ-ERP-005 the requester cannot pay the bill', async () => {
  const { request, billId } = await billed('admin', 'exec');
  await expectNotPaid(await pay('admin', request, billId), request, 'PR_PAYER_REQUESTER');
});

test('AC-PRQ-ERP-006 the person who gave the Finance approval cannot pay the bill', async () => {
  const { request, billId } = await billed('engineer', 'finance');
  await expectNotPaid(await pay('finance', request, billId), request, 'PR_PAYER_APPROVER');
});

test('AC-PRQ-ERP-007 nobody pays while the bill is not in the ERP yet', async () => {
  const request = await send('engineer', await purchaseWithOrder());
  await approve(request, 'exec');
  await expectNotPaid(await pay('finance', request, null), request, 'PR_BILL_PENDING');
});

test('AC-PRQ-ERP-008 another Finance user pays the bill with one ERPNext payment', async () => {
  const { request, billId } = await billed('engineer', 'exec');
  const paid = await pay('finance', request, billId);
  expect(paid.status, `the payment: ${paid.body.message}`).toBe(200);
  const entries = await benchList('Payment Entry', [['reference_no', 'like', `%${paid.key}%`]], ['name', 'docstatus', 'payment_type', 'party', 'paid_amount']);
  expect(entries, 'ERPNext holds one payment').toEqual([{ name: paid.body.externalRecordId, docstatus: 1, payment_type: 'Pay', party: SUPPLIER, paid_amount: PART }]);
  expect(need('payments', await admin.from('payments').select('id,invoice_id,amount').eq('procurement_id', request.purchaseId)), 'PMO mirrors it on the bill')
    .toEqual([{ id: paid.id, invoice_id: billId, amount: PART }]);
  const [erpInvoice] = await benchList('Purchase Invoice', [['remarks', 'like', `%${request.id}%`]], ['outstanding_amount']);
  expect(erpInvoice, 'nothing is open on the ERPNext invoice').toEqual({ outstanding_amount: 0 });
});

test('AC-PRQ-ERP-009 a second request for the same purchase is refused at send', async () => {
  const { request } = await billed('engineer', 'finance');
  const second = await draft('engineer', request.purchaseId);
  const refused = await people.engineer.rpc('payment_request_send', { p_request_id: second.id });
  expect(refused.error?.message).toMatch(/^PR_ERP_ONE_BILL:/);
  expect(await requestRow(second.id), 'the second request stays a draft').toMatchObject({ status: 'draft', bill_id: null });
  await expectOneBill(request);
});

test('AC-PRQ-ERP-010 a request without an order is refused at send while its budget category has no account', async () => {
  const category = 'Vehicle';
  const rows = await admin.from('budget_category_account_map').select('id').eq('org_id', ORG_ID).eq('category', category);
  expect(need('accounts', rows), 'the category has no account').toEqual([]);
  const request = await draft('engineer', null, { budget_category: category, description: `${run} without an account` });
  const refused = await people.engineer.rpc('payment_request_send', { p_request_id: request.id });
  expect(refused.error?.message).toMatch(/^PR_ERP_NO_ACCOUNT:/);
  expect(JSON.parse(refused.error!.details), 'the refusal names the category').toEqual({ category });
  expect(await requestRow(request.id), 'the request stays a draft').toMatchObject({ status: 'draft', bill_id: null });
  expect(need('purchases', await admin.from('procurements').select('id').eq('org_id', ORG_ID).eq('title', `${run} without an account`)), 'no purchase is made').toEqual([]);
});

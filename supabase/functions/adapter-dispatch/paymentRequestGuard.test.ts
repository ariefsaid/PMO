// The payer guard of payment requests, and the preparation of the ERP bill of an approved request.
// payment_request_payer_refusal is a test double here: another part of the epic writes its body.
import { describe, it } from '@std/testing/bdd';
import { assertEquals, assertStringIncludes } from '@std/assert';
import { enforcePaymentRequestPayer, preparePaymentRequestBill, type PaymentRequestClient } from './paymentRequestGuard.ts';

const ORG = '11111111-1111-4111-8111-111111111111';
const ACTOR = '22222222-2222-4222-8222-222222222222';
const PURCHASE = '33333333-3333-4333-8333-333333333333';
const INVOICE = '44444444-4444-4444-8444-444444444444';
const REQUEST = '55555555-5555-4555-8555-555555555555';

type Answer = { data: unknown; error: { code?: string; message: string } | null };

describe('enforcePaymentRequestPayer', () => {
  const ask = async (answer: () => Promise<Answer>, record: Record<string, unknown> = { procurementId: PURCHASE, invoiceId: INVOICE }) => {
    const asked: unknown[] = [];
    const client = { rpc: (fn: string, args: Record<string, unknown>) => { asked.push([fn, args]); return answer(); } };
    return { result: await enforcePaymentRequestPayer(client, record, ACTOR, 20), asked };
  };

  it('passes on null only, and asks with the purchase, the bill and the actor', async () => {
    const { result, asked } = await ask(() => Promise.resolve({ data: null, error: null }));
    assertEquals(result.ok, true);
    assertEquals(asked, [['payment_request_payer_refusal', { p_procurement_id: PURCHASE, p_invoice_id: INVOICE, p_actor: ACTOR }]]);
  });
  it('a payment without a bill asks for every request bill of the purchase', async () => {
    const { asked } = await ask(() => Promise.resolve({ data: null, error: null }), { procurementId: PURCHASE });
    assertEquals(asked, [['payment_request_payer_refusal', { p_procurement_id: PURCHASE, p_invoice_id: null, p_actor: ACTOR }]]);
  });
  for (const [code, status] of [['PR_PAYER_REQUESTER', 403], ['PR_PAYER_APPROVER', 403], ['PR_TAX_NOT_CHOSEN', 422], ['PR_BILL_PENDING', 422]] as const) {
    it(`refuses with the text of ${code}`, async () => {
      const { result } = await ask(() => Promise.resolve({ data: `${code}: a sentence`, error: null }));
      assertEquals(result, { ok: false, status, message: `${code}: a sentence` });
    });
  }
  const CLOSED: Array<[string, () => Promise<Answer>]> = [
    ['an error', () => Promise.resolve({ data: null, error: { code: '0A000', message: 'PR_NOT_BUILT: not built' } })],
    ['a missing answer', () => Promise.resolve({ error: null } as Answer)],
    ['an empty answer', () => Promise.resolve({ data: '', error: null })],
    ['an answer that is not a text', () => Promise.resolve({ data: false, error: null })],
    ['no result at all', () => Promise.resolve(undefined as unknown as Answer)],
    ['a call that fails', () => Promise.reject(new Error('connection lost'))],
    ['a call that throws', () => { throw new Error('no client'); }],
    ['a timeout', () => new Promise<Answer>(() => {})],
  ];
  for (const [why, answer] of CLOSED) {
    it(`refuses on ${why}`, async () => {
      const { result } = await ask(answer);
      assertEquals(result, { ok: false, status: 422, message: 'payment-request-payer-check-failed' });
    });
  }
  for (const record of [{ invoiceId: INVOICE }, { procurementId: '' }, { procurementId: PURCHASE, invoiceId: 7 }, { procurementId: PURCHASE, invoiceId: '' }]) {
    it(`refuses a payment that does not name its purchase or its bill: ${JSON.stringify(record)}`, async () => {
      const { result, asked } = await ask(() => Promise.resolve({ data: null, error: null }), record);
      assertEquals(result.ok, false);
      assertEquals(asked, []);
    });
  }
});

describe('preparePaymentRequestBill', () => {
  const FACTS = {
    request_id: REQUEST, procurement_id: PURCHASE, amount: 100, tax_treatment: 'exclusive', tax_amount: 11, withheld_type: 'pph23', withheld_amount: 2,
    invoice_number: 'INV-1', invoice_date: '2026-12-01', currency: 'IDR', description: 'First half',
  };
  const TRUTH = {
    id: REQUEST, erp_doc_kind: 'purchase-invoice', paymentRequestId: REQUEST, procurementId: PURCHASE, amount: 100, currency: 'IDR',
    taxAmounts: { vatAmount: 11, withheldAmount: 2, pphType: 'pph23' }, invoiceNumber: 'INV-1', invoiceDate: '2026-12-01', description: 'First half',
    referenceNumber: 'INV-1', vatAmount: 11, withheldAmount: 2, pphType: 'pph23',
  };
  interface World {
    record?: Record<string, unknown>; key?: string; operation?: string; tier?: string;
    facts?: Answer | (() => Promise<Answer>); stored?: Record<string, unknown> | null; storedError?: boolean; taxes?: unknown[]; eventError?: boolean;
  }
  const run = async (w: World = {}) => {
    const log: { asked: unknown[]; events: unknown[]; filters: unknown[] } = { asked: [], events: [], filters: [] };
    const caller = { rpc: (fn: string, args: Record<string, unknown>) => {
      log.asked.push([fn, args]);
      return typeof w.facts === 'function' ? w.facts() : Promise.resolve(w.facts ?? { data: FACTS, error: null });
    } };
    const service = { from: (table: string) => {
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => { log.filters.push([table, column, value]); return query; },
        in: () => ({ limit: () => Promise.resolve({ data: w.taxes ?? [], error: null }) }),
        maybeSingle: () => Promise.resolve(w.storedError ? { data: null, error: { message: 'x' } } : { data: w.stored ?? null, error: null }),
        insert: (row: unknown) => { log.events.push(row); return Promise.resolve({ error: w.eventError ? { message: 'x' } : null }); },
      };
      return query;
    } };
    const command = {
      domain: 'procurement', operation: w.operation ?? 'create', idempotencyKey: w.key ?? REQUEST,
      record: w.record ?? { id: REQUEST, erp_doc_kind: 'purchase-invoice', paymentRequestId: REQUEST, procurementId: PURCHASE, amount: 100 },
    };
    const result = await preparePaymentRequestBill({ callerClient: caller, serviceClient: service as unknown as PaymentRequestClient, orgId: ORG, userId: ACTOR,
      tier: w.tier ?? 'erpnext', command: command as never, timeoutMs: 20 });
    return { result, command, log };
  };
  const saved = (over: Record<string, unknown> = {}, payload: Record<string, unknown> = {}) => ({
    operation: 'create', external_tier: 'erpnext', state: 'failed', payload: { ...TRUTH, items: [{ item_code: 'A', qty: 1, rate: 1 }], ...payload }, ...over });

  it('a command without a payment request is left alone, with no read', async () => {
    const record = { id: INVOICE, erp_doc_kind: 'purchase-invoice', procurementId: PURCHASE, amount: 7 };
    const { result, command, log } = await run({ record });
    assertEquals(result, { ok: true, status: 200, message: '' });
    assertEquals(command.record, record);
    assertEquals(log, { asked: [], events: [], filters: [] });
  });
  it('the command carries the facts of the database, whatever the caller sent', async () => {
    const { result, command, log } = await run({ record: { id: REQUEST, erp_doc_kind: 'purchase-invoice', paymentRequestId: REQUEST, procurementId: PURCHASE, amount: 999999, supplier: 'x', items: [1], taxTemplate: 'T' } });
    assertEquals(result, { ok: true, status: 200, message: '' });
    assertEquals(command.record, TRUTH as never);
    assertEquals(log.asked, [['payment_request_erp_bill_facts', { p_request_id: REQUEST }]]);
  });
  it('the history names the person who pressed it', async () => {
    const { log } = await run();
    assertEquals(log.events, [{ org_id: ORG, request_id: REQUEST, kind: 'bill_sent', actor_id: ACTOR, data: {} }]);
    assertEquals((await run({ stored: saved() })).log.events, [{ org_id: ORG, request_id: REQUEST, kind: 'bill_sent_again', actor_id: ACTOR, data: {} }]);
  });
  it('a press that the history cannot record is refused', async () => {
    assertEquals((await run({ eventError: true })).result, { ok: false, status: 422, message: 'payment-request-check-failed' });
  });
  it('a stored command is continued as it was stored', async () => {
    const stored = saved();
    const { result, log } = await run({ stored });
    assertEquals(result.ok, true);
    assertEquals(result.stored, stored.payload);
    assertEquals(log.filters, [['external_command_outbox', 'org_id', ORG], ['external_command_outbox', 'domain', 'procurement'], ['external_command_outbox', 'pmo_record_id', REQUEST], ['external_command_outbox', 'idempotency_key', REQUEST]]);
  });
  for (const [why, stored] of [
    ['another operation', saved({ operation: 'update' })], ['another ERP', saved({ external_tier: 'odoo' })], ['no payload', saved({ payload: null })],
    ['another amount', saved({}, { amount: 50 })], ['another purchase', saved({}, { procurementId: INVOICE })], ['other taxes', saved({}, { taxAmounts: { ...TRUTH.taxAmounts, vatAmount: 1 } })],
    ['a direct bill', saved({}, { paymentRequestId: undefined })], ['another currency', saved({}, { currency: 'USD' })],
  ] as const) {
    it(`a stored command that is not this bill is refused: ${why}`, async () => {
      const { result, log } = await run({ stored });
      assertEquals(result, { ok: false, status: 422, message: 'idempotency-key-payload-mismatch' });
      assertEquals(log.events, []);
    });
  }
  it('a stored command that cannot be read is refused', async () => {
    assertEquals((await run({ storedError: true })).result, { ok: false, status: 422, message: 'payment-request-check-failed' });
  });
  for (const [code, sqlstate, status] of [['PR_NOT_HOLDER: x', '42501', 403], ['PR_BAD_STATE: x', '23514', 422], ['PR_ERP_OWNED: x', 'P0001', 422], ['payment request not found', 'P0002', 404]] as const) {
    it(`a refusal of the facts refuses the bill: ${code}`, async () => {
      const { result, log } = await run({ facts: { data: null, error: { code: sqlstate, message: code } }, stored: saved() });
      assertEquals(result, { ok: false, status, message: code });
      assertEquals(log.events, []);
    });
  }
  it('an error without a code, no facts and a timeout refuse', async () => {
    const failed = { ok: false, status: 422, message: 'payment-request-check-failed' };
    assertEquals((await run({ facts: { data: null, error: { message: 'secret detail' } } })).result, failed);
    assertEquals((await run({ facts: { data: null, error: null } })).result, failed);
    assertEquals((await run({ facts: () => new Promise<Answer>(() => {}) })).result, failed);
  });
  it('the record id, the key and the request id are one', async () => {
    const record = { id: REQUEST, erp_doc_kind: 'purchase-invoice', paymentRequestId: REQUEST, procurementId: PURCHASE };
    for (const w of [{ key: INVOICE }, { record: { ...record, id: INVOICE } }, { record: { ...record, paymentRequestId: 7 } }, { record: { ...record, erp_doc_kind: 'payment' } }, { operation: 'update' }]) {
      const { result, log } = await run(w);
      assertEquals([result.ok, result.status, log.asked.length], [false, 422, 0]);
    }
  });
  it('another purchase than the one of the request is refused', async () => {
    const { result } = await run({ record: { id: REQUEST, erp_doc_kind: 'purchase-invoice', paymentRequestId: REQUEST, procurementId: INVOICE } });
    assertEquals([result.ok, result.status], [false, 422]);
  });

  describe('for Odoo', () => {
    const record = { id: REQUEST, erp_doc_kind: 'purchase-invoice', paymentRequestId: REQUEST, procurementId: PURCHASE, taxAmounts: { taxIds: ['11', '12'] } };
    const tax = (id: string, amount: unknown) => ({ external_id: id, attrs: { amount } });
    it('takes the tax ids that the caller chose when they give the amounts of the request', async () => {
      const { result, command } = await run({ tier: 'odoo', record, taxes: [tax('11', 11), tax('12', -2)] });
      assertEquals(result.ok, true);
      assertEquals((command.record as Record<string, unknown>).taxIds, ['11', '12']);
      assertEquals('vatAmount' in command.record, false);
    });
    for (const [why, over] of [
      ['other rates', { record, taxes: [tax('11', 12), tax('12', -2)] }], ['a tax that the directory does not hold', { record, taxes: [tax('11', 11)] }],
      ['a rate that is not a number', { record, taxes: [tax('11', '11'), tax('12', -2)] }], ['no chosen tax', { record: { ...record, taxAmounts: undefined } }],
    ] as const) {
      it(`is refused before a command is stored: ${why}`, async () => {
        const { result, log } = await run({ tier: 'odoo', ...over, taxes: 'taxes' in over ? [...over.taxes] : [] });
        assertEquals([result.ok, result.status], [false, 422]);
        assertStringIncludes(result.message, 'taxes');
        assertEquals(log.events, []);
      });
    }
    it('a request without a tax needs no choice', async () => {
      const facts = { data: { ...FACTS, tax_amount: 0, withheld_amount: 0, withheld_type: null }, error: null };
      const { result, command } = await run({ tier: 'odoo', facts, record: { ...record, taxAmounts: undefined } });
      assertEquals(result.ok, true);
      assertEquals((command.record as Record<string, unknown>).taxIds, []);
    });
    it('a continued command keeps the taxes that were checked when it was stored', async () => {
      const { vatAmount: _v, withheldAmount: _w, pphType: _p, ...base } = TRUTH;
      const stored = { ...saved({ external_tier: 'odoo' }), payload: { ...base, taxAmounts: { ...TRUTH.taxAmounts, taxIds: ['11', '12'] }, taxIds: ['11', '12'] } };
      const { result } = await run({ tier: 'odoo', record: { ...record, taxAmounts: undefined }, stored });
      assertEquals(result.ok, true);
      assertEquals(result.stored, stored.payload);
    });
  });
});

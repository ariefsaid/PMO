import { describe, expect, it } from 'vitest';
import type { AdapterCommand } from '../contract.ts';
import { bindCall } from './client.ts';
import { createFakeOdoo } from './fakeOdoo.ts';
import type { OrderCtx, OrderInput } from './purchase/orderBody.ts';
import { createOdooProcurementAdapter, recoverBill, recoverOrder, recoverRevise, requestBillTaxesMatch } from './procurementAdapter.ts';
import { paymentRequestBillCommand, paymentRequestBillForTier } from '../paymentRequestBill.ts';
import { expectedBillTotal, type BillCtx, type BillInput, type BillTax } from './purchase/billBody.ts';
import type { BillExpect } from './purchase/billReadBack.ts';
import { parseOdooExternalRef } from './purchase/anchors.ts';
import type { ReviseLine } from './purchase/orderRevise.ts';
import type { BillComposite, OrderComposite } from './purchase/recoveryProbe.ts';

const PO_ID = '123e4567-e89b-12d3-a456-426614174000';
const INPUT: OrderInput = {
  vendor: 'Vendor:9', caseNumber: 'PRC-001', vendorReference: 'PO-77', expectedDate: '2026-12-01', projectIds: ['p-1'],
  lines: [{ name: 'Cable tray', quantity: 4, rate: 10 }, { name: 'Bolt', quantity: 2, rate: 5 }],
};
const CTX: OrderCtx = { companyId: 1, currencyId: 12, itemMap: { 'Cable tray': '55', Bolt: '56' }, unitMap: {}, costAccountId: '101', taxIds: [] };
const COMPOSITE: OrderComposite = { partnerId: 9, amount: '50.00', lineCount: 2, createdAfter: '2026-01-01 00:00:00' };
const create = (over: Partial<AdapterCommand['record']> = {}): AdapterCommand => ({
  domain: 'procurement', operation: 'create', idempotencyKey: 'k-1',
  record: { id: PO_ID, erp_doc_kind: 'purchase-order', procurementId: 'case-1', referenceNumber: 'PO-77', date: '2026-12-01', amount: '50.00', ...over },
});

const BILL_ID = '55555555-5555-4555-8555-555555555555';
const VAT: BillTax = { id: 11, name: 'VAT 11%', rate: 11, active: true, companyId: 1, scope: 'purchase', liabilityAccount: false };
const PPH: BillTax = { id: 12, name: 'Withholding 2%', rate: -2, active: true, companyId: 1, scope: 'purchase', liabilityAccount: true };
const BILL_INPUT: BillInput = {
  vendor: 'Vendor:9', reference: 'INV-77', invoiceDate: '2026-12-05', projectIds: ['p-1'],
  lines: [{ name: 'Cable tray', quantity: 4, rate: 10, purchaseLineId: 201 }, { name: 'Bolt', quantity: 2, rate: 5 }],
};
const BILL_CTX: BillCtx = { companyId: 1, currencyId: 12, itemMap: { 'Cable tray': '55', Bolt: '56' }, unitMap: {}, costAccountId: '101', taxes: [VAT, PPH] };
const BILL_COMPOSITE: BillComposite = { partnerId: 9, amount: '50.00', lineCount: 2, createdAfter: '2026-01-01 00:00:00' };
const billExpect = (input = BILL_INPUT, ctx = BILL_CTX): BillExpect => ({ total: expectedBillTotal(input, ctx.taxes), costAccountId: ctx.costAccountId });
const billCommand = (over: Partial<AdapterCommand['record']> = {}): AdapterCommand => ({
  domain: 'procurement', operation: 'create', idempotencyKey: 'k-b1',
  record: { id: BILL_ID, erp_doc_kind: 'purchase-invoice', procurementId: 'case-1', ...over },
});

/** A fake Odoo whose next matching call fails, the way the bed's network does: before the call, or with the response lost. */
function rig({ doubleValidation = false, input = INPUT, ctx = CTX, bill = { input: BILL_INPUT, ctx: BILL_CTX } } = {}) {
  const fake = createFakeOdoo({ key: 'k', doubleValidation });
  // the directory the bill's explicit taxes come from, and the hidden per-product default PMO must never rely on
  fake.seed('account.tax', [{ id: 11, name: 'VAT 11%', amount: 11 }, { id: 12, name: 'Withholding 2%', amount: -2 }, { id: 13, name: 'Hidden default 10%', amount: 10 }]);
  fake.seed('product.product', [{ id: 55, name: 'Cable tray', supplier_taxes_id: [13] }, { id: 56, name: 'Bolt', supplier_taxes_id: [13] }]);
  fake.seed('res.company', [{ id: 1, name: 'Company' }]);   // nothing locked: a bill's later accounting date is Odoo's ordinary rule (#2290)
  let armed: { model: string; method: string; fault: 'transport' | 'lost-response' } | null = null;
  const fetchImpl = ((url: string, init?: RequestInit) => {
    const [model, method] = String(url).split('/').slice(-2);
    if (armed && armed.model === model && armed.method === method) { fake.failNext(armed.fault); armed = null; }
    return fake.fetch(url, init);
  }) as typeof fetch;
  const call = bindCall({ baseUrl: 'https://odoo.example.test', apiKey: 'k', database: 'db1', fetchImpl });
  const state = { orderId: 0, lines: [] as ReviseLine[] };
  const adapter = createOdooProcurementAdapter({
    call, resolveOrder: async () => ({ input, ctx }),
    resolveRevise: async () => ({ orderId: state.orderId, lines: state.lines, ctx }),
    resolveBill: async () => bill,
  });
  /** What `dispatchMoneyWrite` does on every claim: the recovery probe first, the adapter only when it found nothing. */
  const attempt = async (cmd = create()) => (await recoverOrder(call, cmd.record, COMPOSITE)) ?? adapter.commit(cmd);
  /** The same for a bill: the bill recovery probe first (with the composite the outbox persisted), the adapter only when it found nothing. */
  const attemptBill = async (cmd = billCommand()) => (await recoverBill(call, cmd.record, BILL_COMPOSITE, billExpect(bill.input, bill.ctx))) ?? adapter.commit(cmd);
  const count = (model: string, method: string) => fake.calls.filter((c) => c.model === model && c.method === method).length;
  return { fake, call, adapter, attempt, attemptBill, count, state, arm: (model: string, method: string, fault: 'transport' | 'lost-response') => { armed = { model, method, fault }; } };
}

describe('AC-OPP-010 an approved order is created and confirmed once', () => {
  it('creates, anchors, confirms and reads back: vendor, lines, distribution, Odoo total in the canonical', async () => {
    const { fake, attempt, count } = rig();
    const result = await attempt();
    const [order] = fake.rows('purchase.order');
    expect(fake.rows('purchase.order')).toHaveLength(1);
    expect(order).toMatchObject({ state: 'purchase', partner_id: 9, partner_ref: 'PO-77', origin: 'PRC-001', amount_total: 50, currency_id: 12 });
    expect(fake.rows('purchase.order.line').map((l) => [l.product_id, l.product_qty, l.analytic_distribution])).toEqual([[55, 4, { '101': 100 }], [56, 2, { '101': 100 }]]);
    expect(fake.rows('ir.model.data')).toEqual([expect.objectContaining({ module: 'pmo', model: 'purchase.order', res_id: order.id })]);
    expect(result.externalRecordId).toBe(`purchase.order:${order.id}`);
    expect(result.canonical).toMatchObject({ id: PO_ID, po_number: order.name, amount: '50.00', pmo_amount: '50.00', erp_docstatus: 1, erp_modified: order.write_date });
    expect(count('purchase.order', 'button_confirm')).toBe(1);
  });

  it('AC-OPP-015 Odoo\'s total and the PMO-entered figure both travel, and differ when Odoo says so', async () => {
    const { attempt } = rig();
    const result = await attempt(create({ amount: '47.00' }));
    expect(result.canonical).toMatchObject({ amount: '50.00', pmo_amount: '47.00' });
  });
});

describe('AC-OPP-011 an interrupted command ends with one confirmed order and no second create', () => {
  const settled = (r: ReturnType<typeof rig>) => {
    expect(r.fake.rows('purchase.order')).toHaveLength(1);
    expect(r.fake.rows('purchase.order')[0].state).toBe('purchase');
    expect(r.fake.rows('ir.model.data')).toHaveLength(1);
    expect(r.count('purchase.order', 'create')).toBe(1);
  };

  it('a lost response on the create: the retry finds the order by the composite, anchors and confirms it', async () => {
    const r = rig();
    r.arm('purchase.order', 'create', 'lost-response');
    await expect(r.attempt()).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(r.fake.rows('purchase.order')[0].state).toBe('draft');
    await r.attempt();
    settled(r);
  });

  it('a failure writing the anchor: the retry adopts the unanchored order through the composite', async () => {
    const r = rig();
    r.arm('ir.model.data', 'create', 'transport');
    await expect(r.attempt()).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(r.fake.rows('ir.model.data')).toHaveLength(0);
    await r.attempt();
    settled(r);
  });

  it('a failure before the confirm: the retry finds the draft by its identifier and confirms it (never creates)', async () => {
    const r = rig();
    r.arm('purchase.order', 'button_confirm', 'transport');
    await expect(r.attempt()).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(r.fake.rows('purchase.order')[0].state).toBe('draft');
    await r.attempt();
    settled(r);
    expect(r.count('purchase.order', 'button_confirm')).toBe(2);
  });

  it('AC-OPP-062 a foreign owner holds an unanchored order before the recovery probe writes its identifier or confirms it', async () => {
    const r = rig();
    r.arm('purchase.order', 'create', 'lost-response');
    await expect(r.attempt()).rejects.toMatchObject({ code: 'external-unreachable' });
    const before = [r.count('ir.model.data', 'create'), r.count('purchase.order', 'button_confirm')];

    await expect(Reflect.apply(recoverOrder, null, [r.call, create().record, COMPOSITE, async () => true]))
      .rejects.toMatchObject({ code: 'command-held' });

    expect([r.count('ir.model.data', 'create'), r.count('purchase.order', 'button_confirm')]).toEqual(before);
  });

  it('a lost response on the confirm: the retry adopts the confirmed order and confirms nothing again', async () => {
    const r = rig();
    r.arm('purchase.order', 'button_confirm', 'lost-response');
    await expect(r.attempt()).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(r.fake.rows('purchase.order')[0].state).toBe('purchase');
    const result = await r.attempt();
    settled(r);
    expect(r.count('purchase.order', 'button_confirm')).toBe(1);
    expect(result.canonical).toMatchObject({ erp_docstatus: 1 });
  });

  it('a repeat of a finished command is a plain adoption', async () => {
    const r = rig();
    const first = await r.attempt();
    const again = await r.attempt();
    settled(r);
    expect(again.externalRecordId).toBe(first.externalRecordId);
  });

  it('two look-alike unanchored orders are doubt: the probe throws (the row is held) and nothing is created', async () => {
    const r = rig();
    r.arm('purchase.order', 'create', 'lost-response');
    await expect(r.attempt()).rejects.toThrow();
    r.fake.seed('purchase.order', [{ ...r.fake.rows('purchase.order')[0], id: 4000 }]);
    const creates = r.count('purchase.order', 'create');
    await expect(r.attempt()).rejects.toThrow(/ambiguous/);
    expect(r.count('purchase.order', 'create')).toBe(creates);
  });

  it('I1 a lost create response whose order drifted from the composite (0.01 off) is held: nothing is created again', async () => {
    const r = rig();
    r.arm('purchase.order', 'create', 'lost-response');
    await expect(r.attempt()).rejects.toMatchObject({ code: 'external-unreachable' });
    r.fake.rows('purchase.order')[0].amount_untaxed = 50.01;   // Odoo's own figure differs from the edge's formula
    await expect(r.attempt()).rejects.toThrow(/ambiguous/);
    await expect(r.attempt()).rejects.toThrow(/ambiguous/);
    expect(r.count('purchase.order', 'create')).toBe(1);
    expect(r.fake.rows('purchase.order')).toHaveLength(1);
  });

  it('an order cancelled in Odoo is not revived or recreated: the command is rejected, naming the state', async () => {
    const r = rig();
    await r.attempt();
    r.fake.rows('purchase.order')[0].state = 'cancel';
    await expect(r.attempt()).rejects.toMatchObject({ code: 'commit-rejected', message: 'order-cancel' });
    expect(r.count('purchase.order', 'create')).toBe(1);
  });
});

describe('AC-OPP-012 an order that waits for approval inside Odoo', () => {
  it('is pushed-not-approved: the approve method is never called, the order is not issued, and a retry changes nothing', async () => {
    const r = rig({ doubleValidation: true });
    const first = await r.attempt();
    expect(first.canonical).toMatchObject({ erp_docstatus: 0, odoo_outcome: 'pushed-not-approved' });
    expect(r.fake.rows('purchase.order')[0].state).toBe('to approve');
    const again = await r.attempt();
    expect(again.canonical).toMatchObject({ erp_docstatus: 0, odoo_outcome: 'pushed-not-approved' });
    expect(r.count('purchase.order', 'button_approve')).toBe(0);
    expect(r.count('purchase.order', 'button_confirm')).toBe(1);
    expect(r.count('purchase.order', 'create')).toBe(1);
  });
});

describe('AC-OPP-013 / AC-OPP-014 a command that cannot be built writes nothing', () => {
  it.each([
    ['an unmapped item', { ...INPUT, lines: [{ name: 'Gasket', quantity: 1, rate: 1 }] }, CTX, 'item-unmapped: Gasket'],
    ['an unmapped vendor', { ...INPUT, vendor: null }, CTX, 'vendor-unmapped'],
    ['two projects', { ...INPUT, projectIds: ['p-1', 'p-2'] }, CTX, 'multiple-projects'],
    ['an unresolved cost account', INPUT, { ...CTX, costAccountId: null }, 'project-unlinked'],
  ] as const)('%s', async (_n, input, ctx, message) => {
    const r = rig({ input, ctx });
    await expect(r.adapter.commit(create())).rejects.toMatchObject({ code: 'commit-rejected', message });
    expect(r.fake.calls).toEqual([]);
  });
});

describe('the adapter refuses what P3 does not push', () => {
  it.each([['goods-receipt'], ['payment'], ['rfq']])('%s create is not available yet', async (kind) => {
    const r = rig();
    await expect(r.adapter.commit(create({ erp_doc_kind: kind }))).rejects.toMatchObject({ code: 'commit-rejected' });
    expect(r.fake.calls).toEqual([]);
  });
  it('owns procurement, refuses delete and other domains, and has no reads yet', async () => {
    const r = rig();
    expect([...r.adapter.capabilityMap]).toEqual(['procurement']);
    expect(r.adapter.tier).toBe('odoo');
    await expect(r.adapter.commit({ ...create(), operation: 'delete' })).rejects.toMatchObject({ code: 'commit-rejected' });
    await expect(r.adapter.commit({ ...create(), domain: 'companies' })).rejects.toMatchObject({ code: 'commit-rejected' });
  });
});

describe('AC-OPP-016 / AC-OPP-017 revising a pushed order edits it in place, once', () => {
  const REV_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002';
  const revise = (revision: number): AdapterCommand => ({
    domain: 'procurement', operation: 'revise' as never, idempotencyKey: `k-rev-${revision}`,
    record: { id: `${REV_ID.slice(0, -1)}${revision}`, erp_doc_kind: 'purchase-order', poId: PO_ID, revision },
  });
  const target = (a: string, b: string): ReviseLine[] => [{ itemRef: 'Cable tray', quantity: a, rate: '10.00', unit: '' }, { itemRef: 'Bolt', quantity: b, rate: '5.00', unit: '' }];
  const pushed = async () => {
    const r = rig();
    await r.attempt();
    r.state.orderId = r.fake.rows('purchase.order')[0].id;
    return r;
  };
  const writes = (r: ReturnType<typeof rig>) => r.count('purchase.order', 'write');

  it('raises one line and lowers another: applied once, Odoo total read back, the PMO order id is the canonical id', async () => {
    const r = await pushed();
    r.state.lines = target('6.000', '1.000');
    const result = await r.adapter.commit(revise(2));
    expect(r.fake.rows('purchase.order.line').map((l) => l.product_qty)).toEqual([6, 1]);
    expect(r.fake.rows('purchase.order')).toHaveLength(1);
    expect(r.fake.rows('purchase.order')[0].state).toBe('purchase');
    expect(result.canonical).toMatchObject({ id: PO_ID, amount: '65.00', erp_docstatus: 1 });
    expect(result.externalRecordId).toBe(`purchase.order:${r.state.orderId}`);
    expect(r.fake.rows('ir.model.data').map((d) => d.name)).toContain(`porev_${PO_ID.replaceAll('-', '_')}_2`);
  });

  it('a replay of the same revision writes nothing', async () => {
    const r = await pushed();
    r.state.lines = target('6.000', '1.000');
    await r.adapter.commit(revise(2));
    const before = writes(r);
    const again = await r.adapter.commit(revise(2));
    expect(writes(r)).toBe(before);
    expect(again.canonical).toMatchObject({ amount: '65.00' });
  });

  it('a recovery probe finds an applied revision and adopts it with the read-back', async () => {
    const r = await pushed();
    r.state.lines = target('6.000', '1.000');
    await r.adapter.commit(revise(2));
    expect(await recoverRevise(r.call, revise(2).record)).toMatchObject({ canonical: { id: PO_ID, amount: '65.00' } });
    expect(await recoverRevise(r.call, revise(3).record)).toBeNull();
  });

  it('AC-OPP-062 a revision owned by another PMO order is held before the recovery adapter can adopt it', async () => {
    const r = await pushed();
    r.state.lines = target('6.000', '1.000');
    await r.adapter.commit(revise(2));
    const before = r.count('purchase.order', 'write') + r.count('ir.model.data', 'create');

    await expect(recoverRevise(r.call, revise(2).record, async () => true)).rejects.toMatchObject({ code: 'command-held' });

    expect(r.count('purchase.order', 'write') + r.count('ir.model.data', 'create')).toBe(before);
  });

  it('a failure after the write and before the identifier: the retry writes nothing again and anchors', async () => {
    const r = await pushed();
    r.state.lines = target('6.000', '1.000');
    r.arm('ir.model.data', 'create', 'transport');
    await expect(r.adapter.commit(revise(2))).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(writes(r)).toBe(1);
    await r.adapter.commit(revise(2));
    expect(writes(r)).toBe(1);
    expect(r.fake.rows('ir.model.data')).toHaveLength(2);
  });

  it('I2 an older revision replayed after a newer one applied is held and rolls no line back', async () => {
    const r = await pushed();
    r.state.lines = target('9.000', '3.000');
    await r.adapter.commit(revise(3));   // revision 2's write was lost; revision 3 applied
    const linesAt3 = r.fake.rows('purchase.order.line').map((l) => [l.product_qty, l.price_unit]);
    const before = writes(r);
    r.state.lines = target('6.000', '1.000');
    await expect(r.adapter.commit(revise(2))).rejects.toMatchObject({ code: 'commit-rejected', message: 'revision-superseded' });
    await expect(recoverRevise(r.call, revise(2).record)).rejects.toMatchObject({ message: 'revision-superseded' });
    expect(writes(r)).toBe(before);
    expect(r.fake.rows('purchase.order.line').map((l) => [l.product_qty, l.price_unit])).toEqual(linesAt3);
    expect(r.fake.rows('ir.model.data').map((d) => d.name)).not.toContain(`porev_${PO_ID.replaceAll('-', '_')}_2`);
  });

  it('I2 a newer revision still applies after an older one (the guard only looks upward)', async () => {
    const r = await pushed();
    r.state.lines = target('6.000', '1.000');
    await r.adapter.commit(revise(2));
    r.state.lines = target('7.000', '1.000');
    await r.adapter.commit(revise(3));
    expect(r.fake.rows('purchase.order.line').map((l) => l.product_qty)).toEqual([7, 1]);
  });

  it('refuses a quantity below what was received with no write; a lower revision above it applies', async () => {
    const r = await pushed();
    r.fake.rows('purchase.order.line')[0].qty_received = 2;
    r.state.lines = target('1.000', '2.000');
    await expect(r.adapter.commit(revise(3))).rejects.toMatchObject({ code: 'commit-rejected', message: 'below-received: Cable tray' });
    expect(writes(r)).toBe(0);
    r.state.lines = target('2.000', '2.000');
    await r.adapter.commit(revise(4));
    expect(writes(r)).toBe(1);
  });

  it('refuses a cancelled or done order with no write, and never cancels anything even when billed', async () => {
    const r = await pushed();
    r.fake.rows('purchase.order.line')[0].qty_invoiced = 4;
    r.state.lines = target('5.000', '2.000');
    await r.adapter.commit(revise(2));
    for (const state of ['cancel', 'done']) {
      r.fake.rows('purchase.order')[0].state = state;
      r.state.lines = target('7.000', '2.000');
      await expect(r.adapter.commit(revise(5))).rejects.toMatchObject({ code: 'commit-rejected', message: `order-${state}` });
    }
    expect(writes(r)).toBe(1);
    expect(r.fake.calls.filter((c) => /cancel|unlink/.test(c.method))).toEqual([]);
  });
});

describe('AC-OPP-040 a vendor bill is created, anchored and posted once, and its money read back from Odoo', () => {
  const MOVE_FIELDS = (r: ReturnType<typeof rig>) => r.fake.rows('account.move')[0];
  const PRODUCT_LINES = (r: ReturnType<typeof rig>) => r.fake.rows('account.move.line').filter((l) => l.display_type === 'product');

  it('creates, anchors, posts and reads back: reference, vendor date, explicit taxes, cost account, order-line link, and the oracle\'s money', async () => {
    const r = rig();
    r.fake.seed('purchase.order.line', [{ id: 201, product_id: 55, qty_invoiced: 0, qty_received: 0 }]);
    const result = await r.attemptBill();
    const bill = MOVE_FIELDS(r);
    expect(r.fake.rows('account.move')).toHaveLength(1);
    expect(bill).toMatchObject({ move_type: 'in_invoice', state: 'posted', partner_id: 9, ref: 'INV-77', invoice_date: '2026-12-05', amount_untaxed: 50, amount_total: 54.5 });
    expect(PRODUCT_LINES(r).map((l) => [l.product_id, l.analytic_distribution, l.purchase_line_id])).toEqual([[55, { '101': 100 }, 201], [56, { '101': 100 }, false]]);
    expect(r.fake.rows('purchase.order.line')[0].qty_invoiced).toBe(4);
    expect(r.fake.rows('ir.model.data')).toEqual([expect.objectContaining({ module: 'pmo', model: 'account.move', res_id: bill.id, name: `bill_${BILL_ID.replaceAll('-', '_')}` })]);
    expect(bill.ref).not.toContain(BILL_ID);
    expect(result.externalRecordId).toBe(`account.move:${bill.id}`);   // model-qualified: Odoo ids are per model
    expect(result.canonical).toMatchObject({
      id: BILL_ID, vi_number: bill.name, reference_number: 'INV-77', invoice_date: '2026-12-05',
      amount: '55.50', tax_amount: '5.50', withheld_amount: '1.00', erp_outstanding_amount: '54.50', pmo_amount: '54.50', erp_docstatus: 1, erp_modified: bill.write_date,
    });
    expect(result.canonical).not.toHaveProperty('odoo_outcome');
    expect(r.count('account.move', 'action_post')).toBe(1);
  });

  it('a free-standing bill (no order) carries no link and the same cost account', async () => {
    const free: BillInput = { ...BILL_INPUT, lines: BILL_INPUT.lines.map(({ purchaseLineId: _p, ...l }) => l) };
    const r = rig({ bill: { input: free, ctx: BILL_CTX } });
    r.fake.seed('purchase.order.line', [{ id: 201, product_id: 55, qty_invoiced: 0, qty_received: 0 }]);
    await r.attemptBill();
    expect(PRODUCT_LINES(r).map((l) => [l.analytic_distribution, l.purchase_line_id])).toEqual([[{ '101': 100 }, false], [{ '101': 100 }, false]]);
    expect(r.fake.rows('purchase.order.line')[0].qty_invoiced).toBe(0);
  });

  it('AC-OPP-046 taxes are explicit: Odoo\'s hidden per-product default (10%) is never applied', async () => {
    const r = rig();
    const result = await r.attemptBill();
    expect(MOVE_FIELDS(r).amount_total).toBe(54.5);   // 50 + 5.50 VAT - 1.00 withholding, not 50 + 5 from the hidden default
    expect(result.canonical).not.toHaveProperty('odoo_outcome');
  });

  it('AC-OPP-042 a malformed tax set refuses before any Odoo call', async () => {
    const bad: BillCtx = { ...BILL_CTX, taxes: [{ ...PPH, liabilityAccount: false }] };
    const r = rig({ bill: { input: BILL_INPUT, ctx: bad } });
    await expect(r.adapter.commit(billCommand())).rejects.toMatchObject({ code: 'commit-rejected', message: 'config-rejected: Withholding 2%' });
    expect(r.fake.calls).toEqual([]);
  });

  it.each([
    ['an unmapped item', { ...BILL_INPUT, lines: [{ name: 'Gasket', quantity: 1, rate: 1 }] }, BILL_CTX, 'item-unmapped: Gasket'],
    ['an unmapped vendor', { ...BILL_INPUT, vendor: null }, BILL_CTX, 'vendor-unmapped'],
    ['two projects', { ...BILL_INPUT, projectIds: ['p-1', 'p-2'] }, BILL_CTX, 'multiple-projects'],
    ['an unresolved cost account', BILL_INPUT, { ...BILL_CTX, costAccountId: null }, 'project-unlinked'],
  ] as const)('a bill that cannot be built writes nothing: %s', async (_n, input, ctx, message) => {
    const r = rig({ bill: { input, ctx } });
    await expect(r.adapter.commit(billCommand())).rejects.toMatchObject({ code: 'commit-rejected', message });
    expect(r.fake.calls).toEqual([]);
  });
});

describe('AC-OPP-041 an interrupted bill ends with one posted bill and no second create', () => {
  const settled = (r: ReturnType<typeof rig>) => {
    expect(r.fake.rows('account.move')).toHaveLength(1);
    expect(r.fake.rows('account.move')[0].state).toBe('posted');
    expect(r.fake.rows('ir.model.data')).toHaveLength(1);
    expect(r.count('account.move', 'create')).toBe(1);
  };

  it('a failure between the create and the post: the retry finds the draft by its identifier and posts it (never creates)', async () => {
    const r = rig();
    r.arm('account.move', 'action_post', 'transport');
    await expect(r.attemptBill()).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(r.fake.rows('account.move')[0].state).toBe('draft');
    await r.attemptBill();
    settled(r);
    expect(r.count('account.move', 'action_post')).toBe(2);
  });

  it('a lost response on the post: the retry adopts the posted bill and posts nothing again', async () => {
    const r = rig();
    r.arm('account.move', 'action_post', 'lost-response');
    await expect(r.attemptBill()).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(r.fake.rows('account.move')[0].state).toBe('posted');
    const result = await r.attemptBill();
    settled(r);
    expect(r.count('account.move', 'action_post')).toBe(1);
    expect(result.canonical).toMatchObject({ erp_docstatus: 1, amount: '55.50' });
  });

  it('I1 a lost response on the create: the recovery sees an unanchored look-alike and HOLDS; it neither anchors nor posts it, and never creates a second', async () => {
    const r = rig();
    r.arm('account.move', 'create', 'lost-response');
    await expect(r.attemptBill()).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(r.fake.rows('account.move')[0].state).toBe('draft');
    await expect(r.attemptBill()).rejects.toMatchObject({ code: 'commit-rejected', message: 'ambiguous-anchor' });
    expect(r.fake.rows('ir.model.data')).toHaveLength(0);
    expect(r.count('account.move', 'create')).toBe(1);
    expect(r.count('account.move', 'action_post')).toBe(0);
  });

  it('I1 a failure writing the anchor: the recovery holds on the unanchored bill (it may be someone else\'s); nothing is posted or created', async () => {
    const r = rig();
    r.arm('ir.model.data', 'create', 'transport');
    await expect(r.attemptBill()).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(r.fake.rows('ir.model.data')).toHaveLength(0);
    await expect(r.attemptBill()).rejects.toMatchObject({ code: 'commit-rejected', message: 'ambiguous-anchor' });
    expect(r.count('account.move', 'create')).toBe(1);
    expect(r.count('account.move', 'action_post')).toBe(0);
  });

  it('idempotency: the same command twice is one bill, one create, one post', async () => {
    const r = rig();
    const first = await r.attemptBill();
    const second = await r.attemptBill();
    settled(r);
    expect(r.count('account.move', 'action_post')).toBe(1);
    expect(second.externalRecordId).toBe(first.externalRecordId);
    expect(second.canonical).toEqual(first.canonical);
  });

  it('doubt holds, never reissues: another unanchored bill of the vendor in the window beside a lost create is ambiguous', async () => {
    const r = rig();
    r.arm('account.move', 'create', 'lost-response');
    await expect(r.attemptBill()).rejects.toMatchObject({ code: 'external-unreachable' });
    r.fake.seed('account.move', [{ move_type: 'in_invoice', state: 'draft', partner_id: [9, 'Vendor'], amount_untaxed: 7, invoice_line_ids: [1], create_date: '2026-01-01 00:10:00' }]);
    await expect(r.attemptBill()).rejects.toMatchObject({ code: 'commit-rejected', message: 'ambiguous-anchor' });
    expect(r.count('account.move', 'create')).toBe(1);
    expect(r.count('account.move', 'action_post')).toBe(0);
  });

  it('a found document that is cancelled, or not a vendor bill, is refused and nothing is posted or created', async () => {
    const r = rig();
    await r.attemptBill();
    r.fake.rows('account.move')[0].state = 'cancel';
    await expect(r.attemptBill()).rejects.toMatchObject({ code: 'commit-rejected', message: 'bill-cancel' });
    r.fake.rows('account.move')[0].move_type = 'out_invoice';
    await expect(r.attemptBill()).rejects.toMatchObject({ code: 'commit-rejected', message: 'bill-not-a-vendor-bill' });
    expect(r.count('account.move', 'create')).toBe(1);
    expect(r.count('account.move', 'action_post')).toBe(1);
  });
});

describe('AC-OPP-044 / AC-OPP-020 what Odoo computed is flagged, never overwritten', () => {
  it('Odoo answers a different total than PMO sent (its VAT rate differs): needs attention, Odoo\'s money mirrored, the sent figure beside it', async () => {
    const r = rig();
    r.fake.rows('account.tax')[0].amount = 12;   // the directory said 11
    const result = await r.attemptBill();
    expect(result.canonical).toMatchObject({
      odoo_outcome: 'needs-attention', odoo_attention: ['total-mismatch'], pmo_amount: '54.50',
      amount: '56.00', tax_amount: '6.00', withheld_amount: '1.00', erp_outstanding_amount: '55.00',
    });
    expect(r.fake.rows('account.move')[0].state).toBe('posted');   // nothing was deleted or reversed
  });

  it('AC-OPP-020 a posted line without the project\'s cost account: needs attention "cost account missing"', async () => {
    const r = rig();
    r.arm('account.move', 'action_post', 'transport');
    await expect(r.attemptBill()).rejects.toMatchObject({ code: 'external-unreachable' });
    for (const line of r.fake.rows('account.move.line').filter((l) => l.display_type === 'product')) line.analytic_distribution = false;   // a clerk edits the draft in Odoo
    const result = await r.attemptBill();
    expect(result.canonical).toMatchObject({ odoo_outcome: 'needs-attention', odoo_attention: ['cost-account-missing'] });
  });
});

describe('Odoo ids are per model: a bill and an order can be the same number', () => {
  it('AC-OPP-062 a foreign owner holds a draft bill before the recovery probe posts it', async () => {
    const r = rig();
    r.arm('account.move', 'action_post', 'transport');
    await expect(r.attemptBill()).rejects.toMatchObject({ code: 'external-unreachable' });
    const posts = r.count('account.move', 'action_post');

    await expect(Reflect.apply(recoverBill, null, [r.call, billCommand().record, BILL_COMPOSITE, billExpect(), async () => true]))
      .rejects.toMatchObject({ code: 'command-held' });

    expect(r.count('account.move', 'action_post')).toBe(posts);
  });

  it('the bill\'s external reference is qualified by its model, so it never equals the order\'s even when the Odoo ids are equal', async () => {
    const r = rig();
    const order = await r.attempt();
    const bill = await r.attemptBill();
    const orderId = r.fake.rows('purchase.order')[0].id, billId = r.fake.rows('account.move')[0].id;
    expect(billId).toBe(orderId);                                  // the same number in two models
    expect(order.externalRecordId).toBe(`purchase.order:${orderId}`);
    expect(bill.externalRecordId).toBe(`account.move:${billId}`);
    expect(bill.externalRecordId).not.toBe(order.externalRecordId);   // external_refs is unique on (org, domain, id)
    expect(parseOdooExternalRef('account.move', bill.externalRecordId)).toBe(billId);
  });

  it('the recovery probes stay model-scoped: each finds its own document by its own anchor, and a replay returns the same references', async () => {
    const r = rig();
    const order = await r.attempt();
    const bill = await r.attemptBill();
    expect(await recoverOrder(r.call, create().record)).toMatchObject({ externalRecordId: order.externalRecordId, canonical: { id: PO_ID } });
    expect(await recoverBill(r.call, billCommand().record, BILL_COMPOSITE, billExpect())).toMatchObject({ externalRecordId: bill.externalRecordId, canonical: { id: BILL_ID } });
    expect(r.fake.rows('purchase.order')).toHaveLength(1);
    expect(r.fake.rows('account.move')).toHaveLength(1);
  });

  it('a bill id that equals ANOTHER model\'s id is not adopted through that model\'s anchor (a purchase order\'s identifier is not a bill\'s)', async () => {
    const r = rig();
    await r.attempt();   // order 1000 with identifier po_<id>
    r.fake.seed('ir.model.data', [{ module: 'pmo', name: `bill_${BILL_ID.replaceAll('-', '_')}`, model: 'purchase.order', res_id: 1000 }]);   // a mis-modelled identifier
    expect(await recoverBill(r.call, billCommand().record, undefined, billExpect())).toBeNull();
  });
});

describe('the bill of a payment request', () => {
  const facts = {
    request_id: BILL_ID, procurement_id: '32680000-0000-4000-8000-000000000c01', amount: 100, tax_treatment: 'exclusive' as const, tax_amount: 11,
    withheld_type: 'pph23' as const, withheld_amount: 2, invoice_number: 'INV-77', invoice_date: '2026-12-05', currency: 'IDR', description: 'First half',
  };
  const requestBill = (over = {}) => billCommand(paymentRequestBillForTier(paymentRequestBillCommand({ ...facts, ...over }, ['11', '12']), 'odoo'));
  const lines = (r: ReturnType<typeof rig>) => r.fake.rows('account.move.line').filter((l) => l.display_type === 'product');

  it('has one line for the net amount, and the total of the request', async () => {
    const r = rig();
    const result = await r.attemptBill(requestBill());
    expect(r.fake.rows('account.move')).toHaveLength(1);
    expect(r.fake.rows('account.move')[0]).toMatchObject({ state: 'posted', ref: 'INV-77', amount_untaxed: 100, amount_total: 109 });
    expect(lines(r).map((l) => [l.product_id, l.name, l.quantity, l.price_unit, l.purchase_line_id])).toEqual([[55, 'First half', 1, 100, false]]);
    expect(result.canonical).toMatchObject({ amount: '111.00', tax_amount: '11.00', withheld_amount: '2.00', pmo_amount: '109.00' });
    expect(result.canonical).not.toHaveProperty('odoo_outcome');
  });

  it('a second attempt adopts the same bill and judges it by the request, not by the purchase', async () => {
    const r = rig();
    const first = await r.attemptBill(requestBill());
    const second = await r.attemptBill(requestBill());
    expect(second).toEqual(first);
    expect(r.count('account.move', 'create')).toBe(1);
    expect(second.canonical).not.toHaveProperty('odoo_outcome');
  });

  it('a lost response on the create is looked for with the amount and the one line of the request, and held', async () => {
    const r = rig();
    r.arm('account.move', 'create', 'lost-response');
    await expect(r.attemptBill(requestBill())).rejects.toMatchObject({ code: 'external-unreachable' });
    await expect(r.attemptBill(requestBill())).rejects.toMatchObject({ message: 'ambiguous-anchor' });
    expect(r.count('account.move', 'create')).toBe(1);
  });

  it.each([['other VAT', { tax_amount: 12 }], ['other withheld tax', { withheld_amount: 3 }], ['the same total with other taxes', { tax_amount: 12, withheld_amount: 3 }]])(
    'taxes that do not give the amounts of the request are refused before any Odoo call: %s', async (_why, over) => {
      const r = rig();
      await expect(r.adapter.commit(requestBill(over))).rejects.toMatchObject({ code: 'commit-rejected', message: expect.stringContaining('taxes') });
      expect(r.fake.calls).toEqual([]);
    });

  it('the chosen rates must give exactly the VAT and the withheld tax', () => {
    const command = paymentRequestBillCommand(facts);
    expect(requestBillTaxesMatch(command, [{ rate: 11 }, { rate: -2 }])).toBe(true);
    expect(requestBillTaxesMatch(command, [{ rate: 11 }])).toBe(false);
    expect(requestBillTaxesMatch(command, [{ rate: 9 }])).toBe(false);
    expect(requestBillTaxesMatch(command, [])).toBe(false);
  });

  it('a bill without a payment request keeps its body, byte for byte, whatever else the command carries', async () => {
    const { paymentRequestId: _id, ...rest } = requestBill().record;
    for (const over of [{}, { ...rest, id: BILL_ID }]) {
      const r = rig();
      const sent: unknown[] = [];
      const call = ((model: string, method: string, body?: Record<string, unknown>) => {
        if (model === 'account.move' && method === 'create') sent.push(body);
        return r.call(model, method, body);
      }) as typeof r.call;
      const unused = () => Promise.reject(new Error('not used'));
      await createOdooProcurementAdapter({ call, resolveOrder: unused, resolveRevise: unused, resolveBill: async () => ({ input: BILL_INPUT, ctx: BILL_CTX }) }).commit(billCommand(over));
      expect(sent.map((b) => JSON.stringify(b))).toEqual(['{"vals_list":[{"move_type":"in_invoice","partner_id":9,"company_id":1,"currency_id":12,"ref":"INV-77","invoice_date":"2026-12-05","invoice_line_ids":[[0,0,{"product_id":55,"name":"Cable tray","quantity":4,"price_unit":10,"tax_ids":[[6,0,[11,12]]],"analytic_distribution":{"101":100},"purchase_line_id":201}],[0,0,{"product_id":56,"name":"Bolt","quantity":2,"price_unit":5,"tax_ids":[[6,0,[11,12]]],"analytic_distribution":{"101":100}}]]}]}']);
    }
  });
});

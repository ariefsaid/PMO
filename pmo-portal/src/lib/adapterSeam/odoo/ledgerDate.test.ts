/**
 * #2290: Odoo accepts a post dated in a closed period and quietly books it on a later day. Each money document reads that day back,
 * holds on a difference with the journal's words, and never posts or creates again. Runs through the shipped `dispatchMoneyWrite`.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Adapter, AdapterCommand, CommandResult } from '../contract.ts';
import { dispatchMoneyWrite, type DispatchMoneyOutboxDeps } from '../dispatch.ts';
import { bindCall, type OdooCall } from './client.ts';
import { createFakeOdoo } from './fakeOdoo.ts';
import { createOdooProcurementAdapter, recoverBill, recoverPayment } from './procurementAdapter.ts';
import type { BillTax } from './purchase/billBody.ts';
import { createFakeOutbox } from './purchase/fakeOutbox.ts';
import { createOdooRevenueAdapter, recoverInvoice, recoverReceipt } from './revenueAdapter.ts';

const ID = '77777777-7777-4777-8777-777777777777';
const SENT = '2026-11-03';
const TODAY = '2026-11-20';
const LOCK = '2026-11-30';
const OPEN_DAY = '2026-12-01';
const WINDOW = { createdAfter: '2000-01-01 00:00:00', createdBefore: '2099-01-01 00:00:00' };
const unused = async (): Promise<never> => { throw new Error('unused'); };

/** What a person decided about the held command (`resolve_held_outbox_command`). */
type Decided = { adoptedRef?: string; absentConfirmed?: boolean };
type Fake = ReturnType<typeof createFakeOdoo>;
interface Kind {
  model: string;
  command: AdapterCommand;
  build(call: OdooCall, fake: Fake): Promise<{ adapter: Adapter; probe: (recovery: boolean, decided?: Decided) => Promise<CommandResult | null> }>;
}

const VAT: BillTax = { id: 11, name: 'VAT 11%', rate: 11, active: true, companyId: 1, scope: 'purchase', liabilityAccount: false };
const bill = (taxes: BillTax[] = []): Kind => {
  const command: AdapterCommand = { domain: 'procurement', operation: 'create', idempotencyKey: 'k', record: { id: ID, erp_doc_kind: 'purchase-invoice', procurementId: 'case-1', invoiceDate: SENT } };
  const expected = { total: taxes.length ? '111.00' : '100.00', costAccountId: null };
  return {
    model: 'account.move', command,
    build: async (call) => ({
      adapter: createOdooProcurementAdapter({
        call, resolveOrder: unused, resolveRevise: unused,
        resolveBill: async () => ({
          input: { vendor: 'Vendor:9', reference: 'INV-77', invoiceDate: SENT, projectIds: [], lines: [{ name: 'Item', quantity: 1, rate: 100 }] },
          ctx: { companyId: 1, currencyId: 12, itemMap: { Item: '71' }, unitMap: {}, costAccountId: null, taxes },
        }),
      }),
      probe: (recovery) => recoverBill(call, command.record, recovery ? { partnerId: 9, amount: '100.00', lineCount: 1, ...WINDOW } : undefined, expected),
    }),
  };
};
const invoice: Kind = {
  model: 'account.move',
  command: { domain: 'revenue', operation: 'transition', idempotencyKey: 'k', record: { id: ID, erp_doc_kind: 'sales-invoice', verb: 'submit' } },
  build: async (call) => {
    const expected = { total: '100.00', costAccountId: null, date: SENT };
    return {
      adapter: createOdooRevenueAdapter({
        call,
        resolveInvoice: async () => ({
          input: { id: ID, customerId: 'c', invoiceDate: SENT, currency: 'IDR', referenceNumber: 'PO-77', lines: [{ itemId: 'i', description: 'Work', quantity: 1, unitPrice: 100, unit: 'km' }] },
          maps: { companyCurrency: 'IDR', partners: { c: 41 }, items: { i: { productId: 71, incomeAccountId: 149 } }, units: { km: 11 }, costAccountId: null, taxIds: [] },
          expect: expected,
        }),
      }),
      probe: (recovery, decided) => recoverInvoice(call, invoice.command.record, recovery ? { partnerId: 41, ...WINDOW } : undefined, expected, decided?.adoptedRef),
    };
  },
};
const receipt = (withheld = 0): Kind => {
  const command: AdapterCommand = { domain: 'revenue', operation: 'create', idempotencyKey: 'k', record: { id: ID, erp_doc_kind: 'incoming-payment', date: SENT, paid_amount: 100, received_amount: 100 - withheld, withheld_amount: withheld } };
  const input = { id: ID, orgId: 'o', date: SENT, currency: 'IDR', settled: 100, cash: 100 - withheld, withheld, ...(withheld ? { slipNumber: 'SLIP-1' } : {}) };
  return {
    model: 'account.payment', command,
    build: async (call, fake) => {
      fake.seed('account.move', [{ id: 123, name: 'INV/2026/00001', move_type: 'out_invoice', state: 'posted', partner_id: 41, currency_id: [12, 'IDR'], amount_untaxed: 100, amount_tax: 0, amount_total: 100, amount_residual: 100, write_date: '2026-11-03 10:00:00' }]);
      fake.seed('account.move.line', [{ id: 456, move_id: 123, account_type: 'asset_receivable', partner_id: 41, balance: 100, amount_residual: 100, reconciled: false }]);
      const composite = { partnerId: 41, amount: 100 - withheld, date: SENT, invoiceId: 123, ...WINDOW };
      return {
        adapter: createOdooRevenueAdapter({
          call, resolveInvoice: unused,
          resolveReceipt: async () => ({
            input, invoice: { id: 'inv', orgId: 'o', customerId: 'c', state: 'posted', outstanding: '100.00', currency: 'IDR' },
            defaults: { companyCurrency: 'IDR', partners: { c: 41 }, journalId: 7, inboundMethodLineId: 31, taxPrepaidAccountId: 88, accountCurrencies: { receivable: 'IDR', cash: 'IDR', taxPrepaid: 'IDR' } },
            recordedBy: 'u', invoiceRef: 'account.move:123',
          }),
        }),
        probe: (recovery, decided) => recoverReceipt(call, command.record, recovery ? composite : undefined, input, decided),
      };
    },
  };
};
const payment: Kind = {
  model: 'account.payment',
  command: { domain: 'procurement', operation: 'create', idempotencyKey: 'k', record: { id: ID, erp_doc_kind: 'payment', procurementId: 'case-1', invoiceId: 'inv-1', paid_amount: '100.00', date: SENT } },
  build: async (call, fake) => {
    fake.seed('account.journal', [{ id: 7, type: 'bank', outbound_payment_method_line_ids: [31] }]);
    const [billId] = await call<number[]>('account.move', 'create', { vals_list: [{ move_type: 'in_invoice', partner_id: 9, currency_id: 12, invoice_date: SENT, invoice_line_ids: [[0, 0, { product_id: 71, quantity: 1, price_unit: 100, tax_ids: [[6, 0, []]] }]] }] });
    await call('account.move', 'action_post', { ids: [billId] });
    fake.calls.length = 0;
    const billRef = `account.move:${billId}`;
    return {
      adapter: createOdooProcurementAdapter({
        call, resolveOrder: unused, resolveRevise: unused, resolveBill: unused,
        resolvePayment: async () => ({ billRef, amount: '100.00', date: SENT, vendorPartnerId: 9, journalId: 7, companyCurrencyId: 12 }),
      }),
      probe: (recovery, decided) => recoverPayment(call, payment.command.record, recovery ? { partnerId: 9, amount: '100.00', billId, ...WINDOW } : undefined, billRef, decided),
    };
  },
};

async function rig(kind: Kind, company: Record<string, unknown> = {}, today = TODAY) {
  const fake = createFakeOdoo({ key: 'k', today });
  fake.seed('res.company', [{ id: 1, name: 'Company', fiscalyear_lock_date: false, ...company }]);
  fake.seed('account.tax', [{ id: 11, name: 'VAT 11%', amount: 11 }]);
  fake.seed('product.product', [{ id: 71, name: 'Item', supplier_taxes_id: [], taxes_id: [], income_account_id: 149 }]);
  const call = bindCall({ baseUrl: 'https://odoo.example.test', apiKey: 'k', database: 'db1', fetchImpl: fake.fetch });
  const { adapter, probe } = await kind.build(call, fake);
  let decided: Decided | undefined;
  const reasons: string[] = [];
  const outbox = createFakeOutbox(false, (_d, _k, p) => probe(p?.recovery !== false, decided));
  const deps: DispatchMoneyOutboxDeps = { ...outbox.deps, markOutboxHeld: (id, reason, gen) => { reasons.push(reason); return outbox.deps.markOutboxHeld(id, reason, gen); } };
  const documents = () => fake.rows(kind.model).filter((r) => r.id !== 123);
  const before = documents().length;
  return {
    fake, reasons, state: outbox.state,
    dispatch: () => dispatchMoneyWrite({ adapter, command: kind.command, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: deps }),
    /** `release_outbox_hold` / `resolve_held_outbox_command`: both send the row back through `failed`, so the next claim probes first. */
    release: (decision?: Decided) => { decided = decision; deps.reissueOnInconclusiveAbsence = decision?.absentConfirmed === true; [...outbox.rows.values()][0].state = 'failed'; },
    made: () => documents().length - before,
    /** Everything that changes Odoo, except the stock identifier PMO writes for itself. */
    writes: () => fake.calls.filter((c) => ['create', 'write', 'action_post', 'action_create_payments', 'reconcile', 'unlink'].includes(c.method) && c.model !== 'ir.model.data').map((c) => `${c.model}/${c.method}`),
    newest: () => documents().at(-1)!,
  };
}

const KINDS: Array<[string, Kind]> = [['customer invoice', invoice], ['supplier bill', bill()], ['supplier payment', payment], ['customer receipt', receipt()], ['customer receipt with withholding', receipt(2)]];

describe('#2290 the ledger date is read back after a post', () => {
  it.each(KINDS)('%s: a post the ledger moved out of a closed period is held with the plain reason', async (_label, kind) => {
    const r = await rig(kind, { fiscalyear_lock_date: LOCK });
    await expect(r.dispatch()).rejects.toMatchObject({ code: 'command-held', message: `posted in the ledger on ${OPEN_DAY}, not ${SENT}` });
    expect(r.state()).toBe('held');
    expect(r.reasons).toEqual([`adapter-held: posted in the ledger on ${OPEN_DAY}, not ${SENT}`]);
    expect(r.made()).toBe(1);
  });

  it.each(KINDS)('%s: a retry of the held command, and a release of it, create and post nothing more', async (_label, kind) => {
    const r = await rig(kind, { fiscalyear_lock_date: LOCK });
    await expect(r.dispatch()).rejects.toMatchObject({ code: 'command-held' });
    const { writes, money } = { writes: r.writes(), money: [r.newest().amount, r.newest().amount_total] };
    await expect(r.dispatch()).rejects.toMatchObject({ code: 'command-held' });
    expect(r.writes()).toEqual(writes);
    r.release();
    await expect(r.dispatch()).rejects.toMatchObject({ code: 'command-held' });
    expect(r.state()).toBe('held');
    expect(r.reasons[1]).toBe(`recovery-probe-failed: posted in the ledger on ${OPEN_DAY}, not ${SENT}`);
    expect(r.writes()).toEqual(writes);
    expect(r.made()).toBe(1);
    expect([r.newest().amount, r.newest().amount_total]).toEqual(money);
  });

  it.each(KINDS.filter(([, kind]) => kind.model === 'account.payment'))('%s: a person who wrongly says it is not in Odoo still causes no second post', async (_label, kind) => {
    const r = await rig(kind, { fiscalyear_lock_date: LOCK });
    await expect(r.dispatch()).rejects.toMatchObject({ code: 'command-held' });
    const writes = r.writes();
    r.release({ absentConfirmed: true });
    await expect(r.dispatch()).rejects.toMatchObject({ code: 'command-held' });
    expect(r.state()).toBe('held');
    expect(r.writes()).toEqual(writes);
    expect(r.made()).toBe(1);
  });

  it.each(KINDS)('%s: a post in an open period is confirmed', async (_label, kind) => {
    const r = await rig(kind, { fiscalyear_lock_date: '2026-10-31' });
    await r.dispatch();
    expect(r.state()).toBe('confirmed');
    expect(r.made()).toBe(1);
  });

  it.each(KINDS.filter(([label]) => label !== 'supplier bill'))('%s: once a person names the document in Odoo, PMO records the ledger date and writes nothing to it', async (_label, kind) => {
    const r = await rig(kind, { fiscalyear_lock_date: LOCK });
    await expect(r.dispatch()).rejects.toMatchObject({ code: 'command-held' });
    const writes = r.writes();
    r.release({ adoptedRef: `${kind.model}:${r.newest().id}` });
    const { canonical } = await r.dispatch();
    expect(r.state()).toBe('confirmed');
    expect(canonical).toMatchObject(kind === invoice ? { invoice_date: OPEN_DAY } : { odoo_ledger_date: OPEN_DAY });
    expect(r.writes()).toEqual(writes);
  });
});

describe('#2290 a supplier bill is held only when a closed period moved it', () => {
  it.each([['later in the same month', TODAY, TODAY], ['in a later month', '2027-01-15', '2026-11-30']])('Odoo\'s own accounting date for a bill entered %s is not a difference', async (_label, today, booked) => {
    const r = await rig(bill(), {}, today);
    const { canonical } = await r.dispatch();
    expect(r.newest().date).toBe(booked);
    expect(canonical).toMatchObject({ invoice_date: SENT });
  });

  it.each([
    ['the purchase lock', { user_purchase_lock_date: SENT }, bill(), 'held'],
    ['the hard lock', { user_hard_lock_date: SENT }, bill(), 'held'],
    ['the tax lock on a taxed bill', { user_tax_lock_date: SENT }, bill([VAT]), 'held'],
    ['the tax lock on a bill with no tax', { user_tax_lock_date: SENT }, bill(), 'confirmed'],
    ['a lock that ends the day before the bill', { user_purchase_lock_date: '2026-11-02' }, bill(), 'confirmed'],
  ] as Array<[string, Record<string, unknown>, Kind, string]>)('%s', async (_label, company, kind, state) => {
    const r = await rig(kind, company);
    await r.dispatch().catch((e: { code?: string }) => expect(e.code).toBe('command-held'));
    expect(r.state()).toBe(state);
  });
});

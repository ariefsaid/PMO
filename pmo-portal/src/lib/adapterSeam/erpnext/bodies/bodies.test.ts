/**
 * FR-ENA-014/041 (R9-frozen `toBody`/`fromDoc`) — the exact minimal request bodies the R9 spike
 * (docs/spikes/2026-07-11-erpnext-pe-mandatory-fields.md) proved succeed against a live v15 bench, and
 * their inverse `fromDoc` canonical mapping. No invented fields — every `toBody` sends exactly what R9
 * proved necessary; the adapter/binding config supplies everything ERPNext itself won't default.
 */
import { describe, expect, it } from 'vitest';
import { AdapterError, type PmoRecord } from '../../contract.ts';
import type { ErpCtx } from '../doctypeRegistry.ts';
import { piToBody, piFromDoc, PI_FROM_DOC_FIELDS } from './purchaseInvoice.ts';
import { peToBody, peFromDoc } from './paymentEntry.ts';
import { poToBody, poFromDoc } from './purchaseOrder.ts';
import { grToBody, grFromDoc } from './goodsReceipt.ts';
import { mrToBody, mrFromDoc, MR_FROM_DOC_FIELDS } from './materialRequest.ts';
import { rfqToBody, rfqFromDoc } from './rfq.ts';
import { supplierQuotationToBody, supplierQuotationFromDoc } from './supplierQuotation.ts';
import { siToBody, siFromDoc } from './salesInvoice.ts';
import { paymentRequestBillCommand, paymentRequestBillForTier } from '../../paymentRequestBill.ts';

const CTX: ErpCtx = {
  refs: { supplier: 'Spike Supplier', po: 'PUR-ORD-2026-00001' },
  config: {
    company: 'PMO Smoke Co',
    default_cash_account: 'Cash - PSC',
    default_bank_account: null,
    default_payable_account: 'Creditors - PSC',
    default_warehouse: 'Stores - PSC',
    default_uom: 'Nos',
  },
};

function rec(fields: Record<string, unknown>): PmoRecord {
  return { id: 'pmo-1', ...fields };
}

describe('ERP tax ownership', () => {
  it('AC-DPP-003: SI and PI leave tax template selection and tax calculation to ERP defaults', () => {
    const record = rec({ items: [{ item_code: 'ITEM', qty: 1, rate: 1000 }],
      tax_rate: 12, tax_amount: 110, tax_base_numerator: 11, tax_base_denominator: 12,
      tax_template: 'PMO-supplied value must not override ERP configuration' });
    expect(siToBody(record, { ...CTX, refs: { customer: 'Customer' } })).toEqual({
      company: 'PMO Smoke Co', customer: 'Customer', items: [{ item_code: 'ITEM', qty: 1, rate: 1000 }],
    });
    expect(piToBody(record, CTX)).toEqual({
      company: 'PMO Smoke Co', supplier: 'Spike Supplier', items: [{ item_code: 'ITEM', qty: 1, rate: 1000 }],
    });
    for (const fromDoc of [siFromDoc, piFromDoc]) {
      const mirrored = fromDoc({ name: 'ERP-INVOICE', grand_total: '1110.03',
        total_taxes_and_charges: '110.03', outstanding_amount: '1110.03',
        taxes_and_charges: 'ERP configured template' });
      expect(mirrored.amount).toBe('1110.03');
      expect(mirrored.tax_amount).toBe('110.03');
      expect(mirrored.tax_template).toBe('ERP configured template');
      expect(mirrored.tax_rate).toBeUndefined();
    }
  });
});

describe('billing kind stays PMO metadata', () => {
  it('FR-012 never sends the billing kind to the ERP', () => {
    const record = rec({ items: [{ item_code: 'ITEM', qty: 1, rate: 1000 }], billingKind: 'other', billing_kind: 'other' });
    const body = JSON.stringify(siToBody(record, { ...CTX, refs: { customer: 'Customer' } }));
    expect(body).not.toMatch(/billing/i);
  });
});

describe('erpnext/bodies — R9-frozen toBody', () => {
  it('R9 §1 purchaseInvoice.ts: {company, supplier, items:[{item_code,qty,rate}]}', () => {
    const body = piToBody(rec({ items: [{ item_code: 'SPIKE-ITEM-1', qty: 1, rate: 150000 }] }), CTX);
    expect(body).toEqual({ company: 'PMO Smoke Co', supplier: 'Spike Supplier', items: [{ item_code: 'SPIKE-ITEM-1', qty: 1, rate: 150000 }] });
  });

  it('a bill line on the ERP order names the order and its line (po_detail), so ERPNext reads the order billed', () => {
    const body = piToBody(rec({ items: [
      { item_code: 'SPIKE-ITEM-1', qty: 2, rate: 100, po_item_child_name: 'po-line-1' },
      { item_code: 'FREIGHT', qty: 1, rate: 10 },
    ] }), CTX) as { items: Array<Record<string, unknown>> };
    expect(body.items).toEqual([
      { item_code: 'SPIKE-ITEM-1', qty: 2, rate: 100, purchase_order: 'PUR-ORD-2026-00001', po_detail: 'po-line-1' },
      { item_code: 'FREIGHT', qty: 1, rate: 10 },
    ]);
  });

  it('a bill with no ERP order sends no order fields', () => {
    const body = piToBody(rec({ items: [{ item_code: 'X', qty: 1, rate: 1, po_item_child_name: 'l' }] }), { ...CTX, refs: { supplier: 'Spike Supplier' } }) as { items: Array<Record<string, unknown>> };
    expect(body.items).toEqual([{ item_code: 'X', qty: 1, rate: 1 }]);
  });

  it('AC-VWH-034 amounts mode sends the server-built rows with an EMPTY template (an empty table is "no tax")', () => {
    const rows = [{ charge_type: 'Actual', account_head: 'Input VAT - SC', description: 'VAT', tax_amount: 110000, category: 'Total', add_deduct_tax: 'Add', included_in_print_rate: 0 }];
    expect(piToBody(rec({ items: [{ item_code: 'SPIKE-ITEM-1', qty: 1, rate: 1000000 }], taxes: rows, taxesFromAmounts: true }), CTX))
      .toMatchObject({ taxes_and_charges: '', taxes: rows });
    expect(piToBody(rec({ items: [{ item_code: 'SPIKE-ITEM-1', qty: 1, rate: 1000000 }], taxes: [], taxesFromAmounts: true }), CTX))
      .toMatchObject({ taxes_and_charges: '', taxes: [] });
  });

  it('AC-VWH-034 rows without the server marker or a template are never sent', () => {
    const body = piToBody(rec({ items: [{ item_code: 'SPIKE-ITEM-1', qty: 1, rate: 1 }], taxes: [{ charge_type: 'Actual' }] }), CTX) as Record<string, unknown>;
    expect(body).not.toHaveProperty('taxes');
    expect(body).not.toHaveProperty('taxes_and_charges');
  });

  it('AC-VWH-034 an ERPNext bill with no template mirrors tax_template null, never an empty string (DD-VWH-21)', () => {
    expect(piFromDoc({ name: 'ACC-PINV-2026-00900', grand_total: 1, taxes_and_charges: '' }).tax_template).toBeNull();
    expect(piFromDoc({ name: 'ACC-PINV-2026-00901', grand_total: 1, taxes_and_charges: 'PPN 11 - RIS' }).tax_template).toBe('PPN 11 - RIS');
  });

  it('purchaseInvoice.ts rejects empty items (FR-ENA-042, the 500-TypeError guard)', () => {
    expect(() => piToBody(rec({ items: [] }), CTX)).toThrow(/at least one line item/);
  });

  // #910 (DD-VPAY-6): the R9 §2 frozen core is EXTENDED — the body now ALSO always carries
  // posting_date/reference_date (= rec.date; a Bank-typed paid_from + the stamped reference_no
  // anchor needs reference_date) and refuses a binding that names no cash/bank account, instead of
  // silently sending `undefined` and dying as an opaque ERPNext mandatory-field error. The frozen
  // goal is unchanged: exactly the fields the R9 spike proved necessary, nothing invented.
  it('R9 §2 paymentEntry.ts (frozen core): adapter supplies paid_from/paid_to from binding config', () => {
    const body = peToBody(
      rec({ paid_amount: 150000, date: '2026-07-11', references: [{ reference_doctype: 'Purchase Invoice', reference_name: 'ACC-PINV-2026-00002', allocated_amount: 150000 }] }),
      CTX,
    );
    expect(body).toEqual({
      company: 'PMO Smoke Co',
      payment_type: 'Pay',
      party_type: 'Supplier',
      party: 'Spike Supplier',
      paid_amount: 150000,
      received_amount: 150000, // defaults to paid_amount when absent (R9 §2)
      paid_from: 'Cash - PSC',
      paid_to: 'Creditors - PSC',
      posting_date: '2026-07-11', // #910 (DD-VPAY-6): always sent now, = rec.date
      reference_date: '2026-07-11',
      references: [{ reference_doctype: 'Purchase Invoice', reference_name: 'ACC-PINV-2026-00002', allocated_amount: 150000 }],
    });
  });

  // ── #910 AC-VPAY-002 / FR-VPAY-007 — the always-send + fail-closed accounts body ──────────────

  it('AC-VPAY-002 the body always carries payment_type/party_type/party/amounts/accounts/posting_date/reference_date', () => {
    const body = peToBody(rec({ paid_amount: 1090000, date: '2026-10-08' }), CTX) as Record<string, unknown>;
    expect(body).toEqual({
      company: 'PMO Smoke Co',
      payment_type: 'Pay',
      party_type: 'Supplier',
      party: 'Spike Supplier', // ctx.refs.supplier — resolved server-side (Task 2), never from the payload
      paid_amount: 1090000,
      received_amount: 1090000, // mirrors paid_amount (same figure; the binding company currency governs)
      paid_from: 'Cash - PSC', // default_cash_account ?? default_bank_account
      paid_to: 'Creditors - PSC',
      posting_date: '2026-10-08',
      reference_date: '2026-10-08',
      references: [],
    });
  });

  it('AC-VPAY-002 a Bank-typed default posts with reference_date (a Bank paid_from + the stamped reference_no needs it)', () => {
    const ctx: ErpCtx = { ...CTX, config: { ...CTX.config, default_cash_account: null, default_bank_account: 'Bank - PSC' } };
    const body = peToBody(rec({ paid_amount: 100, date: '2026-10-08' }), ctx) as Record<string, unknown>;
    expect(body.paid_from).toBe('Bank - PSC');
    expect(body.reference_date).toBe('2026-10-08');
    expect(body.posting_date).toBe('2026-10-08');
  });

  function expectCommitRejected(run: () => unknown, pattern: RegExp): void {
    try {
      run();
      expect.unreachable('the body must refuse, never build');
    } catch (err) {
      expect(err).toBeInstanceOf(AdapterError);
      expect((err as AdapterError).code).toBe('commit-rejected');
      expect((err as AdapterError).message).toMatch(pattern);
    }
  }

  it('AC-VPAY-002 a binding with NEITHER cash nor bank refuses naming the Administration → Accounting setting', () => {
    const ctx: ErpCtx = { ...CTX, config: { ...CTX.config, default_cash_account: null, default_bank_account: null } };
    expectCommitRejected(() => peToBody(rec({ paid_amount: 100, date: '2026-10-08' }), ctx), /default_cash_account|default_bank_account/);
  });

  it('AC-VPAY-002 a binding with no default_payable_account refuses naming the setting', () => {
    const ctx: ErpCtx = { ...CTX, config: { ...CTX.config, default_payable_account: null } };
    expectCommitRejected(() => peToBody(rec({ paid_amount: 100, date: '2026-10-08' }), ctx), /default_payable_account/);
  });

  it('AC-VPAY-002 a payment refusal uses supplier wording', () => {
    expectCommitRejected(() => peToBody(rec({ paid_amount: 0, date: '2026-10-08' }), CTX), /supplier payment/i);
  });

  it('AC-VPAY-002 paid_amount absent or ≤ 0 is refused — never sent as undefined', () => {
    expectCommitRejected(() => peToBody(rec({ date: '2026-10-08' }), CTX), /paid_amount/);
    expectCommitRejected(() => peToBody(rec({ paid_amount: 0, date: '2026-10-08' }), CTX), /paid_amount/);
    expectCommitRejected(() => peToBody(rec({ paid_amount: -5, date: '2026-10-08' }), CTX), /paid_amount/);
  });

  it('AC-VPAY-002 the withheld bill pays the NET outstanding (1,090,000), never the 1,110,000 gross', () => {
    // AC-VWH-005's figures: gross 1,110,000, VAT 110,000, PPh 20,000 → ERPNext outstanding 1,090,000.
    // The amount is the caller's (the form defaults it to erp_outstanding_amount); the body echoes it verbatim.
    const body = peToBody(
      rec({
        paid_amount: 1090000,
        date: '2026-10-08',
        references: [{ reference_doctype: 'Purchase Invoice', reference_name: 'ACC-PINV-2026-00876', allocated_amount: 1090000 }],
      }),
      CTX,
    ) as Record<string, unknown>;
    expect(body.paid_amount).toBe(1090000);
    expect(body.received_amount).toBe(1090000);
  });

  it('AC-VPAY-002 a payload received_amount is IGNORED — received_amount always equals paid_amount (FR-VPAY-007)', () => {
    // FR-VPAY-007 pins received_amount = paid_amount (same figure; the binding company currency
    // governs). The command carries no currency pair, so a caller-supplied "received" figure could
    // only be a silent FX claim — the payload's copy is discarded and the builder echoes paid_amount.
    const body = peToBody(rec({ paid_amount: 1090000, received_amount: 77, date: '2026-10-08' }), CTX) as Record<string, unknown>;
    expect(body.paid_amount).toBe(1090000);
    expect(body.received_amount).toBe(1090000);
  });

  it('AC-VPAY-002 server-resolved allocation wins: refs.pi builds references[] when the payload carried none', () => {
    // DD-VPAY-2: the dispatch resolves the bill's ERP name; the body builder prefers it over an empty default.
    const ctx: ErpCtx = { ...CTX, refs: { ...CTX.refs, pi: 'ACC-PINV-2026-00910' } };
    const body = peToBody(rec({ paid_amount: 1090000, date: '2026-10-08' }), ctx) as Record<string, unknown>;
    expect(body.references).toEqual([
      { reference_doctype: 'Purchase Invoice', reference_name: 'ACC-PINV-2026-00910', allocated_amount: 1090000 },
    ]);
  });

  it('paymentEntry.ts falls back paid_from to default_bank_account when no cash account is configured', () => {
    const ctx: ErpCtx = { ...CTX, config: { ...CTX.config, default_cash_account: null, default_bank_account: 'Bank - PSC' } };
    // #910: rec.date now rides along (DD-VPAY-6 always-send posting/reference dates).
    const body = peToBody(rec({ paid_amount: 100, date: '2026-07-11' }), ctx) as Record<string, unknown>;
    expect(body.paid_from).toBe('Bank - PSC');
  });

  it('paymentEntry.ts unreferenced payment submits fine with references defaulting to []', () => {
    // #910: rec.date rides along (DD-VPAY-6); refs.pi absent ⇒ still an unreferenced (on-account) body.
    const body = peToBody(rec({ paid_amount: 50000, date: '2026-07-11' }), CTX) as Record<string, unknown>;
    expect(body.references).toEqual([]);
  });

  it('R9 §3 purchaseOrder.ts: company from the binding + schedule_date on the item row (mandatory)', () => {
    const body = poToBody(rec({ items: [{ item_code: 'SPIKE-ITEM-1', qty: 2, rate: 100000, schedule_date: '2026-07-18' }] }), CTX);
    expect(body).toEqual({
      company: 'PMO Smoke Co',
      supplier: 'Spike Supplier',
      items: [{ item_code: 'SPIKE-ITEM-1', qty: 2, rate: 100000, schedule_date: '2026-07-18' }],
    });
  });

  it('R9 §4 goodsReceipt.ts: company from the binding + purchase_order + purchase_order_item (the PO item child-row name) per row', () => {
    const body = grToBody(
      rec({ items: [{ item_code: 'SPIKE-ITEM-1', qty: 2, rate: 100000, po_item_child_name: 'i7d62dicpp' }] }),
      CTX,
    );
    expect(body).toEqual({
      company: 'PMO Smoke Co',
      supplier: 'Spike Supplier',
      items: [
        { item_code: 'SPIKE-ITEM-1', qty: 2, rate: 100000, purchase_order: 'PUR-ORD-2026-00001', purchase_order_item: 'i7d62dicpp' },
      ],
    });
  });

  it('R9 §0 + FR-ENA-110 materialRequest.ts: material_request_type=Purchase, company from binding', () => {
    const body = mrToBody(rec({ items: [{ item_code: 'SPIKE-ITEM-1', qty: 3, rate: 50000, schedule_date: '2026-07-20' }] }), CTX);
    expect(body).toEqual({
      material_request_type: 'Purchase',
      company: 'PMO Smoke Co',
      items: [{ item_code: 'SPIKE-ITEM-1', qty: 3, rate: 50000, schedule_date: '2026-07-20' }],
    });
  });

  it('FR-ENA-111 rfq.ts: company from the binding + supplier + item rows, with the binding config default_warehouse/default_uom + a hardcoded conversion_factor:1 per item + a hardcoded message_for_supplier (live-bench finding, task 6.4 fix-round: RFQ, unlike MR, does not server-default a warehouse — "Warehouse is mandatory for stock Item" — nor conversion_factor — "Conversion Factor is mandatory" — nor uom — "Value missing for: UOM" — nor message_for_supplier — "Value missing for Request for Quotation: Message for Supplier" — otherwise)', () => {
    const body = rfqToBody(rec({ items: [{ item_code: 'SPIKE-ITEM-1', qty: 5, schedule_date: '2026-07-25' }] }), CTX);
    expect(body).toEqual({
      company: 'PMO Smoke Co',
      suppliers: [{ supplier: 'Spike Supplier' }],
      message_for_supplier: 'Please submit your quotation.',
      items: [{ item_code: 'SPIKE-ITEM-1', qty: 5, schedule_date: '2026-07-25', conversion_factor: 1, warehouse: 'Stores - PSC', uom: 'Nos' }],
    });
  });

  it('FR-ENA-112 supplierQuotation.ts: company from the binding + supplier + item rows', () => {
    const body = supplierQuotationToBody(rec({ items: [{ item_code: 'SPIKE-ITEM-1', qty: 5, rate: 42000 }] }), CTX);
    expect(body).toEqual({
      company: 'PMO Smoke Co',
      supplier: 'Spike Supplier',
      items: [{ item_code: 'SPIKE-ITEM-1', qty: 5, rate: 42000 }],
    });
  });
});

describe('erpnext/bodies — fromDoc canonical mapping (decimal-string money, header total is the oracle)', () => {
  it('rounds ERP decimal text at the invoice mirror boundary', () => {
    expect(piFromDoc({ name: 'PI-1', grand_total: '10.075', outstanding_amount: '-10.075' }))
      .toMatchObject({ amount: '10.08', erp_outstanding_amount: '-10.08' });
  });

  it('piFromDoc maps grand_total/outstanding_amount/docstatus (never sums lines)', () => {
    const canonical = piFromDoc({
      name: 'ACC-PINV-2026-00002',
      posting_date: '2026-07-11',
      bill_no: null,
      grand_total: 150000,
      outstanding_amount: 0,
      docstatus: 1,
      modified: '2026-07-11 10:00:00.000000',
      amended_from: null,
    });
    expect(canonical).toMatchObject({
      id: 'ACC-PINV-2026-00002',
      vi_number: 'ACC-PINV-2026-00002',
      amount: '150000.00',
      erp_outstanding_amount: '0.00',
      erp_docstatus: 1,
    });
  });

  // #505: the PI mirror of siFromDoc's #478 tax half. Without these the PI mirror can only ever
  // fall back to '0.00' for tax_amount — a silently WRONG figure on any taxed ERP document.
  it('#505: piFromDoc mirrors the header tax facts verbatim (total_taxes_and_charges / taxes_and_charges)', () => {
    const canonical = piFromDoc({
      name: 'ACC-PINV-2026-00505',
      posting_date: '2026-08-20',
      bill_no: 'INV-9',
      grand_total: 111000,
      outstanding_amount: 111000,
      total_taxes_and_charges: 11000,
      taxes_and_charges: 'Indonesia PPN 11% - RIS',
      docstatus: 1,
      modified: '2026-08-20 10:00:00.000000',
      amended_from: null,
    });
    // Mirrored VERBATIM — ADR-0048: PMO reads money, never recomputes it. `tax_rate` is deliberately
    // NOT derived: the per-rate breakdown lives on the `taxes` CHILD table the list endpoint cannot
    // return, and a computed rate would be a PMO-invented figure.
    expect(canonical).toMatchObject({
      tax_amount: '11000.00',
      tax_template: 'Indonesia PPN 11% - RIS',
    });
    expect(canonical.tax_rate).toBeUndefined();
  });

  it('#505: PI_FROM_DOC_FIELDS requests every field piFromDoc reads, including the tax ones', () => {
    // The sweep builds its `fields=[…]` from this list. A field the mapper reads but the list does
    // not request comes back undefined — an adopted mirror row silently written with the wrong
    // figure (tax_amount would fall back to '0.00' on a taxed document).
    for (const field of ['grand_total', 'outstanding_amount', 'total_taxes_and_charges', 'taxes_and_charges']) {
      expect(PI_FROM_DOC_FIELDS as readonly string[]).toContain(field);
    }
  });

  // #876 (DD-VWH-2): a withholding bill's header — grand_total is the NET payable, total_taxes is VAT − PPh.
  it('AC-VWH-004 a bill with tax withheld mirrors the gross, the VAT and the withheld tax from the ERP header', () => {
    const canonical = piFromDoc({
      name: 'ACC-PINV-2026-00876', grand_total: 1090000, total_taxes_and_charges: 90000,
      taxes_and_charges_deducted: 20000, outstanding_amount: 1090000, taxes_and_charges: 'PPN 11 + PPh 23 - RIS', docstatus: 1,
    });
    expect(canonical).toMatchObject({
      amount: '1110000.00', tax_amount: '110000.00', withheld_amount: '20000.00', erp_outstanding_amount: '1090000.00',
    });
  });

  it('AC-VWH-004 a PPh-only bill (no VAT) mirrors a zero VAT, never a negative tax', () => {
    const canonical = piFromDoc({
      name: 'ACC-PINV-2026-00877', grand_total: 980000, total_taxes_and_charges: -20000,
      taxes_and_charges_deducted: 20000, outstanding_amount: 980000,
    });
    expect(canonical).toMatchObject({ amount: '1000000.00', tax_amount: '0.00', withheld_amount: '20000.00' });
  });

  it('AC-VWH-004 a return (debit note) keeps every figure negative (sign parity)', () => {
    const canonical = piFromDoc({
      name: 'ACC-PINV-RET-2026-00001', grand_total: -1090000, total_taxes_and_charges: -90000,
      taxes_and_charges_deducted: -20000, outstanding_amount: -1090000,
    });
    expect(canonical).toMatchObject({ amount: '-1110000.00', tax_amount: '-110000.00', withheld_amount: '-20000.00' });
  });

  it('AC-VWH-004 a payload without the deducted total leaves withholding unknown and the header verbatim', () => {
    const canonical = piFromDoc({ name: 'ACC-PINV-2026-00878', grand_total: 1090000, total_taxes_and_charges: 90000, outstanding_amount: 1090000 });
    expect(canonical.amount).toBe('1090000.00');
    expect(canonical.tax_amount).toBe('90000.00');
    expect(canonical).not.toHaveProperty('withheld_amount');
  });

  it('AC-VWH-004 PI_FROM_DOC_FIELDS requests taxes_and_charges_deducted (the sweep reads it from the list endpoint)', () => {
    expect(PI_FROM_DOC_FIELDS as readonly string[]).toContain('taxes_and_charges_deducted');
  });

  // #876: the bill's currency is the ERP doc's, so the mirror never inherits the org default by accident.
  it('AC-VWH-005 piFromDoc mirrors the bill currency verbatim and PI_FROM_DOC_FIELDS requests it', () => {
    expect(piFromDoc({ name: 'ACC-PINV-2026-00879', grand_total: 1090000, currency: 'IDR' }).currency).toBe('IDR');
    expect(piFromDoc({ name: 'ACC-PINV-2026-00880', grand_total: 1090000 }).currency).toBeNull();
    expect(PI_FROM_DOC_FIELDS as readonly string[]).toContain('currency');
  });

  it('peFromDoc maps paid_amount -> amount exactly; absent optional -> null', () => {
    const canonical = peFromDoc({ name: 'ACC-PAY-2026-00001', paid_amount: 150000, reference_no: null, docstatus: 1, modified: '2026-07-11 10:00:00.000000' });
    expect(canonical).toMatchObject({ id: 'ACC-PAY-2026-00001', pay_number: 'ACC-PAY-2026-00001', amount: '150000.00', reference_number: null });
  });

  it('poFromDoc maps grand_total -> amount (the oracle)', () => {
    const canonical = poFromDoc({ name: 'PUR-ORD-2026-00001', grand_total: 200000, docstatus: 1, modified: '2026-07-11 10:00:00.000000' });
    expect(canonical).toMatchObject({ id: 'PUR-ORD-2026-00001', po_number: 'PUR-ORD-2026-00001', amount: '200000.00' });
  });

  it('grFromDoc maps the PO link + docstatus', () => {
    const canonical = grFromDoc({ name: 'MAT-PRE-2026-00001', items: [{ purchase_order: 'PUR-ORD-2026-00001' }], docstatus: 1, modified: '2026-07-11 10:00:00.000000' });
    expect(canonical).toMatchObject({ id: 'MAT-PRE-2026-00001', gr_number: 'MAT-PRE-2026-00001' });
  });

  it('mrFromDoc maps the pr_number + docstatus', () => {
    const canonical = mrFromDoc({ name: 'MAT-REQ-2026-00001', docstatus: 0, modified: '2026-07-11 10:00:00.000000' });
    expect(canonical).toMatchObject({ id: 'MAT-REQ-2026-00001', pr_number: 'MAT-REQ-2026-00001', erp_docstatus: 0 });
  });

  it('Material Request: the sweep never asks ERPNext for `total` and never writes an amount (the doctype has no total — v16 rejects the list call with 417)', () => {
    expect(MR_FROM_DOC_FIELDS).not.toContain('total');
    expect(mrFromDoc({ name: 'MAT-REQ-2026-00002', docstatus: 1, total: 500 })).not.toHaveProperty('amount');
  });

  it('rfqFromDoc maps the rfq_number + docstatus', () => {
    const canonical = rfqFromDoc({ name: 'PUR-RFQ-2026-00001', docstatus: 1, modified: '2026-07-11 10:00:00.000000' });
    expect(canonical).toMatchObject({ id: 'PUR-RFQ-2026-00001', rfq_number: 'PUR-RFQ-2026-00001' });
  });

  it('supplierQuotationFromDoc maps grand_total->total_amount (oracle) + valid_till->valid_until; is_selected is PMO-only', () => {
    const canonical = supplierQuotationFromDoc({ name: 'PUR-SQTN-2026-00001', grand_total: 42000, valid_till: '2026-08-01', docstatus: 1, modified: '2026-07-11 10:00:00.000000' });
    expect(canonical).toMatchObject({ id: 'PUR-SQTN-2026-00001', vq_number: 'PUR-SQTN-2026-00001', total_amount: '42000.00', valid_until: '2026-08-01' });
    expect(canonical).not.toHaveProperty('is_selected');
  });
});

describe('the bill of a payment request', () => {
  const REQUEST = '32680000-0000-4000-8000-000000001001';
  const command = paymentRequestBillForTier(paymentRequestBillCommand({
    request_id: REQUEST, procurement_id: '32680000-0000-4000-8000-000000000c01', amount: 100, tax_treatment: 'exclusive', tax_amount: 11,
    withheld_type: 'pph23', withheld_amount: 2, invoice_number: 'INV-1', invoice_date: '2026-12-01', currency: 'IDR', description: 'First half',
  }), 'erpnext');
  const taxes = [
    { charge_type: 'Actual', account_head: 'Input VAT - SC', tax_amount: 11, add_deduct_tax: 'Add' },
    { charge_type: 'Actual', account_head: 'PPh 23 - SC', tax_amount: 2, add_deduct_tax: 'Deduct' },
  ];
  const items = [
    { item_code: 'PUMP', qty: 2, rate: 300, description: 'Pump', po_item_child_name: 'po-line-1' },
    { item_code: 'HOSE', qty: 4, rate: 100, po_item_child_name: 'po-line-2' },
  ];

  it('has one line for the net amount of the request, in place of the lines of the purchase', () => {
    expect(piToBody(rec({ ...command, items, taxes, taxesFromAmounts: true }), CTX)).toEqual({
      company: 'PMO Smoke Co', supplier: 'Spike Supplier', items: [{ item_code: 'PUMP', qty: 1, rate: 100, description: 'First half' }],
      bill_no: 'INV-1', bill_date: '2026-12-01', taxes_and_charges: '', taxes,
    });
  });
  it('keeps the order link of a one-line purchase that is billed in full', () => {
    const one = [{ item_code: 'PUMP', qty: 4, rate: 25, po_item_child_name: 'po-line-1' }];
    const body = piToBody(rec({ ...command, items: one, taxes, taxesFromAmounts: true }), CTX) as { items: unknown[] };
    expect(body.items).toEqual([{ item_code: 'PUMP', qty: 4, rate: 25, description: 'First half', purchase_order: 'PUR-ORD-2026-00001', po_detail: 'po-line-1' }]);
  });
  it('without an order has one line without an item code, on the expense account of the request', () => {
    const own = [{ item_code: 'First half', qty: 1, rate: 111 }];
    const line = { item_name: 'First half', description: 'First half', qty: 1, rate: 100, expense_account: 'Materials - SC' };
    const sent = (change: object) => (piToBody(rec({ ...command, expenseAccount: 'Materials - SC', items: own, taxes, taxesFromAmounts: true, ...change }), CTX) as { items: unknown[] }).items;
    expect(sent({})).toEqual([expect.objectContaining(line)]);
    expect(sent({})[0]).not.toHaveProperty('item_code');
    expect(sent({})[0]).not.toHaveProperty('purchase_order');
    // An ERPNext item name holds 140 characters; the description keeps the whole text.
    expect(sent({ description: 'x'.repeat(200) })).toEqual([expect.objectContaining({ item_name: 'x'.repeat(140), description: 'x'.repeat(200) })]);
    expect(() => sent({ taxes: undefined })).toThrow(/payment request bill/);
  });
  it('is refused when it is damaged, or when ERPNext would add its own default taxes', () => {
    expect(() => piToBody(rec({ ...command, amount: 0, items, taxes, taxesFromAmounts: true }), CTX)).toThrow(/payment request bill/);
    expect(() => piToBody(rec({ ...command, items }), CTX)).toThrow(/payment request bill/);
  });
  it('a bill without a payment request keeps its body, byte for byte, whatever else the command carries', () => {
    const { paymentRequestId: _id, referenceNumber: _n, invoiceDate: _d, ...rest } = command;
    const expected = '{"company":"PMO Smoke Co","supplier":"Spike Supplier","items":[{"item_code":"PUMP","qty":2,"rate":300,"purchase_order":"PUR-ORD-2026-00001","po_detail":"po-line-1","description":"Pump"},{"item_code":"HOSE","qty":4,"rate":100,"purchase_order":"PUR-ORD-2026-00001","po_detail":"po-line-2"}],"bill_no":"B-9","bill_date":"2026-11-30","taxes_and_charges":"","taxes":[]}';
    const direct = { erp_doc_kind: 'purchase-invoice', items, taxes: [], taxesFromAmounts: true, referenceNumber: 'B-9', invoiceDate: '2026-11-30' };
    expect(JSON.stringify(piToBody(rec(direct), CTX))).toBe(expected);
    expect(JSON.stringify(piToBody(rec({ ...rest, ...direct }), CTX))).toBe(expected);
  });
});

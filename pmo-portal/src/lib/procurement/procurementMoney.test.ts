import { describe, expect, it } from 'vitest';
import { billSupplierUnpaid, billUnpaidWithTax, markPaidAmount, procurementMoney, supplierUnpaid, unpaidWithTax, withLinkedDocuments } from './procurementMoney';

describe('procurementMoney', () => {
  it('uses the recorded procurement total when a request amount is missing', () => {
    expect(procurementMoney({ total_value: 3400, purchase_requests: [{ amount: null }] }).requested)
      .toEqual({ amount: 3400, unknown: false });
  });

  it('uses the most specific recorded figures and reports the unpaid balance', () => {
    const money = procurementMoney({
      total_value: 100,
      purchase_requests: [{ amount: 90 }],
      purchase_orders: [{ amount: 110 }],
      procurement_invoices: [{ amount: 80, erp_outstanding_amount: null }],
      payments: [{ amount: 25, status: 'Paid' }],
      erpDocuments: [
        { doctype: 'Purchase Order', grand_total: 10, outstanding_amount: null },
        { doctype: 'Purchase Invoice', grand_total: 20, outstanding_amount: 12 },
        { doctype: 'Payment Entry', grand_total: 5, outstanding_amount: null },
      ],
    });

    expect(money).toMatchObject({
      requested: { amount: 90, unknown: false },
      ordered: { amount: 120, unknown: false },
      invoiced: { amount: 100, unknown: false },
      paid: { amount: 30, unknown: false },
      unpaid: { amount: 70, unknown: false },
      mostReal: { kind: 'paid', amount: 30 },
    });
  });

  it('keeps a missing amount unknown instead of treating it as zero', () => {
    const money = procurementMoney({
      total_value: 100,
      purchase_requests: [{ amount: 100 }],
      purchase_orders: [{ amount: null }],
      procurement_invoices: [],
      payments: [],
      erpDocuments: [],
    });

    expect(money.ordered).toEqual({ amount: null, unknown: true });
    expect(money.unknown.has('ordered')).toBe(true);
    expect(money.mostReal).toEqual({ kind: 'requested', amount: 100 });
  });

  it('uses ERP outstanding amounts when every invoice is linked from the accounting system', () => {
    const money = procurementMoney({
      total_value: 100,
      purchase_requests: [],
      purchase_orders: [],
      procurement_invoices: [],
      payments: [],
      erpDocuments: [
        { doctype: 'Purchase Invoice', grand_total: 60, outstanding_amount: 14 },
        { doctype: 'Purchase Invoice', grand_total: 40, outstanding_amount: 10 },
      ],
    });

    expect(money.invoiced).toEqual({ amount: 100, unknown: false });
    expect(money.unpaid).toEqual({ amount: 24, unknown: false });
  });

  it('marks requested unknown when no purchase request exists but a later document does', () => {
    const money = procurementMoney({
      total_value: 110500,
      purchase_requests: [],
      purchase_orders: [{ amount: 110500 }],
      procurement_invoices: [],
      payments: [],
      erpDocuments: [],
    });

    expect(money.requested).toEqual({ amount: null, unknown: true });
    expect(money.ordered).toEqual({ amount: 110500, unknown: false });
    expect(money.mostReal).toEqual({ kind: 'ordered', amount: 110500 });
  });

  it('keeps empty ordered, invoiced, and paid figures distinct from recorded zeroes', () => {
    const empty = procurementMoney({
      total_value: 100,
      purchase_requests: [],
      purchase_orders: [],
      procurement_invoices: [],
      payments: [],
      erpDocuments: [],
    });
    const recordedZero = procurementMoney({
      total_value: 100,
      purchase_requests: [],
      purchase_orders: [{ amount: 0 }],
      procurement_invoices: [{ amount: 0 }],
      payments: [{ amount: 0, status: 'Paid' }],
      erpDocuments: [],
    });

    expect(empty.ordered).toEqual({ amount: null, unknown: false });
    expect(empty.invoiced).toEqual({ amount: null, unknown: false });
    expect(empty.paid).toEqual({ amount: null, unknown: false });
    expect(recordedZero.ordered).toEqual({ amount: 0, unknown: false });
    expect(recordedZero.invoiced).toEqual({ amount: 0, unknown: false });
    expect(recordedZero.paid).toEqual({ amount: 0, unknown: false });
  });
});

describe('supplierUnpaid (SEC-RS-2: the one owed-to-suppliers figure)', () => {
  it('is the supplier invoice amount less Paid payments, not the procurement value', () => {
    expect(supplierUnpaid({
      total_value: 1000,
      procurement_invoices: [{ amount: 1110 }],
      payments: [{ amount: 400, status: 'Paid' }, { amount: 300, status: 'Scheduled' }],
    })).toEqual({ amount: 710, unknown: false });
  });

  it('is unknown, not zero, when no supplier invoice amount is on record', () => {
    expect(supplierUnpaid({ total_value: 1000, procurement_invoices: [], payments: [] })).toEqual({ amount: null, unknown: true });
    expect(supplierUnpaid({ total_value: 1000 })).toEqual({ amount: null, unknown: true });
  });

  it('is unknown when an invoice amount is missing', () => {
    expect(supplierUnpaid({ procurement_invoices: [{ amount: null }], payments: [] })).toEqual({ amount: null, unknown: true });
  });

  it('#2600 a voided bill never counts: only the live bill is owed', () => {
    const input = {
      procurement_invoices: [{ amount: 900, voided_at: '2026-11-01T00:00:00Z' }, { amount: 300, voided_at: null }],
      payments: [],
    };
    expect(supplierUnpaid(input)).toEqual({ amount: 300, unknown: false });
    expect(procurementMoney(input).invoiced).toEqual({ amount: 300, unknown: false });
  });

  it('#2600 a procurement whose only bill is voided has no supplier invoice on record (unknown, not owed)', () => {
    expect(supplierUnpaid({ procurement_invoices: [{ amount: 900, voided_at: '2026-11-01T00:00:00Z' }], payments: [] }))
      .toEqual({ amount: null, unknown: true });
  });

  it('adds up what is open on each live bill, and a payment of a bill never pays for another bill', () => {
    const bills = [{ id: 'a', amount: 100 }, { id: 'b', amount: 200 }];
    expect(supplierUnpaid({ procurement_invoices: bills, payments: [{ amount: 40, status: 'Paid' }] })).toEqual({ amount: 260, unknown: false });
    expect(supplierUnpaid({ procurement_invoices: bills, payments: [{ amount: 120, status: 'Paid', invoice_id: 'a' }] })).toEqual({ amount: 200, unknown: false });
  });

  it('counts what the supplier still receives: with exclusive tax, less withheld tax and back-charges', () => {
    expect(supplierUnpaid({ procurement_invoices: [{ amount: 1000, tax_treatment: 'exclusive', tax_amount: 110, withheld_amount: 20, deduction_amount: 50 }], payments: [] }))
      .toEqual({ amount: 1040, unknown: false });
  });

  it('leaves out a bill and a payment that the accounting system cancelled', () => {
    expect(supplierUnpaid({
      procurement_invoices: [{ amount: 100 }, { amount: 70, erp_docstatus: 2 }],
      payments: [{ amount: 30, status: 'Paid', erp_cancelled_at: '2026-11-01T00:00:00Z' }],
    })).toEqual({ amount: 100, unknown: false });
  });

  it('is zero when the invoice is fully paid', () => {
    expect(supplierUnpaid({ procurement_invoices: [{ amount: 500 }], payments: [{ amount: 500, status: 'Paid' }] })).toEqual({ amount: 0, unknown: false });
  });
});

describe('withheld tax in the shared unpaid figure', () => {
  const bill = (over = {}) => ({ amount: 1_110_000, tax_treatment: 'inclusive', tax_amount: 110_000, withheld_amount: 20_000, voided_at: null, ...over });
  const paid = (amount: number) => [{ amount, status: 'Paid' }];
  it('a bill paid without its withheld tax owes nothing, whether the amount includes its tax or not', () => {
    expect(supplierUnpaid({ procurement_invoices: [bill()], payments: paid(1_090_000) })).toEqual({ amount: 0, unknown: false });
    expect(supplierUnpaid({ procurement_invoices: [bill({ amount: 1_000_000, tax_treatment: 'exclusive' })], payments: paid(1_090_000) })).toEqual({ amount: 0, unknown: false });
    expect(supplierUnpaid({ procurement_invoices: [bill({ amount: 1_000_000, tax_treatment: 'exclusive', tax_amount: 0 })], payments: paid(980_000) })).toEqual({ amount: 0, unknown: false });
  });
  it('before the payment it is what the supplier receives, and after a part payment what is left of it', () => {
    expect(supplierUnpaid({ procurement_invoices: [bill()], payments: [] }).amount).toBe(1_090_000);
    expect(supplierUnpaid({ procurement_invoices: [bill()], payments: paid(90_000) }).amount).toBe(1_000_000);
  });
  it('adds the tax that the amount leaves out, and no withheld tax of a voided bill counts', () => {
    expect(supplierUnpaid({ procurement_invoices: [bill({ amount: 1_000_000, tax_treatment: 'exclusive' })], payments: [] }).amount).toBe(1_090_000);
    expect(supplierUnpaid({ procurement_invoices: [bill({ withheld_amount: 0 }), bill({ voided_at: '2026-12-01T00:00:00Z' })], payments: [] }).amount).toBe(1_110_000);
  });
  it('counts a bill of the accounting system beside it in full', () => {
    expect(supplierUnpaid({ procurement_invoices: [bill()], payments: [], erpDocuments: [{ doctype: 'Purchase Invoice', grand_total: 100, outstanding_amount: 100 }] }).amount).toBe(1_090_100);
  });
});

describe('billSupplierUnpaid — what the supplier still receives for one bill', () => {
  const bill = { id: 'b1', amount: 1_000_000, tax_treatment: 'exclusive', tax_amount: 110_000, withheld_amount: 20_000, voided_at: null };
  it('is the bill with its tax, less the withheld tax and the payments', () => {
    expect(billSupplierUnpaid(bill, [bill], [])).toBe(1_090_000);
    expect(billSupplierUnpaid(bill, [bill], [{ invoice_id: 'b1', amount: 90_000, status: 'Paid' }])).toBe(1_000_000);
    expect(billSupplierUnpaid(bill, [bill], [{ invoice_id: 'b1', amount: 1_100_000, status: 'Paid' }])).toBe(0);
  });
  it('a tax that is chosen and not saved yet counts in place of the recorded one', () => {
    expect(billSupplierUnpaid({ ...bill, withheld_amount: 0 }, [bill], [], 20_000)).toBe(1_090_000);
    expect(billSupplierUnpaid(bill, [bill], [], 0)).toBe(1_110_000);
  });
  it('is null when the bill has no amount', () => expect(billSupplierUnpaid({ ...bill, amount: null }, [bill], [])).toBeNull());
});

describe('markPaidAmount — what Mark as Paid records', () => {
  const bill = (id: string, over = {}) => ({ id, amount: 1_000_000, tax_treatment: 'exclusive', tax_amount: 110_000, withheld_amount: 0, voided_at: null, payment_request_id: 'r1', ...over });
  const purchase = (over = {}) => ({ total_value: 5, invoices: [bill('b1')], payments: [], ...over });
  it('takes off the chosen tax', () => expect(markPaidAmount(purchase(), (id) => (id === 'b1' ? 20_000 : undefined))).toBe(1_090_000));
  it('leaves out a voided and a cancelled bill of a request', () => {
    expect(markPaidAmount(purchase({ invoices: [bill('b1'), bill('b2', { voided_at: '2026-12-01' }), bill('b3', { erp_docstatus: 2 }), bill('b4', { erp_cancelled_at: '2026-12-01' })] }))).toBe(1_110_000);
  });
  it('is the scheduled payment when there is one, and the purchase total without a bill', () => {
    expect(markPaidAmount(purchase({ payments: [{ amount: 700, status: 'Scheduled' }] }))).toBe(700);
    expect(markPaidAmount(purchase({ invoices: [] }))).toBe(5);
  });
});

describe('withLinkedDocuments (L12: one supplier-invoice amount on every screen)', () => {
  it('L12 a supplier invoice recorded only in the accounting system reads its linked document amount', () => {
    const rows = [{ id: 'p1', total_value: 110_500, procurement_invoices: [], payments: [] }, { id: 'p2', total_value: 5, procurement_invoices: [], payments: [] }];
    const linked = withLinkedDocuments(rows, [{ procurementId: 'p1', doctype: 'Purchase Invoice', grandTotal: 62_000, outstanding: 62_000 }])!;
    expect(supplierUnpaid(linked[0])).toEqual({ amount: 62_000, unknown: false });
    expect(linked[1]).toBe(rows[1]);
    expect(withLinkedDocuments(rows, [])).toBe(rows);
  });
});

describe('unpaidWithTax (#3864) — what is still owed, the tax of an exclusive bill included', () => {
  const exclusive = { amount: 2_100_000, tax_treatment: 'exclusive', tax_amount: 231_000, voided_at: null };

  it('adds the tax of a live exclusive-tax bill when nothing is paid', () => {
    expect(unpaidWithTax({ procurement_invoices: [exclusive], payments: [] }))
      .toEqual({ amount: 2_331_000, net: 2_100_000, tax: 231_000, withheld: 0, paid: 0, breakdown: true });
  });
  it('takes the payments off the amount with tax after a part payment', () => {
    expect(unpaidWithTax({ procurement_invoices: [exclusive], payments: [{ amount: 1_000_000, status: 'Paid' }] }))
      .toEqual({ amount: 1_331_000, net: 2_100_000, tax: 231_000, withheld: 0, paid: 1_000_000, breakdown: true });
  });
  it('adds no tax to an inclusive-tax bill: its amount already holds it', () => {
    const inclusive = { amount: 2_331_000, tax_treatment: 'inclusive', tax_amount: 231_000, voided_at: null };
    expect(unpaidWithTax({ procurement_invoices: [inclusive], payments: [{ amount: 331_000, status: 'Paid' }] }))
      .toEqual({ amount: 2_000_000, net: 2_331_000, tax: 0, withheld: 0, paid: 331_000, breakdown: true });
  });
  it('is floored at 0 when the payments pass the amount with tax', () => {
    expect(unpaidWithTax({ procurement_invoices: [exclusive], payments: [{ amount: 3_000_000, status: 'Paid' }] })?.amount).toBe(0);
  });
  it('counts only payments with the status Paid', () => {
    expect(unpaidWithTax({ procurement_invoices: [exclusive], payments: [{ amount: 500_000, status: 'Draft' }] })?.amount).toBe(2_331_000);
  });
  it('leaves out a voided bill with its tax', () => {
    const voided = { ...exclusive, amount: 500_000, tax_amount: 55_000, voided_at: '2026-12-01T00:00:00Z' };
    expect(unpaidWithTax({ procurement_invoices: [exclusive, voided], payments: [] })?.amount).toBe(2_331_000);
  });
  it('keeps the outstanding amount of a bill kept in an accounting system, with no sum', () => {
    expect(unpaidWithTax({ erpDocuments: [{ doctype: 'Purchase Invoice', grand_total: 62_000, outstanding_amount: 40_000 }] }))
      .toEqual({ amount: 40_000, net: 40_000, tax: 0, withheld: 0, paid: 0, breakdown: false });
  });
  it('takes off the tax that is withheld: it is not owed to the supplier', () => {
    const withheld = { amount: 1_000_000, tax_treatment: 'exclusive', tax_amount: 110_000, withheld_amount: 20_000, voided_at: null };
    expect(unpaidWithTax({ procurement_invoices: [withheld], payments: [] }))
      .toEqual({ amount: 1_090_000, net: 1_000_000, tax: 110_000, withheld: 20_000, paid: 0, breakdown: true });
    expect(unpaidWithTax({ procurement_invoices: [withheld], payments: [{ amount: 1_090_000, status: 'Paid' }] })?.amount).toBe(0);
    expect(unpaidWithTax({ procurement_invoices: [withheld, { ...withheld, voided_at: '2026-12-01T00:00:00Z' }], payments: [] })?.amount).toBe(1_090_000);
  });
  it('is unknown when a bill has no amount, as the plain figure is', () => {
    expect(unpaidWithTax({ procurement_invoices: [{ amount: null, tax_treatment: 'exclusive', tax_amount: 1 }], payments: [] })).toBeNull();
  });
  it('is absent when nothing is billed yet', () => {
    expect(unpaidWithTax({ procurement_invoices: [], payments: [] })).toBeNull();
  });
  it('is the amount that the payables list and the finance hub show', () => {
    const input = { procurement_invoices: [exclusive], payments: [{ amount: 1_000_000, status: 'Paid' }] };
    expect(supplierUnpaid(input)).toEqual({ amount: unpaidWithTax(input)?.amount, unknown: false });
    expect(procurementMoney(input).unpaid).toEqual({ amount: 1_100_000, unknown: false });
  });
});

describe('billUnpaidWithTax (#3864) — the amount a payment on one bill starts at', () => {
  const bill = (id: string, amount: number, tax: number, treatment = 'exclusive') => ({ id, amount, tax_treatment: treatment, tax_amount: tax, voided_at: null });
  it('is the bill with its tax when nothing is paid', () => {
    expect(billUnpaidWithTax(bill('b1', 2_100_000, 231_000), [bill('b1', 2_100_000, 231_000)], [])).toBe(2_331_000);
  });
  it('takes off the payments linked to the bill', () => {
    const b = bill('b1', 2_100_000, 231_000);
    expect(billUnpaidWithTax(b, [b, bill('b2', 100, 0)], [
      { invoice_id: 'b1', amount: 1_000_000, status: 'Paid' }, { invoice_id: 'b2', amount: 50, status: 'Paid' }, { invoice_id: 'b1', amount: 9, status: 'Scheduled' },
    ])).toBe(1_331_000);
  });
  it('counts a payment linked to no bill against the only live bill, and against none of several', () => {
    const b = bill('b1', 1000, 0);
    expect(billUnpaidWithTax(b, [b], [{ invoice_id: null, amount: 400, status: 'Paid' }])).toBe(600);
    expect(billUnpaidWithTax(b, [b, bill('b2', 1000, 0)], [{ invoice_id: null, amount: 400, status: 'Paid' }])).toBe(1000);
  });
  it('adds no tax to an inclusive-tax bill and never goes below 0', () => {
    const b = bill('b1', 1110, 110, 'inclusive');
    expect(billUnpaidWithTax(b, [b], [])).toBe(1110);
    expect(billUnpaidWithTax(b, [b], [{ invoice_id: 'b1', amount: 5000, status: 'Paid' }])).toBe(0);
  });
  it('is null when the bill has no amount', () => {
    expect(billUnpaidWithTax({ id: 'b1', amount: null }, [{ id: 'b1', amount: null }], [])).toBeNull();
  });
});

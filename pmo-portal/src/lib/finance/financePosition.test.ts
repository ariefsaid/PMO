import { describe, expect, it } from 'vitest';
import type { IncomingPaymentRow, SalesInvoiceRow } from '@/src/lib/db/revenue';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import { totalsByCurrency } from '@/src/lib/procurement/listModel';
import { ageingBucket, buildFinancePosition, isProcurementReadyToPay, payablesBillStatus } from './financePosition';

const today = '2026-10-27';

function invoice(id: string, dueDate: string, overrides: Partial<SalesInvoiceRow> = {}): SalesInvoiceRow {
  return {
    id,
    org_id: 'org-1',
    project_id: null,
    erp_project: null, billing_kind: 'contract',
    customer_id: null,
    customer_name: 'Client',
    si_number: `SI-${id}`,
    reference_number: null,
    invoice_date: dueDate,
    amount: 100,
    currency: 'IDR',
    tax_treatment: 'exclusive',
    tax_amount: 0,
    erp_outstanding_amount: 100,
    status: 'Unpaid',
    erp_docstatus: 1,
    erp_modified: null,
    erp_amended_from: null,
    erp_cancelled_at: null,
    created_at: `${dueDate}T00:00:00Z`,
    author_user_id: 'author-1',
    author_user_ids: ['author-1'],
    erp_payment_terms_days: 0,
    erp_due_date: dueDate,
    received_date: null,
    efaktur_number: null,
    efaktur_date: null,
    ...overrides,
  };
}

function payment(id: string, amount: number, overrides: Partial<IncomingPaymentRow> = {}): IncomingPaymentRow {
  return {
    id,
    org_id: 'org-1',
    customer_id: null,
    customer_name: 'Client',
    sales_invoice_id: null,
    ip_number: `IP-${id}`,
    reference_number: null,
    date: today,
    amount,
    received_amount: amount,
    withheld_amount: 0,
    allocation_details: [],
    currency: 'IDR',
    status: 'Paid',
    erp_docstatus: 1,
    erp_modified: null,
    erp_amended_from: null,
    erp_cancelled_at: null,
    created_at: `${today}T00:00:00Z`,
    ...overrides,
  };
}

function procurement(id: string, ageDays: number, overrides: Record<string, unknown> = {}): ProcurementWithRefs {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ageDays);
  const isoDate = date.toISOString();
  return {
    id,
    status: 'Vendor Invoiced',
    vendor_invoiced_at: isoDate,
    updated_at: isoDate,
    total_value: 100,
    currency: 'IDR',
    title: `Procurement ${id}`,
    code: id,
    project_id: null,
    vendor_id: null,
    project: null,
    vendor: { name: 'Supplier' },
    requested_by: null,
    procurement_invoices: [{ amount: 100, invoice_date: isoDate.slice(0, 10) }],
    payments: [],
    ...overrides,
  } as unknown as ProcurementWithRefs;
}

const calculate = (invoices: SalesInvoiceRow[], procurements: ProcurementWithRefs[] = []) =>
  buildFinancePosition({
    invoices,
    payments: [],
    procurements,
    today,
    canApproveDraft: (row) => row.author_user_id !== 'viewer',
  });

describe('buildFinancePosition', () => {
  it('keeps a payable visible when invoice date is unknown without inventing an age', () => {
    const position = calculate([], [procurement('no-invoice-date', 10, {
      procurement_invoices: [{ amount: 100, invoice_date: null, created_at: '2026-10-17T00:00:00Z' }],
    })]);
    expect(position.payables[0]?.ageDays).toBeNull();
    expect(position.payablesTotals).toEqual({ IDR: 10_000 });
    expect(position.payablesAgeing.IDR).toBeUndefined();
  });

  it('sorts overdue invoices oldest first and reports calendar days overdue', () => {
    const position = calculate([
      invoice('newer', '2026-10-17'),
      invoice('older', '2026-09-19'),
    ]);

    expect(position.overdue.map((row) => [row.invoice.id, row.daysOverdue])).toEqual([
      ['older', 38],
      ['newer', 10],
    ]);
  });

  it('counts unknown balances without including them in known currency totals', () => {
    const position = calculate([
      invoice('known', '2026-10-01', { erp_outstanding_amount: 125.5 }),
      invoice('unknown', '2026-10-02', { erp_outstanding_amount: null }),
    ]);

    expect(position.receivablesUnknownCount).toBe(1);
    expect(position.overdueUnknownCount).toBe(1);
    expect(position.overdueTotals).toEqual({ IDR: 12_550 });
    expect(position.overdue.find((row) => row.invoice.id === 'unknown')?.outstanding).toBeNull();
  });

  it('lowers the money owed by a credit note without listing it as overdue or as an invoice with no due date', () => {
    const position = calculate([
      invoice('open', '2026-09-19', { erp_outstanding_amount: 300 }),
      invoice('credit', '2026-09-19', { erp_outstanding_amount: -100 }),
      invoice('undated-credit', '2026-09-19', { erp_outstanding_amount: -50, erp_due_date: null, invoice_date: null }),
    ]);

    expect(Object.values(position.receivablesAgeing.IDR ?? {}).reduce((sum, cents) => sum + cents, 0)).toBe(15_000);
    expect(position.overdue.map((row) => row.invoice.id)).toEqual(['open']);
    expect(position.overdueTotals).toEqual({ IDR: 30_000 });
    expect(position.receivablesAgeing.IDR?.notDue).toBe(-15_000);
    expect(position.receivablesNoDueDateCounts).toEqual({});
  });

  it('counts every open receivable, including invoices with an unknown balance, and excludes closed states', () => {
    const position = calculate([
      invoice('unpaid', '2026-10-01'),
      invoice('submitted', '2026-10-02', { status: 'Submitted' }),
      invoice('unknown', '2026-10-03', { erp_outstanding_amount: null }),
      invoice('draft', '2026-10-04', { status: 'Draft' }),
      invoice('paid', '2026-10-05', { status: 'Paid' }),
      invoice('cancelled', '2026-10-06', { status: 'Cancelled' }),
    ]);

    expect(position.receivablesCount).toBe(3);
  });

  it('uses the stated receivables ageing boundaries and keeps invoices due today out of overdue', () => {
    const position = calculate([
      invoice('due-today', today),
      invoice('d30', '2026-09-27'),
      invoice('d31', '2026-09-26'),
      invoice('d60', '2026-08-28'),
      invoice('d61', '2026-08-27'),
      invoice('d90', '2026-07-29'),
      invoice('d91', '2026-07-28'),
    ]);

    expect(position.overdue.some((row) => row.invoice.id === 'due-today')).toBe(false);
    expect(position.receivablesAgeing.IDR).toEqual({
      notDue: 10_000,
      noDueDate: 0,
      d1_30: 10_000,
      d31_60: 20_000,
      d61_90: 20_000,
      over90: 10_000,
    });
  });

  it('F8: keeps a known receivable without a derivable due date out of not-yet-due without changing the total', () => {
    const amountCents = 10_000;
    const position = calculate([invoice('no-due-date', today, {
      invoice_date: null,
      erp_payment_terms_days: null,
      erp_due_date: null,
      received_date: null,
      erp_outstanding_amount: amountCents / 100,
    })]);
    const buckets = position.receivablesAgeing.IDR!;
    const bucketTotal = Object.values(buckets).reduce((sum, cents) => sum + cents, 0);

    expect(buckets.notDue).toBe(0);
    expect(buckets.noDueDate).toBe(amountCents);
    expect(bucketTotal).toBe(amountCents);
    expect(position.receivablesNoDueDateCounts).toEqual({ IDR: 1 });
  });

  it('a purchase waits for payment while it is Vendor Invoiced or while a bill of it is open, also with the status Paid', () => {
    const bill = (amount: number) => ({ procurement_invoices: [{ amount: 100 }, { amount: 200 }], payments: [{ amount, status: 'Paid' }] });
    expect(isProcurementReadyToPay(procurement('invoiced', 1, { procurement_invoices: [] }))).toBe(true);
    expect(isProcurementReadyToPay(procurement('open', 1, { status: 'Paid', ...bill(40) }))).toBe(true);
    expect(isProcurementReadyToPay(procurement('closed', 1, { status: 'Paid', ...bill(300) }))).toBe(false);
    expect(isProcurementReadyToPay(procurement('cancelled', 1, { status: 'Cancelled', ...bill(40) }))).toBe(false);
    expect(isProcurementReadyToPay(procurement('no-bill', 1, { status: 'Ordered', procurement_invoices: [] }))).toBe(false);
  });

  it('a purchase with bills of 100 and 200 owes 300, and 260 after a payment of 40, on Payables and in the purchase list', () => {
    const before = procurement('part', 5, { procurement_invoices: [{ id: 'a', amount: 100 }, { id: 'b', amount: 200 }] });
    const after = { ...before, status: 'Paid', payments: [{ amount: 40, status: 'Paid' }] } as typeof before;
    for (const [row, owed] of [[before, 300], [after, 260]] as const) {
      expect(calculate([], [row]).payablesTotals).toEqual({ IDR: owed * 100 });
      expect(totalsByCurrency([row], 'Finance', 'pay')[0].amount).toBe(owed);
    }
  });

  it('shows every purchase of the payables read and bins payable ages at 30/31, 60/61 and 90/91 days', () => {
    const rows = [30, 31, 60, 61, 90, 91].map((age, index) => procurement(`p${index}`, age));
    const position = calculate([], rows);

    expect(position.payables).toHaveLength(6);
    expect(position.payablesAgeing.IDR).toEqual({ d0_30: 10_000, d31_60: 20_000, d61_90: 20_000, over90: 10_000 });
  });

  it('keeps receivables, unapplied cash and payables totals separate by currency', () => {
    const position = buildFinancePosition({
      invoices: [
        invoice('idr', '2026-10-01', { currency: 'IDR', erp_outstanding_amount: 100 }),
        invoice('usd', '2026-10-01', { currency: 'USD', erp_outstanding_amount: 25 }),
      ],
      payments: [
        payment('idr-cash', 50, { currency: 'IDR', received_amount: 50 }),
        payment('usd-cash', 10, { currency: 'USD', received_amount: 10 }),
      ],
      procurements: [
        procurement('idr-po', 5, { currency: 'IDR', procurement_invoices: [{ amount: 75 }] }),
        procurement('usd-po', 5, { currency: 'USD', procurement_invoices: [{ amount: 20 }] }),
      ],
      today,
      canApproveDraft: () => false,
    });

    expect(position.overdueTotals).toEqual({ IDR: 10_000, USD: 2_500 });
    expect(position.unappliedTotals).toEqual({ IDR: 5_000, USD: 1_000 });
    expect(position.payablesTotals).toEqual({ IDR: 7_500, USD: 2_000 });
  });

  it('SEC-RS-2: Payables total equals the Procurement list unpaid total for the same rows', () => {
    const rows = [
      // Supplier invoice above the PO value (tax-inclusive), partly paid; a scheduled payment is not paid.
      procurement('partial', 10, {
        total_value: 1000,
        procurement_invoices: [{ amount: 1110, invoice_date: '2026-10-17' }],
        payments: [{ amount: 400, status: 'Paid' }, { amount: 200, status: 'Scheduled' }],
      }),
      // Supplier invoiced below the PO value, unpaid.
      procurement('under', 40, { total_value: 900, procurement_invoices: [{ amount: 850, invoice_date: '2026-09-17' }] }),
      procurement('usd', 5, { currency: 'USD', total_value: 50, procurement_invoices: [{ amount: 60, invoice_date: '2026-10-22' }], payments: [{ amount: 60, status: 'Paid' }] }),
    ];
    const position = calculate([], rows);
    const list = totalsByCurrency(rows, 'Finance', 'pay');

    expect(list).toEqual([
      { currency: 'IDR', amount: 1560, unknown: false, knownAmount: 1560, unknownCount: 0 },
      { currency: 'USD', amount: 0, unknown: false, knownAmount: 0, unknownCount: 0 },
    ]);
    expect(position.payablesTotals).toEqual({ IDR: 156_000, USD: 0 });
    for (const total of list) expect(position.payablesTotals[total.currency]).toBe(Math.round((total.amount ?? NaN) * 100));
    expect(position.payables.find((row) => row.procurement.id === 'partial')?.amount).toBe(71_000);
    expect(position.payablesAgeing.IDR).toEqual({ d0_30: 71_000, d31_60: 85_000, d61_90: 0, over90: 0 });
    expect(position.payablesUnknownCount).toBe(0);
  });

  it('#2600 a voided bill is left out of both the Payables and Procurement list totals', () => {
    const rows = [
      procurement('mixed', 5, {
        procurement_invoices: [
          { amount: 900, invoice_date: '2026-10-20', voided_at: '2026-11-01T00:00:00Z' },
          { amount: 300, invoice_date: '2026-10-22', voided_at: null },
        ],
      }),
    ];
    const position = calculate([], rows);
    expect(position.payablesTotals).toEqual({ IDR: 30_000 });
    expect(totalsByCurrency(rows, 'Finance', 'pay')).toEqual([
      { currency: 'IDR', amount: 300, unknown: false, knownAmount: 300, unknownCount: 0 },
    ]);
  });

  it('SEC-RS-2: an unknown supplier balance stays unknown, never zero, and is left out of known totals', () => {
    const rows = [
      procurement('known', 5, { procurement_invoices: [{ amount: 300, invoice_date: '2026-10-22' }] }),
      procurement('no-invoice', 5, { total_value: 999, procurement_invoices: [] }),
    ];
    const position = calculate([], rows);

    expect(position.payables.find((row) => row.procurement.id === 'no-invoice')?.amount).toBeNull();
    expect(position.payablesUnknownCount).toBe(1);
    expect(position.payablesTotals).toEqual({ IDR: 30_000 });
    expect(position.payablesAgeing.IDR).toEqual({ d0_30: 30_000, d31_60: 0, d61_90: 0, over90: 0 });
    expect(totalsByCurrency(rows, 'Finance', 'pay')).toEqual([
      { currency: 'IDR', amount: null, unknown: true, knownAmount: 300, unknownCount: 1 },
    ]);
  });
});

describe('ageing buckets (#1459: one bucket rule for receivables and payables)', () => {
  it('groups a receivable by age, with a not-yet-due column', () => {
    expect(ageingBucket(0, 'receivables')).toBe('notDue');
    expect(ageingBucket(-3, 'receivables')).toBe('notDue');
    expect(ageingBucket(1, 'receivables')).toBe('d1_30');
    expect(ageingBucket(30, 'receivables')).toBe('d1_30');
    expect(ageingBucket(31, 'receivables')).toBe('d31_60');
    expect(ageingBucket(60, 'receivables')).toBe('d31_60');
    expect(ageingBucket(61, 'receivables')).toBe('d61_90');
    expect(ageingBucket(90, 'receivables')).toBe('d61_90');
    expect(ageingBucket(91, 'receivables')).toBe('over90');
  });

  it('groups a payable by age, where day zero is already 0-30 days', () => {
    expect(ageingBucket(0, 'payables')).toBe('d0_30');
    expect(ageingBucket(30, 'payables')).toBe('d0_30');
    expect(ageingBucket(31, 'payables')).toBe('d31_60');
    expect(ageingBucket(61, 'payables')).toBe('d61_90');
    expect(ageingBucket(120, 'payables')).toBe('over90');
  });

  it('AC-RET-005 keeps retention held out of overdue and ageing, as its own figure (#2625)', () => {
    const position = calculate([
      // paid net of 5% retention: only the retention is left, and it is not due yet
      invoice('net-of-retention', '2026-09-01', { amount: 1_000_000, erp_outstanding_amount: 50_000, retention_held: 50_000 }),
      // half paid: 450,000 is due now and overdue, 50,000 is retention
      invoice('half-paid', '2026-09-01', { amount: 1_000_000, erp_outstanding_amount: 500_000, retention_held: 50_000 }),
      // no retention: unchanged
      invoice('plain', '2026-10-01', { erp_outstanding_amount: 100 }),
    ]);
    expect(position.overdue.map((o) => [o.invoice.id, o.outstanding])).toEqual([['half-paid', 45_000_000], ['plain', 10_000]]);
    expect(position.overdueTotals).toEqual({ IDR: 45_010_000 });
    expect(position.receivablesRetentionHeld).toEqual({ IDR: 10_000_000 });
    const ageing = position.receivablesAgeing.IDR;
    expect(ageing.d31_60).toBe(45_000_000);
    expect(Object.values(ageing).reduce((t, v) => t + v, 0) + (position.receivablesRetentionHeld?.IDR ?? 0)).toBe(55_010_000);
  });
});

describe('payablesBillStatus (#3232: one rule for the payables list bill status)', () => {
  const row = (invoiceStatuses: Array<string | null | undefined>, voided = false) => ({
    procurement: {
      procurement_invoices: invoiceStatuses.map((status) => ({ status, voided_at: voided ? '2026-07-01T00:00:00Z' : null })),
    },
  });

  it('a hold by the match decides before anything else', () => {
    expect(payablesBillStatus(row(['Scheduled']), true)).toBe('held');
    expect(payablesBillStatus(row([null]), true)).toBe('held');
  });

  it('a scheduled live bill reads scheduled; anything else awaiting payment', () => {
    expect(payablesBillStatus(row(['Scheduled']), false)).toBe('scheduled');
    expect(payablesBillStatus(row(['Received']), false)).toBe('awaiting');
    expect(payablesBillStatus(row([]), false)).toBe('awaiting');
  });

  it('a voided bill never carries the status', () => {
    expect(payablesBillStatus(row(['Scheduled'], true), false)).toBe('awaiting');
  });
});

describe('settled invoices', () => {
  it('never change a figure, so the finance screens need not read them', () => {
    const unsettled = [invoice('open', '2026-09-01'), invoice('sent', '2026-10-01', { status: 'Submitted' }), invoice('draft', '2026-10-01', { status: 'Draft', pmo_native: true })];
    const settled = [invoice('paid', '2026-08-01', { status: 'Paid', erp_outstanding_amount: 5 }), invoice('cancelled', '2026-08-01', { status: 'Cancelled', erp_outstanding_amount: null })];
    const position = (invoices: SalesInvoiceRow[]) => buildFinancePosition({ invoices, payments: [], procurements: [], today, currentUserId: 'author-1', canApproveDraft: () => true });
    expect(position([...unsettled, ...settled])).toEqual(position(unsettled));
  });
});

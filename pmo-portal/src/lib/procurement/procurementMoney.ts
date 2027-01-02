export type ProcurementMoneyKind = 'requested' | 'ordered' | 'invoiced' | 'paid' | 'unpaid';

export interface MoneyFigure {
  amount: number | null;
  unknown: boolean;
}

type AmountRow = { amount: number | string | null };
type ErpMoneyRow = {
  doctype: string;
  grand_total: number | string | null;
  outstanding_amount: number | string | null;
};

export interface ProcurementMoneyInput {
  total_value?: number | string | null;
  purchase_requests?: readonly AmountRow[] | null;
  purchase_orders?: readonly AmountRow[] | null;
  procurement_invoices?: readonly (AmountRow & {
    erp_outstanding_amount?: number | string | null;
    voided_at?: string | null;
    /** #3864: the tax that an `exclusive` amount leaves out. */
    tax_treatment?: string | null;
    tax_amount?: number | string | null;
    /** The tax that is paid to the tax office and not to the supplier. */
    withheld_amount?: number | string | null;
  })[] | null;
  payments?: readonly (AmountRow & { status: string })[] | null;
  erpDocuments?: readonly ErpMoneyRow[] | null;
}

export interface ProcurementMoneyResult {
  requested: MoneyFigure;
  ordered: MoneyFigure;
  invoiced: MoneyFigure;
  paid: MoneyFigure;
  unpaid: MoneyFigure;
  mostReal: { kind: Exclude<ProcurementMoneyKind, 'unpaid'>; amount: number } | null;
  unknown: Set<ProcurementMoneyKind>;
}

const numeric = (value: number | string | null | undefined): number | null => {
  if (value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

function sumRows(rows: readonly AmountRow[]): MoneyFigure {
  let total = 0;
  for (const row of rows) {
    const amount = numeric(row.amount);
    if (amount === null) return { amount: null, unknown: true };
    total += amount;
  }
  return { amount: total, unknown: false };
}

function sumCombined(rows: readonly (AmountRow | { grand_total: number | string | null })[]): MoneyFigure {
  if (rows.length === 0) return { amount: null, unknown: false };
  let total = 0;
  for (const row of rows) {
    const amount = numeric('amount' in row ? row.amount : row.grand_total);
    if (amount === null) return { amount: null, unknown: true };
    total += amount;
  }
  return { amount: total, unknown: false };
}

type TaxedRow = AmountRow & { tax_treatment?: string | null; tax_amount?: number | string | null; withheld_amount?: number | string | null };
/** The tax that the stated amount of a bill leaves out. */
const addedTax = (bill: TaxedRow): number => (bill.tax_treatment === 'exclusive' ? numeric(bill.tax_amount) ?? 0 : 0);
const withheldTax = (bill: TaxedRow): number => numeric(bill.withheld_amount) ?? 0;
const sumOf = <T,>(rows: readonly T[], value: (row: T) => number): number => rows.reduce((sum, row) => sum + value(row), 0);

/** One honest money basis for the list and detail. ERP-linked documents never affect project actuals. */
export function procurementMoney(input: ProcurementMoneyInput): ProcurementMoneyResult {
  const requests = input.purchase_requests ?? [];
  const orders = input.purchase_orders ?? [];
  // A voided bill (0885) is not owed: drop it here so every screen reading this rule agrees (#2600).
  const invoices = (input.procurement_invoices ?? []).filter((invoice) => !invoice.voided_at);
  const payments = input.payments ?? [];
  const erpDocs = input.erpDocuments ?? [];
  const erpOrders = erpDocs.filter((doc) => doc.doctype === 'Purchase Order');
  const erpInvoices = erpDocs.filter((doc) => doc.doctype === 'Purchase Invoice');
  const erpPayments = erpDocs.filter((doc) => doc.doctype === 'Payment Entry');
  const hasLaterDocuments = orders.length + invoices.length + payments.length + erpDocs.length > 0;

  const requested = requests.length > 0
    ? (() => {
        const total = sumRows(requests);
        if (!total.unknown) return total;
        const lineItemsTotal = numeric(input.total_value);
        return lineItemsTotal === null ? total : { amount: lineItemsTotal, unknown: false };
      })()
    : hasLaterDocuments
      ? { amount: null, unknown: true }
    : (() => {
        const amount = numeric(input.total_value);
        return amount === null ? { amount: null, unknown: true } : { amount, unknown: false };
      })();
  const ordered = sumCombined([...orders, ...erpOrders]);
  const invoiced = sumCombined([...invoices, ...erpInvoices]);
  const paid = sumCombined([
    ...payments.filter((payment) => payment.status === 'Paid'),
    ...erpPayments,
  ]);

  const allInvoicesAreErp = invoices.length === 0 && erpInvoices.length > 0;
  const unpaid = allInvoicesAreErp
    ? (() => {
        let total = 0;
        for (const invoice of erpInvoices) {
          const outstanding = numeric(invoice.outstanding_amount);
          if (outstanding === null) return { amount: null, unknown: true };
          total += outstanding;
        }
        return { amount: Math.max(total, 0), unknown: false };
      })()
    : invoiced.unknown || paid.unknown
      ? { amount: null, unknown: true }
      // Before tax, and never more than the supplier still receives: withheld tax goes to the tax office, so it is not owed here.
      : { amount: Math.max((invoiced.amount ?? 0) + Math.min(sumOf(invoices, addedTax) - sumOf(invoices, withheldTax), 0) - (paid.amount ?? 0), 0), unknown: false };

  const unknown = new Set<ProcurementMoneyKind>();
  for (const [kind, figure] of Object.entries({ requested, ordered, invoiced, paid, unpaid }) as [ProcurementMoneyKind, MoneyFigure][]) {
    if (figure.unknown) unknown.add(kind);
  }

  const hasPaid = payments.some((payment) => payment.status === 'Paid') || erpPayments.length > 0;
  const candidates = [
    ...(hasPaid ? [['paid', paid] as const] : []),
    ...(invoices.length + erpInvoices.length > 0 ? [['invoiced', invoiced] as const] : []),
    ...(orders.length + erpOrders.length > 0 ? [['ordered', ordered] as const] : []),
    ['requested', requested] as const,
  ];
  const chosen = candidates.find(([, figure]) => !figure.unknown && figure.amount !== null);

  return {
    requested,
    ordered,
    invoiced,
    paid,
    unpaid,
    mostReal: chosen ? { kind: chosen[0], amount: chosen[1].amount as number } : null,
    unknown,
  };
}

/**
 * Unpaid supplier balance of a procurement waiting for payment — the one figure behind every
 * "owed to suppliers" view (Procurement list, Finance payables, dashboard). With no supplier invoice
 * amount on record the balance is unknown, never zero.
 */
export function supplierUnpaid(input: ProcurementMoneyInput): MoneyFigure {
  const money = procurementMoney(input);
  if (!money.invoiced.unknown && money.invoiced.amount === null) return { amount: null, unknown: true };
  return money.unpaid;
}

/** #3864: what is still owed on a purchase, with the tax of its bills. See `unpaidWithTax`. */
export interface UnpaidWithTax {
  /** Before-tax bills + the tax of live exclusive-tax bills − the withheld tax − payments, never below 0. */
  amount: number;
  /** The bills as stated (before tax for an exclusive-tax bill). */
  net: number;
  /** The tax added: only live bills whose stated amount excludes it. 0 when nothing is added. */
  tax: number;
  /** The withheld tax of the live bills: the supplier never receives it. */
  withheld: number;
  paid: number;
  /** False for a bill kept in an accounting system: its outstanding amount already holds the tax, so no sum is shown. */
  breakdown: boolean;
}

/**
 * #3864: a payment settles a bill with its tax, so the balance after a part payment is the bill plus its tax, less the
 * withheld tax and the payments. `procurementMoney().unpaid` stays before tax: the payables list and the finance hub read
 * it. Null when no bill is recorded or a bill has no amount.
 */
export function unpaidWithTax(input: ProcurementMoneyInput): UnpaidWithTax | null {
  const money = procurementMoney(input);
  const liveInvoices = (input.procurement_invoices ?? []).filter((invoice) => !invoice.voided_at);
  const erpInvoices = (input.erpDocuments ?? []).filter((doc) => doc.doctype === 'Purchase Invoice');
  if (money.unpaid.unknown) return null;
  if (liveInvoices.length === 0 && erpInvoices.length > 0) {
    const amount = money.unpaid.amount ?? 0;
    return { amount, net: amount, tax: 0, withheld: 0, paid: 0, breakdown: false };
  }
  if (money.invoiced.amount === null) return null;
  const tax = sumOf(liveInvoices, addedTax);
  const withheld = sumOf(liveInvoices, withheldTax);
  const net = money.invoiced.amount;
  const paid = money.paid.amount ?? 0;
  return { amount: Math.max(net + tax - withheld - paid, 0), net, tax, withheld, paid, breakdown: true };
}

type PayableBill = TaxedRow & { id?: string | null; voided_at?: string | null };
type BillPayment = { invoice_id?: string | null; amount: number | string | null; status: string };

/**
 * #3864: what is open on ONE bill, its withheld tax included: the bill with the tax of an exclusive-tax bill, less the Paid payments
 * linked to it. What the supplier receives of it is `billSupplierUnpaid`. A payment linked to no bill counts against the only live bill; with several live bills it counts against none.
 * Null when the bill has no amount. A default for the field only: the person can change it and the server stays the authority.
 */
export function billUnpaidWithTax(
  bill: PayableBill,
  bills: readonly PayableBill[],
  payments: readonly BillPayment[],
): number | null {
  const net = numeric(bill.amount);
  if (net === null) return null;
  const liveBills = bills.filter((candidate) => !candidate.voided_at);
  const paid = payments
    .filter((payment) => payment.status === 'Paid')
    .filter((payment) => (payment.invoice_id ? payment.invoice_id === bill.id : liveBills.length === 1))
    .reduce((sum, payment) => sum + (numeric(payment.amount) ?? 0), 0);
  return Math.max(net + addedTax(bill) - paid, 0);
}

/**
 * The amount a payment on ONE bill starts at: what the supplier still receives, so without the withheld tax. `chosen` is a withheld
 * tax that a person chose and that is not saved yet; it counts in place of the recorded one. Null when the bill has no amount.
 */
export function billSupplierUnpaid(bill: PayableBill, bills: readonly PayableBill[], payments: readonly BillPayment[], chosen?: number): number | null {
  const open = billUnpaidWithTax(bill, bills, payments);
  return open === null ? null : Math.max(open - (chosen ?? withheldTax(bill)), 0);
}

type PaidStepBill = PayableBill & { payment_request_id?: string | null; erp_docstatus?: number | null; erp_cancelled_at?: string | null };

/** What Mark as Paid records: the scheduled payments, else what the supplier still receives for the bills, else the purchase total. */
export function markPaidAmount(
  purchase: { total_value?: number | string | null; invoices: readonly PaidStepBill[]; payments?: readonly BillPayment[] | null },
  chosenTax: (billId: string) => number | undefined = () => undefined,
): number {
  const payments = purchase.payments ?? [];
  const scheduled = payments.filter((payment) => payment.status === 'Scheduled');
  if (scheduled.length > 0) return sumOf(scheduled, (payment) => numeric(payment.amount) ?? 0);
  const priced = purchase.invoices.filter((bill) => bill.amount != null);
  // `payment_request_pay_step` leaves out a closed bill. The step of a purchase without a payment request records every bill.
  const bills = priced.some((bill) => bill.payment_request_id) ? priced.filter((bill) => !bill.voided_at && bill.erp_docstatus !== 2 && !bill.erp_cancelled_at) : priced;
  return bills.length > 0 ? sumOf(bills, (bill) => billSupplierUnpaid(bill, bills, payments, bill.id ? chosenTax(bill.id) : undefined) ?? 0) : numeric(purchase.total_value) ?? 0;
}

/** A document from the accounting system linked to a procurement (the shape `useErpPurchases` returns). */
export interface LinkedErpDocument {
  procurementId: string | null;
  doctype: string;
  grandTotal: number | null;
  outstanding: number | null;
}

/**
 * L12: attach each procurement's linked accounting-system documents, so `supplierUnpaid` reads the same amount on
 * every screen as the procurement record does. Rows with no linked documents are returned unchanged.
 */
export function withLinkedDocuments<T extends { id: string }>(rows: T[] | undefined, documents: readonly LinkedErpDocument[] | undefined): T[] | undefined {
  if (!rows || !documents?.length) return rows;
  const byProcurement = new Map<string, ErpMoneyRow[]>();
  for (const document of documents) {
    if (!document.procurementId) continue;
    const list = byProcurement.get(document.procurementId) ?? [];
    list.push({ doctype: document.doctype, grand_total: document.grandTotal, outstanding_amount: document.outstanding });
    byProcurement.set(document.procurementId, list);
  }
  return rows.map((row) => (byProcurement.has(row.id) ? { ...row, erpDocuments: byProcurement.get(row.id) } : row));
}

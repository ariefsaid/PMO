export type ProcurementMoneyKind = 'requested' | 'ordered' | 'invoiced' | 'paid' | 'unpaid';

export interface MoneyFigure {
  amount: number | null;
  unknown: boolean;
}

type AmountRow = { amount: number | string | null };
type ErpState = { erp_docstatus?: number | null; erp_cancelled_at?: string | null };
type ErpMoneyRow = {
  doctype: string;
  grand_total: number | string | null;
  outstanding_amount: number | string | null;
};

export interface ProcurementMoneyInput {
  total_value?: number | string | null;
  purchase_requests?: readonly AmountRow[] | null;
  purchase_orders?: readonly AmountRow[] | null;
  procurement_invoices?: readonly (AmountRow & ErpState & {
    id?: string | null;
    erp_outstanding_amount?: number | string | null;
    voided_at?: string | null;
    /** What the supplier receives for the bill beside its amount: read by `supplierUnpaid` and `unpaidWithTax`. */
    tax_treatment?: string | null;
    tax_amount?: number | string | null;
    withheld_amount?: number | string | null;
    deduction_amount?: number | string | null;
  })[] | null;
  payments?: readonly (AmountRow & ErpState & { status: string; invoice_id?: string | null })[] | null;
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
      : { amount: Math.max((invoiced.amount ?? 0) - (paid.amount ?? 0), 0), unknown: false };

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

/** A bill or a payment that the accounting system cancelled no longer counts. */
const notCancelled = (row: ErpState): boolean => row.erp_docstatus !== 2 && !row.erp_cancelled_at;
/** A live bill: neither voided in PMO nor cancelled in the accounting system. */
export const isLiveBill = (bill: ErpState & { voided_at?: string | null }): boolean => !bill.voided_at && notCancelled(bill);

/**
 * What a purchase still owes its supplier: the one figure behind every "owed to suppliers" view (purchase list, Payables,
 * dashboard), and the rule of `supplier_open_balances` in the database (3253). It is the open amount of each live bill: the
 * bill with its exclusive tax, less withheld tax and back-charges, less the Paid payments of that bill. A payment without a
 * bill, also one that lives in the accounting system, is taken off what is then open. A purchase with only linked bills owes
 * their outstanding amounts. With no bill, or with an amount missing, the balance is unknown, never zero.
 */
export function supplierUnpaid(input: ProcurementMoneyInput): MoneyFigure {
  const unknown: MoneyFigure = { amount: null, unknown: true };
  const bills = (input.procurement_invoices ?? []).filter(isLiveBill);
  const linked = input.erpDocuments ?? [];
  const linkedBills = linked.filter((doc) => doc.doctype === 'Purchase Invoice');
  const sum = (values: readonly (number | string | null | undefined)[]): number | null => {
    const known = values.map(numeric);
    return known.some((value) => value === null) ? null : known.reduce<number>((total, value) => total + (value ?? 0), 0);
  };
  if (bills.length === 0) {
    const outstanding = linkedBills.length === 0 ? null : sum(linkedBills.map((doc) => doc.outstanding_amount));
    return outstanding === null ? unknown : { amount: Math.max(outstanding, 0), unknown: false };
  }
  const payments = (input.payments ?? []).filter((payment) => payment.status === 'Paid' && notCancelled(payment));
  const paid = sum(payments.map((payment) => payment.amount));
  const linkedPaid = sum(linked.filter((doc) => doc.doctype === 'Payment Entry').map((doc) => doc.grand_total));
  const linkedBilled = sum(linkedBills.map((doc) => doc.grand_total));
  if (sum(bills.map((bill) => bill.amount)) === null || paid === null || linkedPaid === null || linkedBilled === null) return unknown;

  const nets = bills.map((bill) => ({
    id: bill.id,
    net: (numeric(bill.amount) ?? 0) + (bill.tax_treatment === 'exclusive' ? numeric(bill.tax_amount) ?? 0 : 0)
      - (numeric(bill.withheld_amount) ?? 0) - (numeric(bill.deduction_amount) ?? 0),
  }));
  if (linkedBills.length > 0) {
    return { amount: Math.max(nets.reduce((total, bill) => total + bill.net, 0) + linkedBilled - paid - linkedPaid, 0), unknown: false };
  }
  const paidFor = (billId: string | null | undefined) => payments
    .filter((payment) => (billId ? payment.invoice_id === billId : !payment.invoice_id))
    .reduce((total, payment) => total + (numeric(payment.amount) ?? 0), 0);
  const open = nets.reduce((total, bill) => total + Math.max(bill.net - (bill.id ? paidFor(bill.id) : 0), 0), 0);
  return { amount: Math.max(open - paidFor(null) - linkedPaid, 0), unknown: false };
}

/** #3864: what is still owed on a purchase, with the tax of its bills. See `unpaidWithTax`. */
export interface UnpaidWithTax {
  /** Before-tax bills + the tax of live exclusive-tax bills − payments, never below 0. */
  amount: number;
  /** The bills as stated (before tax for an exclusive-tax bill). */
  net: number;
  /** The tax added: only live bills whose stated amount excludes it. 0 when nothing is added. */
  tax: number;
  paid: number;
  /** False for a bill kept in an accounting system: its outstanding amount already holds the tax, so no sum is shown. */
  breakdown: boolean;
}

/**
 * #3864: a payment settles a bill with its tax, so the balance after a part payment is the bill plus its tax, less the
 * payments. Null when no bill is recorded or a bill has no amount.
 */
export function unpaidWithTax(input: ProcurementMoneyInput): UnpaidWithTax | null {
  const money = procurementMoney(input);
  const liveInvoices = (input.procurement_invoices ?? []).filter((invoice) => !invoice.voided_at);
  const erpInvoices = (input.erpDocuments ?? []).filter((doc) => doc.doctype === 'Purchase Invoice');
  if (money.unpaid.unknown) return null;
  if (liveInvoices.length === 0 && erpInvoices.length > 0) {
    const amount = money.unpaid.amount ?? 0;
    return { amount, net: amount, tax: 0, paid: 0, breakdown: false };
  }
  if (money.invoiced.amount === null) return null;
  const tax = liveInvoices
    .filter((invoice) => invoice.tax_treatment === 'exclusive')
    .reduce((sum, invoice) => sum + (numeric(invoice.tax_amount) ?? 0), 0);
  const net = money.invoiced.amount;
  const paid = money.paid.amount ?? 0;
  return { amount: Math.max(net + tax - paid, 0), net, tax, paid, breakdown: true };
}

type PayableBill = { id?: string | null; amount: number | string | null; tax_treatment?: string | null; tax_amount?: number | string | null; voided_at?: string | null };

/**
 * #3864: the amount a payment on ONE bill starts at: the bill with the tax of an exclusive-tax bill, less the Paid payments
 * linked to it. A payment linked to no bill counts against the only live bill; with several live bills it counts against none.
 * Null when the bill has no amount. A default for the field only: the person can change it and the server stays the authority.
 */
export function billUnpaidWithTax(
  bill: PayableBill,
  bills: readonly PayableBill[],
  payments: readonly { invoice_id?: string | null; amount: number | string | null; status: string }[],
): number | null {
  const net = numeric(bill.amount);
  if (net === null) return null;
  const tax = bill.tax_treatment === 'exclusive' ? numeric(bill.tax_amount) ?? 0 : 0;
  const liveBills = bills.filter((candidate) => !candidate.voided_at);
  const paid = payments
    .filter((payment) => payment.status === 'Paid')
    .filter((payment) => (payment.invoice_id ? payment.invoice_id === bill.id : liveBills.length === 1))
    .reduce((sum, payment) => sum + (numeric(payment.amount) ?? 0), 0);
  return Math.max(net + tax - paid, 0);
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

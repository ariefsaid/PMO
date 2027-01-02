import type { IncomingPaymentRow, SalesInvoiceRow } from '@/src/lib/db/revenue';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import { clientInvoiceDueNowCents, clientInvoiceOverdueDays, deriveArDueDate, nothingToCollect, overdueAgeDays, retentionHeldCents } from '@/src/lib/repositories/revenueDisplay';
import { knownUnappliedCash } from '@/src/lib/revenue/receiptAllocation';
import { isOpenClientInvoiceStatus } from '@/src/lib/revenue/clientInvoiceStatus';
import { toCents } from '@/src/lib/moneyCents';
import { isLiveBill, supplierUnpaid, type ProcurementMoneyInput } from '@/src/lib/procurement/procurementMoney';

export type CurrencyTotals = Record<string, number>;

export interface AgeingBuckets {
  notDue: number;
  noDueDate: number;
  d1_30: number;
  d31_60: number;
  d61_90: number;
  over90: number;
}

export interface PayablesAgeingBuckets {
  d0_30: number;
  d31_60: number;
  d61_90: number;
  over90: number;
}

export interface FinancePositionInput {
  invoices: readonly SalesInvoiceRow[];
  payments: readonly IncomingPaymentRow[];
  procurements: readonly ProcurementWithRefs[];
  today: string | null | undefined;
  currentUserId?: string | null;
  canApproveDraft: (invoice: SalesInvoiceRow) => boolean;
}

export interface FinancePosition {
  /** Open client invoices, including rows whose ERP outstanding balance is unknown. */
  receivablesCount: number;
  receivablesUnknownCount: number;
  overdue: Array<{ invoice: SalesInvoiceRow; daysOverdue: number; outstanding: number | null }>;
  overdueTotals: CurrencyTotals;
  overdueUnknownCount: number;
  drafts: {
    canApprove: SalesInvoiceRow[];
    awaitingOther: SalesInvoiceRow[];
    all: SalesInvoiceRow[];
  };
  toSend: SalesInvoiceRow[];
  unappliedPayments: Array<{ payment: IncomingPaymentRow; amount: number }>;
  unappliedTotals: CurrencyTotals;
  /**
   * Unpaid supplier balance in cents, in the purchase's currency; null when the balance is unknown. When a linked
   * accounting invoice is in another currency (#2191), `amounts` holds the balance per currency and `amount` is null.
   */
  payables: Array<{ procurement: ProcurementWithRefs; ageDays: number | null; amount: number | null; amounts?: CurrencyTotals }>;
  /** Known unpaid balances only; `payablesUnknownCount` counts the rest. */
  payablesTotals: CurrencyTotals;
  payablesUnknownCount: number;
  /** Due-now balances by age (#2625): the retention still held is not aged, it is `receivablesRetentionHeld`. */
  receivablesAgeing: Record<string, AgeingBuckets>;
  /** Retention still held on open invoices, in cents, per currency: owed but not due until released (ADR-0105). */
  receivablesRetentionHeld?: CurrencyTotals;
  receivablesNoDueDateCounts?: Record<string, number>;
  payablesAgeing: Record<string, PayablesAgeingBuckets>;
}

export function groupUnknownOverdueReceivablesByAge(overdue: FinancePosition['overdue']): {
  counts: Record<string, Partial<Record<keyof AgeingBuckets, number>>>;
  total: number;
} {
  const counts: Record<string, Partial<Record<keyof AgeingBuckets, number>>> = {};
  let total = 0;
  for (const row of overdue) {
    if (row.outstanding !== null) continue;
    const currencyCounts = counts[row.invoice.currency] ??= {};
    const bucket = ageingBucket(row.daysOverdue, 'receivables');
    currencyCounts[bucket] = (currencyCounts[bucket] ?? 0) + 1;
    total += 1;
  }
  return { counts, total };
}

/** Whether a purchase waits for payment: while it is Vendor Invoiced, and while a bill of it is open, also with the status Paid.
 *  The same rule as `supplier_open_balances` (3253), for the screens that hold the whole purchase list. */
export function isProcurementReadyToPay(procurement: Pick<ProcurementWithRefs, 'status'> & ProcurementMoneyInput): boolean {
  if (procurement.status === 'Vendor Invoiced') return true;
  return procurement.status !== 'Cancelled' && procurement.status !== 'Rejected' && (supplierUnpaid(procurement).amount ?? 0) > 0;
}

function add(total: CurrencyTotals, currency: string, amountCents: number): void {
  total[currency] = (total[currency] ?? 0) + amountCents;
}

export function calendarAgeDays(date: string | null | undefined, today: string | null | undefined): number | null {
  if (!date || !today) return null;
  const datePart = date.slice(0, 10);
  const value = Date.parse(`${datePart}T00:00:00Z`);
  const current = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(value) || !Number.isFinite(current)) return null;
  return Math.max(0, Math.floor((current - value) / 86_400_000));
}

/** Earliest supplier invoice date; creation and recorded-state timestamps are not invoice age. */
export function supplierInvoiceDate(procurement: Pick<ProcurementWithRefs, 'procurement_invoices'>): string | null {
  return (procurement.procurement_invoices ?? [])
    .filter(isLiveBill)
    .map((invoice) => invoice.invoice_date)
    .filter((date): date is string => Boolean(date))
    .sort()[0] ?? null;
}

/**
 * The age column a balance falls in (#1459: one rule, two column sets). Receivables keep a
 * "not yet due" column for balances whose due date has not passed; payables start at 0–30 days
 * because their age is never negative.
 */
export function ageingBucket(days: number | null, kind: 'receivables'): keyof AgeingBuckets;
export function ageingBucket(days: number, kind: 'payables'): keyof PayablesAgeingBuckets;
export function ageingBucket(
  days: number | null,
  kind: 'receivables' | 'payables',
): keyof AgeingBuckets | keyof PayablesAgeingBuckets {
  if (kind === 'receivables' && days === null) return 'noDueDate';
  const age = days ?? 0;
  if (kind === 'receivables' && age <= 0) return 'notDue';
  if (age <= 30) return kind === 'receivables' ? 'd1_30' : 'd0_30';
  if (age <= 60) return 'd31_60';
  if (age <= 90) return 'd61_90';
  return 'over90';
}

/** Pure display calculation shared by the finance area and its attention/ageing blocks. */
export function buildFinancePosition(input: FinancePositionInput): FinancePosition {
  const { invoices, payments, procurements, today, canApproveDraft } = input;
  // Every open row, credits too: the pages use it only to tell "nothing owed" (show 0) from a balance to show.
  const receivablesCount = invoices.filter((invoice) => isOpenClientInvoiceStatus(invoice.status)).length;
  const overdue: FinancePosition['overdue'] = [];
  const overdueTotals: CurrencyTotals = {};
  const receivablesAgeing: Record<string, AgeingBuckets> = {};
  const receivablesNoDueDateCounts: Record<string, number> = {};
  const receivablesRetentionHeld: CurrencyTotals = {};
  let overdueUnknownCount = 0;
  let receivablesUnknownCount = 0;

  for (const invoice of invoices) {
    if (!isOpenClientInvoiceStatus(invoice.status)) continue;
    const outstanding = invoice.erp_outstanding_amount;
    if (outstanding == null || !Number.isFinite(outstanding)) receivablesUnknownCount += 1;
    const dueDate = deriveArDueDate(
      invoice.invoice_date,
      invoice.erp_payment_terms_days,
      invoice.erp_due_date,
      invoice.received_date,
    );
    const age = overdueAgeDays(dueDate, today);
    // #2625: only the due-now part of a balance is aged; the retention still held is its own figure.
    const dueNow = clientInvoiceDueNowCents(invoice);
    const held = retentionHeldCents(invoice);

    if (dueNow !== null) {
      const buckets = receivablesAgeing[invoice.currency] ??= { notDue: 0, noDueDate: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 };
      // A credit has no age: it lowers the total in the not-yet-due column, as the accounting ageing does with its leftovers.
      const credit = nothingToCollect(invoice);
      const bucket = credit ? 'notDue' : dueDate === null ? ageingBucket(null, 'receivables') : ageingBucket(age ?? 0, 'receivables');
      buckets[bucket] += dueNow;
      if (held) add(receivablesRetentionHeld, invoice.currency, held);
      if (dueDate === null && !credit) receivablesNoDueDateCounts[invoice.currency] = (receivablesNoDueDateCounts[invoice.currency] ?? 0) + 1;
    }

    // #1457: the overdue decision is the one shared rule (status + derived due date + org day).
    const overdueDays = clientInvoiceOverdueDays(invoice, today);
    if (overdueDays === null) continue;
    if (dueNow === null) {
      overdueUnknownCount += 1;
    } else {
      add(overdueTotals, invoice.currency, dueNow);
    }
    // The overdue amount is what is due now: the retention still held is never overdue.
    overdue.push({ invoice, daysOverdue: overdueDays, outstanding: dueNow });
  }
  overdue.sort((a, b) => b.daysOverdue - a.daysOverdue);

  const draftRows = invoices.filter((invoice) => invoice.status === 'Draft');
  const drafts = {
    canApprove: draftRows.filter(canApproveDraft),
    awaitingOther: input.currentUserId
      ? draftRows.filter((invoice) => invoice.author_user_id === input.currentUserId || invoice.author_user_ids.includes(input.currentUserId as string))
      : [],
    all: draftRows,
  };
  const toSend = invoices.filter((invoice) =>
    invoice.status !== 'Draft' && invoice.status !== 'Cancelled' && invoice.status !== 'Paid' && !invoice.received_date,
  );

  const unappliedPayments: FinancePosition['unappliedPayments'] = [];
  const unappliedTotals: CurrencyTotals = {};
  for (const payment of payments) {
    if (payment.cancelled_at || payment.erp_cancelled_at) continue;
    const amount = knownUnappliedCash(payment);
    if (amount == null || amount <= 0) continue;
    unappliedPayments.push({ payment, amount: toCents(amount) });
    add(unappliedTotals, payment.currency, toCents(amount));
  }

  const payables: FinancePosition['payables'] = [];
  const payablesTotals: CurrencyTotals = {};
  const payablesAgeing: Record<string, PayablesAgeingBuckets> = {};
  let payablesUnknownCount = 0;
  for (const procurement of procurements) {
    const ageDays = calendarAgeDays(supplierInvoiceDate(procurement), today);
    // The payables read holds only purchases that wait for payment; the balance is the purchase list's own figure.
    const unpaid = supplierUnpaid(procurement);
    if (unpaid.unknown || unpaid.amount === null) {
      payablesUnknownCount += 1;
      payables.push({ procurement, ageDays, amount: null });
      continue;
    }
    const amountCents = toCents(unpaid.amount);
    payables.push({ procurement, ageDays, amount: amountCents });
    add(payablesTotals, procurement.currency, amountCents);
    if (ageDays !== null) {
      const buckets = payablesAgeing[procurement.currency] ??= { d0_30: 0, d31_60: 0, d61_90: 0, over90: 0 };
      buckets[ageingBucket(ageDays, 'payables')] += amountCents;
    }
  }
  payables.sort((a, b) => (b.ageDays ?? -1) - (a.ageDays ?? -1));

  return {
    receivablesCount,
    receivablesUnknownCount,
    overdue,
    overdueTotals,
    overdueUnknownCount,
    drafts,
    toSend,
    unappliedPayments,
    unappliedTotals,
    payables,
    payablesTotals,
    payablesUnknownCount,
    receivablesAgeing,
    receivablesRetentionHeld,
    receivablesNoDueDateCounts,
    payablesAgeing,
  };
}

/** #3232: a payable row's bill status — whether its unpaid bills can be paid, wait scheduled, or are held by the match. */
export type PayablesBillStatus = 'held' | 'scheduled' | 'awaiting';

/**
 * The bill status of one payables row (#3232). A hold by the three-way match decides: while any live bill is held,
 * payment on the purchase cannot go ahead. Otherwise a scheduled payment reads "Scheduled" and everything else
 * "Awaiting payment" — the row's bills are recorded, its balance unpaid.
 */
export function payablesBillStatus(
  row: { procurement: { procurement_invoices?: ReadonlyArray<{ status?: string | null; voided_at?: string | null }> } },
  hasHeldBill: boolean,
): PayablesBillStatus {
  if (hasHeldBill) return 'held';
  const live = (row.procurement.procurement_invoices ?? []).filter((invoice) => !invoice.voided_at);
  return live.some((invoice) => invoice.status === 'Scheduled') ? 'scheduled' : 'awaiting';
}

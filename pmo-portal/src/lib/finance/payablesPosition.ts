import { useMemo } from 'react';
import { useErpPurchases } from '@/src/hooks/useErpPurchases';
import type { ErpPurchaseRow } from '@/src/lib/repositories/erpPurchases';
import type { CurrencyTotals, FinancePosition, PayablesAgeingBuckets } from '@/src/lib/finance/financePosition';
import { currencyEntries } from '@/src/lib/finance/currencyFigures';
import { supplierUnpaid } from '@/src/lib/procurement/procurementMoney';

export type PayablesBucket = keyof PayablesAgeingBuckets;
/** Supplier invoices whose unpaid balance is unknown, counted per currency and age bucket (never added as zero). */
export type PayablesUnknownAgeing = Record<string, Partial<Record<PayablesBucket, number>>>;

export interface PayablesPosition {
  payables: FinancePosition['payables'];
  payablesTotals: CurrencyTotals;
  payablesUnknownCount: number;
  payablesAgeing: Record<string, PayablesAgeingBuckets>;
  payablesUnknownAgeing: PayablesUnknownAgeing;
}

/** Same age buckets as the finance position: calendar days since the supplier invoice was recorded. */
export function payablesAgeBucket(days: number): PayablesBucket {
  if (days <= 30) return 'd0_30';
  if (days <= 60) return 'd31_60';
  if (days <= 90) return 'd61_90';
  return 'over90';
}

function cents(amount: number): number {
  return Math.round(amount * 100);
}

type PayableRow = FinancePosition['payables'][number];
type Balance = Pick<PayableRow, 'amount' | 'amounts'>;

/** A payable's known balance per currency, in cents; null when it is unknown. */
export function payableAmounts(row: PayableRow): CurrencyTotals | null {
  return row.amounts ?? (row.amount === null ? null : { [row.procurement.currency]: row.amount });
}

/** An export cell for balances in several currencies: each amount with its code. */
export function currencyAmountsText(cents: CurrencyTotals): string {
  return Object.entries(cents).map(([currency, amount]) => `${currency} ${amount / 100}`).join('; ');
}

function unpaidCents(procurement: Parameters<typeof supplierUnpaid>[0], documents: readonly ErpPurchaseRow[]): number | null {
  const unpaid = supplierUnpaid({
    ...procurement,
    erpDocuments: documents.map((document) => ({ doctype: document.doctype, grand_total: document.grandTotal, outstanding_amount: document.outstanding })),
  });
  return unpaid.unknown || unpaid.amount === null ? null : cents(unpaid.amount);
}

/**
 * #2191: linking a document requires the purchase's currency (0882), but the accounting refresh can change a linked
 * document's currency afterwards (0769). Each currency is then read on its own and never added to another. The whole
 * balance is unknown when one part is, or when a payment in a currency without an invoice may settle a PMO-recorded one.
 */
function linkedBalance(procurement: PayableRow['procurement'], documents: readonly ErpPurchaseRow[]): Balance {
  const home = procurement.currency;
  const settling = documents.filter((document) => document.doctype === 'Purchase Invoice' || document.doctype === 'Payment Entry');
  if (settling.every((document) => document.currency === home)) return { amount: unpaidCents(procurement, documents) };

  const hasOwnInvoices = (procurement.procurement_invoices ?? []).some((invoice) => !invoice.voided_at);
  const invoiced = new Set<string | null>(hasOwnInvoices ? [home] : []);
  for (const document of settling) if (document.doctype === 'Purchase Invoice') invoiced.add(document.currency);
  if (hasOwnInvoices && settling.some((document) => !invoiced.has(document.currency))) return { amount: null };

  const amounts: CurrencyTotals = {};
  for (const currency of invoiced) {
    const own = settling.filter((document) => document.currency === currency);
    const amount = currency === null ? null : unpaidCents(currency === home ? procurement : {}, own);
    if (currency === null || amount === null) return { amount: null };
    amounts[currency] = amount;
  }
  const currencies = Object.keys(amounts);
  if (currencies.length === 0) return { amount: null };
  return currencies.length === 1 && currencies[0] === home ? { amount: amounts[home] } : { amount: null, amounts: Object.fromEntries(currencyEntries(amounts, home)) };
}

/**
 * L12: the procurement record reads a supplier invoice that lives in the accounting system through its linked
 * documents. Payables must read the same source, so each payable with linked documents is re-read through the
 * shared `supplierUnpaid` helper with those documents. Payables without linked documents keep the finance
 * position's figure, which comes from the same helper. Unknown balances stay unknown and are counted by age.
 */
export function withLinkedSupplierInvoices(position: FinancePosition, erpDocuments: readonly ErpPurchaseRow[]): PayablesPosition {
  const linked = new Map<string, ErpPurchaseRow[]>();
  for (const document of erpDocuments) {
    if (!document.procurementId) continue;
    const list = linked.get(document.procurementId) ?? [];
    list.push(document);
    linked.set(document.procurementId, list);
  }

  let changed = false;
  const payables = (position.payables ?? []).map((row) => {
    const documents = linked.get(row.procurement.id);
    if (!documents || documents.length === 0) return row;
    const balance = linkedBalance(row.procurement, documents);
    if (balance.amount === row.amount && !balance.amounts) return row;
    changed = true;
    return { ...row, ...balance };
  });

  const payablesUnknownAgeing: PayablesUnknownAgeing = {};
  for (const row of payables) {
    if (payableAmounts(row) !== null) continue;
    if (row.ageDays === null) continue;
    const counts = payablesUnknownAgeing[row.procurement.currency] ??= {};
    const bucket = payablesAgeBucket(row.ageDays);
    counts[bucket] = (counts[bucket] ?? 0) + 1;
  }

  if (!changed) {
    return {
      payables,
      payablesTotals: position.payablesTotals,
      payablesUnknownCount: position.payablesUnknownCount,
      payablesAgeing: position.payablesAgeing,
      payablesUnknownAgeing,
    };
  }

  const payablesTotals: CurrencyTotals = {};
  const payablesAgeing: Record<string, PayablesAgeingBuckets> = {};
  let payablesUnknownCount = 0;
  for (const row of payables) {
    const amounts = payableAmounts(row);
    if (amounts === null) {
      payablesUnknownCount += 1;
      continue;
    }
    for (const [currency, amount] of Object.entries(amounts)) {
      payablesTotals[currency] = (payablesTotals[currency] ?? 0) + amount;
      if (row.ageDays === null) continue;
      const buckets = payablesAgeing[currency] ??= { d0_30: 0, d31_60: 0, d61_90: 0, over90: 0 };
      buckets[payablesAgeBucket(row.ageDays)] += amount;
    }
  }
  return { payables, payablesTotals, payablesUnknownCount, payablesAgeing, payablesUnknownAgeing };
}

/** The finance position's payables, read through the accounting-system documents linked to each procurement. */
export function usePayablesPosition(position: FinancePosition, enabled: boolean) {
  const erp = useErpPurchases(undefined, { enabled });
  const payables = useMemo(() => withLinkedSupplierInvoices(position, erp.data ?? []), [position, erp.data]);
  // A failed document read falls back to the PMO-recorded figures (unknown stays unknown); it never blocks the page.
  return { ...payables, isPending: enabled && erp.isPending && !erp.isError };
}

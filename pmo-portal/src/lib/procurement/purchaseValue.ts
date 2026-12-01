/**
 * purchaseValue — does a purchase have a value yet? "Mark as Paid" is offered only when it does (D2 review C3): a
 * purchase started at a later step may carry no line items, and paying one with nothing on it would close a purchase
 * that counts for nothing in committed spend. A value is a line item (or the total the server derived from them), or a recorded document with an amount.
 */
interface WithAmount { amount?: number | string | null }

export interface PurchaseValueFacts {
  items: readonly unknown[];
  /** The server's value for the purchase (derived from its line items); what committed spend counts. */
  total_value?: number | string | null;
  purchase_requests?: readonly WithAmount[] | null;
  purchase_orders?: readonly WithAmount[] | null;
  invoices?: readonly WithAmount[] | null;
  payments?: readonly WithAmount[] | null;
  quotations?: readonly { total_amount?: number | string | null }[] | null;
}

const positive = (v: number | string | null | undefined) => Number(v ?? 0) > 0;

export function purchaseHasValue(p: PurchaseValueFacts): boolean {
  return p.items.length > 0 || positive(p.total_value)
    || [p.purchase_requests, p.purchase_orders, p.invoices, p.payments].some((rows) => (rows ?? []).some((r) => positive(r.amount)))
    || (p.quotations ?? []).some((q) => positive(q.total_amount));
}

/** A live supplier bill with an amount: the bill the Project Administrator's payment step requires (pa_assert_records_step, 2912). */
export function hasPayableBill(invoices: readonly {
  amount?: number | string | null; voided_at?: string | null; erp_docstatus?: number | null; erp_cancelled_at?: string | null;
}[] | null | undefined): boolean {
  return (invoices ?? []).some((i) => i.amount != null && !i.voided_at && (i.erp_docstatus ?? 1) !== 2 && !i.erp_cancelled_at);
}

/** Who moved the purchase to Vendor Invoiced (recording the bill does it): the bill recorder the payment step refuses (2912 pa_recorder_pays). */
export function invoicedById(events: readonly { to_status?: string | null; actor_id?: string | null }[] | null | undefined): string | null {
  return (events ?? []).find((e) => e.to_status === 'Vendor Invoiced')?.actor_id ?? null;
}

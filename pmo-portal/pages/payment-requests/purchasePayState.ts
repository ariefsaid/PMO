import type { ProcurementGates } from '@/src/lib/db/orgs';
import type { ProcurementStatus } from '@/src/lib/db/procurementLifecycle';

/** What the purchase state rule reads on a purchase. */
export interface PurchaseState { status: string; approved: boolean; hasRequest: boolean; hasReceipt: boolean }

const CLOSED: readonly string[] = ['Rejected', 'Cancelled', 'Requested', 'Draft'] satisfies ProcurementStatus[];

/**
 * Whether the state of a purchase lets a person ask for its payment. It mirrors `payment_request_purchase_state_refusal`, which decides.
 * `unknown` means that the answer depends on the purchase rules of the organisation, and they are not read yet.
 */
export function purchaseStateAllows(p: PurchaseState, gates: ProcurementGates | undefined): 'yes' | 'no' | 'unknown' {
  if (CLOSED.includes(p.status)) return 'no';
  const missing = [!p.approved && 'approval_before_order', !p.hasRequest && 'request_before_order', !p.hasReceipt && 'receipt_before_invoice'].filter(Boolean) as (keyof ProcurementGates)[];
  if (missing.length === 0) return 'yes';
  return gates ? (missing.some((gate) => gates[gate]) ? 'no' : 'yes') : 'unknown';
}

/** Which action of a purchase is filled, and which one moves to the top of the menu. */
export function purchaseActions({ mayAsk, recordsInvoice, main }: { mayAsk: boolean; recordsInvoice: boolean; main: string | undefined }): { filled: 'request' | 'step' | 'none'; first: 'request' | 'step' | null } {
  if (!mayAsk) return { filled: main ? 'step' : 'none', first: null };
  if (!main) return { filled: 'request', first: null };
  // A person of Finance still records a supplier invoice directly. For everybody else the request is the way to get a supplier paid.
  return main === 'Vendor Invoiced' && !recordsInvoice ? { filled: 'request', first: 'step' } : { filled: 'step', first: 'request' };
}

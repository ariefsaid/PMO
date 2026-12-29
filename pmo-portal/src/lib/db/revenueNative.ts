import { supabase } from '@/src/lib/supabase/client';
import { AppError, toAppError } from '@/src/lib/appError';
import type { BillingKind } from '@/src/lib/billingKind';

/**
 * #784 (ADR-0055 addendum 2026-10-07): the PMO-native revenue writes — used while no ERP owns revenue for the org.
 * Every write is a SECURITY DEFINER RPC (migration 0275) that enforces role (Admin/Finance), approval SoD, ownership and
 * balance rules; this module only names them.
 */
/** A type alias (not an interface) so a line is assignable to the generated `Json` the RPC takes. */
export type NativeInvoiceLineInput = {
  item_code: string;
  qty: number;
  rate: number;
  description?: string;
};

export interface NativeInvoiceInput {
  projectId: string;
  customerId: string;
  /** Pre-tax lines; PPN is added server-side from the project's VAT setting (OD-TAX-4). */
  lines: NativeInvoiceLineInput[];
  workOrderId?: string | null;
  /** #1471: chosen beside the project; omitted = Contract billing (the server default). */
  billingKind?: BillingKind;
}

export interface NativeReceiptInput {
  salesInvoiceId: string;
  /**
   * The amount settled on the invoice, tax withheld included (DD-RCPT-1). Omitted = settle what is outstanding;
   * less or more than the balance is accepted (DD-NAR-17).
   */
  amount?: number;
  receivedAmount?: number;
  withheldAmount?: number;
  withholdingSlipNumber?: string | null;
  /** #3864: the bank reference (optional, at most 64 characters). Blank sends nothing. */
  referenceNumber?: string | null;
  /** The payment date (yyyy-mm-dd), required by the server and never in the future (DD-NAR-17). */
  date: string;
}

/**
 * The machine-readable refusal codes migration 0275's RPCs put in the error DETAIL. The UI keys its headlines on these,
 * never on the message text. Any other detail (e.g. Postgres's own "Failing row contains …") is ignored and the
 * SQLSTATE stays the code, so free text never becomes a code.
 */
export const NATIVE_REVENUE_REFUSALS = [
  // Ownership: a PMO write once an ERP owns revenue; the PMO path refusing an ERP row; the ERP path refusing a PMO row.
  'erp-owns-revenue', 'not-pmo-native', 'pmo-native',
  // Receipts (23502 / 23514).
  'payment-date-missing', 'payment-date-future', 'payment-date-before-invoice', 'receipt-amount-invalid',
  'withheld-amount-invalid', 'receipt-split-mismatch', 'withholding-slip-missing', 'receipt-on-pmo-invoice',
  // Invoice body (23514) and tax (P0001).
  'invoice-lines-count', 'invoice-line-invalid', 'invoice-total-invalid', 'vat-rate-missing',
  // State (P0001) and approval SoD.
  'invoice-not-receivable', 'invoice-has-receipts', 'down-payment-recovered', 'receipt-already-cancelled', 'illegal-transition',
  'sod-self-approval', 'sod-author-missing', 'native-drafts-open',
  // 0704 (#1817): a time-and-materials claim's invoice; 0924: a progress or down-payment claim's.
  'claim-already-invoiced', 'no-client', 'claim-total-mismatch', 'claim-kind', 'claim-erp-raise-in-flight',
  // #1415 (migration 0731): applying a receipt to invoices.
  'allocation-exceeds-unapplied', 'allocation-exceeds-balance', 'allocation-amount-invalid', 'allocation-duplicate-invoice',
  'allocation-client-mismatch', 'allocation-currency-mismatch', 'allocation-already-reversed', 'receipt-not-applicable',
  'request-id-reused',
  // 3124 (#3864): the bank reference is at most 64 characters.
  'reference-too-long',
  // FR-BST-020 (1021): a progress claim with an open billing stage mints no invoice (55000 carries this detail; bare 55000 is the withdrawn fence).
  'billing-stages-incomplete',
] as const;
export type NativeRevenueRefusal = (typeof NATIVE_REVENUE_REFUSALS)[number];
const REFUSALS: ReadonlySet<string> = new Set(NATIVE_REVENUE_REFUSALS);

/** The code a revenue refusal is classified by: its machine-readable detail when it is a known one, else the SQLSTATE. */
export function revenueRefusalCode(error: { code?: string; details?: string | null }): string | undefined {
  return error.details && REFUSALS.has(error.details) ? error.details : error.code;
}

function fail(error: { message: string; code?: string; details?: string | null }): never {
  throw toAppError({ message: error.message, code: revenueRefusalCode(error), details: error.details });
}

/** The new row's id. A write that reports success with no id is an error, never the string "null". */
function newId(data: unknown, what: string): string {
  if (typeof data !== 'string' || data === '') throw new AppError(`the server recorded the ${what} but returned no id`);
  return data;
}

export async function createNativeSalesInvoice(input: NativeInvoiceInput): Promise<string> {
  const { data, error } = await supabase.rpc('create_native_sales_invoice', {
    p_project_id: input.projectId,
    p_customer_id: input.customerId,
    p_lines: input.lines,
    ...(input.workOrderId ? { p_work_order_id: input.workOrderId } : {}),
    ...(input.billingKind ? { p_billing_kind: input.billingKind } : {}),
  });
  if (error) fail(error);
  return newId(data, 'invoice');
}

export async function transitionNativeSalesInvoice(id: string, to: 'Unpaid' | 'Cancelled'): Promise<void> {
  const { error } = await supabase.rpc('transition_native_sales_invoice', { p_id: id, p_to: to });
  if (error) fail(error);
}

export async function recordNativeReceipt(input: NativeReceiptInput): Promise<string> {
  const slip = input.withholdingSlipNumber?.trim();
  const reference = input.referenceNumber?.trim();
  const { data, error } = await supabase.rpc('record_native_receipt', {
    p_sales_invoice_id: input.salesInvoiceId,
    ...(input.amount !== undefined ? { p_amount: input.amount } : {}),
    ...(input.receivedAmount !== undefined ? { p_received_amount: input.receivedAmount } : {}),
    ...(input.withheldAmount !== undefined ? { p_withheld_amount: input.withheldAmount } : {}),
    ...(slip ? { p_withholding_slip_number: slip } : {}),
    p_date: input.date,
    ...(reference ? { p_reference_number: reference } : {}),
  });
  if (error) fail(error);
  return newId(data, 'receipt');
}

export async function cancelNativeReceipt(id: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_native_receipt', { p_receipt_id: id });
  if (error) fail(error);
}

/** #1415: a receipt for a customer with no invoice. `receiptId` is minted once per form open: it is the replay key. */
export interface NativeOnAccountReceiptInput {
  customerId: string;
  amount: number;
  receivedAmount?: number;
  withheldAmount?: number;
  withholdingSlipNumber?: string | null;
  date: string;
  receiptId: string;
  /** #3864: the bank reference (optional, at most 64 characters). Blank sends nothing. */
  referenceNumber?: string | null;
}

export async function recordNativeOnAccountReceipt(input: NativeOnAccountReceiptInput): Promise<string> {
  const slip = input.withholdingSlipNumber?.trim();
  const reference = input.referenceNumber?.trim();
  const { data, error } = await supabase.rpc('record_native_on_account_receipt', {
    p_customer_id: input.customerId,
    p_amount: input.amount,
    ...(input.receivedAmount !== undefined ? { p_received_amount: input.receivedAmount } : {}),
    ...(input.withheldAmount !== undefined ? { p_withheld_amount: input.withheldAmount } : {}),
    ...(slip ? { p_withholding_slip_number: slip } : {}),
    p_date: input.date,
    p_receipt_id: input.receiptId,
    ...(reference ? { p_reference_number: reference } : {}),
  });
  if (error) fail(error);
  return newId(data, 'receipt');
}

/** A type alias (not an interface) so an allocation is assignable to the generated `Json` the RPC takes. */
export type NativeAllocationInput = { invoiceId: string; amount: number };

export interface ApplyNativeReceiptInput {
  receiptId: string;
  allocations: NativeAllocationInput[];
  /** Minted once per form open and reused on a retry: the same request replays, never double-applies. */
  requestId: string;
}

/** Apply a receipt across one or more invoices. Returns the new allocation ids. */
export async function applyNativeReceipt(input: ApplyNativeReceiptInput): Promise<string[]> {
  const { data, error } = await supabase.rpc('apply_native_receipt', {
    p_receipt_id: input.receiptId,
    p_allocations: input.allocations.map((a) => ({ invoice_id: a.invoiceId, amount: a.amount })),
    p_request_id: input.requestId,
  });
  if (error) fail(error);
  if (!Array.isArray(data) || data.length === 0) throw new AppError('the server applied the receipt but returned no allocation ids');
  return data as string[];
}

export async function unapplyNativeAllocation(allocationId: string): Promise<void> {
  const { error } = await supabase.rpc('unapply_native_allocation', { p_allocation_id: allocationId });
  if (error) fail(error);
}

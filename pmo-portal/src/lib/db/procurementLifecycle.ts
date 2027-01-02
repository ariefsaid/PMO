import type { PurchaseAccountingReference, PaymentRequestHandling, PaymentRequestStatus, PaymentRequestStep } from '@/src/lib/paymentRequests/contract';
import { getPlanPurchaseSubmitContext, type PlanPurchaseSubmitContext } from './equipmentPlans';
import { supabase } from '@/src/lib/supabase/client';
import { arePricesHidden, maskSelection, priceSource, waitForPriceVisibility } from '@/src/lib/priceReadPath';
import { completeNestedLists } from '@/src/lib/pagedRead';
import type { Tables } from '@/src/lib/supabase/database.types';
import type { BillCoverRow } from '@/src/lib/dailyProfit/contract';
import type { ProcurementRow, ProcurementWithRefs } from './procurements';
import { attachApprovalRoutes } from './approvalRoutes';
import { attachPaymentCeiling, type ProcurementPaymentCeiling } from './procurementPaymentCeiling';
import type { ErpVendorTaxAmounts, PphType } from '@/src/lib/vendorWithholding';

// ---------------------------------------------------------------------------
// Type contract (plan §1.6)
// ---------------------------------------------------------------------------

export type ProcurementReceiptRow = Tables<'procurement_receipts'>;
export type ProcurementInvoiceRow = Tables<'procurement_invoices'>;
export type ProcurementStatus = ProcurementRow['status'];

/**
 * #505 (0196): does a recorded invoice `amount` ALREADY include its tax, or not?
 *
 * The one fact about an invoice that no later inference recovers — a total with no marker cannot be
 * disambiguated by any means afterwards. The DB column is `text` NOT NULL with no default and a
 * two-value CHECK, for the reason 0196 states: a boolean's falsy default silently writes a WRONG
 * value indistinguishable from a deliberate one. This union is the TypeScript mirror of that domain.
 *
 * Shared with the `sales_invoices` / `work_orders` tax columns (#478, 0187/0188), which carry the
 * identical two-value domain — deliberately ONE type, not a second copy per table.
 */
export type TaxTreatment = 'inclusive' | 'exclusive';

// ---------------------------------------------------------------------------
// Error contract — preserve the Postgres/PostgREST error.code through the DAL
// ---------------------------------------------------------------------------

/** Shape of a Supabase RPC / PostgREST error (only the fields we surface). */
interface RpcErrorLike {
  message: string;
  code?: string;
  details?: string | null;
}

/**
 * Carries the verbatim RPC message AND the Postgres/PostgREST error `code`
 * (e.g. `P0001` illegal-stage, `42501` not-permitted/SoD) so the UI can
 * classify the toast by code instead of dropping it to a generic message.
 * Extends Error, so existing `err instanceof Error` / `.message` consumers
 * keep working unchanged.
 */
export class ProcurementError extends Error {
  readonly code?: string;
  /** The Postgres DETAIL, when the raiser set a stable machine key there (e.g. `efaktur-cancelled`). */
  readonly details?: string;
  constructor(message: string, code?: string, details?: string) {
    super(message);
    this.name = 'ProcurementError';
    this.code = code;
    if (details) this.details = details;
  }
}

/** Throws a ProcurementError that preserves message, code and DETAIL. */
function throwRpc(error: RpcErrorLike): never {
  throw new ProcurementError(error.message, error.code, error.details ?? undefined);
}

export type ProcurementItemRow = Tables<'procurement_items'>;

/** A payment request as its purchase shows it. */
export type PurchasePaymentRequest = Pick<Tables<'payment_requests'>, 'id' | 'number' | 'description' | 'amount' | 'tax_amount' | 'currency' | 'created_at'> & {
  status: PaymentRequestStatus; handling: PaymentRequestHandling; tax_treatment: string | null; steps: { step: PaymentRequestStep; status: string }[];
};

export type ProcurementDetail = Omit<
  ProcurementWithRefs,
  'purchase_requests' | 'purchase_orders' | 'receipts' | 'procurement_invoices' | 'payments'
> & {
  approved_by: { full_name: string } | null;
  vendor: { name: string; supply_risk_status?: string | null } | null;
  planPurchaseContext?: PlanPurchaseSubmitContext;
  /** Editable line items (CRUD+RBAC Procurement slice) joined into the detail. */
  items: ProcurementItemRow[];
  quotations: Tables<'procurement_quotations'>[];
  receipts: ProcurementReceiptRow[];
  invoices: ProcurementInvoiceRow[];
  // Slice 5 — new record types (loaded in Slice 6.1 DETAIL_SELECT extension)
  purchase_requests: Tables<'purchase_requests'>[];
  rfqs: Tables<'rfqs'>[];
  purchase_orders: Tables<'purchase_orders'>[];
  payments: Tables<'payments'>[];
  /** The payment requests of this purchase that the reader may read. Absent in the lean and the written answers. */
  payment_requests?: PurchasePaymentRequest[];
  /** The accounting references of its invoices and payments that the reader may see. Absent in the written answers. */
  accounting_references?: PurchaseAccountingReference[];
  /** Transition-event log ([PD-7] / FR-PR-025) loaded from procurement_status_events. */
  statusEvents: Tables<'procurement_status_events'>[];
  /** The server payment ceiling, read only while the request awaits payment (Vendor Invoiced). */
  paymentCeiling?: ProcurementPaymentCeiling | null;
  paymentEligibility?: string | null;
  /** ECA-4: this purchase was ordered before the ERP connection, so its later steps are recorded in PMO only. Set only for an org that employs procurement. */
  pre_cutover?: boolean;
};

// ---------------------------------------------------------------------------
// Transition map (OD-PROC-6 config seam — single source of truth, mirrors the
// data literal inside transition_procurement() SQL, AC-800/801)
// ---------------------------------------------------------------------------

export const LEGAL_TRANSITIONS: Record<string, string[]> = {
  Draft:            ['Requested', 'Cancelled'],
  Requested:        ['Approved', 'Rejected', 'Cancelled'],
  Approved:         ['Vendor Quoted', 'Ordered', 'Cancelled'],
  'Vendor Quoted':  ['Quote Selected', 'Cancelled'],
  'Quote Selected': ['Ordered', 'Cancelled'],
  Ordered:          ['Received', 'Cancelled'],
  Received:         ['Vendor Invoiced', 'Cancelled'],
  'Vendor Invoiced':['Paid', 'Cancelled'],
  Rejected:         ['Draft'],
  Paid:             [],
  Cancelled:        [],
};

/** Stable display order for lifecycle charts, derived from the transition graph's canonical order. */
export const PROCUREMENT_LIFECYCLE_ORDER = Object.keys(LEGAL_TRANSITIONS) as ProcurementStatus[];

/**
 * Returns true when (from → to) is in the legal transition superset (AC-800/801, FR-PROC-001/002).
 * Pure function; mirrors the map in transition_procurement().
 */
export function isLegalTransition(from: ProcurementStatus, to: ProcurementStatus): boolean {
  const allowed = LEGAL_TRANSITIONS[from as string];
  if (!allowed) return false;
  return allowed.includes(to as string);
}

// ---------------------------------------------------------------------------
// Cancel boundary (OD-PROC-B, AC-802, FR-PROC-002/009)
// ---------------------------------------------------------------------------

/** Terminal statuses — cannot be cancelled or transitioned away (except Rejected→Draft). */
const TERMINAL = new Set<string>(['Paid', 'Cancelled', 'Rejected']);

/** "Early" statuses where the requester is still allowed to cancel their own request. */
const EARLY_CANCEL = new Set<string>(['Draft', 'Requested']);

/**
 * Returns true when the given role/requester combination may cancel at the given status (AC-802).
 * Requester may cancel while status ∈ {Draft, Requested}; PM/Finance/Exec may cancel at any
 * non-terminal status; nobody may cancel from a terminal status.
 */
export function canCancel(role: string, isRequester: boolean, from: ProcurementStatus): boolean {
  const fromStr = from as string;
  if (TERMINAL.has(fromStr)) return false;
  if (isRequester && EARLY_CANCEL.has(fromStr)) return true;
  // Late cancel: only PM / Finance / Executive (and Admin break-glass)
  return ['Project Manager', 'Finance', 'Executive', 'Admin'].includes(role);
}

// ---------------------------------------------------------------------------
// Reference-number format (AC-803, FR-PROC-010) — ENFORCED by the shipped minter
// next_procurement_doc_number (0006): <prefix>-<YYMMDD><seq zero-padded to 4>.
// Its owning acceptance proof is pgTAP — supabase/tests/procurement_doc_number_format.test.sql
// (#1710 re-home); the deleted TS mirror was a second date authority (the C4 TZ bug's source).
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// DAL reads — getProcurementDetail (AC-816)
// ---------------------------------------------------------------------------

// File-presence sub-select: only the 3 fields needed for the ledger File column.
// archived_at is null filtering is done client-side in buildLedgerRows (filePresence())
// since PostgREST embedded `.is(archived_at, null)` filters are applied via query
// params on the main select, not sub-selects. We fetch all and discard archived in JS.
const FILE_FIELDS = 'id, title, file_path, archived_at, source, ms_web_url, ms_item_name';

const detailSelect = (includeQuotations: boolean) => [
  '*',
  // The DecisionSupportPanel sources committed spend via useProjectCommittedSpend (the
  // honest Σ-PO-in-Ordered..Paid basis, OD-W5-4) — NOT the static projects.budget/spent
  // columns (0 in seed, contradict the dashboards). Include the human PMO number for tax evidence.
  'project:projects(name,short_name,code,pmo_project_number,project_manager_id,status)',
  // status: the tender/pipeline stage the approval panel names beside the project. project_manager_id: the PM-scope check on the record page reads it from here, not from a second project read (#2107; UX scope only, RLS stays the authority).
  // supply_risk_status: the supplier warning on the record reads it here, not from a second read of the company.
  'vendor:companies(name,supply_risk_status)',
  'requested_by:profiles!procurements_requested_by_id_fkey(full_name)',
  'approved_by:profiles!procurements_approved_by_id_fkey(full_name)',
  'items:procurement_items(*)',
  // Quotations + their files (compact — title/file_path/archived_at only).
  ...(includeQuotations ? [`quotations:procurement_quotations(*, files:procurement_quotation_files(${FILE_FIELDS}))`] : []),
  // Receipts + their files.
  `receipts:procurement_receipts(*, files:procurement_receipt_files(${FILE_FIELDS}))`,
  // Invoices + their files.
  // #1671: the voider's name for a voided bill's ledger row.
  `invoices:procurement_invoices(*, voider:profiles!procurement_invoices_voided_by_fkey(full_name), files:procurement_invoice_files(${FILE_FIELDS}))`,
  // Slice 6.1 — four new ERP-canonical record types + transition-event log (one bounded
  // PostgREST embed, no N+1; NFR-PR-PERF-002, [PD-7]).
  `purchase_requests:purchase_requests(*, files:purchase_request_files(${FILE_FIELDS}))`,
  `rfqs:rfqs(*, files:rfq_files(${FILE_FIELDS}))`,
  `purchase_orders:purchase_orders(*, files:purchase_order_files(${FILE_FIELDS}))`,
  `payments:payments(*, files:payment_files(${FILE_FIELDS}))`,
  // Embed the actor's profile name so the timeline can display a real name instead
  // of the raw UUID (AC-PR-PROG-012).  The FK alias must match the constraint name.
  'statusEvents:procurement_status_events(*, actor:profiles!procurement_status_events_actor_id_fkey(full_name))',
  // The payment requests of this purchase that the reader may read (RLS). They come with the purchase, so the page needs no read of its own for them.
  'payment_requests:payment_requests!payment_requests_procurement_id_fkey(id, number, status, handling, description, amount, tax_amount, tax_treatment, currency, created_at, steps:payment_request_steps(step, status))',
  // The accounting references of its invoices and payments. They come with the purchase too.
  'accounting_references:procurement_accounting_references',
].join(', ');

/**
 * Fetches a single procurement with all lifecycle children joined (AC-816 DAL).
 * org_id is NEVER sent — RLS scopes via auth_org_id().
 */
export async function getProcurementDetail(id: string, opts?: { lean?: boolean }): Promise<ProcurementDetail> {
  // The plan-purchase read needs only the id, so it starts with the row read (the record page only).
  const planRead = opts?.lean ? null : getPlanPurchaseSubmitContext(id);
  // If the row read fails first, this read's own failure must not surface as an unhandled rejection.
  planRead?.catch(() => undefined);
  await waitForPriceVisibility(undefined, true);
  const pricesHidden = arePricesHidden();
  const { data, error } = await supabase
    .from(priceSource('procurements') as 'procurements')
    .select(maskSelection(detailSelect(!pricesHidden)))
    .eq('id', id)
    .single();
  if (error) throwRpc(error);
  const [row] = await completeNestedLists([data as unknown as ProcurementDetail], 'items', (purchase, from, to) =>
    supabase.from(priceSource('procurement_items') as 'procurement_items').select('*').eq('procurement_id', purchase.id)
      .order('created_at').order('id').range(from, to));
  const base = { ...row, quotations: pricesHidden ? [] : row.quotations ?? [] };
  // lean: the approvals preview shows the record's lines and budget impact only, so the route, payment-ceiling and
  // plan-purchase reads (which only the record page uses) are not issued.
  if (opts?.lean) return base as ProcurementDetail;
  const [[withRoute], withCeiling, planPurchaseContext] = await Promise.all([
    attachApprovalRoutes([base]),
    attachPaymentCeiling(base),
    planRead!,
  ]);
  return { ...withRoute, ...withCeiling, planPurchaseContext };
}

// ---------------------------------------------------------------------------
// DAL writes — thin RPC wrappers (AC-806/816, FR-PROC-003/011/016)
// org_id is NEVER sent; the security-definer RPCs re-assert org from auth context.
// ---------------------------------------------------------------------------

/**
 * Transitions a procurement status. Throws and surfaces the RPC error (AC-806, FR-PROC-003/004).
 * org_id is NEVER sent.
 */
export async function transitionProcurement(
  id: string,
  to: ProcurementStatus,
  notes?: string,
): Promise<void> {
  const { error } = (await supabase.rpc('transition_procurement', {
    p_id: id,
    p_to: to,
    p_notes: notes,
  })) as { data: null; error: RpcErrorLike | null };
  if (error) throwRpc(error);
}

/**
 * ECA-4 (FR-ECA-030, PD-ECA-9): was this purchase started before the ERP connection? A payment names its bill: one the
 * ERP holds is paid there. The server answers from PMO's own tables; `null` (a case the caller cannot see) reads as "no".
 * The ERP write gate re-checks, so this only picks a route.
 */
export async function isPreCutoverProcurement(procurementId: string, invoiceId?: string): Promise<boolean> {
  const { data, error } = (await supabase.rpc('pre_cutover_procurement', {
    p_procurement_id: procurementId,
    ...(invoiceId ? { p_invoice_id: invoiceId } : {}),
  })) as { data: boolean | null; error: RpcErrorLike | null };
  if (error) throwRpc(error);
  return data === true;
}

/** DD-EFK-1: set PMO-owned supplier e-Faktur facts directly; no procurement/ERP command is created. */
export async function setProcurementInvoiceEfaktur(
  invoiceId: string,
  efakturNumber: string | null,
  efakturDate: string | null,
): Promise<void> {
  // `as string`: NULL is intended (it clears the fact); generated RPC arg types are always non-null.
  const { error } = (await supabase.rpc('set_procurement_invoice_efaktur', {
    p_invoice_id: invoiceId,
    p_efaktur_number: efakturNumber as string,
    p_efaktur_date: efakturDate as string,
  })) as { data: null; error: RpcErrorLike | null };
  if (error) throwRpc(error);
}

/**
 * Creates a procurement quotation via the security-definer RPC (AC-816, FR-PROC-011/016).
 * org_id is NEVER sent; the RPC re-asserts authz internally.
 */
export async function createQuotation(
  procurementId: string,
  vendorId: string,
  totalAmount: number,
  receivedDate: string,
  importKey?: string,
  importBatchId?: string,
  importedAt?: string,
): Promise<Tables<'procurement_quotations'>> {
  const { data, error } = (await supabase.rpc('create_procurement_quotation', {
    p_procurement_id: procurementId,
    p_vendor_id: vendorId,
    p_total_amount: totalAmount,
    p_received_date: receivedDate,
    p_import_key: importKey,
    p_import_batch_id: importBatchId,
    p_imported_at: importedAt,
  })) as { data: Tables<'procurement_quotations'>; error: RpcErrorLike | null };
  if (error) throwRpc(error);
  return data;
}

/**
 * Creates a goods-receipt record via the security-definer RPC (AC-816, FR-PROC-011/016).
 * org_id is NEVER sent; mints GR# server-side.
 * `referenceNumber` = supplier delivery-note number (optional, AC-PR-LEDGER-016).
 */
export async function createReceipt(
  procurementId: string,
  status: 'Partial' | 'Complete',
  receiptDate: string,
  referenceNumber?: string | null,
  importKey?: string,
  importBatchId?: string,
  importedAt?: string,
): Promise<ProcurementReceiptRow> {
  const { data, error } = (await supabase.rpc('create_procurement_receipt', {
    p_procurement_id: procurementId,
    p_status: status,
    p_receipt_date: receiptDate,
    p_reference_number: referenceNumber ?? undefined,
    p_import_key: importKey,
    p_import_batch_id: importBatchId,
    p_imported_at: importedAt,
  })) as { data: ProcurementReceiptRow; error: RpcErrorLike | null };
  if (error) throwRpc(error);
  return data;
}

/**
 * The tax facts every vendor-invoice write must carry (#505, migration 0196).
 *
 * `taxTreatment` and `taxAmount` are REQUIRED members — that is the whole point of this interface.
 * The DB columns are NOT NULL with no default and the RPC raises P0001 when either is omitted, so
 * the type system here MIRRORS THE NOT NULL CONSTRAINT: forgetting one is a `tsc` failure at the
 * call site rather than a runtime P0001 in front of a user. It is the reason `createInvoice` and
 * `captureVendorInvoice` take a single object instead of the positional lists they used to —
 * TypeScript forbids a required parameter after an optional one, and appending them as OPTIONAL
 * trailing params would have re-created exactly the omission this issue exists to make impossible.
 *
 * ⛔ Never give `taxTreatment` a default, a fallback, or a `?? 'inclusive'` anywhere on this path. A
 * silently-wrong marker is indistinguishable from a deliberate one, which is the defect itself.
 */
interface VendorInvoiceTaxInput {
  /** Does `amount` already include `taxAmount`? Not inferable later — the caller must state it. */
  taxTreatment: TaxTreatment;
  /** Total input tax in the invoice's currency. 0 means "no tax"; it never means "unknown". */
  taxAmount: number;
  /** Authored tax percentage (e.g. 11 for PPN 11%). null/undefined = not recorded — never 0%. */
  taxRate?: number | null;
  taxBaseNumerator?: number;
  taxBaseDenominator?: number;
  /** ERPNext "Purchase Taxes and Charges Template" name; absent for a standalone org. */
  taxTemplate?: string | null;
  /** #876 slice 2 (DD-VWH-10): income tax withheld from the vendor on a standalone bill. Absent / 0 = none. */
  withheldAmount?: number;
  /** #876 slice 2 (OQ-VWH-6): the PPh type of that withholding — required by the RPC whenever it is non-zero. */
  withheldPphType?: PphType;
}

/** Input for {@link createInvoice}. See {@link VendorInvoiceTaxInput} for why this is an object. */
export interface CreateInvoiceInput extends VendorInvoiceTaxInput {
  procurementId: string;
  status: 'Received' | 'Scheduled' | 'Paid';
  invoiceDate: string;
  /** Supplier's invoice number (AC-PR-LEDGER-017). */
  referenceNumber?: string | null;
  /** Invoice total (AC-PR-LEDGER-017). Read WITH `taxTreatment` — alone it is ambiguous. */
  amount?: number | null;
  importKey?: string;
  importBatchId?: string;
  importedAt?: string;
  /** #769: the parent group's number for this invoice (optional, ≤100 chars, trimmed server-side). */
  externalRef?: string | null;
  /**
   * #876 slice 2 (DD-VWH-13/14): the VAT / PPh entered on an ERP-bound bill. Consumed ONLY by the repository's
   * external branch (forwarded to the dispatch, which builds the ERPNext rows); the native RPC has no such parameter.
   */
  erpTaxAmounts?: ErpVendorTaxAmounts;
  /** #1505 P8: the taxes picked from the Odoo tax directory. Consumed ONLY by the repository's external branch; the native RPC has no such parameter. */
  taxIds?: string[];
}

/**
 * Creates a vendor-invoice record via the security-definer RPC (AC-816, FR-PROC-011/016).
 * org_id is NEVER sent; mints VI# server-side.
 */
export async function createInvoice(input: CreateInvoiceInput): Promise<ProcurementInvoiceRow> {
  const { data, error } = (await supabase.rpc('create_procurement_invoice', {
    p_procurement_id: input.procurementId,
    p_status: input.status,
    p_invoice_date: input.invoiceDate,
    p_reference_number: input.referenceNumber ?? undefined,
    p_amount: input.amount ?? undefined,
    p_import_key: input.importKey,
    p_import_batch_id: input.importBatchId,
    p_imported_at: input.importedAt,
    // #505: sent unconditionally — `taxTreatment`/`taxAmount` are required by the type, so there is
    // no `?? undefined` to fall through to the RPC's P0001 gate.
    p_tax_treatment: input.taxTreatment,
    p_tax_amount: input.taxAmount,
    p_tax_rate: input.taxRate ?? undefined,
    p_tax_template: input.taxTemplate ?? undefined,
    ...(input.taxBaseNumerator !== undefined ? { p_tax_base_numerator: input.taxBaseNumerator } : {}),
    ...(input.taxBaseDenominator !== undefined ? { p_tax_base_denominator: input.taxBaseDenominator } : {}),
    ...(input.externalRef ? { p_external_ref: input.externalRef } : {}),
    // #876 slice 2 (DD-VWH-10, OQ-VWH-6): a stated withholding travels with its PPh type; none sends neither.
    ...(input.withheldAmount
      ? { p_withheld_amount: input.withheldAmount, ...(input.withheldPphType ? { p_withheld_pph_type: input.withheldPphType } : {}) }
      : {}),
  })) as { data: ProcurementInvoiceRow; error: RpcErrorLike | null };
  if (error) throwRpc(error);
  return data;
}

/**
 * Atomic vendor-invoice capture (reliability harden #2): transition the case to Vendor Invoiced,
 * create the invoice record, and log the status event in ONE transaction via the
 * capture_vendor_invoice security-definer RPC — so the case can never advance to Vendor Invoiced
 * with no invoice (or vice versa). The RPC REUSES transition_procurement's SoD/role guard (it is not
 * bypassed). org_id is NEVER sent. Throws (with the RPC error.code) on any failure — the form stays
 * open so the user can retry.
 */
/** Input for {@link captureVendorInvoice}. See {@link VendorInvoiceTaxInput} for why this is an object. */
export interface CaptureVendorInvoiceInput extends VendorInvoiceTaxInput {
  procurementId: string;
  /** N1: Paid excluded — "Mark as Paid" is the sole PR→Paid authority. */
  status: 'Received' | 'Scheduled';
  invoiceDate: string;
  referenceNumber?: string | null;
  amount?: number | null;
  /** Transition note, logged on the status event by the inner transition_procurement call. */
  notes?: string | null;
  /** #769: the parent group's number for this invoice (optional, ≤100 chars, trimmed server-side). */
  externalRef?: string | null;
}

export async function captureVendorInvoice(
  input: CaptureVendorInvoiceInput,
): Promise<ProcurementInvoiceRow> {
  const { data, error } = (await supabase.rpc('capture_vendor_invoice', {
    p_procurement_id: input.procurementId,
    p_status: input.status,
    p_invoice_date: input.invoiceDate,
    p_reference_number: input.referenceNumber ?? undefined,
    p_amount: input.amount ?? undefined,
    p_notes: input.notes ?? undefined,
    // #505: see createInvoice — the RPC forwards these BY NAME to create_procurement_invoice.
    p_tax_treatment: input.taxTreatment,
    p_tax_amount: input.taxAmount,
    p_tax_rate: input.taxRate ?? undefined,
    p_tax_template: input.taxTemplate ?? undefined,
    ...(input.taxBaseNumerator !== undefined ? { p_tax_base_numerator: input.taxBaseNumerator } : {}),
    ...(input.taxBaseDenominator !== undefined ? { p_tax_base_denominator: input.taxBaseDenominator } : {}),
    ...(input.externalRef ? { p_external_ref: input.externalRef } : {}),
    // #876 slice 2 (DD-VWH-10, OQ-VWH-6): a stated withholding travels with its PPh type; none sends neither.
    ...(input.withheldAmount
      ? { p_withheld_amount: input.withheldAmount, ...(input.withheldPphType ? { p_withheld_pph_type: input.withheldPphType } : {}) }
      : {}),
  })) as { data: ProcurementInvoiceRow; error: RpcErrorLike | null };
  if (error) throwRpc(error);
  return data;
}

// ---------------------------------------------------------------------------
// The days that a rental or fuel bill covers (daily profit, REQ-26)
// ---------------------------------------------------------------------------

/** `id`: the row that the form was opened on, null for a new one. Without a group, the rental terms of the machine decide it. */
export interface BillCoverInput { invoiceId: string; id: string | null; groupKey?: 'fuel'; assetId: string | null; coverFrom: string; coverTo: string }

/** The days of the live bills of a purchase, and its lines that are fuel. */
export interface BillCovers { covers: BillCoverRow[]; fuelLineIds: string[] }

/** The days of a purchase, earliest first. The database refuses a caller who may not record its bills. */
export async function billCovers(procurementId: string): Promise<BillCovers> {
  const { data, error } = await supabase.rpc('get_dp_bill_covers', { p_procurement: procurementId });
  if (error) throwRpc(error);
  const unread = () => new ProcurementError('the days of this bill could not be read');
  const answer = data as { covers?: unknown; fuelLineIds?: unknown } | null;
  if (!Array.isArray(answer?.covers) || !Array.isArray(answer.fuelLineIds)) throw unread();
  const covers = answer.covers.map((row): BillCoverRow => {
    const { id, invoiceId, groupKey, assetId, assetCode, assetName, coverFrom, coverTo } = row as Record<string, string | null>;
    const { check } = row as { check?: unknown };
    if (!id || !invoiceId || !coverFrom || !coverTo || (groupKey !== 'machines_monthly' && groupKey !== 'machines_day_hour' && groupKey !== 'fuel')) {
      throw unread();
    }
    return { id, invoiceId, groupKey, assetId: assetId ?? null, assetCode: assetCode ?? null, assetName: assetName ?? null, coverFrom, coverTo, check: check === true };
  });
  return { covers, fuelLineIds: answer.fuelLineIds.map(String) };
}

/** Saves the days of one machine, or of fuel, on one bill. The server refuses a row that another person saved meanwhile. */
export async function saveBillCover(input: BillCoverInput): Promise<void> {
  const { error } = await supabase.rpc('save_dp_bill_cover', {
    p: { invoice_id: input.invoiceId, id: input.id, ...(input.groupKey ? { group_key: input.groupKey } : {}), asset_id: input.assetId, cover_from: input.coverFrom, cover_to: input.coverTo },
  });
  if (error) throwRpc(error);
}

export async function removeBillCover(id: string): Promise<void> {
  const { error } = await supabase.rpc('remove_dp_bill_cover', { p_id: id });
  if (error) throwRpc(error);
}

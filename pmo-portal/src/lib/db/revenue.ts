import { companyDisplayName } from '@/src/lib/companyDisplayName';
import { isPphType } from '@/src/lib/vendorWithholding';
import { supabase } from '@/src/lib/supabase/client';
import { nullableArg } from './nullableArg';
import { AppError, toAppError } from '@/src/lib/appError';
import { isProjectFinances, parseContractExcess, parseProjectReceiptCash, type ProjectFinances } from '@/src/lib/projectFinances';
import { revenueRefusalCode } from '@/src/lib/db/revenueNative';
import type { BillingKind } from '@/src/lib/billingKind';
import { REVENUE_STATUSES } from '@/src/lib/projectInvoicing';
import type { ReceiptAllocation } from '@/src/lib/revenue/receiptAllocation';
import { OPEN_CLIENT_INVOICE_STATUSES } from '@/src/lib/revenue/clientInvoiceStatus';
import { fetchAllPages, fetchAllRowsByKeyset, fetchAllRowsByKeysetRanges, type PageResult } from '@/src/lib/pagedRead';

/** Row shapes matching the DB schema (snake_case) from migration 0104. */
export interface SalesInvoiceRow {
  id: string;
  org_id: string;
  project_id: string | null;
  work_order_id?: string | null;
  erp_project: string | null;
  customer_id: string | null;
  /** #781 (AC-FIN-001): the customer's display name, resolved in the same read (never rendered as the opaque `customer_id`). Null when the relation is missing. */
  customer_name: string | null;
  si_number: string | null;
  reference_number: string | null;
  invoice_date: string | null;
  amount: number | null;
  /** FR-L10N-020: the invoice's OWN denomination (0187). `select('*')` already returned it — the
   *  hand-written interface simply never declared it, so the column was invisible to every caller. */
  currency: string;
  /**
   * OD-TAX-1 §2 / migration 0188: does `amount` ALREADY include its tax? NOT NULL in the database —
   * the marker exists on every sales invoice, so no invoice total may be rendered bare. Declared
   * here for the same reason `currency` above had to be: `select('*')` has always returned it, and
   * an undeclared column is invisible to every caller and to the compiler alike.
   */
  tax_treatment: string;
  /** Stored tax value used to convert this invoice to a comparable basis (0188). */
  tax_amount: number;
  tax_rate?: number | null;
  /** AC-OCI-081: the invoice project's VAT flag; null/absent = no project, treated as subject to VAT. */
  project_subject_to_vat?: boolean | null;
  /** #1275: the invoice project's default tax article for its receipts (pre-fill only); null/absent = none. */
  project_receipt_withholding_article?: 'pph23' | 'pph4_2' | null;
  tax_base_numerator?: number;
  tax_base_denominator?: number;
  erp_outstanding_amount: number | null;
  /** #2625: the claim's retention still held on this invoice (the 1116 computed read; 0 when none). Owed, not due now. */
  retention_held?: number;
  status: 'Draft' | 'Submitted' | 'Unpaid' | 'Paid' | 'Cancelled';
  erp_docstatus: number | null;
  erp_modified: string | null;
  erp_amended_from: string | null;
  erp_cancelled_at: string | null;
  created_at: string;
  author_user_id: string | null;
  /** #1471: how this invoice's project attribution counts (`contract` draws down the contract value; NOT NULL, default `contract`). */
  billing_kind: BillingKind;
  /**
   * EVERY user who has built this invoice's ERP body — migration 0113's append-only
   * `sales_invoice_authors` set, which is the SoD oracle `submit_sales_invoice` actually enforces.
   * `author_user_id` alone is last-writer-wins: a co-worker's edit moves it, so comparing only the
   * scalar showed an earlier body writer an ENABLED "Submit" that then 403'd (round-6 re-audit NIT 1).
   * Always an array — `[]` for an invoice with no recorded writer (which the RPC refuses outright).
   */
  author_user_ids: string[];
  /** Customer's payment terms in days (from companies.erp_payment_terms_days). */
  erp_payment_terms_days: number | null;
  /** ERP-computed due date from the mirrored SI (when available). */
  erp_due_date: string | null;
  /** #767: the date the client received the invoice; due = this + the customer's terms when set. */
  received_date: string | null;
  /** #784 (DD-NAR-2): true for an invoice raised in PMO while no ERP owned revenue; written only by migration 0275's RPCs. */
  pmo_native?: boolean;
  /** #784 (DD-NAR-9): PMO's own invoice number, minted on approval; null for a Draft and for ERP invoices. */
  pmo_number?: string | null;
  /** #784 (DD-NAR-8): the lines of a PMO invoice as raised. */
  native_lines?: Array<{ item_code: string | null; description: string | null; qty: number; rate: number; amount: number; role?: 'down_payment' | 'down_payment_recovery' }> | null;
  /** #784 (FR-NAR-005): who approved a PMO invoice, and when. */
  approved_by_id?: string | null;
  approved_at?: string | null;
  /** #784 (DD-NAR-17): what a PMO invoice received beyond its gross (0 when not overpaid). */
  overpaid_amount?: number | null;
  /** #784 (DD-NAR-16): the balance carried into the ERP's opening entry when the ERP took revenue over, and when. */
  erp_opening_amount?: number | null;
  erp_opening_at?: string | null;
  /** C8: latest facts read from Odoo's revenue mirror. */
  odoo_state?: string | null;
  odoo_attention?: string | null;
  odoo_sent_total?: number | null;
  odoo_read_at?: string | null;
  /** #1825: the receipt references the last Odoo invoice read-back showed matched against this invoice (`account.payment:<id>`); the awaiting-Odoo flag clears on one of them. */
  odoo_matched_payment_refs?: string[] | null;
  /** DD-EFK-1: PMO-owned tax-invoice reference (never mirrored to ERP). */
  efaktur_number: string | null;
  /** DD-EFK-1: PMO-owned tax-invoice date (never mirrored to ERP). */
  efaktur_date: string | null;
  /** ECA-5 (PD-ECA-11): the ERP invoice that counts for this PMO-raised invoice; set only by accepting a pair. */
  paired_erp_invoice_id?: string | null;
  /** ECA-5: the number of that ERP invoice; read only on the single-invoice fetch. */
  paired_erp_number?: string | null;
}

/** #1415: one LIVE allocation of a PMO receipt to an invoice (a reversed one is not mapped into the row). */
export interface NativeAllocation {
  id: string;
  sales_invoice_id: string;
  amount: number;
  cash_amount: number;
  withheld_amount: number;
  currency: string;
}

export interface IncomingPaymentRow {
  received_amount?: number | null;
  withheld_amount?: number | null;
  withholding_slip_number?: string | null;
  /** #1275: the tax article the client withheld under; null/absent = not stated. */
  withholding_article?: string | null;
  /** S-06: the ERP-authored invoice allocations (null/absent = coverage unknown; [] = none reported). */
  allocation_details?: ReceiptAllocation[] | null;
  /** #1415: a PMO receipt's live allocations (the only authority for what it settles). Absent = not loaded. */
  allocations?: NativeAllocation[];
  id: string;
  org_id: string;
  customer_id: string | null;
  /** #781 (AC-FIN-001): the customer's company NAME, resolved in the same read (never rendered as the opaque `customer_id`). Null when the relation is missing. */
  customer_name: string | null;
  sales_invoice_id: string | null;
  ip_number: string | null;
  reference_number: string | null;
  date: string | null;
  amount: number | null;
  /** FR-L10N-020: the payment's OWN denomination (0187). See SalesInvoiceRow. */
  currency: string;
  status: 'Scheduled' | 'Paid';
  erp_docstatus: number | null;
  erp_modified: string | null;
  erp_amended_from: string | null;
  erp_cancelled_at: string | null;
  created_at: string;
  /** #784 (DD-NAR-2): a receipt recorded in PMO against a PMO invoice. */
  pmo_native?: boolean;
  /** #784 (DD-NAR-9): PMO's own receipt number. */
  pmo_number?: string | null;
  /** #784 (DD-NAR-10): set when a PMO receipt is cancelled. */
  cancelled_at?: string | null;
  /** Latest Odoo receipt command; the invoice stays in an awaiting state until its ERP read advances. */
  push_command_state?: string | null;
  push_command_created_at?: string | null;
  push_command_updated_at?: string | null;
  /** #1825: the receipt's own Odoo reference the outbox recorded at commit (e.g. `account.payment:42`). */
  push_command_external_record_id?: string | null;
  /** #1825: the receipt references the committed command's Odoo read-back recorded (absent for rows finalized before the evidence existed). */
  push_command_matched_payment_refs?: string[] | null;
}

export type SalesInvoiceStatus = SalesInvoiceRow['status'];
export type IncomingPaymentStatus = IncomingPaymentRow['status'];

interface PostgrestErrorLike {
  message: string;
  code?: string;
  details?: string | null;
}

function throwWrite(error: PostgrestErrorLike): never {
  throw toAppError(error);
}

/**
 * PostgREST refuses to return more than `max_rows` (1000, `supabase/config.toml`) rows in ONE
 * response — and signals nothing when it truncates. Any read that must see a WHOLE table
 * (the revenue rollup, and the money lists whose client-side search indexes them) therefore
 * pages explicitly, via the shared `fetchAllPages` seam (`src/lib/pagedRead.ts`) — the ONE
 * definition every scope with this hazard uses, so a fix here can never again be "fixed in one
 * place, alive in another" (Luna audit round 8).
 */

/**
 * List all sales invoices in the caller's org (RLS scopes org).
 * Optional `projectId` filters to a single project.
 * Ordered by invoice_date desc for a stable, scannable list.
 * Includes customer's payment terms (erp_payment_terms_days) for due-date derivation.
 *
 * Money-safety (read-model audit S6): this scans the WHOLE list in `PAGE_SCAN_SIZE` pages. A
 * single unpaged request is silently capped at PostgREST's `max_rows`, so past 1000 invoices the
 * list — and the client-side search that indexes it — saw only the newest 1000 and answered
 * "No invoices match your filters" for an invoice that exists.
 */
/**
 * The invoice projection every SI read shares: the row, the customer's payment terms, and the
 * append-only AUTHOR SET (0113) that the submit SoD is really enforced on — the affordance must
 * consult the same oracle as the RPC, or it offers a "Submit" that 403s (round-6 re-audit NIT 1).
 */
// #2625: `retention_held` is the 1116 computed read (the claim's retention still held on this invoice; 0 when none).
const SALES_INVOICE_SELECT =
  '*, retention_held, companies!sales_invoices_customer_id_fkey(erp_payment_terms_days,name,short_name), sales_invoice_authors(user_id), project:projects!sales_invoices_project_id_fkey(subject_to_vat,receipt_withholding_article)';

/** The 1116 computed read: a numeric (JSON number or text); anything unreadable is no retention, never NaN. */
function retentionHeld(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** One joined SI row → the flat `SalesInvoiceRow` (payment terms + author set + customer name flattened). */
export function toSalesInvoiceRow(row: Record<string, unknown>): SalesInvoiceRow {
  const authors = (row.sales_invoice_authors as Array<{ user_id: string }> | null) ?? [];
  const companies = row.companies as { erp_payment_terms_days: number | null; name: string | null; short_name?: string | null } | null;
  return {
    ...row,
    erp_payment_terms_days: companies?.erp_payment_terms_days ?? null,
    customer_name: companies ? companyDisplayName({ name: companies.name ?? '', short_name: companies.short_name }) : null,
    author_user_ids: authors.map((a) => a.user_id),
    project_subject_to_vat: (row.project as { subject_to_vat: boolean } | null)?.subject_to_vat ?? null,
    project_receipt_withholding_article: ((a: unknown) => (isPphType(a) ? a : null))((row.project as { receipt_withholding_article?: unknown } | null)?.receipt_withholding_article),
    erp_due_date: (row.erp_due_date as string | null | undefined) ?? null,
    received_date: (row.received_date as string | null | undefined) ?? null,
    efaktur_number: (row.efaktur_number as string | null | undefined) ?? null,
    efaktur_date: (row.efaktur_date as string | null | undefined) ?? null,
    retention_held: retentionHeld(row.retention_held),
  } as SalesInvoiceRow;
}

/** Descending with the empty value on top, as Postgres sorts it. PostgREST dates and timestamps compare as text. */
const newestFirst = (a: unknown, b: unknown): number => {
  if (a == null || b == null) return Number(b == null) - Number(a == null);
  return a === b ? 0 : String(a) < String(b) ? 1 : -1;
};

/**
 * #2480: page 1 brings the total, then the other pages are read together, four at most. The pages are ranges of `id`, not of
 * the shown order: an invoice added between two pages would move every later row by one place and double or lose a row.
 * The list order (newest invoice date, newest created, id) is made here, on the whole set.
 */
export async function listSalesInvoices(
  params?: { projectId?: string; status?: SalesInvoiceStatus; unsettled?: boolean; nativeOnly?: boolean; includePaired?: boolean },
): Promise<SalesInvoiceRow[]> {
  type Row = Record<string, unknown> & { id: string };
  const build = (columns: string, withCount = false) => {
    let query = supabase
      .from('sales_invoices')
      // The computed `retention_held` is in no generated type, so the row shape is stated here, as in `getSalesInvoice`.
      .select<string, Row>(columns, withCount ? { count: 'exact' } : undefined);
    if (params?.projectId) query = query.eq('project_id', params.projectId);
    if (params?.status) query = query.eq('status', params.status);
    // The finance figures count drafts and open invoices only; settled history would grow this read forever.
    if (params?.unsettled) query = query.not('status', 'in', '(Paid,Cancelled)');
    if (params?.nativeOnly) query = query.eq('pmo_native', true);
    // ECA-5 (PD-ECA-11): a PMO copy paired to an ERP invoice counts through the ERP invoice only, so it leaves every list
    // that feeds a figure. Only the pairing screen asks for it back.
    if (!params?.includePaired) query = query.is('paired_erp_invoice_id', null);
    return query.order('id', { ascending: true });
  };

  const data = await fetchAllRowsByKeysetRanges<Row>(
    (afterId, limit, upToId, withCount) => {
      let query = build(SALES_INVOICE_SELECT, withCount);
      if (afterId !== null) query = query.gt('id', afterId);
      if (upToId !== null) query = query.lte('id', upToId);
      return query.range(0, limit - 1);
    },
    (offset) => build('id').range(offset, offset),
    undefined, undefined, 4,
  );
  return data
    .sort((a, b) => newestFirst(a.invoice_date, b.invoice_date) || newestFirst(a.created_at, b.created_at) || (a.id < b.id ? -1 : 1))
    .map(toSalesInvoiceRow);
}

/** What the dashboard's overdue tile reads from an open client invoice; nothing else leaves the database. */
export type OverdueInvoiceFact = Pick<SalesInvoiceRow, 'id' | 'status' | 'currency' | 'invoice_date' | 'erp_due_date' | 'received_date' | 'erp_outstanding_amount' | 'erp_payment_terms_days' | 'retention_held'>;

/** Open (Submitted/Unpaid) client invoices as narrow facts: the rows `selectOverdueInvoices` keeps from the full list, without the authors/customer-name joins. */
export async function listOverdueInvoiceFacts(): Promise<OverdueInvoiceFact[]> {
  const rows = await fetchAllPages<Record<string, unknown>>((from, to) =>
    supabase
      .from('sales_invoices')
      .select('id,status,currency,invoice_date,erp_due_date,received_date,erp_outstanding_amount,retention_held,companies!sales_invoices_customer_id_fkey(erp_payment_terms_days)')
      .in('status', [...OPEN_CLIENT_INVOICE_STATUSES])
      .is('paired_erp_invoice_id', null)
      .order('id', { ascending: true })
      .range(from, to) as PromiseLike<PageResult<Record<string, unknown>>>,
  );
  return rows.map((row) => ({
    ...row,
    erp_payment_terms_days: (row.companies as { erp_payment_terms_days: number | null } | null)?.erp_payment_terms_days ?? null,
    erp_due_date: (row.erp_due_date as string | null | undefined) ?? null,
    received_date: (row.received_date as string | null | undefined) ?? null,
    retention_held: retentionHeld(row.retention_held),
  }) as OverdueInvoiceFact);
}

/**
 * Fetch a single sales invoice by id, or null when not found / not readable.
 * RLS scopes the row to the caller's org.
 * Includes customer's payment terms (erp_payment_terms_days) for due-date derivation.
 */
export async function getSalesInvoice(id: string): Promise<SalesInvoiceRow | null> {
  const { data, error } = await supabase
    .from('sales_invoices')
    // `retention_held` is a PostgREST computed field (migration 1116), so no generated row type carries it; this read
    // states the row shape at the boundary, the same way every other SI read in this file does.
    .select<string, Record<string, unknown>>(SALES_INVOICE_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) throwWrite(error);
  if (!data) return null;
  const row = toSalesInvoiceRow(data as Record<string, unknown>);
  if (!row.paired_erp_invoice_id) return row;
  const states = await erpInvoiceStates([row.paired_erp_invoice_id]);
  return { ...row, paired_erp_number: states.get(row.paired_erp_invoice_id)?.si_number ?? null };
}

/**
 * The incoming-payment projection every IP read shares, embedding the customer's company NAME in
 * the SAME read (AC-FIN-001). The join is explicit-FK qualified (`incoming_payments_customer_id_fkey`)
 * exactly like `projects.ts` — PostgREST embeds break when the target gains a second FK to the same
 * row, and the inline `references public.companies(id)` in migration 0123 yields that default name.
 */
const INCOMING_PAYMENT_SELECT =
  '*, customer:companies!incoming_payments_customer_id_fkey(name), allocations:incoming_payment_allocations(id,sales_invoice_id,amount,cash_amount,withheld_amount,currency,reversed_at)';

/** One joined IP row → the flat `IncomingPaymentRow` (customer name flattened; only LIVE allocations kept, #1415). */
function toIncomingPaymentRow(row: Record<string, unknown>): IncomingPaymentRow {
  const customer = row.customer as { name: string | null } | null;
  const embedded = (row.allocations as Array<NativeAllocation & { reversed_at: string | null }> | null | undefined) ?? [];
  return {
    ...row,
    customer_name: customer?.name ?? null,
    allocations: embedded.filter((a) => !a.reversed_at).map(({ reversed_at: _reversed, ...live }) => live),
  } as IncomingPaymentRow;
}

const RECEIPT_PUSH_STATES = ['pending', 'committing', 'committed', 'quarantined', 'held', 'confirmed'] as const;

/** Reads only the caller's RLS-visible Odoo receipt commands. Errors fail closed so the UI cannot
 *  claim an invoice is current when the command state could not be read. */
async function receiptPushCommands(paymentIds: string[]): Promise<Map<string, {
  state: string; createdAt: string; updatedAt: string; externalRecordId: string | null; matchedPaymentRefs: string[] | null;
}>> {
  const commands = new Map<string, {
    state: string; createdAt: string; updatedAt: string; externalRecordId: string | null; matchedPaymentRefs: string[] | null;
  }>();
  // Bound PostgREST URL size even when the incoming-payment list spans many pages. The groups hold different ids, so they
  // read together: the result is the same as reading them one after another.
  const groups: string[][] = [];
  // 100 ids make an address of about 4,000 characters; 196 ids (8,241 characters) were refused by the gateway.
  for (let i = 0; i < paymentIds.length; i += 100) groups.push(paymentIds.slice(i, i + 100));
  await Promise.all(groups.map(async (ids) => {
    for (let from = 0; ; from += 500) {
      const { data, error } = await supabase
        .from('external_command_outbox')
        .select('pmo_record_id, state, created_at, updated_at, external_record_id, canonical')
        .eq('domain', 'revenue')
        .eq('external_tier', 'odoo')
        .in('pmo_record_id', ids)
        .in('state', RECEIPT_PUSH_STATES)
        .order('updated_at', { ascending: true })
        .range(from, from + 499);
      if (error) throwWrite(error);
      const rows = (data ?? []) as Array<{ pmo_record_id: string; state: string; created_at: string; updated_at: string; external_record_id: string | null; canonical: unknown }>;
      for (const row of rows) {
        const previous = commands.get(row.pmo_record_id);
        if (!previous || Date.parse(row.updated_at) > Date.parse(previous.updatedAt)) {
          // #1825: the read-back evidence lives on the committed canonical. Only an array of reference strings
          // counts — anything else (including a bare string) is not evidence and maps to null.
          const canonicalRefs = (row.canonical as { odoo_matched_payment_refs?: unknown } | null)?.odoo_matched_payment_refs;
          const matchedPaymentRefs = Array.isArray(canonicalRefs) && canonicalRefs.every((ref) => typeof ref === 'string') && canonicalRefs.length > 0
            ? (canonicalRefs as string[])
            : null;
          commands.set(row.pmo_record_id, {
            state: row.state, createdAt: row.created_at, updatedAt: row.updated_at,
            externalRecordId: row.external_record_id ?? null, matchedPaymentRefs,
          });
        }
      }
      if (rows.length < 500) break;
    }
  }));
  return commands;
}

async function withReceiptPushCommands(rows: IncomingPaymentRow[]): Promise<IncomingPaymentRow[]> {
  const ids = rows.map((row) => row.id).filter(Boolean);
  if (ids.length === 0 || !rows.some((row) => row.status === 'Scheduled' || row.status === 'Paid')) return rows;
  const commands = await receiptPushCommands(ids);
  return rows.map((row) => {
    const command = commands.get(row.id);
    return command
      ? {
          ...row,
          push_command_state: command.state,
          push_command_created_at: command.createdAt,
          push_command_updated_at: command.updatedAt,
          push_command_external_record_id: command.externalRecordId,
          push_command_matched_payment_refs: command.matchedPaymentRefs,
        }
      : row;
  });
}

/**
 * List all incoming payments in the caller's org (RLS scopes org).
 * Optional `customerId` filters to one customer. `salesInvoiceId` narrows to receipts attached to that
 * invoice either by the native FK or by an ERP-reported JSON allocation, before paging.
 * Ordered by date desc then created_at desc, with an `id` tiebreaker so the scan is stable.
 *
 * Same money-safety contract as `listSalesInvoices` (audit S6): callers get the WHOLE list via
 * successive pages, never a silently-capped first 1000.
 */
export async function listIncomingPayments(
  params?: { customerId?: string; salesInvoiceId?: string },
): Promise<IncomingPaymentRow[]> {
  // #1415: a PMO receipt settles an invoice through its LIVE ALLOCATIONS, never through its own sales_invoice_id (only where it was
  // recorded from). So the receipts for one invoice are: the ERP receipts that name it (the FK, or the ERP's own allocation list)
  // plus every receipt holding a live allocation on it. The allocation read is its own request: PostgREST cannot put an
  // embedded-table filter inside `or()`.
  let allocatedReceiptIds: string[] = [];
  if (params?.salesInvoiceId) {
    const invoiceId = params.salesInvoiceId;
    const allocations = await fetchAllPages<{ incoming_payment_id: string }>((from, to) =>
      supabase
        .from('incoming_payment_allocations')
        .select('incoming_payment_id')
        .eq('sales_invoice_id', invoiceId)
        .is('reversed_at', null)
        .order('id', { ascending: true })
        .range(from, to),
    );
    allocatedReceiptIds = [...new Set(allocations.map((a) => a.incoming_payment_id))];
  }
  const build = (from: number, to: number) => {
    let query = supabase.from('incoming_payments').select(INCOMING_PAYMENT_SELECT);
    if (params?.customerId) query = query.eq('customer_id', params.customerId);
    if (params?.salesInvoiceId) {
      const invoiceId = params.salesInvoiceId;
      const clauses = [
        `and(sales_invoice_id.eq.${invoiceId},pmo_native.eq.false)`,
        `allocation_details.cs.[{"invoice_id":"${invoiceId}"}]`,
        ...(allocatedReceiptIds.length ? [`id.in.(${allocatedReceiptIds.join(',')})`] : []),
      ];
      query = query.or(clauses.join(','))
        .neq('status', 'Scheduled')
        .is('erp_cancelled_at', null)
        .is('cancelled_at', null);
    }
    return query
      .order('date', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);
  };

  const data = await fetchAllPages<Record<string, unknown>>((from, to) =>
    build(from, to),
  );
  return withReceiptPushCommands(data.map(toIncomingPaymentRow));
}

/** Billed work in the requested six-month window, under the caller's RLS. */
export type MonthlyInvoiceFact = { id: string; invoice_date: string; currency: string | null; net: number | null; recovery: number | null };
export async function listMonthlyInvoiceFacts(from: string, toExclusive: string): Promise<MonthlyInvoiceFact[]> {
  return fetchAllRowsByKeyset<MonthlyInvoiceFact>((afterId, limit) => {
    let query = supabase.from('sales_invoice_work_billed')
      .select('id,invoice_date,currency,net,recovery')
      .in('status', ['Submitted', 'Unpaid', 'Paid'])
      .eq('is_down_payment', false)
      .gte('invoice_date', from).lt('invoice_date', toExclusive)
      .order('id', { ascending: true });
    if (afterId !== null) query = query.gt('id', afterId);
    return query.limit(limit) as PromiseLike<PageResult<MonthlyInvoiceFact>>;
  });
}

/** What the dashboard's collected figure reads from a received payment. */
/** Paid receipts per currency and month: one fact per month's known sum (`amount`, exact decimal text) and one with a null
 *  amount when any receipt of that month had none. A month of null is the receipts with no date. */
export type PaidPaymentFact = Pick<IncomingPaymentRow, 'status' | 'date' | 'currency'> & { amount: number | string | null };

/** #3046: Paid receipts summed by the server per currency and month (2815), not every Paid receipt ever recorded.
 *  The facts carry the same sums and the same unknowns the receipt rows did, so every selector reads them unchanged. */
export async function listPaidPaymentFacts(): Promise<PaidPaymentFact[]> {
  const { data, error } = await supabase.rpc('get_paid_receipt_months');
  if (error) throwWrite(error);
  return paidFactsFromMonths(data ?? []);
}

export function paidFactsFromMonths(rows: ReadonlyArray<{ currency: string; month: string | null; total: string | null; receipt_count: number; unknown_count: number }>): PaidPaymentFact[] {
  return rows.flatMap((row) => {
    const date = row.month ? `${row.month}-01` : null;
    const facts: PaidPaymentFact[] = [];
    if (row.receipt_count > row.unknown_count) facts.push({ status: 'Paid', date, amount: row.total, currency: row.currency });
    if (row.unknown_count > 0) facts.push({ status: 'Paid', date, amount: null, currency: row.currency });
    return facts;
  });
}

/** Whether the org holds ANY client invoice, whatever its status — the dashboard's empty-state evidence
 *  the open-status facts read cannot give (an org with only a drafted invoice is not an inactive org).
 *  One narrow column, one row; RLS scopes org exactly like every other revenue read here. */
export async function hasAnySalesInvoice(): Promise<boolean> {
  const { data, error } = await supabase.from('sales_invoices').select('id').limit(1);
  if (error) throwWrite(error);
  return (data?.length ?? 0) > 0;
}

/** Whether the org holds ANY incoming payment, whatever its status — the Scheduled-only counterpart of `hasAnySalesInvoice`. */
export async function hasAnyIncomingPayment(): Promise<boolean> {
  const { data, error } = await supabase.from('incoming_payments').select('id').limit(1);
  if (error) throwWrite(error);
  return (data?.length ?? 0) > 0;
}

/**
 * Fetch a single incoming payment by id, or null when not found / not readable.
 * RLS scopes the row to the caller's org.
 */
export async function getIncomingPayment(id: string): Promise<IncomingPaymentRow | null> {
  const { data, error } = await supabase
    .from('incoming_payments')
    .select(INCOMING_PAYMENT_SELECT)
    .eq('id', id)
    .maybeSingle();
  if (error) throwWrite(error);
  if (!data) return null;
  const row = toIncomingPaymentRow(data as Record<string, unknown>);
  return (await withReceiptPushCommands([row]))[0];
}

/**
 * Submit a Sales Invoice through the SoD-gated RPC.
 * Enforces approver ≠ author (42501 on self-approval) BEFORE any ERP dispatch.
 * Throws AppError with code '42501' if SoD check fails.
 */
export async function submitSalesInvoiceSod(siId: string): Promise<void> {
  const { error } = await supabase.rpc('submit_sales_invoice', { p_si_id: siId });
  // #784: keyed on the refusal's machine-readable detail (e.g. `pmo-native`, `sod-self-approval`) when it carries one.
  if (error) throw toAppError({ message: error.message, code: revenueRefusalCode(error), details: error.details });
}

/**
 * #767 (AC-DUE-001): record (or clear, with null) the date the client received the invoice.
 * Admin/Finance, draft or submitted — enforced by the SECURITY DEFINER RPC, not the UI.
 */
export async function setSalesInvoiceProject(siId: string, projectId: string, billingKind?: BillingKind): Promise<void> {
  const { error } = await supabase.rpc('assign_sales_invoice_project', {
    p_si_id: siId,
    p_project_id: projectId,
    ...(billingKind ? { p_billing_kind: billingKind } : {}),
  });
  if (error) throwWrite(error);
}

/** #1471 FR-004: PMO-only billing-kind correction of an already-linked invoice (Admin/Finance, RPC-enforced). */
export async function setSalesInvoiceBillingKind(siId: string, billingKind: BillingKind): Promise<void> {
  const { error } = await supabase.rpc('set_sales_invoice_billing_kind', { p_si_id: siId, p_billing_kind: billingKind });
  if (error) throwWrite(error);
}

export async function getOrgReadsErpLedger(): Promise<boolean> {
  const { data, error } = await supabase.rpc('org_reads_erp_ledger');
  if (error) throwWrite(error);
  if (typeof data !== 'boolean') {
    throw new AppError('Ledger basis reading unavailable', 'invalid-ledger-basis');
  }
  return data;
}

/** Validates a `get_project_finances` payload; shared by the per-endpoint read and the Overview read-model. */
export function parseProjectFinances(data: unknown, projectId: string): ProjectFinances {
  if (!isProjectFinances(data) || data.project_id !== projectId) {
    throw new AppError('Project finance reading unavailable', 'invalid-project-finances');
  }
  // The legacy guard intentionally excludes cash_received; read that additive unknown only after it succeeds.
  const payload = data as Omit<ProjectFinances, 'cash_received' | 'contract_excess'> & { cash_received?: unknown; contract_excess?: unknown };
  return {
    ...payload,
    cash_received: parseProjectReceiptCash(payload.cash_received),
    contract_excess: parseContractExcess(payload.contract_excess, payload.remaining_to_invoice),
  };
}

export async function getProjectFinances(projectId: string): Promise<ProjectFinances> {
  const { data, error } = await supabase.rpc('get_project_finances', { p_project_id: projectId });
  if (error) throwWrite(error);
  return parseProjectFinances(data, projectId);
}

export async function setSalesInvoiceReceivedDate(siId: string, receivedDate: string | null): Promise<void> {
  const { error } = await supabase.rpc('set_sales_invoice_received_date', {
    p_si_id: siId,
    p_received_date: receivedDate as string,
  });
  if (error) throwWrite(error);
}

/** DD-EFK-1: set PMO-owned e-Faktur facts directly; never dispatches an ERP command. */
export async function setSalesInvoiceEfaktur(
  siId: string,
  efakturNumber: string | null,
  efakturDate: string | null,
): Promise<void> {
  // `as string`: NULL is intended (it clears the fact); generated RPC arg types are always non-null.
  const { error } = await supabase.rpc('set_sales_invoice_efaktur', {
    p_si_id: siId,
    p_efaktur_number: efakturNumber as string,
    p_efaktur_date: efakturDate as string,
  });
  if (error) throwWrite(error);
}

/**
 * Revenue rollup per project — SUM(amount) grouped by project_id.
 * Returns an 'Unassigned' bucket for rows where project_id IS NULL (when
 * process_gates.require_project_on_si is OFF).
 * This is a read-model aggregate; it never writes.
 *
 * Money-safety (audit SHOULD-FIX 3): the invoice scan is PAGED. An unpaged `select()` is silently
 * capped at PostgREST's `max_rows` (1000), so past 1000 in-scope invoices `total_amount`,
 * `open_ar` and `invoice_count` were all understated on every revenue view — with no error and no
 * truncation signal — and the understatement grew with the org. Paging keeps the figures exact.
 *
 * Draft exclusion (audit SHOULD-FIX 4, owner ruling 2026-07-20): revenue counts only invoices an
 * approver has SUBMITTED. P3a creates every SI as an ERP DRAFT (OD-SAR-DRAFT-SUBMIT) so the
 * SoD-gated submit is the real commitment — a draft has not hit the GL, and ADR-0048 makes the
 * ledger the oracle. So the scan is a POSITIVE allow-list of the submitted states
 * (`Submitted`/`Unpaid`/`Paid`), not merely "not Cancelled"; a Draft never inflates project revenue,
 * and any status added later is excluded until deliberately admitted here.
 */
export interface RevenueByProjectRow {
  project_id: string | null;
  project_name: string | null;
  /** Display alias for the screen only; `project_name` stays contractual for exports. */
  project_short_name?: string | null;
  /** The invoices' own currency — totals are per (project, currency), never converted (#831). */
  currency: string;
  /** NET of tax, from the shared `sales_invoice_work_billed` view (the management pack's definition). */
  total_amount: number;
  open_ar: number;
  /** Count of submitted invoices whose ERP outstanding balance is unknown (#1475). */
  open_ar_unknown_count: number;
  invoice_count: number;
}

type RevenueAgg = { currency: string; total_amount: number; open_ar: number; open_ar_unknown_count: number; invoice_count: number };

/**
 * #831: Total Revenue is billed WORK, net of tax, read from the one shared definition the management
 * pack uses (`sales_invoice_work_billed`, DD-PBL-9): a down-payment invoice is an advance, not work
 * (excluded), and a claim invoice counts at net plus the recovery its negative line removed. Totals are
 * grouped per (project, currency) and never converted. Open AR stays the invoices' outstanding amount
 * (what is owed, tax included), read from `sales_invoices` and grouped the same way; that scan covers EVERY
 * submitted invoice, so it also owns `invoice_count` (the work view feeds only the revenue total).
 */
export async function getRevenueByProject(): Promise<RevenueByProjectRow[]> {
  const agg = new Map<string, RevenueAgg & { project_id: string | null }>();
  const bucket = (projectId: string | null, currency: string) => {
    const key = `${projectId ?? '__unassigned__'}|${currency}`;
    let entry = agg.get(key);
    if (!entry) {
      entry = { project_id: projectId, currency, total_amount: 0, open_ar: 0, open_ar_unknown_count: 0, invoice_count: 0 };
      agg.set(key, entry);
    }
    return entry;
  };
  // NIT 2 (round-6 re-audit) / audit round 8: KEYSET, not OFFSET — the shared money-sum loop
  // (`src/lib/pagedRead.ts`). The cursor names the row to RESUME AFTER, so a concurrent insert can
  // neither duplicate nor skip an already-scanned invoice. S1: a total ORDER BY id makes it repeatable.
  type WorkRow = { id: string; project_id: string | null; currency: string | null; net: number | null; recovery: number | null };
  // The two scans are independent: start them together, then fold each in the same order as before.
  const workScan = fetchAllRowsByKeyset<WorkRow>((afterId, limit) => {
    let query = supabase
      .from('sales_invoice_work_billed')
      .select('id, project_id, currency, net, recovery')
      .in('status', REVENUE_STATUSES)
      .eq('is_down_payment', false)
      .order('id', { ascending: true });
    if (afterId !== null) query = query.gt('id', afterId);
    return query.limit(limit) as PromiseLike<PageResult<WorkRow>>;
  });

  type ArRow = { id: string; project_id: string | null; currency: string | null; erp_outstanding_amount: number | null };
  const arScan = fetchAllRowsByKeyset<ArRow>((afterId, limit) => {
    let query = supabase
      .from('sales_invoices')
      .select('id, project_id, currency, erp_outstanding_amount')
      .in('status', REVENUE_STATUSES)
      .is('paired_erp_invoice_id', null)   // ECA-5: the paired PMO copy's receivable is its ERP invoice's
      .order('id', { ascending: true });
    if (afterId !== null) query = query.gt('id', afterId);
    return query.limit(limit);
  });
  const [work, ar] = await Promise.all([workScan, arScan]);
  for (const row of work) {
    if (row.net === null || row.net === undefined) continue;
    const entry = bucket(row.project_id, row.currency ?? '');
    entry.total_amount += Number(row.net) + Number(row.recovery ?? 0);
  }

  for (const row of ar) {
    // Every submitted invoice counts (down payments and all) so the count matches the Sales Invoices list.
    const entry = bucket(row.project_id, row.currency ?? '');
    const outstanding = row.erp_outstanding_amount;
    if (outstanding != null && Number.isFinite(Number(outstanding))) {
      entry.open_ar += Number(outstanding);
    } else {
      entry.open_ar_unknown_count += 1;
    }
    entry.invoice_count += 1;
  }

  // Resolve project names for non-null project_ids
  const projectIds = Array.from(new Set(Array.from(agg.values()).map((v) => v.project_id).filter((id): id is string => id !== null)));
  let projectNames = new Map<string, string>();
  let projectShortNames = new Map<string, string | null>();
  if (projectIds.length > 0) {
    const { data: projects } = await supabase
      .from('projects')
      .select('id, name, short_name')
      .in('id', projectIds);
    if (projects) {
      projectNames = new Map(projects.map((p: { id: string; name: string }) => [p.id, p.name]));
      projectShortNames = new Map(projects.map((p: { id: string; short_name?: string | null }) => [p.id, p.short_name?.trim() || null]));
    }
  }

  return Array.from(agg.values()).map((v) => ({
    project_id: v.project_id,
    project_name: v.project_id ? (projectNames.get(v.project_id) ?? null) : null,
    ...(v.project_id && projectShortNames.get(v.project_id) ? { project_short_name: projectShortNames.get(v.project_id) } : {}),
    currency: v.currency,
    total_amount: v.total_amount,
    open_ar: v.open_ar,
    open_ar_unknown_count: v.open_ar_unknown_count,
    invoice_count: v.invoice_count,
  }));
}

// ── ECA-5: pair PMO-raised invoices with the same invoices in the ERP (AC-ECA-030) ─────────────────────────────────

export interface InvoicePairProposal {
  pmoInvoiceId: string;
  erpInvoiceId: string;
  /** More than one candidate on either side: listed for a person to decide, never accepted in bulk. */
  ambiguous: boolean;
  pmoNumber: string | null;
  erpNumber: string | null;
  customerName: string | null;
  amount: number;
  currency: string;
  invoiceDate: string | null;
}

export type UnpairedReason = 'no-match' | 'ambiguous' | 'has-receipt' | 'project-differs';

export interface UnpairedNativeInvoice {
  invoiceId: string;
  pmoNumber: string | null;
  customerName: string | null;
  invoiceDate: string | null;
  amount: number;
  currency: string;
  reason: UnpairedReason;
}

export interface AcceptedInvoicePair {
  pmoInvoiceId: string;
  pmoNumber: string | null;
  amount: number;
  currency: string;
  pairedAt: string;
  erpInvoiceId: string;
  erpLifecycle: { docstatus: number | null; cancelledAt: string | null } | null;
  erpNumber: string | null;
  /** The ERP invoice this PMO copy is paired with was cancelled in the ERP (#1696). */
  erpCancelled: boolean | null;
  /** Always null until the source identity can be verified. */
  erpReplacedBy: string | null;
  /** A separate lifecycle lookup failed; pair identities came from the fresh accepted read. */
  lifecycleReadFailed?: boolean;
}

/** Read in stable pages: PostgREST caps one response at 1,000 rows, and an org can hold more. */
export async function proposeInvoicePairs(): Promise<InvoicePairProposal[]> {
  type Row = { pmo_invoice_id: string; erp_invoice_id: string; ambiguous: boolean; pmo_number: string | null; erp_number: string | null;
    customer_name: string | null; amount: number; currency: string; invoice_date: string | null };
  const data = await fetchAllPages<Row>((from, to) =>
    supabase.rpc('propose_invoice_pairs')
      .order('invoice_date').order('pmo_number').order('erp_number').order('pmo_invoice_id').order('erp_invoice_id')
      .range(from, to),
  );
  return data.map((r) => ({
    pmoInvoiceId: r.pmo_invoice_id, erpInvoiceId: r.erp_invoice_id, ambiguous: r.ambiguous,
    pmoNumber: r.pmo_number, erpNumber: r.erp_number, customerName: r.customer_name,
    amount: Number(r.amount), currency: r.currency, invoiceDate: r.invoice_date,
  }));
}

type ErpLifecycle = { si_number: string | null; erp_docstatus: number | null; erp_cancelled_at: string | null };
/** Either lifecycle signal marks an ERP invoice as cancelled. */
const erpIsCancelled = (r: Pick<ErpLifecycle, 'erp_docstatus' | 'erp_cancelled_at'>) =>
  r.erp_docstatus === 2 || r.erp_cancelled_at != null;

/**
 * The ERP invoices behind a set of paired PMO copies: number and lifecycle. Two reads, not an embed: PostgREST cannot
 * resolve the self-referencing paired_erp_invoice_id relationship (a hint by constraint name finds nothing, one by column
 * name walks the wrong direction). RLS scopes the rows to the caller's org.
 */
async function erpInvoiceStates(ids: string[]): Promise<Map<string, ErpLifecycle>> {
  const states = new Map<string, ErpLifecycle>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('sales_invoices')
      .select('id, si_number, erp_docstatus, erp_cancelled_at').in('id', ids.slice(i, i + 100));
    if (error) throwWrite(error);
    for (const r of (data ?? []) as Array<ErpLifecycle & { id: string }>) states.set(r.id, r);
  }
  return states;
}



/** Accepts the given pairs in one transaction; the server re-checks every pair. Returns how many were applied. */
export async function acceptInvoicePairs(pairs: Array<{ pmoInvoiceId: string; erpInvoiceId: string }>): Promise<number> {
  if (pairs.length === 0) return 0;
  const { data, error } = await supabase.rpc('accept_invoice_pairs', {
    p_pairs: pairs.map((p) => ({ pmo: p.pmoInvoiceId, erp: p.erpInvoiceId })),
  });
  if (error) throwWrite(error);
  return Number(data ?? 0);
}

/** Undoes one accepted pair: the PMO copy counts again and the ERP copy loses what the accept filled. Admin/Finance, RPC-enforced. */
export async function unpairInvoice(pmoInvoiceId: string): Promise<void> {
  const { error } = await supabase.rpc('unpair_invoice', { p_pmo_id: pmoInvoiceId });
  if (error) throwWrite(error);
}

export async function compareAndUnpairInvoice(pair: {
  pmoInvoiceId: string; erpInvoiceId: string; pairedAt: string;
  erpLifecycle: { docstatus: number | null; cancelledAt: string | null };
}): Promise<void> {
  const { error } = await supabase.rpc('compare_and_unpair_invoice', {
    p_pmo_id: pair.pmoInvoiceId, p_expected_erp_id: pair.erpInvoiceId,
    p_expected_paired_at: pair.pairedAt, p_expected_docstatus: nullableArg(pair.erpLifecycle.docstatus),
    p_expected_cancelled_at: nullableArg(pair.erpLifecycle.cancelledAt),
  });
  if (error) throwWrite(error);
}

export async function listUnpairedNativeInvoices(): Promise<UnpairedNativeInvoice[]> {
  type Row = { invoice_id: string; pmo_number: string | null; customer_name: string | null; invoice_date: string | null;
    amount: number; currency: string; reason: string };
  const data = await fetchAllPages<Row>((from, to) =>
    supabase.rpc('list_unpaired_native_invoices')
      .order('invoice_date').order('pmo_number').order('invoice_id')
      .range(from, to),
  );
  return data.map((r) => ({
    invoiceId: r.invoice_id, pmoNumber: r.pmo_number, customerName: r.customer_name, invoiceDate: r.invoice_date,
    amount: Number(r.amount), currency: r.currency, reason: r.reason as UnpairedReason,
  }));
}

/** PMO invoices paired with an ERP invoice, newest first, with whether that ERP invoice was since cancelled (#1696). */
export async function listAcceptedInvoicePairs(): Promise<AcceptedInvoicePair[]> {
  type Row = { id: string; pmo_number: string | null; amount: number | null; currency: string; paired_at: string; paired_erp_invoice_id: string };
  const rows = await fetchAllPages<Row>((from, to) =>
    supabase
      .from('sales_invoices')
      .select('id, pmo_number, amount, currency, paired_at, paired_erp_invoice_id')
      .not('paired_erp_invoice_id', 'is', null)
      .order('paired_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to) as PromiseLike<PageResult<Row>>,
  );
  let states = new Map<string, ErpLifecycle>();
  let lifecycleReadFailed = false;
  try {
    states = await erpInvoiceStates([...new Set(rows.map((r) => r.paired_erp_invoice_id))]);
  } catch {
    lifecycleReadFailed = true;
  }
  return rows.map((r) => {
    const erp = states.get(r.paired_erp_invoice_id);
    const cancelled = !erp ? null : erpIsCancelled(erp) ? true : erp.erp_docstatus === 1 ? false : null;
    return {
      pmoInvoiceId: r.id, pmoNumber: r.pmo_number, amount: Number(r.amount ?? 0), currency: r.currency,
      pairedAt: r.paired_at, erpInvoiceId: r.paired_erp_invoice_id,
      erpLifecycle: erp ? { docstatus: erp.erp_docstatus, cancelledAt: erp.erp_cancelled_at } : null, erpNumber: erp?.si_number ?? null, erpCancelled: cancelled,
      // The mirror does not carry enough source identity to verify an amendment.
      erpReplacedBy: null,
      ...(lifecycleReadFailed || !erp ? { lifecycleReadFailed: true } : {}),
    };
  });
}

/**
 * procurementLedger.ts — pure view-model over the already-loaded ProcurementDetail bundle.
 *
 * `buildLedgerRows(detail)` unions all 7 record collections (PR / RFQ / Quote / PO / GR /
 * Invoice / Payment) into one chronological list of LedgerRow[], newest-first. No fetch,
 * no N+1 (NFR-PR-PERF-002). Empty record types contribute no row (the de-dup contract,
 * AC-PR-LEDGER-004). Multiple records per phase each produce their own row
 * (AC-PR-LEDGER-005).
 *
 * Business-date extraction:
 *   - purchase_requests / rfqs / purchase_orders / payments → `.date`
 *   - receipts → `.receipt_date`
 *   - invoices → `.invoice_date`
 *   - quotations → `.received_date`
 *   All fall back to `.created_at` when the business date is null.
 *
 * `financial` flag (AC-PR-LEDGER-007):
 *   true  = PR, Quote, PO, Invoice, Payment (carry a monetary commitment)
 *   false = RFQ, GR (process milestones without a direct financial value)
 *
 * `statusVariant` is derived from the record's status string via `workflowVariant` —
 * the single-source status registry (CW-2, DESIGN.md).
 */

import { itemsNetTotal } from '@/src/lib/itemsNet';
import { billPaymentView } from '@/src/lib/adapterSeam/odoo/purchase/status';
import type { ProcurementDetail } from './procurementLifecycle';
import type { StatusVariant } from '@/src/components/blocks/StatusPill';
import { workflowVariant } from '@/src/lib/status/statusVariants';
import type { ProcurementFileRow } from './procurementFiles';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type RecordType = 'PR' | 'RFQ' | 'Quote' | 'PO' | 'GR' | 'Invoice' | 'Payment';

/** What the viewer needs to open the first attached file: its row id and, for a SharePoint-backed file, the reference. */
export interface LedgerFileRef {
  id: string;
  source: 'upload' | 'onedrive' | null;
  ms_web_url: string | null;
  ms_item_name: string | null;
}

export interface LedgerRow {
  /** Unique ID for this row — `<type>-<recordId>` to avoid cross-type collisions. */
  id: string;
  /** Business date string (ISO 8601 date or datetime). Used for sort + display. */
  date: string;
  /** Record type label. */
  type: RecordType;
  /** System-minted number (e.g. "PO-2026-0077"). Null if not yet minted. */
  systemNumber: string | null;
  /** Human-set external reference (e.g. "PO/MER/0077"). Null when absent. */
  externalRef: string | null;
  /**
   * #769 AC-EXT-001/002: the parent group's own number for this PR / PO / vendor invoice
   * (the `external_ref` COLUMN, shown in the "Group ref" column). ⚠ NOT `externalRef` above — that
   * field has always carried the record's own `reference_number` ("External ref" column); renaming it
   * would rewrite ~30 existing assertions, so the two stay distinct by this comment.
   * Absent for record types that carry none.
   */
  groupRef?: string | null;
  /** Numeric amount (optional — RFQ and GR typically null). */
  amount: number | null;
  /**
   * A receipt stores no amount of its own. Where its value can be read from the order lines (one receipt, received in full)
   * this carries it, so the receipt shows its value and says where it came from. Never added into any total.
   */
  valueFromLines?: number;
  /** A receipt whose value cannot be read from the order lines (a partial receipt, several receipts, or lines with no price). */
  valueUnknown?: boolean;
  /**
   * OD-TAX-1 §2 — the basis `amount` is stated on, for the record types that STORE one.
   *
   * ⚑ Only `Invoice` carries it (`procurement_invoices.tax_treatment`, 0196, NOT NULL). Every other
   * ledger type is `null` here because its table has no such column — and `null` therefore means
   * "this record states no basis", never "assume the org default". The label renders nothing for it,
   * which is the honest reading: a PR or PO amount whose basis nobody recorded must not be shown
   * wearing one.
   */
  taxTreatment: string | null;
  taxBaseUnknown?: boolean;
  /** DD-EFK-1: supplier e-Faktur values exist only on vendor-invoice rows. */
  efakturNumber?: string | null;
  efakturDate?: string | null;
  /**
   * Vendor-invoice rows only: true when the mirrored bill is cancelled (docstatus 2 or a cancel stamp),
   * which locks the e-Faktur edit affordance. Absent on every other record type.
   */
  efakturLocked?: boolean;
  /**
   * #1671 — vendor-invoice rows only: true for a live, PMO-native bill (no ERP number, docstatus or cancel stamp) tied
   * to the PO of a subcontract purchase, i.e. one `void_subcontract_bill` may accept. UX only: the RPC decides.
   */
  voidable?: boolean;
  /** #1671 — vendor-invoice rows only: the void facts of a voided bill (when, why, who); null on a live bill. */
  voided?: { at: string; reason: string; byName: string | null } | null;
  /** #1671 — vendor-invoice rows only: the purchase order the bill was captured against (a purchase may have several). */
  poId?: string | null;
  /**
   * Payment rows only: the supplier bill this payment was recorded against, from the stored `payments.invoice_id` and nothing else (never inferred from an amount).
   * `named` = the bill is one of this purchase's bills the viewer may read, `label` is its VI number and supplier reference; `none` = the payment carries no bill link (an older payment);
   * `unavailable` = a link is stored but its bill cannot be shown here.
   */
  paidBill?: { kind: 'named'; label: string } | { kind: 'none' } | { kind: 'unavailable' };
  taxRate?: number | null;
  taxBaseNumerator?: number;
  taxBaseDenominator?: number;
  /** #876 (DD-VWH-6) — vendor invoice only: VAT on the bill (`tax_amount`) and the tax withheld (`withheld_amount`).
   *  `withheld_amount` is NOT NULL (0266), so every Invoice row carries both (0 = nothing withheld; the breakdown renders
   *  only when non-zero, `withholdingFigures`). Absent on every other ledger type. */
  taxAmount?: number | null;
  withheldAmount?: number | null;
  /** Status label for the StatusPill. */
  status: string;
  /** StatusPill variant derived from status. */
  statusVariant: StatusVariant;
  /**
   * Storage path of the first non-archived file for this record (from the bundle embed).
   * Null when no file is attached. Used for the "Has file" filter and as the lazy-sign target.
   * Populated from embedded *_files arrays in buildLedgerRows; zero per-row network calls.
   */
  fileHref: string | null;
  /**
   * Display title for the first file (title column if set, else basename of file_path).
   * Null when no file is attached.
   */
  fileTitle: string | null;
  /**
   * Count of non-archived files for this record (from the bundle embed).
   * 0 when no files are attached.
   */
  fileCount: number;
  /** The first file row (id + SharePoint reference) so the viewer can address it. Absent when no file. */
  fileRef?: LedgerFileRef;
  /** Complete file list already returned with the purchase, when available. */
  files?: (Pick<ProcurementFileRow, 'id' | 'title' | 'file_path' | 'archived_at'> & Partial<Pick<ProcurementFileRow, 'source' | 'ms_web_url' | 'ms_item_name'>>)[];
  /**
   * true = this record type has a monetary commitment (PR / Quote / PO / Invoice / Payment).
   * false = process milestone without a direct financial value (RFQ / GR).
   * Drives the "Financial" filter chip.
   */
  financial: boolean;
  /** The underlying record's UUID (for keying, file-subsection phase+parentId). */
  recordId: string;
  /**
   * The SOURCE RECORD's own ISO-4217 currency (migration 0187, FR-L10N-020) — never a global
   * constant. GR rows come from `procurement_receipts`, which is NOT a 0187 money table and
   * carries no currency, so they stamp the parent procurement's (their amount is null anyway).
   */
  currency: string;
  /** #1505 P8: what Odoo last said about this record. Absent for a record PMO owns (it renders exactly as before). */
  odoo?: OdooRowFacts;
}

/** The mirror facts of an Odoo-held record (migration 0506). `booked`/`entered` are receipt quantities summed over lines; null = none yet. */
export interface OdooRowFacts {
  erpState: string | null;
  erpAttention: string | null;
  erpReadAt: string | null;
  booked: number | null;
  entered: number | null;
  /** A bill only (FR-OPP-046/054): Paid, payment sent and awaiting Odoo's next read, or unpaid. */
  paymentView?: 'paid' | 'awaiting-odoo' | 'unpaid';
}

interface OdooMirrorColumns {
  erp_state?: string | null; erp_attention?: string | null; erp_read_at?: string | null;
  odoo_booked?: unknown; odoo_entered?: unknown;
}

const sumQuantities = (list: unknown): number | null => {
  if (!Array.isArray(list)) return null;
  return list.reduce<number>((n, l) => n + (Number((l as { quantity?: unknown })?.quantity) || 0), 0);
};

function odooFacts(rec: OdooMirrorColumns): OdooRowFacts | undefined {
  if (rec.erp_state == null && rec.erp_attention == null) return undefined;
  return {
    erpState: rec.erp_state ?? null, erpAttention: rec.erp_attention ?? null, erpReadAt: rec.erp_read_at ?? null,
    booked: sumQuantities(rec.odoo_booked), entered: sumQuantities(rec.odoo_entered),
  };
}

// ---------------------------------------------------------------------------
// Internal builder helpers
// ---------------------------------------------------------------------------

/** The financial record types (carry a direct monetary commitment). */
const FINANCIAL_TYPES = new Set<RecordType>(['PR', 'Quote', 'PO', 'Invoice', 'Payment']);

function isFinancial(type: RecordType): boolean {
  return FINANCIAL_TYPES.has(type);
}

/** Minimal shape of the file rows embedded in the bundle. */
interface EmbeddedFileRow {
  id?: string;
  title?: string | null;
  file_path?: string | null;
  source?: 'upload' | 'onedrive' | null;
  ms_web_url?: string | null;
  ms_item_name?: string | null;
  archived_at?: string | null;
}

/** Extract basename from a storage path — last segment after the final '/'. */
function fileBasename(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] || path;
}

/**
 * Derive file presence (href, title, count) from the embedded file rows.
 * Filters out archived rows (archived_at != null). A SharePoint-backed row has no storage path, so it counts
 * by its browser link and `fileHref` carries that link. Zero network calls.
 */
function filePresence(files: EmbeddedFileRow[] | undefined): {
  fileHref: string | null;
  fileTitle: string | null;
  fileCount: number;
  fileRef?: LedgerFileRef;
} {
  const active = (files ?? []).filter((f) => f.archived_at == null && (f.file_path || (f.source === 'onedrive' && f.ms_web_url)));
  if (active.length === 0) return { fileHref: null, fileTitle: null, fileCount: 0 };
  const first = active[0];
  const href = first.file_path ?? first.ms_web_url!;
  const title = first.title || first.ms_item_name || fileBasename(href);
  const fileRef = first.id
    ? { id: first.id, source: first.source ?? null, ms_web_url: first.ms_web_url ?? null, ms_item_name: first.ms_item_name ?? null }
    : undefined;
  return { fileHref: href, fileTitle: title, fileCount: active.length, ...(fileRef ? { fileRef } : {}) };
}

/** Per-type optional row facts (a PR/PO carries only `groupRef`; a vendor invoice carries its tax basis too). */
interface MakeRowExtra {
  groupRef?: string | null;
  taxTreatment?: string | null;
  efakturNumber?: string | null;
  efakturDate?: string | null;
  efakturLocked?: boolean;
  voidable?: boolean;
  voided?: LedgerRow['voided'];
  poId?: string | null;
  taxRate?: number | null;
  taxBaseNumerator?: number;
  taxBaseDenominator?: number;
  taxBaseUnknown?: boolean;
  taxAmount?: number | null;
  withheldAmount?: number | null;
  valueFromLines?: number;
  valueUnknown?: boolean;
}

function makeRow(
  type: RecordType,
  recordId: string,
  date: string | null,
  createdAt: string,
  systemNumber: string | null,
  externalRef: string | null,
  amount: number | null | undefined,
  status: string,
  currency: string,
  files?: EmbeddedFileRow[],
  extra: MakeRowExtra = {},
): LedgerRow {
  const { groupRef, taxTreatment, taxRate, taxBaseNumerator, taxBaseDenominator, taxBaseUnknown, taxAmount, withheldAmount,
    efakturNumber, efakturDate, efakturLocked, voidable, voided, poId, valueFromLines, valueUnknown } = extra;
  const businessDate = date ?? createdAt;
  const { fileHref, fileTitle, fileCount, fileRef } = filePresence(files);
  return {
    id: `${type}-${recordId}`,
    date: businessDate,
    type,
    systemNumber: systemNumber ?? null,
    externalRef: externalRef ?? null,
    ...(groupRef ? { groupRef } : {}),
    amount: amount ?? null,
    ...(valueFromLines !== undefined ? { valueFromLines } : {}),
    ...(valueUnknown ? { valueUnknown } : {}),
    status,
    statusVariant: workflowVariant(status),
    fileHref,
    fileTitle,
    fileCount,
    ...(fileRef ? { fileRef } : {}),
    ...(files && files.every((file) => file.id) ? { files: files.map((file) => ({
      id: file.id!, title: file.title ?? null, file_path: file.file_path ?? null, archived_at: file.archived_at ?? null,
      source: file.source, ms_web_url: file.ms_web_url, ms_item_name: file.ms_item_name,
    })) } : {}),
    financial: isFinancial(type),
    recordId,
    currency,
    taxTreatment: taxTreatment ?? null,
    efakturNumber: type === 'Invoice' ? (efakturNumber ?? null) : null,
    efakturDate: type === 'Invoice' ? (efakturDate ?? null) : null,
    ...(type === 'Invoice' ? { efakturLocked: efakturLocked ?? false, voidable: voidable ?? false, voided: voided ?? null, poId: poId ?? null } : {}),
    taxRate, taxBaseNumerator, taxBaseDenominator, taxBaseUnknown,
    ...(withheldAmount !== undefined ? { taxAmount: taxAmount ?? null, withheldAmount } : {}),
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Unions all 7 procurement record collections from the already-loaded
 * `ProcurementDetail` bundle into one chronological LedgerRow[], newest-first.
 *
 * Pure function — no side effects, no async. Safe to call in a React render.
 */
export function buildLedgerRows(detail: ProcurementDetail): LedgerRow[] {
  const rows: LedgerRow[] = [];

  // ── 1. Purchase Requests ──────────────────────────────────────────────────
  for (const pr of detail.purchase_requests ?? []) {
    rows.push(
      makeRow(
        'PR',
        pr.id,
        pr.date,
        pr.created_at,
        pr.pr_number,
        pr.reference_number,
        pr.amount,
        pr.status,
        pr.currency,
        (pr as unknown as { files?: EmbeddedFileRow[] }).files,
        { groupRef: pr.external_ref },
      ),
    );
  }

  // ── 2. RFQs ───────────────────────────────────────────────────────────────
  for (const rfq of detail.rfqs ?? []) {
    rows.push(
      makeRow(
        'RFQ',
        rfq.id,
        rfq.date,
        rfq.created_at,
        rfq.rfq_number,
        rfq.reference_number,
        rfq.amount,
        rfq.status,
        rfq.currency,
        (rfq as unknown as { files?: EmbeddedFileRow[] }).files,
      ),
    );
  }

  // ── 3. Quotations — business date = received_date ─────────────────────────
  // Note: procurement_quotations has no `status` column in the DB schema;
  // derive a display status from is_selected.
  for (const vq of detail.quotations ?? []) {
    const vqStatus = vq.is_selected ? 'Selected' : 'Received';
    rows.push(
      makeRow(
        'Quote',
        vq.id,
        vq.received_date,      // business date for quotations
        detail.created_at,     // fallback: the case's created_at (quotations have no created_at)
        vq.vq_number,
        vq.reference ?? null,  // supplier's own quote reference (e.g. "SVX-Q-2501-01")
        vq.total_amount,
        vqStatus,
        vq.currency,
        (vq as unknown as { files?: EmbeddedFileRow[] }).files,
      ),
    );
  }

  // ── 4. Purchase Orders ────────────────────────────────────────────────────
  for (const po of detail.purchase_orders ?? []) {
    rows.push(
      makeRow(
        'PO',
        po.id,
        po.date,
        po.created_at,
        po.po_number,
        po.reference_number,
        po.amount,
        po.status,
        po.currency,
        (po as unknown as { files?: EmbeddedFileRow[] }).files,
        { groupRef: po.external_ref },
      ),
    );
  }

  // ── 5. Goods Receipts — business date = receipt_date ─────────────────────
  // GRs are non-financial (no amount); reference_number is the supplier delivery-note.
  const receipts = detail.receipts ?? [];
  const linesValue = itemsNetTotal(detail.items ?? []);
  for (const gr of receipts) {
    // The value comes from the order lines, and only when it is honest: one receipt, received in full, every line priced.
    const fromLines = receipts.length === 1 && gr.status === 'Complete' && linesValue !== null;
    rows.push(
      makeRow(
        'GR',
        gr.id,
        gr.receipt_date,               // business date for GRs
        gr.created_at,
        gr.gr_number,
        gr.reference_number ?? null,   // supplier delivery-note (e.g. "DN-44120")
        null,                          // GRs are non-financial — no amount
        gr.status,
        detail.currency,               // procurement_receipts is not a 0187 money table — parent's currency
        (gr as unknown as { files?: EmbeddedFileRow[] }).files,
        fromLines ? { valueFromLines: linesValue } : { valueUnknown: true },
      ),
    );
  }

  // ── 6. Vendor Invoices — business date = invoice_date ────────────────────
  // reference_number = supplier's own invoice number; amount = invoice total.
  for (const vi of detail.invoices ?? []) {
    rows.push(
      makeRow(
        'Invoice',
        vi.id,
        vi.invoice_date,               // business date for invoices
        vi.created_at,
        vi.vi_number,
        vi.reference_number ?? null,   // supplier invoice number (e.g. "INV-SF-2291")
        vi.amount ?? null,             // invoice total (migration 0040)
        vi.status,
        vi.currency,
        (vi as unknown as { files?: EmbeddedFileRow[] }).files,
        {
          groupRef: vi.external_ref,
          // OD-TAX-1 §2 — the invoice's OWN basis, 0196 NOT NULL
          taxTreatment: vi.tax_treatment,
          taxRate: vi.tax_rate,
          taxBaseNumerator: vi.tax_base_numerator,
          taxBaseDenominator: vi.tax_base_denominator,
          taxBaseUnknown: vi.erp_docstatus != null,
          taxAmount: vi.tax_amount,
          withheldAmount: vi.withheld_amount,
          efakturNumber: vi.efaktur_number,
          efakturDate: vi.efaktur_date,
          efakturLocked: vi.erp_docstatus === 2 || vi.erp_cancelled_at != null,
          // #1671: mirrors void_subcontract_bill's preconditions so the action is offered only where it can succeed.
          voidable: vi.voided_at == null && vi.external_ref == null && vi.erp_docstatus == null && vi.erp_cancelled_at == null
            && vi.po_id != null && detail.is_subcontract === true,
          voided: vi.voided_at != null
            ? {
                at: vi.voided_at,
                reason: vi.void_reason ?? '',
                byName: (vi as unknown as { voider?: { full_name: string | null } | null }).voider?.full_name ?? null,
              }
            : null,
          poId: vi.po_id ?? null,
        },
      ),
    );
  }

  // ── 7. Payments ───────────────────────────────────────────────────────────
  for (const pay of detail.payments ?? []) {
    const bill = pay.invoice_id ? (detail.invoices ?? []).find((vi) => vi.id === pay.invoice_id) : undefined;
    const paidBill: NonNullable<LedgerRow['paidBill']> = !pay.invoice_id ? { kind: 'none' }
      : bill ? { kind: 'named', label: [bill.vi_number, bill.reference_number].filter(Boolean).join(' · ') }
        : { kind: 'unavailable' };
    rows.push({
      ...makeRow(
        'Payment',
        pay.id,
        pay.date,
        pay.created_at,
        pay.pay_number,
        pay.reference_number,
        pay.amount,
        pay.status,
        pay.currency,
        (pay as unknown as { files?: EmbeddedFileRow[] }).files,
      ),
      paidBill: paidBill.kind === 'named' && !paidBill.label ? { kind: 'unavailable' } : paidBill,
    });
  }

  // ── Odoo facts (#1505 P8): attached by record id, only where the mirror holds a fact ──
  const mirrored = new Map<string, OdooRowFacts>();
  for (const rec of [...(detail.purchase_orders ?? []), ...(detail.receipts ?? []), ...(detail.invoices ?? []), ...(detail.payments ?? [])]) {
    const facts = odooFacts(rec as unknown as OdooMirrorColumns);
    if (facts) mirrored.set((rec as { id: string }).id, facts);
  }
  // A bill is "awaiting Odoo" while PMO has sent more payment than Odoo's own outstanding amount reflects (FR-OPP-054).
  for (const inv of detail.invoices ?? []) {
    const facts = mirrored.get(inv.id);
    if (!facts?.erpState) continue;
    const total = Number(inv.amount ?? 0);
    const outstanding = inv.erp_outstanding_amount;
    const sent = (detail.payments ?? []).filter((p) => p.invoice_id === inv.id).reduce((n, p) => n + Number(p.amount ?? 0), 0);
    const reflected = outstanding == null ? 0 : total - Number(outstanding);
    facts.paymentView = billPaymentView({ state: facts.erpState, residual: outstanding == null ? null : String(outstanding), paymentsSent: sent > reflected + 0.005 ? 1 : 0 });
  }
  for (const row of rows) {
    const facts = mirrored.get(row.recordId);
    if (facts && ['PO', 'GR', 'Invoice', 'Payment'].includes(row.type)) row.odoo = facts;
  }

  // ── Sort: newest-first (descending by business date) ─────────────────────
  // Normalize to YYYY-MM-DD before comparing so a date-only string ("2026-05-06")
  // and a same-day timestamped one ("2026-05-06T08:00:00Z") compare as equal at the
  // day level. Tiebreak by the full original string (ISO timestamps sort later than
  // date-only strings on the same day, giving timestamps the "newer" position).
  rows.sort((a, b) => {
    const aDay = a.date.slice(0, 10);
    const bDay = b.date.slice(0, 10);
    if (aDay !== bDay) return aDay > bDay ? -1 : 1;
    // Same day: full string descending (timestamp > date-only alphabetically)
    if (a.date > b.date) return -1;
    if (a.date < b.date) return 1;
    return 0;
  });

  return rows;
}

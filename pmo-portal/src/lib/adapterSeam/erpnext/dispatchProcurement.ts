import { readOrgDay } from '../orgDay.ts';
import { logStructuredError } from '../../../../../supabase/functions/_shared/errorLog.ts';
/** Procurement-domain dispatch preparation for the ERPNext adapter (T-31 / ADP-021 / XG04-004):
 *  the PO/GR/PI order refs (task 5.3, FR-ENA-103), the purchase project dimension, the #910
 *  vendor-payment bill/amount/currency gates, and the purchase-invoice tax resolution (#520/#876/
 *  #915). Moved verbatim from `dispatchFactory.ts`; the factory calls these at the SAME points in
 *  its ordered orchestration. */
import { AdapterError } from '../contract.ts';
import { AppError } from '../../appError.ts';
import { fetchAllRowsByKeyset, PAGE_SCAN_SIZE, type PageResult } from '../../pagedRead.ts';
import { getDoc, type ErpClientDeps } from './client.ts';
import { resolveExternalRef, type ExternalRefsLookupClient } from '../refs.ts';
import { itemsNetTotal, lineRate, type ItemsNetLine } from '../../itemsNet.ts';
import { isPaymentRequestBill, parsePaymentRequestBill } from '../paymentRequestBill.ts';
import { buildEnteredPurchaseTaxRows, ENTERED_TAX_AND_TEMPLATE, findDefaultPurchaseTaxTemplate, parseEnteredPurchaseTax, resolvePurchaseTaxRows, type ErpPurchaseTaxRow } from './erpPurchaseTaxRows.ts';
import { piBodyCarriesTaxes } from './bodies/purchaseInvoice.ts';
import type { DispatchServiceClient, ErpDispatchFactoryDeps, ExternalOrgBindingRow, ProcurementSourceLine } from './dispatchTypes.ts';
import { buildsSalesInvoiceBody } from './dispatchTypes.ts';
import { resolveErpProjectName, stripDoctypePrefix } from './dispatchRefs.ts';
import { assertLinkBelongsToOrg } from './dispatchPreflight.ts';

// ── Slice 5 (task 5.3, FR-ENA-103): cross-doctype ref resolution for a PO/GR command — the
// supplier (companies domain), the case's line items (`procurement_items`) when the command carried
// none, and — for a GR — the case's PO (procurement domain) + the PO item CHILD-ROW `name` (fetched
// from the PO doc). Never a raw PMO id, never a client-supplied ERP name. Guarded on
// `record.procurementId`: a command without one (every non-PO/GR kind, and every pre-Slice-5 caller)
// takes ZERO extra DB/HTTP calls (byte-for-byte).

export interface ResolvedLineItem {
  item_code: string;
  description?: string;
  qty: number | string;
  rate?: number | string;
  schedule_date?: string;
  po_item_child_name?: string;
}

/** `YYYY-MM-DD`, `days` from today (UTC). Only the bill-before-order check below uses it: a buffer, not a document date. */
function todayPlusDaysIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** procurements.vendor_id -> the ERP Supplier/Customer raw name, via `external_refs` (companies
 *  domain). `null` when the case has no selected vendor yet, or no mapping is recorded. */
async function resolveCaseSupplierName(
  serviceClient: DispatchServiceClient,
  orgId: string,
  procurementId: string,
): Promise<string | null> {
  const { data, error } = await serviceClient.from('procurements').select('vendor_id').eq('id', procurementId).maybeSingle();
  if (error || !data) return null;
  const vendorId = (data as { vendor_id: string | null }).vendor_id;
  if (!vendorId) return null;
  const externalId = await resolveExternalRef(serviceClient as unknown as ExternalRefsLookupClient, orgId, 'companies', vendorId);
  return externalId ? stripDoctypePrefix(externalId) : null;
}

/** `config.item_map`: PMO line name → ERP item code, written by an accepted item link. Anything else in it is ignored. */
function itemMapOf(config: unknown): Record<string, string> {
  const raw = (config as { item_map?: unknown } | null | undefined)?.item_map;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === 'string' && v !== '')) as Record<string, string>;
}

async function readAllCaseItems(serviceClient: DispatchServiceClient, procurementId: string): Promise<ProcurementSourceLine[]> {
  const rows = await fetchAllRowsByKeyset<ProcurementSourceLine & { id: string }>((afterId, limit) => {
    const query = serviceClient.from('procurement_items').select('id,name,quantity,rate,description')
      .eq('procurement_id', procurementId).order('id', { ascending: true });
    return (afterId === null ? query : query.gt('id', afterId)).limit(limit) as PromiseLike<PageResult<ProcurementSourceLine & { id: string }>>;
  });
  return rows.map(({ id: _id, ...line }) => line);
}

/** The case's line items (`procurement_items`, the shared item list every procurement sub-doctype
 *  draws from) mapped to the PMO-shaped line-item draft `erpnext/bodies/*`'s `toBody`s read. */
async function resolveCaseItems(serviceClient: DispatchServiceClient, procurementId: string, itemMap: Readonly<Record<string, string>>,
  capture?: (lines: ProcurementSourceLine[]) => void): Promise<ResolvedLineItem[]> {
  const { data, error } = await serviceClient.from('procurement_items').select('name,quantity,rate,description').eq('procurement_id', procurementId);
  if (capture && (error || !Array.isArray(data))) throw new AppError(error?.message ?? 'procurement line items are unavailable', error?.code);
  if (error || !Array.isArray(data)) return [];
  // A full page may be a cut one (#3793): read a long case again to the end, so the ERP document never lacks lines.
  const lines = data.length < PAGE_SCAN_SIZE ? data as ProcurementSourceLine[] : await readAllCaseItems(serviceClient, procurementId);
  capture?.(lines);

  return lines.map((row) => ({
    item_code: Object.hasOwn(itemMap, row.name) ? itemMap[row.name] : row.name,   // PD-ECA-5: an accepted item link, else the line name is the code
    qty: row.quantity,
    rate: row.rate ?? undefined,
    ...(row.description ? { description: row.description } : {}),
  }));
}

/** The case's most-recently-created `purchase_orders` PMO row (P2 scope: a GR resolves against the
 *  case's single/latest PO — the current PMO `procurement_receipts` schema carries no per-GR PO
 *  picker; see the Slice 5 report). `null` when the case has no PO yet. */
async function resolveLatestPoPmoId(serviceClient: DispatchServiceClient, procurementId: string): Promise<string | null> {
  const { data, error } = await serviceClient
    .from('purchase_orders')
    .select('id')
    .eq('procurement_id', procurementId)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error || !Array.isArray(data) || data.length === 0) return null;
  return (data[0] as { id: string }).id;
}

async function resolveLinkedPoName(serviceClient: DispatchServiceClient, orgId: string, procurementId: string): Promise<string | null> {
  const { data, error } = await serviceClient.from('procurement_erp_links')
    .select('erp_purchase_documents!inner(erp_name,erp_doctype,org_id)')
    .eq('org_id', orgId).eq('procurement_id', procurementId)
    .eq('erp_purchase_documents.org_id', orgId).eq('erp_purchase_documents.erp_doctype', 'Purchase Order');
  if (error || !Array.isArray(data)) throw new AppError(error?.message ?? 'linked purchase order is unavailable', error?.code);
  if (data.length > 1) throw new AppError('More than one linked purchase order is available.', 'commit-rejected');
  return (data[0] as { erp_purchase_documents?: { erp_name?: string } } | undefined)?.erp_purchase_documents?.erp_name ?? null;
}

interface PoLine { name: string; item_code: string; amount: number; billed_amt: number; qty: number; rate: number }

/** `GET` the PO doc: its lines (child-row `name` for the `purchase_order_item` a GR needs, R9 §4, and the
 *  `po_detail` a bill needs) and its date — the ONE place a PO doc is read for this purpose. */
async function readPo(client: ErpClientDeps, poName: string): Promise<{ lines: PoLine[]; date: string | null }> {
  const doc = (await getDoc(client, 'Purchase Order', poName)) as { items?: unknown; transaction_date?: unknown };
  const items = Array.isArray(doc.items) ? (doc.items as Array<Record<string, unknown>>) : [];
  const lines: PoLine[] = [];
  for (const item of items) {
    if (typeof item.item_code === 'string' && typeof item.name === 'string') {
      lines.push({ name: item.name, item_code: item.item_code, amount: Number(item.amount) || 0, billed_amt: Number(item.billed_amt) || 0, qty: Number(item.qty), rate: Number(item.rate) });
    }
  }
  return { lines, date: typeof doc.transaction_date === 'string' ? doc.transaction_date : null };
}

const cents = (n: number): number => Math.round(n * 100);
const money = (c: number): string => (c / 100).toFixed(2);

/** The two refusals for a line whose price or quantity is unknown, in ONE place for the bill-line check and the
 *  entered-tax bound. An unpriced line must not count as 0 (it would understate the base the withheld bound checks
 *  against) and an unknown total (a line without a quantity) must not SKIP the bound. Returns the items total. */
function assertLinesKnown(lines: ItemsNetLine[]): number | null {
  if (lines.some((line) => lineRate(line) === null)) {
    throw new AppError('This case has unpriced lines: give every line a rate, then record the invoice again.', 'config-rejected');
  }
  const total = itemsNetTotal(lines);
  if (lines.length > 0 && total === null) {
    throw new AdapterError('commit-rejected', "The supplier invoice's items total cannot be computed: a line is missing its quantity. Complete the case's lines, then record the invoice again.");
  }
  return total;
}

/** Every bill line, on an order or not, is sent to ERPNext: quantity above zero, rate zero or more, both real numbers.
 *  A missing rate or quantity gets the refusals above; this adds what they do not catch (blank, quantity <= 0, negative rate).
 *  (PMO's case lines hold quantity >= 0 and rate >= 0, so a negative line is not a PMO bill; no discount line exists.)
 *  Runs for every rebuilt bill before any write, so a bill with no ERP order passes it too. */
function assertBillLineNumbers(items: Array<{ item_code?: unknown; qty?: unknown; rate?: unknown }>): void {
  assertLinesKnown(items);
  const blank = (v: unknown) => typeof v === 'string' && v.trim() === '';
  for (const item of items) {
    if (blank(item.qty) || blank(item.rate) || !(Number(item.qty) > 0) || !(Number(item.rate) >= 0)) {
      throw new AppError(`A bill line for ${String(item.item_code)} is missing its quantity or rate; quantity and rate must be numbers.`, 'commit-rejected');
    }
  }
}

/** Link each bill line to the one order line carrying its item (`po_item_child_name`, which `piToBody` turns into
 *  `purchase_order` + `po_detail`; ERPNext reads the order billed only from `po_detail`). A line whose item is not on
 *  the order stays free-standing (freight etc.). Refuses, before any ERP write, what ERPNext would only refuse after
 *  PMO's insert (a stranded draft): a bill with no line on the order, an item on two order lines that rate and quantity cannot tell apart, a line above what
 *  is left to bill (lines of one order line add up). `checkLeft` is off on a replay (the bill is already counted in `billed_amt`). */
function linkBillLines<T extends { item_code?: unknown; qty?: unknown; rate?: unknown }>(
  items: T[], lines: PoLine[], poName: string, checkLeft: boolean,
): Array<T & { po_item_child_name?: string }> {
  let linked = 0;
  const askedByLine = new Map<string, number>(); // cents asked so far per order line, across the whole bill
  const out = items.map((item) => {
    const onOrder = lines.filter((l) => l.item_code === item.item_code);
    if (onOrder.length === 0) {
      // Only PMO-resolved order references reach ERPNext: drop any the caller sent on a line that is not on the order.
      const { po_item_child_name: _a, po_detail: _b, purchase_order: _c, ...free } = item as T & Record<string, unknown>;
      return free as T;
    }
    // Item on several order lines: the one line with this bill line's rate; if several share it, the one with its quantity too;
    // none or still several → refuse, never a guess.
    // ponytail: no position tie-break: PMO reads the case lines without an ORDER BY, so its line order is not provably the ERP order's.
    const byRate = onOrder.length > 1 ? onOrder.filter((l) => l.rate === Number(item.rate)) : onOrder;
    const sameLine = byRate.length > 1 ? byRate.filter((l) => l.qty === Number(item.qty)) : byRate;
    if (sameLine.length !== 1) {
      throw new AppError(`ERP order ${poName} has ${String(item.item_code)} on more than one line; PMO cannot tell which one this bill settles.`, 'commit-rejected');
    }
    linked += 1;
    const [line] = sameLine;
    if (checkLeft) {
      const asked = (askedByLine.get(line.name) ?? 0) + cents(Number(item.qty) * Number(item.rate));
      askedByLine.set(line.name, asked);
      const left = cents(line.amount) - cents(line.billed_amt);
      if (asked > left) {
        throw new AppError(`ERP order ${poName} has ${money(left)} left to bill for ${String(item.item_code)}; this bill asks ${money(asked)}.`, 'commit-rejected');
      }
    }
    return { ...item, po_item_child_name: line.name };
  });
  if (linked === 0) throw new AppError(`No line of this bill is on ERP order ${poName}.`, 'commit-rejected');
  return out;
}

/** PO/PI cost dimensions use the same project-map resolver and org guard as the revenue path.
 *  The procurement case owns its project; a caller cannot redirect that case's costs. */
export async function resolvePurchaseProjectRefs(
  deps: ErpDispatchFactoryDeps,
  binding: ExternalOrgBindingRow,
): Promise<{ refs: Record<string, string | null> }> {
  const refs: Record<string, string | null> = {};
  const record = deps.command.record;
  if (record.erp_doc_kind !== 'purchase-order' && record.erp_doc_kind !== 'purchase-invoice') return { refs };
  // PO/PI share SI's body-building operations; submit/cancel act on the existing ERP document.
  if (!buildsSalesInvoiceBody({ operation: deps.command.operation, record: { verb: record.verb } })) return { refs };

  let projectId = typeof record.projectId === 'string' ? record.projectId : null;
  if (typeof record.procurementId === 'string' && record.procurementId) {
    const { data, error } = await deps.serviceClient.from('procurements').select('project_id')
      .eq('org_id', deps.orgId).eq('id', record.procurementId).maybeSingle();
    if (error) throw new AppError(error.message, error.code);
    if (!data) throw new AppError('the procurement project reference is unavailable', 'cross-org-link-rejected');
    projectId = (data as { project_id?: string | null }).project_id ?? null;
  }
  if (!projectId) return { refs }; // Existing project-less cases remain valid.
  await assertLinkBelongsToOrg(deps.serviceClient, deps.orgId, 'projects', projectId);
  const project = resolveErpProjectName(binding.config, projectId);
  if (typeof project !== 'string' || !project.trim()) {
    throw new AppError('the procurement project has no ERP project mapping', 'project-unmapped');
  }
  refs.project = project;
  return { refs };
}

/** Resolve the PO/PI supplier/items and GR refs this command needs (task 5.3). Returns the `ctx.refs` additions +
 *  `resolvedItems` (only set when the command carried none — `adapter.ts`'s fallback substitutes it). */
export async function resolveProcurementOrderRefs(
  deps: ErpDispatchFactoryDeps,
  binding: ExternalOrgBindingRow,
): Promise<{ refs: Record<string, string | null>; resolvedItems?: ResolvedLineItem[] }> {
  const refs: Record<string, string | null> = {};
  const record = deps.command.record as { erp_doc_kind?: string; procurementId?: string; items?: unknown[]; date?: string };
  const kind = record.erp_doc_kind;
  const procurementId = record.procurementId;
  // #910 (FR-VPAY-002): `payment` joins the supplier resolution — the case's vendor mapping is the
  // ONLY party source a vendor payment has (the command never carries a supplier, and the vendorId
  // fallback at the ctx spread can never fire for one).
  if ((kind !== 'purchase-order' && kind !== 'goods-receipt' && kind !== 'purchase-invoice' && kind !== 'payment') || !procurementId) return { refs };

  const supplierName = await resolveCaseSupplierName(deps.serviceClient, deps.orgId, procurementId);
  if (supplierName) refs.supplier = supplierName;

  // #910: a payment resolves the case supplier ONLY — it has no line items, so the case-item
  // fallback below must never graft items onto a payment command (or its outbox payload).
  if (kind === 'payment') return { refs };
  // The bill of a payment request without an order has one line on an expense account (`piToBody`): no item and no order to resolve.
  if (isPaymentRequestBill(record) && parsePaymentRequestBill(record).expenseAccount) return { refs };

  let resolvedItems: ResolvedLineItem[] | undefined;
  const hasOwnItems = Array.isArray(record.items) && record.items.length > 0;
  if (!hasOwnItems) {
    const caseItems = await resolveCaseItems(deps.serviceClient, procurementId, itemMapOf(binding.config), deps.captureProcurementSourceLines);
    // `schedule_date` is mandatory on the ERP side (R9 §3), so a PO with no date gets a week from the organisation's day (#3804).
    const fallbackDate = kind === 'purchase-order' && !record.date ? await readOrgDay(deps.serviceClient, deps.orgId, 7) : undefined;
    resolvedItems = kind === 'purchase-order'
      ? caseItems.map((item) => ({ ...item, schedule_date: record.date ?? fallbackDate }))
      : caseItems;
  }

  // A bill reads its order only when its body is rebuilt (create/update/amend): a submit or cancel needs no order read.
  const billRebuilt = kind === 'purchase-invoice' && buildsSalesInvoiceBody({ operation: deps.command.operation, record: { verb: (record as { verb?: unknown }).verb } });
  if (billRebuilt) {
    if (resolvedItems) assertBillLineNumbers(resolvedItems);
    if (hasOwnItems) assertBillLineNumbers(record.items as Array<Record<string, unknown>>);
  }
  // A bill reads the order only to link the lines it has (a replayed bill needs it to rebuild its order link): no lines, no read.
  if ((kind === 'goods-receipt' && (resolvedItems || hasOwnItems)) || (billRebuilt && (resolvedItems?.length || hasOwnItems))) {
    const poPmoId = await resolveLatestPoPmoId(deps.serviceClient, procurementId);
    const mappedPo = poPmoId ? await resolveExternalRef(deps.serviceClient as unknown as ExternalRefsLookupClient, deps.orgId, 'procurement', poPmoId) : null;
    const poExternalName = mappedPo ?? await resolveLinkedPoName(deps.serviceClient, deps.orgId, procurementId);
    if (poExternalName) {
      refs.po = poExternalName;
      const po = await readPo(
        { fetchImpl: deps.fetchImpl, apiKey: deps.apiKey, apiSecret: deps.apiSecret, baseUrl: binding.site_url, rateLimiter: deps.rateLimiter },
        poExternalName,
      );
      const childNames: Record<string, string> = {};
      for (const l of po.lines) childNames[l.item_code] = l.name;
      if (billRebuilt) {
        const first = deps.command.operation === 'create' && !deps.replay;
        // ERPNext 16 refuses a bill posted (today, server time) before its order's date, at insert. PMO refuses first.
        // ponytail: UTC today + 1 day so no ERP timezone can cause a false refusal; a one-day gap stays ERPNext's own refusal.
        if (first && binding.version_major === 16 && po.date && po.date > todayPlusDaysIso(1)) {
          throw new AppError(`ERP order ${poExternalName} is dated ${po.date}; the bill cannot be billed before that date.`, 'commit-rejected');
        }
        if (resolvedItems) resolvedItems = linkBillLines(resolvedItems, po.lines, poExternalName, first);
        if (hasOwnItems) record.items = linkBillLines(record.items as Array<Record<string, unknown>>, po.lines, poExternalName, first);
      } else {
        if (resolvedItems) resolvedItems = resolvedItems.map((item) => ({ ...item, po_item_child_name: childNames[item.item_code] }));
        if (hasOwnItems) record.items = (record.items as Array<Record<string, unknown>>).map((item) => ({
          ...item, po_item_child_name: typeof item.item_code === 'string' ? childNames[item.item_code] : undefined,
        }));
      }
    }
  }

  return { refs, resolvedItems };
}

// ============================================================================
// #910 — the vendor-payment refs pass (FR-VPAY-003/004/006, DD-VPAY-3/4/7)
// ============================================================================

/** Resolve refs for a procurement `payment` command — the bill anchor + the allocation — and gate
 *  the amount against the bill's mirrored ERP outstanding. Luna BLOCK 5's twin for the PAY side:
 *
 *  - The bill anchor is REQUIRED (DD-VPAY-3): no `invoiceId`, an unmapped bill, or a bill on another
 *    case refuses `commit-rejected` BEFORE any ERP write/outbox insert. Supplier advances (no bill)
 *    stay out pending OQ-VPAY-1.
 *  - The ERP `Purchase Invoice` name resolves from `external_refs` (procurement domain) and
 *    `references[]` is built SERVER-side from it — any caller-supplied rows are discarded, so the
 *    payload can never allocate the payment against a bill it did not name.
 *  - The amount gate (DD-VPAY-7) reads `procurement_invoices.erp_outstanding_amount` — the same
 *    mirrored oracle the ledger shows. A `null` outstanding refuses (never "uncapped"), and so does
 *    `paid_amount` above it or ≤ 0.
 *  - The currency gate (spec §1 / OBS-VPAY-003): `paid_amount` is company-currency money while
 *    `erp_outstanding_amount` is the BILL's currency — cross-currency the amount gate above is
 *    unsound, so the bill must be in the binding company's currency (the org's `default_currency`,
 *    0187). An unmirrored bill currency (`XXX`/null) or an unreadable org currency refuses fail-
 *    closed; only a PROVEN match passes. One extra service-role read (organizations), payments only.
 *
 *  Cost (NFR-VPAY-001): at most three service-role DB reads (bill row, external-ref lookup, the
 *  case-supplier read `resolveProcurementOrderRefs` already shares) and ZERO ERP reads. Runs inside
 *  the factory — before the outbox insert — so a refused payment leaves no outbox row. The supplier
 *  itself resolves in `resolveProcurementOrderRefs` (its kind gate now includes `payment`), and the
 *  cross-org case is already refused by `assertCommandLinksSameOrg` (this re-read is same-org by
 *  construction; a vanished row fails closed below).
 */
type CapturedPaymentRecord = { procurementId?: string; invoiceId?: unknown; capturedInvoiceDocumentId?: unknown; paid_amount?: unknown; references?: unknown; supplier?: unknown; pi_names?: unknown; pmo_captured_supplier?: unknown };

function capturedInvoiceRefusal(code: string): never {
  logStructuredError({ fn: 'adapter-dispatch', errorCode: code });
  throw new AppError('capture_invoice_unavailable', 'commit-rejected');
}

function capturedQueryRefusal(stage: string, error: unknown): never {
  const code = (error as { code?: unknown } | null)?.code;
  const safeCode = typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : 'UNKNOWN';
  return capturedInvoiceRefusal(`CAPTURE_${stage}_QUERY_${safeCode}`);
}

async function resolveCapturedPaymentRefs(deps: ErpDispatchFactoryDeps, record: CapturedPaymentRecord): Promise<{ refs: Record<string, string | null> }> {
  const docId = record.capturedInvoiceDocumentId;
  if (typeof docId !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(docId)
      || !record.procurementId || record.invoiceId != null) {
    capturedInvoiceRefusal('CAPTURE_INVOICE_SELECTOR_INVALID');
  }
  const rawAmount = record.paid_amount;
  if ((typeof rawAmount !== 'number' && typeof rawAmount !== 'string') || !/^[0-9]+(?:\.[0-9]{1,2})?$/.test(String(rawAmount))) {
    capturedInvoiceRefusal('CAPTURE_PAYMENT_AMOUNT_INVALID');
  }
  const amount = Number(rawAmount);
  if (!Number.isFinite(amount) || amount <= 0) capturedInvoiceRefusal('CAPTURE_PAYMENT_AMOUNT_INVALID');
  // Replay payloads come only from the persisted outbox, never from a caller-controlled replay flag.
  // Preserve its exact allocation after the ERP balance has moved.
  if (deps.replay) {
    const saved = Array.isArray(record.references) ? record.references : [];
    const allocation = saved[0] as { reference_doctype?: unknown; reference_name?: unknown; allocated_amount?: unknown } | undefined;
    if (saved.length !== 1 || allocation?.reference_doctype !== 'Purchase Invoice'
        || typeof allocation.reference_name !== 'string' || !allocation.reference_name
        || Number(allocation.allocated_amount) !== amount || typeof record.supplier !== 'string') {
      capturedInvoiceRefusal('CAPTURE_REPLAY_INVALID');
    }
    return { refs: { pi: allocation.reference_name } };
  }
  delete record.references;
  delete record.supplier;
  delete record.pi_names;
  delete record.pmo_captured_supplier;
  const { data: purchase, error: caseError } = await deps.serviceClient.from('procurements')
    .select('org_id,vendor_id,currency,record_only').eq('org_id', deps.orgId).eq('id', record.procurementId).maybeSingle();
  const row = purchase as { org_id?: string; vendor_id?: string | null; currency?: string | null; record_only?: boolean } | null;
  if (caseError) capturedQueryRefusal('PURCHASE', caseError);
  if (!row || row.org_id !== deps.orgId || !row.record_only || !row.vendor_id || !row.currency) {
    capturedInvoiceRefusal('CAPTURE_PURCHASE_UNAVAILABLE');
  }
  const { data: links, error: linkError } = await deps.serviceClient.from('procurement_erp_links')
    .select('org_id,procurement_id,erp_purchase_document_id,erp_purchase_documents!inner(id,org_id,erp_doctype,erp_name,supplier,currency,erp_docstatus,is_return,outstanding_amount)')
    .eq('org_id', deps.orgId).eq('procurement_id', record.procurementId)
    .eq('erp_purchase_documents.org_id', deps.orgId).eq('erp_purchase_documents.erp_doctype', 'Purchase Invoice');
  type Doc = { id?: string; org_id?: string; erp_doctype?: string; erp_name?: string; supplier?: string; currency?: string; erp_docstatus?: number; is_return?: boolean; outstanding_amount?: number | string | null };
  type Link = { org_id?: string; procurement_id?: string; erp_purchase_document_id?: string; erp_purchase_documents?: Doc };
  if (linkError) capturedQueryRefusal('INVOICE_LINK', linkError);
  if (!Array.isArray(links) || links.length !== 1) capturedInvoiceRefusal('CAPTURE_INVOICE_LINK_COUNT_INVALID');
  const link = links[0] as Link;
  const doc = link.erp_purchase_documents;
  if (link.org_id !== deps.orgId || link.procurement_id !== record.procurementId || link.erp_purchase_document_id !== docId) {
    capturedInvoiceRefusal('CAPTURE_INVOICE_LINK_MISMATCH');
  }
  if (!doc || doc.id !== docId || doc.org_id !== deps.orgId || doc.erp_doctype !== 'Purchase Invoice') {
    capturedInvoiceRefusal('CAPTURE_INVOICE_DOCUMENT_MISMATCH');
  }
  if (doc.erp_docstatus !== 1 || doc.is_return !== false || !doc.erp_name || !doc.supplier) {
    capturedInvoiceRefusal('CAPTURE_INVOICE_STATUS_INVALID');
  }
  if (doc.currency !== row.currency) capturedInvoiceRefusal('CAPTURE_INVOICE_CURRENCY_INVALID');
  if (doc.outstanding_amount == null || !Number.isFinite(Number(doc.outstanding_amount)) || Number(doc.outstanding_amount) < 0) {
    capturedInvoiceRefusal('CAPTURE_INVOICE_BALANCE_INVALID');
  }
  if (Number(doc.outstanding_amount) === 0) {
    logStructuredError({ fn: 'adapter-dispatch', errorCode: 'CAPTURE_INVOICE_SETTLED' });
    throw new AppError('history_complete', 'commit-rejected');
  }
  if (amount > Number(doc.outstanding_amount)) capturedInvoiceRefusal('CAPTURE_PAYMENT_EXCEEDS_RESIDUAL');
  const { data: org, error: orgError } = await deps.serviceClient.from('organizations').select('default_currency').eq('id', deps.orgId).maybeSingle();
  const orgCurrency = (org as { default_currency?: unknown } | null)?.default_currency;
  if (orgError) capturedQueryRefusal('ORG_CURRENCY', orgError);
  if (typeof orgCurrency !== 'string' || !/^[A-Z]{3}$/.test(orgCurrency) || orgCurrency === 'XXX' || orgCurrency !== doc.currency) {
    capturedInvoiceRefusal('CAPTURE_ORG_CURRENCY_INVALID');
  }
  let supplierRef: string | null;
  try {
    supplierRef = await resolveExternalRef(deps.serviceClient as unknown as ExternalRefsLookupClient, deps.orgId, 'companies', row.vendor_id);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    const safeCode = typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : 'UNKNOWN';
    logStructuredError({ fn: 'adapter-dispatch', errorCode: `CAPTURE_SUPPLIER_QUERY_${safeCode}` });
    throw error;
  }
  const supplier = doc.supplier;
  if (!supplierRef || (supplierRef !== supplier && supplierRef !== `Supplier:${supplier}`)) capturedInvoiceRefusal('CAPTURE_SUPPLIER_MISMATCH');
  record.supplier = row.vendor_id;
  record.pmo_captured_supplier = supplier;
  record.references = [{ reference_doctype: 'Purchase Invoice', reference_name: doc.erp_name, allocated_amount: amount }];
  return { refs: { pi: doc.erp_name, supplier } };
}

export async function resolvePaymentRefs(deps: ErpDispatchFactoryDeps): Promise<{ refs: Record<string, string | null> }> {
  const refs: Record<string, string | null> = {};
  const record = deps.command.record as { erp_doc_kind?: string; procurementId?: string; invoiceId?: unknown; capturedInvoiceDocumentId?: unknown; paid_amount?: unknown; references?: unknown; supplier?: unknown; pi_names?: unknown };
  if (record.erp_doc_kind !== 'payment' || deps.command.operation !== 'create') return { refs };
  if (record.capturedInvoiceDocumentId !== undefined && record.capturedInvoiceDocumentId !== null) {
    return resolveCapturedPaymentRefs(deps, record);
  }

  const procurementId = typeof record.procurementId === 'string' ? record.procurementId : '';
  const invoiceId = typeof record.invoiceId === 'string' && record.invoiceId.trim() !== '' ? record.invoiceId : null;
  if (!invoiceId || !procurementId) {
    throw new AppError('supplier payment: the bill it settles is required (select the supplier invoice this payment closes)', 'commit-rejected');
  }
  const amount = Number(record.paid_amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AppError(`supplier payment: paid_amount "${String(record.paid_amount)}" must be a positive figure`, 'commit-rejected');
  }

  const replay = deps.replay === true;

  // The bill row — org-scoped, fail closed on a missing row (a stale invoiceId is never a silent skip).
  const { data: bill, error } = await deps.serviceClient.from('procurement_invoices')
    .select('procurement_id,erp_outstanding_amount,vi_number,currency')
    .eq('org_id', deps.orgId).eq('id', invoiceId).maybeSingle();
  if (error) throw new AppError(error.message, error.code);
  if (!bill) {
    throw new AppError(`supplier payment: bill '${invoiceId}' was not found in this org`, 'commit-rejected');
  }
  const billRow = bill as { procurement_id: string | null; erp_outstanding_amount: number | string | null; vi_number: string | null; currency: string | null };
  const billName = billRow.vi_number ?? invoiceId;
  if (billRow.procurement_id !== procurementId) {
    throw new AppError(`supplier payment: bill ${billName} belongs to a different procurement case`, 'commit-rejected');
  }
  // On recovery, ERP may already have applied this payment and refreshed the bill outstanding to
  // zero. Preserve the bill/case anchor and mapping checks, but do not re-run mutable balance checks.
  if (replay) {
    const piExternalId = await resolveExternalRef(deps.serviceClient as unknown as ExternalRefsLookupClient, deps.orgId, 'procurement', invoiceId);
    if (!piExternalId) {
      throw new AppError(`supplier payment: bill ${billName} has no ERP mapping in this org's external_refs — it is not on ERPNext yet`, 'commit-rejected');
    }
    refs.pi = piExternalId;
    record.references = [{ reference_doctype: 'Purchase Invoice', reference_name: piExternalId, allocated_amount: amount }];
    return { refs };
  }

  // Spec §1 (multi-currency is OUT; OBS-VPAY-003): paid_amount is company-currency money and
  // erp_outstanding_amount is the bill's currency — cross-currency the amount gate below compares
  // figures that are not in the same unit. The bill must be in the binding company's currency: the
  // org's default_currency (0187_money_currency_seam — "the org's single v1 currency", set at
  // onboarding / ERPNext Connect). Fail closed: an unreadable org row or a non-ISO value refuses,
  // an unmirrored bill currency (null, or 0187's 'XXX' "no currency" placeholder) refuses — only a
  // PROVEN match reaches the amount gate.
  const { data: orgRow, error: orgError } = await deps.serviceClient.from('organizations')
    .select('default_currency').eq('id', deps.orgId).maybeSingle();
  if (orgError || !orgRow) {
    throw new AppError('supplier payment: the org currency could not be read — cannot verify the bill is in the company currency', 'commit-rejected');
  }
  const orgCurrency = (orgRow as { default_currency?: unknown }).default_currency;
  if (typeof orgCurrency !== 'string' || !/^[A-Z]{3}$/.test(orgCurrency)) {
    throw new AppError('supplier payment: the org currency is not set — set it before paying a bill', 'commit-rejected');
  }
  const billCurrency = billRow.currency;
  if (!billCurrency || billCurrency === 'XXX') {
    throw new AppError(`supplier payment: bill ${billName} has no mirrored currency yet — record the bill's ERP push first`, 'commit-rejected');
  }
  if (billCurrency !== orgCurrency) {
    throw new AppError(`This bill is in ${billCurrency}; paying a foreign-currency bill from PMO is not supported yet — pay it in ERPNext.`, 'commit-rejected');
  }
  if (billRow.erp_outstanding_amount === null || billRow.erp_outstanding_amount === undefined) {
    throw new AppError(`supplier payment: bill ${billName} has no mirrored ERP outstanding yet — record the bill's ERP push first`, 'commit-rejected');
  }
  if (amount > Number(billRow.erp_outstanding_amount)) {
    throw new AppError(`supplier payment: paid_amount ${amount} exceeds bill ${billName}'s outstanding ${billRow.erp_outstanding_amount}`, 'commit-rejected');
  }

  // The bill's ERP Purchase Invoice name (procurement domain). Unmapped ⇒ the bill never reached
  // ERPNext — there is nothing to allocate against, so refuse (never a party: undefined PE).
  const piExternalId = await resolveExternalRef(deps.serviceClient as unknown as ExternalRefsLookupClient, deps.orgId, 'procurement', invoiceId);
  if (!piExternalId) {
    throw new AppError(`supplier payment: bill ${billName} has no ERP mapping in this org's external_refs — it is not on ERPNext yet`, 'commit-rejected');
  }
  refs.pi = piExternalId;
  // DISCARD caller-supplied references entirely; build ONLY from the resolved bill (DD-VPAY-2).
  record.references = [{ reference_doctype: 'Purchase Invoice', reference_name: piExternalId, allocated_amount: amount }];
  return { refs };
}

/**
 * #520 + #876 slice 2 — the tax a vendor invoice create on a flipped org sends. Exactly one of:
 *   • a user-chosen ERPNext Purchase Taxes and Charges Template (#520): resolved, validated against the binding's
 *     company and expanded into its rows here;
 *   • the VAT / PPh AMOUNTS the user entered (DD-VWH-13): fixed `Actual` rows on the org's tax accounts, marked
 *     `taxesFromAmounts` so `piToBody` sends them with an empty template;
 *   • neither: a create naming neither is where ERPNext would apply the company's own default. #915: PMO looks that
 *     default up (the sales side's read) and runs it through the SAME resolver/validator a chosen template gets,
 *     BEFORE any ERP write — a malformed default used to be refused only by the database mirror AFTER the bill had
 *     posted (fail-closed, manual repair). None found (or no ERP company to look one up for) → unchanged: nothing is
 *     sent and the bill posts untaxed, as AC-520-2 and DD-VWH-15/DD-VI-3 keep for non-form callers.
 * Both is refused before any ERP call. Rows and the marker are written onto the record BEFORE the outbox snapshot, so
 * the payload and digest cover them and a sweep replay re-sends them with no ERPNext read. A caller's `taxes` and
 * `taxesFromAmounts` are always dropped; edits and amends send none.
 */
export async function resolvePurchaseInvoiceTaxes(
  deps: ErpDispatchFactoryDeps, binding: ExternalOrgBindingRow, resolvedItems: ResolvedLineItem[] | undefined,
): Promise<void> {
  const record = deps.command.record as Record<string, unknown>;
  if (record.erp_doc_kind !== 'purchase-invoice') return;
  if (deps.replay && deps.command.operation === 'create') {
    // #915 fix round: a replay of a create whose persisted body sends NO tax fields (e.g. the earlier
    // "no default found" refusal stored no marker) lets ERPNext apply the company's CURRENT default at
    // POST time — so that default is looked up and validated here, before the re-POST, with the create
    // path's own refusals. Deliberately validate-only: the persisted record, body and digest are never
    // mutated (a valid default is ERPNext's to apply; `piBodyCarriesTaxes` is the body predicate this
    // mirrors, so the gate cannot drift from the body it guards).
    if (!piBodyCarriesTaxes(record)) await validateCurrentDefaultPurchaseTaxTemplate(deps, binding);
    return;
  }
  delete record.taxes;
  delete record.taxesFromAmounts;
  const chosen = typeof record.taxTemplate === 'string' ? record.taxTemplate.trim() : '';
  const entered = deps.command.operation === 'create' ? parseEnteredPurchaseTax(record) : null;
  if (deps.command.operation !== 'create' || (!chosen && !entered)) {
    for (const key of ['taxTemplate', 'vatAmount', 'withheldAmount', 'pphType']) delete record[key];
    if (deps.command.operation === 'create') await sendDefaultPurchaseTaxTemplate(deps, binding, record);
    return;
  }
  if (chosen && entered) throw new AdapterError('commit-rejected', ENTERED_TAX_AND_TEMPLATE);
  const company = binding.config?.company;
  if (typeof company !== 'string' || !company) {
    throw new AppError(chosen
      ? 'ERPNext has no company set for this organization, so the chosen purchase tax template cannot be checked. Set the ERP company in Administration → Integrations, then record the invoice again.'
      : 'ERPNext has no company set for this organization, so the supplier invoice tax cannot be checked. Set the ERP company in Administration → Integrations, then record the invoice again.',
    'config-rejected');
  }
  const client: ErpClientDeps = { fetchImpl: deps.fetchImpl, apiKey: deps.apiKey, apiSecret: deps.apiSecret,
    baseUrl: binding.site_url, rateLimiter: deps.rateLimiter };
  if (chosen) {
    record.taxTemplate = chosen;
    record.taxes = await resolvePurchaseTaxRows(client, company, chosen);
    return;
  }
  if (!entered) return;
  delete record.taxTemplate;
  // The items the PI will carry: the command's own, else the case's (adapter.ts substitutes `resolvedItems`).
  const lines = (Array.isArray(record.items) && record.items.length > 0 ? record.items : resolvedItems ?? []) as ItemsNetLine[];
  // Both refusals land BEFORE any read (ADR-0072 style, DD-VWH-22).
  const itemsTotal = assertLinesKnown(lines);
  const { data, error } = await deps.serviceClient.from('organizations')
    .select('input_vat_account,pph23_payable_account,pph4_2_payable_account').eq('id', deps.orgId).maybeSingle();
  if (error) throw new AppError(error.message, error.code);
  const settings = (data ?? {}) as Record<string, unknown>;
  const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
  record.taxes = await buildEnteredPurchaseTaxRows(client, company, entered, {
    inputVat: text(settings.input_vat_account), pph23: text(settings.pph23_payable_account), pph4_2: text(settings.pph4_2_payable_account),
  }, itemsTotal);
  record.taxesFromAmounts = true;
  record.vatAmount = entered.vatAmount;
  record.withheldAmount = entered.withheldAmount;
  record.pphType = entered.pphType;
}

/**
 * #915 — the ERP company's CURRENT default Purchase Taxes and Charges Template, resolved through the
 * SAME validator a chosen template goes through (`findDefaultPurchaseTaxTemplate` +
 * `resolvePurchaseTaxRows`, so a malformed default refuses `config-rejected` with the chosen path's
 * exact wording, naming the template — never the company, ADR-0072). Null when no ERP company is
 * configured to look one up for, or no default exists — callers treat that as "send nothing".
 */
async function resolveCurrentDefaultPurchaseTax(
  deps: ErpDispatchFactoryDeps, binding: ExternalOrgBindingRow,
): Promise<{ template: string; rows: ErpPurchaseTaxRow[] } | null> {
  const company = binding.config?.company;
  if (typeof company !== 'string' || !company) return null;
  const client: ErpClientDeps = { fetchImpl: deps.fetchImpl, apiKey: deps.apiKey, apiSecret: deps.apiSecret,
    baseUrl: binding.site_url, rateLimiter: deps.rateLimiter };
  const template = await findDefaultPurchaseTaxTemplate(client, company);
  if (!template) return null;
  return { template, rows: await resolvePurchaseTaxRows(client, company, template) };
}

/** #915 fix round — the replay gate: validate the current default, write NOTHING anywhere. */
async function validateCurrentDefaultPurchaseTaxTemplate(
  deps: ErpDispatchFactoryDeps, binding: ExternalOrgBindingRow,
): Promise<void> {
  await resolveCurrentDefaultPurchaseTax(deps, binding);
}

/**
 * #915 — the create-naming-neither path: resolve the ERP company's default Purchase Taxes and Charges Template through
 * the same validator a chosen template goes through, so a malformed default is refused BEFORE the ERP write instead of
 * by the database mirror after the bill posted. The refusals and wording are the chosen path's own (`config-rejected`,
 * naming the template). No default — or no company configured to look one up for — sends nothing, exactly as before.
 */
async function sendDefaultPurchaseTaxTemplate(
  deps: ErpDispatchFactoryDeps, binding: ExternalOrgBindingRow, record: Record<string, unknown>,
): Promise<void> {
  const resolved = await resolveCurrentDefaultPurchaseTax(deps, binding);
  if (!resolved) return;
  record.taxTemplate = resolved.template;
  record.taxes = resolved.rows;
}

import { supabase } from '@/src/lib/supabase/client';
import { nullableArg } from './nullableArg';
import { toAppError } from '@/src/lib/appError';
import { likeAny, likeContains } from '@/src/lib/postgrestLike';
import { fetchAllRowsByKeyset, fetchAllPages } from '@/src/lib/pagedRead';
import type { Json } from '@/src/lib/supabase/database.types';
import { maskSelection, priceSource } from '@/src/lib/priceReadPath';

/**
 * Subcontractor progress certificates, the rate card and backcharges (#2584, migrations 1135 to 1138).
 *
 * The database derives, freezes and approves; this module only carries the request. org_id is never sent (RLS and
 * triggers stamp it); no quantity or amount is ever sent (the server derives them, FR-SPC-005). A refusal keeps its
 * Postgres code (`42501` not allowed or a separation-of-duties refusal, `23514` rule, `23505` already certified or
 * billed, `SC001` the cap) so `certificateErrorKey` can name it.
 */

export type CertificateStatus = 'draft' | 'submitted' | 'returned' | 'approved' | 'billed' | 'cancelled';

export interface CertificateRow {
  id: string;
  po_id: string;
  procurement_id: string;
  project_id: string;
  work_order_id: string;
  vendor_company_id: string;
  currency: string;
  period_start: string;
  period_end: string;
  status: CertificateStatus;
  prepared_by: string;
  submitted_by: string | null;
  approved_by: string | null;
  gross: number | null;
  backcharge_total: number | null;
  net: number | null;
  invoice_id: string | null;
  bill_refusal: string | null;
  acceptance_id: string | null;
  returned_reason: string | null;
  cancel_reason: string | null;
  created_at: string;
}

export type ExcludedReason =
  | 'report_superseded' | 'report_not_validated' | 'not_vendor_crew' | 'item_not_on_po' | 'already_certified' | 'deselected'
  | 'unrated_no_rate' | 'unrated_currency' | 'unrated_unit' | 'unrated_above_po_rate';

export interface CertificateLine {
  boq_item_id: string;
  item_code: string;
  unit: string;
  measured_quantity: number;
  rate: number;
  po_rate: number;
  amount: number;
  po_qty?: number;
  verified?: number;
  billed?: number;
  certified_to_date?: number;
  cap_ok?: boolean;
  verified_short?: boolean;
}

export interface ExcludedSource {
  work_date: string;
  work_order_line_id: string;
  crew_id: string | null;
  boq_item_id: string;
  item_code: string;
  quantity: number;
  reason: ExcludedReason;
  certificate_id?: string | null;
  period_start?: string | null;
}

export interface CertificateBackcharge { id: string; amount: number; reason_code: string; reason_text: string | null; held: boolean }

export interface MeasuredDay { work_date: string; work_order_line_id: string; crew_id: string; boq_item_id: string; quantity: number }

export interface CertificateDerived {
  lines: CertificateLine[];
  /** Draft and returned only: the measured days behind the lines, each of which can be set aside. */
  tuples?: MeasuredDay[];
  excluded: ExcludedSource[];
  unrated: Array<{ boq_item_id: string; item_code: string; measured_quantity: number; reason: ExcludedReason }>;
  backcharges: CertificateBackcharge[];
  gross: number;
  backcharge_total: number;
  net: number;
}

export interface CertificateView { certificate: CertificateRow; derived: CertificateDerived }

export interface BillResult { status: 'billed' | 'refused'; invoice_id?: string; payable?: number; code?: string; message?: string }

export interface RateLineRow {
  id: string;
  vendor_company_id: string;
  boq_item_id: string;
  unit: string;
  rate: number;
  currency: string;
  effective_from: string;
  effective_to: string | null;
  version: number;
  /** The contract item's code and name, when the read may see the item. */
  boq_items?: { item_code: string; description: string } | null;
}

export interface BackchargeRow {
  id: string;
  vendor_company_id: string;
  project_id: string;
  work_order_id: string | null;
  currency: string;
  amount: number;
  reason_code: string;
  reason_text: string | null;
  claimed_by_certificate_id: string | null;
  archived_at: string | null;
}

export interface OpenBackchargeScope {
  vendorId: string;
  projectId: string;
  currency: string;
  workOrderId: string;
}

export interface SubcontractPoOption { po_id: string; po_number: string | null; title: string; project_id: string | null; vendor_id: string | null; work_order_id: string | null; currency: string }

export interface CertificateFilters { status?: CertificateStatus | ''; offset?: number; pageSize?: number }
export const CERTIFICATE_PAGE_SIZE = 50;

interface RpcErrorLike { message: string; code?: string; details?: string | null }
function throwRpc(error: RpcErrorLike): never {
  throw toAppError(error);
}

const CERT_COLUMNS = 'id, po_id, procurement_id, project_id, work_order_id, vendor_company_id, currency, period_start, period_end, status, prepared_by, submitted_by, approved_by, gross, backcharge_total, net, invoice_id, bill_refusal, acceptance_id, returned_reason, cancel_reason, created_at';

/** One bounded page (stable order, newest period first); `hasMore` tells the screen to offer the next page. */
export async function listCertificates(filters: CertificateFilters = {}): Promise<{ rows: CertificateRow[]; hasMore: boolean }> {
  const offset = filters.offset ?? 0;
  const pageSize = filters.pageSize ?? CERTIFICATE_PAGE_SIZE;
  let query = supabase.from('subcontract_certificates').select(CERT_COLUMNS);
  if (filters.status) query = query.eq('status', filters.status);
  const { data, error } = await query
    .order('period_start', { ascending: false }).order('id', { ascending: false })
    .range(offset, offset + pageSize);
  if (error) throwRpc(error);
  // `status` is a text column whose domain the database CHECK owns; the generated type says `string`.
  const rows = (data ?? []).map((r) => ({ ...r, status: r.status as CertificateStatus }));
  return { rows: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
}

export async function getCertificateView(id: string): Promise<CertificateView> {
  const { data, error } = await supabase.rpc('subcontract_certificate_view', { p_certificate: id });
  if (error) throwRpc(error);
  // `subcontract_certificate_view` is declared `returns jsonb`, so the generated type is `Json` and this shape is
  // stated here, not by the compiler (see scripts/check-typed-dals.mjs).
  return data as unknown as CertificateView;
}

export async function prepareCertificate(poId: string, periodStart: string): Promise<string> {
  const { data, error } = await supabase.rpc('prepare_subcontract_certificate', { p_po_id: poId, p_period_start: periodStart });
  if (error) throwRpc(error);
  return String(data);
}

export async function submitCertificate(id: string): Promise<void> {
  const { error } = await supabase.rpc('submit_subcontract_certificate', { p_certificate: id });
  if (error) throwRpc(error);
}

export async function returnCertificate(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('return_subcontract_certificate', { p_certificate: id, p_reason: reason });
  if (error) throwRpc(error);
}

export async function approveCertificate(id: string): Promise<void> {
  const { error } = await supabase.rpc('approve_subcontract_certificate', { p_certificate: id });
  if (error) throwRpc(error);
}

export async function cancelCertificate(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_subcontract_certificate', { p_certificate: id, p_reason: reason });
  if (error) throwRpc(error);
}

export interface BillCertificateInput { certificateId: string; invoiceDate: string; referenceNumber?: string | null }
export async function billCertificate(input: BillCertificateInput): Promise<BillResult> {
  const { data, error } = await supabase.rpc('bill_subcontract_certificate', {
    p_certificate: input.certificateId, p_invoice_date: input.invoiceDate,
    ...(input.referenceNumber ? { p_reference_number: input.referenceNumber } : {}),
  });
  if (error) throwRpc(error);
  // `bill_subcontract_certificate` is declared `returns jsonb` (same reason as the certificate view above).
  return data as unknown as BillResult;
}

export async function setDeselection(input: {
  certificateId: string; workDate: string; workOrderLineId: string; crewId: string; deselect: boolean; reason?: string | null;
}): Promise<void> {
  const { error } = await supabase.rpc('set_certificate_deselection', {
    p_certificate: input.certificateId, p_work_date: input.workDate, p_work_order_line: input.workOrderLineId, p_crew: input.crewId,
    p_deselect: input.deselect, ...(input.reason ? { p_reason: input.reason } : {}),
  });
  if (error) throwRpc(error);
}

export async function prepareCertificateAcceptance(certificateId: string): Promise<string> {
  const { data, error } = await supabase.rpc('prepare_certificate_acceptance', { p_certificate: certificateId });
  if (error) throwRpc(error);
  return String(data);
}

export interface RecordBackchargeInput {
  vendorId: string; projectId: string; workOrderId?: string | null; amount: number; currency: string; reasonCode: string; reasonText?: string | null;
}
export async function recordBackcharge(input: RecordBackchargeInput): Promise<string> {
  const { data, error } = await supabase.rpc('record_subcontract_backcharge', {
    p_vendor: input.vendorId, p_project: input.projectId, p_amount: input.amount, p_currency: input.currency, p_reason_code: input.reasonCode,
    // `p_work_order` has no DEFAULT, so it is always sent; null is the database's own "not tied to a work order"
    // (the definer tests `p_work_order is null`). `p_reason_text` keeps its DEFAULT null, so it is sent only when given.
    p_work_order: nullableArg(input.workOrderId ?? null), ...(input.reasonText ? { p_reason_text: input.reasonText } : {}),
  });
  if (error) throwRpc(error);
  return String(data);
}

export async function setCertificateBackcharge(certificateId: string, backchargeId: string, include: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_certificate_backcharge', { p_certificate: certificateId, p_backcharge: backchargeId, p_include: include });
  if (error) throwRpc(error);
}

/** Available backcharges in the certificate's scope. RLS still restricts the caller's rows. */
export async function listOpenBackcharges({ vendorId, projectId, currency, workOrderId }: OpenBackchargeScope): Promise<BackchargeRow[]> {
  // The OR expression contains a certificate work-order UUID, never picker search text.
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(workOrderId)) throw new Error('Invalid work order ID');
  const rows = await fetchAllRowsByKeyset<BackchargeRow & { created_at: string }>((afterId, limit) => {
    let query = supabase.from('subcontract_backcharges')
      .select('id, vendor_company_id, project_id, work_order_id, currency, amount, reason_code, reason_text, claimed_by_certificate_id, archived_at, created_at')
      .eq('vendor_company_id', vendorId).eq('project_id', projectId).eq('currency', currency)
      .is('archived_at', null).is('claimed_by_certificate_id', null)
      .or(`work_order_id.is.null,work_order_id.eq.${workOrderId}`)
      .order('id', { ascending: true });
    if (afterId !== null) query = query.gt('id', afterId);
    return query.limit(limit);
  });
  rows.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));
  return rows.map(({ created_at: _createdAt, ...row }) => row);
}

/** The rate card (FR-SPC-001/003): RLS decides which vendors a role sees. */
export async function listRateLines(vendorId?: string): Promise<RateLineRow[]> {
  // Every page, then the card's own order (vendor, item, newest version first): a fixed limit hid the lines past it with no sign.
  const rows = (await fetchAllRowsByKeyset((afterId, limit) => {
    let query = supabase.from('subcontractor_rate_lines')
      .select('id, vendor_company_id, boq_item_id, unit, rate, currency, effective_from, effective_to, version, boq_items(item_code, description)')
      .order('id', { ascending: true });
    if (vendorId) query = query.eq('vendor_company_id', vendorId);
    if (afterId !== null) query = query.gt('id', afterId);
    return query.limit(limit);
  })) as unknown as RateLineRow[];
  return rows.sort((a, b) => a.vendor_company_id.localeCompare(b.vendor_company_id) || a.boq_item_id.localeCompare(b.boq_item_id) || b.version - a.version);
}

export interface SetRateInput { vendorId: string; boqItemId: string; unit: string; rate: number; currency: string; effectiveFrom: string; effectiveTo?: string | null }
export async function setRate(input: SetRateInput): Promise<string> {
  const { data, error } = await supabase.rpc('set_subcontractor_rate', {
    p_vendor: input.vendorId, p_boq_item: input.boqItemId, p_unit: input.unit, p_rate: input.rate, p_currency: input.currency,
    p_effective_from: input.effectiveFrom, ...(input.effectiveTo ? { p_effective_to: input.effectiveTo } : {}),
  });
  if (error) throwRpc(error);
  return String(data);
}

const SUBCONTRACT_PO_SELECT = 'id, po_number, work_order_id, currency, procurements!purchase_orders_procurement_id_fkey!inner(title, project_id, vendor_id, is_subcontract)';

type SubcontractPoReadRow = {
  id: string;
  po_number: string | null;
  work_order_id: string | null;
  currency: string;
  procurements: { title: string; project_id: string | null; vendor_id: string | null; is_subcontract: boolean }
    | Array<{ title: string; project_id: string | null; vendor_id: string | null; is_subcontract: boolean }>
    | null;
};

function mapSubcontractPoRows(data: unknown): SubcontractPoOption[] {
  return ((data ?? []) as SubcontractPoReadRow[]).map((r) => {
    const p = Array.isArray(r.procurements) ? r.procurements[0] : r.procurements;
    return { po_id: r.id, po_number: r.po_number, title: p?.title ?? '', project_id: p?.project_id ?? null, vendor_id: p?.vendor_id ?? null, work_order_id: r.work_order_id, currency: r.currency };
  });
}

/** Subcontract purchases that have an issued PO, for the "new certificate" picker. */
export async function listSubcontractPos(): Promise<SubcontractPoOption[]> {
  const data = await fetchAllPages((from, to) => supabase.from(priceSource('purchase_orders') as 'purchase_orders')
    .select(maskSelection(SUBCONTRACT_PO_SELECT))
    .eq('procurements.is_subcontract', true).order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, to));
  return mapSubcontractPoRows(data);
}

export const SUBCONTRACT_PO_SEARCH_PAGE_SIZE = 25;

// Match PostgreSQL timestamptz ordering across offsets without losing sub-millisecond precision.
function instantMicros(value: string): number {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!m) return Date.parse(value) * 1000;
  return Date.parse(`${m[1]}T${m[2]}${m[4]}`) * 1000 + Number((m[3] ?? '').padEnd(6, '0').slice(0, 6));
}

// Two UUID filters share the URL budget, one for projects and one for title matches.
const FILTER_IDS = 64;
function idChunks(ids: string[]): string[][] {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += FILTER_IDS) parts.push(ids.slice(i, i + FILTER_IDS));
  return parts;
}

/**
 * One server-searched page of the subcontract purchase-order picker: the same select and scope as
 * `listSubcontractPos`, narrowed on the SERVER by PO number or procurement title before the range,
 * so a match beyond page one is found without downloading the list. `projectIds` narrows to those
 * projects (an empty list returns no rows, never all). Order is created_at desc then id (a total
 * order, so an OFFSET page cannot repeat or skip a row). One extra row is read to learn `hasMore`.
 * RLS decides what is readable; a read error throws and is never an empty page.
 */
export async function searchSubcontractPos(
  input: { query: string; offset: number; projectIds?: readonly string[] },
): Promise<{ rows: SubcontractPoOption[]; hasMore: boolean }> {
  if (input.projectIds !== undefined && input.projectIds.length === 0) return { rows: [], hasMore: false };
  const term = input.query.trim();
  const scopes = input.projectIds ? idChunks([...new Set(input.projectIds)]) : [undefined];
  const titleIds: string[][] = [];
  for (const scope of scopes) {
    const matches = term ? await fetchAllRowsByKeyset<{ id: string }>((afterId, limit) => {
      let titles = supabase.from(priceSource('procurements') as 'procurements').select('id')
        .eq('is_subcontract', true).ilike('title', likeContains(term))
        .order('id', { ascending: true });
      if (scope) titles = titles.in('project_id', scope);
      if (afterId !== null) titles = titles.gt('id', afterId);
      return titles.limit(limit);
    }) : [];
    titleIds.push(matches.map(({ id }) => id));
  }

  // A single query can page directly. With multiple filters the global page may
  // come entirely from one group, so read each prefix through the extra row.
  const merge = scopes.length > 1 || titleIds[0].length > FILTER_IDS;
  const start = merge ? 0 : input.offset;
  const end = input.offset + SUBCONTRACT_PO_SEARCH_PAGE_SIZE;
  const rows = new Map<string, SubcontractPoReadRow & { created_at: string }>();
  for (const [index, scope] of scopes.entries()) {
    const groups = idChunks(titleIds[index]);
    if (!groups.length) groups.push([]);
    for (const [part, ids] of groups.entries()) {
      for (let from = start; from <= end; from += 500) {
        const to = Math.min(end, from + 499);
        let q = supabase.from(priceSource('purchase_orders') as 'purchase_orders')
          .select(maskSelection('created_at, ' + SUBCONTRACT_PO_SELECT))
          .eq('procurements.is_subcontract', true);
        if (scope) q = q.in('procurements.project_id', scope);
        if (term && part === 0) {
          const number = `po_number.ilike.${likeAny(term)}`;
          q = q.or(ids.length ? `${number},procurement_id.in.(${ids.join(',')})` : number);
        } else if (part > 0) {
          q = q.in('procurement_id', ids);
        }
        const { data, error } = await q.order('created_at', { ascending: false })
          .order('id', { ascending: true }).range(from, to);
        if (error) throwRpc(error);
        const page = (data ?? []) as unknown as Array<SubcontractPoReadRow & { created_at: string }>;
        for (const row of page) rows.set(row.id, row);
        if (page.length < to - from + 1) break;
      }
    }
  }
  const ordered = [...rows.values()];
  if (merge) ordered.sort((a, b) =>
    instantMicros(b.created_at) - instantMicros(a.created_at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const page = ordered.slice(input.offset - start, end - start + 1);
  return { rows: mapSubcontractPoRows(page.slice(0, SUBCONTRACT_PO_SEARCH_PAGE_SIZE)), hasMore: page.length > SUBCONTRACT_PO_SEARCH_PAGE_SIZE };
}

/** One bounded read of a subcontract PO by id, with the picker's same select, so a chosen PO stays named off the current page. */
export async function getSubcontractPoById(id: string): Promise<SubcontractPoOption | null> {
  const { data, error } = await supabase.from(priceSource('purchase_orders') as 'purchase_orders')
    .select(maskSelection(SUBCONTRACT_PO_SELECT))
    .eq('id', id)
    .eq('procurements.is_subcontract', true)
    .limit(1);
  if (error) throwRpc(error);
  return mapSubcontractPoRows(data)[0] ?? null;
}

/** Re-export for callers that need the raw JSON type. */
export type { Json };

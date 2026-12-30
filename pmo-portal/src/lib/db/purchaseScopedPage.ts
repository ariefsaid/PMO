import { PURCHASE_BATCH_SIZE, PURCHASE_PAGE_SIZE as PAGE_SIZE } from '../purchasePageSizes';
import { toAppError } from '@/src/lib/appError';
import { mapBounded } from '@/src/lib/pagedRead';
import { supabase } from '@/src/lib/supabase/client';
import { attachRawApprovalRoutes } from './approvalRoutes';
import type { ProcurementWithRefs } from './procurements';

export interface PurchasePageFilters {
  tab?: string; q?: string; status?: string; statusMode?: 'exact' | 'group'; project?: string;
  supplier?: string; raisedBy?: string; category?: string; stage?: string; next?: string;
}
export interface PurchasePageCursor { createdAt: string; id: string }
export interface PurchasePageTotal {
  currency: string; status: string; count: number; known_amount: number | null; unknown_count: number;
  unpaid_known_amount: number | null; unpaid_unknown_count: number; pay_known_amount: number | null; pay_unknown_count: number;
  needs_known_amount: number | null; needs_unknown_count: number;
}
export interface PurchaseScopedPage {
  setRevision: string;
  rows: ProcurementWithRefs[]; total: number; filteredTotal: number; needsYouTotal: number;
  mayOrder: boolean; mayReadAllCases: boolean; totals: PurchasePageTotal[];
  filteredTotals: PurchasePageTotal[]; needsYouTotals: PurchasePageTotal[];
}
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const amount = (value: unknown): boolean => value === null || (typeof value === 'number' && Number.isFinite(value));
const nullableString = (value: unknown): boolean => value === null || typeof value === 'string';
const nullableObject = (value: unknown): boolean => value === null || isRecord(value);
type ScopedDocument = { doctype: string; doc_date: string | null; grand_total: number | null; outstanding_amount: number | null };
function validRow(row: unknown): row is ProcurementWithRefs & { erp_documents: ScopedDocument[] } {
  return isRecord(row) && typeof row.id === 'string' && typeof row.created_at === 'string' && typeof row.status === 'string'
    && Number.isFinite(Date.parse(row.created_at)) && typeof row.title === 'string' && typeof row.currency === 'string' && amount(row.total_value)
    && nullableString(row.project_id) && nullableString(row.vendor_id) && nullableString(row.requested_by_id)
    && nullableObject(row.project) && nullableObject(row.vendor) && nullableObject(row.requested_by)
    && Array.isArray(row.erp_documents) && row.erp_documents.every((doc: unknown) => isRecord(doc) &&
      typeof doc.doctype === 'string' && nullableString(doc.doc_date) && amount(doc.grand_total) && amount(doc.outstanding_amount))
    && ['purchase_requests', 'purchase_orders', 'procurement_invoices', 'payments', 'receipts', 'status_events']
      .every((key) => Array.isArray(row[key]));
}
function validTotals(value: unknown, expected: number): value is PurchasePageTotal[] {
  if (!Array.isArray(value)) return false;
  let rows = 0;
  for (const item of value) {
    if (!isRecord(item) || typeof item.currency !== 'string' || typeof item.status !== 'string' || !count(item.count)
        || !count(item.unknown_count) || !count(item.unpaid_unknown_count) || !count(item.pay_unknown_count) || !count(item.needs_unknown_count)
        || !amount(item.known_amount) || !amount(item.unpaid_known_amount) || !amount(item.pay_known_amount) || !amount(item.needs_known_amount)
        || item.unknown_count > item.count || item.unpaid_unknown_count > item.count || item.pay_unknown_count > item.count || item.needs_unknown_count > item.count) return false;
    rows += item.count;
  }
  return rows === expected;
}

/** One caller-scoped page. A missing total or a malformed page is an error, never an empty list. */
export async function getPurchaseScopedPage(input: { cursor?: PurchasePageCursor; filters?: PurchasePageFilters; remainder?: boolean } = {}, client: typeof supabase = supabase, signal?: AbortSignal): Promise<PurchaseScopedPage> {
  signal?.throwIfAborted();
  const remainder = Boolean(input.cursor && input.remainder);
  const call = client.rpc('purchase_list_page', {
    ...(input.cursor ? { p_after_created_at: input.cursor.createdAt, p_after_id: input.cursor.id } : {}),
    p_filters: { ...input.filters, ...(remainder ? { remainder: true } : {}) },
  });
  const { data: payload, error } = await (signal ? call.abortSignal(signal) : call);
  signal?.throwIfAborted();
  if (error) throw toAppError(error);
  const data: unknown = payload;
  if (!isRecord(data) || typeof data.set_revision !== 'string' || !data.set_revision.trim()
      || !Array.isArray(data.rows) || data.rows.length > (remainder ? PURCHASE_BATCH_SIZE : PAGE_SIZE) || !count(data.total) || !count(data.filtered_total)
      || !count(data.needs_you_total) || typeof data.may_order !== 'boolean' || typeof data.may_read_all_cases !== 'boolean'
      || data.filtered_total > data.total || data.needs_you_total > data.total || data.rows.length > data.filtered_total
      || !validTotals(data.totals, data.total) || !validTotals(data.filtered_totals, data.filtered_total) || !validTotals(data.needs_you_totals, data.needs_you_total)
      || !Array.isArray(data.approval_routes)
      || !data.rows.every(validRow)
      || (!input.cursor && data.rows.length < PAGE_SIZE && data.rows.length !== data.filtered_total)) {
    throw new Error('Purchase page unavailable');
  }
  const rows = data.rows.map(({ erp_documents, ...row }) => ({
    ...row,
    linkedPurchaseDocuments: erp_documents.map(doc => ({
      procurementId: row.id, doctype: doc.doctype, docDate: doc.doc_date, grandTotal: doc.grand_total, outstanding: doc.outstanding_amount,
    })),
  }));
  if (new Set(rows.map((row) => row.id)).size !== rows.length) throw new Error('Purchase page contains duplicate rows');
  return {
    setRevision: data.set_revision,
    rows: attachRawApprovalRoutes(rows, data.approval_routes), total: data.total, filteredTotal: data.filtered_total,
    needsYouTotal: data.needs_you_total, mayOrder: data.may_order, mayReadAllCases: data.may_read_all_cases,
    totals: data.totals, filteredTotals: data.filtered_totals, needsYouTotals: data.needs_you_totals,
  };
}

/** At most this many purchase requests in flight at once: the server works out the whole list for each one. */
const PARALLEL_BATCHES = 4;

/**
 * Every row after `from` of an unfiltered list, as one page (#2480). `purchase_list_page` takes the last row of the page
 * before, so the batches could only run one after the other. Here the start of each batch comes from a small read of the
 * view the function reads, under the same rights: every 1,000th row after `from`. The person's own list is a part of that view, so at
 * most 1,000 of its rows lie between two starts and one batch covers them; what two batches both hold is kept once.
 *
 * The revision covers every row of the list. If a purchase is added or changed on the way, the page with the other
 * revision is returned as it is, so the caller sees the change and never a mixed list.
 */
export async function getPurchaseScopedRest(first: Pick<PurchaseScopedPage, 'setRevision' | 'filteredTotal'>, from: PurchasePageCursor, loaded: number, client: typeof supabase = supabase, signal?: AbortSignal): Promise<PurchaseScopedPage> {
  const wanted = first.filteredTotal - loaded;
  const batch = (cursor: PurchasePageCursor) => getPurchaseScopedPage({ cursor, remainder: true }, client, signal);
  const offsets = Array.from({ length: Math.max(0, Math.ceil(wanted / PURCHASE_BATCH_SIZE) - 1) }, (_, i) => (i + 1) * PURCHASE_BATCH_SIZE - 1);
  const starts = (await mapBounded(offsets, PARALLEL_BATCHES, async (offset) => {
    signal?.throwIfAborted();
    const query = client.from('procurements_masked' as 'procurements').select('id, created_at')
      .or(`created_at.lt."${from.createdAt}",and(created_at.eq."${from.createdAt}",id.gt.${from.id})`)
      .order('created_at', { ascending: false }).order('id', { ascending: true }).range(offset, offset);
    const { data, error } = await (signal ? query.abortSignal(signal) : query);
    signal?.throwIfAborted();
    if (error) throw toAppError(error);
    return (data ?? []).map((row) => ({ createdAt: row.created_at, id: row.id }));
  })).flat();
  const pages = await mapBounded([from, ...starts], PARALLEL_BATCHES, batch);
  const rows = new Map<string, ProcurementWithRefs>();
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    if (page.setRevision !== first.setRevision) return page;
    for (const row of page.rows) if (!rows.has(row.id)) rows.set(row.id, row);
    // A person who sees only part of the view can have more rows after the last start than one batch holds.
    const last = page.rows.at(-1);
    if (i === pages.length - 1 && last && rows.size < wanted) pages.push(await batch({ createdAt: last.created_at, id: last.id }));
  }
  return { ...pages[0], rows: [...rows.values()] };
}

/** Fetch subsequent pages with the same scope; reject a truncated or changing set instead of exporting a partial list. */
export async function readRemainingPurchasePages(first: PurchaseScopedPage, filters: PurchasePageFilters, client: typeof supabase = supabase, signal?: AbortSignal): Promise<ProcurementWithRefs[]> {
  signal?.throwIfAborted();
  const rows: ProcurementWithRefs[] = [];
  const seen = new Set(first.rows.map((r) => r.id));
  if (seen.size !== first.rows.length) throw new Error('Purchase list contains duplicate rows');
  let previous = first.rows;
  while ((previous.length === PAGE_SIZE || previous.length === PURCHASE_BATCH_SIZE) && seen.size < first.filteredTotal) {
    const last = previous[previous.length - 1];
    const page = await getPurchaseScopedPage({ cursor: { createdAt: last.created_at, id: last.id }, filters, remainder: first.filteredTotal - seen.size > PAGE_SIZE }, client, signal);
    if (page.setRevision !== first.setRevision || page.filteredTotal !== first.filteredTotal || page.mayOrder !== first.mayOrder || page.mayReadAllCases !== first.mayReadAllCases) {
      throw new Error('Purchase list changed while loading');
    }
    for (const row of page.rows) {
      if (seen.has(row.id)) throw new Error('Purchase list changed while loading');
      seen.add(row.id);
    }
    rows.push(...page.rows);
    previous = page.rows;
  }
  if (first.rows.length + rows.length !== first.filteredTotal) throw new Error('Purchase list incomplete');
  return rows;
}

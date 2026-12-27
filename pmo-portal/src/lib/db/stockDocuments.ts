import { supabase } from '@/src/lib/supabase/client';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { toAppError } from '@/src/lib/appError';
import type { Tables } from '@/src/lib/supabase/database.types';

export type StockDocumentKind = 'receive' | 'transfer' | 'issue' | 'return' | 'adjustment' | 'count' | 'opening';
export type StockDocumentStatus = 'Draft' | 'Posted' | 'Cancelled';
export type StockDocumentRow = Tables<'stock_documents'>;

/** Quantities and costs are decimal strings end to end (NFR-STK-007): the client never holds them as floats. */
export interface StockLineInput {
  itemId: string;
  quantity?: string;
  unitCost?: string;
  boqItemId?: string;
  sourceLineId?: string;
  countedQuantity?: string;
  direction?: 'in' | 'out';
  /** A receipt's quality check: how many of the received quantity were rejected, and why. Set only on a receipt line; the passed part is the rest. */
  rejected?: string;
  rejectNote?: string;
}
export interface StockDocumentInput {
  kind: StockDocumentKind;
  warehouseId: string;
  toWarehouseId?: string;
  projectId?: string;
  workOrderId?: string | null;
  procurementId?: string;
  reason?: string;
  note?: string;
  /** A count's client form number (#3140); an empty string clears it on a draft save. */
  externalRef?: string;
  occurredOn?: string;
  lines: StockLineInput[];
}

const defined = (o: Record<string, unknown>): Record<string, string | null> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Record<string, string | null>;
const header = (i: StockDocumentInput) => defined({
  kind: i.kind, warehouse_id: i.warehouseId, to_warehouse_id: i.toWarehouseId, project_id: i.projectId,
  work_order_id: i.workOrderId, procurement_id: i.procurementId, reason: i.reason, note: i.note, external_ref: i.externalRef, occurred_on: i.occurredOn,
});
const lines = (i: StockDocumentInput) => i.lines.map((l) => defined({
  item_id: l.itemId, quantity: l.quantity, unit_cost: l.unitCost, boq_item_id: l.boqItemId,
  source_line_id: l.sourceLineId, counted_quantity: l.countedQuantity, direction: l.direction,
  rejected: l.rejected, reject_note: l.rejectNote,
}));

/** `clientRequestId` is stable across retries of one submit (FR-STK-015), so a replay returns the same document. */
export async function createStockDocument(input: StockDocumentInput, opts: { post: boolean; clientRequestId: string }): Promise<string> {
  const { data, error } = await supabase.rpc('create_stock_document', {
    p_header: header(input), p_lines: lines(input), p_post: opts.post, p_client_request_id: opts.clientRequestId,
  });
  if (error) throw toAppError(error);
  return data as string;
}
export async function saveStockDraft(documentId: string, input: StockDocumentInput): Promise<void> {
  const { error } = await supabase.rpc('save_stock_draft', { p_document_id: documentId, p_header: header(input), p_lines: lines(input) });
  if (error) throw toAppError(error);
}
/** `revision` is the one the approver reviewed (FR-STK-062): a write-off whose draft changed since is refused STK_STALE. */
export async function postStockDocument(documentId: string, revision?: number): Promise<void> {
  const { error } = await supabase.rpc('post_stock_document', { p_document_id: documentId, ...(revision === undefined ? {} : { p_expected_revision: revision }) });
  if (error) throw toAppError(error);
}
/** Where a connected document's Odoo command stands (the outbox row, readable by every active member of the org) and what Odoo reported (the evidence mirror). */
export interface StockErpState {
  command: { id: string; state: 'pending' | 'committing' | 'committed' | 'quarantined' | 'held' | 'failed' | 'confirmed' } | null;
  mirror: {
    state: 'pending' | 'held' | 'failed' | 'stale' | 'confirmed'; exception: string | null; externalId: string | null;
    /** The transfer's name in Odoo (what a person searches for), when it is known. */
    externalReference: string | null;
    completedQuantity: string | null; currency: string | null;
    /** Odoo's valuation of the movement: only for roles that see stock costs (the database withholds it), else null. */
    completedValue: string | null;
  } | null;
}
export async function getStockErpState(documentId: string): Promise<StockErpState> {
  const [command, mirror] = await Promise.all([
    supabase.from('external_command_outbox').select('id, state').eq('domain', 'inventory').eq('pmo_record_id', documentId).maybeSingle(),
    // The valuation column is not granted to members: the value comes from `get_stock_erp_value`, which answers only the cost roles.
    supabase.from('stock_erp_mirror').select('state, exception, external_id, external_reference, completed_quantity, currency').eq('stock_document_id', documentId).maybeSingle(),
  ]);
  if (command.error) throw toAppError(command.error);
  if (mirror.error) throw toAppError(mirror.error);
  const m = mirror.data as { state: string; exception: string | null; external_id: string | null; external_reference: string | null; completed_quantity: number | string | null; currency: string | null } | null;
  let completedValue: string | null = null;
  if (m?.state === 'confirmed') {
    const value = await supabase.rpc('get_stock_erp_value', { p_document_id: documentId });
    if (value.error) throw toAppError(value.error);
    completedValue = value.data === null || value.data === undefined ? null : String(value.data);
  }
  return {
    command: command.data as StockErpState['command'],
    mirror: m && {
      state: m.state as NonNullable<StockErpState['mirror']>['state'], exception: m.exception, externalId: m.external_id, externalReference: m.external_reference,
      completedQuantity: m.completed_quantity === null ? null : String(m.completed_quantity), completedValue, currency: m.currency,
    },
  };
}
/** Admin only: `release_outbox_hold` re-checks org, role and standing; the row must be an inventory command. */
export async function releaseStockHold(commandId: string): Promise<void> {
  const { error } = await supabase.rpc('release_outbox_hold', { p_outbox_id: commandId, p_reason: 'Released from the stock document page', p_expected_domain: 'inventory' });
  if (error) throw toAppError(error);
}
export async function cancelStockDocument(documentId: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_stock_document', { p_document_id: documentId });
  if (error) throw toAppError(error);
}

const DOC_COLS = 'id, number, kind, status, revision, warehouse_id, to_warehouse_id, project_id, work_order_id, procurement_id, reason, note, external_ref, occurred_on, created_by, created_at, posted_by, posted_at, cancelled_at';
const DOC_LIST_SELECT = `${DOC_COLS}, warehouse:stock_warehouses!warehouse_id(code,name), to_warehouse:stock_warehouses!to_warehouse_id(code,name), project:projects(name), author:profiles!created_by(full_name)`;

export interface StockDocumentListRow {
  id: string; number: string; kind: StockDocumentKind; status: StockDocumentStatus; revision: number;
  warehouse_id: string; to_warehouse_id: string | null; project_id: string | null; work_order_id?: string | null; external_ref?: string | null; occurred_on: string; created_by: string; created_at: string;
  warehouse: { code: string; name: string } | null; to_warehouse: { code: string; name: string } | null;
  project: { name: string } | null; author: { full_name: string } | null;
}
export interface StockDocumentFilters {
  kind?: StockDocumentKind; status?: StockDocumentStatus; warehouseId?: string; projectId?: string;
  limit?: number; before?: { createdAt: string; id: string };
}

/** Newest first, keyset on (created_at, id). Never `select *`: `unit_cost` is not column-granted on the line table. */
export async function listStockDocuments(f: StockDocumentFilters = {}): Promise<StockDocumentListRow[]> {
  let q = supabase.from('stock_documents').select(DOC_LIST_SELECT).order('created_at', { ascending: false }).order('id', { ascending: false });
  if (f.kind) q = q.eq('kind', f.kind);
  if (f.status) q = q.eq('status', f.status);
  if (f.warehouseId) q = q.eq('warehouse_id', f.warehouseId);
  if (f.projectId) q = q.eq('project_id', f.projectId);
  if (f.before) q = q.or(`created_at.lt.${f.before.createdAt},and(created_at.eq.${f.before.createdAt},id.lt.${f.before.id})`);
  const { data, error } = await q.limit(Math.min(Math.max(f.limit ?? 50, 1), 100));
  if (error) throw toAppError(error);
  return (data ?? []) as StockDocumentListRow[];
}

/** Exact count of the same active filters as the list; pagination cursors do not narrow the result total. */
export async function countStockDocuments(f: StockDocumentFilters = {}): Promise<number | undefined> {
  let q = supabase.from('stock_documents').select('id', { count: 'exact', head: true });
  if (f.kind) q = q.eq('kind', f.kind);
  if (f.status) q = q.eq('status', f.status);
  if (f.warehouseId) q = q.eq('warehouse_id', f.warehouseId);
  if (f.projectId) q = q.eq('project_id', f.projectId);
  const { count, error } = await q;
  if (error) throw toAppError(error);
  return count ?? undefined;
}

export interface StockDocumentLine {
  id: string; line_no: number; item_id: string;
  quantity: string | null; counted_quantity: string | null; expected_quantity: string | null;
  direction: 'in' | 'out' | null; boq_item_id: string | null; source_line_id: string | null;
  /** A receipt's quality check: null when the line carries none. */
  qty_rejected: string | null; reject_note: string | null;
  /** `tag` is the organisation's own tag for the item (its word for client-supplied stock); null on an ordinary item. */
  item: { code: string; name: string; tag?: { name: string } | null; unit: { code: string; whole_only: boolean } } | null;
}
export interface StockDocumentDetail extends StockDocumentListRow {
  procurement_id: string | null; reason: string | null; note: string | null; posted_by: string | null; posted_at: string | null; cancelled_at: string | null;
  /** The work order the document names, read with the document (RLS decides; null when absent or unreadable): the record page needs only its number and title. */
  work_order?: { id: string; wo_number: string | null; title: string } | null;
  lines: StockDocumentLine[];
}
const LINE_SELECT = 'stock_document_lines(id, line_no, item_id, quantity, counted_quantity, expected_quantity, direction, boq_item_id, source_line_id, qty_rejected, reject_note, item:stock_items(code,name,tag:stock_tags(name),unit:stock_units(code,whole_only)))';
const dec = (v: unknown) => (v === null || v === undefined ? null : String(v));

export async function getStockDocument(id: string): Promise<StockDocumentDetail | null> {
  const { data, error } = await supabase.from('stock_documents').select(`${DOC_LIST_SELECT}, work_order:work_orders!work_order_id(id,wo_number,title), ${LINE_SELECT}`).eq('id', id).maybeSingle();
  if (error) throw toAppError(error);
  if (!data) return null;
  const { stock_document_lines: ls, ...doc } = data as StockDocumentDetail & { stock_document_lines: StockDocumentLine[] };
  const lines = [...(ls ?? [])].sort((a, b) => a.line_no - b.line_no)
    .map((l) => ({ ...l, quantity: dec(l.quantity), counted_quantity: dec(l.counted_quantity), expected_quantity: dec(l.expected_quantity), qty_rejected: dec(l.qty_rejected) }));
  return { ...doc, lines };
}

export interface StockLineCost { lineId: string; hasCost: boolean; unitCost?: string }
/** Line unit costs of one document (FR-STK-063): `unitCost` only at rank >= 20; `hasCost` for everyone. */
export async function getStockDocumentCosts(documentId: string): Promise<StockLineCost[]> {
  const { data, error } = await supabase.rpc('get_stock_document_costs', { p_document_id: documentId });
  if (error) throw toAppError(error);
  return ((data ?? []) as Array<{ line_id: string; has_cost: boolean; unit_cost?: string }>)
    .map((c) => ({ lineId: c.line_id, hasCost: c.has_cost, unitCost: c.unit_cost }));
}

export interface IssuableWorkItem { id: string; line_no: number | null; item_code: string; description: string; unit: string | null }
/**
 * Work items of a project to issue material to. Never the rate: an Engineer storekeeper must not receive prices here.
 *
 * ⚑ #1774 — one project's whole BOQ, so it pages: past 1,000 lines the picker silently omitted
 * the tail (the work item existed, but could not be chosen). Ordered by (line_no, item_code, id) —
 * the `id` tiebreak makes the order TOTAL, which a paged scan requires; row order and columns are
 * otherwise unchanged.
 */
export async function listIssuableWorkItems(projectId: string): Promise<IssuableWorkItem[]> {
  return fetchAllPages<IssuableWorkItem>((from, to) =>
    supabase.from('boq_items').select('id, line_no, item_code, description, unit')
      .eq('project_id', projectId)
      .order('line_no').order('item_code').order('id', { ascending: true })
      .range(from, to),
  );
}

export interface IssueLineRow {
  id: string; item_id: string; quantity: string; boq_item_id: string | null;
  item: { code: string; name: string; unit: { code: string } } | null;
  boq: { item_code: string; description: string } | null;
  document: { id: string; number: string; occurred_on: string; warehouse_id: string; work_order_id: string | null };
}
/** A line as the API returns it: the quantity is a number until it is made text. */
type IssueLineRead = Omit<IssueLineRow, 'quantity'> & { quantity: number | null };
export interface IssueLinePageFilter {
  projectId: string;
  /** Issue number, material code or material name contains this text (case-insensitive), matched on the server. */
  search?: string;
  /** Only these lines (the labels of what the form already holds). A line that is no longer eligible is absent. */
  ids?: string[];
  /** Keyset cursor: only lines with an id below this one (the last id of the previous page). */
  afterId?: string | null;
  pageSize?: number;
}
export interface IssueLinePage { rows: IssueLineRow[]; hasMore: boolean; nextCursor: string | null }

const ISSUE_LINE_COLUMNS = (inner: 'document' | 'item') =>
  `id, item_id, quantity, boq_item_id, item:stock_items${inner === 'item' ? '!inner' : ''}(code,name,unit:stock_units(code)), boq:boq_items(item_code,description), document:stock_documents!inner(id,number,occurred_on,warehouse_id,work_order_id,kind,status,project_id)` as const;

/**
 * One bounded page of the posted issue lines of one project, searched and paged on the server (#3558). Eligibility is fixed
 * here and never widens: issue documents, Posted, this project. The page is keyed on the line id (descending), not on date or
 * number, so a line is never skipped between pages. A search matches the issue number or the material code and name. Those are
 * two reads, because one filter cannot span two embedded records, and their union is cut back to one page.
 */
export async function listProjectIssueLinesPage(f: IssueLinePageFilter): Promise<IssueLinePage> {
  if (f.ids && f.ids.length === 0) return { rows: [], hasMore: false, nextCursor: null };
  const pageSize = Math.min(50, Math.max(1, Math.trunc(f.pageSize ?? 20)));
  const limit = f.ids ? Math.min(50, f.ids.length) : pageSize;
  // PostgREST filter syntax: strip the separators a typed term could smuggle in.
  const term = (f.search ?? '').trim().replace(/[,()%*]/g, ' ').trim();
  const read = async (mode: 'all' | 'number' | 'item'): Promise<IssueLineRow[]> => {
    let q = supabase.from('stock_document_lines').select(ISSUE_LINE_COLUMNS(mode === 'item' ? 'item' : 'document'))
      .eq('document.kind', 'issue').eq('document.status', 'Posted').eq('document.project_id', f.projectId);
    if (f.ids) q = q.in('id', f.ids);
    if (f.afterId) q = q.lt('id', f.afterId);
    if (mode === 'number') q = q.ilike('document.number', `%${term}%`);
    if (mode === 'item') q = q.or(`code.ilike.%${term}%,name.ilike.%${term}%`, { referencedTable: 'item' });
    const { data, error } = await q.order('id', { ascending: false }).limit(limit);
    if (error) throw toAppError(error);
    return ((data ?? []) as IssueLineRead[]).map((l) => ({ ...l, quantity: String(l.quantity) }));
  };
  const reads = term && !f.ids ? await Promise.all([read('number'), read('item')]) : [await read('all')];
  const merged = new Map<string, IssueLineRow>();
  for (const r of reads.flat()) merged.set(r.id, r);
  const sorted = [...merged.values()].sort((a, b) => (a.id < b.id ? 1 : -1));
  const rows = sorted.slice(0, limit);
  const hasMore = !f.ids && (sorted.length > limit || reads.some((r) => r.length === limit));
  return { rows, hasMore, nextCursor: hasMore && rows.length ? rows[rows.length - 1].id : null };
}

/** Posted issue lines of one project: what a Return may cite. Explicit columns only (no `unit_cost`). */
export async function listProjectIssueLines(projectId: string): Promise<IssueLineRow[]> {
  const { data, error } = await supabase
    .from('stock_document_lines')
    .select('id, item_id, quantity, boq_item_id, item:stock_items(code,name,unit:stock_units(code)), boq:boq_items(item_code,description), document:stock_documents!inner(id,number,occurred_on,warehouse_id,work_order_id,kind,status,project_id)')
    .eq('document.kind', 'issue').eq('document.status', 'Posted').eq('document.project_id', projectId)
    .order('id', { ascending: false }).limit(100);
  if (error) throw toAppError(error);
  return ((data ?? []) as IssueLineRead[]).map((l) => ({ ...l, quantity: String(l.quantity) }));
}

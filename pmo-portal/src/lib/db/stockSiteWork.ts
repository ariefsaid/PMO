/**
 * stockSiteWork.ts (#2523) — stock tags (the org's own word for client-supplied stock), attachments on stock
 * documents, and the balance per work order. Spec docs/specs/stock-site-work.spec.md. The database enforces every rule
 * (zero-cost receive, frozen tag, posted-attachment lock, paper required); this file only reads, writes and maps.
 * Quantities and money stay decimal strings (NFR-STK-007); value keys are absent for roles that do not read stock value.
 */
import { supabase } from '@/src/lib/supabase/client';
import { AppError, assertWriteLanded, toAppError } from '@/src/lib/appError';
import type { Tables } from '@/src/lib/supabase/database.types';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { ATTACHMENT_URL_SECONDS, removeRecordThenObject, signAttachmentUrl, uploadThenRecord } from '@/src/lib/attachments';
import { readMaterialProgress, type MaterialProgress } from './workOrderMaterialProgress';
import { isPositiveDecimal, subtractDecimal } from '@/src/lib/stockFormat';

export type StockTagRow = Tables<'stock_tags'>;
export type StockDocumentFileRow = Tables<'stock_document_files'>;
export interface StockTagInput { name: string; zeroCost: boolean; paperRequired: boolean }

export interface WorkOrderStockRow {
  workOrderId: string | null;           // null = movements whose document names no work order ("unassigned")
  itemId: string; itemCode: string; itemName: string; unitCode: string;
  warehouseId: string; warehouseCode: string; warehouseKind: 'central' | 'site' | 'yard' | 'staging' | 'vendor';
  tagId: string | null; tagName: string | null; zeroCost: boolean;
  receivedQty: string; movedOutQty: string; issuedQty: string; onSiteQty: string;
  receivedValue?: string; movedOutValue?: string; issuedValue?: string; onSiteValue?: string;
}

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const PAGE = 500;
const MAX_PAGES = 40;
async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let index = 0; index < MAX_PAGES; index++) {
    const { data, error } = await page(index * PAGE, (index + 1) * PAGE - 1);
    if (error) throw toAppError(error);
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE) return rows;
  }
  throw new AppError('Too many rows to list; narrow the filter.', 'STK_TOO_MANY');
}
export function listStockTags(includeArchived = false): Promise<StockTagRow[]> {
  return readAll<StockTagRow>((from, to) => {
    let q = supabase.from('stock_tags').select('*').order('name').order('id').range(from, to);
    if (!includeArchived) q = q.is('archived_at', null);
    return q;
  });
}
export async function createStockTag(i: StockTagInput): Promise<StockTagRow> {
  const { data, error } = await supabase.from('stock_tags')
    .insert({ name: i.name.trim(), zero_cost: i.zeroCost, paper_required: i.zeroCost && i.paperRequired }).select('*').single();
  if (error) throw toAppError(error);
  return data;
}
export async function updateStockTag(id: string, i: StockTagInput): Promise<void> {
  const { data, error } = await supabase.from('stock_tags')
    .update({ name: i.name.trim(), zero_cost: i.zeroCost, paper_required: i.zeroCost && i.paperRequired }).eq('id', id).select('id');
  if (error) throw toAppError(error);
  assertWriteLanded(data, 'You cannot change this tag.');
}
export async function setStockTagArchived(id: string, archived: boolean): Promise<void> {
  const { data, error } = await supabase.from('stock_tags').update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id).select('id');
  if (error) throw toAppError(error);
  assertWriteLanded(data, 'You cannot change this tag.');
}

export function listStockDocumentFiles(documentId: string): Promise<StockDocumentFileRow[]> {
  return readAll<StockDocumentFileRow>((from, to) => supabase.from('stock_document_files').select('*').eq('document_id', documentId)
    .order('created_at', { ascending: false }).order('id').range(from, to));
}
export async function addStockDocumentFile(a: { documentId: string; filePath: string; label: string | null }): Promise<StockDocumentFileRow> {
  const { data, error } = await supabase.from('stock_document_files')
    .insert({ document_id: a.documentId, file_path: a.filePath, label: a.label?.trim() || null }).select('*').single();
  if (error) throw toAppError(error);
  return data;
}
export async function deleteStockDocumentFile(id: string, filePath: string): Promise<void> {
  await removeRecordThenObject('stock-documents', filePath, async () => {
    const { data, error } = await supabase.from('stock_document_files').delete().eq('id', id).select('id');
    if (error) throw toAppError(error);
    assertWriteLanded(data, 'You cannot remove this attachment.');
  });
}
export async function archiveStockDocumentFile(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('archive_stock_document_file', { p_file_id: id, p_reason: reason });
  if (error) throw toAppError(error);
}

/** What the work order's posted issue lines can still give back (#3105): each line less the posted returns that cite it. */
export interface WorkOrderReturnSource { sourceLineId: string; itemId: string; warehouseId: string; remainingQty: string }

/**
 * The issue lines of one work order that still have something to give back, oldest first. A return document
 * cites these lines (the database caps each at issued less returned); the balance screen decides the quantities.
 */
export async function getWorkOrderReturnSources(workOrderId: string): Promise<WorkOrderReturnSource[]> {
  // Every page: a long-running work order can pass the 1,000-row response cap in issue or return lines.
  const lines = await fetchAllPages((from, to) => supabase.from('stock_document_lines')
    .select('id, line_no, item_id, quantity, document:stock_documents!inner(id, warehouse_id, occurred_on, work_order_id, kind, status)')
    .eq('document.work_order_id', workOrderId)
    .eq('document.kind', 'issue')
    .eq('document.status', 'Posted')
    .order('id')
    .range(from, to));
  const issues = [...lines].sort((a, b) => a.document.occurred_on.localeCompare(b.document.occurred_on) || a.line_no - b.line_no || a.id.localeCompare(b.id));
  if (issues.length === 0) return [];
  const returned = await fetchAllPages((from, to) => supabase.from('stock_document_lines')
    .select('id, source_line_id, quantity, document:stock_documents!inner(kind, status)')
    .in('source_line_id', issues.map((l) => l.id))
    .eq('document.kind', 'return')
    .eq('document.status', 'Posted')
    .order('id')
    .range(from, to));
  const remaining = new Map(issues.map((l) => [l.id, String(l.quantity)]));
  for (const line of returned) {
    if (!line.source_line_id) continue;
    remaining.set(line.source_line_id, subtractDecimal(remaining.get(line.source_line_id) ?? '0', String(line.quantity)));
  }
  return issues
    .map((l) => ({ sourceLineId: l.id, itemId: l.item_id, warehouseId: l.document.warehouse_id, remainingQty: remaining.get(l.id) ?? '0' }))
    .filter((l) => isPositiveDecimal(l.remainingQty));
}

/** Per work order (or, with a project, every bucket incl. unassigned). An empty list is "nothing moved yet", never zero money. */
export async function getWorkOrderStockBalance(f: { workOrderId?: string; projectId?: string }): Promise<WorkOrderStockRow[]> {
  const { data, error } = await supabase.rpc('get_work_order_stock_balance', { p_work_order_id: f.workOrderId || undefined, p_project_id: f.projectId || undefined });
  if (error) throw toAppError(error);
  return ((data ?? []) as Json[]).map((r) => {
    const out: Json = {
      workOrderId: r.work_order_id ?? null, itemId: r.item_id, itemCode: r.item_code, itemName: r.item_name, unitCode: r.unit_code,
      warehouseId: r.warehouse_id, warehouseCode: r.warehouse_code, warehouseKind: r.warehouse_kind,
      tagId: r.tag_id ?? null, tagName: r.tag_name ?? null, zeroCost: r.zero_cost === true,
      receivedQty: r.received_qty, movedOutQty: r.moved_out_qty, issuedQty: r.issued_qty, onSiteQty: r.on_site_qty,
    };
    for (const [k, to] of [['received_value', 'receivedValue'], ['moved_out_value', 'movedOutValue'], ['issued_value', 'issuedValue'], ['on_site_value', 'onSiteValue']] as const) {
      if (r[k] !== undefined) out[to] = r[k];
    }
    return out as WorkOrderStockRow;
  });
}

export interface MaterialCompletionRow {
  itemId: string; itemCode: string; itemName: string; unitCode: string;
  issued: string; used: string; returned: string; movedIn: string; movedOut: string; countedDifference: string; balance: string;
  issuedValue?: string; returnedValue?: string; balanceValue?: string;
}
export interface MaterialCompletionTotal { unitCode: string; issued: string; used: string; returned: string; movedIn: string; movedOut: string; countedDifference: string; balance: string }
export interface MaterialCompletion { rows: MaterialCompletionRow[]; totals: MaterialCompletionTotal[]; valueTotals: { issued: string; returned: string; balance: string } | null; progress: MaterialProgress }

/** One read for the printable material completion of a work order (1124d). Cost fields arrive only for roles with cost access.
 *  The issued-ahead-of-progress comparison rides along (#3344), so the page's banner needs no second read. */
export async function getWorkOrderMaterialCompletion(workOrderId: string): Promise<MaterialCompletion> {
  const { data, error } = await supabase.rpc('get_work_order_material_completion', { p_work_order_id: workOrderId });
  if (error) throw toAppError(error);
  const d = (data ?? {}) as Json;
  return {
    rows: ((d.rows ?? []) as Json[]).map((r) => {
      const out: MaterialCompletionRow = {
        itemId: r.item_id, itemCode: r.item_code, itemName: r.item_name, unitCode: r.unit_code, issued: r.issued, used: r.used, returned: r.returned,
        movedIn: r.moved_in, movedOut: r.moved_out, countedDifference: r.counted_difference, balance: r.balance,
      };
      if (r.issued_value !== undefined) { out.issuedValue = r.issued_value; out.returnedValue = r.returned_value; out.balanceValue = r.balance_value; }
      return out;
    }),
    totals: ((d.totals ?? []) as Json[]).map((x) => ({ unitCode: x.unit_code, issued: x.issued, used: x.used, returned: x.returned, movedIn: x.moved_in, movedOut: x.moved_out, countedDifference: x.counted_difference, balance: x.balance })),
    valueTotals: d.value_totals ? { issued: d.value_totals.issued, returned: d.value_totals.returned, balance: d.value_totals.balance } : null,
    progress: readMaterialProgress(d.progress),
  };
}

/** Upload before recording metadata, so a failed upload never counts as paper. */
export async function uploadStockDocumentFile(orgId: string, documentId: string, file: File, label: string | null): Promise<void> {
  const id = crypto.randomUUID();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-160) || 'attachment';
  const filePath = `${orgId}/${documentId}/${id}/${safeName}`;
  await uploadThenRecord({
    bucket: 'stock-documents', path: filePath, file,
    record: async () => {
      const { error } = await supabase.from('stock_document_files').insert({ id, document_id: documentId, file_path: filePath, label });
      if (error) throw toAppError(error);
    },
  });
}
export async function stockDocumentFileUrl(path: string): Promise<string> {
  return signAttachmentUrl('stock-documents', path, { expiresIn: ATTACHMENT_URL_SECONDS.short });
}

/**
 * Canonical posted movement for one document line, matching the stock ledger's sign and kind rules:
 * receive adds the passed quantity (quantity less rejected), transfer adds at its destination and subtracts at
 * its source, issue subtracts, return adds, adjustment follows its direction, and count posts only the signed
 * variance (counted less expected; zero variance posts no ledger row). Work-order transfers are signed from the
 * work order's side (out subtracts, in adds), as the balance RPC treats them. A line without enough canonical
 * data is omitted rather than shown as an absolute quantity or invented movement.
 */
function movementForLine(
  doc: { kind: string; warehouse_id: string | null; to_warehouse_id: string | null; wo_transfer_id: string | null },
  warehouseId: string,
  line: {
    quantity: string | number | null;
    counted_quantity: string | number | null;
    expected_quantity?: string | number | null;
    direction?: string | null;
    qty_rejected?: string | number | null;
  },
): { kind: string; quantity: string } | null {
  const decimal = (value: string | number | null | undefined): string | null => {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    return /^-?\d+(?:\.\d+)?$/.test(text) ? text : null;
  };
  const zero = (value: string) => /^-?0(?:\.0+)?$/.test(value);
  const quantity = decimal(line.quantity);
  const counted = decimal(line.counted_quantity);
  const expected = decimal(line.expected_quantity);
  const rejected = decimal(line.qty_rejected) ?? '0';
  if (doc.kind === 'count') {
    if (counted === null || expected === null) return null;
    const delta = subtractDecimal(counted, expected);
    return zero(delta) ? null : { kind: 'count', quantity: delta };
  }
  if (quantity === null) return null;
  const positive = subtractDecimal(quantity, '0');
  const negative = subtractDecimal('0', quantity);
  const workOrderTransfer = doc.wo_transfer_id && doc.kind === 'return' ? 'woTransferOut'
    : doc.wo_transfer_id && doc.kind === 'issue' ? 'woTransferIn' : null;
  switch (doc.kind) {
    case 'receive': {
      const passed = subtractDecimal(quantity, rejected);
      return zero(passed) || passed.startsWith('-') ? null : { kind: 'receive', quantity: passed };
    }
    case 'transfer':
      if (doc.warehouse_id === warehouseId) return { kind: 'transfer', quantity: negative };
      if (doc.to_warehouse_id === warehouseId) return { kind: 'transfer', quantity: positive };
      return null;
    case 'issue':
      return workOrderTransfer === 'woTransferIn' ? { kind: workOrderTransfer, quantity: positive } : { kind: 'issue', quantity: negative };
    case 'return':
      return workOrderTransfer === 'woTransferOut' ? { kind: workOrderTransfer, quantity: negative } : { kind: 'return', quantity: positive };
    case 'adjustment':
      if (line.direction === 'in') return { kind: 'adjustment', quantity: positive };
      if (line.direction === 'out') return { kind: 'adjustment', quantity: negative };
      return null;
    case 'opening':
      if (line.direction === 'in') return { kind: 'opening', quantity: positive };
      if (line.direction === 'out') return { kind: 'opening', quantity: negative };
      return counted === null || zero(counted) ? null : { kind: 'opening', quantity: subtractDecimal(counted, '0') };
    default:
      return null;
  }
}

/** Caller-visible document lines; prices are deliberately not read. The balance RPC remains the source of totals. */
export interface WorkOrderMovement { id: string; occurredOn: string; kind: string; quantity: string; documentNumber: string;
  /** 3123: the transfer behind the document and the request it answers; both absent when it names none or the reader may not see the request. */
  transferNumber?: string; requestNumber?: string }
export async function listWorkOrderMovements(workOrderId: string, itemId: string, warehouseId: string): Promise<WorkOrderMovement[]> {
  const documents = await fetchAllPages((from, to) => supabase.from('stock_documents')
    .select('id, number, kind, occurred_on, warehouse_id, to_warehouse_id, wo_transfer_id, two_step_id').eq('work_order_id', workOrderId).eq('status', 'Posted').order('id').range(from, to));
  const matching = documents.filter((d) => d.warehouse_id === warehouseId || d.to_warehouse_id === warehouseId);
  const byId = new Map(matching.map((d) => [d.id, d]));
  const result: WorkOrderMovement[] = [];
  const transferOf = new Map<string, string>();
  for (let offset = 0; offset < matching.length; offset += 100) {
    const ids = matching.slice(offset, offset + 100).map((d) => d.id);
    const lines = await fetchAllPages((from, to) => supabase.from('stock_document_lines')
      .select('id, document_id, quantity, counted_quantity, expected_quantity, direction, qty_rejected').in('document_id', ids)
      .eq('item_id', itemId).order('id').range(from, to));
    for (const line of lines) {
      const doc = byId.get(line.document_id);
      if (!doc) continue;
      const movement = movementForLine(doc, warehouseId, line);
      if (!movement) continue;
      result.push({ id: line.id, occurredOn: doc.occurred_on, kind: movement.kind, quantity: movement.quantity, documentNumber: doc.number });
      if (doc.two_step_id) transferOf.set(line.id, doc.two_step_id);
    }
  }
  const transferIds = [...new Set(transferOf.values())];
  const transfers = new Map<string, { transferNumber: string; requestNumber: string }>();
  for (let offset = 0; offset < transferIds.length; offset += 100) {
    const ids = transferIds.slice(offset, offset + 100);
    const rows = await fetchAllPages((from, to) => supabase.from('stock_transfers')
      .select('id, number, request:material_requests!stock_transfers_material_request_id_fkey(number)').in('id', ids).order('id').range(from, to));
    for (const row of rows) if (row.request) transfers.set(row.id, { transferNumber: row.number, requestNumber: row.request.number });
  }
  for (const line of result) Object.assign(line, transfers.get(transferOf.get(line.id) ?? ''));
  return result.sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || a.id.localeCompare(b.id));
}

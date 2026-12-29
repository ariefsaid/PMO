import { supabase } from '@/src/lib/supabase/client';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { AppError } from '@/src/lib/appError';
import { RECONCILIATION_PAGE_SIZE } from '@/src/lib/billingStages';

/** Per-item reconciliation DAL (#2522; migrations 0960-0962): scope, progress, measured and billed quantity for each contract item. Read only. */

function fail(error: { message: string; code?: string; details?: string | null }): never {
  const detail = typeof error.details === 'string' && /^[a-z][a-z-]*$/.test(error.details) ? error.details : undefined;
  throw new AppError(error.message, detail ?? error.code);
}

export type ReconciliationStatus = 'unbilled' | 'partly_billed' | 'fully_billed' | 'surplus';

export interface ReconciliationRow {
  boqItemId: string;
  itemCode: string;
  description: string;
  unit: string;
  rate: number;
  scopeQty: number;
  /** Null when the item is shared with another work order: project-level progress is never apportioned (FR-BST-042). */
  progressQty: number | null;
  measuredQty: number;
  billedQty: number;
  billedAmount: number;
  unbilledQty: number | null;
  surplusQty: number;
  status: ReconciliationStatus;
}

const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const num = (v: unknown): number => Number(v ?? 0);

export interface ReconciliationPage {
  rows: ReconciliationRow[];
  /** The exact count of lines in the project or work order: never the page length. Null when the server gave none. */
  total: number | null;
  hasMore: boolean;
  hasSharedProgress: boolean;
}

/** The complete result is used for explicit exports. */
export async function getBillingReconciliation(projectId: string, workOrderId: string | null): Promise<ReconciliationRow[]> {
  const rows = await fetchAllPages((from, to) =>
    supabase.rpc('billing_reconciliation', { p_project: projectId, ...(workOrderId ? { p_work_order: workOrderId } : {}) }).range(from, to));
  return rows.map(mapReconciliationRow);
}

/** One stable page of the server's existing reconciliation derivation. */
export async function getBillingReconciliationPage(projectId: string, page = 0, workOrderId: string | null = null, includeSharedProgress = true): Promise<ReconciliationPage> {
  const args = { p_project: projectId, ...(workOrderId ? { p_work_order: workOrderId } : {}) };
  const from = Math.max(0, page) * RECONCILIATION_PAGE_SIZE;
  const pageRead = supabase.rpc('billing_reconciliation', args, { count: 'exact' })
    .order('line_no', { ascending: true, nullsFirst: false })
    .order('item_code', { ascending: true })
    .order('boq_item_id', { ascending: true })
    .range(from, from + RECONCILIATION_PAGE_SIZE);
  const sharedRead = workOrderId && includeSharedProgress ? supabase.rpc('billing_reconciliation', args).select('boq_item_id').is('progress_qty', null).limit(1) : null;
  const [pageResult, sharedResult] = await Promise.all([pageRead, sharedRead]);
  // A page past the last one is answered PGRST103: an empty page over the real total, so the screen corrects down.
  if (pageResult.error?.code === 'PGRST103' && page > 0) {
    return { ...(await getBillingReconciliationPage(projectId, 0, workOrderId, includeSharedProgress)), rows: [], hasMore: false };
  }
  if (pageResult.error) fail(pageResult.error);
  if (sharedResult?.error) fail(sharedResult.error);
  const rows = pageResult.data ?? [];
  return { total: pageResult.count ?? null, hasMore: rows.length > RECONCILIATION_PAGE_SIZE, hasSharedProgress: Boolean(sharedResult?.data?.length), rows: rows.slice(0, RECONCILIATION_PAGE_SIZE).map(mapReconciliationRow) };
}

function mapReconciliationRow(r: import('@/src/lib/supabase/database.types').Database['public']['Functions']['billing_reconciliation']['Returns'][number]): ReconciliationRow {
  return {
    boqItemId: r.boq_item_id,
    itemCode: r.item_code,
    description: r.description,
    unit: r.unit,
    rate: num(r.rate),
    scopeQty: num(r.scope_qty),
    progressQty: numOrNull(r.progress_qty),
    measuredQty: num(r.measured_qty),
    billedQty: num(r.billed_qty),
    billedAmount: num(r.billed_amount),
    unbilledQty: numOrNull(r.unbilled_qty),
    surplusQty: num(r.surplus_qty),
    status: r.status as ReconciliationStatus,
  };
}

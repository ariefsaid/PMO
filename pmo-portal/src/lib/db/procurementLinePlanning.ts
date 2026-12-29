/**
 * #2696 — a category and a needed-by date on each purchase request line. The setting and the category list are organisation
 * data (`purchase_line_planning`, `purchase_line_categories`); every write goes through a definer RPC. Nothing here names a
 * category: the code only carries ids and labels the organisation entered.
 */
import { supabase } from '@/src/lib/supabase/client';
import type { Tables } from '@/src/lib/supabase/database.types';
import { AppError, toAppError } from '@/src/lib/appError';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { isMissingRpcError } from './orgPlan';
import type { NeededByLine } from './procurementNeededBy';

export type PurchaseLineCategory = Tables<'purchase_line_categories'>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function fail(error: { message: string; code?: string } | null): void {
  if (error) throw toAppError(error);
}

export async function getPurchaseLinePlanning(): Promise<boolean> {
  const { data, error } = await supabase.rpc('get_purchase_line_planning');
  fail(error);
  return data === true;
}

/** Admin-only, audited server-side. */
export async function setPurchaseLinePlanning(enabled: boolean): Promise<boolean> {
  const { data, error } = await supabase.rpc('set_purchase_line_planning', { p_enabled: enabled });
  fail(error);
  return data === true;
}

/** The organisation's categories (an Admin-curated short list, capped at 200), by position; `activeOnly` leaves retired ones out (for a picker). */
export async function listPurchaseLineCategories(opts: { activeOnly?: boolean } = {}): Promise<PurchaseLineCategory[]> {
  const data = await fetchAllPages((from, to) => {
    const query = supabase.from('purchase_line_categories').select('*').order('position', { ascending: true }).order('name', { ascending: true }).order('id', { ascending: true });
    return (opts.activeOnly ? query.is('archived_at', null) : query).range(from, to);
  });
  return data as PurchaseLineCategory[];
}

/** Add (id null) or rename / reorder a category. Admin-only. */
export async function savePurchaseLineCategory(id: string | null, name: string, position: number | null = null): Promise<string> {
  if (id !== null && !UUID.test(id)) throw new Error('Invalid category id');
  const { data, error } = await supabase.rpc('set_purchase_line_category', {
    // Null means "add a new category" and the SQL parameter is nullable, but the generated argument type is not; the
    // value is already validated above, so narrow at the call.
    p_id: id as string, p_name: name, p_position: position as number,
  });
  fail(error);
  if (typeof data !== 'string') throw new Error('The category was not saved');
  return data;
}

export async function archivePurchaseLineCategory(id: string): Promise<void> {
  if (!UUID.test(id)) throw new Error('Invalid category id');
  const { error } = await supabase.rpc('archive_purchase_line_category', { p_id: id });
  fail(error);
}

/** Sets (or, with nulls, clears) the category and needed-by date of one Draft line. */
export async function setProcurementLinePlanning(itemId: string, categoryId: string | null, neededBy: string | null): Promise<void> {
  if (!UUID.test(itemId)) throw new Error('Invalid line id');
  if (categoryId !== null && !UUID.test(categoryId)) throw new Error('Invalid category id');
  if (neededBy !== null && !ISO_DATE.test(neededBy)) throw new Error('A needed-by date is YYYY-MM-DD');
  const { error } = await supabase.rpc('set_procurement_line_planning', {
    // Nullable SQL parameters with a non-null generated type: null clears the value, which the database expects.
    p_item: itemId, p_category: categoryId as string, p_needed_by: neededBy as string,
  });
  fail(error);
}

/** Everything one Save on the line planning panel changes. A null value clears; `order` null leaves the order date alone. */
export interface LinePlanningBatch {
  planning: { itemId: string; categoryId: string | null; neededBy: string | null }[];
  order: { procurementId: string; neededBy: string | null; lines: NeededByLine[] } | null;
  attribution: { itemId: string; workOrderId: string | null; disciplineId: string | null }[];
}

/**
 * #2996 — saves the whole batch in one transaction: all of it, or none of it with the refusal of the line that failed.
 * Resolves to false when this database does not have the function yet, so the caller can fall back to the single writes.
 */
export async function saveProcurementLinePlanning({ planning, order, attribution }: LinePlanningBatch): Promise<boolean> {
  const ids = [...planning.flatMap((l) => [l.itemId, l.categoryId]), ...attribution.flatMap((l) => [l.itemId, l.workOrderId, l.disciplineId]),
    ...(order ? [order.procurementId, ...order.lines.map((l) => l.itemId)] : [])];
  const dates = [...planning, ...(order ? [order, ...order.lines] : [])].map((l) => l.neededBy);
  if (ids.some((id) => id !== null && !UUID.test(id))) throw new AppError('Invalid line planning id', '22023');
  if (dates.some((d) => d !== null && !ISO_DATE.test(d))) throw new AppError('A needed-by date is YYYY-MM-DD', '22023');
  const { error } = await supabase.rpc('save_procurement_line_planning', {
    p_planning: planning.map((l) => ({ item_id: l.itemId, category_id: l.categoryId, needed_by: l.neededBy })),
    p_order: order && { procurement_id: order.procurementId, needed_by: order.neededBy, lines: order.lines.map((l) => ({ item_id: l.itemId, needed_by: l.neededBy })) },
    p_attribution: attribution.map((l) => ({ item_id: l.itemId, work_order_id: l.workOrderId, discipline_id: l.disciplineId })),
  });
  if (isMissingRpcError(error)) return false;
  fail(error);
  return true;
}

import { supabase } from '@/src/lib/supabase/client';
import { AppError, assertWriteLanded, toAppError } from '@/src/lib/appError';
import { rankSearchRows, searchWordFilters } from '@/src/lib/searchWords';
import type { Tables } from '@/src/lib/supabase/database.types';

export type StockUnitRow = Tables<'stock_units'>;
/** An item, with its tag's own configured name when it carries one (read in the same call as the item, so the tag names need no second read). */
export type StockItemRow = Tables<'stock_items'> & { tag?: { name: string } | null };
export type StockWarehouseRow = Tables<'stock_warehouses'>;
export type StockKeeperRow = Tables<'stock_warehouse_keepers'>;
export interface StockUnitInput { code: string; name: string; wholeOnly: boolean }
export interface StockItemInput { code: string; name: string; description: string | null; unitId: string; leadTimeDays: number | null; tagId?: string | null; consumable?: boolean; needsQualityCheck?: boolean; needsHeatNumber?: boolean }
export interface StockWarehouseInput { code: string; name: string; kind: 'central' | 'site' | 'yard' | 'staging' | 'vendor'; projectId: string | null; coverValue: string | null; vendorCompanyId?: string | null }
export interface StockItemFilters { includeArchived?: boolean; tagId?: string; tagIds?: string[]; limit?: number }

/** #3275: one server page of the material master list, with the exact matching total. */
export interface StockItemPageFilter {
  includeArchived?: boolean;
  /** Code or name contains this text (case-insensitive), matched server-side. */
  search?: string;
  categoryId?: string;
  /** Only items whose receipt needs a quality check. */
  needsQualityCheck?: boolean;
  /** Server-side order (default: code, ascending). */
  sortKey?: 'code' | 'name' | 'lead_time_days';
  sortDir?: 'asc' | 'desc';
  /** Only items whose receipt needs a heat number (#3292). */
  needsHeatNumber?: boolean;
  /** Only items carrying one of these tags (an empty list matches nothing), e.g. the zero-cost tags for client material. */
  tagIds?: string[];
  /** Only these items: the labels of what is already chosen (an empty list matches nothing). */
  ids?: string[];
  /** Never these items, e.g. those a section already allocates. */
  excludeIds?: string[];
  page?: number;
  pageSize?: number;
}
export interface StockItemPageRow extends StockItemRow { category?: { name: string } | null }
export interface StockItemPage { rows: StockItemPageRow[]; total: number }

/** #3275: the material categories an item can carry (the owner-material import's own list). */
export interface StockMaterialCategoryRow { id: string; code: string; name: string }

const PAGE = 500;                 // below PostgREST max_rows (1000); a 1,203-row list is three pages, never truncated
const MAX_PAGES = 40;             // 20,000 rows; beyond that the call throws instead of silently truncating
async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>,
  limit?: number,
): Promise<T[]> {
  const out: T[] = [];
  const maxPages = limit !== undefined ? Math.max(1, Math.ceil(limit / PAGE)) : MAX_PAGES;
  for (let i = 0; i < maxPages; i++) {
    const from = i * PAGE;
    const to = limit !== undefined ? Math.min(from + PAGE - 1, limit - 1) : from + PAGE - 1;
    if (to < from) return out;
    const { data, error } = await page(from, to);
    if (error) throw toAppError(error);
    out.push(...(data ?? []));
    if ((data?.length ?? 0) < (to - from + 1)) return out;
    if (limit !== undefined && out.length >= limit) return out.slice(0, limit);
  }
  if (limit !== undefined) return out.slice(0, limit);
  throw new AppError('Too many rows to list; narrow the filter.', 'STK_TOO_MANY');
}

export const listStockUnits = (includeArchived = false) =>
  readAll<StockUnitRow>((a, b) => {
    let q = supabase.from('stock_units').select('*').order('code').order('id').range(a, b);
    if (!includeArchived) q = q.is('archived_at', null);
    return q;
  });
export const listStockItems = (filters: boolean | StockItemFilters = false): Promise<StockItemRow[]> => {
  const f: StockItemFilters = typeof filters === 'boolean' ? { includeArchived: filters } : filters;
  if (f.tagIds && f.tagIds.length === 0) return Promise.resolve([]);
  return readAll<StockItemRow>((a, b) => {
    let q = supabase.from('stock_items').select('*, tag:stock_tags(name)').order('code').order('id').range(a, b);
    if (!f.includeArchived) q = q.is('archived_at', null);
    if (f.tagId) q = q.eq('tag_id', f.tagId);
    if (f.tagIds && f.tagIds.length > 0) q = q.in('tag_id', f.tagIds);
    return q as unknown as PromiseLike<{ data: StockItemRow[] | null; error: { message: string; code?: string } | null }>;
  }, f.limit);
};
export interface StockItemTagName { itemId: string; tagName: string }
export type ReadStockItemTags = () => Promise<StockItemTagName[]>;

/** One page of the material master list (#3275), filtered and searched on the server. The row carries
 *  its category name in the same read, so the list needs no second lookup. */
export async function listStockItemsPage(f: StockItemPageFilter = {}): Promise<StockItemPage> {
  if (f.tagIds?.length === 0 || f.ids?.length === 0) return { rows: [], total: 0 };
  const page = Math.max(1, Math.trunc(f.page ?? 1));
  const pageSize = Math.min(200, Math.max(1, Math.trunc(f.pageSize ?? 50)));
  let q = supabase
    .from('stock_items')
    .select('*, tag:stock_tags(name), category:stock_material_categories(name)', { count: 'exact' });
  if (!f.includeArchived) q = q.is('archived_at', null);
  if (f.categoryId) q = q.eq('material_category_id', f.categoryId);
  if (f.needsQualityCheck) q = q.eq('needs_quality_check', true);
  if (f.needsHeatNumber) q = q.eq('needs_heat_number', true);
  const term = (f.search ?? '').trim();
  if (f.tagIds) q = q.in('tag_id', f.tagIds);
  if (f.ids) q = q.in('id', f.ids);
  if (f.excludeIds?.length) q = q.not('id', 'in', `(${f.excludeIds.join(',')})`);
  // #3581: every typed word must match the code, name or description ("cement 50 kg" finds "Portland cement", "Type I, 50 kg bag").
  // Words are quoted and escaped by `searchWordFilters`, so separators a person types stay literal.
  for (const filter of searchWordFilters(term, ['code', 'name', 'description'])) q = q.or(filter);
  const from = (page - 1) * pageSize;
  const sortKey = f.sortKey === 'name' || f.sortKey === 'lead_time_days' ? f.sortKey : 'code';
  const { data, error, count } = await q.order(sortKey, { ascending: f.sortDir !== 'desc' }).order('id').range(from, from + pageSize - 1);
  if (error) throw toAppError(error);
  const rows = (data ?? []) as unknown as StockItemPageRow[];
  // The picker asks without a sort: an exact code or a whole-phrase match leads. A list with a chosen sort keeps it.
  return { rows: f.sortKey ? rows : rankSearchRows(rows, term, (r) => r.code, (r) => [r.name, r.description]), total: count ?? 0 };
}

/** The material categories a list can filter by (owner-material import's list, read-only here). */
export async function listStockMaterialCategories(): Promise<StockMaterialCategoryRow[]> {
  const { data, error } = await supabase
    .from('stock_material_categories')
    .select('id, code, name')
    .is('archived_at', null)
    .order('code')
    // A bounded org list by design; the limit keeps the read honest for the unpaged-read guard.
    .limit(500);
  if (error) throw toAppError(error);
  return data ?? [];
}

/** Start the tag read now and hand back its promise, so a screen's balance read and its tag read go out together. A read nobody awaits
 * (empty balances, a failed balance read) is not an unhandled rejection; `withStockItemTags` still treats a failed tag read as no tags. */
export function startTagRead(readTags: ReadStockItemTags): Promise<StockItemTagName[]> {
  const started = readTags();
  started.catch(() => undefined);
  return started;
}

export async function withStockItemTags<T extends { itemId: string; tagName?: string }>(
  rows: T[], readTags: ReadStockItemTags,
): Promise<T[]> {
  if (rows.length === 0) return rows;
  const tags = await readTags().catch(() => []);
  const byItem = new Map(tags.map(({ itemId, tagName }) => [itemId, tagName]));
  return rows.map((row) => {
    const tagName = byItem.get(row.itemId);
    return tagName ? { ...row, tagName } : row;
  });
}
type TaggedItemRow = { id: string; tag: { name: string } | null };

/**
 * Every item carrying one of the organisation's tags, with that tag's configured name (FR-SSW-010/011). Deliberately
 * narrow: only tagged items, and only the item id plus its tag name. Screens whose read RPC does not carry the tag
 * join it here; an ordinary item is absent, so no label (and no zero) is invented for it.
 */
export const listItemTagNames = (): Promise<StockItemTagName[]> =>
  readAll<TaggedItemRow>((a, b) => supabase.from('stock_items').select('id, tag:stock_tags(name)')
    .not('tag_id', 'is', null).order('id').range(a, b) as unknown as PromiseLike<{ data: TaggedItemRow[] | null; error: { message: string; code?: string } | null }>)
    .then((rows) => rows.flatMap((r) => (r.tag?.name ? [{ itemId: r.id, tagName: r.tag.name }] : [])));
export const listStockWarehouses = (includeArchived = false) =>
  readAll<StockWarehouseRow>((a, b) => {
    let q = supabase.from('stock_warehouses').select('*').order('code').order('id').range(a, b);
    if (!includeArchived) q = q.is('archived_at', null);
    return q;
  });
export const listWarehouseKeepers = () =>
  readAll<StockKeeperRow>((a, b) => supabase.from('stock_warehouse_keepers').select('*').order('warehouse_id').order('user_id').range(a, b));
/**
 * #3564: ask the people who maintain the catalogue to add a material that is missing. Creates no item. Sending the same `requestId` again
 * (a lost reply) adds nothing. Resolves with the number of people told; refused with not-found when nobody in the organisation may add materials.
 */
export async function requestMissingMaterial(i: { requestId: string; name: string; detail?: string | null; context?: string | null; returnPath?: string | null }): Promise<number> {
  const { data, error } = await supabase.rpc('request_missing_material', { p_request_id: i.requestId, p_name: i.name, p_detail: i.detail ?? '', p_context: i.context ?? '', p_return_path: i.returnPath ?? '' });
  if (error) throw toAppError(error);
  return data ?? 0;
}
/** #3564: a maintainer who added (or chose) the item answers a missing-material request; the server tells the requester once. Resolves with the number told (0 when already answered). */
export async function answerMissingMaterial(i: { requestId: string; itemId: string }): Promise<number> {
  const { data, error } = await supabase.rpc('answer_missing_material', { p_request_id: i.requestId, p_item_id: i.itemId });
  if (error) throw toAppError(error);
  return data ?? 0;
}
/** 2825 RR-3: the keeperless locations the signed-in member keeps by default (stock_default_keeper decides). */
export async function listMyDefaultKeptWarehouses(): Promise<string[]> {
  const { data, error } = await supabase.rpc('stock_my_default_kept_warehouses');
  if (error) throw toAppError(error);
  return data ?? [];
}
/** 2886: the site locations of the work orders the signed-in site supervisor supervises (stock_supervises_site decides). */
/** 2886: the organisation's locations that have a keeper (named, or a keeper by default, 2825). */
export async function listKeptLocations(): Promise<string[]> {
  const { data, error } = await supabase.rpc('stock_kept_locations');
  if (error) throw toAppError(error);
  return data ?? [];
}
export async function listMySupervisedSites(): Promise<string[]> {
  const { data, error } = await supabase.rpc('stock_my_supervised_sites');
  if (error) throw toAppError(error);
  return data ?? [];
}

export async function createStockUnit(i: StockUnitInput): Promise<StockUnitRow> {
  const { data, error } = await supabase.from('stock_units').insert({ code: i.code.trim(), name: i.name.trim(), whole_only: i.wholeOnly }).select('*').single();
  if (error) throw toAppError(error);
  return data;
}
export async function updateStockUnit(id: string, i: StockUnitInput): Promise<void> {
  const { data, error } = await supabase.from('stock_units').update({ code: i.code.trim(), name: i.name.trim(), whole_only: i.wholeOnly }).eq('id', id).select('id');
  if (error) throw toAppError(error);
  assertWriteLanded(data, 'You cannot change this unit.');
}
/** `stock_items.consumable` (1320) is not in the generated types yet; the form sends it only when it has a value. */
const consumableColumn = (i: StockItemInput): Record<string, never> => (i.consumable === undefined ? {} : ({ consumable: i.consumable } as unknown as Record<string, never>));
export async function createStockItem(i: StockItemInput): Promise<StockItemRow> {
  const { data, error } = await supabase.from('stock_items').insert({
    code: i.code.trim(), name: i.name.trim(), description: i.description?.trim() || null, unit_id: i.unitId, lead_time_days: i.leadTimeDays,
    ...(i.tagId !== undefined ? { tag_id: i.tagId } : {}),
    ...(i.needsQualityCheck !== undefined ? { needs_quality_check: i.needsQualityCheck } : {}),
    ...(i.needsHeatNumber !== undefined ? { needs_heat_number: i.needsHeatNumber } : {}),
    ...consumableColumn(i),
  }).select('*').single();
  if (error) throw toAppError(error);
  return data;
}
export async function updateStockItem(id: string, i: StockItemInput): Promise<void> {
  const { data, error } = await supabase.from('stock_items').update({
    code: i.code.trim(), name: i.name.trim(), description: i.description?.trim() || null, unit_id: i.unitId, lead_time_days: i.leadTimeDays,
    ...(i.tagId !== undefined ? { tag_id: i.tagId } : {}),
    ...(i.needsQualityCheck !== undefined ? { needs_quality_check: i.needsQualityCheck } : {}),
    ...(i.needsHeatNumber !== undefined ? { needs_heat_number: i.needsHeatNumber } : {}),
    ...consumableColumn(i),
  }).eq('id', id).select('id');
  if (error) throw toAppError(error);
  assertWriteLanded(data, 'You cannot change this item.');
}
export async function createStockWarehouse(i: StockWarehouseInput): Promise<StockWarehouseRow> {
  const { data, error } = await supabase.from('stock_warehouses').insert({ code: i.code.trim(), name: i.name.trim(), kind: i.kind, project_id: i.projectId, cover_value: i.coverValue as unknown as number, ...(i.vendorCompanyId !== undefined ? { vendor_company_id: i.vendorCompanyId } : {}) }).select('*').single();
  if (error) throw toAppError(error);
  return data;
}
export async function updateStockWarehouse(id: string, i: StockWarehouseInput): Promise<void> {
  const { data, error } = await supabase.from('stock_warehouses').update({ code: i.code.trim(), name: i.name.trim(), kind: i.kind, project_id: i.projectId, cover_value: i.coverValue as unknown as number, ...(i.vendorCompanyId !== undefined ? { vendor_company_id: i.vendorCompanyId } : {}) }).eq('id', id).select('id');
  if (error) throw toAppError(error);
  assertWriteLanded(data, 'You cannot change this warehouse.');
}
export async function setArchived(table: 'stock_units' | 'stock_items' | 'stock_warehouses', id: string, archived: boolean): Promise<void> {
  const { data, error } = await supabase.from(table).update({ archived_at: archived ? new Date().toISOString() : null }).eq('id', id).select('id');
  if (error) throw toAppError(error);
  assertWriteLanded(data, 'You cannot archive this record.');
}
export const archiveStockItem = (id: string) => setArchived('stock_items', id, true);
export async function setWarehouseKeeper(a: { warehouseId: string; userId: string; assigned: boolean }): Promise<void> {
  const { error } = await supabase.rpc('set_stock_warehouse_keeper', { p_warehouse_id: a.warehouseId, p_user_id: a.userId, p_assigned: a.assigned });
  if (error) throw toAppError(error);
}

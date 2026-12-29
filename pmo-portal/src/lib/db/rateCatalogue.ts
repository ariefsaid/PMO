import { supabase } from '@/src/lib/supabase/client';
import { nullableArg } from './nullableArg';
import { fetchAllPages } from '@/src/lib/pagedRead';
import { AppError, toAppError } from '@/src/lib/appError';
import { likeAny } from '@/src/lib/postgrestLike';
import { searchWords } from '@/src/lib/searchWords';

/**
 * Unit-rate catalogue DAL (#2520, migration 0955). Reads are RLS-scoped table selects; every write goes through a
 * definer/invoker RPC (no client write grant exists). org_id is never sent from the client.
 * The generated types predate 0955, so this module talks to the client through a narrow local shape.
 */
export interface CatalogueVariant { id: string; project_id: string; name: string; is_default: boolean }
export interface CatalogueItem {
  id: string; project_id: string; category: string; class: string; item_code: string;
  description: string; unit: string; work_method: string; test_type: string;
}
export interface CatalogueRate { item_id: string; variant_id: string; rate: number; effective_from: string }
export interface CatalogueStageWeight { item_id: string; effective_from: string; position: number; stage: string; weight_pct: number }

/** One catalogue item as the import / form writes it: rates keyed by variant NAME, all effective from one date. */
export interface CatalogueItemInput {
  category: string; class: string; itemCode: string; description: string; unit: string;
  workMethod: string; testType: string; effectiveFrom: string;
  rates: Record<string, number>;
  stages: { stage: string; weightPct: number }[];
}

const fail = (error: { message: string; code?: string }): never => { throw toAppError(error); };

export async function listVariants(projectId: string): Promise<CatalogueVariant[]> {
  return fetchAllPages<CatalogueVariant>((from, to) =>
    supabase.from('rate_catalogue_variants').select('id, project_id, name, is_default').eq('project_id', projectId).order('name').order('id').range(from, to));
}

export async function listItems(projectId: string): Promise<CatalogueItem[]> {
  return fetchAllPages<CatalogueItem>((from, to) =>
    supabase.from('rate_catalogue_items').select('id, project_id, category, class, item_code, description, unit, work_method, test_type')
      .eq('project_id', projectId).order('category').order('class').order('item_code').order('id').range(from, to));
}

export interface CataloguePage {
  items: CatalogueItem[];
  /** Newest first within each item. */
  rates: CatalogueRate[];
  /** The exact count of items matching the search, over the whole project: never the page length. */
  total: number;
  hasMoreItems: boolean;
  hasMoreRates: boolean;
  /** Items that hold more rates than this page shows: a way to their older rates stays. */
  itemsWithMoreRates: string[];
}

export const CATALOGUE_PAGE_SIZE = 20;
export const CATALOGUE_RATES_PER_ITEM = 10;

/** The search as one PostgREST `or`: the code contains the text, or every word is in the description. */
export function catalogueSearchFilter(search: string): string | null {
  const words = searchWords(search);
  if (words.length === 0) return null;
  return [
    `item_code.ilike.${likeAny(words.join(' '))}`,
    `and(${words.map((word) => `description.ilike.${likeAny(word)}`).join(',')})`,
  ].join(',');
}

/**
 * One item page and one bounded history page per item, newest rate first, with the exact item count. The search
 * is a filter in this same read and runs before the range, so a match on page 30 is found and counted.
 */
export async function listCataloguePage(projectId: string, itemPage: number, ratePage: number, search = ''): Promise<CataloguePage> {
  const itemFrom = Math.max(0, itemPage) * CATALOGUE_PAGE_SIZE;
  const rateFrom = Math.max(0, ratePage) * CATALOGUE_RATES_PER_ITEM;
  let query = supabase.from('rate_catalogue_items')
    .select('id, project_id, category, class, item_code, description, unit, work_method, test_type, rates:rate_catalogue_rates(item_id,variant_id,rate,effective_from)', { count: 'exact' })
    .eq('project_id', projectId);
  const filter = catalogueSearchFilter(search);
  if (filter) query = query.or(filter);
  const { data, error, count } = await query
    .order('category').order('class').order('item_code').order('id')
    .order('effective_from', { referencedTable: 'rates', ascending: false }).order('id', { referencedTable: 'rates', ascending: false })
    .range(itemFrom, itemFrom + CATALOGUE_PAGE_SIZE - 1).range(rateFrom, rateFrom + CATALOGUE_RATES_PER_ITEM, { referencedTable: 'rates' });
  // A page past the last one is answered PGRST103: an empty page over the real total, so the screen corrects down.
  if (error?.code === 'PGRST103' && itemPage > 0) {
    return { ...(await listCataloguePage(projectId, 0, 0, search)), items: [], rates: [], hasMoreItems: false, hasMoreRates: false, itemsWithMoreRates: [] };
  }
  if (error) fail(error);
  if (count === null || count === undefined) throw new AppError('The catalogue total could not be resolved.', 'COUNT_UNRESOLVED');
  const received = (data ?? []) as Array<CatalogueItem & { rates: CatalogueRate[] }>;
  return {
    items: received.map(({ rates: _rates, ...item }) => item),
    rates: received.flatMap((item) => item.rates.slice(0, CATALOGUE_RATES_PER_ITEM).map((r) => ({ ...r, rate: Number(r.rate) }))),
    total: count,
    hasMoreItems: count > itemFrom + received.length,
    hasMoreRates: received.some((item) => item.rates.length > CATALOGUE_RATES_PER_ITEM),
    itemsWithMoreRates: received.filter((item) => item.rates.length > CATALOGUE_RATES_PER_ITEM).map((item) => item.id),
  };
}

/** Every rate of the contract's items, oldest first: the whole history, so a screen can show "as of" any date. */
export async function listRates(projectId: string): Promise<CatalogueRate[]> {
  const rows = await fetchAllPages<CatalogueRate & { rate_catalogue_items: { project_id: string } }>((from, to) =>
    supabase.from('rate_catalogue_rates').select('item_id, variant_id, rate, effective_from, rate_catalogue_items!inner(project_id)')
      .eq('rate_catalogue_items.project_id', projectId).order('effective_from').order('id').range(from, to));
  return rows.map((r) => ({ item_id: r.item_id, variant_id: r.variant_id, rate: Number(r.rate), effective_from: r.effective_from }));
}

export async function addVariants(projectId: string, names: string[]): Promise<number> {
  const { data, error } = await supabase.rpc('rate_catalogue_add_variants', { p_project: projectId, p_names: names });
  if (error) fail(error);
  return Number(data);
}

export async function setDefaultVariant(projectId: string, variantId: string | null): Promise<void> {
  const { error } = await supabase.rpc('rate_catalogue_set_default_variant', { p_project: projectId, p_variant: nullableArg(variantId) });
  if (error) fail(error);
}

export async function savePricedLine(projectId: string, lineId: string | null, input: { itemCode: string; description: string; unit: string; quantity: number; earningBasis: string; lineNo: number | null }, itemId: string, variantId: string, asOf: string): Promise<string> {
  const { data, error } = await supabase.rpc('save_boq_line_from_catalogue', { p_project: projectId, p_line: nullableArg(lineId), p_fields: { item_code: input.itemCode, description: input.description, unit: input.unit, quantity: input.quantity, earning_basis: input.earningBasis, line_no: input.lineNo }, p_item: itemId, p_variant: variantId, p_as_of: asOf });
  if (error) fail(error);
  return String(data);
}

export async function upsertItem(projectId: string, input: CatalogueItemInput): Promise<{ itemId: string; created: boolean; ratesAdded: number }> {
  const { data, error } = await supabase.rpc('rate_catalogue_upsert_item', {
    p_project: projectId,
    p_item: {
      category: input.category, class: input.class, item_code: input.itemCode, description: input.description, unit: input.unit,
      work_method: input.workMethod, test_type: input.testType, effective_from: input.effectiveFrom, rates: input.rates,
      stages: input.stages.map((s) => ({ stage: s.stage, weight_pct: s.weightPct })),
    },
  });
  if (error) fail(error);
  const r = data as { item_id: string; created: boolean; rates_added: number };
  return { itemId: r.item_id, created: r.created, ratesAdded: r.rates_added };
}

/** Price one contract line from the catalogue at a location variant; returns the rate the line now carries. */
export async function priceBoqLine(boqItemId: string, catalogueItemId: string, variantId: string, asOf: string): Promise<number> {
  const { data, error } = await supabase.rpc('price_boq_line_from_catalogue', {
    p_boq_item: boqItemId, p_catalogue_item: catalogueItemId, p_variant: variantId, p_as_of: asOf,
  });
  if (error) fail(error);
  return Number(data);
}

/** The rate in force on a date from an already-read rate list (pure; the screen's "as of" column). */
export function rateAt(rates: CatalogueRate[], itemId: string, variantId: string, asOf: string): number | null {
  let best: CatalogueRate | null = null;
  for (const r of rates) {
    if (r.item_id === itemId && r.variant_id === variantId && r.effective_from <= asOf && (!best || r.effective_from > best.effective_from)) best = r;
  }
  return best ? best.rate : null;
}

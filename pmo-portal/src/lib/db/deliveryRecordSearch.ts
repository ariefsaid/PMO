import { toAppError } from '@/src/lib/appError';
import { likeAny, likeContains } from '@/src/lib/postgrestLike';
import { supabase } from '@/src/lib/supabase/client';
import { REFERENCE_SEARCH_LIMIT } from './recordReferenceSearch';

/** Each type gives the palette at most as many rows as the other server search. */
export const DELIVERY_SEARCH_LIMIT = REFERENCE_SEARCH_LIMIT;

export interface DeliveryHit {
  id: string;
  number: string | null;
  title: string;
}

export interface DeliveryHitPage {
  items: DeliveryHit[];
  hasMore: boolean;
}

type Read<T> = PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>;

/** Whole-value pattern: equal except for letter case, with typed wildcards taken as text. */
const likeExact = (value: string): string => value.replace(/[\\%_]/g, '\\$&');

/** The exact number is its own read, sent with the other: newer partial matches can fill the page and leave it out. */
async function exactFirst<T extends { id: string }>(exact: Read<T>, matching: Read<T>, toHit: (row: T) => DeliveryHit): Promise<DeliveryHitPage> {
  const [first, rest] = await Promise.all([exact, matching]);
  const error = first.error ?? rest.error;
  if (error) throw toAppError(error);
  const rows = [...new Map([...(first.data ?? []), ...(rest.data ?? [])].map((row) => [row.id, row])).values()];
  return { items: rows.slice(0, DELIVERY_SEARCH_LIMIT).map(toHit), hasMore: rows.length > DELIVERY_SEARCH_LIMIT };
}

/** Work orders by number or title, newest first after an exact number. RLS scopes the rows. */
export function searchWorkOrderHits(query: string): Promise<DeliveryHitPage> {
  const rows = () => supabase.from('work_orders').select('id, wo_number, title');
  return exactFirst(
    rows().ilike('wo_number', likeExact(query)).order('id').limit(DELIVERY_SEARCH_LIMIT),
    rows().or(`wo_number.ilike.${likeAny(query)},title.ilike.${likeAny(query)}`)
      .order('created_at', { ascending: false }).order('id').limit(DELIVERY_SEARCH_LIMIT + 1),
    (row) => ({ id: row.id, number: row.wo_number, title: row.title }),
  );
}

/** Material requests by number or by title. A request has no title of its own: it goes by its work order's. RLS scopes the rows. */
export function searchMaterialRequestHits(query: string): Promise<DeliveryHitPage> {
  type Row = { id: string; number: string; work_order: { title: string } | null };
  return exactFirst<Row>(
    supabase.from('material_requests').select('id, number, work_order:work_orders(title)')
      .ilike('number', likeExact(query)).order('id').limit(DELIVERY_SEARCH_LIMIT),
    supabase.from('material_requests').select('id, number, work_order:work_orders(title), title_match:work_orders(title)')
      .ilike('title_match.title', likeContains(query))
      .or(`number.ilike.${likeAny(query)},title_match.not.is.null`)
      .order('created_at', { ascending: false }).order('id').limit(DELIVERY_SEARCH_LIMIT + 1),
    (row) => ({ id: row.id, number: row.number, title: row.work_order?.title ?? row.number }),
  );
}

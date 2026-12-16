import { toAppError } from '@/src/lib/appError';
import { likeContains } from '@/src/lib/postgrestLike';
import { supabase } from '@/src/lib/supabase/client';

async function readRequestablePeople(search: string, offset: number, length: number) {
  // The RPC decides who the current caller can file for. Filter and page only its returned rows.
  let query = supabase.rpc('leave_requestable_people');
  if (search) query = query.ilike('name', likeContains(search));
  const { data, error } = await query
    .order('is_self', { ascending: false }).order('name').order('id')
    .range(offset, offset + length - 1);
  if (error) throw toAppError(error);
  return data ?? [];
}

/** Two identities are enough to distinguish none, the sole choice, and a required pick. */
export function listRequestablePeople() {
  return readRequestablePeople('', 0, 2);
}

export async function searchRequestablePeople(search: string, offset: number) {
  const rows = await readRequestablePeople(search, offset, 26);
  return { rows: rows.slice(0, 25), hasMore: rows.length > 25 };
}

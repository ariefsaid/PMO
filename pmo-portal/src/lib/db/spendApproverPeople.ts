import type { Role } from '@/src/auth/AuthContext';
import { toAppError } from '@/src/lib/appError';
import { likeAny } from '@/src/lib/postgrestLike';
import { supabase } from '@/src/lib/supabase/client';

export async function searchSpendApproverPeople({ query, offset, roles }: { query: string; offset: number; roles: Role[] }) {
  if (!roles.length) return { rows: [], hasMore: false };

  let profiles = supabase.from('profiles').select('id,full_name,email').eq('status', 'active').in('role', roles);
  if (query) {
    const term = likeAny(query);
    profiles = profiles.or(`full_name.ilike.${term},email.ilike.${term}`);
  }
  const { data, error } = await profiles.order('full_name').order('id').range(offset, offset + 25);
  if (error) throw toAppError(error);
  const rows = data ?? [];
  return { rows: rows.slice(0, 25), hasMore: rows.length > 25 };
}

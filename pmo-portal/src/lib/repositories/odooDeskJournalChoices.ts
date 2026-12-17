import { likeAny } from '@/src/lib/postgrestLike';
import { supabase } from '@/src/lib/supabase/client';
import { wrap } from './repositoryErrors';

export function searchOdooDeskJournals(search: string, offset: number) {
  return wrap(async () => {
    let query = supabase.from('external_master_records').select('external_id,name')
      .eq('external_tier', 'odoo').eq('kind', 'journal').eq('attrs->>type', 'general')
      .eq('active', true).is('tombstoned_at', null);
    if (search) {
      const term = likeAny(search);
      query = query.or(`name.ilike.${term},code.ilike.${term}`);
    }
    const { data, error } = await query.order('name').order('external_id').range(offset, offset + 25);
    if (error) throw error;
    const rows = data ?? [];
    return { rows: rows.slice(0, 25).map((row) => ({ id: row.external_id, name: row.name })), hasMore: rows.length > 25 };
  });
}

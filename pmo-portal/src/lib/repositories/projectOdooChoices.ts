import { likeAny } from '@/src/lib/postgrestLike';
import { supabase } from '@/src/lib/supabase/client';
import { wrap } from './repositoryErrors';

export interface ProjectOdooChoice {
  id: string;
  name: string;
  code: string | null;
}

const mirror = (kind: 'analytic_plan' | 'analytic_account') =>
  supabase.from('external_master_records').select('external_id,code,name').eq('external_tier', 'odoo').eq('kind', kind);

const choice = (row: { external_id: string; name: string; code: string | null }): ProjectOdooChoice =>
  ({ id: row.external_id, name: row.name, code: row.code });

/** Search the same active, in-plan Odoo records as Project Links. RLS scopes both mirrors to the caller's organisation. */
export function searchProjectOdooChoices(scope: 'plans' | number, search: string, offset: number) {
  return wrap(async () => {
    let query = mirror(scope === 'plans' ? 'analytic_plan' : 'analytic_account').eq('active', true).is('tombstoned_at', null);
    if (scope !== 'plans') query = query.eq('parent_external_id', String(scope));
    if (search) {
      const term = likeAny(search);
      query = scope === 'plans' ? query.or(`name.ilike.${term}`) : query.or(`name.ilike.${term},code.ilike.${term}`);
    }
    const { data, error } = await query.order('name').order('external_id').range(offset, offset + 25);
    if (error) throw error;
    const records = data ?? [];
    const page = records.slice(0, 25).map(choice);
    const hasMore = records.length > 25;
    if (scope === 'plans' || !page.length) return { rows: page, hasMore };

    // Check availability for just this page. The project-link snapshot can itself be capped.
    const { data: linked, error: linkError } = await supabase.from('external_project_bindings')
      .select('external_container_id').eq('external_tier', 'odoo')
      .in('external_container_id', page.map((account) => account.id)).limit(25);
    if (linkError) throw linkError;
    const taken = new Set((linked ?? []).map((link) => link.external_container_id));
    return { rows: page.filter((account) => !taken.has(account.id)), hasMore };
  });
}

export function getProjectOdooAccountById(id: string) {
  return wrap(async () => {
    const { data, error } = await mirror('analytic_account').eq('external_id', id).maybeSingle();
    if (error) throw error;
    return data ? choice(data) : null;
  });
}

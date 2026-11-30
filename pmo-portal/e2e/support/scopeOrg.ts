// A throwaway organisation for a journey that has to change an organisation-wide setting the way an Administrator would
// (a switch, a limit, a template). Every business table defaults to the seed organisation, so a journey here inserts with
// `org_id: org.id` throughout. `drop()` removes the organisation's rows, then the logins.
import type { SupabaseClient } from '@supabase/supabase-js';
import { baseLevelOf } from '../../src/auth/builtInRoles';
import { need } from './jobFixtures';
import { jobRoleUser } from './jobRole';
import { removeJobOrganization } from './jobRoleUser';

export type ScopeActor = Awaited<ReturnType<typeof jobRoleUser>>;

export async function scopeOrg(svc: SupabaseClient, run: string, patch: Record<string, unknown> = {}) {
  const org = need('organisation', await svc.from('organizations').insert({ name: `${run} org`, built_in_roles_enabled: true, ...patch }).select('id, default_currency').single()) as { id: string; default_currency: string | null };
  const actors: ScopeActor[] = [];
  return {
    id: org.id,
    currency: org.default_currency ?? 'IDR',
    /** A login holding the built-in job role `key` in this organisation; `label` tells two people of one role apart. */
    async user(key: string, label: string = key): Promise<ScopeActor> {
      const actor = await jobRoleUser({ service: svc, org: org.id, jobRole: key, role: baseLevelOf(key) ?? undefined, run: `${run}-${label}`, displayName: `${run} ${label}` });
      actors.push(actor);
      return actor;
    },
    async drop() {
      removeJobOrganization(org.id);
      for (const a of actors) await svc.auth.admin.deleteUser(a.id);
    },
  };
}

import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useAuth } from '@/src/auth/useAuth';
import { projectKeys } from './projectQueryKeys';
import type { ProjectIdentity } from '@/src/lib/db/projects';

const oneKey = (orgId: string | undefined, id: string) => [...projectKeys.all(orgId), 'identity-one', id] as const;

/**
 * Names of just the projects a closed picker or a location menu points at (#3553, #3559). One cache entry per
 * org and id, so two pickers that name the same project share one read. `null` means the read succeeded and the
 * reader cannot see that project (confirmed missing); an error stays an error, never "no project".
 */
export function useProjectIdentityById(id: string | undefined, enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: oneKey(orgId, id ?? ''),
    queryFn: async (): Promise<ProjectIdentity | null> => (await repositories.project.identitiesByIds([id as string]))[0] ?? null,
    enabled: Boolean(orgId && id) && enabled,
  });
}

const fetchMissing = async (qc: QueryClient, orgId: string | undefined, ids: string[]): Promise<Record<string, ProjectIdentity | null>> => {
  const out: Record<string, ProjectIdentity | null> = {};
  const missing: string[] = [];
  for (const id of ids) {
    const cached = qc.getQueryData<ProjectIdentity | null>(oneKey(orgId, id));
    if (cached !== undefined) out[id] = cached; else missing.push(id);
  }
  if (missing.length) {
    const rows = await repositories.project.identitiesByIds(missing);
    for (const id of missing) {
      const row = rows.find((r) => r.id === id) ?? null;
      qc.setQueryData(oneKey(orgId, id), row);
      out[id] = row;
    }
  }
  return out;
};

/** The same identities for several ids in one bounded read, filling the per-id cache the single hook reads. Idle until `enabled`. */
export function useProjectIdentitiesByIds(ids: readonly string[], enabled: boolean) {
  const orgId = useAuth().currentUser?.org_id;
  const qc = useQueryClient();
  const sorted = [...new Set(ids)].sort();
  return useQuery({
    queryKey: [...projectKeys.all(orgId), 'identity-many', sorted.join(',')],
    queryFn: () => fetchMissing(qc, orgId, sorted),
    enabled: Boolean(orgId) && enabled && sorted.length > 0,
  });
}

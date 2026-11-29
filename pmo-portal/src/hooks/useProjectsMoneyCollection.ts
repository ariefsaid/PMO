import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { can } from '@/src/auth/policy';
import { repositories, type ProjectMoneyRead } from '@/src/lib/repositories';
import { readCachedProjectRows } from './cachedProjectRows';

/** One collection RPC per visible project set; identity and filters remain owned by useProjects. */
export function useProjectsMoneyCollection(ids: string[]) {
  const { currentUser } = useAuth();
  const client = useQueryClient();
  const orgId = currentUser?.org_id;
  const allowed = can('edit', 'budgetLine', { realRole: currentUser?.role ?? null });
  const stableIds = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ['projects-money', orgId, 'collection', currentUser?.id, currentUser?.role, currentUser?.built_in_role, stableIds.join(',')],
    queryFn: async (): Promise<Record<string, ProjectMoneyRead>> => readCachedProjectRows(client, ['projects-money', orgId, 'row-cache', currentUser?.id, currentUser?.role, currentUser?.built_in_role], stableIds, async (missing) => {
      const chunks: string[][] = [];
      for (let start = 0; start < missing.length; start += 500) {
        chunks.push(missing.slice(start, start + 500));
      }
      const results = await Promise.all(chunks.map((chunk) => repositories.projectMoney.collection(chunk)));
      return Object.assign({}, ...results);
    }),
    enabled: Boolean(orgId) && allowed && stableIds.length > 0,
    staleTime: 15_000,
  });
}

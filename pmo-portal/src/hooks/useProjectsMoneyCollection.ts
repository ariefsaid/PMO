import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { can } from '@/src/auth/policy';
import { projectsMoneyCollectionQuery } from '@/src/lib/routeQueries/projectListRows';

/** One collection RPC per visible project set; identity and filters remain owned by useProjects. */
export function useProjectsMoneyCollection(ids: string[]) {
  const { currentUser } = useAuth();
  const allowed = can('edit', 'budgetLine', { realRole: currentUser?.role ?? null });
  return useQuery({
    ...projectsMoneyCollectionQuery({ orgId: currentUser?.org_id, userId: currentUser?.id, role: currentUser?.role, builtInRole: currentUser?.built_in_role }, ids),
    enabled: Boolean(currentUser?.org_id) && allowed && ids.length > 0,
  });
}

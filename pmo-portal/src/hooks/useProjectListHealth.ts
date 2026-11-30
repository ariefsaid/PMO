import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';

/** List-wide risk flags start independently of the project list. */
export function useProjectListHealth() {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  return useQuery({
    queryKey: ['projects-money', orgId, 'list-health', currentUser?.id, currentUser?.role, currentUser?.built_in_role],
    queryFn: () => import('@/src/lib/repositories/projectMoney').then((repository) => repository.listProjectHealth()),
    enabled: Boolean(orgId),
    staleTime: 15_000,
  });
}

import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { can } from '@/src/auth/policy';
import { repositories } from '@/src/lib/repositories';

/** List-wide risk flags start independently of the project list. */
export function useProjectListHealth() {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const allowed = can('edit', 'budgetLine', { realRole: currentUser?.role ?? null });
  return useQuery({
    queryKey: ['projects-money', orgId, 'list-health', currentUser?.id],
    queryFn: () => repositories.projectMoney.listHealth(),
    enabled: Boolean(orgId) && allowed,
    staleTime: 15_000,
  });
}

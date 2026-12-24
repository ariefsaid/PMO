import { useQuery } from '@tanstack/react-query';
import { projectListHealthQuery } from '@/src/lib/routeQueries/projectListHealth';
import { useAuth } from '@/src/auth/useAuth';

/** List-wide risk flags start independently of the project list. */
export function useProjectListHealth() {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  return useQuery({
    ...projectListHealthQuery(orgId, currentUser?.id, currentUser?.role, currentUser?.built_in_role),
    enabled: Boolean(orgId),
  });
}

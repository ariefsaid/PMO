import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';

/** The numbers of the listed work orders only. Under `['work-orders', orgId]`, so each work-order invalidation refetches it. */
export function useWorkOrderNumbersByIds(ids: readonly string[]) {
  const user = useAuth().currentUser;
  const sorted = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ['work-orders', user?.org_id, 'numbers', 'by-ids', sorted.join(','), user?.id, user?.role, user?.manager_id],
    queryFn: () => repositories.workOrder.listNumbersByIds(sorted),
    enabled: sorted.length > 0 && Boolean(user?.org_id),
  });
}

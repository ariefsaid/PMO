import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { projectFinancesQuery } from '@/src/lib/projectRouteQueries';
import { useContractBatchPending } from './useContractBatch';

export function useProjectFinances(projectId: string, options?: { enabled?: boolean }) {
  const { currentUser } = useAuth();
  const may = usePermission();
  const orgId = currentUser?.org_id;
  const batchPending = useContractBatchPending(projectId);
  return useQuery({
    ...projectFinancesQuery(orgId, projectId),
    enabled: Boolean(orgId && projectId) && may('view', 'salesInvoice') && options?.enabled !== false && !batchPending,
  });
}

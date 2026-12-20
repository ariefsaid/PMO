import type { QueryClient } from '@tanstack/react-query';
import { listProjectCostAmountRows, type CostAmountRow } from '@/src/lib/db/workOrderFinance';

/** One paginated server read shared by consumers in the same work-order page session. */
export function projectCostRead(client: QueryClient, orgId: string | undefined, viewerId: string | undefined, role: string | undefined, session: string) {
  return (projectId: string): Promise<CostAmountRow[]> => client.fetchQuery({
    // The prefix makes existing project-plan invalidations invalidate this input as well.
    queryKey: ['work-order-plan-vs-actual', orgId, projectId, 'cost-input', viewerId, role, session],
    queryFn: () => listProjectCostAmountRows(projectId),
    staleTime: Infinity,
    gcTime: 5 * 60 * 1000,
    retry: false,
  });
}

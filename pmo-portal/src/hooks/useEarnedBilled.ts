import { workOrderEarnedBilledQuery } from '@/src/lib/routeQueries/useEarnedBilled';
export { workOrderEarnedBilledQuery } from '@/src/lib/routeQueries/useEarnedBilled';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { workOrderFinanceRepository } from '@/src/lib/repositories/workOrderFinance';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';

/** #2733: earned and billed per work order; only asked for while the organisation setting is on. */

export function useWorkOrderEarnedBilled(projectId: string, enabled: boolean) {
  return useQuery(workOrderEarnedBilledQuery(useAuth().currentUser?.org_id, projectId, enabled));
}

/**
 * #3356: the management pack's earned rows, project names and roll-ups, in one read. The key keeps the plan-versus-actual
 * root, so a saved plan refreshes it.
 */
export function usePackEarnedBilled(enabled: boolean) {
  return useOrgQuery(['work-order-plan-vs-actual', 'pack'], () => workOrderFinanceRepository.packEarnedBilled(), { enabled });
}

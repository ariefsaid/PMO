import { MONEY_STALE_TIME } from "@/src/lib/queryPolicies";
import { parseCostAmountRows, type CostAmountRow } from '@/src/lib/db/workOrderFinance';
import { workOrderBillingQuery } from './useWorkOrderBilling';

export const projectPlanVsActualQuery = (orgId: string | undefined, projectId: string, enabled = true, scope?: { key: readonly unknown[]; read: (projectId: string) => Promise<CostAmountRow[]> }) => ({
  queryKey: ['work-order-plan-vs-actual', orgId, projectId, ...(scope?.key ?? [])],
  ...(scope ? { staleTime: MONEY_STALE_TIME } : {}),
  // The project's billing is the page's own billing read (one key), so a page that also shows it asks the database once.
  queryFn: ({ client }: { client: import('@tanstack/react-query').QueryClient }) => import('../repositories/workOrderFinance').then(({ workOrderFinanceRepository }) =>
    workOrderFinanceRepository.projectPlanVsActual(projectId, () => client.fetchQuery(workOrderBillingQuery(orgId, projectId)), scope ? () => scope.read(projectId).then(parseCostAmountRows) : undefined)),
  enabled: enabled && Boolean(orgId) && Boolean(projectId),
});

import { workOrderAllocationsQuery, workOrderQuery } from '@/src/lib/routeQueries/useWorkOrderRecord';
export { workOrderAllocationsQuery, workOrderQuery } from '@/src/lib/routeQueries/useWorkOrderRecord';
import { useQuery } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useAuth } from '@/src/auth/useAuth';
import { workOrderListRepository } from '@/src/lib/repositories/workOrderLists';

/** One work order by id for its record page (#2518); null = absent / another org / unreadable (RLS). */

export function useWorkOrder(id: string | undefined) {
  return useQuery(workOrderQuery(useAuth().currentUser?.org_id, id));
}

/** This work order's BoQ allocations. */

export function useWorkOrderAllocations(id: string | undefined) {
  return useQuery(workOrderAllocationsQuery(useAuth().currentUser?.org_id, id));
}

/** Visible T&M sign-off documents linked to this work order. */
export function useWorkOrderClaimDocuments(id: string | undefined, enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['work-order-claim-documents', orgId, id],
    queryFn: () => repositories.workOrder.claimDocuments(id as string),
    enabled: enabled && Boolean(orgId) && Boolean(id),
  });
}

/** Issues (#2521) that name this work order, for its record page (FR-WORP-025). */
export function useWorkOrderIssues(id: string | undefined, enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['incidents', orgId, 'work-order', id],
    queryFn: () => repositories.incident.list({ workOrderId: id as string }),
    enabled: enabled && Boolean(orgId) && Boolean(id),
  });
}

/** Open tasks (#2531) that name this work order; same key as the project tab's open-task list. */
export function useWorkOrderOpenTasks(id: string | undefined) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['tasks', orgId, 'work-order', id],
    queryFn: () => repositories.task.listOpenByWorkOrder(id as string),
    enabled: Boolean(orgId) && Boolean(id),
  });
}

/** #3191: the area rate of each contract line on this work order, for its own area. Keyed by the area, so a changed area reads again. */
export function useWorkOrderScopeAreaRates(id: string | undefined, areaId: string | null | undefined, enabled: boolean) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['work-order-scope-area-rates', orgId, id, areaId ?? null],
    queryFn: () => workOrderListRepository.scopeAreaRates(id as string),
    enabled: enabled && Boolean(orgId) && Boolean(id),
  });
}

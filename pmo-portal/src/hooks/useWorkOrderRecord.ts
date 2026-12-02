import { workOrderAllocationsQuery, workOrderBoqQuery, workOrderIssuesQuery, workOrderOpenTasksQuery, workOrderQuery } from '@/src/lib/routeQueries/useWorkOrderRecord';
export { workOrderAllocationsQuery, workOrderBoqQuery, workOrderIssuesQuery, workOrderOpenTasksQuery, workOrderQuery } from '@/src/lib/routeQueries/useWorkOrderRecord';
import { useQuery } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useAuth } from '@/src/auth/useAuth';

/** One work order by id for its record page (#2518); null = absent / another org / unreadable (RLS). */

export function useWorkOrder(id: string | undefined) {
  return useQuery(workOrderQuery(useAuth().currentUser?.org_id, id));
}

/** This work order's BoQ allocations. */

export function useWorkOrderAllocations(id: string | undefined) {
  return useQuery(workOrderAllocationsQuery(useAuth().currentUser?.org_id, id));
}

/** The contract lines this work order allocates (#3063) — its own slice, not the project's whole BoQ. */

export function useWorkOrderBoq(id: string | undefined) {
  return useQuery(workOrderBoqQuery(useAuth().currentUser?.org_id, id));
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

/** Issues (#2521) that name this work order, for its record page (FR-WORP-025). The tab's count rides the record read (#3249). */
export function useWorkOrderIssues(id: string | undefined, enabled = true) {
  return useQuery(workOrderIssuesQuery(useAuth().currentUser?.org_id, id, enabled));
}

/**
 * #3282: how many live tasks name this work order — the SPK Tasks tab's count, which the tab carries
 * before it is opened. One head request; the tab's own read starts only when the tab is shown (#3079).
 */
export function useWorkOrderTaskCount(id: string | undefined) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['tasks', orgId, 'work-order-count', id],
    queryFn: () => repositories.task.countByWorkOrder(id as string),
    enabled: Boolean(orgId) && Boolean(id),
  });
}

/** Open tasks (#2531) that name this work order; same key as the project tab's open-task list. Count rides the record read (#3249). */
export function useWorkOrderOpenTasks(id: string | undefined, enabled = true) {
  return useQuery(workOrderOpenTasksQuery(useAuth().currentUser?.org_id, id, enabled));
}

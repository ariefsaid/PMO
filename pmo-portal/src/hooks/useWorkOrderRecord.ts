import { workOrderAllocationsQuery, workOrderBoqQuery, workOrderQuery } from '@/src/lib/routeQueries/useWorkOrderRecord';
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

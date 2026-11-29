import { repositories } from '../repositories';

export const workOrderAllocationsQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['work-order-lines', orgId, 'wo', id],
  queryFn: () => repositories.workOrderAcceptance.listLines(id as string),
  enabled: Boolean(orgId) && Boolean(id),
});

/** The contract lines this work order allocates (#3063) — its own slice, not the project's whole BoQ.
 *  Nested under the allocations key so the allocation and BoQ writes that already invalidate
 *  `['work-order-lines', orgId]` refresh it too. */
export const workOrderBoqQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['work-order-lines', orgId, 'wo', id, 'boq'],
  queryFn: () => repositories.workOrderAcceptance.listBoq(id as string),
  enabled: Boolean(orgId) && Boolean(id),
});

/** This work order's BAST list. The key extends the project key, so the acceptance mutations'
 *  `['work-order-acceptances', orgId, projectId]` invalidation refreshes it. */
export const workOrderAcceptancesQuery = (orgId: string | undefined, projectId: string | undefined, workOrderId: string | undefined) => ({
  queryKey: ['work-order-acceptances', orgId, projectId, 'work-order', workOrderId],
  queryFn: () => repositories.workOrderAcceptance.listByWorkOrder(projectId as string, workOrderId as string),
  enabled: Boolean(orgId) && Boolean(projectId) && Boolean(workOrderId),
});

export const workOrderQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['work-order', orgId, id],
  queryFn: () => repositories.workOrder.get(id as string),
  enabled: Boolean(orgId) && Boolean(id),
});

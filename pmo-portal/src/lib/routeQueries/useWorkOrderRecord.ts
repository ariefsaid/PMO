import { repositories } from '../repositories';

export const workOrderAllocationsQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['work-order-lines', orgId, 'wo', id, 'scope'],
  queryFn: () => repositories.workOrderAcceptance.listScope(id as string),
  select: (scope: Awaited<ReturnType<typeof repositories.workOrderAcceptance.listScope>>) => scope.allocations,
  enabled: Boolean(orgId) && Boolean(id),
});

/** The contract lines from the same allocation read, with a separate observer projection.
 * Allocation and BoQ writes invalidate the shared `['work-order-lines', orgId]` prefix. */
export const workOrderBoqQuery = (orgId: string | undefined, id: string | undefined) => ({
  ...workOrderAllocationsQuery(orgId, id),
  select: (scope: Awaited<ReturnType<typeof repositories.workOrderAcceptance.listScope>>) => scope.boq,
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

import { repositories } from '../repositories';

/** One project's per-work-order billing. The hook, the plan-vs-actual load and the tab prefetch all share this key: one read. */
export const workOrderBillingQuery = (orgId: string | undefined, projectId: string, enabled = true) => ({
  queryKey: ['work-order-billing', orgId, projectId],
  queryFn: () => repositories.workOrder.billing(projectId),
  enabled: enabled && Boolean(orgId) && Boolean(projectId),
});

/** One work order's billing row (its record page): a read filtered to the order, under the project's billing prefix so every billing invalidation refreshes it. */
export const workOrderBillingRowQuery = (orgId: string | undefined, projectId: string, workOrderId: string | undefined, enabled = true) => ({
  queryKey: ['work-order-billing', orgId, projectId, 'work-order', workOrderId],
  queryFn: () => repositories.workOrder.billing(projectId, workOrderId),
  enabled: enabled && Boolean(orgId) && Boolean(projectId) && Boolean(workOrderId),
});

export const workOrderBilledMonthsQuery = (orgId: string | undefined, workOrderId: string | undefined, enabled = true) => ({
  queryKey: ['work-order-billing', orgId, 'billed-months', workOrderId],
  queryFn: () => repositories.workOrder.billedMonths(workOrderId as string),
  enabled: enabled && Boolean(orgId) && Boolean(workOrderId),
});

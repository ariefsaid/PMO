import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { workOrderCostCategoryMapRepository, type CostType } from '@/src/lib/repositories/workOrderCostCategoryMaps';

/** MP3.12 (3043): the cost type map and the per-work-order category rollup. Keys carry org_id (tenant scope). */
export const WORK_ORDER_COST_CATEGORY_MAPS_KEY = ['work-order-cost-category-maps'] as const;
/**
 * The rollup lives under the plan-vs-actual root, so a plan save (which refreshes that root) refreshes it too.
 * Effective key: ['work-order-plan-vs-actual', orgId, 'category-rollup', workOrderId].
 */
export const categoryRollupKey = (workOrderId: string) => ['work-order-plan-vs-actual', 'category-rollup', workOrderId] as const;

export function useWorkOrderCostCategoryMaps(enabled = true) {
  return useOrgQuery([...WORK_ORDER_COST_CATEGORY_MAPS_KEY], () => workOrderCostCategoryMapRepository.list(), { enabled, staleness: 'live' });
}

export function useWorkOrderCategoryRollup(workOrderId: string, enabled = true) {
  return useOrgQuery([...categoryRollupKey(workOrderId)], () => workOrderCostCategoryMapRepository.rollup(workOrderId), { enabled, staleness: 'live' });
}

/** Admin write. A success refreshes the map and every work order's rollup of this organisation; a refusal refreshes nothing. */
export function useSetWorkOrderCostCategoryMap() {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  return useMutation({
    retry: false,
    mutationFn: ({ type, categoryId, effectiveFrom }: { type: CostType; categoryId: string | null; effectiveFrom: string | null }) =>
      workOrderCostCategoryMapRepository.set(type, categoryId, effectiveFrom),
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: [WORK_ORDER_COST_CATEGORY_MAPS_KEY[0], orgId] }),
      qc.invalidateQueries({ queryKey: ['work-order-plan-vs-actual', orgId, 'category-rollup'] }),
    ]),
  });
}

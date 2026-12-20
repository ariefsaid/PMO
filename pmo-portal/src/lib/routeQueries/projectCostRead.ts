import type { QueryClient } from '@tanstack/react-query';
import { bundleCostAmounts, bundleIdleCost, bundlePerformance, readWorkOrderCostBundle, type CostBundleFlags } from '@/src/lib/db/workOrderCostBundle';

/** All three sections share a caller-scoped bundle for this work-order tab visit. */
export function projectCostRead(client: QueryClient, orgId: string | undefined, viewerId: string | undefined, role: string | undefined, session: string, flags: CostBundleFlags = { idle: true, performance: true }) {
  const key = (projectId: string) => ['work-order-plan-vs-actual', orgId, projectId, 'cost-input', viewerId, role, session, flags] as const;
  // Cache transport failures as settled results too: a later consumer must see the same failure,
  // and an explicit retry or invalidation starts the next request.
  const read = async (projectId: string): Promise<unknown> => {
    const result = await client.fetchQuery({
      queryKey: key(projectId),
      queryFn: () => readWorkOrderCostBundle(projectId, flags).then(
        (data) => ({ ok: true as const, data }), (error: unknown) => ({ ok: false as const, error }),
      ),
      staleTime: Infinity, gcTime: 5 * 60 * 1000, retry: false,
    });
    if (!result.ok) throw result.error;
    return result.data;
  };
  return Object.assign((projectId: string) => read(projectId).then(bundleCostAmounts), {
    idle: (projectId: string) => read(projectId).then(bundleIdleCost),
    performance: (projectId: string) => read(projectId).then(bundlePerformance),
    invalidate: (projectId: string) => client.invalidateQueries({ queryKey: key(projectId), exact: true, refetchType: 'none' }),
  });
}

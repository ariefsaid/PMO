import { MONEY_STALE_TIME } from "@/src/lib/queryPolicies";
import type { QueryClient } from '@tanstack/react-query';
import { bundleCostAmounts, bundleIdleCost, bundlePerformance, readWorkOrderCostBundle, type CostBundleFlags } from '@/src/lib/db/workOrderCostBundle';

/** All three sections share a caller-scoped bundle for this work-order tab visit. */
export function projectCostRead(client: QueryClient, orgId: string | undefined, viewerId: string | undefined, role: string | undefined, session: string, flags: CostBundleFlags = { idle: true, performance: true }) {
  const key = (projectId: string) => ['work-order-plan-vs-actual', orgId, projectId, 'cost-input', viewerId, role, session, flags] as const;
  // Each panel can consume a response once. A repeat read from that panel rechecks
  // the server, while sibling projections share that request even when mounted later.
  const seen = { plan: new WeakSet<object>(), money: new WeakSet<object>(), idle: new WeakSet<object>(), performance: new WeakSet<object>() };
  const read = async (projectId: string, panel?: keyof typeof seen): Promise<unknown> => {
    const previous = client.getQueryData<object>(key(projectId));
    const refresh = client.getQueryState(key(projectId))?.fetchStatus === 'fetching' || (panel && previous && seen[panel].has(previous));
    const result = await client.fetchQuery({
      queryKey: key(projectId),
      queryFn: async () => {
        // A figure saved while the read is on its way makes the answer old before it arrives: ask again.
        // The microtask lets the panels that one save refreshes share this read.
        await Promise.resolve();
        const shared = client.getQueryCache().find({ queryKey: key(projectId), exact: true });
        for (;;) {
          shared?.setState({ isInvalidated: false });
          const answer = await readWorkOrderCostBundle(projectId, flags).then(
            (data) => ({ ok: true as const, data }), (error: unknown) => ({ ok: false as const, error }),
          );
          if (!shared?.state.isInvalidated) return answer;
        }
      },
      // Equal payloads still represent a new authorization check.
      structuralSharing: false, staleTime: refresh ? 0 : MONEY_STALE_TIME, gcTime: 5 * 60 * 1000, retry: false,
    });
    if (panel) seen[panel].add(result);
    if (!result.ok) throw result.error;
    return result.data;
  };
  return Object.assign((projectId: string) => read(projectId).then(bundleCostAmounts), {
    plan: (projectId: string) => read(projectId, 'plan').then(bundleCostAmounts),
    money: (projectId: string) => read(projectId, 'money').then(bundleCostAmounts),
    idle: (projectId: string) => read(projectId, 'idle').then(bundleIdleCost),
    performance: (projectId: string) => read(projectId, 'performance').then(bundlePerformance),
    invalidate: (projectId: string) => client.invalidateQueries({ queryKey: key(projectId), exact: true, refetchType: 'none' }),
  });
}

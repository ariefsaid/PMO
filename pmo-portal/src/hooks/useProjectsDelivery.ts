import { useQuery, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useAuth } from '@/src/auth/useAuth';
import type { ProjectDeliverySummary } from '@/src/lib/db/milestones';
import { readCachedProjectRows } from './cachedProjectRows';

/**
 * Fetches delivery data for a batch of project ids in ONE call (no N+1, NFR-DEL-PERF-001).
 * The `variant` discriminator (`'pct'` | `'summary'`) is included in the query key so that
 * `useProjectsDelivery` (Record<string,number>) and `useProjectsDeliverySummary`
 * (Record<string,ProjectDeliverySummary>) never collide in the React-Query cache —
 * they return different shapes but previously shared the same key (B-0.1 cache-key bug).
 * queryKey: ['projects-delivery', variant, orgId, sorted-ids-joined].
 */
function useProjectsDeliveryQuery<T>(
  variant: 'pct' | 'summary' | 'management',
  ids: string[],
  queryFn: () => Promise<T>,
) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const key = [...ids].sort().join(',');
  return useQuery<T>({
    queryKey: ['projects-delivery', variant, orgId, key],
    queryFn,
    enabled: Boolean(orgId) && ids.length > 0,
    staleTime: 15_000,
  });
}

export function useProjectsDelivery(ids: string[]) {
  return useProjectsDeliveryQuery<Record<string, number>>(
    'pct',
    ids,
    () => repositories.milestone.deliveryForProjects(ids),
  );
}

export function useProjectsDeliverySummary(ids: string[]) {
  const { currentUser } = useAuth();
  const client = useQueryClient();
  const orgId = currentUser?.org_id;
  const stableIds = [...new Set(ids)].sort();
  return useQuery<Record<string, ProjectDeliverySummary>>({
    queryKey: ['projects-delivery', 'summary', orgId, currentUser?.id, currentUser?.role, currentUser?.built_in_role, stableIds.join(',')],
    queryFn: ({ queryKey, signal }) => readCachedProjectRows(client, ['projects-delivery', 'summary', orgId, 'row-cache', currentUser?.id, currentUser?.role, currentUser?.built_in_role], stableIds,
      (missing) => repositories.milestone.deliverySummaryForProjects(missing, signal), { refetch: client.getQueryData(queryKey) !== undefined, signal }),
    enabled: Boolean(orgId) && stableIds.length > 0,
    staleTime: 15_000,
  });
}

/** The batched planned schedule and milestone counts used by the management portfolio table. */
export function useProjectManagementOverview(ids: string[]) {
  return useProjectsDeliveryQuery(
    'management',
    ids,
    () => repositories.milestone.managementOverviewForProjects(ids),
  );
}

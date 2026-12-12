import { repositories } from '@/src/lib/repositories';
import type { HistoryCursor, HistoryPage } from '@/src/lib/repositories/types';

export function recordHistoryQuery(orgId: string | undefined, entityType: string, entityId: string, includeChildren = false, entityTypes: string[] | null = null) {
  return {
    queryKey: ['record-history', orgId, entityType, entityId, includeChildren, entityTypes],
    initialPageParam: null as HistoryCursor | null,
    queryFn: ({ pageParam }: { pageParam: HistoryCursor | null }) => repositories.recordHistory.list({
      entityType, entityId, includeChildren, entityTypes, cursor: pageParam,
    }),
    getNextPageParam: (last: HistoryPage) => last.nextCursor,
  };
}

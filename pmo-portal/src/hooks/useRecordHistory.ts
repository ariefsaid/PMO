import { useInfiniteQuery } from '@tanstack/react-query';
import type { HistoryCursor, HistoryPage } from '@/src/lib/repositories/types';
import { useAuth } from '@/src/auth/useAuth';
import { recordHistoryQuery } from '@/src/lib/recordHistoryQuery';

export interface UseRecordHistoryArgs {
  entityType: string;
  entityId: string;
  includeChildren?: boolean;
  entityTypes?: string[] | null;
  /** Lazy sections (company / contact) only fetch once opened. */
  enabled?: boolean;
}

/**
 * A record's change history over the repository seam (ADR-0017), 50 events per page, newest first,
 * "Load older" by `seq` cursor. Org-scoped key (tenant scope, defence in depth — RLS is the authority).
 */
export function useRecordHistory({
  entityType, entityId, includeChildren = false, entityTypes = null, enabled = true,
}: UseRecordHistoryArgs) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  return useInfiniteQuery<HistoryPage, Error, { pages: HistoryPage[] }, unknown[], HistoryCursor | null>({
    ...recordHistoryQuery(orgId, entityType, entityId, includeChildren, entityTypes),
    enabled: Boolean(orgId && entityId) && enabled,
  });
}

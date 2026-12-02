import { useQuery } from '@tanstack/react-query';
import type { Role } from '@/src/auth/AuthContext';
import { useAuth } from '@/src/auth/useAuth';
import { readHomeNeeds } from '@/src/lib/db/homeNeeds';
import { approvalPopulation, type ApprovalPopulationEntry } from '@/src/lib/selectors/approvals';
import { WAITING_KINDS, isDatabaseListedKind, type WaitingKind } from '@/src/lib/approvals/waitingKinds';

export type HomeNeedsReader = <T>(key: string) => {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  isSuccess: boolean;
  fetchStatus: 'fetching' | 'paused' | 'idle';
  refetch: () => Promise<unknown>;
};

/** Sources share a snapshot and retry, while retaining each queue's unknown/failed state. */
export function useHomeNeedsSnapshot(role: Role | null, waitsOnly = false, enabled = true) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  const query = useQuery({
    queryKey: ['home-needs', orgId, userId, role, waitsOnly],
    queryFn: () => waitsOnly ? readHomeNeeds(role ?? undefined, true) : readHomeNeeds(role ?? undefined),
    enabled: enabled && Boolean(orgId && userId && role),
    // A decision is taken on another screen; the waiting list on this one must not show it for up to a minute.
    ...(waitsOnly ? { refetchOnMount: 'always' as const } : {}),
  });
  // A home refresh retries several displayed sources together; all join the same in-flight snapshot.
  const refetch = () => query.refetch({ cancelRefetch: false });
  const read: HomeNeedsReader = <T,>(key: string) => {
    const failed = query.isError || Boolean(query.data?.failed.includes(key));
    const data = failed ? undefined : query.data?.sources[key] as T | undefined;
    return {
      data,
      isPending: !failed && data === undefined,
      isError: failed,
      isSuccess: !failed && data !== undefined,
      fetchStatus: query.fetchStatus,
      refetch,
    };
  };
  const rawEntries = (query.data?.sources.approvals ?? []) as unknown as ApprovalPopulationEntry[];
  const entries = approvalPopulation(WAITING_KINDS.flatMap((kind) => rawEntries.filter((entry) => entry.kind === kind)), 'all');
  const failedKinds = WAITING_KINDS.filter((kind) => query.isError || query.data?.failed.includes(kind)
    || (isDatabaseListedKind(kind) && query.data?.failed.includes('database')));
  const pendingKinds = query.isPending && !query.isError ? [...WAITING_KINDS] : [];
  return {
    read,
    waiting: {
      entries,
      count: pendingKinds.length || failedKinds.length ? undefined : entries.length,
      countFor: (kind: WaitingKind) => query.data?.counts[kind] ?? 0,
      pendingKinds,
      failedKinds,
      isPending: pendingKinds.length > 0 && failedKinds.length === 0,
      isError: failedKinds.length > 0,
      refetch: () => { void refetch(); },
    },
  };
}

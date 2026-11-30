import type { HomeNeedsSnapshot } from '@/src/lib/db/homeNeeds';
import type { ApprovalPopulationEntry } from '@/src/lib/selectors/approvals';
import { WAITING_KINDS, type WaitingKind } from '@/src/lib/approvals/waitingKinds';

/** A settled server response; individual specs override the facts their behavior needs. */
export function homeNeedsSnapshot(sources: Record<string, unknown> = {}, failed: string[] = [], counts: Record<string, number> = {}): HomeNeedsSnapshot {
  const values: Record<string, unknown> = {
    approvals: [], organizationDay: '2026-10-27', dashboard: { projects_at_risk: 0 },
    salesInvoices: [], supplierTotals: [], workOrders: { totals: [], incompleteCount: 0 }, budgetReview: [],
    pmProjects: [], pmBudgetPositions: {}, projectTasks: [], ownTimesheets: [], myTasks: [], expenseClaims: { rows: [] },
    manpower: [], billingSteps: [], woSteps: [], closeout: [], materialAlerts: [], ...sources,
  };
  for (const key of failed) delete values[key];
  return { sources: values, failed, counts } as HomeNeedsSnapshot;
}

/** Synchronous data-layer fixture for rendered states; the real snapshot hook has separate wire/state tests. */
export function homeNeedsHookFixture(snapshot: HomeNeedsSnapshot, pending: string[] = []) {
  const refetch = () => Promise.resolve();
  const entries = (snapshot.sources.approvals ?? []) as unknown as ApprovalPopulationEntry[];
  const failedKinds = WAITING_KINDS.filter((kind) => snapshot.failed.includes(kind));
  return {
    read: <T,>(key: string) => ({
      data: pending.includes(key) ? undefined : snapshot.sources[key] as T | undefined,
      isPending: pending.includes(key), isError: snapshot.failed.includes(key), isSuccess: !pending.includes(key) && !snapshot.failed.includes(key),
      fetchStatus: pending.includes(key) ? 'fetching' as const : 'idle' as const, refetch,
    }),
    waiting: { entries, count: failedKinds.length ? undefined : entries.length,
      countFor: (kind: WaitingKind) => snapshot.counts[kind] ?? 0, failedKinds, pendingKinds: [] as WaitingKind[],
      isPending: false, isError: failedKinds.length > 0, refetch },
  };
}

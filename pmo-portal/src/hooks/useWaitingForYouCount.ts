import { useContext, useEffect, useMemo } from 'react';
import { QueryClientContext, useQuery, type QueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { useOrgId } from '@/src/hooks/useOrgId';
import type { HomeNeedsSnapshot } from '@/src/lib/db/homeNeeds';
import { readWaitingForYouCount } from '@/src/lib/db/waitingDecisions';
import { INBOX_ROW_CAP } from '@/src/lib/approvals/inboxKey';
import { BADGE_COUNT_STALE_TIME } from '@/src/lib/queryPolicies';

/**
 * The Approvals badge's ONE read (#3043, migration 2846). The badge used to mount `useWaitingForYou` —
 * the Approvals inbox's whole list set, up to ten lists to show one number. The count hook reads
 * `my_waiting_for_you_count()` instead, which sums the same population in the database.
 *
 * Freshness rides the machinery the lists already have: whenever any waiting fact is invalidated (a
 * decision taken, a request submitted, an org switch flipped), the count is invalidated with it, so
 * the badge moves exactly when the inbox lists move today. No mutation site had to change.
 */
export const waitingForYouCountKey = (orgId: string | undefined, userId: string | undefined) =>
  ['waiting-for-you-count', orgId, userId] as const;

/** First segments of the queries whose facts the count sums (one line per count arm; see migration 2846). */
const WAITING_FACT_ROOTS: ReadonlySet<string> = new Set([
  'procurements',              // procurement arm
  'timesheets',                // timesheet writes
  'timesheets-awaiting',       // timesheet arm
  'expense-claims-awaiting',   // expense arm
  'salesInvoices',             // invoice arm (native/ERP drafts)
  'external-domain-ownership', // invoice arm's native/ERP mode
  'material-requests',         // material arm
  'leave-settings',            // leave arm's organisation switch
  'leave-requests',            // leave arm
  'org-setting',               // org switches (the leave module gate)
  'imprest-awaiting',          // imprest arms
  'work-order-acceptances',    // client acceptance arm
  'medical-releases',          // medical release arm
  'waiting-decisions',         // the eleven database-listed kinds
  // The kinds below are decided on their own screens. Each decision refreshes its own queries, and the count follows that (REQ-25, #3803).
  'daily-site-reports',        // site report validation, and the second attendance records a report holds
  'quantity-changes',          // quantity change approval
  'subcontract-certificates',  // certificate approval
  'stock-transfers',           // stock transfer receipt
  'stock-transfer',
  'stock-documents',           // stock document approval
  'order-receiving',           // order receiving
  'orders-to-receive',
  'equipment-plans',           // equipment plan approval
]);

/** The last count of this tab, so a page reload inside the count's own 3 minutes does not make the database count again (#3757). */
const STORAGE_KEY = 'waiting-for-you-count';
function remembered(key: readonly unknown[]): { data: number; at: number } | undefined {
  try {
    const kept = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as { key?: unknown; data?: unknown; at?: unknown } | null;
    if (kept?.key !== JSON.stringify(key) || typeof kept.data !== 'number' || typeof kept.at !== 'number' || kept.at > Date.now()) return undefined;
    return { data: kept.data, at: kept.at };
  } catch { return undefined; }
}
function remember(key: readonly unknown[], data: number): void {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ key: JSON.stringify(key), data, at: Date.now() })); } catch { /* storage unavailable: the next load counts again */ }
}
function forget(): void {
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* storage unavailable: nothing was kept */ }
}

/** How long the count waits for a Home read in flight, and how old a finished one may be. */
const HOME_WAIT_MS = 5_000;
const HOME_FRESH_MS = 30_000;
/** The Finance page starts that read in the same moment as the count, so the count looks for it a moment later. */
const SAME_MOMENT_MS = 50;

/**
 * Home's own read (`my_home_needs`, also on the Finance page) already lists every waiting item, so counting again beside it does the same work twice in the
 * database (#3757). Undefined = count in the database: Home is not read, is late, failed, has a failed part, or a decision came after it.
 */
async function countFromHome(client: QueryClient, key: readonly unknown[], orgId: string, userId: string): Promise<number | undefined> {
  await new Promise((resolve) => { setTimeout(resolve, SAME_MOMENT_MS); });
  const home = client.getQueryCache().findAll({ queryKey: ['home-needs', orgId, userId] })
    .find((q) => q.state.fetchStatus === 'fetching' || Date.now() - q.state.dataUpdatedAt < HOME_FRESH_MS);
  if (!home) return undefined;
  if (home.state.fetchStatus === 'fetching') {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<void>((resolve) => { timer = setTimeout(resolve, HOME_WAIT_MS); });
    await Promise.race([home.promise?.catch(() => undefined), late]);
    clearTimeout(timer);
  }
  const { data, status, fetchStatus, isInvalidated } = home.state;
  if (status !== 'success' || fetchStatus === 'fetching' || isInvalidated || client.getQueryState(key)?.isInvalidated) return undefined;
  const { counts, failed } = data as HomeNeedsSnapshot;
  // Before migration 3118, Home stopped at the newest 200 waiting expense claims. At 200 or more, the badge asks the database for its own count.
  if (failed.length || (counts.expense ?? 0) >= INBOX_ROW_CAP) return undefined;
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

/** React to the waiting facts' own invalidations (the cache's `invalidate` action); the count key itself is not in the set, so this never loops. */
function useRefreshCountOnWaitingFacts(key: readonly unknown[]): void {
  const client = useContext(QueryClientContext);
  useEffect(() => {
    if (!client) return;
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      const action = (event as { action?: { type?: string } }).action;
      const root = (event as { query?: { queryKey?: unknown[] } }).query?.queryKey?.[0];
      if (action?.type === 'invalidate' && typeof root === 'string' && WAITING_FACT_ROOTS.has(root)) {
        forget(); // a reload before the new count arrives must count again
        void client.invalidateQueries({ queryKey: key });
      }
    });
    return unsubscribe;
  }, [client, key]);
}

export function useLiveWaitingForYouCount(enabled: boolean) {
  const { currentUser } = useAuth();
  const orgId = useOrgId();
  const userId = currentUser?.id;
  const client = useContext(QueryClientContext);
  // One key per viewer, so the listener below subscribes once per session, not once per render (#3617).
  const key = useMemo(() => waitingForYouCountKey(orgId, userId), [orgId, userId]);
  useRefreshCountOnWaitingFacts(key);
  return useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const count = (await countFromHome(client!, key, orgId!, userId!)) ?? await readWaitingForYouCount({ signal });
      if (!signal.aborted) remember(key, count); // a count that a decision overtook is not kept
      return count;
    },
    initialData: () => remembered(key)?.data,
    initialDataUpdatedAt: () => remembered(key)?.at,
    staleTime: BADGE_COUNT_STALE_TIME,
    enabled: Boolean(client) && Boolean(orgId && userId) && enabled,
  });
}

/** A bare render (tests, no provider) has nothing to count and requests nothing, as the other waiting reads. */
const INERT_COUNT = { data: undefined as number | undefined, isPending: false, isError: false, refetch: () => undefined as unknown };

export function useWaitingForYouCount(enabled = true) {
  const client = useContext(QueryClientContext);
  // eslint-disable-next-line react-hooks/rules-of-hooks -- the client is fixed for the life of the tree (as useDatabaseWaiting)
  return client ? useLiveWaitingForYouCount(enabled) : INERT_COUNT;
}

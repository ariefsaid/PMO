import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { QueryClientContext, type QueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import type { Role } from '@/src/auth/AuthContext';
import { readApprovalsInbox, type ApprovalsInboxRaw } from '@/src/lib/db/approvalsInbox';

/** Query roots of the lists the inbox feeds; invalidating one of them (a decision was made) makes the shared result stale. */
const FED_ROOTS = new Set([
  'procurements', 'timesheets-awaiting', 'timesheets-reopenable-approved', 'expense-claims-awaiting', 'imprest-awaiting', 'salesInvoices',
  'leave-requests', 'medical-releases', 'medical-release-can-enter', 'material-requests', 'work-order-acceptances',
  'waiting-decisions', 'decision-standing', 'timesheet-pushes-attention',
]);
const inboxKey = (orgId: string | undefined, userId: string | undefined, role: Role | null) => ['approvals-inbox', orgId, userId, role] as const;

type Reader = (consumer: readonly unknown[]) => Promise<ApprovalsInboxRaw>;
const InboxContext = createContext<Reader | null>(null);

/**
 * One reader per page. A list that has not yet seen the current result takes it (lists that start together share the request in flight,
 * and a list that starts a moment later, once its own prerequisite resolved, takes the result already there). A list that has seen it
 * and asks again (its poll, a retry, a refetch after a decision) always reaches the database: a result is never served twice to the
 * same list, and one that a decision made stale is never served at all.
 */
function makeReader(client: QueryClient, key: readonly unknown[], role: Role | null): Reader {
  const seen = new Map<string, number>();
  return async (consumer) => {
    const who = JSON.stringify(consumer);
    const cached = client.getQueryState<ApprovalsInboxRaw>(key);
    if (cached?.data && cached.fetchStatus === 'idle' && !cached.isInvalidated && cached.dataUpdatedAt !== seen.get(who)) {
      seen.set(who, cached.dataUpdatedAt);
      return cached.data;
    }
    const data = await client.fetchQuery({ queryKey: key, queryFn: () => readApprovalsInbox(role), staleTime: 0 });
    seen.set(who, client.getQueryState(key)?.dataUpdatedAt ?? 0);
    return data;
  };
}

/**
 * N7: on the Approvals page, every per-kind list read takes its rows from ONE `approvals_inbox()` request. Outside this provider (every
 * other screen) each list keeps its own read. Without a data layer (a bare render) it does nothing.
 */
export function ApprovalsInboxProvider({ children }: { children: React.ReactNode }) {
  const client = useContext(QueryClientContext);
  const { currentUser, role } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  const reader = useMemo<Reader | null>(() => (client ? makeReader(client, inboxKey(orgId, userId, role), role) : null), [client, orgId, userId, role]);
  useEffect(() => {
    if (!client) return undefined;
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'invalidate' && FED_ROOTS.has(String(event.query.queryKey[0]))) {
        void client.invalidateQueries({ queryKey: ['approvals-inbox'], refetchType: 'none' });
      }
    });
    // Leaving the page ends the shared result: a decision made elsewhere must never meet one kept from before it.
    return () => { unsubscribe(); client.removeQueries({ queryKey: ['approvals-inbox'] }); };
  }, [client]);
  return <InboxContext.Provider value={reader}>{children}</InboxContext.Provider>;
}

/**
 * The query function of one kind: from the shared inbox read while on the Approvals page, otherwise the kind's own read.
 * `pick` turns the raw inbox into exactly what the kind's own read returned.
 */
// eslint-disable-next-line react-refresh/only-export-components -- a hook next to its provider; one file keeps the seam whole
export function useInboxQueryFn<T>(own: () => Promise<T>, pick: (inbox: ApprovalsInboxRaw) => T): (context?: { queryKey: readonly unknown[] }) => Promise<T> {
  const reader = useContext(InboxContext);
  return reader ? (context) => reader(context?.queryKey ?? []).then(pick) : () => own();
}

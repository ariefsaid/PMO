import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { readApprovalsInbox, type ApprovalsInboxRaw } from '@/src/lib/db/approvalsInbox';

/** Query roots of the lists the inbox feeds; invalidating one of them (a decision was made) makes the shared read stale. */
const FED_ROOTS = new Set([
  'procurements', 'timesheets-awaiting', 'timesheets-reopenable-approved', 'expense-claims-awaiting', 'imprest-awaiting', 'salesInvoices',
  'leave-requests', 'medical-releases', 'medical-release-can-enter', 'material-requests', 'work-order-acceptances',
  'waiting-decisions', 'decision-standing', 'timesheet-pushes-attention',
]);
const SHARED_WINDOW_MS = 10_000;
const inboxKey = (orgId: string | undefined, userId: string | undefined, role: string | null) => ['approvals-inbox', orgId, userId, role] as const;

type Reader = () => Promise<ApprovalsInboxRaw>;
const InboxContext = createContext<Reader | null>(null);

/**
 * N7: on the Approvals page, every per-kind list read takes its rows from ONE `approvals_inbox()` request. Reads that start together
 * share the request in flight; a late starter (a list that waits for a setting) reuses the result for a few seconds; a decision that
 * invalidates any fed list makes the shared result stale, so the refetch that follows reads the database again. Outside this provider
 * (every other screen) each list keeps its own read. Without a data layer (a bare render) it does nothing.
 */
export function ApprovalsInboxProvider({ children }: { children: React.ReactNode }) {
  const client = useContext(QueryClientContext);
  const { currentUser, role } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  const reader = useMemo<Reader | null>(() => {
    if (!client) return null;
    return () => client.fetchQuery({ queryKey: inboxKey(orgId, userId, role), queryFn: () => readApprovalsInbox(role), staleTime: SHARED_WINDOW_MS });
  }, [client, orgId, userId, role]);
  useEffect(() => {
    if (!client) return undefined;
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'invalidate' && FED_ROOTS.has(String(event.query.queryKey[0]))) {
        void client.invalidateQueries({ queryKey: ['approvals-inbox'], refetchType: 'none' });
      }
    });
    // Leaving the page ends the shared window: a decision made elsewhere must never meet a result kept from before it.
    return () => { unsubscribe(); client.removeQueries({ queryKey: ['approvals-inbox'] }); };
  }, [client]);
  return <InboxContext.Provider value={reader}>{children}</InboxContext.Provider>;
}

/**
 * The query function of one kind: from the shared inbox read while on the Approvals page, otherwise the kind's own read.
 * `pick` turns the raw inbox into exactly what the kind's own read returned.
 */
export function useInboxQueryFn<T>(own: () => Promise<T>, pick: (inbox: ApprovalsInboxRaw) => T): () => Promise<T> {
  const reader = useContext(InboxContext);
  return reader ? () => reader().then(pick) : own;
}

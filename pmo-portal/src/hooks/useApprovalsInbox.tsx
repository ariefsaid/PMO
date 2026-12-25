import React, { useContext, useEffect, useMemo } from 'react';
import { QueryClientContext, type QueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import type { Role } from '@/src/auth/AuthContext';
import { inboxKey } from '@/src/lib/approvals/inboxKey';
import { readApprovalsInbox, type ApprovalsInboxRaw } from '@/src/lib/db/approvalsInbox';
import { InboxContext, type InboxReader } from './inboxQueryFn';

// The query helper lives in its own module so the rail's hooks do not load this provider (#3534). Re-exported for every list that imports it here.
// eslint-disable-next-line react-refresh/only-export-components -- a hook next to its provider; the lists import it from here
export { useInboxQueryFn } from './inboxQueryFn';

/** Query roots of the lists the inbox feeds; invalidating one of them (a decision was made) makes the shared result stale. */
const FED_ROOTS = new Set([
  'procurements', 'timesheets-awaiting', 'timesheets-reopenable-approved', 'expense-claims-awaiting', 'imprest-awaiting', 'salesInvoices',
  'leave-requests', 'medical-releases', 'medical-release-can-enter', 'material-requests', 'work-order-acceptances',
  'waiting-decisions', 'decision-standing', 'timesheet-pushes-attention',
]);

/**
 * One reader per page. A list that has not yet seen the current result takes it (lists that start together share the request in flight,
 * and a list that starts a moment later, once its own prerequisite resolved, takes the result already there). A list that has seen it
 * and asks again (its poll, a retry, a refetch after a decision) always reaches the database: a result is never served twice to the
 * same list, and one that a decision made stale is never served at all.
 * A request that was on its way when a further decision was made holds the state from before it: it is dropped and asked again.
 * A polled list that already holds rows and was not invalidated is on a poll tick: it keeps its own narrow read, so the
 * whole inbox is asked only for first load and after a decision. While the request is in flight each list also reads for itself
 * and takes whichever answer comes first (useInboxQueryFn). If the inbox request fails (a timeout, say), every list on the
 * page reads for itself from then on, so one slow kind cannot blank the page.
 */
function makeReader(client: QueryClient, key: readonly unknown[], role: Role | null): { read: InboxReader; decided: () => void } {
  const seen = new Map<string, number>();
  let down = false; // ponytail: stays down for the page's life; a reload (or leaving and returning) tries the inbox again
  const waiting = new Set<string>(); // the lists that wait for the request on its way
  let outdated = false; // a decision was made after that request left
  let justAsked = false; // one decision refreshes several lists in one go: those share a request
  const onItsWay = () => client.getQueryState(key)?.fetchStatus === 'fetching';
  const decided = () => { if (onItsWay() && !justAsked) outdated = true; };
  const read: InboxReader = (consumer, polled) => {
    if (down) return null;
    if (polled) {
      const own = client.getQueryState(consumer);
      if (own?.data !== undefined && !own.isInvalidated) return null;
    }
    const who = JSON.stringify(consumer);
    const cached = client.getQueryState<ApprovalsInboxRaw>(key);
    if (cached?.data && cached.fetchStatus === 'idle' && !cached.isInvalidated && cached.dataUpdatedAt !== seen.get(who)) {
      seen.set(who, cached.dataUpdatedAt);
      return cached.data;
    }
    const again = onItsWay() && !justAsked && (outdated || waiting.has(who));
    if (again) void client.refetchQueries({ queryKey: key, exact: true }); // the lists that waited for the dropped request get this answer
    if (again || !onItsWay()) { waiting.clear(); outdated = false; justAsked = true; setTimeout(() => { justAsked = false; }, 0); }
    waiting.add(who);
    return client.fetchQuery({ queryKey: key, queryFn: ({ signal }) => readApprovalsInbox(role, undefined, signal), staleTime: 0, retry: false }).then(
      (data) => { seen.set(who, client.getQueryState(key)?.dataUpdatedAt ?? 0); return data; },
      () => { down = true; return null; },
    );
  };
  return { read, decided };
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
  const reader = useMemo(() => (client ? makeReader(client, inboxKey(orgId, userId, role), role) : null), [client, orgId, userId, role]);
  useEffect(() => {
    if (!client) return undefined;
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'invalidate' && FED_ROOTS.has(String(event.query.queryKey[0]))) {
        reader?.decided();
        void client.invalidateQueries({ queryKey: ['approvals-inbox'], refetchType: 'none' });
      }
    });
    // Leaving the page ends the shared result: a decision made elsewhere must never meet one kept from before it.
    return () => { unsubscribe(); void client.cancelQueries({ queryKey: ['approvals-inbox'] }); client.removeQueries({ queryKey: ['approvals-inbox'] }); };
  }, [client, reader]);
  return <InboxContext.Provider value={reader?.read ?? null}>{children}</InboxContext.Provider>;
}

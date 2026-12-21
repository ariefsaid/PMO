import { createContext, useContext } from 'react';
import type { ApprovalsInboxRaw } from '@/src/lib/db/approvalsInbox';

/**
 * A value (or `null`) now: the cached result, or `null` = this list reads for itself (a poll tick, or the inbox request failed).
 * A promise: the inbox request is in flight.
 */
export type InboxReader = (consumer: readonly unknown[], polled: boolean) => ApprovalsInboxRaw | null | Promise<ApprovalsInboxRaw | null>;

/** Set by `ApprovalsInboxProvider` (useApprovalsInbox.tsx). Lives here so the rail's hooks read it without loading the provider (#3534). */
export const InboxContext = createContext<InboxReader | null>(null);

/**
 * The query function of one kind: from the shared inbox read while on the Approvals page, otherwise the kind's own read.
 * `pick` turns the raw inbox into exactly what the kind's own read returned. `polled`: the list also refreshes on a timer.
 * While the inbox request is in flight the kind's own read starts at once, and the first answer wins (E02-REQ-01): one slow
 * inbox never holds a list. If both fail, the list shows its own read's error.
 */
export function useInboxQueryFn<T>(own: (context?: { signal?: AbortSignal }) => Promise<T>, pick: (inbox: ApprovalsInboxRaw) => T, polled = false): (context?: { queryKey: readonly unknown[]; signal?: AbortSignal }) => Promise<T> {
  const reader = useContext(InboxContext);
  if (!reader) return (context) => own(context);
  return async (context) => {
    const shared = reader(context?.queryKey ?? [], polled);
    if (!(shared instanceof Promise)) return shared ? pick(shared) : own(context);
    const mine = own(context);
    return Promise.any([mine, shared.then((inbox) => (inbox ? pick(inbox) : mine))]).catch((e: AggregateError) => { throw e.errors[0]; });
  };
}

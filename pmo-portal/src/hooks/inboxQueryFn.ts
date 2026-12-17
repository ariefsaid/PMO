import { createContext, useContext } from 'react';
import type { ApprovalsInboxRaw } from '@/src/lib/db/approvalsInbox';

/** `null` = this list reads for itself (a poll tick, or the inbox request failed). */
export type InboxReader = (consumer: readonly unknown[], polled: boolean) => Promise<ApprovalsInboxRaw | null>;

/** Set by `ApprovalsInboxProvider` (useApprovalsInbox.tsx). Lives here so the rail's hooks read it without loading the provider (#3534). */
export const InboxContext = createContext<InboxReader | null>(null);

/**
 * The query function of one kind: from the shared inbox read while on the Approvals page, otherwise the kind's own read.
 * `pick` turns the raw inbox into exactly what the kind's own read returned. `polled`: the list also refreshes on a timer.
 */
export function useInboxQueryFn<T>(own: () => Promise<T>, pick: (inbox: ApprovalsInboxRaw) => T, polled = false): (context?: { queryKey: readonly unknown[] }) => Promise<T> {
  const reader = useContext(InboxContext);
  return reader ? (context) => reader(context?.queryKey ?? [], polled).then((inbox) => (inbox ? pick(inbox) : own())) : () => own();
}

import { createContext, useContext } from 'react';
import type { ApprovalsInboxRaw } from '@/src/lib/db/approvalsInbox';

/**
 * A value (or `null`) now: the cached result, or `null` = this list reads for itself (a poll tick, or the inbox request failed).
 * A promise: the inbox request is in flight.
 */
export type InboxReader = (consumer: readonly unknown[], polled: boolean) => ApprovalsInboxRaw | null | Promise<ApprovalsInboxRaw | null>;

/** Set by `ApprovalsInboxProvider` (useApprovalsInbox.tsx). Lives here so the rail's hooks read it without loading the provider (#3534). */
export const InboxContext = createContext<InboxReader | null>(null);

/** How long a list waits for the shared inbox read before it also reads for itself. */
export const INBOX_WAIT_MS = 5_000;

/**
 * The query function of one kind: from the shared inbox read while on the Approvals page, otherwise the kind's own read.
 * `pick` turns the raw inbox into exactly what the kind's own read returned. `polled`: the list also refreshes on a timer.
 * A list waits for the inbox request, because its own read at the same moment does the same work twice in the database (#3757).
 * It reads for itself when the inbox request fails, when the inbox could not read this kind, or when the inbox has not answered
 * after INBOX_WAIT_MS; then the first answer wins (E02-REQ-01). If both fail, the list shows its own read's error.
 */
export function useInboxQueryFn<T>(own: (context?: { signal?: AbortSignal }) => Promise<T>, pick: (inbox: ApprovalsInboxRaw) => T, polled = false): (context?: { queryKey: readonly unknown[]; signal?: AbortSignal }) => Promise<T> {
  const reader = useContext(InboxContext);
  if (!reader) return (context) => own(context);
  return async (context) => {
    const signal = context?.signal; // read here, so leaving the page cancels this list
    let mine: Promise<T> | undefined;
    const readOwn = () => { signal?.throwIfAborted(); return (mine ??= own(context)); };
    const shared = Promise.resolve(reader(context?.queryKey ?? [], polled))
      .then((inbox) => (inbox ? { rows: pick(inbox) } : null)).catch(() => null)
      .then((picked) => (picked ? picked.rows : readOwn()));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'late'>((resolve) => { timer = setTimeout(() => resolve('late'), INBOX_WAIT_MS); });
    const first = await Promise.race([shared.then(() => 'done', () => 'done'), late]);
    clearTimeout(timer);
    if (first === 'done') return shared;
    return Promise.any([readOwn(), shared]).catch((e: AggregateError) => { throw e.errors[0]; });
  };
}

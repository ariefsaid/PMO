import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { LIST_STALE_TIME } from './queryPolicies';
import { isReadTimeout } from '@/src/lib/supabase/readTimeoutFetch';
import { invalidateOrgReads } from '@/src/lib/db/orgSettingsBatch';
import { viewOnlyGate } from '@/src/auth/viewOnlyGate';
import { offlineFrame } from '@/src/auth/offlineFrame';
import { safeTrack } from '@/src/lib/analytics/safeTrack';
import { isChunkLoadError, isMissedPageFile, reloadOnceForChunkError } from './chunkReload';
import { guardedRead, releaseHeldReads as releaseRepeatGuard } from './readRepeatGuard';

// A read the database refused (permission denied, expired/invalid token, 401/403) answers the same again: ask once.
// PGRST116 (a single-row read found no row) is the final not-found/no-access answer, not a transient failure.
// P0002 is the same answer from a database function, e.g. the money of a project this manager does not run.
const REFUSED_CODES = new Set(['PGRST116', 'P0002', '42501', 'PGRST301', 'PGRST302', '28000', '28P01']);
export function retryUnlessRefused(failureCount: number, error: unknown): boolean {
  const e = error as { code?: unknown; status?: unknown } | null;
  if ((typeof e?.code === 'string' && REFUSED_CODES.has(e.code)) || e?.status === 401 || e?.status === 403) return false;
  // A read that ran out its 30 s may still be running in the database. Sending it again doubles the load and the wait.
  if (isReadTimeout(error)) return false;
  // A repository file that did not download was already asked for three times (`lazyRepository`).
  if (isChunkLoadError(error)) return false;
  return failureCount < 1;
}

/**
 * #3733: a page whose parts each ask for the same record sent a refused read once per part, because a read with no data
 * is asked again by every part that opens. A refusal that says "no such record or no right to it" is final, so the answer
 * is kept for one list stale time and handed to the parts that open later. Sign-in expiry is not kept: a new token answers it.
 * A click (the Retry button), a save, a failed save and an emptied cache (another account) end the hold.
 */
const HELD_REFUSALS = new Set(['PGRST116', 'P0002', '42501']);
const heldRefusals = new Map<string, { error: unknown; at: number }>();
const isHeldRefusal = (error: unknown): boolean => {
  const e = error as { code?: unknown; status?: unknown } | null;
  return (typeof e?.code === 'string' && HELD_REFUSALS.has(e.code)) || e?.status === 403;
};
function releaseHeldReads(): void {
  heldRefusals.clear();
  releaseRepeatGuard();
}
// A Retry button, by mouse, touch or keyboard, is a click. Capture runs before the button's own handler starts the read.
if (typeof window !== 'undefined') window.addEventListener('click', () => heldRefusals.clear(), { capture: true, passive: true });
const answeredRead: typeof guardedRead = async (read, context, query) => {
  const held = heldRefusals.get(query.queryHash);
  if (held && performance.now() - held.at < LIST_STALE_TIME) throw held.error;
  try {
    return await guardedRead(read, context, query);
  } catch (error) {
    if (isHeldRefusal(error)) heldRefusals.set(query.queryHash, { error, at: performance.now() });
    throw error;
  }
};

/**
 * #3289: a page part shows without its repository files, so a file that does not download fails the first read that needs it.
 * That is still a page part that did not load, so it takes the reload message, not the message of a refused read. A file that
 * no page part owns stays with the read that asked for it. Rows that are already on the screen stay.
 */
const missesItsFile = (error: unknown, query: { state: { data: unknown } }): boolean => query.state.data === undefined && isMissedPageFile(error);

// Shared singleton (ADR-0005, target-arch §9): lists are fresh 45s, kept 5m, retry once unless refused.
export const queryClient = new QueryClient({
  // The same rule as for a page file: an old tab reloads once by itself. After that the error screen offers Reload.
  queryCache: new QueryCache({
    onError: (error, query) => { if (missesItsFile(error, query)) safeTrack(() => { reloadOnceForChunkError(error.message); }); },
  }),
  // #2794: runs before the mutation function, so a save is refused unsent while an Admin views as a job role.
  // #3201: the same while the frame shows a stored profile, so a save is not queued for later either.
  // #3314: the two releases run before the save's own handlers, so the reads those refresh are never held back.
  mutationCache: new MutationCache({
    onMutate: () => { viewOnlyGate.assertMayWrite(); offlineFrame.assertMayWrite(); },
    onSuccess: releaseHeldReads,
    onError: releaseHeldReads,
  }),
  defaultOptions: {
    queries: {
      staleTime: LIST_STALE_TIME, gcTime: 300_000, retry: retryUnlessRefused, throwOnError: missesItsFile, refetchOnWindowFocus: false,
      // #3314: no single read may repeat without end. A `persister` alone would change the offline default, so it is stated.
      persister: answeredRead, networkMode: 'online',
    },
  },
});

// A write may change an organisation setting: the shared organisation read is dropped so the next reader asks again.
queryClient.getMutationCache().subscribe((event) => {
  if (event.type === 'updated' && ['pending', 'success', 'error'].includes(event.action.type)) invalidateOrgReads();
});

// An account change empties the cache. The next account's reads are new reads, so the repeat guard starts afresh (#3314).
const queryCache = queryClient.getQueryCache();
queryCache.subscribe((event) => {
  if (event.type === 'removed' && queryCache.getAll().length === 0) releaseHeldReads();
});

import { MutationCache, QueryClient } from '@tanstack/react-query';
import { LIST_STALE_TIME } from './queryPolicies';
import { isReadTimeout } from '@/src/lib/supabase/readTimeoutFetch';
import { invalidateOrgReads } from '@/src/lib/db/orgSettingsBatch';
import { viewOnlyGate } from '@/src/auth/viewOnlyGate';
import { guardedRead, releaseHeldReads } from './readRepeatGuard';

// A read the database refused (permission denied, expired/invalid token, 401/403) answers the same again: ask once.
// PGRST116 (a single-row read found no row) is the final not-found/no-access answer, not a transient failure.
// P0002 is the same answer from a database function, e.g. the money of a project this manager does not run.
const REFUSED_CODES = new Set(['PGRST116', 'P0002', '42501', 'PGRST301', 'PGRST302', '28000', '28P01']);
export function retryUnlessRefused(failureCount: number, error: unknown): boolean {
  const e = error as { code?: unknown; status?: unknown } | null;
  if ((typeof e?.code === 'string' && REFUSED_CODES.has(e.code)) || e?.status === 401 || e?.status === 403) return false;
  // A read that ran out its 30 s may still be running in the database. Sending it again doubles the load and the wait.
  if (isReadTimeout(error)) return false;
  return failureCount < 1;
}

// Shared singleton (ADR-0005, target-arch §9): lists are fresh 45s, kept 5m, retry once unless refused.
export const queryClient = new QueryClient({
  // #2794: runs before the mutation function, so a save is refused unsent while an Admin views as a job role.
  // #3314: the two releases run before the save's own handlers, so the reads those refresh are never held back.
  mutationCache: new MutationCache({
    onMutate: () => viewOnlyGate.assertMayWrite(),
    onSuccess: releaseHeldReads,
    onError: releaseHeldReads,
  }),
  defaultOptions: {
    queries: {
      staleTime: LIST_STALE_TIME, gcTime: 300_000, retry: retryUnlessRefused, refetchOnWindowFocus: false,
      // #3314: no single read may repeat without end. A `persister` alone would change the offline default, so it is stated.
      persister: guardedRead, networkMode: 'online',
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

import { QueryClient } from '@tanstack/react-query';
import { LIST_STALE_TIME } from './queryPolicies';
import { invalidateOrgReads } from '@/src/lib/db/orgSettingsBatch';

// A read the database refused (permission denied, expired/invalid token, 401/403) answers the same again: ask once.
const REFUSED_CODES = new Set(['42501', 'PGRST301', 'PGRST302', '28000', '28P01']);
export function retryUnlessRefused(failureCount: number, error: unknown): boolean {
  const e = error as { code?: unknown; status?: unknown } | null;
  if ((typeof e?.code === 'string' && REFUSED_CODES.has(e.code)) || e?.status === 401 || e?.status === 403) return false;
  return failureCount < 1;
}

// Shared singleton (ADR-0005, target-arch §9): lists are fresh 45s, kept 5m, retry once unless refused.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: LIST_STALE_TIME, gcTime: 300_000, retry: retryUnlessRefused, refetchOnWindowFocus: false },
  },
});

queryClient.getQueryCache().subscribe((event) => {
  if (event.type === 'updated' && event.action.type === 'fetch') performance.mark('q:fetch:' + JSON.stringify(event.query.queryKey).slice(0, 90));
  if (event.type === 'added') performance.mark('q:add:' + JSON.stringify(event.query.queryKey).slice(0, 90));
});
// A write may change an organisation setting: the shared organisation read is dropped so the next reader asks again.
queryClient.getMutationCache().subscribe((event) => {
  if (event.type === 'updated' && ['pending', 'success', 'error'].includes(event.action.type)) invalidateOrgReads();
});

import type { QueryClient, QueryKey } from '@tanstack/react-query';

/**
 * Reuse fresh rows while keeping the actual read batched and respecting query invalidation.
 * Only a first load of an id set may reuse rows (a page change shows rows already read); a refetch of the
 * same set (Refresh, invalidation, window focus) always reads, so a failed read is never answered from the cache.
 */
export async function readCachedProjectRows<T>(client: QueryClient, prefix: QueryKey, ids: string[], read: (ids: string[]) => Promise<Record<string, T>>, options: { refetch?: boolean; signal?: AbortSignal } = {}): Promise<Record<string, T>> {
  const result: Record<string, T> = {};
  const missing: string[] = [];
  for (const id of ids) {
    const state = client.getQueryState<T>([...prefix, id]);
    if (!options.refetch && state?.data !== undefined && !state.isInvalidated && Date.now() - state.dataUpdatedAt < 15_000) result[id] = state.data;
    else missing.push(id);
  }
  if (missing.length) {
    const fetched = await read(missing);
    for (const [id, value] of Object.entries(fetched)) {
      if (missing.includes(id)) {
        result[id] = value;
        // A read finishing after its query was aborted (sign-out, identity change) must not seed the cache.
        if (!options.signal?.aborted) client.setQueryData([...prefix, id], value);
      }
    }
  }
  return result;
}

import type { QueryClient, QueryKey } from '@tanstack/react-query';

/** Reuse fresh rows while keeping the actual read batched and respecting query invalidation. */
export async function readCachedProjectRows<T>(client: QueryClient, prefix: QueryKey, ids: string[], read: (ids: string[]) => Promise<Record<string, T>>): Promise<Record<string, T>> {
  const result: Record<string, T> = {};
  const missing: string[] = [];
  for (const id of ids) {
    const state = client.getQueryState<T>([...prefix, id]);
    if (state?.data !== undefined && !state.isInvalidated && Date.now() - state.dataUpdatedAt < 15_000) result[id] = state.data;
    else missing.push(id);
  }
  if (missing.length) {
    const fetched = await read(missing);
    for (const [id, value] of Object.entries(fetched)) {
      if (missing.includes(id)) {
        result[id] = value;
        client.setQueryData([...prefix, id], value);
      }
    }
  }
  return result;
}

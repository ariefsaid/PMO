import { useEffect, useState } from 'react';
import { useInfiniteQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';

interface PickerPage<T> {
  rows: T[];
  hasMore: boolean;
}

/** Keep each typed term in its own cache entry and read the next bounded page on demand. */
export function usePagedPickerSearch<T extends { id: string }>(
  key: QueryKey,
  enabled: boolean,
  read: (search: string, offset: number) => Promise<PickerPage<T>>,
) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);

  const settled = typed.trim() === search;
  const queryKey = [...key, search];
  const page = useInfiniteQuery({
    queryKey,
    enabled: enabled && open && settled,
    queryFn: ({ pageParam }) => read(search, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, _pages, offset) => last.hasMore ? offset + 25 : undefined,
  });

  const rows = new Map<string, T>();
  if (settled) {
    for (const result of page.data?.pages ?? []) {
      for (const row of result.rows) rows.set(row.id, row);
    }
  }
  const loading = !settled || page.isPending || (page.isFetching && page.isError);

  return {
    rows: [...rows.values()],
    status: loading ? 'loading' : page.isError ? 'error' : 'ready',
    onQueryChange: setTyped,
    onOpenChange: (next: boolean) => {
      setOpen(next);
      if (!next) {
        setTyped('');
        setSearch('');
      }
    },
    onRetry: () => {
      // The cache marks the request as fetching before the Retry button rerenders.
      if (enabled && open && settled && client.getQueryState(queryKey)?.fetchStatus === 'idle') {
        void page.refetch({ cancelRefetch: false });
      }
    },
    hasMore: settled && Boolean(page.hasNextPage),
    onLoadMore: () => { if (open && settled && page.hasNextPage && !page.isFetching) void page.fetchNextPage({ cancelRefetch: false }); },
  } as const;
}

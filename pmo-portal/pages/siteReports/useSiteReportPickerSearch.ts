import { useEffect, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';

type Page<T> = { rows: T[]; hasMore: boolean };
type LoadPage<T> = (query: string, offset: number) => Promise<Page<T>>;

/** The empty search can also be read by a screen to tell initial loading, failure and no choices apart. */
export function useSiteReportPickerPages<T>(
  scope: readonly unknown[], query: string, enabled: boolean, loadPage: LoadPage<T>,
) {
  return useInfiniteQuery({
    queryKey: [...scope, query],
    queryFn: ({ pageParam }) => loadPage(query, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => last.hasMore ? pages.reduce((n, page) => n + page.rows.length, 0) : undefined,
    enabled,
    staleTime: 30_000,
  });
}

export function useSiteReportPickerSearch<T extends { id: string }>(
  scope: readonly unknown[], enabled: boolean, loadPage: LoadPage<T>,
) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);

  const settled = typed.trim() === query;
  const pages = useSiteReportPickerPages(scope, query, enabled && open && settled, loadPage);
  const status = !settled || pages.isPending || (pages.isError && pages.isFetching)
    ? 'loading' : pages.isError ? 'error' : 'ready';
  const rows = new Map<string, T>();
  if (settled) pages.data?.pages.forEach((page) => page.rows.forEach((row) => rows.set(row.id, row)));
  return {
    rows: [...rows.values()],
    status,
    onQueryChange: setTyped,
    onOpenChange: setOpen,
    onRetry: () => {
      if (enabled && open && settled && !pages.isFetching) void pages.refetch({ cancelRefetch: false });
    },
    hasMore: settled && pages.hasNextPage,
    onLoadMore: () => { if (pages.hasNextPage && !pages.isFetching) void pages.fetchNextPage(); },
  } as const;
}

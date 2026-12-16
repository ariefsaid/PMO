import { useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useAuth } from '@/src/auth/useAuth';
import { projectKeys } from './projectQueryKeys';
import type { ProjectPickerOption } from '@/src/lib/db/projects';
import type { ProjectStatus } from '@/src/lib/db/projectTransitions';

const DEBOUNCE_MS = 250;

/**
 * The shared project search binding (#3553): type-ahead over name, short name and code, one bounded server page
 * at a time, read only while the picker is open. The query is part of the cache key, so a slow answer to an
 * earlier text can never replace the rows of the current text; while the typed text is ahead of the searched text
 * the status is `loading`, not the old rows. `statuses` narrows the eligible stage (stock issues only to Ongoing projects); `anyStage` keeps a picker that offered every project. Spread `serverSearch` into `<Combobox serverSearch>`.
 */
export function useProjectSearch(scope: { statuses?: readonly ProjectStatus[]; anyStage?: boolean } = {}) {
  const { statuses, anyStage } = scope;
  const orgId = useAuth().currentUser?.org_id;
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const q = useInfiniteQuery({
    queryKey: [...projectKeys.all(orgId), 'picker-search', anyStage ? 'any' : statuses?.join(',') ?? '', search],
    queryFn: ({ pageParam }) => repositories.project.searchPickerOptions({ query: search, offset: pageParam, ...(statuses ? { statuses } : {}), ...(anyStage ? { anyStage } : {}) }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.hasMore ? pages.reduce((n, p) => n + p.rows.length, 0) : undefined),
    enabled: Boolean(orgId) && open,
  });
  const rows = useMemo(() => {
    const seen = new Set<string>();
    return (q.data?.pages.flatMap((p) => p.rows) ?? []).filter((r: ProjectPickerOption) => !seen.has(r.id) && seen.add(r.id));
  }, [q.data]);
  const settled = typed.trim() === search;
  // A retry in flight reads as loading, not as the old error.
  const status: 'loading' | 'ready' | 'error' = q.isError && !q.isFetching ? 'error' : q.isPending || q.isFetching && q.isError || !settled ? 'loading' : 'ready';
  return {
    rows,
    status,
    onQueryChange: setTyped,
    onOpenChange: setOpen,
    onRetry: () => { if (!q.isFetching) void q.refetch({ cancelRefetch: false }); },
    hasMore: Boolean(q.hasNextPage),
    onLoadMore: () => { if (!q.isFetchingNextPage) void q.fetchNextPage(); },
  };
}

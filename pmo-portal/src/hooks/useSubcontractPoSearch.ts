import { useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useAuth } from '@/src/auth/useAuth';
import type { SubcontractPoOption } from '@/src/lib/db/subcontractCertificates';

const ROOT = 'subcontract-certificates';
const DEBOUNCE_MS = 250;

const projectScopeKey = (projectIds: readonly string[] | undefined): string =>
  projectIds === undefined ? '*' : [...new Set(projectIds)].sort().join(',');

/**
 * The subcontract purchase-order picker search, modelled on `useProjectSearch`: type-ahead over PO number and
 * procurement title, one bounded server page at a time, read only while the picker is open. The query is part
 * of the cache key, so a slow answer to an earlier text can never replace the rows of the current text; while
 * the typed text is ahead of the searched text the status is `loading`, not the old rows. `projectIds` narrows
 * the eligible projects (an empty list reads nothing, never all). Spread `serverSearch` into `<Combobox serverSearch>`.
 */
export function useSubcontractPoSearch(scope: { projectIds?: readonly string[] } = {}) {
  const { projectIds } = scope;
  const orgId = useAuth().currentUser?.org_id;
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  const scopeKey = projectScopeKey(projectIds);
  const q = useInfiniteQuery({
    queryKey: [ROOT, orgId, 'po-search', scopeKey, search],
    queryFn: ({ pageParam }) => repositories.subcontractCertificates.searchSubcontractPos({
      query: search,
      offset: pageParam,
      ...(projectIds !== undefined ? { projectIds } : {}),
    }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.hasMore ? pages.reduce((n, p) => n + p.rows.length, 0) : undefined),
    enabled: Boolean(orgId) && open,
  });
  const rows = useMemo(() => {
    const seen = new Set<string>();
    return (q.data?.pages.flatMap((p) => p.rows) ?? []).filter((r: SubcontractPoOption) => !seen.has(r.po_id) && seen.add(r.po_id));
  }, [q.data]);
  const settled = typed.trim() === search;
  // A retry in flight reads as loading, not as the old error.
  const status: 'loading' | 'ready' | 'error' = q.isError && !q.isFetching ? 'error' : q.isPending || q.isFetching && q.isError || !settled ? 'loading' : 'ready';
  return {
    rows,
    status,
    onQueryChange: setTyped,
    onOpenChange: setOpen,
    onRetry: () => { if (!q.isFetching) void q.refetch(); },
    hasMore: Boolean(q.hasNextPage),
    onLoadMore: () => { if (!q.isFetchingNextPage) void q.fetchNextPage(); },
  };
}

/** One bounded read so a chosen PO stays named when it is not on the current search page. */
export function useSubcontractPoById(id: string | undefined, enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: [ROOT, orgId, 'po-by-id', id ?? ''],
    queryFn: () => repositories.subcontractCertificates.getSubcontractPoById(id as string),
    enabled: Boolean(orgId && id) && enabled,
  });
}

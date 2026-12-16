import { useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useOrgId } from '@/src/hooks/useOrgId';
import type { AssetPickerRow } from '@/src/lib/db/equipment';

const DEBOUNCE_MS = 250;

/**
 * The shared asset picker's server search (ux3551): type-ahead over the machine register's name and code, one bounded
 * server page at a time, read only while the picker is open. The query is part of the cache key, so a slow answer to an
 * earlier text can never replace the rows of the current text; while the typed text is ahead of the searched text the
 * status is `loading`, not the old rows. The key sits under the `equipment-assets` root, so a register write refreshes
 * the picker too. `rentedOnly` keeps the rental invoice check's subset of the register. Spread into `<Combobox serverSearch>`.
 */
export function useEquipmentAssetSearch(scope: { rentedOnly?: boolean; excludeIds?: readonly string[] } = {}) {
  const orgId = useOrgId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  // The exclusion set is part of the cache key (sorted, joined): a changed eligibility set is a different search.
  const excludedKey = [...new Set(scope.excludeIds ?? [])].sort().join(',');
  const q = useInfiniteQuery({
    queryKey: ['equipment-assets', orgId, 'picker-search', scope.rentedOnly ? 'rented' : 'any', excludedKey, search],
    queryFn: ({ pageParam }) => repositories.equipment.searchAssetPickerOptions({
      query: search, offset: pageParam,
      ...(scope.rentedOnly ? { ownership: 'rented' as const } : {}),
      ...(excludedKey ? { excludeIds: excludedKey.split(',') } : {}),
    }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.hasMore ? pages.reduce((n, p) => n + p.rows.length, 0) : undefined),
    enabled: Boolean(orgId) && open,
  });
  const rows = useMemo(() => {
    const seen = new Set<string>();
    return (q.data?.pages.flatMap((p) => p.rows) ?? []).filter((r: AssetPickerRow) => !seen.has(r.id) && seen.add(r.id));
  }, [q.data]);
  const settled = typed.trim() === search;
  const status: 'loading' | 'ready' | 'error' = q.isError ? 'error' : q.isPending || !settled ? 'loading' : 'ready';
  return {
    rows,
    status,
    onQueryChange: setTyped,
    onOpenChange: setOpen,
    onRetry: () => void q.refetch(),
    hasMore: Boolean(q.hasNextPage),
    onLoadMore: () => { if (!q.isFetchingNextPage) void q.fetchNextPage(); },
  };
}

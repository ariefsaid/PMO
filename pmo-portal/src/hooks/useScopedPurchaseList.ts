import { PURCHASE_BATCH_SIZE, PURCHASE_PAGE_SIZE } from '@/src/lib/purchasePageSizes';
import { useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';

import type { PurchaseScopedPage } from '@/src/lib/db/purchaseScopedPage';

/** Where the next page starts: after the last row of `page`, with `loaded` rows read so far. */
function nextStart(page: PurchaseScopedPage | undefined, loaded = page?.rows.length ?? 0) {
  const last = page?.rows.at(-1);
  return last ? { cursor: { createdAt: last.created_at, id: last.id }, loaded } : undefined;
}

/** Somebody changed a purchase in this list between two page reads, so the pages do not belong together. */
class PurchaseListChanged extends Error {}
const MAX_FRESH_STARTS = 2;

/** Keep one cursor chain for paging and whole-set views. Only complete sets may feed totals or export. */
export function useScopedPurchaseList(enabled: boolean, requestedPage = 1, wholeSet = true) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  const first = useQuery({
    queryKey: ['procurements', orgId, 'scoped-first', userId],
    queryFn: ({ signal }) => repositories.procurement.scopedPage(undefined, signal),
    enabled: enabled && Boolean(orgId && userId),
    retry: false,
  });
  const [startedAt, setStartedAt] = useState(0);
  useEffect(() => {
    if (!first.data || first.data.rows.length === first.data.filteredTotal) return;
    let second: number | undefined;
    const firstFrame = requestAnimationFrame(() => { second = requestAnimationFrame(() => setStartedAt(first.dataUpdatedAt)); });
    return () => { cancelAnimationFrame(firstFrame); if (second !== undefined) cancelAnimationFrame(second); };
  }, [first.data, first.dataUpdatedAt]);
  const needsMore = Boolean(first.data && first.data.rows.length < first.data.filteredTotal);
  const more = useInfiniteQuery({
    queryKey: ['procurements', orgId, 'scoped-pages', userId, first.data?.setRevision, first.dataUpdatedAt],
    initialPageParam: nextStart(first.data),
    queryFn: async ({ pageParam, signal }) => {
      if (!pageParam || !first.data) throw new Error('Purchase cursor unavailable');
      // Batch whole-set continuations to avoid recomputing scope and routes for every visible page.
      const remainder = wholeSet && startedAt === first.dataUpdatedAt && first.data.filteredTotal > 2 * PURCHASE_PAGE_SIZE;
      // Three batches or more go together (#2480). For two, finding where the second starts costs what it saves.
      const rest = remainder && first.data.filteredTotal - pageParam.loaded > 2 * PURCHASE_BATCH_SIZE;
      const page = rest
        ? await repositories.procurement.scopedRest(first.data, pageParam.cursor, pageParam.loaded, signal)
        : await repositories.procurement.scopedPage({ cursor: pageParam.cursor, ...(remainder ? { remainder: true } : {}) }, signal);
      if (first.data.setRevision && page.setRevision && page.setRevision !== first.data.setRevision &&
          page.mayOrder === first.data.mayOrder && page.mayReadAllCases === first.data.mayReadAllCases) {
        throw new PurchaseListChanged('Purchase list changed while loading');
      }
      if (!page.rows.length || !first.data.setRevision || page.setRevision !== first.data.setRevision ||
          page.filteredTotal !== first.data.filteredTotal || page.total !== first.data.total ||
          page.mayOrder !== first.data.mayOrder || page.mayReadAllCases !== first.data.mayReadAllCases) {
        throw new Error('Purchase list changed while loading');
      }
      return page;
    },
    getNextPageParam: (last, pages) => {
      const loaded = (first.data?.rows.length ?? 0) + pages.reduce((n, p) => n + p.rows.length, 0);
      return loaded < last.filteredTotal ? nextStart(last, loaded) : undefined;
    },
    enabled: false,
    retry: false,
  });
  const prefix = useMemo(() => {
    if (!first.data) return undefined;
    const pages = [first.data, ...(more.data?.pages ?? [])];
    const rows = pages.flatMap(page => page.rows);
    const lastSize = pages.at(-1)?.rows.length;
    if (rows.length > first.data.filteredTotal || new Set(rows.map(row => row.id)).size !== rows.length ||
        (rows.length < first.data.filteredTotal && lastSize !== PURCHASE_PAGE_SIZE && lastSize !== PURCHASE_BATCH_SIZE)) return null;
    return rows;
  }, [first.data, more.data]);
  // A changed list is normal while colleagues work: read it again from page one before calling it a failure.
  const [freshStart, setFreshStart] = useState({ count: 0, from: '' });
  const readKey = `${first.data?.setRevision}:${first.dataUpdatedAt}`;
  const changed = more.error instanceof PurchaseListChanged;
  const startAgain = changed && freshStart.from !== readKey && freshStart.count < MAX_FRESH_STARTS;
  const restarting = changed && (startAgain || freshStart.from === readKey);
  const { refetch: refetchFirst } = first;
  useEffect(() => {
    if (!startAgain) return;
    setFreshStart(({ count }) => ({ count: count + 1, from: readKey }));
    void refetchFirst();
  }, [startAgain, readKey, refetchFirst]);
  const isError = first.isError || (more.isError && !restarting) || prefix === null;
  const loaded = enabled && !isError ? prefix ?? undefined : undefined;
  const complete = Boolean(loaded && loaded.length === first.data?.filteredTotal);
  useEffect(() => { if (complete) setFreshStart((state) => (state.count ? { count: 0, from: '' } : state)); }, [complete]);
  const demand = requestedPage > Math.ceil((loaded?.length ?? 0) / PURCHASE_PAGE_SIZE) || (wholeSet && startedAt === first.dataUpdatedAt);
  const { fetchNextPage, isFetching } = more;
  useEffect(() => {
    if (enabled && demand && needsMore && !complete && !isError && !restarting && !isFetching && !first.isFetching) {
      void fetchNextPage({ cancelRefetch: false });
    }
  }, [enabled, demand, needsMore, complete, isError, restarting, isFetching, first.isFetching, fetchNextPage, loaded]);
  return {
    first: enabled && !isError ? first.data : undefined, loaded, data: complete ? loaded : undefined,
    isPending: !complete && !isError, isError,
    refetch: () => first.refetch(),
  };
}

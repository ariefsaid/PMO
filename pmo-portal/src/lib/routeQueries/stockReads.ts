import type { QueryClient } from '@tanstack/react-query';
import { LIST_STALE_TIME } from '../queryPolicies';
import { repositories } from '../repositories';
import type { StockDocumentFilters } from '../db/stockDocuments';
import type { StockItemPageFilter } from '../db/stockMaster';
import type { StockLedgerFilters } from '../db/stockReports';

/** The stock reads the stock pages share with the early route read, so a read started with the navigation is the one the page finds. */
export const STOCK_LEDGER_PAGE_SIZE = 100;
export const STOCK_DOCUMENTS_PAGE_SIZE = 50;

export const stockUnitsQuery = (orgId: string | undefined) => ({
  queryKey: ['stock-units', orgId, 'all'] as const,
  queryFn: () => repositories.stock.master.listUnits(true),
});
export const stockWarehousesQuery = (orgId: string | undefined) => ({
  queryKey: ['stock-warehouses', orgId, 'all'] as const,
  queryFn: () => repositories.stock.master.listWarehouses(true),
});
export const stockItemsAllQuery = (orgId: string | undefined) => ({
  queryKey: ['stock-items', orgId, 'all'] as const,
  queryFn: () => repositories.stock.master.listItems(true),
});
export const stockTagNamesQuery = (orgId: string | undefined, userId: string | undefined) => ({
  queryKey: ['stock-tags', orgId, 'item-names', userId] as const,
  queryFn: () => repositories.stock.master.listItemTagNames(),
});

/** #3275: one server page of the material master list. The key carries every filter, so each page and search is its own entry. */
export const stockItemsPageQuery = (orgId: string | undefined, filters: StockItemPageFilter) => {
  const page = Math.max(1, Math.trunc(filters.page ?? 1));
  const pageSize = Math.min(200, Math.max(1, Math.trunc(filters.pageSize ?? 50)));
  const search = (filters.search ?? '').trim();
  return {
    queryKey: ['stock-items', orgId, 'page', filters.includeArchived === true, search, filters.categoryId ?? '', filters.needsQualityCheck === true, filters.needsHeatNumber === true, filters.tagIds ?? null, filters.ids ?? null, filters.excludeIds ?? null, filters.sortKey ?? 'code', filters.sortDir ?? 'asc', page, pageSize],
    queryFn: () => repositories.stock.master.listItemsPage({ ...filters, search, page, pageSize }),
  };
};
export const stockMaterialCategoriesQuery = (orgId: string | undefined) => ({
  queryKey: ['stock-material-categories', orgId] as const,
  queryFn: () => repositories.stock.master.listMaterialCategories(),
});
export const stockItemQuantitiesQuery = (orgId: string | undefined) => ({
  queryKey: ['stock-on-hand', orgId, 'per-item'] as const,
  queryFn: () => repositories.stock.reports.itemQuantities(),
});
export const stockAtRiskQuery = (orgId: string | undefined) => ({
  queryKey: ['stock-at-risk', orgId] as const,
  queryFn: () => repositories.stock.reports.atRisk(),
});

/** Tag names of the tagged items. The item list's rows carry their tag's name, so a running or finished list answers. */
export const readStockItemTags = (client: QueryClient, orgId: string | undefined, userId: string | undefined) => () => {
  const items = stockItemsAllQuery(orgId);
  const listed = client.getQueryState(items.queryKey);
  if (listed && (listed.data !== undefined || listed.fetchStatus === 'fetching')) {
    return client.fetchQuery({ ...items, staleTime: LIST_STALE_TIME, retry: false })
      .then((rows) => rows.flatMap((r) => (r.tag?.name ? [{ itemId: r.id, tagName: r.tag.name }] : [])));
  }
  return client.fetchQuery({ ...stockTagNamesQuery(orgId, userId), staleTime: 5 * 60_000, retry: false });
};

export const stockBelowReorderQuery = (orgId: string | undefined, readTags: Parameters<typeof repositories.stock.reorder.worklist>[0]) => ({
  queryKey: ['stock-below-reorder', orgId] as const,
  queryFn: () => repositories.stock.reorder.worklist(readTags),
});

export const stockLedgerQuery = (orgId: string | undefined, filters: StockLedgerFilters, readTags: Parameters<typeof repositories.stock.reports.ledgerPage>[1]) => ({
  queryKey: ['stock-ledger', orgId, filters] as const,
  queryFn: ({ pageParam }: { pageParam: number | undefined }) => repositories.stock.reports.ledgerPage({ ...filters, beforeSeq: pageParam, limit: STOCK_LEDGER_PAGE_SIZE }, readTags),
  initialPageParam: undefined as number | undefined,
});
export const stockDocumentsQuery = (orgId: string | undefined, filters: Omit<StockDocumentFilters, 'before' | 'limit'>) => ({
  queryKey: ['stock-documents', orgId, filters] as const,
  queryFn: ({ pageParam }: { pageParam: { createdAt: string; id: string } | undefined }) => repositories.stock.documents.list({ ...filters, limit: STOCK_DOCUMENTS_PAGE_SIZE, before: pageParam }),
  initialPageParam: undefined as { createdAt: string; id: string } | undefined,
});
export const stockDocumentQuery = (orgId: string | undefined, id: string | undefined) => ({
  queryKey: ['stock-document', orgId, id] as const,
  queryFn: () => repositories.stock.documents.get(id as string),
});

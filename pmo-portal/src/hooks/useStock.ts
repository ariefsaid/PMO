import { stockOnHandPageQuery } from '@/src/lib/routeQueries/useStockOnHand';
import { useMemo } from 'react';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useAuth } from '@/src/auth/useAuth';
import { LIST_STALE_TIME } from '@/src/lib/queryPolicies';
import { can } from '@/src/auth/policy';
import type { StockItemFilters, StockItemInput, StockItemPageFilter, StockUnitInput, StockWarehouseInput } from '@/src/lib/db/stockMaster';
import type { StockDocumentFilters, StockDocumentInput } from '@/src/lib/db/stockDocuments';
import type { StockLedgerFilters, StockOnHandPageFilter } from '@/src/lib/db/stockReports';
import type { MaterialAllowanceInput } from '@/src/lib/db/stockAllowances';

/** Stock master data reads (#1512 S1). Every key carries the org id so the cache is tenant-scoped. */
// One read of a master list per org, archived rows included; a screen that hides archived rows filters them here, so the
// active and the full list never cost two reads (units, locations and the plain item list are small org-wide lists).
const activeOnly = <T extends { archived_at: string | null }>(rows: T[]) => rows.filter((r) => !r.archived_at);
export function useStockUnits(includeArchived = false, options?: { enabled?: boolean }) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['stock-units', orgId, 'all'], queryFn: () => repositories.stock.master.listUnits(true),
    select: includeArchived ? undefined : activeOnly, enabled: Boolean(orgId) && (options?.enabled ?? true),
  });
}
export function useStockItems(filters: boolean | StockItemFilters = false, options?: { enabled?: boolean }) {
  const orgId = useAuth().currentUser?.org_id;
  const plain = typeof filters === 'boolean' || (!filters.tagId && !filters.tagIds && filters.limit === undefined);
  const f: StockItemFilters = typeof filters === 'boolean' ? { includeArchived: filters } : filters;
  return useQuery({
    queryKey: plain ? ['stock-items', orgId, 'all'] : ['stock-items', orgId, f],
    queryFn: () => repositories.stock.master.listItems(plain ? true : f),
    select: plain && !f.includeArchived ? activeOnly : undefined,
    enabled: Boolean(orgId) && (options?.enabled ?? true),
  });
}
/** #3275: one server page of the material master list, with search, category, quality-check and archived
 *  filters applied server-side, plus the exact matching total. */
export function useStockItemsPage(filters: StockItemPageFilter, options?: { enabled?: boolean }) {
  const orgId = useAuth().currentUser?.org_id;
  const page = Math.max(1, Math.trunc(filters.page ?? 1));
  const pageSize = Math.min(200, Math.max(1, Math.trunc(filters.pageSize ?? 50)));
  const search = (filters.search ?? '').trim();
  return useQuery({
    queryKey: ['stock-items', orgId, 'page', filters.includeArchived === true, search, filters.categoryId ?? '', filters.needsQualityCheck === true, filters.needsHeatNumber === true, filters.tagIds ?? null, filters.ids ?? null, filters.excludeIds ?? null, filters.sortKey ?? 'code', filters.sortDir ?? 'asc', page, pageSize],
    queryFn: () => repositories.stock.master.listItemsPage({ ...filters, search, page, pageSize }),
    placeholderData: keepPreviousData,
    enabled: Boolean(orgId) && (options?.enabled ?? true),
  });
}

/** #3557: the material picker's search. One small page per request, more on demand; the key carries the search text and the
 *  eligibility (tags, excluded items), so a late answer to an earlier search lands under its own key and never in the current list. */
export const MATERIAL_SEARCH_PAGE = 20;
export function useStockItemSearch(input: { search: string; tagIds?: string[]; excludeIds?: string[] }, enabled: boolean) {
  const orgId = useAuth().currentUser?.org_id;
  const search = input.search.trim();
  return useInfiniteQuery({
    queryKey: ['stock-items', orgId, 'search', search, input.tagIds ?? null, input.excludeIds ?? null],
    queryFn: ({ pageParam }) => repositories.stock.master.listItemsPage({ search, tagIds: input.tagIds, excludeIds: input.excludeIds, page: pageParam, pageSize: MATERIAL_SEARCH_PAGE }),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (last.rows.length > 0 && all.reduce((n, p) => n + p.rows.length, 0) < last.total ? all.length + 1 : undefined),
    enabled: Boolean(orgId) && enabled && input.tagIds?.length !== 0,
    // #3564: opening the picker again asks the server again: an item added since the last search (the answer to a missing-material request) must show.
    staleTime: 0,
  });
}
/** #3557: only the named items (what a form already holds), archived ones too, so a saved line keeps its label and unit. */
export function useStockItemsByIds(ids: string[]) {
  const orgId = useAuth().currentUser?.org_id;
  const unique = useMemo(() => [...new Set(ids.filter(Boolean))].sort(), [ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  return useQuery({
    queryKey: ['stock-items', orgId, 'by-ids', unique],
    // A page holds 200 rows: more ids are read in groups of 200 together, so every name above that is still found.
    queryFn: async () => {
      const groups = Array.from({ length: Math.ceil(unique.length / 200) }, (_, i) => unique.slice(i * 200, (i + 1) * 200));
      const pages = await Promise.all(groups.map((ids) => repositories.stock.master.listItemsPage({ ids, includeArchived: true, page: 1, pageSize: 200 })));
      return { rows: pages.flatMap((page) => page.rows), total: pages.reduce((sum, page) => sum + page.total, 0) };
    },
    select: (page) => page.rows,
    placeholderData: keepPreviousData,
    enabled: Boolean(orgId) && unique.length > 0,
  });
}

/** #3275: the material categories the list can filter by. */
export function useStockMaterialCategories(enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['stock-material-categories', orgId],
    queryFn: () => repositories.stock.master.listMaterialCategories(),
    enabled: Boolean(orgId) && enabled,
  });
}

export function useStockWarehouses(includeArchived = false, options?: { enabled?: boolean }) {  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['stock-warehouses', orgId, 'all'], queryFn: () => repositories.stock.master.listWarehouses(true),
    select: includeArchived ? undefined : activeOnly, enabled: Boolean(orgId) && (options?.enabled ?? true),
  });
}
/** #2694: stock value held per location against its recorded cover; money keys absent below rank 20. */
export function useStockAtRisk() {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({ queryKey: ['stock-at-risk', orgId], queryFn: () => repositories.stock.reports.atRisk(), enabled: Boolean(orgId) });
}
export function useStockKeepers(enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({ queryKey: ['stock-keepers', orgId], queryFn: () => repositories.stock.master.listKeepers(), enabled: Boolean(orgId) && enabled });
}

/** The locations the signed-in person keeps (#2749). The one place `user_id === me` is read; screens ask `keeps(id)` per location or `keepsAny` for a header action. An Admin is not listed here: `can()` grants Admin on its own.
 *  2825 RR-3: plus the keeperless locations the server says the person keeps by default (stock_default_keeper: a
 *  storekeeper key holder any keeperless location; an unkeyed Engineer only their work order's keeperless site). */
export function useMyStockLocations(enabled = true, opts?: { skipAdmin?: boolean }) {
  // An Admin's rights never wait on the keeper list (can() grants Admin on its own), so a screen that says so asks no one.
  // Off, the lists are neither read nor pending: an Admin keeps nothing here, and nothing is waited for.
  const { currentUser } = useAuth();
  // The signed-in role, never the view-as one; the question is the policy's: who needs no keeper row to post stock documents.
  const skip = opts?.skipAdmin === true && can('create', 'stockDocument', { realRole: currentUser?.role ?? null, builtInRoleKey: null, record: { isKeeper: false } });
  enabled = enabled && !skip;
  const me = currentUser?.id;
  const orgId = currentUser?.org_id;
  const keepers = useStockKeepers(enabled);
  const defaults = useQuery({ queryKey: ['stock-default-kept', orgId, me], queryFn: () => repositories.stock.master.listMyDefaultKept(), enabled: enabled && Boolean(orgId && me) });
  return useMemo(() => {
    const ids = new Set((keepers.data ?? []).filter((k) => k.user_id === me).map((k) => k.warehouse_id));
    // An unreadable keeper list or default list grants no default (fail closed).
    const byDefault = new Set(keepers.isError ? [] : defaults.data ?? []);
    return {
      ids,
      keeps: (id: string | null | undefined) => !!id && (ids.has(id) || byDefault.has(id)),
      keepsAny: ids.size > 0 || byDefault.size > 0,
      isError: keepers.isError,
      // The stock list reports keeper failures. Retrying one does not need a second defaults read.
      retryingKeepers: keepers.isFetching && (keepers.isError || (keepers.isPending && keepers.isFetched)),
      retryKeepers: () => {
        if (keepers.isEnabled && keepers.isError && !keepers.isFetching) void keepers.refetch({ cancelRefetch: false });
      },
      isPending: !skip && (keepers.isPending || defaults.isPending),
      refetch: () => { keepers.refetch(); defaults.refetch(); },
    };
  }, [defaults, keepers, me, skip]);
}

/** 2886: the organisation's locations that have a keeper (the send screen: a kept site's keeper sends; a destination needs a keeper). */
export function useKeptLocations(enabled = true) {
  const { currentUser } = useAuth();
  return useQuery({
    queryKey: ['stock-kept-locations', currentUser?.org_id],
    queryFn: () => repositories.stock.master.listKeptLocations(),
    enabled: enabled && Boolean(currentUser?.org_id),
  });
}

/** 2886: the site locations the signed-in site supervisor may send from (never a keeper right: posting stays with the keeper). */
export function useMySupervisedSites(enabled = true) {
  const { currentUser } = useAuth();
  return useQuery({
    queryKey: ['stock-supervised-sites', currentUser?.org_id, currentUser?.id],
    queryFn: () => repositories.stock.master.listMySupervisedSites(),
    enabled: enabled && Boolean(currentUser?.org_id && currentUser?.id),
  });
}

type MasterTable = 'stock_units' | 'stock_items' | 'stock_warehouses';
const KEY: Record<MasterTable, string> = { stock_units: 'stock-units', stock_items: 'stock-items', stock_warehouses: 'stock-warehouses' };

/** Master-data writes; each invalidates its own list (a unit change also moves the item list, which shows the unit). */
export function useStockMasterMutations() {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const m = repositories.stock.master;
  const refresh = (...keys: string[]) => () => { for (const k of keys) void qc.invalidateQueries({ queryKey: [k, orgId] }); };
  return {
    createUnit: useMutation({ mutationFn: (i: StockUnitInput) => m.createUnit(i), onSuccess: refresh('stock-units') }),
    updateUnit: useMutation({ mutationFn: (a: { id: string; input: StockUnitInput }) => m.updateUnit(a.id, a.input), onSuccess: refresh('stock-units', 'stock-items') }),
    createItem: useMutation({ mutationFn: (i: StockItemInput) => m.createItem(i), onSuccess: refresh('stock-items', 'stock-tags') }),
    updateItem: useMutation({ mutationFn: (a: { id: string; input: StockItemInput }) => m.updateItem(a.id, a.input), onSuccess: refresh('stock-items', 'stock-tags') }),
    createWarehouse: useMutation({ mutationFn: (i: StockWarehouseInput) => m.createWarehouse(i), onSuccess: refresh('stock-warehouses') }),
    updateWarehouse: useMutation({ mutationFn: (a: { id: string; input: StockWarehouseInput }) => m.updateWarehouse(a.id, a.input), onSuccess: refresh('stock-warehouses') }),
    archive: useMutation({
      mutationFn: (a: { table: MasterTable; id: string; archived: boolean }) => m.archive(a.table, a.id, a.archived),
      onSuccess: (_d, a) => refresh(KEY[a.table], ...(a.table === 'stock_units' ? ['stock-items'] : []))(),
    }),
    setKeeper: useMutation({ mutationFn: (a: { warehouseId: string; userId: string; assigned: boolean }) => m.setKeeper(a), onSuccess: refresh('stock-keepers') }),
  };
}

/** Active org members a warehouse keeper can be picked from (RLS scopes the org). */
export function useStockKeeperCandidates(enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['org-profiles', orgId],
    queryFn: () => repositories.profile.listOrgProfiles(),
    select: (rows) => rows.filter((p) => p.status === 'active'),
    staleTime: 5 * 60_000,
    enabled: Boolean(orgId) && enabled,
  });
}

/** Tag names of the tagged items. A screen that also shows the item list already has it (its rows carry their tag's name), read or
 *  being read, so the names come from that one list; any other screen asks the narrow tagged-items read as before. */
function useReadStockItemTags() {
  const { currentUser } = useAuth();
  const qc = useQueryClient();
  return () => {
    const orgId = currentUser?.org_id;
    const itemsKey = ['stock-items', orgId, 'all'];
    const listed = qc.getQueryState(itemsKey);
    if (listed && (listed.data !== undefined || listed.fetchStatus === 'fetching')) {
      return qc.fetchQuery({ queryKey: itemsKey, queryFn: () => repositories.stock.master.listItems(true), staleTime: LIST_STALE_TIME, retry: false })
        .then((rows) => rows.flatMap((r) => (r.tag?.name ? [{ itemId: r.id, tagName: r.tag.name }] : [])));
    }
    return qc.fetchQuery({
      queryKey: ['stock-tags', orgId, 'item-names', currentUser?.id],
      queryFn: () => repositories.stock.master.listItemTagNames(),
      staleTime: 5 * 60_000,
      retry: false,
    });
  };
}

const DOC_PAGE = 50;

/** Stock reads and document writes (#1512 S3). Quantities and money are decimal strings. */
export function useStockOnHand(f: { warehouseId?: string; itemId?: string; includeZero?: boolean }, enabled = true) {
  const readTags = useReadStockItemTags();
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({ queryKey: ['stock-on-hand', orgId, f], queryFn: () => repositories.stock.reports.onHand(f, readTags), enabled: Boolean(orgId) && enabled });
}
/** One server page of the on-hand list (2879). The previous page stays on screen while the next one loads, so paging and typing never blank the table. */
export function useStockOnHandPage(f: StockOnHandPageFilter, enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({ ...stockOnHandPageQuery(orgId, f), enabled: Boolean(orgId) && enabled, placeholderData: keepPreviousData });
}
export function useStockLedger(f: StockLedgerFilters) {
  const readTags = useReadStockItemTags();
  const orgId = useAuth().currentUser?.org_id;
  return useInfiniteQuery({
    queryKey: ['stock-ledger', orgId, f],
    queryFn: ({ pageParam }) => repositories.stock.reports.ledgerPage({ ...f, beforeSeq: pageParam, limit: 100 }, readTags),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => last.nextBeforeSeq ?? undefined,
    enabled: Boolean(orgId),
  });
}
export function useStockDocuments(f: Omit<StockDocumentFilters, 'before' | 'limit'>) {
  const orgId = useAuth().currentUser?.org_id;
  const pages = useInfiniteQuery({
    queryKey: ['stock-documents', orgId, f],
    queryFn: ({ pageParam }) => repositories.stock.documents.list({ ...f, limit: DOC_PAGE, before: pageParam }),
    initialPageParam: undefined as { createdAt: string; id: string } | undefined,
    getNextPageParam: (last) => (last.length < DOC_PAGE ? undefined : { createdAt: last[last.length - 1].created_at, id: last[last.length - 1].id }),
    enabled: Boolean(orgId),
  });
  // A first page that is not full IS the whole set, so its length is the total; the count is read only when more pages exist.
  const count = useQuery({
    queryKey: ['stock-documents-count', orgId, f],
    queryFn: () => repositories.stock.documents.count(f),
    enabled: Boolean(orgId) && pages.hasNextPage === true,
  });
  const loadedAll = pages.isSuccess && !pages.hasNextPage;
  const total = count.data ?? (loadedAll ? pages.data.pages.reduce((n, page) => n + page.length, 0) : undefined);
  return { ...pages, total, countError: count.isError, retryCount: count.refetch };
}
export function useStockDocumentEntries(documentId: string | undefined, enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({ queryKey: ['stock-ledger', orgId, 'document', documentId], queryFn: () => repositories.stock.reports.ledgerAll({ documentId }), enabled: enabled && Boolean(orgId && documentId) });
}
export function useStockDocument(id: string | undefined) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({ queryKey: ['stock-document', orgId, id], queryFn: () => repositories.stock.documents.get(id as string), enabled: Boolean(orgId && id) });
}
/** The states of a connected stock command that are still settling in Odoo. */
export const STOCK_COMMAND_IN_FLIGHT: readonly string[] = ['pending', 'committing', 'quarantined', 'committed'];
/** Connected posting only (`enabled`): the Odoo command and evidence of a document, re-read while the command is settling. */
export function useStockErpState(id: string | undefined, enabled: boolean) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['stock-document', orgId, id, 'erp'], queryFn: () => repositories.stock.documents.erpState(id as string), enabled: Boolean(orgId && id) && enabled,
    refetchInterval: (q) => (STOCK_COMMAND_IN_FLIGHT.includes(q.state.data?.command?.state ?? '') ? 5000 : false),
  });
}
export function useStockDocumentCosts(id: string | undefined, enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({ queryKey: ['stock-document', orgId, id, 'costs'], queryFn: () => repositories.stock.documents.costs(id as string), enabled: Boolean(orgId && id) && enabled });
}
export function useIssuableWorkItems(projectId: string | undefined) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({ queryKey: ['stock-work-items', orgId, projectId], queryFn: () => repositories.stock.documents.issuableWorkItems(projectId as string), enabled: Boolean(orgId && projectId) });
}

export function useProjectIssueLines(projectId: string | undefined) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({ queryKey: ['stock-issue-lines', orgId, projectId], queryFn: () => repositories.stock.documents.issueLines(projectId as string), enabled: Boolean(orgId && projectId) });
}
/**
 * #3558: the source lines of a stock return, one bounded page at a time. The key carries the project and the search text, so a late
 * answer to an earlier search or project lands under its own key and never in the current list. Off until the list is opened.
 */
export const ISSUE_LINE_PAGE = 20;
export function useProjectIssueLineSearch(input: { projectId: string | undefined; search: string }, enabled: boolean) {
  const orgId = useAuth().currentUser?.org_id;
  const search = input.search.trim();
  return useInfiniteQuery({
    queryKey: ['stock-issue-lines', orgId, 'search', input.projectId, search],
    queryFn: ({ pageParam }) => repositories.stock.documents.issueLinesPage({ projectId: input.projectId as string, search, afterId: pageParam, pageSize: ISSUE_LINE_PAGE }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.hasMore ? last.nextCursor : undefined),
    enabled: Boolean(orgId && input.projectId) && enabled,
  });
}
/** #3558: only the named source lines, still limited to the posted issue lines of the project. A line that stopped being eligible is absent. */
export function useProjectIssueLinesByIds(projectId: string | undefined, ids: string[]) {
  const orgId = useAuth().currentUser?.org_id;
  const unique = useMemo(() => [...new Set(ids.filter(Boolean))].sort(), [ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  return useQuery({
    queryKey: ['stock-issue-lines', orgId, 'by-ids', projectId, unique],
    queryFn: () => repositories.stock.documents.issueLinesPage({ projectId: projectId as string, ids: unique }),
    select: (page) => page.rows,
    placeholderData: keepPreviousData,
    enabled: Boolean(orgId && projectId) && unique.length > 0,
  });
}
/** Ongoing projects: the only ones stock can be issued to (FR-STK-020). */
export function useIssuableProjects(enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({ queryKey: ['stock-issuable-projects', orgId], queryFn: () => repositories.project.list({ status: 'Ongoing Project' }), enabled: Boolean(orgId) && enabled });
}

/** Every mutation refreshes what a posting moves: balances, the trace, the lists, and the project's consumption (S5 key). */
export function useStockDocumentMutations() {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const d = repositories.stock.documents;
  const refresh = () => {
    for (const k of ['stock-on-hand', 'stock-ledger', 'stock-documents', 'stock-documents-count', 'stock-document', 'stock-consumption', 'wo-stock-balance', 'wo-material-completion']) void qc.invalidateQueries({ queryKey: [k, orgId] });
  };
  return {
    create: useMutation({ mutationFn: (a: { input: StockDocumentInput; post: boolean; clientRequestId: string }) => d.create(a.input, a), onSuccess: refresh, onError: refresh }),
    saveDraft: useMutation({ mutationFn: (a: { id: string; input: StockDocumentInput }) => d.saveDraft(a.id, a.input), onSuccess: refresh }),
    post: useMutation({ mutationFn: (a: { id: string; revision?: number }) => d.post(a.id, a.revision), onSuccess: refresh, onError: refresh }),
    cancel: useMutation({ mutationFn: (id: string) => d.cancel(id), onSuccess: refresh }),
    releaseHold: useMutation({ mutationFn: (commandId: string) => d.releaseHold(commandId), onSuccess: refresh }),
  };
}

/** Project consumption vs allowance (#1512 S5). The key carries the org; posting invalidates `['stock-consumption', orgId]`. */
export function useProjectConsumption(projectId: string | undefined, from: string, to: string) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['stock-consumption', orgId, projectId, from, to],
    queryFn: () => repositories.stock.consumption.report(projectId as string, from, to),
    enabled: Boolean(orgId && projectId),
  });
}
export function useAllowances(projectId: string | undefined) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({ queryKey: ['stock-allowances', orgId, projectId], queryFn: () => repositories.stock.allowances.list(projectId as string), enabled: Boolean(orgId && projectId) });
}
/** An allowance change moves the report's variance too, so both keys refresh. */
export function useAllowanceMutations() {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const refresh = () => { for (const k of ['stock-allowances', 'stock-consumption']) void qc.invalidateQueries({ queryKey: [k, orgId] }); };
  return {
    set: useMutation({ mutationFn: (i: MaterialAllowanceInput) => repositories.stock.allowances.set(i), onSuccess: refresh }),
    clear: useMutation({ mutationFn: (id: string) => repositories.stock.allowances.clear(id), onSuccess: refresh }),
  };
}

/** Reorder levels (#1512 S6). The suggestion changes nothing; only `setLevel` writes, then both reads refresh. */
export function useReorderSuggestion(warehouseId: string | undefined, itemId: string | undefined) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['stock-reorder-suggestion', orgId, warehouseId, itemId],
    queryFn: () => repositories.stock.reorder.suggestion(warehouseId as string, itemId as string),
    enabled: Boolean(orgId && warehouseId && itemId),
  });
}
export function useBelowReorder(enabled = true) {
  const readTags = useReadStockItemTags();
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({ queryKey: ['stock-below-reorder', orgId], queryFn: () => repositories.stock.reorder.worklist(readTags), enabled: enabled && Boolean(orgId) });
}
export function useSetReorderLevel() {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  return useMutation({
    mutationFn: (a: { warehouseId: string; itemId: string; level: string | null; quantity?: string | null }) => repositories.stock.reorder.setLevel(a),
    onSuccess: () => { for (const k of ['stock-below-reorder', 'stock-reorder-suggestion']) void qc.invalidateQueries({ queryKey: [k, orgId] }); },
  });
}

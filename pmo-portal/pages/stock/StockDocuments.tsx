import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import React, { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/lib/ui/cn';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { Menu } from '@/src/components/shadcn/menu';
import { menuItemClass, menuPopupClass, menuPopupOrigin } from '@/src/lib/ui/menuStyles';
import { ExportAllButton } from '@/src/components/export';
import { readEveryCursorPage } from '@/src/lib/export';
import { StockTabs } from '@/src/components/stock/StockTabs';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useStockDocuments, useStockWarehouses, useMyStockLocations } from '@/src/hooks/useStock';
import { useWoTransferEntry } from '@/src/components/stock/useWoTransferEntry';
import { formatDay } from '@/src/lib/format';
import { statusLabel } from '@/src/lib/status/statusMap';
import type { StockDocumentKind, StockDocumentListRow, StockDocumentStatus } from '@/src/lib/db/stockDocuments';
import { ListFilterChips } from '@/pages/lists/ListFilterChips';

import { useColumnVisibility, type Column } from '@/src/components/templates/table';
const KINDS: StockDocumentKind[] = ['receive', 'transfer', 'issue', 'return', 'adjustment', 'count', 'opening'];
const STATUSES: StockDocumentStatus[] = ['Draft', 'Posted', 'Cancelled'];
const NEW_DOCUMENT_KINDS: StockDocumentKind[] = ['receive', 'transfer', 'issue', 'return', 'count', 'adjustment'];

/**
 * The register reads newest movement first; documents dated the same day read by number, highest
 * first (numbers count up), then by the order they were written so the order is total and stable.
 * The server pages on (created_at, id) — a hidden column — so the visible order is settled here.
 */
const compareDocuments = (a: StockDocumentListRow, b: StockDocumentListRow): number =>
  (b.occurred_on ?? '').localeCompare(a.occurred_on ?? '') ||
  (b.number ?? '').localeCompare(a.number ?? '', undefined, { numeric: true }) ||
  (b.created_at ?? '').localeCompare(a.created_at ?? '') ||
  b.id.localeCompare(a.id);

/**
 * The stock documents register on the list block (#3278): search by number, view pills for the
 * states a keeper works in, + Add filter chips (kind, status, warehouse, project), sort, grouping,
 * the column chooser, the Export & import menu and "showing n of N".
 */
const StockDocuments: React.FC = () => {
  const { t } = useTranslation('stock');
  const { t: tStatus } = useTranslation('status');
  const navigate = useNavigate();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const isKeeper = useMyStockLocations(true, { skipAdmin: true }).keepsAny;
  const canMove = may('create', 'stockDocument', { record: { isKeeper, viewOnly: realRole !== effectiveRole } });
  // #2691: the work-order transfer entry shows only when an Admin turned the setting on AND the person is a stock writer.
  const woTransferEntry = useWoTransferEntry();
  // R2: kind/status are URL-owned so Back/refresh (and a shared link) keep them; defaults stay
  // out of the URL (empty = all).
  const { values, setFilters } = useUrlFilters(['kind', 'status', 'warehouse', 'project', 'q']);
  const kind = KINDS.includes(values.kind as StockDocumentKind) ? values.kind : '';
  const status = STATUSES.includes(values.status as StockDocumentStatus) ? values.status : '';
  const setStatus = (value: string) => setFilters({ status: value });
  const search = values.q;
  const deferredSearch = useDeferredValue(search);
  const [group, setGroup] = useState<'none' | 'kind' | 'status'>('none');
  const warehouses = useStockWarehouses(false);
  const q = useStockDocuments({
    ...(kind ? { kind: kind as StockDocumentKind } : {}),
    ...(status ? { status: status as StockDocumentStatus } : {}),
    ...(values.warehouse ? { warehouseId: values.warehouse } : {}),
  });
  const loaded = useMemo(() => [...(q.data?.pages ?? []).flat()].sort(compareDocuments), [q.data]);
  // The screen's client-side filters, one rule for the list and for the export file.
  const narrow = useCallback((list: StockDocumentListRow[]) => {
    const text = deferredSearch.trim().toLowerCase();
    return list
      .filter((r) => !values.project || (r.project?.name ?? '') === values.project)
      .filter((r) => !text || `${r.number} ${t(`kinds.${r.kind}`)} ${r.warehouse?.name ?? ''} ${r.to_warehouse?.name ?? ''} ${r.project?.name ?? ''}`.toLowerCase().includes(text));
  }, [values.project, deferredSearch, t]);
  const rows = useMemo(() => narrow(loaded), [loaded, narrow]);
  const clientFiltered = Boolean(values.project || deferredSearch.trim());
  const ready = !q.isPending && !q.isError && search === deferredSearch;
  const matchingTotal = !ready ? undefined
    : !clientFiltered ? q.total : !q.hasNextPage ? rows.length : undefined;

  const columns: Column<StockDocumentListRow>[] = useMemo(() => [
    {
      key: 'number', header: t('documents.columns.number'), rowHeader: true,
      cell: (r) => (
        <div className="min-w-0">
          <Link to={`/stock/documents/${r.id}`} className="block truncate record-id font-semibold text-foreground hover:underline">{r.number}</Link>
          <span className="block truncate text-sm text-muted-foreground">{t(`kinds.${r.kind}`)}</span>
        </div>
      ),
      exportValue: (r) => r.number,
    },
    { key: 'status', header: t('documents.columns.status'), cell: (r) => <StatusPill record="stockDocument" state={r.status} />, exportValue: (r) => r.status },
    {
      key: 'warehouse', header: t('documents.columns.warehouse'),
      cell: (r) => {
        const list = [r.warehouse, r.to_warehouse].filter((warehouse) => warehouse != null);
        const names = list.map((warehouse) => warehouse.name || warehouse.code || '');
        const codes = list.map((warehouse) => warehouse.code || '');
        const hasDistinctName = list.some((warehouse) => Boolean(warehouse.name && warehouse.name !== warehouse.code));
        return (
          <div className="min-w-0">
            <span className="block break-normal text-sm">{names.join(' → ')}</span>
            {hasDistinctName && (
              <span className="block break-normal text-sm text-muted-foreground">
                {codes.map((code, index) => (
                  <React.Fragment key={`${list[index]?.code ?? 'warehouse'}-${index}`}>
                    {index > 0 && ' → '}
                    <span className="whitespace-nowrap">{code}</span>
                  </React.Fragment>
                ))}
              </span>
            )}
          </div>
        );
      },
      exportValue: (r) => r.warehouse?.code ?? '',
    },
    { key: 'project', header: t('documents.columns.project'), colClassName: 'hidden md:table-cell', cell: (r) => (r.project?.name ? <span className="text-sm">{r.project.name}</span> : null), exportValue: (r) => r.project?.name ?? '' },
    { key: 'date', header: t('documents.columns.date'), cell: (r) => <span className="tabular-nums">{formatDay(r.occurred_on)}</span>, exportValue: (r) => r.occurred_on },
    { key: 'by', header: t('documents.columns.by'), colClassName: 'hidden lg:table-cell', cell: (r) => <span className="text-sm">{r.author?.full_name ?? ''}</span>, exportValue: (r) => r.author?.full_name ?? '' },
  ], [t]);
  const columnVisibility = useColumnVisibility('stock-documents', columns);

  // A failed next page keeps the rows already read: that failure is reported under the table, not by
  // replacing the register with a page-level error.
  const state: 'loading' | 'empty' | 'error' | undefined =
    q.isError && !q.isFetchNextPageError ? 'error' : q.isPending ? 'loading' : rows.length === 0 && !q.hasNextPage ? 'empty' : undefined;
  // R7: with more pages unread, an empty loaded set is not a final no-match, nor a total of zero.
  const partialEmpty = rows.length === 0 && Boolean(q.hasNextPage);
  const filtered = Boolean(kind || status || values.warehouse || values.project || search.trim());

  const projects = [...new Set(loaded.map((r) => r.project?.name).filter((n): n is string => Boolean(n)))].sort();
  const filterDefs = [
    { key: 'kind', label: t('documents.filters.kind'), kind: 'select' as const, options: KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) })) },
    { key: 'status', label: t('documents.filters.status'), kind: 'select' as const, options: STATUSES.map((s) => ({ value: s, label: statusLabel('stockDocument', s, tStatus) })) },
    { key: 'warehouse', label: t('documents.columns.warehouse'), kind: 'select' as const, options: (warehouses.data ?? []).map((w) => ({ value: w.id, label: `${w.name} · ${w.code}` })) },
    { key: 'project', label: t('documents.columns.project'), kind: 'select' as const, options: projects.map((n) => ({ value: n, label: n })) },
  ];

  return (
    <ListPage sectionNavigation={<StockTabs />}
      title={t('documents.title')}
      count={matchingTotal}
      countLine={ready && matchingTotal === undefined && q.hasNextPage ? t('documents.loadedCount', { count: loaded.length, defaultValue: '{{count}} documents loaded, more available' }) : undefined}
      primaryAction={canMove && (
        <Menu.Root modal={false}>
          <Menu.Trigger render={<Button variant="primary" />}>
            <Icon name="plus" />
            {t('documents.newDocument', 'New document')}
            <Icon name="chev" aria-hidden className="size-3.5 rotate-90" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner side="bottom" align="end" sideOffset={4} collisionPadding={12} className="z-50">
              <Menu.Popup aria-label={t('documents.newDocument', 'New document')} className={cn(menuPopupClass, 'min-w-48')} style={menuPopupOrigin}>
                {NEW_DOCUMENT_KINDS.map((documentKind) => (
                  <Menu.Item key={documentKind} className={cn(menuItemClass, 'min-h-11')} onClick={() => navigate(`/stock/new/${documentKind}`)}>
                    {t(`kinds.${documentKind}`)}
                  </Menu.Item>
                ))}
                {woTransferEntry.map((entry) => (
                  <Menu.Item key={entry.key} disabled={entry.disabled} className={cn(menuItemClass, 'min-h-11')} onClick={entry.onSelect}>
                    {entry.label}
                  </Menu.Item>
                ))}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      )}
      viewsConfig={{
        options: [
          { value: 'all', label: t('stock:block.all', 'All') },
          ...STATUSES.map((s) => ({ value: s, label: statusLabel('stockDocument', s, tStatus) })),
        ],
        value: status || 'all',
        onChange: (next) => setStatus(next === 'all' ? '' : next),
        ariaLabel: t('stock:block.views', 'Views'),
      }}
      searchConfig={{
        value: search, onChange: (q) => setFilters({ q }, { replace: true }), settled: true,
        placeholder: t('documents.search', 'Search document number'),
        ariaLabel: t('documents.search', 'Search document number'),
        module: 'stock', searchSurface: 'stock-documents', resultCount: matchingTotal,
      }}
      filterBuilder={<ListFilterChips defs={filterDefs} values={{ ...values, kind, status }} onChange={(next) => setFilters(next)} testId="stock-documents-filters" />}
      groupConfig={{
        label: t('stock:block.groupBy', 'Group by'),
        options: [
          { value: 'none', label: t('stock:block.groupNone', 'No grouping') },
          { value: 'kind', label: t('documents.filters.kind') },
          { value: 'status', label: t('documents.columns.status') },
        ],
        value: group,
        onChange: (next) => setGroup(next as typeof group),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      // The file holds every document of the current filters and search, not the pages loaded so far: the pages left are read when Export is chosen, and a page that fails fails the export.
      exportImport={{ content: <ExportAllButton
        fetchRows={async () => narrow([...(await readEveryCursorPage({ data: q.data, hasNextPage: Boolean(q.hasNextPage), fetchNextPage: () => q.fetchNextPage({ throwOnError: true }) }, (p) => p))].sort(compareDocuments))}
        hasRows={rows.length > 0 || Boolean(q.hasNextPage)} columns={columns} entity={t('documents.title')} /> }}
      showing={matchingTotal === undefined ? undefined : { shown: rows.length, total: matchingTotal }}
    >
      {q.countError && <ListState variant="error" title={t("stock:documents.countUnavailable", "Document count unavailable")} retryLabel={t('actions.retry')} onRetry={() => void q.retryCount()} />}
      {state === 'loading' && <ListState variant="loading" rows={6} framed />}
      {state === 'error' && <ListState variant="error" title={t('states.errorTitle')} sub={t('states.errorSub')} retryLabel={t('actions.retry')} onRetry={() => void q.refetch()} />}
      {state === 'empty' && (
        <ListState variant="empty" icon="folder" title={t(filtered ? 'documents.states.noMatch' : 'documents.states.empty')} sub={t(filtered ? 'documents.states.noMatchSub' : 'documents.states.emptySub')} />
      )}
      {state === undefined && (
        <>
          <DataTable<StockDocumentListRow>
            rows={rows} columns={columns} hiddenColumns={columnVisibility.hiddenColumns} rowKey={(r) => r.id} tableId="stock-documents" accessibleName={t('documents.title')}
            onActivate={(r) => navigate(`/stock/documents/${r.id}`)}
            groupBy={group === 'none' ? undefined : (r) => (group === 'kind' ? t(`kinds.${r.kind}`) : statusLabel('stockDocument', r.status, tStatus))}
            groupHeaderSpan
            state={rows.length === 0 ? 'empty' : undefined}
            emptyTitle={partialEmpty ? t('documents.states.noMatchYet') : t(filtered ? 'documents.states.noMatch' : 'documents.states.empty')}
            emptySub={partialEmpty ? t('documents.states.noMatchYetSub') : t(filtered ? 'documents.states.noMatchSub' : 'documents.states.emptySub')}
            total={matchingTotal}
            hasMore={Boolean(q.hasNextPage)}
            isLoadingMore={q.isFetchingNextPage}
            loadMoreError={q.isFetchNextPageError ? {
              title: t('documents.loadMoreFailed', 'More documents could not be loaded.'),
              sub: t('states.errorSub'),
              retryLabel: t('actions.retry'),
            } : undefined}
            onLoadMore={() => void q.fetchNextPage()}
            loadMoreLabel={t('documents.loadMore')} />
        </>
      )}
    </ListPage>
  );
};

export default StockDocuments;

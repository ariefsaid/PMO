import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { WithheldPrice } from '@/src/components/blocks/figures';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { safeTrack, trackJobDone, trackJobStarted } from '@/src/lib/analytics';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import type { TFunction } from 'i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { parsePageParam } from '@/src/hooks/usePageParam';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportAllButton } from '@/src/components/export';
import { readEveryCursorPage } from '@/src/lib/export';
import { StockTabs } from '@/src/components/stock/StockTabs';
import { ListFilterChips } from '@/pages/lists/ListFilterChips';
import { StockItemTag } from '@/src/components/stock/StockItemTag';
import { useStockItems, useStockItemsByIds, useStockLedger, useStockWarehouses } from '@/src/hooks/useStock';
import { useStockCurrency } from '@/src/hooks/useStockCurrency';
import { formatQuantity, formatStockValue } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { formatDay } from '@/src/lib/format';
import type { StockLedgerRow } from '@/src/lib/db/stockReports';

import { DataTable, useColumnVisibility, type Column } from '@/src/components/templates/table';
/** A code that is cut keeps its whole text as its title. `record-id` holds it on one line and ends it in an
 * ellipsis; `text-ellipsis` tells the shared table that the column may be narrower than the code. */
const CodeText: React.FC<{ code: string; className: string; testId?: string }> = ({ code, className, testId }) => {
  return <span data-testid={testId} title={code || undefined} className={className}>{code}</span>;
};

/** The text a search of the ledger looks in (the screen's filter and the export's filter are this one rule). */
const matchesSearch = (r: StockLedgerRow, text: string) =>
  !text || `${r.documentNumber} ${r.itemCode} ${r.itemName} ${r.warehouseCode} ${r.projectName ?? ''} ${r.actorName ?? ''}`.toLowerCase().includes(text);

/** The ledger's columns. A named builder so the export seam (which reads this list, not the screen) is
 *  asserted without the DOM. */
// eslint-disable-next-line react-refresh/only-export-components -- the column builder is co-located with its page so the export seam is testable; HMR-only lint concern
export function buildLedgerColumns({ t, loc, currency, showCost }: {
  t: TFunction;
  loc: string;
  currency: string;
  showCost: boolean;
}): Column<StockLedgerRow>[] {
  // Item codes and document numbers keep their full width; DataTable's inner scrollport handles the
  // resulting overflow. Long warehouse and work-item codes end in an ellipsis (#2404). By stays under Document below 2xl, so no column or trace fact is dropped.
  // Keep headers as strings for the export projection; desktop nowrap is applied by the column classes.
  const cols: Column<StockLedgerRow>[] = [
    // F9b ruling 3: ONE date column on screen — the movement date, because From/To bound it and it is
    // the day the stock actually moved. The posting day rides under it (muted, same size as the other
    // second lines) only when it is a different day; a same-day posting is said once, not twice.
    {
      key: 'occurred', header: t('ledger.columns.occurred'), size: 100, minSize: 100, colClassName: 'md:whitespace-nowrap',
      cell: (r) => {
        const movedDay = formatDay(r.occurredOn);
        const postedDay = formatDay(r.postedAt);
        return (
          <div>
            <span className="block whitespace-nowrap tabular-nums">{movedDay}</span>
            {postedDay !== movedDay && (
              <span className="block whitespace-nowrap text-sm text-muted-foreground tabular-nums">
                {t('ledger.columns.posted', 'Posted {{day}}', { day: postedDay })}
              </span>
            )}
          </div>
        );
      },
      exportValue: (r) => r.occurredOn,
    },
    // Never on screen (`exportOnly`), still a column of the export: both dates travel to the spreadsheet.
    { key: 'when', header: t('ledger.columns.when'), exportOnly: true, cell: (r) => formatDay(r.postedAt), exportValue: (r) => r.postedAt },
    {
      key: 'doc', header: t('ledger.columns.document'), rowHeader: true, size: 145, minSize: 145, colClassName: 'md:whitespace-nowrap',
      // F9c ruling 4: the By column never fits beside Document below 1536, so there it leaves the table
      // (see the actor column) and the same fact becomes a muted third line under the kind — the reader
      // still learns who posted the movement, nothing is dropped.
      // Names wrap at spaces; the document number remains one intact identifier.
      cell: (r) => (
        <div className="min-w-0">
          <Link to={`/stock/documents/${r.documentId}`} className="block whitespace-nowrap record-id font-semibold text-foreground hover:underline">{r.documentNumber}</Link>
          <span className="block break-normal whitespace-normal text-sm text-muted-foreground">{t(`kinds.${r.kind}`, r.kind)}</span>
          {r.actorName && (
            <span data-testid="stock-ledger-actor" className="hidden break-normal whitespace-normal text-sm text-muted-foreground md:block 2xl:hidden">{r.actorName}</span>
          )}
        </div>
      ),
      exportValue: (r) => r.documentNumber,
    },
    {
      key: 'item', header: t('ledger.columns.item'), size: 145, minSize: 145, colClassName: 'md:whitespace-nowrap',
      // The item code stays intact on desktop; its column is wide enough for the seeded long codes.
      cell: (r) => (
        <div className="min-w-0">
          <CodeText code={r.itemCode} testId="stock-ledger-item-code" className="block break-all record-id font-semibold text-foreground md:whitespace-nowrap" />
          <span className="block break-normal whitespace-normal text-sm text-muted-foreground">{r.itemName}</span>
          <StockItemTag name={r.tagName} />
        </div>
      ),
      exportValue: (r) => r.itemCode,
    },
    { key: 'warehouse', header: t('ledger.columns.warehouse'), size: 115, minSize: 115, cell: (r) => <CodeText code={r.warehouseCode} testId="stock-ledger-warehouse-code" className="block min-w-0 break-all text-ellipsis record-id" />, exportValue: (r) => r.warehouseCode },
    {
      key: 'project', header: t('ledger.columns.project'), size: 160, minSize: 150, maxSize: 180, colClassName: 'hidden lg:table-cell [&_[id^=datatable-header-label]]:whitespace-normal',
      // A name wraps. A work-item code longer than its column ends in an ellipsis; the phone card, which
      // has no tooltip, still wraps it (AC-STOCK-LAYOUT-004).
      cell: (r) => (r.projectName ? (<div className="min-w-0"><span className="block [overflow-wrap:anywhere] whitespace-normal text-sm">{r.projectName}</span><CodeText code={r.boqItemCode ?? ''} testId="stock-ledger-boq-code" className="block text-ellipsis record-id max-md:whitespace-normal max-md:[overflow-wrap:anywhere]" /></div>) : null),
      exportValue: (r) => r.projectName ?? '',
    },
    {
      key: 'delta', header: t('ledger.columns.change'), align: 'num', size: 120, minSize: 120, colClassName: 'md:whitespace-nowrap',
      // Keep the signed quantity and its unit together; the full-width flex line also applies the
      // numeric column's right alignment to the cell content, matching its header.
      cell: (r) => <span data-testid="stock-ledger-change" className={`flex w-full min-w-0 max-w-full flex-nowrap items-baseline justify-end gap-x-1 whitespace-nowrap tabular-nums ${Number(r.qtyAfter) < 0 ? 'text-destructive-text' : ''}`}><span className="whitespace-nowrap">{r.qtyDelta.startsWith('-') ? '' : '+'}{formatQuantity(r.qtyDelta, loc)}</span>{' '}<span className="whitespace-nowrap">{stockUnitCode(r.unitCode, t)}</span></span>,
      exportValue: (r) => r.qtyDelta,
    },
    { key: 'after', header: t('ledger.columns.balance'), align: 'num', size: 75, minSize: 75, colClassName: 'md:whitespace-nowrap', cell: (r) => <span className="whitespace-nowrap tabular-nums">{formatQuantity(r.qtyAfter, loc)}</span>, exportValue: (r) => r.qtyAfter },
  ];
  if (showCost) {
    cols.push(
      // C13: keep cost values visible at every desktop width; the inner table scrollport keeps them
      // reachable alongside full-width codes.
      // F9d: one line per figure (`whitespace-nowrap`) — a hyphen or the space after a currency code is
      // otherwise a place the line may break, and the reader gets a minus with no number under it.
      { key: 'vdelta', header: t('ledger.columns.valueChange'), align: 'num', size: 110, minSize: 110, colClassName: 'md:whitespace-nowrap', cell: (r) => <span className="whitespace-nowrap tabular-nums">{formatStockValue(r.valueDelta, currency, loc)}</span>, exportValue: (r) => r.valueDelta ?? '' },
      { key: 'vafter', header: t('ledger.columns.valueBalance'), align: 'num', size: 110, minSize: 110, colClassName: 'md:whitespace-nowrap', cell: (r) => <span className="whitespace-nowrap tabular-nums">{formatStockValue(r.valueAfter, currency, loc)}</span>, exportValue: (r) => r.valueAfter ?? '' },
    );
  }
  // F9c ruling 4: By shows on screen only from 2xl (1536px); below that its fact rides under Document.
  cols.push({ key: 'actor', header: t('ledger.columns.by'), size: 120, minSize: 120, colClassName: 'hidden 2xl:table-cell md:whitespace-nowrap', cell: (r) => <span className="break-normal whitespace-normal text-sm">{r.actorName ?? ''}</span>, exportValue: (r) => r.actorName ?? '' });
  return cols;
}

/** The stock trace: every posting with who, when, project, work item and the running balance (FR-STK-041). */
const StockLedger: React.FC<{ projectId?: string; embedded?: boolean }> = ({ projectId: fixedProject, embedded }) => {
  const { t } = useTranslation('stock');
  const maySeePrices = useMaySeePrices();
  const currency = useStockCurrency();
  const loc = getNumberLocale();
  const [params, setParams] = useSearchParams();
  // STO-6 and CF-SK-4 (partly): the first item filter sends start and done together, once for each page visit.
  const itemHistorySeen = useRef(false);
  const trackItemHistorySeen = () => {
    if (itemHistorySeen.current) return;
    itemHistorySeen.current = true;
    safeTrack(() => { trackJobStarted('STO-6', 'CF-SK-4'); trackJobDone('STO-6', 'CF-SK-4'); });
  };
  const itemId = params.get('item') ?? '';
  const warehouseId = params.get('warehouse') ?? '';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const projectId = fixedProject ?? (params.get('project') ?? '');
  const documentId = params.get('document') ?? '';

  // The catalogue is read when the item filter opens; an item named in the address is read by its id for the chip (#3757).
  const allItems = useStockItems(true, { enabled: false });
  const items = useStockItemsByIds(itemId ? [itemId] : []);
  const warehouses = useStockWarehouses(true);
  const ledger = useStockLedger({
    ...(itemId ? { itemId } : {}), ...(warehouseId ? { warehouseId } : {}), ...(projectId ? { projectId } : {}),
    ...(documentId ? { documentId } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}),
  });
  const loaded = useMemo(() => (ledger.data?.pages ?? []).flatMap((p) => p.rows), [ledger.data]);
  const [search, setSearch] = useState('');
  const [pageSize, setPageSize] = useState(50);
  const deferredSearch = useDeferredValue(search);
  const [group, setGroup] = useState<'none' | 'kind' | 'warehouse'>('none');
  const rows = useMemo(() => {
    const text = deferredSearch.trim().toLowerCase();
    return loaded.filter((r) => matchesSearch(r, text));
  }, [loaded, deferredSearch]);
  const searchSettled = search === deferredSearch;
  const total = ledger.data && !ledger.isError && !ledger.hasNextPage && searchSettled ? rows.length : undefined;
  const loadedPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const requestedPage = parsePageParam(params.get('page') ?? '');
  const page = Math.min(requestedPage, loadedPages);
  const setPage = (next: number) => setParams((current) => {
    const updated = new URLSearchParams(current);
    if (next > 1) updated.set('page', String(next)); else updated.delete('page');
    return updated;
  });
  // A shared address can point past the first cursor page: follow cursors until it is available.
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = ledger;
  useEffect(() => {
    if (requestedPage > loadedPages && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) {
      void fetchNextPage();
    }
  }, [requestedPage, loadedPages, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);
  const showCost = maySeePrices && rows.some((r) => r.valueDelta !== undefined);

  const columns: Column<StockLedgerRow>[] = useMemo(
    () => buildLedgerColumns({ t, loc, currency, showCost }),
    [t, loc, currency, showCost],
  );
  const columnVisibility = useColumnVisibility(embedded ? 'stock-ledger-embedded' : 'stock-ledger', columns);

  // A failed next page keeps the trace already read: that failure is reported under the table, not by
  // replacing the whole trace with a page-level error.
  // A failed item or warehouse lookup only costs the filter choices: the loaded trace stays on screen.
  // "Empty" means the trace itself holds nothing; a search that hides loaded entries is a different answer.
  const state: 'loading' | 'empty' | 'error' | undefined =
    ledger.isError && !ledger.isFetchNextPageError
      ? 'error'
      : ledger.isPending ? 'loading' : loaded.length === 0 && !ledger.hasNextPage ? 'empty' : undefined;
  const searching = deferredSearch.trim() !== '';
  // Nothing loaded matches the search, yet older entries remain unread: a partial trace, never a zero.
  const searchHasMore = searching && searchSettled && rows.length === 0 && loaded.length > 0 && Boolean(ledger.hasNextPage);
  // Same lookups, only the failed idle ones are read again.
  const itemRetry = lookupRecovery(items);
  const warehouseRetry = lookupRecovery(warehouses);
  const lookupFailed = !embedded && (itemRetry.visible || warehouseRetry.visible);
  const retryLookups = () => {
    if (items.isError && !items.isFetching) void items.refetch();
    if (warehouses.isError && !warehouses.isFetching) void warehouses.refetch();
  };
  const filtered = Boolean(itemId || warehouseId || from || to || documentId || (!fixedProject && projectId));

  const body = (
    <>
      {lookupFailed && (
        <ListState variant="error" quiet className="mb-2" title={t('ledger.lookupFailed', 'The item and warehouse choices could not be loaded.')}
          retrying={itemRetry.retrying || warehouseRetry.retrying} retryLabel={t('actions.retry')} onRetry={retryLookups} />
      )}
      {state === 'loading' && <ListState variant="loading" rows={6} framed />}
      {state === 'error' && (
        <ListState variant="error" title={t('states.errorTitle')} sub={t('states.errorSub')} retryLabel={t('actions.retry')}
          onRetry={() => { if (!ledger.isFetching) void ledger.refetch(); }} />
      )}
      {state === 'empty' && <ListState variant="empty" icon="folder" title={t(filtered ? 'ledger.states.noMatch' : 'ledger.states.empty')} sub={t(filtered ? 'ledger.states.noMatchSub' : 'ledger.states.emptySub')} />}
      {state === undefined && (
        <>
          {searchHasMore ? !ledger.isFetchNextPageError && (
            <ListState variant="partial" className="p-4 max-sm:flex-col max-sm:items-stretch max-sm:gap-2 max-sm:text-center"
              title={t('ledger.searchNoneLoaded', { count: loaded.length, defaultValue: 'No matches in the {{count}} entries loaded so far' })}
              sub={t('ledger.searchNoneLoadedSub', 'Older entries are available.')}
              action={{ label: t('ledger.loadMore'), loading: ledger.isFetchingNextPage, onClick: () => { if (!ledger.isFetchingNextPage) void ledger.fetchNextPage(); } }} />
          ) : (
          <DataTable<StockLedgerRow> rows={rows} columns={columns} hiddenColumns={columnVisibility.hiddenColumns} rowKey={(r) => String(r.seq)} tableId={embedded ? 'stock-ledger-embedded' : 'stock-ledger'} accessibleName={t('ledger.title')} embedded={embedded}
            groupBy={group === 'none' ? undefined : (r) => (group === 'kind' ? t(`kinds.${r.kind}`, r.kind) : r.warehouseCode)}
            groupHeaderSpan
            state={rows.length === 0 ? 'empty' : undefined}
            emptyTitle={searching ? t('ledger.states.noSearchMatch', 'No entries match your search') : t(filtered ? 'ledger.states.noMatch' : 'ledger.states.empty')}
            emptySub={searching ? t('ledger.states.noSearchMatchSub', 'Check the spelling or search another document, item or warehouse.') : t(filtered ? 'ledger.states.noMatchSub' : 'ledger.states.emptySub')}
            total={rows.length}
            paginateRows
            pagination={{ page, pageSize, allowEmpty: Boolean(ledger.hasNextPage), pageCount: loadedPages + (ledger.hasNextPage ? 1 : 0), onPageChange: setPage,
              rangeLabel: ledger.hasNextPage ? (range) => t('ledger.showingLoaded', { ...range, defaultValue: 'Showing {{from}} to {{to}} of {{total}} loaded' }) : undefined,
              onPageSizeChange: (size) => { setPageSize(size); setPage(1); } }}
            footerNote={ledger.hasNextPage ? t('ledger.moreAvailable', 'More entries are available') : undefined} />
          )}
          {!ledger.hasNextPage && <p className="mt-3 text-center text-sm text-muted-foreground">{t('ledger.end', { count: total })}</p>}
          {ledger.isFetchNextPageError && (
            /* C1: a failed next page must not leave the trace looking complete. */
            <div className="mt-3">
              <ListState
                variant="error"
                title={t('ledger.loadMoreFailed', 'More entries could not be loaded.')}
                sub={t('states.errorSub')}
                retryLabel={t('actions.retry')}
                onRetry={() => { if (!ledger.isFetchingNextPage) void ledger.fetchNextPage(); }}
              />
            </div>
          )}
        </>
      )}
    </>
  );

  if (embedded) return body;
  const filterValues = { item: itemId, warehouse: warehouseId, from, to, document: documentId };
  const filterDefs = [
    { key: 'item', label: t('ledger.filters.item'), kind: 'select' as const,
      options: (items.data ?? []).filter((i) => i.id === itemId).map((i) => ({ value: i.id, label: `${i.name} · ${i.code}` })),
      loadOptions: async () => {
        const read = allItems.data ? { data: allItems.data, error: null } : await allItems.refetch();
        if (read.error) throw read.error;
        return (read.data ?? []).map((i) => ({ value: i.id, label: `${i.name} · ${i.code}` }));
      } },
    { key: 'warehouse', label: t('ledger.filters.warehouse'), kind: 'select' as const, options: (warehouses.data ?? []).map((w) => ({ value: w.id, label: `${w.name} · ${w.code}` })) },
    { key: 'from', label: t('ledger.filters.from'), kind: 'date' as const },
    { key: 'to', label: t('ledger.filters.to'), kind: 'date' as const },
    { key: 'document', label: t('ledger.filters.oneDocument'), kind: 'text' as const },
  ];
  return (
    <ListPage sectionNavigation={<StockTabs />}
      title={t('ledger.title')}
      count={total}
      countLine={ledger.data && !ledger.isError && searchSettled && !searchHasMore ? t(ledger.hasNextPage ? 'ledger.countLoaded' : 'ledger.countLine', { count: rows.length,
        defaultValue: ledger.hasNextPage ? '{{count}} ledger entries loaded' : '{{count}} ledger entries' }) : undefined}
      searchConfig={{
        value: search, onChange: setSearch,
        placeholder: t('ledger.search', 'Search document or item'),
        ariaLabel: t('ledger.search', 'Search document or item'),
        module: 'stock', searchSurface: 'stock-ledger', resultCount: total,
      }}
      filterBuilder={<ListFilterChips defs={filterDefs} values={filterValues} onChange={(next) => { if (next.item && next.item !== filterValues.item) trackItemHistorySeen(); setParams((p) => {
        const n = new URLSearchParams(p);
        for (const key of ['item', 'warehouse', 'from', 'to', 'document'] as const) {
          const value = next[key] ?? '';
          if (value) n.set(key, value); else n.delete(key);
        }
        return n;
      }, { replace: true }); }} testId="stock-ledger-filters" />}
      groupConfig={{
        label: t('stock:block.groupBy', 'Group by'),
        options: [
          { value: 'none', label: t('stock:block.groupNone', 'No grouping') },
          { value: 'kind', label: t('documents.filters.kind') },
          { value: 'warehouse', label: t('ledger.columns.warehouse') },
        ],
        value: group,
        onChange: (next) => setGroup(next as typeof group),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      // The file holds every entry of the current filters and search, not the pages loaded so far: the pages left are read when Export is chosen, and a page that fails fails the export.
      exportImport={{ content: <ExportAllButton
        fetchRows={async () => {
          const text = deferredSearch.trim().toLowerCase();
          const every = await readEveryCursorPage({ data: ledger.data, hasNextPage: Boolean(ledger.hasNextPage), fetchNextPage: () => ledger.fetchNextPage({ throwOnError: true }) }, (p) => p.rows);
          return every.filter((r) => matchesSearch(r, text));
        }}
        hasRows={rows.length > 0 || Boolean(ledger.hasNextPage)} columns={columns} entity={t('ledger.title')} /> }}
      showing={state === undefined ? { shown: rows.length, total: total ?? rows.length } : undefined}
    >
      {!maySeePrices && ledger.isSuccess && <p><WithheldPrice /></p>}
      {body}
      {documentId && <StatusPill variant="neutral">{t('ledger.filters.oneDocument')}</StatusPill>}
    </ListPage>
  );
};

export default StockLedger;

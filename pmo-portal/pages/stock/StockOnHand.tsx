import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { WithheldPrice } from '@/src/components/blocks/figures';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { stockUnitCode } from "@/src/lib/i18n/stockUnitLabel";
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { safeTrack, trackJobDone, trackJobStarted } from '@/src/lib/analytics';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { RecordMenu } from '@/src/components/templates/RecordMenu';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportAllButton } from '@/src/components/export';
import { readEveryWindow } from '@/src/lib/export';
import { repositories } from '@/src/lib/repositories';
import { StockTabs } from '@/src/components/stock/StockTabs';
import { ListFilterChips } from '@/pages/lists/ListFilterChips';
import { ProofChaseCard } from '@/src/components/stock/ProofChaseCard';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useRequestPurchase } from '@/src/components/stock/useRequestPurchase';
import { useBelowReorder, useMyStockLocations, useStockOnHand, useStockOnHandPage, useStockWarehouses } from '@/src/hooks/useStock';
import { useDebouncedUrlFilters } from '@/src/hooks/useDebouncedUrlFilters';
import { useStockCurrency } from '@/src/hooks/useStockCurrency';
import { formatBandMoney } from '@/src/lib/format';
import { formatQuantity, formatStockValue, sumDecimal } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { parseRefusal } from '@/src/lib/refusals';
import { searchWords } from '@/src/lib/searchWords';
import type { StockOnHandRow } from '@/src/lib/db/stockReports';
import { FreeFigure, ReserveAction, ReservedFigure } from '@/src/components/stock/ReservedCell';
import { StockItemTag } from '@/src/components/stock/StockItemTag';
import { ReservationForm } from '@/src/components/stock/ReservationForm';
import { useStockOwnedByErp } from '@/src/hooks/useStockOwnedByErp';
import { useWoTransferEntry } from '@/src/components/stock/useWoTransferEntry';
import { ReadState } from '@/src/components/blocks/ReadState';
import { mayReserve, useFreeReserved, useReservationSettings, useReservationsEnabled } from '@/src/hooks/useStockReservations';
import { withUnreservedFigures } from '@/src/lib/reservedFigures';
import type { FreeReservedRow } from '@/src/lib/repositories/stockReservations';

import { DataTable, useColumnVisibility, type Column } from '@/src/components/templates/table';
import { usePageSize } from '@/src/hooks/usePageSize';
/** The movements under More; receiving and counting have their own buttons (#3860). */
const MORE_KINDS = ['transfer', 'issue', 'return', 'adjustment'] as const;
const WAREHOUSE_KINDS = ['central', 'site', 'yard', 'staging', 'vendor', 'transit'] as const;
const SITE_KINDS: readonly string[] = ['site', 'yard', 'staging'];

/**
 * C18 scan order: item first, then warehouse. The read's own `order by w.code, i.code` groups by
 * warehouse, so one item's stores sit apart in the list and finding "where is this item held" takes
 * one look per warehouse. Codes compare numerically ("ITEM-9" before "ITEM-10"), then names, then ids
 * so the order is total and stable across refetches.
 */
const compareBalanceRows = (a: StockOnHandRow, b: StockOnHandRow): number =>
  a.itemCode.localeCompare(b.itemCode, undefined, { numeric: true }) ||
  a.itemName.localeCompare(b.itemName) ||
  a.warehouseCode.localeCompare(b.warehouseCode, undefined, { numeric: true }) ||
  a.warehouseName.localeCompare(b.warehouseName) ||
  a.itemId.localeCompare(b.itemId) ||
  a.warehouseId.localeCompare(b.warehouseId);

const StockOnHand: React.FC = () => {
  const { t } = useTranslation('stock');
  const maySeePrices = useMaySeePrices();
  const may = usePermission();
  const woTransferEntry = useWoTransferEntry();   // the move between work orders starts here too, not only under Documents
  const { realRole, effectiveRole } = useEffectiveRole();
  const currency = useStockCurrency();
  const loc = getNumberLocale();
  // R2: all four filters are URL-owned so Back/refresh keep them; defaults stay out of the URL
  // (empty = all warehouses, zero balances hidden, no search, worklist off).
  // The search text is local and reaches the URL (and the server read) after a typing pause.
  const { values, setFilter, setFilters, search, setSearch } = useDebouncedUrlFilters(['warehouse', 'zero', 'q', 'belowReorder', 'tag', 'kind', 'page'], { page: '' });
  const [group, setGroup] = useState<'none' | 'warehouse'>('none');
  // CF-SK-3 (partly): the screen opening starts the job; the first use of the tag filter finishes it.
  useEffect(() => { safeTrack(() => trackJobStarted('CF-SK-3')); }, []);
  const warehouseId = values.warehouse;
  const includeZero = values.zero === '1';
  const committedSearch = values.q.trim();
  const belowOnly = values.belowReorder === '1';
  const tag = values.tag;
  const kind = values.kind;
  const requestedPage = Math.max(1, Number.parseInt(values.page, 10) || 1);
  const navigate = useNavigate();
  const { canRequest, request: requestPurchase } = useRequestPurchase();

  const warehouses = useStockWarehouses(false);
  const mine = useMyStockLocations(true, { skipAdmin: true });
  // The worklist always loads: its size is the one thing on this page that waits on someone.
  const below = useBelowReorder(belowOnly);
  // The default list is one server page with the whole filtered set's summary (2879). The below-level view merges the worklist
  // into the balances in the browser, so it keeps reading every balance. So does the type filter: the page read takes no type (#3860).
  const inBrowser = belowOnly || Boolean(kind);
  const [pageSize, setPageSize] = usePageSize(25);
  const paged = useStockOnHandPage({
    ...(warehouseId ? { warehouseId } : {}), ...(includeZero ? { includeZero: true } : {}), ...(committedSearch ? { search: committedSearch } : {}),
    ...(tag ? { tag } : {}), page: requestedPage, pageSize,
  }, !inBrowser);
  const pagedData = inBrowser ? undefined : paged.data;
  // The page read counts central balances only. Vendor and in-transit balances are not site balances, so while such a location
  // is open (or closed ones show at zero) and the list runs past one page, the balances are read after the page to count the site ones (#3860).
  const awayOpen = includeZero || warehouses.data?.some((w) => (w.kind === 'vendor' || w.kind === 'transit') && (!warehouseId || w.id === warehouseId));
  const onePage = pagedData !== undefined && pagedData.total <= pagedData.rows.length;
  const full = useStockOnHand({ ...(warehouseId ? { warehouseId } : {}), ...(includeZero || belowOnly ? { includeZero: true } : {}) },
    inBrowser || (pagedData !== undefined && !onePage && awayOpen === true));
  const onHand = inBrowser ? full : paged;
  const resultsPending = !inBrowser && paged.isPlaceholderData;

  // Reservations (#2693): off until an Admin turns them on; while off nothing below renders or loads.
  const rsvOn = useReservationsEnabled();
  const rsvSetting = useReservationSettings();
  const erpOwnsStock = useStockOwnedByErp();
  const figures = useFreeReserved(rsvOn);
  const [reserving, setReserving] = useState<StockOnHandRow | null>(null);
  const [overflowing, setOverflowing] = useState(false);
  const mayReserveAt = useCallback((r: StockOnHandRow): boolean => r.warehouseKind !== 'vendor' && r.warehouseKind !== 'transit'
    && mayReserve(realRole, realRole !== effectiveRole, mine.keeps(r.warehouseId)),
  [realRole, effectiveRole, mine]);
  const isKeeper = mine.keepsAny;
  const canMove = may('create', 'stockDocument', { record: { isKeeper, viewOnly: realRole !== effectiveRole } });

  const allRows = useMemo(() => {
    const have = new Set((full.data ?? []).map((r) => `${r.itemId}:${r.warehouseId}`));
    const low = new Set((below.data ?? []).map((b) => `${b.itemId}:${b.warehouseId}`));
    const all = (full.data ?? []).filter((r) => !belowOnly || low.has(`${r.itemId}:${r.warehouseId}`));
    // A level set on a never-stocked pair is on the worklist but has no balance row: show it at 0 so the two screens agree.
    if (belowOnly) {
      const warehouseById = new Map((warehouses.data ?? []).map((x) => [x.id, x]));
      for (const b of below.data ?? []) {
        const w = warehouseById.get(b.warehouseId);
        if (have.has(`${b.itemId}:${b.warehouseId}`) || !w || (warehouseId && warehouseId !== b.warehouseId)) continue;
        all.push({ itemId: b.itemId, itemCode: b.itemCode, itemName: b.itemName, unitCode: b.unitCode, wholeOnly: false,
          warehouseId: b.warehouseId, warehouseCode: b.warehouseCode, warehouseName: w.name, warehouseKind: w.kind as StockOnHandRow['warehouseKind'], qtyOnHand: b.qtyOnHand,
          ...(b.tagName ? { tagName: b.tagName } : {}) });
      }
    }
    return all;
  }, [full.data, belowOnly, below.data, warehouses.data, warehouseId]);

  const rows = useMemo(() => {
    const q = committedSearch.toLowerCase();
    const tagged = tag ? allRows.filter((r) => r.tagName === tag) : allRows;
    const ofKind = kind ? tagged.filter((r) => r.warehouseKind === kind) : tagged;
    const visible = q ? ofKind.filter((r) => `${r.itemCode} ${r.itemName} ${r.tagName ?? ''}`.toLowerCase().includes(q)) : ofKind;
    return [...visible].sort(compareBalanceRows);
  }, [allRows, committedSearch, tag, kind]);
  const total = pagedData ? pagedData.total : rows.length;
  const allTotal = pagedData ? pagedData.allTotal : allRows.length;
  const page = pagedData ? pagedData.page : Math.min(requestedPage, Math.max(1, Math.ceil(rows.length / pageSize)));
  const pageRows = useMemo(() => (pagedData ? pagedData.rows : rows.slice((page - 1) * pageSize, page * pageSize)), [pagedData, rows, page, pageSize]);
  // Free and reserved figures of the rows an export reads beyond the page on screen.
  const exportFigures = useRef<Map<string, FreeReservedRow> | null>(null);
  const figureOf = useMemo(() => (figures.data ? withUnreservedFigures(figures.data, pageRows) : new Map<string, FreeReservedRow>()), [figures.data, pageRows]);
  const tagNames = useMemo(() => [...(pagedData ? pagedData.tags : new Set(allRows.flatMap((r) => (r.tagName ? [r.tagName] : []))))].sort((a, b) => a.localeCompare(b)), [pagedData, allRows]);
  // Cost columns follow the DATA, not the role: if the server omitted them they are absent, never a fabricated 0.
  const showCost = maySeePrices && (pagedData ? pagedData.rows : full.data ?? []).some((r) => r.valueOnHand !== undefined);

  // The code is only said when two warehouses share a name.
  const sharedNames = useMemo(() => {
    if (pagedData) return new Set(pagedData.sharedNames);
    const byName = new Map<string, Set<string>>();
    for (const r of allRows) byName.set(r.warehouseName, (byName.get(r.warehouseName) ?? new Set()).add(r.warehouseId));
    return new Set([...byName].filter(([, ids]) => ids.size > 1).map(([name]) => name));
  }, [allRows, pagedData]);

  // Goods on their way are on hand but nobody can take them yet, so they are never shown as free (#3860).
  const freeCell = useCallback((r: StockOnHandRow) => (r.warehouseKind === 'transit'
    ? <StatusBadge>{t('setup.kinds.transit')}</StatusBadge>
    : <FreeFigure figures={figureOf.get(`${r.itemId}:${r.warehouseId}`)} unitCode={r.unitCode} />), [figureOf, t]);

  // The Warehouse filter offers stores, by type and then code. Site names are read when the list opens; without them it still works.
  const pickedWarehouse = warehouses.data?.find((w) => w.id === warehouseId);
  const siteNames = useRef<Promise<Map<string, string>> | null>(null);
  const loadStores = async (query: string) => {
    const all = warehouses.data ?? (await warehouses.refetch({ cancelRefetch: false })).data ?? [];
    const stores = all.filter((w) => w.kind !== 'transit')
      .sort((a, b) => WAREHOUSE_KINDS.findIndex((k) => k === a.kind) - WAREHOUSE_KINDS.findIndex((k) => k === b.kind) || a.code.localeCompare(b.code, undefined, { numeric: true }));
    const projectIds = [...new Set(stores.flatMap((w) => (w.project_id ? [w.project_id] : [])))];
    siteNames.current ??= projectIds.length === 0 ? Promise.resolve(new Map())
      : repositories.project.identitiesByIds(projectIds).then((rows) => new Map(rows.map((p) => [p.id, p.short_name?.trim() || p.name])))
        .catch(() => { siteNames.current = null; return new Map(); });
    const sites = await siteNames.current;
    const words = searchWords(query.toLowerCase());
    return stores
      .map((w) => ({ value: w.id, label: w.name, description: [t(`setup.kinds.${w.kind}`), w.code, w.project_id ? sites.get(w.project_id) : undefined].filter(Boolean).join(' · ') }))
      .filter((o) => words.every((word) => `${o.label} ${o.description}`.toLowerCase().includes(word)));
  };
  // The filter builder keeps the first loader it is given, so the one it holds always calls the current one.
  const loadStoresNow = useRef(loadStores);
  loadStoresNow.current = loadStores;
  const loadWarehouseOptions = useCallback((query: string) => loadStoresNow.current(query), []);

  const columns: Column<StockOnHandRow>[] = useMemo(() => {
    const cols: Column<StockOnHandRow>[] = [
      {
        key: 'item', header: t('onHand.columns.item'), rowHeader: true, stickyLeft: true,
        cell: (r) => (
          <div className="min-w-0">
            <Link to={`/stock/ledger?item=${r.itemId}`} className="block truncate font-semibold text-foreground hover:underline">{r.itemName}</Link>
            <span className="block truncate record-id text-sm font-normal text-muted-foreground">{r.itemCode}</span>
            <StockItemTag name={r.tagName} />
          </div>
        ),
        exportValue: (r) => r.itemCode,
      },
      {
        key: 'warehouse', header: t('onHand.columns.warehouse'),
        cell: (r) => (
          <span className="block truncate text-sm">
            {r.warehouseName}{sharedNames.has(r.warehouseName) && <span className="record-id"> · {r.warehouseCode}</span>}{r.warehouseKind === 'vendor' && <span className="text-muted-foreground"> · {r.vendorName ? t('onHand.atVendorNamed', { name: r.vendorName }) : t('onHand.atVendor')}</span>}
          </span>
        ),
        exportValue: (r) => r.warehouseName,
      },
      {
        key: 'qty', header: t('onHand.columns.quantity'), align: 'num',
        cell: (r) => <span className="tabular-nums">{formatQuantity(r.qtyOnHand, loc)} <span className="text-muted-foreground">{stockUnitCode(r.unitCode, t)}</span></span>,
        exportValue: (r) => r.qtyOnHand,
      },
    ];
    if (rsvOn) {
      // Free and reserved are two figures, so two right-aligned columns; reserving is an action, so it trails the row (below).
      cols.push(
        {
          key: 'free', header: t('reservations.free'), align: 'num',
          cell: (r) => freeCell(r),
          exportValue: (r) => r.warehouseKind === 'transit' ? t('setup.kinds.transit') : (figureOf.get(`${r.itemId}:${r.warehouseId}`) ?? exportFigures.current?.get(`${r.itemId}:${r.warehouseId}`))?.freeQty ?? '',
        },
        {
          key: 'reserved', header: t('reservations.reserved'), align: 'num',
          cell: (r) => <ReservedFigure figures={figureOf.get(`${r.itemId}:${r.warehouseId}`)} unitCode={r.unitCode} />,
          exportValue: (r) => (figureOf.get(`${r.itemId}:${r.warehouseId}`) ?? exportFigures.current?.get(`${r.itemId}:${r.warehouseId}`))?.reservedQty ?? '',
        },
      );
    }
    if (showCost) {
      cols.push(
        { key: 'avg', header: t('onHand.columns.avgCost'), align: 'num', cell: (r) => <span className="tabular-nums">{formatStockValue(r.avgCost, currency, loc)}</span>, exportValue: (r) => r.avgCost ?? '' },
        { key: 'value', header: t('onHand.columns.value'), align: 'num', cell: (r) => <span className="tabular-nums">{formatStockValue(r.valueOnHand, currency, loc)}</span>, exportValue: (r) => r.valueOnHand ?? '' },
      );
    }
    // Only in the below-level view: a restock request is for an item at or below its level.
    if (belowOnly && canRequest) {
      const belowByPair = new Map((below.data ?? []).map((x) => [`${x.itemId}:${x.warehouseId}`, x]));
      cols.push({
        key: 'request', header: t('requestPurchase.column'), align: 'num',
        cell: (r) => {
          const b = belowByPair.get(`${r.itemId}:${r.warehouseId}`);
          return b ? <Button variant="outline" size="sm" aria-label={t('requestPurchase.rowLabel', { item: r.itemCode })} onClick={() => requestPurchase(b, maySeePrices ? r.avgCost : undefined)}>{t('requestPurchase.action')}</Button> : null;
        },
      });
    }
    if (rsvOn) {
      cols.push({
        key: 'reserve', header: <span className="sr-only">{t('reservations.reserve')}</span>, size: 128,
        cell: (r) => <ReserveAction onReserve={mayReserveAt(r) ? () => setReserving(r) : undefined} />,
      });
    }
    return cols;
  }, [t, loc, currency, showCost, maySeePrices, sharedNames, belowOnly, canRequest, below.data, requestPurchase, rsvOn, figureOf, freeCell, mayReserveAt]);

  const columnVisibility = useColumnVisibility('stock-on-hand', columns);
  const retrying = lookupRecovery(onHand).retrying || lookupRecovery(warehouses).retrying
    || mine.retryingKeepers || (belowOnly && lookupRecovery(below).retrying);
  const lookupError = warehouses.isError || mine.isError || (belowOnly && below.isError);
  const awaitingRows = onHand.isPending || (resultsPending && pageRows.length === 0);
  const state: 'loading' | 'empty' | 'error' | undefined =
    onHand.isError || lookupError || retrying ? 'error' : awaitingRows ? 'loading' : total === 0 ? 'empty' : undefined;
  const resultsKnown = state === undefined || state === 'empty';
  const tooMany = parseRefusal(onHand.error)?.code === 'STK_TOO_MANY';
  // #3546: retry only the reads that failed and are idle. Healthy, busy and disabled (off-view worklist, Admin keeper lists) reads are not contacted.
  const retryFailed = () => {
    if (onHand.isError && !onHand.isFetching) void onHand.refetch();
    if (warehouses.isError && !warehouses.isFetching) void warehouses.refetch();
    if (mine.isError) mine.retryKeepers();
    if (belowOnly && below.isError && !below.isFetching) void below.refetch();
  };

  const centralCount = pagedData ? pagedData.central : rows.filter((r) => r.warehouseKind === 'central').length;
  // Site, yard and staging only; null while the figure is not known.
  const siteCount = !pagedData ? rows.filter((r) => SITE_KINDS.includes(r.warehouseKind)).length
    : onePage ? pagedData.rows.filter((r) => SITE_KINDS.includes(r.warehouseKind)).length
      : awayOpen === false ? total - centralCount
        : full.data ? rows.filter((r) => SITE_KINDS.includes(r.warehouseKind)).length : null;
  const itemCount = pagedData ? pagedData.items : new Set(rows.map((r) => r.itemId)).size;
  const whCount = pagedData ? pagedData.warehouses : new Set(rows.map((r) => r.warehouseId)).size;
  // The total of the Value column over the whole filtered list; absent whenever the server left the value off.
  const totalValue = !showCost ? null : pagedData ? (pagedData.totalValue ?? null) : sumDecimal(rows.flatMap((r) => (r.valueOnHand === undefined ? [] : [r.valueOnHand])));
  const valueIsScoped = Boolean(tag || kind || warehouseId || includeZero || committedSearch || belowOnly);

  return (
    <ListPage sectionNavigation={<StockTabs />}
      resultsPending={resultsPending}
      title={t('onHand.title')}
      count={resultsKnown ? total : undefined}
      countLine={resultsKnown ? t('onHand.countLine', { count: total, defaultValue: '{{count}} stock balances' }) : undefined}
      viewsConfig={{
        options: [
          { value: 'all', label: t('stock:block.all', 'All') },
          { value: 'below', label: t('onHand.filters.belowReorder') },
          { value: 'zero', label: t('onHand.filters.includeZero') },
        ],
        value: belowOnly ? 'below' : includeZero ? 'zero' : 'all',
        onChange: (next) => {
          setFilters({ belowReorder: next === 'below' ? '1' : '', zero: next === 'zero' ? '1' : '', page: '' });
        },
        ariaLabel: t('stock:block.views', 'Views'),
      }}
      searchConfig={{
        value: search, onChange: setSearch,
        placeholder: t('onHand.filters.search'),
        ariaLabel: t('onHand.filters.search'),
        module: 'stock', searchSurface: 'stock-on-hand', resultCount: resultsKnown ? total : undefined,
      }}
      filterBuilder={<ListFilterChips
        defs={[
          { key: 'warehouse', label: t('onHand.filters.warehouse'), kind: 'select', placeholder: t('onHand.filters.warehouseSearch'), loadOptions: loadWarehouseOptions,
            options: pickedWarehouse ? [{ value: pickedWarehouse.id, label: `${pickedWarehouse.name} · ${pickedWarehouse.code}` }] : [] },
          { key: 'kind', label: t('onHand.filters.warehouseType'), kind: 'select', options: WAREHOUSE_KINDS.map((k) => ({ value: k, label: t(`setup.kinds.${k}`) })) },
          ...(tagNames.length > 0 ? [{ key: 'tag', label: t('onHand.filters.tag', 'Tag'), kind: 'select' as const, options: tagNames.map((n) => ({ value: n, label: n })) }] : []),
        ]}
        values={{ warehouse: warehouseId, kind, tag }}
        onChange={(next) => { if (next.tag && next.tag !== tag) safeTrack(() => trackJobDone('CF-SK-3')); setFilters({ warehouse: next.warehouse ?? '', kind: next.kind ?? '', tag: next.tag ?? '', page: '' }); }}
        testId="stock-on-hand-filters"
      />}
      groupConfig={{
        label: t('stock:block.groupBy', 'Group by'),
        options: [
          { value: 'none', label: t('stock:block.groupNone', 'No grouping') },
          { value: 'warehouse', label: t('onHand.columns.warehouse') },
        ],
        value: group,
        onChange: (next) => setGroup(next as typeof group),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      // The file holds every balance of the current filter, not the page on screen: the other pages are read when Export is chosen, and a page that fails fails the export.
      exportImport={{ content: <ExportAllButton
        fetchRows={async () => {
          const every = pagedData
            ? await readEveryWindow(async (i) => {
              const window = await repositories.stock.reports.onHandPage({
                ...(warehouseId ? { warehouseId } : {}), ...(includeZero ? { includeZero: true } : {}), ...(committedSearch ? { search: committedSearch } : {}),
                ...(tag ? { tag } : {}), page: i + 1, pageSize: 200,
              });
              return { rows: window.rows, hasMore: (i + 1) * 200 < window.total };
            })
            : rows;
          exportFigures.current = figures.data ? withUnreservedFigures(figures.data, every) : null;
          return every;
        }}
        hasRows={total > 0 || pageRows.length > 0} columns={columns} entity={t('onHand.title')} /> }}
      showing={resultsKnown ? { shown: total, total: allTotal } : undefined}
      pagination={state === 'empty' ? { page, pageSize, onPageChange: (p) => setFilter('page', p <= 1 ? '' : String(p)), onPageSizeChange: setPageSize } : undefined}
      paginationTotal={state === 'empty' ? total : undefined}
      paginationShown={state === 'empty' ? 0 : undefined}
      summary={state === undefined ? {
        pending: resultsPending,
        summaryLabel: t('onHand.summary.label', 'Balances'),
        exceptions: [
          ...(totalValue !== null ? [{ key: 'value', iconName: 'dollar' as const, iconTone: 'info' as const, label: valueIsScoped ? t('onHand.valueShown', 'Value of shown balances') : t('onHand.columns.value'), value: formatBandMoney(totalValue, currency), exactValue: formatStockValue(totalValue, currency, loc) }] : []),
          { key: 'items', iconName: 'grid' as const, iconTone: 'accent' as const, label: t('onHand.tiles.items'), value: itemCount },
          { key: 'warehouses', iconName: 'inbox' as const, iconTone: 'warning' as const, label: t('onHand.tiles.warehouses'), value: whCount },
          {
            key: 'central', iconName: 'companies' as const, iconTone: 'info' as const, label: t('onHand.tiles.central'), value: centralCount,
            active: kind === 'central',
            onClick: () => setFilters({ kind: kind === 'central' ? '' : 'central', page: '' }),
          },
          {
            key: 'site', iconName: 'projects' as const, iconTone: 'positive' as const, label: t('onHand.tiles.site'), value: siteCount ?? '—',
            active: kind === 'site',
            onClick: () => setFilters({ kind: kind === 'site' ? '' : 'site', page: '' }),
          },
        ],
      } : undefined}
      // Three buttons do not fit beside the title at 390 px; they go under it.
      headerActionBesideOnPhone={false}
      primaryAction={canMove && (
        <div className="flex flex-wrap items-center gap-2 max-sm:gap-1">
          {/* Receiving goods is what a keeper does first in the day, so it leads; counting has its own button, the other movements sit in the menu. */}
          <Link to="/stock/new/receive" className={buttonClasses('primary')}>
            <Icon name="plus" />{t('onHand.receiveGoods')}
          </Link>
          <Link to="/stock/new/count" className={buttonClasses('outline', 'default', 'max-sm:min-h-11 sm:order-first')}>{t('onHand.countStock')}</Link>
          <RecordMenu
            label={t('onHand.moreMovements')}
            ariaLabel={t('onHand.moreMovements')}
            items={[...MORE_KINDS.map((k) => ({ key: k, label: t(`kinds.${k}`), onSelect: () => navigate(`/stock/new/${k}`) })),
              ...woTransferEntry]}
          />
        </div>
      )}
    >
      <ProofChaseCard />
      {!maySeePrices && onHand.isSuccess && <p><WithheldPrice /></p>}
      {/* Unknown is not off: while the setting has no answer the missing free and reserved figures say why (#3546). */}
      {state === undefined && !erpOwnsStock && rsvSetting.data === undefined && (
        <ReadState quiet query={rsvSetting} loading={{ rows: 1 }}
          errorTitle={t('reservations.settingError', 'The reservation setting could not be loaded, so free and reserved quantities are not shown.')}>{() => null}</ReadState>
      )}
      <div className="flex flex-col">
      {state === 'loading' && <ListState variant="loading" rows={6} />}
      {state === 'error' && (
        <ListState
          variant="error"
          title={t(tooMany ? 'onHand.states.tooManyTitle' : 'states.errorTitle')}
          sub={t(tooMany ? 'errors.STK_TOO_MANY' : 'states.errorSub')}
          retryLabel={t('actions.retry')}
          retrying={retrying}
          onRetry={retryFailed}
        />
      )}
      {state === 'empty' && (
        <ListState
          variant="empty"
          icon="folder"
          title={t(committedSearch || warehouseId || belowOnly || tag || kind ? 'onHand.states.noMatch' : 'empty.noStock')}
          sub={t(committedSearch || warehouseId || belowOnly || tag || kind ? 'onHand.states.noMatchSub' : 'onHand.states.emptySub')}
        />
      )}
      {state === undefined && (
        <div className="relative order-1 md:order-2"><DataTable<StockOnHandRow>
          rows={pageRows}
          hiddenColumns={columnVisibility.hiddenColumns}
          groupBy={group === 'none' ? undefined : (r) => r.warehouseName}
          groupHeaderSpan
          total={total}
          pagination={{ page, pageSize, onPageChange: (p) => setFilter('page', p <= 1 ? '' : String(p)), onPageSizeChange: setPageSize }}
          onOverflowChange={setOverflowing}
          columns={columns}
          onActivate={(r) => navigate(`/stock/ledger?item=${r.itemId}`)}
          rowKey={(r) => `${r.itemId}:${r.warehouseId}`}
          tableId="stock-on-hand"
          accessibleName={t('onHand.title')}
          // F12: a compact card may not drop a fact. Every cell the table carries keeps its label here —
          // Warehouse, On hand, and (only for a reader the server sends cost to) Average cost and Value —
          // laid out as a tight two-column list so the card stays short without losing a line.
          mobileCardTitle={(r) => (
            <div className="min-w-0">
              <Link to={`/stock/ledger?item=${r.itemId}`} className="-my-3 block min-h-11 min-w-0 overflow-hidden py-3 text-ellipsis whitespace-nowrap font-semibold text-foreground hover:underline">{r.itemName}</Link>
              <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap record-id text-label text-muted-foreground">{r.itemCode}</span>
              <StockItemTag name={r.tagName} />
            </div>
          )}
          mobileCardDetails={(r) => (
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-control">
              <div className="min-w-0"><dt className="text-label text-muted-foreground">{t('onHand.columns.warehouse')}</dt>
              <dd className="min-w-0">
                {r.warehouseName}{sharedNames.has(r.warehouseName) && <span className="record-id"> · {r.warehouseCode}</span>}{r.warehouseKind === 'vendor' && <span className="text-muted-foreground"> · {r.vendorName ? t('onHand.atVendorNamed', { name: r.vendorName }) : t('onHand.atVendor')}</span>}
              </dd></div>
              <div className="min-w-0"><dt className="text-label text-muted-foreground">{t('onHand.columns.quantity')}</dt>
              <dd className="tabular-nums font-semibold">
                {formatQuantity(r.qtyOnHand, loc)} <span className="font-normal text-muted-foreground">{stockUnitCode(r.unitCode, t)}</span>
              </dd></div>
              {rsvOn && (
                <>
                  <div className="min-w-0"><dt className="text-label text-muted-foreground">{t('reservations.free')}</dt>
                  <dd className="min-w-0">{freeCell(r)}</dd></div>
                  <div className="min-w-0"><dt className="text-label text-muted-foreground">{t('reservations.reserved')}</dt>
                  <dd className="min-w-0 [&>div]:items-start [&>div]:text-left"><ReservedFigure figures={figureOf.get(`${r.itemId}:${r.warehouseId}`)} unitCode={r.unitCode} /></dd></div>
                </>
              )}
              {showCost && (
                <>
                  {/* Average cost is blank for a zero balance (the read computes it only above zero): the
                      shared empty marker says "not known", never a fabricated 0. */}
                  <div className="min-w-0"><dt className="text-label text-muted-foreground">{t('onHand.columns.avgCost')}</dt>
                  <dd className="tabular-nums">{formatStockValue(r.avgCost, currency, loc) || <span className="text-muted-foreground">—</span>}</dd></div>
                  <div className="min-w-0"><dt className="text-label text-muted-foreground">{t('onHand.columns.value')}</dt>
                  <dd className="tabular-nums">{formatStockValue(r.valueOnHand, currency, loc) || <span className="text-muted-foreground">—</span>}</dd></div>
                </>
              )}
              {rsvOn && mayReserveAt(r) && <dd className="col-span-2 pt-1"><ReserveAction onReserve={() => setReserving(r)} /></dd>}
            </dl>
          )}
        />{overflowing && <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-r from-transparent to-card" />}</div>
      )}
      </div>
      {reserving && (
        <ReservationForm itemId={reserving.itemId} itemLabel={`${reserving.itemName} · ${reserving.itemCode}`} warehouseId={reserving.warehouseId}
          warehouseLabel={reserving.warehouseName}
          freeQty={figureOf.get(`${reserving.itemId}:${reserving.warehouseId}`)?.freeQty} unitCode={reserving.unitCode} onClose={() => setReserving(null)} />
      )}
    </ListPage>
  );
};

export default StockOnHand;

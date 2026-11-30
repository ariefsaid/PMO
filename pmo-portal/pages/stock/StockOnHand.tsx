import { WithheldPrice } from '@/src/components/ui/WithheldPrice';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { stockUnitCode } from "@/src/lib/i18n/stockUnitLabel";
import React, { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { buttonClasses, Button, Checkbox, DataTable, Icon, ListPage, ListState, RecordMenu, SelectField, TextField, type Column } from '@/src/components/ui';
import { StockFilters, StockTabs } from '@/src/components/stock/StockTabs';
import { ProofChaseCard } from '@/src/components/stock/ProofChaseCard';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useRequestPurchase } from '@/src/components/stock/useRequestPurchase';
import { useBelowReorder, useMyStockLocations, useStockOnHand, useStockOnHandPage, useStockWarehouses } from '@/src/hooks/useStock';
import { useDebouncedUrlFilters } from '@/src/hooks/useDebouncedUrlFilters';
import { useStockCurrency } from '@/src/hooks/useStockCurrency';
import { formatQuantity, formatStockValue, sumDecimal } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { parseRefusal } from '@/src/lib/refusals';
import type { StockOnHandRow } from '@/src/lib/db/stockReports';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { FreeFigure, ReserveAction, ReservedFigure } from '@/src/components/stock/ReservedCell';
import { StockItemTag } from '@/src/components/stock/StockItemTag';
import { ReservationForm } from '@/src/components/stock/ReservationForm';
import { mayReserve, useFreeReserved, useReservationsEnabled } from '@/src/hooks/useStockReservations';
import { withUnreservedFigures } from '@/src/lib/reservedFigures';
import type { FreeReservedRow } from '@/src/lib/repositories/stockReservations';

const NEW_KINDS = ['receive', 'transfer', 'issue', 'return', 'count', 'adjustment'] as const;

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
  const woTransfers = useOrgSwitch('stockWoTransfers').data === true;   // the move between work orders starts here too, not only under Documents
  const { realRole, effectiveRole } = useEffectiveRole();
  const currency = useStockCurrency();
  const loc = getNumberLocale();
  // R2: all four filters are URL-owned so Back/refresh keep them; defaults stay out of the URL
  // (empty = all warehouses, zero balances hidden, no search, worklist off).
  // The search text is local and reaches the URL (and the server read) after a typing pause.
  const { values, setFilter, setFilters, search, setSearch } = useDebouncedUrlFilters(['warehouse', 'zero', 'q', 'belowReorder', 'tag', 'page'], { page: '' });
  const warehouseId = values.warehouse;
  const includeZero = values.zero === '1';
  const committedSearch = values.q.trim();
  const belowOnly = values.belowReorder === '1';
  const tag = values.tag;
  const requestedPage = Math.max(1, Number.parseInt(values.page, 10) || 1);
  const setStockFilter = (key: string, value: string) => setFilters({ [key]: value, page: '' });
  const setWarehouseId = (value: string) => setStockFilter('warehouse', value);
  const setIncludeZero = (checked: boolean) => setStockFilter('zero', checked ? '1' : '');
  const setBelowOnly = (checked: boolean) => setStockFilter('belowReorder', checked ? '1' : '');
  const navigate = useNavigate();
  const { canRequest, request: requestPurchase } = useRequestPurchase();

  const warehouses = useStockWarehouses(false);
  const mine = useMyStockLocations(true, { skipAdmin: true });
  // The worklist always loads: its size is the one thing on this page that waits on someone.
  const below = useBelowReorder(belowOnly);
  // The default list is one server page with the whole filtered set's summary (2879). The below-level view merges the worklist
  // into the balances in the browser, so it keeps reading every balance.
  const pageSize = 25;
  const paged = useStockOnHandPage({
    ...(warehouseId ? { warehouseId } : {}), ...(includeZero ? { includeZero: true } : {}), ...(committedSearch ? { search: committedSearch } : {}),
    ...(tag ? { tag } : {}), page: requestedPage, pageSize,
  }, !belowOnly);
  const full = useStockOnHand({ ...(warehouseId ? { warehouseId } : {}), ...(includeZero || belowOnly ? { includeZero: true } : {}) }, belowOnly);
  const onHand = belowOnly ? full : paged;
  const pagedData = belowOnly ? undefined : paged.data;

  // Reservations (#2693): off until an Admin turns them on; while off nothing below renders or loads.
  const rsvOn = useReservationsEnabled();
  const figures = useFreeReserved(rsvOn);
  const [reserving, setReserving] = useState<StockOnHandRow | null>(null);
  const [overflowing, setOverflowing] = useState(false);
  const mayReserveAt = useCallback((r: StockOnHandRow): boolean => r.warehouseKind !== 'vendor'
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
      for (const b of below.data ?? []) {
        const w = (warehouses.data ?? []).find((x) => x.id === b.warehouseId);
        if (have.has(`${b.itemId}:${b.warehouseId}`) || !w || (warehouseId && warehouseId !== b.warehouseId)) continue;
        all.push({ itemId: b.itemId, itemCode: b.itemCode, itemName: b.itemName, unitCode: b.unitCode, wholeOnly: false,
          warehouseId: b.warehouseId, warehouseCode: b.warehouseCode, warehouseName: w.name, warehouseKind: w.kind as 'central' | 'site' | 'vendor', qtyOnHand: b.qtyOnHand,
          ...(b.tagName ? { tagName: b.tagName } : {}) });
      }
    }
    return all;
  }, [full.data, belowOnly, below.data, warehouses.data, warehouseId]);

  const rows = useMemo(() => {
    const q = committedSearch.toLowerCase();
    const tagged = tag ? allRows.filter((r) => r.tagName === tag) : allRows;
    const visible = q ? tagged.filter((r) => `${r.itemCode} ${r.itemName} ${r.tagName ?? ''}`.toLowerCase().includes(q)) : tagged;
    return [...visible].sort(compareBalanceRows);
  }, [allRows, committedSearch, tag]);
  const total = pagedData ? pagedData.total : rows.length;
  const allTotal = pagedData ? pagedData.allTotal : allRows.length;
  const page = pagedData ? pagedData.page : Math.min(requestedPage, Math.max(1, Math.ceil(rows.length / pageSize)));
  const pageRows = useMemo(() => (pagedData ? pagedData.rows : rows.slice((page - 1) * pageSize, page * pageSize)), [pagedData, rows, page]);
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

  const columns: Column<StockOnHandRow>[] = useMemo(() => {
    const cols: Column<StockOnHandRow>[] = [
      {
        key: 'item', header: t('onHand.columns.item'), rowHeader: true, stickyLeft: true,
        cell: (r) => (
          <div className="min-w-0">
            <Link to={`/stock/ledger?item=${r.itemId}`} className="block truncate record-id font-semibold text-foreground hover:underline">{r.itemCode}</Link>
            <span className="block truncate text-sm font-normal text-muted-foreground">{r.itemName}</span>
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
          cell: (r) => <FreeFigure figures={figureOf.get(`${r.itemId}:${r.warehouseId}`)} unitCode={r.unitCode} />,
          exportValue: (r) => figureOf.get(`${r.itemId}:${r.warehouseId}`)?.freeQty ?? '',
        },
        {
          key: 'reserved', header: t('reservations.reserved'), align: 'num',
          cell: (r) => <ReservedFigure figures={figureOf.get(`${r.itemId}:${r.warehouseId}`)} unitCode={r.unitCode} />,
          exportValue: (r) => figureOf.get(`${r.itemId}:${r.warehouseId}`)?.reservedQty ?? '',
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
      cols.push({
        key: 'request', header: t('requestPurchase.column'), align: 'num',
        cell: (r) => {
          const b = (below.data ?? []).find((x) => x.itemId === r.itemId && x.warehouseId === r.warehouseId);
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
  }, [t, loc, currency, showCost, maySeePrices, sharedNames, belowOnly, canRequest, below.data, requestPurchase, rsvOn, figureOf, mayReserveAt]);

  const lookupError = warehouses.isError || mine.isError || (belowOnly && below.isError);
  const state: 'loading' | 'empty' | 'error' | undefined =
    onHand.isError || lookupError ? 'error' : onHand.isPending ? 'loading' : total === 0 ? 'empty' : undefined;
  const tooMany = parseRefusal(onHand.error)?.code === 'STK_TOO_MANY';

  const centralCount = pagedData ? pagedData.central : rows.filter((r) => r.warehouseKind === 'central').length;
  const itemCount = pagedData ? pagedData.items : new Set(rows.map((r) => r.itemId)).size;
  const whCount = pagedData ? pagedData.warehouses : new Set(rows.map((r) => r.warehouseId)).size;
  // The total of the Value column over the whole filtered list; absent whenever the server left the value off.
  const totalValue = !showCost ? null : pagedData ? (pagedData.totalValue ?? null) : sumDecimal(rows.flatMap((r) => (r.valueOnHand === undefined ? [] : [r.valueOnHand])));
  const valueIsScoped = Boolean(tag || warehouseId || includeZero || committedSearch || belowOnly);

  return (
    <ListPage
      title={
        <>
          {t('onHand.title')}
      {state === undefined && (
            /* The count is a count OF BALANCES: the title says so, so "21" never stands alone. */
            <span className="ml-2.5 align-middle text-control font-semibold tabular-nums text-muted-foreground">
              {total < allTotal
                ? t('onHand.countOfTotal', 'Showing {{shown}} of {{total}} balances', { shown: total, total: allTotal })
                : total === 1
                  ? t('onHand.countOne', '1 balance')
                  : t('onHand.count', '{{shown}} balances', { shown: total })}
            </span>
          )}
        </>
      }
      primaryAction={canMove && (
        <div className="flex items-center gap-2">
          {/* Receiving goods is what a keeper does first in the day, so it leads; the other movements sit in the menu. */}
          <Link to="/stock/new/receive" className={buttonClasses('primary')}>
            <Icon name="plus" />{t('onHand.receiveGoods')}
          </Link>
          <RecordMenu
            label={t('onHand.moreMovements')}
            ariaLabel={t('onHand.moreMovements')}
            items={[...NEW_KINDS.filter((k) => k !== 'receive').map((k) => ({ key: k, label: t(`kinds.${k}`), onSelect: () => navigate(`/stock/new/${k}`) })),
              ...(woTransfers ? [{ key: 'wo-transfer', label: t('workOrderTransfer.entry'), onSelect: () => navigate('/stock/work-order-transfer') }] : [])]}
          />
        </div>
      )}
    >
      <StockTabs />
      <ProofChaseCard />
      <StockFilters>
        {/* One row of fields on a phone (the labels are hidden), then the two boxes on one line,
            so the four filters take two rows instead of half of the first screen. */}
        <div className="grid w-full grid-cols-2 gap-2 md:contents">
          <SelectField
            label={t('onHand.filters.warehouse')}
            hideLabel
            value={warehouseId}
            onChange={setWarehouseId}
            options={(warehouses.data ?? []).map((w) => ({ value: w.id, label: `${w.code} - ${w.name}` }))}
            placeholder={t('onHand.filters.allWarehouses')}
          />
          {tagNames.length > 0 && (
            <SelectField label={t('onHand.filters.tag', 'Tag')} hideLabel value={tag} onChange={(value) => setStockFilter('tag', value)}
              options={tagNames.map((n) => ({ value: n, label: n }))} placeholder={t('onHand.filters.allTags', 'All tags')} />
          )}
          <TextField label={t('onHand.filters.search')} hideLabel value={search} onChange={setSearch} placeholder={t('onHand.filters.search')} type="search" />
        </div>
        <div className="flex w-full flex-wrap items-center gap-x-5 gap-y-2" data-testid="stock-onhand-toolbar-controls">
          {/* The shared Checkbox carries its own visible words inside the hit target (A2's `children`
              API), so the words toggle it and a screen reader hears the name once. The 32px box keeps
              the control's centre on the same line as the fields beside it. */}
          <div className="flex h-8 items-center">
            <Checkbox checked={belowOnly} onChange={setBelowOnly} label={t('onHand.filters.belowReorder')} className="font-medium">
              {t('onHand.filters.belowReorder')}
            </Checkbox>
          </div>
          <div className="flex h-8 items-center">
            <Checkbox checked={includeZero} onChange={setIncludeZero} label={t('onHand.filters.includeZero')}>
              {t('onHand.filters.includeZero')}
            </Checkbox>
          </div>
          {!maySeePrices && onHand.isSuccess && <div className="ml-auto max-sm:w-full"><WithheldPrice /></div>}
        </div>
      </StockFilters>
      <div className="flex flex-col">
      {state === undefined && (
        <div className="mb-3 order-2 md:order-1">
          {totalValue !== null && (
            <figure className="mb-2">
              <figcaption className="text-sm font-medium text-muted-foreground">
                {valueIsScoped ? t('onHand.valueShown', 'Value of shown balances') : t('onHand.columns.value')}
              </figcaption>
              <div className="text-[30px] font-semibold leading-tight tabular-nums text-foreground">
                {formatStockValue(totalValue, currency, loc)}
              </div>
            </figure>
          )}
          <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
            <span><b className="font-semibold text-foreground tabular-nums">{itemCount}</b> {t('onHand.tiles.items')}</span>
            <span><b className="font-semibold text-foreground tabular-nums">{whCount}</b> {t('onHand.tiles.warehouses')}</span>
            <span><b className="font-semibold text-foreground tabular-nums">{centralCount}</b> {t('onHand.tiles.central')}</span>
            <span><b className="font-semibold text-foreground tabular-nums">{total - centralCount}</b> {t('onHand.tiles.site')}</span>
          </p>
        </div>
      )}
      {state === 'loading' && <div className="rounded-lg border border-border bg-card"><ListState variant="loading" rows={6} /></div>}
      {state === 'error' && (
        <ListState
          variant="error"
          title={t(tooMany ? 'onHand.states.tooManyTitle' : 'states.errorTitle')}
          sub={t(tooMany ? 'errors.STK_TOO_MANY' : 'states.errorSub')}
          retryLabel={t('actions.retry')}
          onRetry={() => { void onHand.refetch(); void warehouses.refetch(); void mine.refetch(); void below.refetch(); }}
        />
      )}
      {state === 'empty' && (
        <ListState
          variant="empty"
          icon="folder"
          title={t(committedSearch || warehouseId || belowOnly || tag ? 'onHand.states.noMatch' : 'empty.noStock')}
          sub={t(committedSearch || warehouseId || belowOnly || tag ? 'onHand.states.noMatchSub' : 'onHand.states.emptySub')}
        />
      )}
      {state === undefined && (
        <div className="relative order-1 md:order-2"><DataTable<StockOnHandRow>
          rows={pageRows}
          total={total}
          pagination={{ page, pageSize, onPageChange: (p) => setFilter('page', p <= 1 ? '' : String(p)) }}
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
              <Link to={`/stock/ledger?item=${r.itemId}`} className="block min-h-11 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap record-id font-semibold text-foreground hover:underline">{r.itemCode}</Link>
              <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-sm text-muted-foreground">{r.itemName}</span>
              <StockItemTag name={r.tagName} />
            </div>
          )}
          mobileCardDetails={(r) => (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 text-control">
              <dt className="text-muted-foreground">{t('onHand.columns.warehouse')}</dt>
              <dd className="min-w-0">
                {r.warehouseName}{sharedNames.has(r.warehouseName) && <span className="record-id"> · {r.warehouseCode}</span>}{r.warehouseKind === 'vendor' && <span className="text-muted-foreground"> · {r.vendorName ? t('onHand.atVendorNamed', { name: r.vendorName }) : t('onHand.atVendor')}</span>}
              </dd>
              <dt className="text-muted-foreground">{t('onHand.columns.quantity')}</dt>
              <dd className="tabular-nums font-semibold">
                {formatQuantity(r.qtyOnHand, loc)} <span className="font-normal text-muted-foreground">{stockUnitCode(r.unitCode, t)}</span>
              </dd>
              {rsvOn && (
                <>
                  <dt className="text-muted-foreground">{t('reservations.free')}</dt>
                  <dd className="min-w-0"><FreeFigure figures={figureOf.get(`${r.itemId}:${r.warehouseId}`)} unitCode={r.unitCode} /></dd>
                  <dt className="text-muted-foreground">{t('reservations.reserved')}</dt>
                  <dd className="min-w-0 [&>div]:items-start [&>div]:text-left"><ReservedFigure figures={figureOf.get(`${r.itemId}:${r.warehouseId}`)} unitCode={r.unitCode} /></dd>
                </>
              )}
              {showCost && (
                <>
                  {/* Average cost is blank for a zero balance (the read computes it only above zero): the
                      shared empty marker says "not known", never a fabricated 0. */}
                  <dt className="text-muted-foreground">{t('onHand.columns.avgCost')}</dt>
                  <dd className="tabular-nums">{formatStockValue(r.avgCost, currency, loc) || <span className="text-muted-foreground">—</span>}</dd>
                  <dt className="text-muted-foreground">{t('onHand.columns.value')}</dt>
                  <dd className="tabular-nums">{formatStockValue(r.valueOnHand, currency, loc) || <span className="text-muted-foreground">—</span>}</dd>
                </>
              )}
              {rsvOn && mayReserveAt(r) && <dd className="col-span-2 pt-1"><ReserveAction onReserve={() => setReserving(r)} /></dd>}
            </dl>
          )}
        />{overflowing && <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-r from-transparent to-card" />}</div>
      )}
      </div>
      {reserving && (
        <ReservationForm itemId={reserving.itemId} itemLabel={`${reserving.itemCode} - ${reserving.itemName}`} warehouseId={reserving.warehouseId}
          warehouseLabel={reserving.warehouseName}
          freeQty={figureOf.get(`${reserving.itemId}:${reserving.warehouseId}`)?.freeQty} unitCode={reserving.unitCode} onClose={() => setReserving(null)} />
      )}
    </ListPage>
  );
};

export default StockOnHand;

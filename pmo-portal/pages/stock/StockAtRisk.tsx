import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import { WithheldPrice } from '@/src/components/blocks/figures';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import React, { useDeferredValue, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { ListPage } from '@/src/components/templates/ListPage';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportButton } from '@/src/components/export';
import { StockTabs } from '@/src/components/stock/StockTabs';
import { useStockAtRisk } from '@/src/hooks/useStock';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { formatBandMoney } from '@/src/lib/format';
import { formatStockValue, sumDecimal } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import type { StockAtRiskRow } from '@/src/lib/db/stockReports';
import { ListFilterChips } from '@/pages/lists/ListFilterChips';

import { useColumnVisibility, type Column } from '@/src/components/templates/table';
/** True only for a figure that actually carries value; decimal strings, no negatives in this report. */
const isNonZero = (v: string | undefined) => v !== undefined && /[1-9]/.test(v);

/** The stores the report covers, by kind — the same words the list and the report share. */
const KINDS = ['central', 'site', 'yard', 'staging'] as const;

/**
 * #2694: stock value held per location against the cover recorded on it (docs/specs/stock-at-risk.spec.md).
 * The server sends money keys only to a caller who may see stock cost, so the money columns follow the DATA,
 * never the role (the StockOnHand rule). Rows arrive sorted by at-risk figure, so the exposed locations lead.
 *
 * List block (#3278): search, chips (kind, project, exposed), sort on every column, group by project or
 * kind, the column chooser, the export, and a summary strip whose at-risk figure applies the exposed chip.
 */
const StockAtRisk: React.FC = () => {
  const { t } = useTranslation('stock');
  const maySeePrices = useMaySeePrices();
  const currency = useOrgCurrency();
  const loc = getNumberLocale();
  const atRisk = useStockAtRisk();
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const { values, setFilters } = useUrlFilters(['kind', 'project', 'exposed']);
  const [group, setGroup] = useState<'none' | 'project' | 'kind'>('none');

  const all = useMemo(() => atRisk.data ?? [], [atRisk.data]);
  const showCost = maySeePrices && all.some((r) => r.stockValue !== undefined);
  const showGuardCover = !showCost && all.some((r) => r.uncovered !== undefined);

  const rows = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return all
      .filter((r) => !values.kind || r.warehouseKind === values.kind)
      .filter((r) => !values.project || (r.projectName ?? '') === values.project)
      .filter((r) => values.exposed !== '1' || isNonZero(r.atRisk))
      .filter((r) => !q || `${r.warehouseCode} ${r.warehouseName} ${r.projectName ?? ''}`.toLowerCase().includes(q));
  }, [all, values.kind, values.project, values.exposed, deferredSearch]);

  const totalAtRisk = showCost ? sumDecimal(rows.flatMap((r) => (r.atRisk === undefined ? [] : [r.atRisk]))) : null;
  const totalHeld = showCost ? sumDecimal(rows.flatMap((r) => (r.stockValue === undefined ? [] : [r.stockValue]))) : null;
  const exposedCount = rows.filter((r) => r.coverValue != null && isNonZero(r.atRisk)).length;
  const noCoverCount = showCost ? rows.filter((r) => r.coverValue == null).length : 0;
  const hasRecordedCover = showCost && rows.some((r) => r.coverValue != null);

  const columns: Column<StockAtRiskRow>[] = useMemo(() => {
    const cols: Column<StockAtRiskRow>[] = [
      {
        key: 'location', header: t('atRisk.columns.location'), rowHeader: true, stickyLeft: true,
        cell: (r) => (
          <div className="min-w-0">
            <span className="block truncate font-semibold text-foreground">{r.warehouseName}</span>
            <span className="block truncate record-id text-sm text-muted-foreground">{r.warehouseCode}</span>
          </div>
        ),
        exportValue: (r) => r.warehouseCode,
      },
      { key: 'kind', header: t('atRisk.columns.kind'), cell: (r) => <span className="text-sm">{t(`setup.kinds.${r.warehouseKind}`)}</span>, exportValue: (r) => t(`setup.kinds.${r.warehouseKind}`) },
      { key: 'project', header: t('atRisk.columns.project'), cell: (r) => (r.projectName ? <span className="block truncate text-sm">{r.projectName}</span> : <span className="text-muted-foreground">—</span>), exportValue: (r) => r.projectName ?? '' },
    ];
    if (showGuardCover) {
      cols.push({
        key: 'guardCover', header: t('atRisk.columns.guardCover'),
        cell: (r) => (r.uncovered ? <span className="font-semibold text-foreground">{t('atRisk.noGuardCover')}</span> : <span className="text-muted-foreground">{t('atRisk.guardCovered')}</span>),
        exportValue: (r) => (r.uncovered ? t('atRisk.noGuardCover') : t('atRisk.guardCovered')),
      });
    }
    if (showCost) {
      cols.push(
        { key: 'stockValue', header: t('atRisk.columns.stockValue'), align: 'num', cell: (r) => <span className="tabular-nums">{formatStockValue(r.stockValue, currency, loc)}</span>, exportValue: (r) => r.stockValue ?? '' },
        {
          key: 'cover', header: t('atRisk.columns.cover'), align: 'num',
          cell: (r) => (r.coverValue == null
            ? <span className="text-muted-foreground">{t('atRisk.notRecorded')}</span>
            : <span className="tabular-nums">{formatStockValue(r.coverValue, currency, loc)}</span>),
          exportValue: (r) => r.coverValue ?? '',
        },
        {
          key: 'atRisk', header: t('atRisk.columns.atRisk'), align: 'num',
          cell: (r) => (r.coverValue == null ? <span className="text-muted-foreground">—</span> : isNonZero(r.atRisk)
            ? <span className="tabular-nums font-semibold text-foreground">{formatStockValue(r.atRisk, currency, loc)}</span>
            : <span className="tabular-nums text-muted-foreground">{formatStockValue(r.atRisk, currency, loc) || '—'}</span>),
          exportValue: (r) => r.atRisk ?? '',
        },
      );
    }
    return cols;
  }, [t, loc, currency, showCost, showGuardCover]);

  const columnVisibility = useColumnVisibility('stock-at-risk', columns);
  const retry = lookupRecovery(atRisk);
  const state: 'loading' | 'empty' | 'error' | undefined =
    retry.visible ? 'error' : atRisk.isPending ? 'loading' : rows.length === 0 ? 'empty' : undefined;
  const unknown = state === 'loading' || state === 'error';
  const filtered = Boolean(values.kind || values.project || values.exposed || search.trim());

  const filterDefs = [
    { key: 'kind', label: t('atRisk.columns.kind'), kind: 'select' as const, options: KINDS.map((k) => ({ value: k, label: t(`setup.kinds.${k}`) })) },
    { key: 'project', label: t('atRisk.columns.project'), kind: 'select' as const, options: [...new Set(all.map((r) => r.projectName).filter((n): n is string => Boolean(n)))].sort().map((n) => ({ value: n, label: n })) },
    { key: 'exposed', label: t('atRisk.columns.atRisk'), kind: 'select' as const, options: [{ value: '1', label: t('atRisk.columns.atRisk') }] },
  ];

  return (
    <ListPage sectionNavigation={<StockTabs />}
      title={t('atRisk.title')}
      help={unknown ? undefined : <>{t(showCost || showGuardCover ? 'atRisk.scope' : 'atRisk.scopeNoCost')}{noCoverCount > 0 && <> {t('atRisk.noCoverRiskBasis')}</>}</>}
      count={state === undefined ? rows.length : undefined}
      countLine={state === undefined ? t('atRisk.count', { count: rows.length }) : undefined}
      viewsConfig={{
        options: [
          { value: 'all', label: t('stock:block.all', 'All') },
          { value: 'exposed', label: t('stock:block.exposed', 'Exposed only') },
        ],
        value: values.exposed === '1' ? 'exposed' : 'all',
        onChange: (next) => setFilters({ exposed: next === 'exposed' ? '1' : '' }),
        ariaLabel: t('stock:block.views', 'Views'),
      }}
      searchConfig={{
        value: search, onChange: setSearch,
        placeholder: t('atRisk.columns.location'),
        ariaLabel: t('atRisk.columns.location'),
        module: unknown ? undefined : 'stock', searchSurface: unknown ? undefined : 'stock-at-risk', resultCount: unknown ? undefined : rows.length,
      }}
      filterBuilder={<ListFilterChips defs={filterDefs} values={values} onChange={(next) => setFilters(next)} testId="stock-at-risk-filters" />}
      groupConfig={{
        label: t('stock:block.groupBy', 'Group by'),
        options: [
          { value: 'none', label: t('stock:block.groupNone', 'No grouping') },
          { value: 'project', label: t('atRisk.columns.project') },
          { value: 'kind', label: t('atRisk.columns.kind') },
        ],
        value: group,
        onChange: (next) => setGroup(next as typeof group),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      exportImport={{
        content: (
          <ExportButton rows={rows} columns={columns} entity={t('atRisk.title')} />
        ),
      }}
      summary={state === undefined && showCost ? {
        exceptions: [
          {
            key: 'atRisk', iconName: 'alert' as const, iconTone: 'danger' as const, label: totalAtRisk === totalHeld ? `${t('atRisk.summary.atRisk')} · ${t('atRisk.summary.held')}` : t('atRisk.summary.atRisk'), value: formatBandMoney(totalAtRisk, currency), exactValue: formatStockValue(totalAtRisk, currency, loc),
            active: values.exposed === '1',
            onClick: () => setFilters({ exposed: values.exposed === '1' ? '' : '1' }),
            ariaLabel: t('stock:block.exposed', 'Exposed only'),
          },
          ...(totalAtRisk === totalHeld ? [] : [{ key: 'held', iconName: 'dollar' as const, iconTone: 'info' as const, label: t('atRisk.summary.held'), value: formatBandMoney(totalHeld, currency), exactValue: formatStockValue(totalHeld, currency, loc) }]),
        ],
      } : undefined}
      showing={unknown ? undefined : { shown: rows.length, total: all.length }}
    >
      {!maySeePrices && state === undefined && <p><WithheldPrice /></p>}
      {state === undefined && (
        /* The two data findings that sit under the figures: how many locations are above cover, and
           how many the list holds. They read the data, they are not list controls. */
        <p className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
          {hasRecordedCover && <span className="tabular-nums">
            {exposedCount === 1 ? t('atRisk.summary.exposedOne') : t('atRisk.summary.exposed', { count: exposedCount })}
          </span>}
          {noCoverCount > 0 && <span className="tabular-nums">{t('atRisk.summary.noCover', { count: noCoverCount })}</span>}
          <span className="tabular-nums">
            {rows.length === 1 ? t('atRisk.countOne') : t('atRisk.count', { count: rows.length })}
          </span>
        </p>
      )}
      {state === 'loading' && <ListState variant="loading" rows={4} framed />}
      {state === 'error' && (
        <ListState
          variant="error"
          title={t('states.errorTitle')}
          sub={t('states.errorSub')}
          retryLabel={t('actions.retry')}
          retrying={retry.retrying} onRetry={retry.button.onClick}
        />
      )}
      {state === 'empty' && (
        <ListState variant="empty" icon="folder"
          title={t(filtered ? 'onHand.states.noMatch' : 'atRisk.states.emptyTitle')}
          sub={t(filtered ? 'onHand.states.noMatchSub' : 'atRisk.states.emptySub')} />
      )}
      {state === undefined && (
        <DataTable<StockAtRiskRow>
          rows={rows}
          columns={columns}
          hiddenColumns={columnVisibility.hiddenColumns}
          rowKey={(r) => r.warehouseId}
          tableId="stock-at-risk"
          accessibleName={t('atRisk.title')}
          groupBy={group === 'none' ? undefined : (r) => (group === 'project' ? r.projectName ?? t('stock:block.noProject', 'No project') : t(`setup.kinds.${r.warehouseKind}`))}
          groupHeaderSpan
          mobileCardTitle={(r) => (
            <div className="min-w-0">
              <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap py-0.5 font-semibold text-foreground">{r.warehouseName}</span>
              <span className="block min-w-0 overflow-hidden text-ellipsis whitespace-nowrap record-id text-label text-muted-foreground">{r.warehouseCode}</span>
            </div>
          )}
          mobileCardDetails={(r) => (
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-control">
              <div className="min-w-0"><dt className="text-label text-muted-foreground">{t('atRisk.columns.kind')}</dt>
              <dd>{t(`setup.kinds.${r.warehouseKind}`)}</dd></div>
              <div className="min-w-0"><dt className="text-label text-muted-foreground">{t('atRisk.columns.project')}</dt>
              <dd className="min-w-0">{r.projectName ?? <span className="text-muted-foreground">—</span>}</dd></div>
              {showGuardCover && r.uncovered !== undefined && (
                <>
                  <div className="min-w-0"><dt className="text-label text-muted-foreground">{t('atRisk.columns.guardCover')}</dt>
                  <dd className={r.uncovered ? 'font-semibold text-foreground' : 'text-muted-foreground'}>
                    {r.uncovered ? t('atRisk.noGuardCover') : t('atRisk.guardCovered')}
                  </dd></div>
                </>
              )}
              {showCost && (
                <>
                  <div className="min-w-0"><dt className="text-label text-muted-foreground">{t('atRisk.columns.stockValue')}</dt>
                  <dd className="tabular-nums">{formatStockValue(r.stockValue, currency, loc)}</dd></div>
                  <div className="min-w-0"><dt className="text-label text-muted-foreground">{t('atRisk.columns.cover')}</dt>
                  <dd className="tabular-nums">{r.coverValue == null ? <span className="text-muted-foreground">{t('atRisk.notRecorded')}</span> : formatStockValue(r.coverValue, currency, loc)}</dd></div>
                  <div className="min-w-0"><dt className="text-label text-muted-foreground">{t('atRisk.columns.atRisk')}</dt>
                  <dd className={isNonZero(r.atRisk) ? 'tabular-nums font-semibold' : 'tabular-nums text-muted-foreground'}>{r.coverValue == null ? '—' : formatStockValue(r.atRisk, currency, loc) || '—'}</dd></div>
                </>
              )}
            </dl>
          )}
        />
      )}
    </ListPage>
  );
};

export default StockAtRisk;

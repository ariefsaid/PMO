import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useUrlFilters } from '@/src/components/ui/useUrlFilters';
import { useUrlSearchInput } from '@/src/hooks/useListWorkingSet';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { ImportButton } from '@/src/components/import';
import { makeStockItemImportDescriptor } from '@/src/lib/import';
import { repositories } from '@/src/lib/repositories';
import { stockUnitName } from '@/src/lib/i18n/stockUnitLabel';
import { useStockItemsPage, useStockMasterMutations, useStockMaterialCategories, useStockOnHand, useStockUnits } from '@/src/hooks/useStock';
import { useStockTags } from '@/src/hooks/useStockSiteWork';
import { formatQuantity, sumDecimal } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { useRefusalText } from '@/src/lib/refusals';
import { StockTabs } from '@/src/components/stock/StockTabs';
import { ListFilterChips, type ListFilterDef } from '@/pages/lists/ListFilterChips';
import { isOwnershipCacheSynced, routeDomainWrite, subscribeOwnershipCache } from '@/src/lib/adapterSeam/ownershipCache';
import MaterialForm from './MaterialForm';
import type { StockItemPageRow } from '@/src/lib/db/stockMaster';

import {
  DataTable,
  cycleSort,
  useColumnVisibility,
  type Column,
  type RowMenuItem,
  type SortState,
} from '@/src/components/templates/table';
const PAGE_SIZE = 50;
type QualityView = 'all' | 'qc';
/** DataTable sort key → the server's order column (#3278: sort is part of the block). */
const SERVER_SORT: Record<string, 'code' | 'name' | 'lead_time_days'> = {
  code: 'code', identity: 'name', lead: 'lead_time_days',
};

/**
 * Stock › Materials (#3275): the material master list, on the assembled list block (#3278).
 *
 * Header: title + count, Export & import (the item import), New item. Toolbar: search by code or
 * name, the All / Quality-check view pills, Category and Archived filters, Columns, and
 * "Showing n of N". Body: the table with sortable columns, the row menu (Edit / Archive / Restore)
 * and the server pager underneath.
 *
 * Stated exceptions: units carry no conversions, the
 * category is read-only to clients, and export waits for a server-side exporter.
 */
const Materials: React.FC = () => {
  const { t } = useTranslation('stock');
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const { currentUser } = useAuth();
  const ctx = { record: { viewOnly: realRole !== effectiveRole } };
  const refusal = useRefusalText();
  const { toast } = useToast();

  const { values: filters, setFilters } = useUrlFilters(['q', 'page', 'archived', 'category', 'qc', 'heat', 'group']);
  const page = Math.max(1, Number(filters.page) || 1);
  const includeArchived = filters.archived === 'true';
  const categoryId = filters.category;
  const view: QualityView = filters.qc === 'qc' ? 'qc' : 'all';
  const needsHeatNumber = filters.heat === 'true';
  type GroupMode = 'none' | 'category' | 'unit' | 'quality';
  const groupMode: GroupMode = filters.group === 'category' || filters.group === 'unit' || filters.group === 'quality' ? filters.group : 'none';
  const [search, setSearch] = useUrlSearchInput(filters.q, (q) => setFilters({ q, page: '' }, { replace: true }));
  const [sort, setSort] = useState<SortState | undefined>(undefined);
  const sortKey = sort ? SERVER_SORT[sort.key] : undefined;

  const items = useStockItemsPage({
    search: filters.q, categoryId: categoryId || undefined, needsQualityCheck: view === 'qc', needsHeatNumber,
    includeArchived, sortKey, sortDir: sort?.dir, page, pageSize: PAGE_SIZE,
  });
  const units = useStockUnits(true);
  const ownership = useSyncExternalStore(subscribeOwnershipCache, () => isOwnershipCacheSynced() ? routeDomainWrite('inventory') : 'unknown');
  const tagsEnabled = ownership === 'pmo';
  const tags = useStockTags(true, tagsEnabled);
  const tagsReady = !tagsEnabled || tags.isSuccess;
  const categories = useStockMaterialCategories();
  const onHand = useStockOnHand({ includeZero: true });
  const m = useStockMasterMutations();

  const [form, setForm] = useState<{ item: StockItemPageRow | null } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<StockItemPageRow | null>(null);

  const canCreate = may('create', 'stockItem', ctx);
  const canEdit = may('edit', 'stockItem', ctx);
  const canArchive = may('archive', 'stockItem', ctx);

  const unitName = useMemo(() => new Map((units.data ?? []).map((u) => [u.id, stockUnitName(u, t)])), [units.data, t]);
  const categoryName = useMemo(() => new Map((categories.data ?? []).map((c) => [c.id, c.name])), [categories.data]);
  const tagName = useMemo(() => new Map((tags.data ?? []).map((tag) => [tag.id, tag.name])), [tags.data]);
  const onHandByItem = useMemo(() => {
    const quantities = new Map<string, string[]>();
    for (const row of onHand.data ?? []) {
      const values = quantities.get(row.itemId);
      if (values) values.push(row.qtyOnHand);
      else quantities.set(row.itemId, [row.qtyOnHand]);
    }
    return new Map([...quantities].map(([itemId, values]) => [itemId, sumDecimal(values)]));
  }, [onHand.data]);

  const filterDefs = useMemo<ListFilterDef[]>(() => [
    { key: 'category', label: t('materialList.filters.category', 'Category'), kind: 'select', options: (categories.data ?? []).map((c) => ({ value: c.id, label: c.name })) },
    { key: 'heat', label: t('materialList.filters.heatNumber', 'Needs heat number'), kind: 'select', options: [{ value: 'true', label: t('materialList.heatRequired', 'Required') }] },
    { key: 'archived', label: t('setup.showArchived'), kind: 'select', options: [{ value: 'true', label: t('materialList.filters.archivedRows', 'Show archived rows') }] },
  ], [categories.data, t]);

  const rows = items.data?.rows ?? [];
  const total = items.data?.total ?? 0;
  const filtered = Boolean(filters.q.trim() || categoryId || view === 'qc' || needsHeatNumber || includeArchived);
  const state: 'loading' | 'empty' | 'error' | undefined = items.isPending || (tagsEnabled && tags.isPending)
    ? 'loading'
    : items.isError || !items.data || (tagsEnabled && tags.isError)
      ? 'error'
      : total === 0 && !filtered
        ? 'empty'
        : undefined;

  // A narrowed filter or a restored last page can leave the page past the end; correct it down.
  React.useEffect(() => {
    if (!items.data || rows.length > 0 || total === 0 || page <= 1) return;
    setFilters({ page: '' }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.data, rows.length, total, page]);

  const itemImport = useMemo(
    () => makeStockItemImportDescriptor((units.data ?? []).map((u) => ({ id: u.id, code: u.code })), async () => (await repositories.stock.master.listItems(true)).map((i) => i.code), t),
    [units.data, t],
  );

  const archivedPill = (r: { archived_at: string | null }) =>
    r.archived_at ? <StatusPill variant="neutral">{t('setup.archivedBadge')}</StatusPill> : null;

  const columns: Column<StockItemPageRow>[] = useMemo(() => [
    {
      key: 'code', header: t('setup.columns.code'), label: t('setup.columns.code'), kind: 'primary', rowHeader: true, sortKey: 'code',
      cell: (r) => (
        <div className={`min-w-0 ${r.archived_at ? 'opacity-60' : ''}`}>
          <span className="block truncate record-id font-semibold text-foreground">{r.code}</span>
          <span className="block truncate text-sm text-muted-foreground">{r.name}</span>
        </div>
      ),
      exportValue: (r) => r.code,
    },
    { key: 'unit', header: t('setup.columns.unit'), label: t('setup.columns.unit'), cell: (r) => <span>{unitName.get(r.unit_id) ?? ''}</span> },
    { key: 'category', header: t('materialList.columns.category', 'Category'), label: t('materialList.columns.category', 'Category'), cell: (r) => (r.material_category_id ? <span>{categoryName.get(r.material_category_id) ?? '–'}</span> : <span className="text-muted-foreground">–</span>) },
    { key: 'quality', header: t('materialList.columns.qualityCheck', 'Quality check'), label: t('materialList.columns.qualityCheck', 'Quality check'), cell: (r) => (r.needs_quality_check ? <StatusPill variant="warn">{t('materialList.qcRequired', 'On receipt')}</StatusPill> : <span className="text-sm text-muted-foreground">{t('materialList.qcNone', 'Not needed')}</span>) },
    {
      key: 'heat', header: t('materialList.columns.heatNumber', 'Heat number'), label: t('materialList.columns.heatNumber', 'Heat number'),
      cell: (r) => (r.needs_heat_number ? <StatusPill variant="warn">{t('materialList.heatRequired', 'Required')}</StatusPill> : <span className="text-sm text-muted-foreground">{t('materialList.heatNone', 'Not needed')}</span>),
      exportValue: (r) => (r.needs_heat_number ? 'yes' : 'no'),
    },
    ...(tagsEnabled && tags.data && tags.data.length > 0 ? [{ key: 'tag', header: t('setup.form.item.tag'), label: t('setup.form.item.tag'), cell: (r: StockItemPageRow) => <span>{tagName.get(r.tag_id ?? '') ?? '–'}</span> } as Column<StockItemPageRow>] : []),
    { key: 'onHand', header: t('setup.columns.onHand', 'On hand'), label: t('setup.columns.onHand', 'On hand'), align: 'num', cell: (r) => <span className="tabular-nums">{formatQuantity(onHandByItem.get(r.id) ?? '0', getNumberLocale())}</span>, exportValue: (r) => onHandByItem.get(r.id) ?? '0' },
    { key: 'lead', header: t('setup.columns.leadTime'), label: t('setup.columns.leadTime'), align: 'num', sortKey: 'lead_time_days', cell: (r) => <span className="tabular-nums">{r.lead_time_days === null ? '–' : `${r.lead_time_days} ${t('setup.leadTimeDays')}`}</span> },
    { key: 'description', header: t('setup.columns.description'), label: t('setup.columns.description'), colClassName: 'hidden xl:table-cell', cell: (r) => <span className="line-clamp-1 text-sm text-muted-foreground">{r.description ?? ''}</span> },
    { key: 'status', header: t('setup.columns.status'), label: t('setup.columns.status'), cell: (r) => archivedPill(r) ?? <span className="text-sm text-muted-foreground">{t('setup.active')}</span> },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- archivedPill reads only `t`, already in this list
  ], [t, unitName, categoryName, tagName, tagsEnabled, tags.data, onHandByItem]);

  const columnVisibility = useColumnVisibility('stock-materials', columns, currentUser?.id);
  const groupByFn = useMemo<((r: StockItemPageRow) => string) | undefined>(() => {
    if (groupMode === 'category') return (r) => (r.material_category_id ? categoryName.get(r.material_category_id) ?? t('materialList.group.noCategory', 'No category') : t('materialList.group.noCategory', 'No category'));
    if (groupMode === 'unit') return (r) => unitName.get(r.unit_id) ?? '';
    if (groupMode === 'quality') return (r) => (r.needs_quality_check ? t('materialList.qcRequired', 'On receipt') : t('materialList.qcNone', 'Not needed'));
    return undefined;
  }, [groupMode, categoryName, unitName, t]);

  const rowMenu = (r: StockItemPageRow): RowMenuItem[] => {
    const out: RowMenuItem[] = [];
    if (canEdit && !r.archived_at) out.push({ label: t('setup.actions.edit'), onClick: () => setForm({ item: r }) });
    if (canArchive) out.push({ label: r.archived_at ? t('setup.actions.restore') : t('setup.actions.archive'), onClick: () => (r.archived_at ? void setArchived(r, false) : setArchiveTarget(r)) });
    return out;
  };

  async function setArchived(r: StockItemPageRow, archived: boolean) {
    try {
      await m.archive.mutateAsync({ table: 'stock_items', id: r.id, archived });
      toast(archived ? t('setup.toast.archived') : t('setup.toast.restored'), undefined, 'success');
      setArchiveTarget(null);
    } catch (err) {
      const copy = refusal(err, { context: { operation: 'archive', suppressCapture: true } });
      toast(copy.headline, copy.detail, 'warning');
      setArchiveTarget(null);
    }
  }

  const clearAll = () => setFilters({ q: '', category: '', qc: '', archived: '', page: '' }, { replace: true });

  return (
    <ListPage
      title={t('materialList.title', 'Materials')}
      count={items.data ? total : undefined}
      primaryAction={canCreate && tagsReady && (
        <Button variant="primary" onClick={() => setForm({ item: null })}><Icon name="plus" />{t('setup.actions.newItem')}</Button>
      )}
      exportImport={canCreate ? {
        label: t('materialList.importItems', 'Import items'),
        icon: 'upload',
        content: <ImportButton entity="stockItem" descriptor={itemImport} onImported={() => void items.refetch()} />,
      } : undefined}
      searchConfig={{
        value: search,
        onChange: setSearch,
        placeholder: t('materialList.search.placeholder', 'Search by code or name…'),
        ariaLabel: t('materialList.search.label', 'Search materials'),
        searchSurface: 'stock-materials',
        module: 'stock',
        resultCount: total,
      }}
      viewsConfig={{
        options: [
          { value: 'all', label: t('materialList.filters.all', 'All items') },
          { value: 'qc', label: t('materialList.filters.qc', 'Quality check') },
        ],
        value: view,
        onChange: (next) => setFilters({ qc: next === 'qc' ? 'qc' : '', page: '' }, { replace: true }),
        ariaLabel: t('materialList.filters.quality', 'Quality check'),
        semantics: 'toggle',
      }}
      filterBuilder={(
        <ListFilterChips
          defs={filterDefs}
          values={{ category: categoryId, heat: needsHeatNumber ? 'true' : '', archived: includeArchived ? 'true' : '' }}
          onChange={(next) => setFilters({ category: next.category ?? '', heat: next.heat ?? '', archived: next.archived ?? '', page: '' }, { replace: true })}
          testId="stock-materials-filters"
        />
      )}
      groupConfig={{
        label: t('materialList.group.label', 'Group by'),
        value: groupMode,
        onChange: (next) => setFilters({ group: next === 'none' ? '' : next }, { replace: true }),
        options: [
          { value: 'none', label: t('materialList.group.none', 'Group: None') },
          { value: 'category', label: t('materialList.group.category', 'Group: Category') },
          { value: 'unit', label: t('materialList.group.unit', 'Group: Unit') },
          { value: 'quality', label: t('materialList.group.quality', 'Group: Quality check') },
        ],
      }}
      columnsConfig={columnVisibility.columnsConfig}
      showing={{ shown: rows.length, total }}
    >
      <StockTabs />
      {state === 'loading' && <div className="rounded-lg border border-border bg-card"><ListState variant="loading" shape="table" rows={6} /></div>}
      {state === 'error' && (
        <ListState variant="error" title={t('materialList.states.errorTitle', "Couldn't load the materials")} sub={t('setup.states.errorSub')} retryLabel={t('setup.actions.retry')} onRetry={() => void items.refetch()} />
      )}
      {state === 'empty' && (
        <ListState
          variant="empty"
          icon="folder"
          title={t('setup.states.emptyItems.title')}
          sub={t('setup.states.emptyItems.sub')}
          action={canCreate ? { label: t('setup.states.emptyItems.action'), onClick: () => setForm({ item: null }) } : undefined}
        />
      )}
      {state === undefined && (
        <>
          <DataTable<StockItemPageRow>
            rows={rows}
            columns={columns}
            hiddenColumns={columnVisibility.hiddenColumns}
            sort={sort}
            onSort={(key) => setSort((current) => cycleSort(current, key))}
            rowKey={(r) => r.id}
            groupBy={groupByFn}
            rowMenu={canEdit || canArchive ? rowMenu : undefined}
            tableId="stock-materials"
            accessibleName={t('materialList.title', 'Materials')}
            state={rows.length === 0 ? 'empty' : undefined}
            emptyTitle={t('materialList.table.emptyTitle', 'No materials match your filters')}
            emptyActionVariant="outline"
            emptyAction={{ label: t('materialList.table.clear', 'Clear filters'), onClick: clearAll }}
          />
          {total > 0 && (
            <nav aria-label={t('materialList.pager.label', 'Pages')} className="mt-3 flex items-center justify-between gap-3 text-control tabular-nums">
              <span>
                {t('materialList.pager.range', '{{from}}–{{to}} of {{total}}', {
                  from: (page - 1) * PAGE_SIZE + 1,
                  to: Math.min(page * PAGE_SIZE, total),
                  total,
                })}
              </span>
              <span className="flex gap-2">
                <Button variant="outline" size="sm" disabled={page <= 1 || items.isFetching} onClick={() => setFilters({ page: String(page - 1) }, { replace: true })}>
                  {t('materialList.pager.previous', 'Previous')}
                </Button>
                <Button variant="outline" size="sm" disabled={page * PAGE_SIZE >= total || items.isFetching} onClick={() => setFilters({ page: String(page + 1) }, { replace: true })}>
                  {t('materialList.pager.next', 'Next')}
                </Button>
              </span>
            </nav>
          )}
        </>
      )}

      {form && (
        <MaterialForm
          item={form.item}
          tagsEnabled={tagsEnabled}
          onClose={() => setForm(null)}
          onDone={(isEdit) => {
            toast(isEdit ? t('setup.toast.updated') : t('setup.toast.created'), undefined, 'success');
            setForm(null);
          }}
        />
      )}

      {archiveTarget && (
        <ConfirmDialog
          open
          tone="default"
          title={t('setup.confirm.archiveTitle')}
          description={t('setup.confirm.archiveDescription')}
          confirmLabel={t('setup.confirm.archiveConfirm')}
          loading={m.archive.isPending}
          onConfirm={() => void setArchived(archiveTarget, true)}
          onCancel={() => setArchiveTarget(null)}
        />
      )}
    </ListPage>
  );
};

export default Materials;

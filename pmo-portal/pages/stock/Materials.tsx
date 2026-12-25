import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { RecordNameCell } from '@/src/components/blocks/RecordNameCell';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { useUrlSearchInput } from '@/src/hooks/useListWorkingSet';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { ImportButton } from '@/src/components/import';
import { makeStockItemImportDescriptor } from '@/src/lib/import';
import { repositories } from '@/src/lib/repositories';
import { stockUnitName } from '@/src/lib/i18n/stockUnitLabel';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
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
import { usePageSize } from '@/src/hooks/usePageSize';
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
  const [pageSize, setPageSize] = usePageSize(PAGE_SIZE);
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
    includeArchived, sortKey, sortDir: sort?.dir, page, pageSize,
  });
  const units = useStockUnits(true);
  const ownership = useSyncExternalStore(subscribeOwnershipCache, () => isOwnershipCacheSynced() ? routeDomainWrite('inventory') : 'unknown');
  const tagsEnabled = ownership === 'pmo';
  const tags = useStockTags(true, tagsEnabled);
  const tagsReady = !tagsEnabled || tags.isSuccess;
  const categories = useStockMaterialCategories();
  const onHand = useStockOnHand({ includeZero: true }, true, { tags: false });
  const m = useStockMasterMutations();
  const tagRetry = lookupRecovery(tags);
  const tagsDown = tagsEnabled && tagRetry.visible;
  const itemRetry = lookupRecovery(items);
  const balanceRetry = lookupRecovery(onHand);
  const missing = [
    tagsDown && t('materialList.tagsUnavailable', 'Tag labels are unavailable right now.'),
    balanceRetry.visible && t('materialList.balanceError', 'On-hand quantities could not be loaded.'),
  ].filter(Boolean).join(' ');
  const retryLookups = () => {
    if (tagsDown) tagRetry.button.onClick();
    if (balanceRetry.visible) balanceRetry.button.onClick();
  };
  const retrying = (!tagsDown || tagRetry.retrying) && (!balanceRetry.visible || balanceRetry.retrying);
  const balanceState = balanceRetry.visible ? t('materialList.balanceMissing', 'Unavailable')
    : onHand.isPending ? t('materialList.balanceLoading', 'Loading…') : undefined;

  const [form, setForm] = useState<{ item: StockItemPageRow | null; initialName?: string; requestId?: string } | null>(null);
  // #3564: a maintainer who opens a missing-material request lands here with the requested name; the New item form opens holding it. Nothing is created until they save.
  const [params, setParams] = useSearchParams();
  const requestedName = params.get('newItem');
  const requestId = params.get('request') ?? undefined;
  const [archiveTarget, setArchiveTarget] = useState<StockItemPageRow | null>(null);

  const canCreate = may('create', 'stockItem', ctx);
  useEffect(() => {
    if (!requestedName) return;
    if (canCreate) setForm({ item: null, initialName: requestedName, requestId });
    const next = new URLSearchParams(params); next.delete('newItem'); next.delete('request'); setParams(next, { replace: true });
  }, [requestedName, canCreate]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const state: 'loading' | 'empty' | 'error' | undefined = (items.isPending && !itemRetry.visible) || (items.isPlaceholderData && rows.length === 0)
    ? 'loading'
    : itemRetry.visible || !items.data
      ? 'error'
      : total === 0 && !filtered
        ? 'empty'
        : undefined;

  // A narrowed filter or a restored last page can leave the page past the end; correct it down.
  React.useEffect(() => {
    if (!items.data || items.isPlaceholderData || rows.length > 0 || total === 0 || page <= 1) return;
    setFilters({ page: '' }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.data, items.isPlaceholderData, rows.length, total, page]);

  const itemImport = useMemo(
    () => makeStockItemImportDescriptor((units.data ?? []).map((u) => ({ id: u.id, code: u.code })), async () => (await repositories.stock.master.listItems(true)).map((i) => i.code), t),
    [units.data, t],
  );

  const archivedPill = (r: { archived_at: string | null }) =>
    r.archived_at ? <StatusPill variant="neutral">{t('setup.archivedBadge')}</StatusPill> : null;

  const columns: Column<StockItemPageRow>[] = useMemo(() => [
    {
      key: 'identity', header: t('setup.columns.name'), label: t('setup.columns.name'), kind: 'primary', rowHeader: true, sortKey: 'identity',
      cell: (r) => <RecordNameCell name={r.name} code={r.code} strong className={r.archived_at ? 'opacity-60' : undefined} />,
      exportValue: (r) => r.name,
    },
    {
      key: 'code', header: t('setup.columns.code'), label: t('setup.columns.code'), sortKey: 'code', defaultHidden: true,
      cell: (r) => <span className="record-id">{r.code}</span>, exportValue: (r) => r.code,
    },
    { key: 'unit', header: t('setup.columns.unit'), label: t('setup.columns.unit'), cell: (r) => <span>{unitName.get(r.unit_id) ?? ''}</span> },
    { key: 'category', header: t('materialList.columns.category', 'Category'), label: t('materialList.columns.category', 'Category'), cell: (r) => (r.material_category_id ? <span>{categoryName.get(r.material_category_id) ?? '–'}</span> : <span className="text-muted-foreground">–</span>) },
    { key: 'quality', header: t('materialList.columns.qualityCheck', 'Quality check'), label: t('materialList.columns.qualityCheck', 'Quality check'), cell: (r) => (r.needs_quality_check ? <StatusPill variant="warn">{t('materialList.qcRequired', 'On receipt')}</StatusPill> : <span className="text-sm text-muted-foreground">{t('materialList.qcNone', 'Not needed')}</span>) },
    {
      key: 'heat', header: t('materialList.columns.heatNumber', 'Heat number'), label: t('materialList.columns.heatNumber', 'Heat number'),
      cell: (r) => (r.needs_heat_number ? <StatusPill variant="warn">{t('materialList.heatRequired', 'Required')}</StatusPill> : <span className="text-sm text-muted-foreground">{t('materialList.heatNone', 'Not needed')}</span>),
      exportValue: (r) => (r.needs_heat_number ? 'yes' : 'no'),
    },
    ...(tagsEnabled && ((tags.data && tags.data.length > 0) || tagsDown) ? [{ key: 'tag', header: t('setup.form.item.tag'), label: t('setup.form.item.tag'), cell: (r: StockItemPageRow) => <span>{!r.tag_id ? '–' : tagName.get(r.tag_id) ?? (tagsDown ? t('materialList.tagUnavailable', 'Unavailable') : '–')}</span> } as Column<StockItemPageRow>] : []),
    { key: 'onHand', header: t('setup.columns.onHand', 'On hand'), label: t('setup.columns.onHand', 'On hand'), align: 'num',
      cell: (r) => <span className="tabular-nums">{balanceState ?? formatQuantity(onHandByItem.get(r.id) ?? '0', getNumberLocale())}</span>,
      exportValue: (r) => balanceState ? '' : onHandByItem.get(r.id) ?? '0' },
    { key: 'lead', header: t('setup.columns.leadTime'), label: t('setup.columns.leadTime'), align: 'num', sortKey: 'lead_time_days', cell: (r) => <span className="tabular-nums">{r.lead_time_days === null ? '–' : `${r.lead_time_days} ${t('setup.leadTimeDays')}`}</span> },
    { key: 'description', header: t('setup.columns.description'), label: t('setup.columns.description'), colClassName: 'hidden xl:table-cell', cell: (r) => <span className="line-clamp-1 text-sm text-muted-foreground">{r.description ?? ''}</span> },
    { key: 'status', header: t('setup.columns.status'), label: t('setup.columns.status'), cell: (r) => archivedPill(r) ?? <span className="text-sm text-muted-foreground">{t('setup.active')}</span> },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- archivedPill reads only `t`, already in this list
  ], [t, unitName, categoryName, tagName, tagsEnabled, tags.data, tagsDown, onHandByItem, balanceState]);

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

  const clearAll = () => setFilters({ q: '', category: '', qc: '', heat: '', archived: '', page: '' }, { replace: true });

  return (
    <ListPage sectionNavigation={<StockTabs />}
      resultsPending={items.isPlaceholderData}
      title={t('materialList.title', 'Materials')}
      count={items.data ? total : undefined}
      countLine={items.data ? t('materialList.count', { count: total, defaultValue_one: '{{count}} material', defaultValue_other: '{{count}} materials' }) : undefined}
      // The pager block under the list (#3478): one footer, padded like every list.
      pagination={{ page, pageSize, onPageChange: (next) => setFilters({ page: String(next) }, { replace: true }), onPageSizeChange: setPageSize }}
      paginationTotal={total}
      paginationShown={rows.length}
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
        placeholder: t('materialList.search.placeholder', 'Code or name'),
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
      {state === 'loading' && <ListState variant="loading" shape="table" rows={6} framed />}
      {state === 'error' && (
        <ListState variant="error" title={t('materialList.states.errorTitle', 'The materials could not be loaded.')} sub={t('setup.states.errorSub')} retryLabel={t('setup.actions.retry')} retrying={itemRetry.retrying} onRetry={() => { itemRetry.button.onClick(); retryLookups(); }} />
      )}
      {missing && (state === 'empty' || state === undefined) && (
        <div data-testid={tagsDown ? 'stock-tags-unavailable' : undefined}>
          <ListState variant="error" quiet title={missing}
            retryLabel={t('setup.actions.retry')} retrying={retrying} onRetry={retryLookups} />
        </div>
      )}
      {state === 'empty' && (
        <ListState
          variant="empty"
          icon="folder"
          title={t('setup.states.emptyItems.title')}
          sub={t('setup.states.emptyItems.sub')}
          action={canCreate && tagsReady ? { label: t('setup.states.emptyItems.action'), onClick: () => setForm({ item: null }) } : undefined}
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
            emptyTitle={t('materialList.table.emptyTitle', 'No materials match these filters.')}
            emptyActionVariant="outline"
            emptyAction={{ label: t('materialList.table.clear', 'Clear all filters'), onClick: clearAll }}
          />
        </>
      )}

      {form && (
        <MaterialForm
          item={form.item}
          initialName={form.initialName}
          tagsEnabled={tagsEnabled}
          onClose={() => setForm(null)}
          onDone={(isEdit, createdId) => {
            const answer = form.requestId && createdId ? repositories.stock.master.answerMissingMaterial({ requestId: form.requestId, itemId: createdId }) : null;
            if (answer) answer.then(() => toast(t('setup.toast.created'), undefined, 'success'), () => toast(t('setup.toast.createdNotTold'), undefined, 'warning'));
            else toast(isEdit ? t('setup.toast.updated') : t('setup.toast.created'), undefined, 'success');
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

import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button, Checkbox, ConfirmDialog, DataTable, Icon, ListPage, ListState, SearchMini, SelectField,
  StatusPill, ViewToggle, useToast, type Column, type RowMenuItem,
} from '@/src/components/ui';
import { useUrlFilters } from '@/src/components/ui/useUrlFilters';
import { useUrlSearchInput } from '@/src/hooks/useListWorkingSet';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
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
import { isOwnershipCacheSynced, routeDomainWrite, subscribeOwnershipCache } from '@/src/lib/adapterSeam/ownershipCache';
import MaterialForm from './MaterialForm';
import type { StockItemPageRow } from '@/src/lib/db/stockMaster';

const PAGE_SIZE = 50;
type QualityFilter = 'all' | 'qc';

/**
 * Stock › Materials (#3275): the material master list — every item a request, order or stock
 * movement picks from. It was the Items tab of Stock setup; setup now keeps units and locations
 * only. Server-paged and searched by code or name, so a 1,200-item catalogue is not read whole.
 *
 * Stated gaps against the map's collection baseline (#3277 rule 3), for phase B or the stated
 * exceptions list: no saved views yet (#3280), no layout switch (a table is the only sensible
 * layout for this list), and no export button until the list block brings its one Export & import
 * menu — the columns already carry their export values, so that menu exports what is shown.
 */
const Materials: React.FC = () => {
  const { t } = useTranslation('stock');
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const ctx = { record: { viewOnly: realRole !== effectiveRole } };
  const refusal = useRefusalText();
  const { toast } = useToast();

  const { values: filters, setFilters } = useUrlFilters(['q', 'page', 'archived', 'category', 'qc', 'heat']);
  const page = Math.max(1, Number(filters.page) || 1);
  const includeArchived = filters.archived === 'true';
  const categoryId = filters.category;
  const quality: QualityFilter = filters.qc === 'qc' ? 'qc' : 'all';
  const needsHeatNumber = filters.heat === 'true';
  const [search, setSearch] = useUrlSearchInput(filters.q, (q) => setFilters({ q, page: '' }, { replace: true }));

  const items = useStockItemsPage({
    search: filters.q, categoryId: categoryId || undefined, needsQualityCheck: quality === 'qc',
    needsHeatNumber, includeArchived, page, pageSize: PAGE_SIZE,
  });
  const units = useStockUnits(true);
  // Tags are PMO-owned site-work data: read them only while PMO owns inventory (the setup page's rule).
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

  const rows = items.data?.rows ?? [];
  const total = items.data?.total ?? 0;
  const filtered = Boolean(filters.q.trim() || categoryId || quality === 'qc' || needsHeatNumber);
  const state: 'loading' | 'empty' | 'error' | undefined = items.isPending || (tagsEnabled && tags.isPending)
    ? 'loading'
    : items.isError || !items.data || (tagsEnabled && tags.isError)
      ? 'error'
      : total === 0 && !includeArchived && !filtered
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
      key: 'code', header: t('setup.columns.code'), kind: 'primary', rowHeader: true,
      cell: (r) => (
        <div className={`min-w-0 ${r.archived_at ? 'opacity-60' : ''}`}>
          <span className="block truncate record-id font-semibold text-foreground">{r.code}</span>
          <span className="block truncate text-sm text-muted-foreground">{r.name}</span>
        </div>
      ),
      exportValue: (r) => r.code,
    },
    { key: 'unit', header: t('setup.columns.unit'), cell: (r) => <span>{unitName.get(r.unit_id) ?? ''}</span> },
    { key: 'category', header: t('materialList.columns.category', 'Category'), cell: (r) => (r.material_category_id ? <span>{categoryName.get(r.material_category_id) ?? '–'}</span> : <span className="text-muted-foreground">–</span>) },
    { key: 'quality', header: t('materialList.columns.qualityCheck', 'Quality check'), cell: (r) => (r.needs_quality_check ? <StatusPill variant="warn">{t('materialList.qcRequired', 'On receipt')}</StatusPill> : <span className="text-sm text-muted-foreground">{t('materialList.qcNone', 'Not needed')}</span>) },
    {
      key: 'heat', header: t('materialList.columns.heatNumber', 'Heat number'),
      cell: (r) => (r.needs_heat_number ? <StatusPill variant="warn">{t('materialList.heatRequired', 'Required')}</StatusPill> : <span className="text-sm text-muted-foreground">{t('materialList.heatNone', 'Not needed')}</span>),
      exportValue: (r) => (r.needs_heat_number ? 'yes' : 'no'),
    },
    ...(tagsEnabled && tags.data && tags.data.length > 0 ? [{ key: 'tag', header: t('setup.form.item.tag'), cell: (r: StockItemPageRow) => <span>{tagName.get(r.tag_id ?? '') ?? '–'}</span> } as Column<StockItemPageRow>] : []),
    { key: 'onHand', header: t('setup.columns.onHand', 'On hand'), align: 'num', cell: (r) => <span className="tabular-nums">{formatQuantity(onHandByItem.get(r.id) ?? '0', getNumberLocale())}</span>, exportValue: (r) => onHandByItem.get(r.id) ?? '0' },
    { key: 'lead', header: t('setup.columns.leadTime'), align: 'num', cell: (r) => <span className="tabular-nums">{r.lead_time_days === null ? '–' : `${r.lead_time_days} ${t('setup.leadTimeDays')}`}</span> },
    { key: 'description', header: t('setup.columns.description'), colClassName: 'hidden xl:table-cell', cell: (r) => <span className="line-clamp-1 text-sm text-muted-foreground">{r.description ?? ''}</span> },
    { key: 'status', header: t('setup.columns.status'), cell: (r) => archivedPill(r) ?? <span className="text-sm text-muted-foreground">{t('setup.active')}</span> },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- archivedPill reads only `t`, already in this list
  ], [t, unitName, categoryName, tagName, tagsEnabled, tags.data, onHandByItem]);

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

  return (
    <ListPage
      title={t('materialList.title', 'Materials')}
      count={items.data ? total : undefined}
      filters={
        <div className="flex flex-wrap items-center gap-3">
          <ViewToggle<QualityFilter>
            semantics="toggle"
            ariaLabel={t('materialList.filters.quality', 'Quality check')}
            value={quality}
            onChange={(next) => setFilters({ qc: next === 'qc' ? 'qc' : '', page: '' }, { replace: true })}
            options={[
              { value: 'all', label: t('materialList.filters.all', 'All items') },
              { value: 'qc', label: t('materialList.filters.qc', 'Quality check') },
            ]}
          />
          <Checkbox
            checked={needsHeatNumber}
            onChange={(next) => setFilters({ heat: next ? 'true' : '', page: '' }, { replace: true })}
            label={t('materialList.filters.heatNumber', 'Needs heat number')}
          />
        </div>
      }
      search={
        <SearchMini
          placeholder={t('materialList.search.placeholder', 'Search by code or name…')}
          aria-label={t('materialList.search.label', 'Search materials')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          searchSurface="stock-materials"
          module="stock"
          resultCount={total}
        />
      }
      secondaryFilter={
        <SelectField
          label={t('materialList.filters.category', 'Category')}
          hideLabel
          value={categoryId}
          onChange={(value) => setFilters({ category: value, page: '' }, { replace: true })}
          placeholder={t('materialList.filters.allCategories', 'All categories')}
          options={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
        />
      }
      view={
        <Checkbox
          checked={includeArchived}
          onChange={(next) => setFilters({ archived: next ? 'true' : '', page: '' }, { replace: true })}
          label={t('setup.showArchived')}
        />
      }
      importAction={canCreate && <ImportButton entity="stockItem" descriptor={itemImport} onImported={() => void items.refetch()} />}
      primaryAction={canCreate && tagsReady && (
        <Button variant="primary" onClick={() => setForm({ item: null })}><Icon name="plus" />{t('setup.actions.newItem')}</Button>
      )}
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
            rowKey={(r) => r.id}
            rowMenu={canEdit || canArchive ? rowMenu : undefined}
            tableId="stock-materials"
            accessibleName={t('materialList.title', 'Materials')}
            state={rows.length === 0 ? 'empty' : undefined}
            emptyTitle={t('materialList.table.emptyTitle', 'No materials match your filters')}
            emptyActionVariant="outline"
            emptyAction={{ label: t('materialList.table.clear', 'Clear filters'), onClick: () => setFilters({ q: '', category: '', qc: '', heat: '', archived: '', page: '' }, { replace: true }) }}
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

import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import { RecordNameCell } from '@/src/components/blocks/RecordNameCell';
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { listCountText } from '@/src/lib/ui/listCount';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportButton } from '@/src/components/export';
import { ListFilterChips } from '@/pages/lists/ListFilterChips';
import { AssetFormModal } from './AssetFormModal';
import { EquipmentAssetImport } from './EquipmentAssetImport';
import { CanWrite, usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useDeleteAsset, useEquipmentAssetPages, useMachinesLeftOut, useUpdateAsset } from '@/src/hooks/useEquipment';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { formatNumberWhole } from '@/src/lib/format';
import { LIST_LIMIT, type EquipmentAssetRow } from '@/src/lib/db/equipment';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { unitLabel } from './equipmentLabels';
import { VendorResponseSummaryCard } from './VendorResponseSummary';

import { useColumnVisibility, type Column } from '@/src/components/templates/table';
import { EquipmentNavigation } from './EquipmentNavigation';
type Pending = { kind: 'archive' | 'delete'; asset: EquipmentAssetRow } | null;

/** Equipment → Assets: the thin asset reference (FR-EQU-020/022). Archive over delete (ADR-0018); Admin may delete an unused one. */
const EquipmentAssetsPage: React.FC = () => {
  const { t } = useTranslation(['common', 'dailyProfit']);
  const { toast } = useToast();
  const navigate = useNavigate();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const writeCtx = { record: { viewOnly: realRole !== effectiveRole } }; // view-as is read-only
  const leftOutRead = useMachinesLeftOut(useOrgToday(), may('view', 'labourCost') || may('transition', 'equipmentAvailability')).data;
  const leftOut = leftOutRead?.listed && leftOutRead.count > 0 ? leftOutRead : null;
  const { data, total: exactTotal, isPending, isError, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, refetch } = useEquipmentAssetPages({ withTotal: true });
  const update = useUpdateAsset();
  const del = useDeleteAsset();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<EquipmentAssetRow | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [ownership, setOwnership] = useState('');
  const [unit, setUnit] = useState('');
  const [group, setGroup] = useState<'none' | 'ownership'>('none');
  const pages = data?.pages ?? [];
  const loaded = pages.flatMap((page) => page.rows);
  const rows = loaded
    .filter((a) => !ownership || a.ownership === ownership)
    .filter((a) => !unit || a.default_unit === unit)
    .filter((a) => !search.trim() || `${a.code} ${a.name} ${a.external_ref ?? ''} ${a.default_unit}`.toLowerCase().includes(search.trim().toLowerCase()));
  const filtering = Boolean(ownership || unit || search.trim());
  const partialMiss = filtering && rows.length === 0 && Boolean(hasNextPage);
  const matchingTotal = isPending || isError || !data ? undefined
    : !filtering ? exactTotal : !hasNextPage ? rows.length : undefined;

  const run = async () => {
    const p = pending;
    if (!p) return;
    setProblem(null);
    try {
      if (p.kind === 'archive') await update.mutateAsync({ id: p.asset.id, patch: { archived_at: new Date().toISOString() } });
      else await del.mutateAsync(p.asset.id);
      toast(p.kind === 'archive' ? t('equipment:assets.archived', 'Asset archived') : t('equipment:assets.deleted', 'Asset deleted'), undefined, 'success');
      setPending(null);
    } catch (err) {
      const c = classifyMutationError(err);
      setProblem(c.classification === 'in_use'
        ? t('equipment:assets.inUse', 'This asset is in use by usage entries or costing. Archive it instead.')
        : joinSentences(c.headline, c.detail));
      setPending(null);
    }
  };

  const columns: Column<EquipmentAssetRow>[] = [
    { key: 'name', header: t('equipment:assets.name', 'Name'), kind: 'primary', rowHeader: true, primaryTitle: (a) => a.name, cell: (a) => <RecordNameCell name={a.name} code={a.code} strong />, exportValue: (a) => a.name },
    { key: 'code', header: t('equipment:assets.code', 'Code'), defaultHidden: true, cell: (a) => <span className="record-id">{a.code}</span>, sortValue: (a) => a.code, exportValue: (a) => a.code },
    { key: 'ownership', header: t('equipment:assets.ownership', 'Owned or rented'), cell: (a) => (a.ownership === 'rented' ? t('equipment:assets.rented', 'Rented') : t('equipment:assets.owned', 'Owned')) },
    { key: 'unit', header: t('equipment:assets.unit', 'Default unit'), cell: (a) => unitLabel(t, a.default_unit) },
    { key: 'ref', header: t('equipment:assets.externalRef', 'ERP reference'),
      cell: (a) => a.external_ref ? <span className="record-id">{a.external_ref}</span> : null },
  ];

  const columnVisibility = useColumnVisibility('equipment-assets', columns);
  const filterDefs = [
    { key: 'ownership', label: t('equipment:assets.ownership', 'Owned or rented'), kind: 'select' as const, options: [
      { value: 'owned', label: t('equipment:assets.owned', 'Owned') },
      { value: 'rented', label: t('equipment:assets.rented', 'Rented') },
    ] },
    { key: 'unit', label: t('equipment:assets.unit', 'Default unit'), kind: 'select' as const, options: [...new Set(loaded.map((a) => a.default_unit))].map((u) => ({ value: u, label: unitLabel(t, u) })) },
  ];

  return (
    <ListPage
      sectionNavigation={<EquipmentNavigation />}
      title={t('equipment:assets.title', 'Assets')}
      count={matchingTotal}
      headerSubtitle={leftOut ? <span data-testid="machines-left-out">{t('dailyProfit:home.leftOutMachines', { count: leftOut.count, n: formatNumberWhole(leftOut.count), defaultValue_one: '{{n}} machine not counted in daily profit this month', defaultValue_other: '{{n}} machines not counted in daily profit this month' })} <Link className="font-medium text-primary-text underline-offset-2 hover:underline" to="/daily-profit?panel=leftOut">{t('dailyProfit:notice.leftOutLink', 'Show the list')}</Link></span> : undefined}
      toolbarCount={!hasNextPage && matchingTotal !== undefined && (exactTotal === undefined || exactTotal === loaded.length)
        ? listCountText(t, { shown: rows.length, total: exactTotal ?? loaded.length, noun: t('equipment:assets.countNoun', { count: exactTotal ?? loaded.length, defaultValue_one: 'asset', defaultValue_other: 'assets' }) })
        : undefined}
      countLine={matchingTotal !== undefined ? t('equipment:assets.countLine', { count: matchingTotal, defaultValue_one: '{{count}} asset', defaultValue_other: '{{count}} assets' })
        : !isPending && !isError && hasNextPage && !partialMiss ? t('equipment:assets.loadedCount', { count: loaded.length, defaultValue: '{{count}} assets loaded, more available' }) : undefined}
      primaryAction={<CanWrite entity="equipmentAsset" action="create" ctx={writeCtx}>
        <span className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={() => setCreating(true)}><Icon name="plus" />{t('equipment:assets.new', 'New asset')}</Button>
        </span>
      </CanWrite>}
      searchConfig={{
        value: search, onChange: setSearch,
        placeholder: t('equipment:assets.search', 'Search assets'),
        ariaLabel: t('equipment:assets.search', 'Search assets'),
        module: 'equipment', searchSurface: 'equipment-assets', resultCount: matchingTotal,
      }}
      filterBuilder={<ListFilterChips
        defs={filterDefs}
        values={{ ownership, unit }}
        onChange={(next) => { setOwnership(next.ownership ?? ''); setUnit(next.unit ?? ''); }}
        testId="equipment-assets-filters"
      />}
      groupConfig={{
        label: t('equipment:block.groupBy', 'Group by'),
        options: [
          { value: 'none', label: t('equipment:block.groupNone', 'No grouping') },
          { value: 'ownership', label: t('equipment:assets.ownership', 'Owned or rented') },
        ],
        value: group,
        onChange: (next) => setGroup(next as typeof group),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      exportImport={{
        content: (
          <span className="flex flex-col items-stretch gap-2">
            {/* Reading and exporting the register needs no write right; the import does (#3268). */}
            <ExportButton rows={rows} columns={columns} entity={t('equipment:assets.title', 'Assets')} />
            <CanWrite entity="equipmentAsset" action="create" ctx={writeCtx}>
              <EquipmentAssetImport onImported={() => void refetch()} />
            </CanWrite>
          </span>
        ),
      }}
      showing={matchingTotal === undefined ? undefined : { shown: rows.length, total: matchingTotal }}
    >
      {problem && <p role="alert" className="mb-3 text-destructive-text">{problem}</p>}
      {isPending && <ListState variant="loading" shape="table" rows={4} />}
      {!isPending && ((isError && !isFetchNextPageError) || !data) && (
        <ListState variant="error" title={t('equipment:assets.error', 'Equipment assets could not be loaded.')}
          sub={t('equipment:assets.errorSub', 'The request failed. Check your connection and try again.')} onRetry={() => void refetch()}
          retryLabel={t('equipment:usage.retry', 'Retry')} />
      )}
      {!isPending && (!isError || isFetchNextPageError) && data && (
        <>
          {!filtering && pages[0]?.truncated && loaded.length <= LIST_LIMIT && <p role="status" className="mb-2 text-sm text-muted-foreground">
            {t('equipment:assets.truncated', 'Showing the first {{count}} assets. Archive the ones you no longer use.', { count: LIST_LIMIT })}</p>}
          <DataTable<EquipmentAssetRow> rows={rows} columns={columns} hiddenColumns={columnVisibility.hiddenColumns} rowKey={(a) => a.id} tableId="equipment-assets-table"
            onActivate={(a) => navigate(`/equipment/assets/${a.id}`)}
            rowHref={(a) => `/equipment/assets/${a.id}`}
            rowLabel={(a) => t('equipment:assets.rowLabel', 'Open {{name}}', { name: a.name })}
            rowMenu={(a) => [
              ...(may('edit', 'equipmentAsset', writeCtx) ? [{ label: t('equipment:assets.edit', 'Edit'), onClick: () => setEditing(a) }] : []),
              ...(may('edit', 'equipmentAsset', writeCtx) ? [{ label: t('equipment:assets.archive', 'Archive'), onClick: () => setPending({ kind: 'archive', asset: a }) }] : []),
              ...(may('delete', 'equipmentAsset', writeCtx) ? [{ label: t('equipment:assets.delete', 'Delete'), danger: true, onClick: () => setPending({ kind: 'delete', asset: a }) }] : []),
            ]}
            total={matchingTotal}
            hasMore={Boolean(hasNextPage)}
            isLoadingMore={isFetchingNextPage}
            loadMoreError={isFetchNextPageError ? { title: t('equipment:assets.loadMoreFailed', 'More assets could not be loaded.') } : undefined}
            onLoadMore={() => void fetchNextPage()}
            loadMoreLabel={t('equipment:assets.loadMore', 'Load more')}
            groupBy={group === 'none' ? undefined : (a) => (a.ownership === 'rented' ? t('equipment:assets.rented', 'Rented') : t('equipment:assets.owned', 'Owned'))}
            groupHeaderSpan
            state={rows.length === 0 ? 'empty' : undefined}
            recordName={t('equipment:assets.recordName', 'assets')}
            filteredEmpty={filtering && !partialMiss ? { onClearFilters: () => { setSearch(''); setOwnership(''); setUnit(''); } } : undefined}
            emptyTitle={!filtering ? t('equipment:assets.empty', 'No assets yet')
              : t('equipment:assets.noLoadedMatch', 'No loaded assets match')}
            emptySub={!filtering ? t('equipment:assets.emptySub', 'Add the machines crews log their hours against.')
              : t('equipment:assets.noLoadedMatchSub', 'More assets can be searched. Load more to keep looking.')}
            emptyAction={partialMiss
              ? { label: t('equipment:assets.loadMore', 'Load more'), onClick: () => { if (!isFetchingNextPage) void fetchNextPage(); } }
              : !filtering && may('create', 'equipmentAsset', writeCtx)
                ? { label: t('equipment:assets.new', 'New asset'), onClick: () => setCreating(true), create: true }
                : undefined}
            emptyActionVariant={partialMiss ? 'outline' : undefined} />
          <VendorResponseSummaryCard assets={rows} />
        </>
      )}
      {creating && <AssetFormModal onClose={() => setCreating(false)} />}
      {editing && <AssetFormModal asset={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={pending !== null} tone={pending?.kind === 'delete' ? 'destructive' : 'default'}
        title={pending?.kind === 'delete' ? t('equipment:assets.deleteTitle', 'Delete this asset?') : t('equipment:assets.archiveTitle', 'Archive this asset?')}
        description={pending?.kind === 'delete'
          ? t('equipment:assets.deleteBody', '{{name}} is removed for good. An asset with usage or costing cannot be deleted; archive it instead.', { name: pending.asset.name })
          : t('equipment:assets.archiveBody', '{{name}} leaves the pickers. Its past usage and costing stay.', { name: pending?.asset.name ?? '' })}
        confirmLabel={pending?.kind === 'delete' ? t('equipment:assets.deleteConfirm', 'Delete asset') : t('equipment:assets.archiveConfirm', 'Archive asset')}
        onCancel={() => setPending(null)} onConfirm={() => void run()} />
    </ListPage>
  );
};
export default EquipmentAssetsPage;

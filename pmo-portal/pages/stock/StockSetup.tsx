import { safeTrack, trackJobStarted, trackJobDone } from '@/src/lib/analytics';
import { ToolbarPanel, ToolbarRow } from '@/src/components/templates/ToolbarRow';
import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import { useCompanyOptions } from '@/src/hooks/useCompanies';
import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { unitCostFieldText } from '@/src/lib/stockFormat';
import { stockUnitName } from '@/src/lib/i18n/stockUnitLabel';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { Tabs } from '@/src/components/blocks/Tabs';
import { ListPage } from '@/src/components/templates/ListPage';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { Drawer } from '@/src/components/templates/Drawer';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FormGrid, useEntityForm, type SubmitError } from '@/src/components/blocks/form';
import { CompanyChoice } from '@/src/components/companies/CompanyChoice';
import { TextField, SelectField } from '@/src/components/blocks/fields';
import { ProjectSearchField } from '@/src/components/projects/ProjectSearchField';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { ImportButton } from '@/src/components/import';
import { makeStockLocationImportDescriptor } from '@/src/lib/import';
import { repositories } from '@/src/lib/repositories';
import { useNavigate } from 'react-router';
import { RecordMenu } from '@/src/components/templates/RecordMenu';
import { useOdooConnection } from '@/src/hooks/useOdoo';
import { useProjectIdentity } from '@/src/hooks/useProjects';
import {
  useStockUnits, useStockWarehouses, useStockKeepers, useStockKeeperCandidates, useStockMasterMutations,
} from '@/src/hooks/useStock';
import { WorkOrderIssueThresholdPanel } from './WorkOrderIssueThresholdPanel';
import { StockTransferSettings } from './StockTransferSettings';
import { StockTagsPanel } from './StockTagsPanel';
import { isOwnershipCacheSynced, routeDomainWrite, subscribeOwnershipCache } from '@/src/lib/adapterSeam/ownershipCache';
import { useRefusalText } from '@/src/lib/refusals';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { StockTabs } from '@/src/components/stock/StockTabs';
import { categoryVariant } from '@/src/lib/status/statusVariants';
import type {
  StockUnitRow, StockWarehouseRow, StockUnitInput, StockWarehouseInput,
} from '@/src/lib/db/stockMaster';

import { type Column, type RowMenuItem } from '@/src/components/templates/table';
import { RowMenu } from '@/src/components/templates/table/RowMenu';
import { SettingsRecordList } from '@/src/components/templates/table/SettingsRecordList';
import { normalizeTypedDecimal } from '@/src/lib/format';
type Tab = 'units' | 'warehouses';
type Table = 'stock_units' | 'stock_warehouses';
const TABLE: Record<Tab, Table> = { units: 'stock_units', warehouses: 'stock_warehouses' };
const ENTITY = { units: 'stockUnit', warehouses: 'warehouse' } as const;

/** Stock error copy first (stable `STK_*` code), else the shared mutation classifier. */
function useErrorCopy() {
  const { t } = useTranslation('stock');
  const refusal = useRefusalText();
  return (err: unknown, operation: 'create' | 'update' | 'archive'): SubmitError => {
    const r = refusal(err, { context: { operation, suppressCapture: true } });
    return r.known ? { headline: t('setup.toast.failed'), detail: r.headline } : { headline: r.headline, detail: r.detail };
  };
}

/**
 * Stock setup (#1512): the settings only — units and locations, the keepers of each location, and
 * the issue/transfer switches. The **items** are the material master list, Stock › Materials
 * (#3275), so setup no longer shows a second copy of them; every reader of the list keeps one list.
 */
const StockSetup: React.FC = () => {
  const { t } = useTranslation('stock');
  const navigate = useNavigate();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  // View-as shares the real login, so the server cannot tell it apart: the page must keep it read-only (FR-STK-064).
  const ctx = { record: { viewOnly: realRole !== effectiveRole } };
  const { toast } = useToast();
  const errorCopy = useErrorCopy();
  const { values: filters, setFilter } = useUrlFilters(['tab', 'archived']);
  const tab: Tab = filters.tab === 'warehouses' ? 'warehouses' : 'units';
  const showArchived = filters.archived === 'true';
  const setTab = (next: Tab) => setFilter('tab', next === 'units' ? '' : next);
  const setShowArchived = (next: boolean) => setFilter('archived', next ? 'true' : '');
  const ownership = useSyncExternalStore(subscribeOwnershipCache, () => isOwnershipCacheSynced() ? routeDomainWrite('inventory') : 'unknown');
  const tagsEnabled = ownership === 'pmo';
  const [tagsOpen, setTagsOpen] = useState(false);
  const [thresholdOpen, setThresholdOpen] = useState(false);
  const [form, setForm] = useState<{ tab: Tab; row: StockUnitRow | StockWarehouseRow | null } | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<{ tab: Tab; id: string; archived: boolean } | null>(null);
  const [keepersFor, setKeepersFor] = useState<StockWarehouseRow | null>(null);

  // Each tab reads only what its table shows; the other tab reads when opened.
  const onWarehouses = tab === 'warehouses';
  const units = useStockUnits(showArchived, { enabled: !onWarehouses });
  const warehouses = useStockWarehouses(showArchived, { enabled: onWarehouses });
  const keepers = useStockKeepers(onWarehouses);
  const people = useStockKeeperCandidates(onWarehouses);
  const projects = useProjectIdentity(onWarehouses);
  const m = useStockMasterMutations();
  const odoo = useOdooConnection(true, { poll: false }).data;
  const odooConnected = odoo?.status === 'active' && odoo.activated;

  const canCreate = may('create', ENTITY[tab], ctx);
  const canEdit = may('edit', ENTITY[tab], ctx);
  const canArchive = may('archive', ENTITY[tab], ctx);
  const canKeepers = may('manage', 'warehouse', ctx);
  const canThreshold = may('manage', 'workOrderIssueThreshold', ctx);

  const projectName = useMemo(() => new Map((projects.data ?? []).map((p) => [p.id, p.name])), [projects.data]);
  const vendorList = useCompanyOptions({ enabled: tab === 'warehouses' }, 'Vendor');
  const vendorName = useMemo(() => new Map((vendorList.data ?? []).map((c) => [c.id, c.name])), [vendorList.data]);
  const personName = useMemo(() => new Map((people.data ?? []).map((p) => [p.id, p.full_name ?? ''])), [people.data]);
  const keepersOf = (wid: string) => (keepers.data ?? []).filter((k) => k.warehouse_id === wid);

  const query = tab === 'units' ? units : warehouses;
  const rows = (query.data ?? []) as Array<StockUnitRow | StockWarehouseRow>;
  const needed = tab === 'warehouses' ? [query, projects] : [query];
  const state: 'loading' | 'empty' | 'error' | undefined = needed.some((q) => q.isError) ? 'error' : needed.some((q) => q.isPending) ? 'loading' : rows.length === 0 ? 'empty' : undefined;

  // A lost names or assignments read affects the keeper column and drawer only.
  const keeperReads = [lookupRecovery(keepers), lookupRecovery(people)];
  const keeperFailure = keeperReads.some((r) => r.visible);
  const keeperWaiting = keepers.isPending || people.isPending;
  const keeperUnavailable = keeperFailure || keeperWaiting;
  const keeperFeedback = keeperFailure ? (
    <ListState variant="error" quiet title={t('setup.keepersPanel.error')}
      retryLabel={t('setup.actions.retry')} retrying={keeperReads.some((r) => r.retrying)}
      onRetry={() => keeperReads.forEach((r) => { if (r.visible) r.button.onClick(); })} />
  ) : keeperWaiting ? <p role="status" className="text-control text-muted-foreground">{t('setup.keepersPanel.loading')}</p> : null;

  const archivedPill = (r: { archived_at: string | null }) =>
    r.archived_at ? <StatusPill variant="neutral">{t('setup.archivedBadge')}</StatusPill> : null;
  const dim = (r: { archived_at: string | null }) => (r.archived_at ? 'opacity-60' : '');
  const identity = (r: { code: string; name: string; archived_at: string | null }): React.ReactNode => (
    <div className={`min-w-0 ${dim(r)}`}>
      <span className="block truncate record-id font-semibold text-foreground">{r.code}</span>
      <span className="block truncate text-sm text-muted-foreground">{tab === 'units' ? stockUnitName(r as StockUnitRow, t) : r.name}</span>
    </div>
  );

  const columns: Column<StockUnitRow | StockWarehouseRow>[] = useMemo(() => {
    const code: Column<StockUnitRow | StockWarehouseRow> = { key: 'code', header: t('setup.columns.code'), cell: (r) => identity(r), exportValue: (r) => r.code };
    const status: Column<StockUnitRow | StockWarehouseRow> = { key: 'status', header: t('setup.columns.status'), cell: (r) => archivedPill(r) ?? <span className="text-sm text-muted-foreground">{t('setup.active')}</span> };
    if (tab === 'units') {
      return [code, { key: 'whole', header: t('setup.columns.wholeOnly'), cell: (r) => <span className={dim(r)}>{(r as StockUnitRow).whole_only ? t('setup.wholeOnly.whole') : t('setup.wholeOnly.fractional')}</span> }, status];
    }
    return [
      code,
      { key: 'kind', header: t('setup.columns.kind'), cell: (r) => <StatusPill variant={categoryVariant((r as StockWarehouseRow).kind, 'central')}>{t(`setup.kinds.${(r as StockWarehouseRow).kind}`)}</StatusPill> },
      { key: 'project', header: t('setup.columns.project'), cell: (r) => <span className={dim(r)}>{(r as StockWarehouseRow).kind === 'vendor' ? vendorName.get((r as StockWarehouseRow).vendor_company_id ?? '') ?? '' : projectName.get((r as StockWarehouseRow).project_id ?? '') ?? ''}</span> },
      {
        key: 'keepers', header: t('setup.columns.keepers'),
        cell: (r) => {
          const ks = keepersOf(r.id);
          if (keeperUnavailable && (!keepers.data || !people.data)) {
            return <span className="text-control text-muted-foreground">{t(keeperFailure ? 'setup.keepersPanel.unavailable' : 'setup.keepersPanel.waiting')}</span>;
          }
          const names = ks.map((k) => personName.get(k.user_id) || t('setup.keepersPanel.unknownName')).join(', ');
          const shown = names || t('setup.noKeepers');
          // C13: the writer used to see a bare count where everyone else saw the names — the same
          // evidence, whoever is looking. The panel control still opens from this cell.
          return canKeepers && !keeperUnavailable ? (
            <Button variant="ghost" size="sm" className="max-w-56 justify-start" onClick={() => setKeepersFor(r as StockWarehouseRow)}>
              <span className="truncate">{t('setup.actions.keepers')} · {shown}</span>
            </Button>
          ) : (
            <span className="text-sm">{shown}</span>
          );
        },
      },
      status,
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the cells also read keepersOf, archivedPill, dim and identity, which are rebuilt each render from keepers.data, tab and t, all listed
  }, [t, tab, projectName, vendorName, personName, people.data, keepers.data, canKeepers, keeperUnavailable, keeperFailure]);

  const rowMenu = (r: StockUnitRow | StockWarehouseRow): RowMenuItem[] => {
    const out: RowMenuItem[] = [];
    if (canEdit && !r.archived_at) out.push({ label: t('setup.actions.edit'), onClick: () => setForm({ tab, row: r }) });
    if (canArchive) out.push({ label: r.archived_at ? t('setup.actions.restore') : t('setup.actions.archive'), onClick: () => (r.archived_at ? void doArchive(tab, r.id, false) : setArchiveTarget({ tab, id: r.id, archived: true })) });
    return out;
  };

  async function doArchive(which: Tab, id: string, archived: boolean) {
    try {
      await m.archive.mutateAsync({ table: TABLE[which], id, archived });
      toast(archived ? t('setup.toast.archived') : t('setup.toast.restored'), undefined, 'success');
      setArchiveTarget(null);
    } catch (err) {
      const e = errorCopy(err, 'archive');
      toast(e.headline, e.detail, 'warning');
      setArchiveTarget(null);
    }
  }

  const newLabel = tab === 'units' ? t('setup.actions.newUnit') : t('setup.actions.newWarehouse');
  const locationImport = useMemo(
    () => makeStockLocationImportDescriptor((projects.data ?? []).map((p) => ({ id: p.id, name: p.name })), async () => (await repositories.stock.master.listWarehouses(true)).map((w) => w.code), t),
    [projects.data, t],
  );
  const emptyKey = tab === 'units' ? 'emptyUnits' : 'emptyWarehouses';

  return (
    <ListPage sectionNavigation={<StockTabs />}
      title={t('setup.title')}
      count={state === undefined ? rows.length : undefined}
      countLine={state === undefined ? t(tab === 'units' ? 'setup.unitsCount' : 'setup.warehousesCount', { count: rows.length, defaultValue: tab === 'units' ? '{{count}} units' : '{{count}} warehouses' }) : undefined}
      besidePrimaryAction={(
        <span className="flex items-center gap-2">
          <RecordMenu ariaLabel={t('ui:table.options', 'Options')} items={[
            { key: 'stock', label: t('setup.backToStock'), onSelect: () => navigate('/stock') },
            { key: 'materials', label: t('setup.materialsLink', 'Materials list'), testId: 'stock-setup-materials-link', onSelect: () => navigate('/stock/materials') },
            ...(may('manage', 'warehouse') ? [{ key: 'opening', label: t('setup.openingLink'), onSelect: () => navigate('/stock/opening') }] : []),
            ...(odooConnected ? [{ key: 'directories', label: t('setup.odooDirectories'), onSelect: () => navigate('/master-data/product') }] : []),
          ]} />
          {canCreate && tab === 'warehouses' && <ImportButton entity="warehouse" descriptor={locationImport} onImported={() => void warehouses.refetch()} />}
        </span>
      )}
      primaryAction={canCreate && <Button variant="primary" onClick={() => setForm({ tab, row: null })}>
        <Icon name="plus" />
        {newLabel}
      </Button>}
    >
      {canKeepers && ownership === 'external' && <p className="my-3 text-sm text-muted-foreground">{t('siteWork.tags.connectedUnavailable')}</p>}
      {((canKeepers || canThreshold) && tagsEnabled) && <div className="my-4 flex flex-wrap items-start gap-2" data-testid="stock-setup-settings">
        {canKeepers && tagsEnabled && <div className="has-[[aria-expanded=true]]:basis-full"><Button variant="outline" aria-expanded={tagsOpen} onClick={() => setTagsOpen(!tagsOpen)}>{t('siteWork.tags.manage')}</Button>
          {tagsOpen && <StockTagsPanel />}
        </div>}
        {canThreshold && tagsEnabled && <div className="has-[[aria-expanded=true]]:basis-full"><Button variant="outline" aria-expanded={thresholdOpen} onClick={() => setThresholdOpen(!thresholdOpen)}>{t('siteWork.materialProgress.setting.manage')}</Button>
          {thresholdOpen && <WorkOrderIssueThresholdPanel />}
        </div>}
        {canKeepers && tagsEnabled && <div className="has-[[aria-expanded=true]]:basis-full [&>div]:my-0"><StockTransferSettings /></div>}
      </div>}
      <ToolbarPanel>
      <ToolbarRow variant="tabs">
        <Tabs<Tab>
          kind="view"
          controlsPanel
          className="mb-0 max-w-full"
          idBase="stock-setup"
          ariaLabel={t('setup.tabsLabel')}
          value={tab}
          onChange={setTab}
          items={[
            { value: 'units', label: t('setup.tabs.units') },
            { value: 'warehouses', label: t('setup.tabs.warehouses') },
          ]}
        />
        <label className="flex min-h-11 w-full shrink-0 items-center gap-2 pl-0 text-sm sm:min-h-0 sm:w-auto sm:pl-3">
          <Checkbox checked={showArchived} onChange={setShowArchived} label={t('setup.showArchived')} />
          <span aria-hidden onClick={() => setShowArchived(!showArchived)}>{t('setup.showArchived')}</span>
        </label>
      </ToolbarRow>
      {!canCreate && state === undefined && (
        <p className="mt-3 text-sm text-muted-foreground">{t('setup.states.readOnlyHint', 'You can view stock setup. Finance, Project Managers, Executives, and Admins can change it.')}</p>
      )}
      <div role="tabpanel" id={tabPanelId('stock-setup', tab)} aria-labelledby={tabId('stock-setup', tab)}>
        {state === 'loading' && <ListState variant="loading" rows={6} framed />}
        {state === 'error' && (
          <ListState variant="error" title={t('setup.states.errorTitle')} sub={t('setup.states.errorSub')} retryLabel={t('setup.actions.retry')} onRetry={() => needed.filter((q) => q.isError).forEach((q) => void q.refetch())} />
        )}
        {state === 'empty' && (
          <ListState
            variant="empty"
            icon="folder"
            title={t(`setup.states.${emptyKey}.title`)}
            sub={t(`setup.states.${emptyKey}.sub`)}
            action={canCreate ? { label: t(`setup.states.${emptyKey}.action`), onClick: () => setForm({ tab, row: null }), create: true } : undefined}
          />
        )}
        {onWarehouses && state === undefined && !keepersFor && keeperFeedback}
        {state === undefined && (
          <SettingsRecordList label={t(`setup.tabs.${tab}`)} entries={rows.map((row) => ({
            key: row.id,
            label: row.code,
            help: tab === 'units' ? stockUnitName(row as StockUnitRow, t) : row.name,
            details: <div className="flex w-full min-w-0 items-start justify-between gap-3"><div className="grid min-w-0 gap-2">{columns.slice(1).map((column) => <div key={column.key} className="text-control"><span className="mr-2 text-muted-foreground">{column.header}</span>{column.cell(row)}</div>)}</div>{(canEdit || canArchive) && rowMenu(row).length > 0 && <RowMenu items={rowMenu(row)} />}</div>,
          }))} table={<DataTable<StockUnitRow | StockWarehouseRow>
            embedded
            rows={rows}
            columns={columns}
            rowKey={(r) => r.id}
            rowMenu={canEdit || canArchive ? rowMenu : undefined}
            tableId={`stock-setup-${tab}`}
            accessibleName={t(`setup.tabs.${tab}`)}
          />} />
        )}
      </div>
      </ToolbarPanel>

      {form && (
        <MasterFormModal
          which={form.tab}
          row={form.row}
          projects={projects.data ?? []}
          onClose={() => setForm(null)}
          onDone={(isEdit) => { toast(isEdit ? t('setup.toast.updated') : t('setup.toast.created'), undefined, 'success'); setForm(null); }}
        />
      )}

      <ConfirmDialog
        open={!!archiveTarget}
        tone="default"
        title={t('setup.confirm.archiveTitle')}
        description={t('setup.confirm.archiveDescription')}
        confirmLabel={t('setup.confirm.archiveConfirm')}
        loading={m.archive.isPending}
        onConfirm={() => archiveTarget && void doArchive(archiveTarget.tab, archiveTarget.id, true)}
        onCancel={() => setArchiveTarget(null)}
      />

      {canKeepers && (
        <Drawer
          open={!!keepersFor}
          title={t('setup.keepersPanel.title')}
          subtitle={keepersFor ? `${keepersFor.name} · ${keepersFor.code}` : undefined}
          onClose={() => setKeepersFor(null)}
          loading={m.setKeeper.isPending}
        >
          <p className="mb-3 text-sm text-muted-foreground">{t('setup.keepersPanel.subtitle')}</p>
          {keeperFeedback}
          {!keeperUnavailable && people.data?.length === 0 && <p className="text-sm">{t('setup.keepersPanel.empty')}</p>}
          <ul className="divide-y divide-border">
            {keepers.data && people.data?.map((p) => {
              const on = !!keepersFor && keepersOf(keepersFor.id).some((k) => k.user_id === p.id);
              return (
                <li key={p.id} className="flex items-center gap-3 py-2">
                  <Checkbox
                    checked={on}
                    label={`${t('setup.keepersPanel.toggleLabel')}: ${p.full_name ?? ''}`}
                    disabled={m.setKeeper.isPending || keeperUnavailable}
                    onChange={(next) => {
                      if (!keepersFor) return;
                      m.setKeeper.mutateAsync({ warehouseId: keepersFor.id, userId: p.id, assigned: next })
                        .then(() => toast(next ? t('setup.toast.keeperAssigned') : t('setup.toast.keeperRemoved'), p.full_name ?? undefined, 'success'))
                        .catch((err: unknown) => { const e = errorCopy(err, 'update'); toast(e.headline, e.detail, 'warning'); });
                    }}
                  />
                  <span className="text-sm">{p.full_name}</span>
                </li>
              );
            })}
          </ul>
        </Drawer>
      )}
    </ListPage>
  );
};

// ── Create / edit modal (one per entity, shared shell) ─────────────────────────────────────────────

interface FormProps {
  which: Tab;
  row: StockUnitRow | StockWarehouseRow | null;
  projects: Array<{ id: string; name: string }>;
  onClose: () => void;
  onDone: (isEdit: boolean) => void;
}
interface Values { code: string; name: string; wholeOnly: boolean; kind: 'central' | 'site' | 'yard' | 'staging' | 'vendor'; projectId: string; cover: string; vendorCompanyId: string }

const MasterFormModal: React.FC<FormProps> = ({ which, row, projects, onClose, onDone }) => {
  const { t } = useTranslation('stock');
  React.useEffect(() => { safeTrack(() => trackJobStarted('ADM-4')); }, []);
  const m = useStockMasterMutations();
  const vendors = useCompanyOptions({ enabled: which === 'warehouses' }, 'Vendor');
  const errorCopy = useErrorCopy();
  const isEdit = !!row;
  const k = which === 'units' ? 'unit' : 'warehouse';
  const unitRow = row as StockUnitRow | null;
  const whRow = row as StockWarehouseRow | null;

  const validate = (v: Values) => {
    const e: Partial<Record<keyof Values, string>> = {};
    if (!v.code.trim()) e.code = t(`setup.form.${k}.codeRequired`);
    if (!v.name.trim()) e.name = t(`setup.form.${k}.nameRequired`);
    if (which === 'warehouses' && v.cover.trim() && !/^\d+(\.\d{1,2})?$/.test(normalizeTypedDecimal(v.cover.trim(), 2) ?? '?')) e.cover = t('setup.form.warehouse.coverInvalid');
    return e;
  };
  const form = useEntityForm<Values>({
    initialValues: {
      code: row ? (row as { code: string }).code : '', name: row ? (row as { name: string }).name : '',
      wholeOnly: unitRow?.whole_only ?? false, kind: (whRow?.kind as Values['kind'] | undefined) ?? 'site', projectId: whRow?.project_id ?? '', vendorCompanyId: whRow?.vendor_company_id ?? '',
      cover: whRow?.cover_value == null ? '' : unitCostFieldText(String(whRow.cover_value)),
    },
    validate,
    idPrefix: `stock-${k}-form`,
    requiredFields: ['code', 'name'],
    module: 'stock',
  });
  const [saveError, setSaveError] = useState<SubmitError | null>(null);
  const code = form.fieldProps('code');
  const name = form.fieldProps('name');
  const kind = form.fieldProps('kind');
  const projectId = form.fieldProps('projectId');
  const vendorCompanyId = form.fieldProps('vendorCompanyId');
  const isVendor = kind.value === 'vendor';
  const cover = form.fieldProps('cover');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void form.handleSubmit(async (v) => {
      try {
        if (which === 'units') {
          const input: StockUnitInput = { code: v.code, name: v.name, wholeOnly: v.wholeOnly };
          if (row) await m.updateUnit.mutateAsync({ id: row.id, input }); else await m.createUnit.mutateAsync(input);
        } else {
          const input: StockWarehouseInput = { code: v.code, name: v.name, kind: v.kind, projectId: v.kind === 'vendor' ? null : v.projectId || null, coverValue: v.cover.trim() ? normalizeTypedDecimal(v.cover.trim(), 2) : null, ...(v.kind === 'vendor' ? { vendorCompanyId: v.vendorCompanyId || null } : whRow?.kind === 'vendor' ? { vendorCompanyId: null } : {}) };
          if (row) await m.updateWarehouse.mutateAsync({ id: row.id, input }); else await m.createWarehouse.mutateAsync(input);
        }
        safeTrack(() => trackJobDone('ADM-4'));
        onDone(isEdit);
      } catch (err) {
        setSaveError(errorCopy(err, isEdit ? 'update' : 'create'));
      }
    });
  };

  const summary = (['code', 'name'] as const)
    .filter((f) => form.errors[f])
    .map((f) => ({ fieldId: form.fieldProps(f).id, message: form.errors[f] as string }));

  return (
    <EntityFormModal
      open
      title={t(`setup.form.${k}.${isEdit ? 'editTitle' : 'newTitle'}`)}
      submitLabel={t(`setup.form.${k}.${isEdit ? 'submitEdit' : 'submitNew'}`)}
      onSubmit={submit}
      onClose={onClose}
      loading={form.isSubmitting}
      dirty={form.isDirty}
      submitDisabled={!form.isComplete}
      errorSummary={summary.length ? summary : undefined}
      submitError={saveError}
    >
      <FormGrid>
        <TextField id={code.id} label={t(`setup.form.${k}.code`)} required value={code.value} onChange={code.onChange} onBlur={code.onBlur} error={code.error} code fullWidth />
        <TextField id={name.id} label={t(`setup.form.${k}.name`)} required value={name.value} onChange={name.onChange} onBlur={name.onBlur} error={name.error} fullWidth />
        {which === 'units' && (
          <div className="flex items-start gap-2">
            <Checkbox checked={form.values.wholeOnly} onChange={(v) => form.setValue('wholeOnly', v)} label={t('setup.form.unit.wholeOnly')} describedBy="stock-unit-whole-help" />
            <div>
              <span className="text-sm font-medium" onClick={() => form.setValue('wholeOnly', !form.values.wholeOnly)}>{t('setup.form.unit.wholeOnly')}</span>
              <p id="stock-unit-whole-help" className="text-sm text-muted-foreground">{t('setup.form.unit.wholeOnlyHelp')}</p>
            </div>
          </div>
        )}
        {which === 'warehouses' && (
          <>
            <SelectField id={kind.id} label={t('setup.form.warehouse.kind')} required value={kind.value} onChange={(v) => kind.onChange(v as Values['kind'])} onBlur={kind.onBlur}
              options={(['central', 'site', 'yard', 'staging', 'vendor'] as const).map((k2) => ({ value: k2, label: t(`setup.kinds.${k2}`) }))} />
            {isVendor ? (
              <CompanyChoice id={vendorCompanyId.id} label={t('setup.form.warehouse.vendorCompany')} helper={t('setup.form.warehouse.vendorCompanyHelp')} noun="vendor" value={vendorCompanyId.value} onChange={vendorCompanyId.onChange}
                placeholder={t('setup.form.warehouse.noVendorCompany')} companies={vendors.data ?? []} status={vendors.isPending ? 'loading' : vendors.isError ? 'error' : undefined} onRetry={() => void vendors.refetch()} />
            ) : (
              <ProjectSearchField id={projectId.id} anyStage label={t('setup.form.warehouse.project')} value={projectId.value} selected={projects.find((p) => p.id === projectId.value) ?? null}
                onChange={(v) => projectId.onChange(v)} noneLabel={t('setup.form.warehouse.noProject')} />
            )}
            <TextField id={cover.id} label={t('setup.form.warehouse.cover')} helper={t('setup.form.warehouse.coverHelp')} value={cover.value} onChange={cover.onChange} onBlur={cover.onBlur} error={cover.error} inputMode="decimal" />
          </>
        )}
      </FormGrid>
    </EntityFormModal>
  );
};

export default StockSetup;

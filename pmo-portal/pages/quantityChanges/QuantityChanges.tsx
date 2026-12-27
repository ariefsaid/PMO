import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ListPage } from '@/src/components/templates/ListPage';
import { WindowPaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { QCR_PAGE_SIZE } from '@/src/lib/db/quantityChanges';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { TextArea, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { listCountText } from '@/src/lib/ui/listCount';
import { ListState } from '@/src/components/blocks/ListState';
import { useColumnVisibility } from '@/src/components/templates/table/useColumnVisibility';
import { ExportAllButton } from '@/src/components/export';
import { readEveryWindow } from '@/src/lib/export';
import { repositories } from '@/src/lib/repositories';
import { ListFilterChips } from '../lists/ListFilterChips';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { can } from '@/src/auth/policy';
import { useStoredOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { BUILT_IN_ROLES } from '@/src/auth/builtInRoles';
import { useOverContract, useQuantityChangeApproverRoles, useQuantityChangeMutations, useQuantityChangeRequests } from '@/src/hooks/useQuantityChanges';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { ORG_SETTINGS } from '@/src/lib/orgSettingsCatalogue';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import type { OverContractRow, QcrListRow } from '@/src/lib/db/quantityChanges';
import type { RequestStatus } from '@/src/lib/quantityChangeRules';
import {
  QCR_STATUSES, quantityChangeColumns, quantityChangeFilterDefs, quantityChangeGroupOf,
  quantityChangeGroupOptions, quantityChangeViewOptions,
} from './list/quantityChangeListConfig';
import { RaiseQuantityChangeDialog } from './RaiseQuantityChangeDialog';

import { DataTable } from '@/src/components/templates/table';
import { readQuantity } from '@/src/lib/stockFormat';
import { usePageSize } from '@/src/hooks/usePageSize';
/**
 * `/quantity-changes` (#2578) on the assembled list block (#3278, #3284 phase B): the block draws the header,
 * the view pills, the chips, the Group control, the Columns chooser, the Export & import menu and "Showing n
 * of N"; the Over-contract line list (rule 1), the request-limit and reviewer-role settings, and the dialogs
 * stay page content below. Reads are RLS-scoped; every action mirrors a qcr_* function (can() is UX only).
 */
const QuantityChanges: React.FC = () => {
  const { t } = useTranslation(['quantityChanges', 'status']);
  const navigate = useNavigate();
  const userId = useAuth().currentUser?.id ?? null;
  const { realRole } = useEffectiveRole();
  const [params, setParams] = useSearchParams();
  const status = (QCR_STATUSES as string[]).includes(params.get('status') ?? '') ? (params.get('status') as RequestStatus) : undefined;
  const projectId = params.get('project') ?? '';
  const page = Math.max(0, Number(params.get('page') ?? '0') || 0);
  const [pageSize, setPageSize] = usePageSize(QCR_PAGE_SIZE);
  const [raiseOpen, setRaiseOpen] = useState(false);
  const [forecastFor, setForecastFor] = useState<OverContractRow | null>(null);
  const [groupMode, setGroupMode] = useState('none');

  const mayRaise = can('create', 'quantityChange', { realRole, currentUserId: userId });
  const mayLimit = can('manage', 'quantityChange', { realRole });
  const projects = useProjectPickerOptions();
  const projectOptions = useMemo(() => (projects.data ?? []).map((p) => ({ value: p.id, label: projectDisplayName(p) })), [projects.data]);
  const mayForecast = (() => {
    const pm = (projects.data ?? []).find((p) => p.id === projectId)?.project_manager_id ?? null;
    return can('request', 'quantityChange', { realRole, currentUserId: userId, record: { project_manager_id: pm } });
  })();
  const filter = useMemo(() => ({ ...(status ? { status } : {}), ...(projectId ? { projectId } : {}), ...(pageSize === QCR_PAGE_SIZE ? {} : { pageSize }) }), [status, projectId, pageSize]);
  const list = useQuantityChangeRequests(filter, page);
  const over = useOverContract(projectId || undefined, true);
  // The list's one description (columns, view pills, chip fields, group options) lives in one module so the
  // block's toolbar and this table read the same definition (#3284).
  const columns = useMemo(() => quantityChangeColumns(t), [t]);
  const columnVisibility = useColumnVisibility('quantityChanges', columns, userId ?? undefined);

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null || value === '') next.delete(key); else next.set(key, value);
    if (key !== 'page') next.delete('page');
    setParams(next);
  };

  return (
    <ListPage
      title={t('quantityChanges:title', 'Quantity change requests')}
      headerSecondaryActions={mayLimit ? <Link data-testid="qcr-limit-link" to="/administration/quantity-limit" className={buttonClasses('outline')}>{t('limit.title', 'Request limit')}</Link> : undefined}
      count={list.data && !list.data.hasMore ? page * pageSize + list.data.rows.length : undefined}
      toolbarCount={list.data && !list.data.hasMore && !list.isPending && !list.isError
        ? listCountText(t, { shown: page * pageSize + list.data.rows.length, total: page * pageSize + list.data.rows.length, noun: t('quantityChanges:list.countNoun', { count: page * pageSize + list.data.rows.length, defaultValue_one: 'request', defaultValue_other: 'requests' }) })
        : undefined}
      countLine={list.data?.hasMore ? t('quantityChanges:list.loadedCount', { count: list.data.rows.length, defaultValue: '{{count}} requests loaded, more available' }) : undefined}
      primaryAction={mayRaise ? <Button variant="primary" onClick={() => setRaiseOpen(true)}><Icon name="plus" />{t('quantityChanges:newRequest', 'New request')}</Button> : null}
      // The file holds every request of the current filter, read page by page when Export is chosen; a page that fails fails the export.
      exportImport={{
        content: <ExportAllButton fetchRows={() => readEveryWindow((i) => repositories.quantityChange.list({ ...filter, pageSize: 200 }, i))} hasRows={(list.data?.rows.length ?? 0) > 0} columns={columns} entity={t('quantityChanges:title', 'Quantity change requests')} />,
      }}
      viewsConfig={{
        options: quantityChangeViewOptions(t),
        value: status ?? '',
        onChange: (next) => setParam('status', next || null),
        ariaLabel: t('quantityChanges:list.status', 'Status'),
        semantics: 'menu',
      }}
      filterBuilder={(
        <ListFilterChips
          defs={quantityChangeFilterDefs(t, projectOptions)}
          values={{ project: projectId }}
          onChange={(next) => setParam('project', next.project || null)}
          testId="qcr-filter-chips"
        />
      )}
      groupConfig={{
        label: t('quantityChanges:list.groupBy', { defaultValue: 'Group by' }),
        value: groupMode,
        onChange: (next) => setGroupMode(next),
        options: quantityChangeGroupOptions(t),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      mobileToolbarTestId="qcr-mobile-toolbar"
      desktopToolbarTestId="qcr-toolbar-row"
      mobileCountTestId="qcr-mobile-count"
    >
      <div className="space-y-6">
      <RecordSection className="rounded-none border-0 border-t bg-transparent shadow-none ring-0 first:border-t-0" title={t('quantityChanges:over.title', 'Over contract')} data-testid="qcr-over">
        {!projectId ? (
          <p className="text-muted-foreground">{t('quantityChanges:over.pickProject', 'Choose a project to see its contract lines')}</p>
        ) : over.isPending ? (
          <ListState variant="loading" rows={3} />
        ) : over.isError ? (
          <ListState variant="error" title={t('quantityChanges:over.error', 'Contract lines could not be loaded.')} onRetry={() => void over.refetch()} />
        ) : over.data.length === 0 ? (
          <p className="text-muted-foreground">{t('quantityChanges:over.none', 'No contract line is over its contract quantity')}</p>
        ) : (
          <div data-testid="qcr-over-list">
            <DataTable<OverContractRow>
              embedded
              sortable={false}
              rows={over.data}
              rowKey={(r) => r.boq_item_id}
              rowTestId={() => 'qcr-over-row'}
              tableId="qcr-over-contract"
              accessibleName={t('quantityChanges:over.title', 'Over contract')}
              columns={[
                {
                  key: 'item',
                  header: t('quantityChanges:over.item', 'Contract item'),
                  rowHeader: true,
                  cell: (r) => (
                    <>
                      <span className="font-medium text-foreground">{r.item_code} · {r.description}</span>{' '}
                      <StatusPill variant="warn">{t('quantityChanges:over.flag', 'Over contract')}</StatusPill>
                    </>
                  ),
                },
                {
                  key: 'contract',
                  header: t('quantityChanges:over.contract', 'Contract'),
                  align: 'num',
                  cell: (r) => (
                    <><span className="sr-only">{t('quantityChanges:over.contract', 'Contract')} </span>{r.contract_quantity} {r.unit}</>
                  ),
                },
                {
                  key: 'measured',
                  header: t('quantityChanges:over.measured', 'Progress / forecast'),
                  align: 'num',
                  cell: (r) => {
                    const figure = r.over_progress ? r.progress_quantity : (r.forecast_quantity ?? 0);
                    return (
                      <>
                        {t(`quantityChanges:over.kind.${r.over_progress ? 'progress' : 'forecast'}`)} {figure}
                        {r.over_progress && r.progress_source ? ` (${t(`quantityChanges:over.source.${r.progress_source}`)})` : ''}
                      </>
                    );
                  },
                },
                {
                  key: 'excess',
                  header: t('quantityChanges:over.excess', 'Over by'),
                  align: 'num',
                  cell: (r) => {
                    const figure = r.over_progress ? r.progress_quantity : (r.forecast_quantity ?? 0);
                    return t('quantityChanges:over.overBy', { defaultValue: 'Over by {{quantity}} {{unit}}', quantity: Math.round((figure - r.contract_quantity) * 1000) / 1000, unit: r.unit });
                  },
                },
                {
                  key: 'actions',
                  header: t('quantityChanges:over.actions', 'Actions'),
                  kind: 'actions',
                  cell: (r) => (
                    <div className="flex flex-wrap items-center gap-2">
                      {r.open_request_id && <Link to={`/quantity-changes/${r.open_request_id}`} className="text-primary-text hover:underline">{t('quantityChanges:over.openRequest', 'Open request')}</Link>}
                      {mayForecast && <Button variant="ghost" onClick={() => setForecastFor(r)}>{t('quantityChanges:over.recordForecast', 'Record forecast')}</Button>}
                    </div>
                  ),
                },
              ]}
            />
          </div>
        )}
      </RecordSection>

      <RecordSection className="rounded-none border-0 border-t bg-transparent shadow-none ring-0 first:border-t-0" title={t('quantityChanges:list.title', 'Requests')} data-testid="qcr-requests">
        {list.isPending ? (
          <ListState variant="loading" rows={4} />
        ) : list.isError ? (
          <ListState variant="error" title={t('quantityChanges:list.error', 'Requests could not be loaded.')} onRetry={() => void list.refetch()} />
        ) : list.data.rows.length === 0 ? (
          <DataTable
            tableId="quantity-change-list-empty"
            embedded
            rows={[]}
            rowKey={(r: QcrListRow) => r.id}
            columns={columns}
            state="empty"
            recordName={t('quantityChanges:list.recordName', 'requests')}
            emptyTitle={t('quantityChanges:list.empty', 'No quantity change requests yet')}
            filteredEmpty={status || projectId ? { onClearFilters: () => { const next = new URLSearchParams(params); next.delete('status'); next.delete('project'); next.delete('page'); setParams(next); } } : undefined}
          />
        ) : (
          <>
            <div data-testid="qcr-list">
              <DataTable
                tableId="quantity-change-list"
                embedded
                rows={list.data.rows}
                rowKey={(r) => r.id}
                rowHref={(r) => `/quantity-changes/${r.id}`}
                onActivate={(r) => navigate(`/quantity-changes/${r.id}`)}
                rowLabel={(r) => r.work_order_label}
                columns={columns}
                hiddenColumns={columnVisibility.hiddenColumns}
                groupBy={groupMode === 'none' ? undefined : (r) => quantityChangeGroupOf(groupMode, r, t) ?? ''}
              />
            </div>
            <WindowPaginationFooter page={page + 1} pageSize={pageSize} shown={list.data.rows.length}
              hasMore={list.data.hasMore} onPageChange={(next) => setParam('page', String(next - 1))} onPageSizeChange={setPageSize} />
          </>
        )}
      </RecordSection>

      {mayLimit && (
        <details data-testid="qcr-approver-disclosure" className="group border-t">
          <summary className="cursor-pointer px-3 py-2.5 text-control font-medium">{t('approvers.disclosure', 'Reviewer settings')}</summary>
          <ApproverRolesSection />
        </details>
      )}
      {raiseOpen && <RaiseQuantityChangeDialog presetProjectId={projectId || undefined} onClose={() => setRaiseOpen(false)} onCreated={(id) => navigate(`/quantity-changes/${id}`)} />}
      {forecastFor && <ForecastDialog row={forecastFor} onClose={() => setForecastFor(null)} />}
      </div>
    </ListPage>
  );
};

/** FR-CHR-001: the Admin chooses which built-in roles may also review (approve or return) a request; none chosen = the usual approvers only. */
const ApproverRolesSection: React.FC = () => {
  const { t } = useTranslation('quantityChanges');
  const { toast } = useToast();
  const roleName = useBuiltInRoleName();
  const query = useQuantityChangeApproverRoles();
  const builtInRoles = useStoredOrgSwitch('builtInRoles');
  const { setApproverRoles } = useQuantityChangeMutations();
  const [draft, setDraft] = useState<string[] | null>(null);
  // Save sends the whole list, so the stored list must be known first: never a partial list over the saved one.
  const selected = draft ?? query.data ?? [];
  const toggle = (key: string, on: boolean) => setDraft(on ? [...selected, key] : selected.filter((k) => k !== key));
  const save = async () => {
    try {
      await setApproverRoles.mutateAsync(selected);
      setDraft(null);
      toast(t('approvers.saved', 'Reviewer roles saved'), '', 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };
  return (
    <RecordSection className="rounded-none border-0 border-t bg-transparent shadow-none ring-0 first:border-t-0" title={t('approvers.title', 'Who may review requests')} data-testid="qcr-approver-roles">
      <p className="mb-3 text-foreground">{t('approvers.help', 'Admin, Executive and Finance can always approve or return a request. Tick other roles that may too. Whoever raised, edited or submitted a request still cannot approve it.')}</p>
      {builtInRoles.data === false && (
        <p className="mb-3 text-foreground">
          {t('approvers.inactive', 'Saved reviewer roles only take effect when built-in roles are on.')}{' '}
          <Link className="underline" to={ORG_SETTINGS.builtInRoles.route}>
            {t('approvers.openSettings', 'Open built-in role settings')}
          </Link>
        </p>
      )}
      {query.isError ? (
        <ListState variant="error" title={t('approvers.error', 'The reviewer roles could not be loaded.')} onRetry={() => void query.refetch()} />
      ) : query.data === undefined ? (
        <ListState variant="loading" rows={2} />
      ) : (
        <>
          <ul className="grid gap-2 sm:grid-cols-2">
            {BUILT_IN_ROLES.filter((r) => r.tier === 'manager').map((r) => (
              <li key={r.key}>
                <Checkbox checked={selected.includes(r.key)} onChange={(on) => toggle(r.key, on)} label={roleName(r.key)}>{roleName(r.key)}</Checkbox>
              </li>
            ))}
          </ul>
          <div className="mt-3">
            <Button variant="primary" onClick={() => void save()} loading={setApproverRoles.isPending} disabled={draft === null}>{t('approvers.save', 'Save reviewer roles')}</Button>
          </div>
        </>
      )}
    </RecordSection>
  );
};

const ForecastDialog: React.FC<{ row: OverContractRow; onClose: () => void }> = ({ row, onClose }) => {
  const { t } = useTranslation('quantityChanges');
  const { toast } = useToast();
  const { recordForecast } = useQuantityChangeMutations();
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  // A decimal-comma locale types "1050,5"; the RPC takes the point form.
  const typed = readQuantity(quantity);
  const valid = /^\d+(\.\d{1,3})?$/.test(typed) && Number(typed) > 0;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) { focusFirstInvalid(); return; } // the message is at the field; nothing is sent
    try {
      await recordForecast.mutateAsync({ boqItemId: row.boq_item_id, quantity: typed, note: note.trim() || null });
      toast(t('over.forecastSaved', 'Forecast recorded'), `${row.item_code}`, 'success');
      onClose();
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setError(detail ? joinSentences(headline, detail) : headline);
    }
  };
  return (
    <EntityFormModal open title={t('over.forecastTitle', 'Forecast quantity at completion')} submitLabel={t('over.forecastSave', 'Save forecast')}
      onSubmit={(e) => void submit(e)} onClose={onClose} submitDisabled={quantity.trim() === ''} loading={recordForecast.isPending} submitError={error ? { headline: error } : null}>
      <p className="text-foreground">{row.item_code} · {row.description}</p>
      <TextField label={t('over.forecastLabel', { defaultValue: 'Expected final quantity ({{unit}})', unit: row.unit })} inputMode="decimal" value={quantity} onChange={setQuantity}
        error={quantity.trim() !== '' && !valid ? t('over.forecastInvalid', 'Enter a quantity above 0, up to 3 decimals.') : undefined} />
      <TextArea label={t('over.forecastNote', 'Note')} value={note} maxLength={500} onChange={setNote} />
    </EntityFormModal>
  );
};

export default QuantityChanges;

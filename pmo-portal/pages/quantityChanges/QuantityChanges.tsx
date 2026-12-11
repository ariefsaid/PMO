import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ListPage } from '@/src/components/templates/ListPage';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { TextArea, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useColumnVisibility } from '@/src/components/templates/table/useColumnVisibility';
import { ExportButton } from '@/src/components/export';
import { ListFilterChips } from '../lists/ListFilterChips';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { can } from '@/src/auth/policy';
import { useStoredOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useProjectPickerOptions } from '@/src/hooks/useProjects';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { BUILT_IN_ROLES } from '@/src/auth/builtInRoles';
import { useOverContract, useQuantityChangeApproverRoles, useQuantityChangeLimit, useQuantityChangeMutations, useQuantityChangeRequests } from '@/src/hooks/useQuantityChanges';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';
import { ORG_SETTINGS } from '@/src/lib/orgSettingsCatalogue';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import type { OverContractRow } from '@/src/lib/db/quantityChanges';
import type { RequestStatus } from '@/src/lib/quantityChangeRules';
import {
  QCR_STATUSES, quantityChangeColumns, quantityChangeFilterDefs, quantityChangeGroupOf,
  quantityChangeGroupOptions, quantityChangeViewOptions,
} from './list/quantityChangeListConfig';
import { RaiseQuantityChangeDialog } from './RaiseQuantityChangeDialog';

import { DataTable } from '@/src/components/templates/table';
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
  const filter = useMemo(() => ({ ...(status ? { status } : {}), ...(projectId ? { projectId } : {}) }), [status, projectId]);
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

  // The read is one page with `hasMore` and no exact total, so "Showing n of N" only speaks when
  // the page in hand IS the whole list; while more pages exist the pager carries the continuation.
  const completeOnOnePage = !list.isPending && !list.isError && !!list.data && !list.data.hasMore;

  return (
    <ListPage
      title={t('quantityChanges:title', 'Quantity change requests')}
      primaryAction={mayRaise ? <Button variant="primary" onClick={() => setRaiseOpen(true)}>{t('quantityChanges:newRequest', 'New request')}</Button> : null}
      // The read is one page with `hasMore`: there is no export-everything read yet (exception 2).
      exportImport={{
        content: <ExportButton rows={list.data?.rows ?? []} columns={columns} entity={t('quantityChanges:title', 'Quantity change requests')} />,
      }}
      viewsConfig={{
        options: quantityChangeViewOptions(t),
        value: status ?? '',
        onChange: (next) => setParam('status', next || null),
        ariaLabel: t('quantityChanges:list.status', 'Status'),
        semantics: 'toggle',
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
      showing={completeOnOnePage && list.data ? { shown: list.data.rows.length, total: list.data.rows.length } : undefined}
      mobileToolbarTestId="qcr-mobile-toolbar"
      desktopToolbarTestId="qcr-toolbar-row"
      mobileCountTestId="qcr-mobile-count"
    >
      <div className="space-y-6">
      <RecordSection title={t('quantityChanges:over.title', 'Over contract')} data-testid="qcr-over">
        {!projectId ? (
          <p className="text-muted-foreground">{t('quantityChanges:over.pickProject', 'Choose a project to see its contract lines')}</p>
        ) : over.isPending ? (
          <ListState variant="loading" rows={3} />
        ) : over.isError ? (
          <ListState variant="error" title={t('quantityChanges:over.error', "Couldn't load contract lines")} onRetry={() => void over.refetch()} />
        ) : over.data.length === 0 ? (
          <p className="text-muted-foreground">{t('quantityChanges:over.none', 'No contract line is over its contract quantity')}</p>
        ) : (
          <div className="overflow-x-auto" data-testid="qcr-over-list">
          <table className="block w-full text-control min-[1200px]:table min-[1200px]:min-w-[760px]">
            <thead className="sr-only text-muted-foreground min-[1200px]:table-header-group min-[1200px]:not-sr-only">
              <tr>
                <th scope="col" className="py-2 pr-4 text-left font-medium">{t('quantityChanges:over.item', 'Contract item')}</th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">{t('quantityChanges:over.contract', 'Contract')}</th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">{t('quantityChanges:over.measured', 'Progress / forecast')}</th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">{t('quantityChanges:over.excess', 'Over by')}</th>
                <th scope="col" className="py-2 text-left font-medium">{t('quantityChanges:over.actions', 'Actions')}</th>
              </tr>
            </thead>
            <tbody className="block divide-y divide-border min-[1200px]:table-row-group">
            {over.data.map((r) => {
              const figure = r.over_progress ? r.progress_quantity : (r.forecast_quantity ?? 0);
              return (
                <tr key={r.boq_item_id} className="grid gap-2 py-3 min-[1200px]:table-row" data-testid="qcr-over-row">
                  <td className="block min-[1200px]:table-cell min-[1200px]:py-2 min-[1200px]:pr-4"><span className="font-medium text-foreground">{r.item_code} · {r.description}</span> <StatusPill variant="warn">{t('quantityChanges:over.flag', 'Over contract')}</StatusPill></td>
                  <td className="block tabular-nums min-[1200px]:table-cell min-[1200px]:py-2 min-[1200px]:pr-4 min-[1200px]:text-right"><span className="min-[1200px]:sr-only">{t('quantityChanges:over.contract', 'Contract')} </span>{r.contract_quantity} {r.unit}</td>
                  <td className="block tabular-nums min-[1200px]:table-cell min-[1200px]:py-2 min-[1200px]:pr-4 min-[1200px]:text-right">
                    {t(`quantityChanges:over.kind.${r.over_progress ? 'progress' : 'forecast'}`)} {figure}
                    {r.over_progress && r.progress_source ? ` (${t(`quantityChanges:over.source.${r.progress_source}`)})` : ''}
                  </td>
                  <td className="block tabular-nums min-[1200px]:table-cell min-[1200px]:py-2 min-[1200px]:pr-4 min-[1200px]:text-right">{t('quantityChanges:over.overBy', { defaultValue: 'Over by {{quantity}} {{unit}}', quantity: Math.round((figure - r.contract_quantity) * 1000) / 1000, unit: r.unit })}</td>
                  <td className="block min-[1200px]:table-cell min-[1200px]:py-2"><div className="flex flex-wrap items-center gap-2">
                  {r.open_request_id && <Link to={`/quantity-changes/${r.open_request_id}`} className="text-primary-text hover:underline">{t('quantityChanges:over.openRequest', 'Open request')}</Link>}
                  {mayForecast && <Button variant="ghost" onClick={() => setForecastFor(r)}>{t('quantityChanges:over.recordForecast', 'Record forecast')}</Button>}
                  </div></td>
                </tr>
              );
            })}
            </tbody>
          </table>
          </div>
        )}
      </RecordSection>

      <RecordSection title={t('quantityChanges:list.title', 'Requests')} data-testid="qcr-requests">
        {list.isPending ? (
          <ListState variant="loading" rows={4} />
        ) : list.isError ? (
          <ListState variant="error" title={t('quantityChanges:list.error', "Couldn't load requests")} onRetry={() => void list.refetch()} />
        ) : list.data.rows.length === 0 ? (
          <p className="text-muted-foreground">{t('quantityChanges:list.empty', 'No quantity change requests yet')}</p>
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
            {(page > 0 || list.data.hasMore) && (
              <nav className="mt-3 flex items-center justify-end gap-2" aria-label={t('quantityChanges:list.pages', 'Pages')}>
                <Button variant="ghost" disabled={page === 0} onClick={() => setParam('page', String(page - 1))}>{t('quantityChanges:list.previous', 'Previous')}</Button>
                <Button variant="ghost" disabled={!list.data.hasMore} onClick={() => setParam('page', String(page + 1))}>{t('quantityChanges:list.next', 'Next')}</Button>
              </nav>
            )}
          </>
        )}
      </RecordSection>

      {mayLimit && <LimitSection />}
      {mayLimit && <ApproverRolesSection />}
      {raiseOpen && <RaiseQuantityChangeDialog presetProjectId={projectId || undefined} onClose={() => setRaiseOpen(false)} onCreated={(id) => navigate(`/quantity-changes/${id}`)} />}
      {forecastFor && <ForecastDialog row={forecastFor} onClose={() => setForecastFor(null)} />}
      </div>
    </ListPage>
  );
};

/** FR-QCR-021: the Admin sets the per-work-order limit; empty means none. The write is an Admin-only column grant. */
const LimitSection: React.FC = () => {
  const { t } = useTranslation('quantityChanges');
  const { toast } = useToast();
  const query = useQuantityChangeLimit();
  const { setLimit } = useQuantityChangeMutations();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? (query.data === null || query.data === undefined ? '' : String(query.data));
  const invalid = value.trim() !== '' && !/^[1-9]\d{0,5}$/.test(value.trim());
  const save = async () => {
    if (invalid) return;
    try {
      await setLimit.mutateAsync(value.trim() === '' ? null : Number(value.trim()));
      setDraft(null);
      toast(t('limit.saved', 'Limit saved'), '', 'success');
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };
  return (
    <RecordSection title={t('limit.title', 'Request limit')} data-testid="qcr-limit">
      <div className="flex flex-wrap items-end gap-3">
        <TextField label={t('limit.label', 'Limit per work order')} inputMode="numeric" value={value} onChange={setDraft}
          helper={t('limit.help', 'The most quantity change requests one work order may raise. Leave empty for no limit.')}
          error={invalid ? t('limit.invalid', 'A whole number of 1 or more') : undefined} />
        <Button variant="primary" onClick={() => void save()} loading={setLimit.isPending} disabled={invalid || draft === null}>{t('limit.save', 'Save limit')}</Button>
      </div>
    </RecordSection>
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
    <RecordSection title={t('approvers.title', 'Who may review requests')} data-testid="qcr-approver-roles">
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
        <ListState variant="error" title={t('approvers.error', "Couldn't load the reviewer roles")} onRetry={() => void query.refetch()} />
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
  const valid = /^\d+(\.\d{1,3})?$/.test(quantity.trim()) && Number(quantity) > 0;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    try {
      await recordForecast.mutateAsync({ boqItemId: row.boq_item_id, quantity: quantity.trim(), note: note.trim() || null });
      toast(t('over.forecastSaved', 'Forecast recorded'), `${row.item_code}`, 'success');
      onClose();
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setError(detail ? joinSentences(headline, detail) : headline);
    }
  };
  return (
    <EntityFormModal open title={t('over.forecastTitle', 'Forecast quantity at completion')} submitLabel={t('over.forecastSave', 'Save forecast')}
      onSubmit={(e) => void submit(e)} onClose={onClose} submitDisabled={!valid} loading={recordForecast.isPending} submitError={error ? { headline: error } : null}>
      <p className="text-foreground">{row.item_code} · {row.description}</p>
      <TextField label={t('over.forecastLabel', { defaultValue: 'Expected final quantity ({{unit}})', unit: row.unit })} inputMode="decimal" value={quantity} onChange={setQuantity} />
      <TextArea label={t('over.forecastNote', 'Note')} value={note} maxLength={500} onChange={setNote} />
    </EntityFormModal>
  );
};

export default QuantityChanges;

import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { useDebouncedUrlFilters } from '@/src/hooks/useDebouncedUrlFilters';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { listCountText } from '@/src/lib/ui/listCount';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { useColumnVisibility } from '@/src/components/templates/table/useColumnVisibility';
import { ExportAllButton } from '@/src/components/export';
import { ListFilterChips } from '@/pages/lists/ListFilterChips';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { useIncidentsPage, useIncidentsExportAll, useIncidentMutations, useAssigneeOptions } from '@/src/hooks/useIncidents';
import { useProjectOptions } from '@/src/hooks/useFkOptions';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useIssueClosingReportSettings } from '@/src/hooks/useIssueClosingReport';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { trackFilterApplied } from '@/src/lib/analytics';
import { INCIDENTS_PAGE_SIZE, type IncidentRow } from '@/src/lib/db/incidents';
import { NEXT_STATUS, transitionCopy as getTransitionCopy, type AdvanceStatus } from '@/src/lib/incidents/transitions';
import { needsCloseProof } from '@/src/lib/incidents/overdue';
import { IncidentFormModal } from '@/components/IncidentFormModal';
import {
  incidentColumns, incidentFilterDefs, incidentGroupOf, incidentGroupOptions, incidentViewOptions,
} from './list/incidentListConfig';

import { DataTable, type RowMenuItem } from '@/src/components/templates/table';
import { usePageSize } from '@/src/hooks/usePageSize';
/**
 * `/incidents` on the assembled list block (#3278, #3284 phase B): the block draws the header, the search, the
 * view pills, the chips, the Group control, the Columns chooser, "Showing n of N" and the pager; this module
 * keeps the page's own reads, row actions and states. RLS scopes the row set; `can()` is UX only.
 */

// Severity (`severityVariant`) tints come from the single status registry (`src/lib/status/statusVariants.ts`).
// Per the Freed-Blue Status Rule, Low = neutral, Medium/High = amber `warn`, Critical = red `lost`; Open =
// neutral grey `progress` (NOT the action-blue), Investigating = `progress`, Closed = neutral. The distinct
// LABEL carries identity (never colour-only).
//
// The workflow transition machinery (NEXT_STATUS / TRANSITION_COPY) lives in the shared
// `src/lib/incidents/transitions.ts` so the list and the `/incidents/:id` detail page (CW-4a) advance the
// lifecycle the same way; the File/Edit form is the shared `IncidentFormModal`.

/** Pending status transition (drives the confirm dialog). */
interface TransitionTarget {
  incident: IncidentRow;
  to: AdvanceStatus;
}

/** The pill strip's option count, for the `filter_applied` analytics payload (2026-07-13 wiring plan). */
const VIEW_PILL_COUNT = 5;

export interface IncidentsListProps {
  /** A record's own incidents: its project and/or work order (#3283). Unscoped = the whole /incidents list. */
  scope?: { projectId?: string; workOrderId?: string };
  embedded?: boolean;
  onCountChange?: (count: number | null) => void;
}

export const IncidentsList: React.FC<IncidentsListProps> = ({ scope, embedded = false, onCountChange }) => {
  const { t: tStatus } = useTranslation('status');
  const { t } = useTranslation('incidents');
  const may = usePermission();
  const { realRole } = useEffectiveRole();
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { create, update, transition, remove } = useIncidentMutations();
  const exportAll = useIncidentsExportAll();
  const { data: assigneeOptions } = useAssigneeOptions();
  const { data: closingReportSettings } = useIssueClosingReportSettings();

  // R2: page joins q/status in the URL so Back/refresh return to the same page; page 1 (the
  // default) stays out of the URL. Filter resets ride the filter's own history entry (replace)
  // and batch with the filter write — react-router 8 does not queue same-tick param writes.
  const { values, setFilters, clear, search: searchInput, setSearch } = useDebouncedUrlFilters(['q', 'status', 'due', 'page', 'project', 'groupBy'], { page: '' });
  const statusFilter = values.status as IncidentRow['status'] | '';
  const search = values.q;
  const overdueOnly = values.due === 'overdue';
  const page = Math.max(1, Number.parseInt(values.page || '1', 10) || 1);
  const [pageSize, setPageSize] = usePageSize(INCIDENTS_PAGE_SIZE);
  const setPage = useCallback((next: number, options?: { replace?: boolean }) =>
    setFilters({ page: next > 1 ? String(next) : '' }, options), [setFilters]);

  const projectId = scope?.projectId || values.project || undefined;
  const workOrderId = scope?.workOrderId;
  const isScoped = Boolean(scope?.projectId || scope?.workOrderId);
  const { list, allTotal } = useIncidentsPage({
    page,
    pageSize,
    status: statusFilter || undefined,
    search: search.trim() || undefined,
    overdue: overdueOnly || undefined,
    projectId,
    workOrderId,
  });
  const { data, isPending, isError, isPlaceholderData, refetch } = list;
  const workOrders = useProjectWorkOrders(scope?.projectId ?? '', Boolean(scope?.projectId));
  const workOrderLabels = useMemo(() => new Map((workOrders.data ?? []).map((workOrder) => [
    workOrder.id,
    workOrder.wo_number ? `${workOrder.wo_number} · ${workOrder.title}` : workOrder.title,
  ])), [workOrders.data]);
  useEffect(() => {
    onCountChange?.(isPlaceholderData ? null : allTotal ?? null);
  }, [allTotal, isPlaceholderData, onCountChange]);
  const rows = data?.rows;
  const total = data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  // Deleting the last row of the last page leaves an empty page behind: step back (a correction,
  // not a choice — it replaces so Back keeps the page the user actually came from). setPage's
  // identity changes every render by design (URL-backed filter setters are render-local); the
  // guard stops the write once page ≤ lastPage, so a per-render re-run is harmless.
  useEffect(() => {
    if (data && !isPlaceholderData && page > lastPage) setPage(lastPage, { replace: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- setPage's identity changes every render by design (URL-backed filter setters are render-local); the guard stops the write once page ≤ lastPage, so a per-render re-run is harmless.
  }, [data, isPlaceholderData, page, lastPage]);

  // Modal: null = closed; { incident: null } = create; { incident } = edit.
  const [formTarget, setFormTarget] = useState<{ incident: IncidentRow | null } | null>(null);
  const [transitionTarget, setTransitionTarget] = useState<TransitionTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<IncidentRow | null>(null);
  const groupMode = ['status', 'severity', 'assignee'].includes(values.groupBy) || (scope?.projectId && values.groupBy === 'workOrder') ? values.groupBy : 'none';
  const setGroupMode = (next: string) => setFilters({ groupBy: next === 'none' ? '' : next });

  // ANY member may file (reporter server-stamped). Manager-only investigate/close + edit.
  const canCreate = may('create', 'incident');
  const canEdit = may('edit', 'incident');
  const canTransition = may('transition', 'incidentClose');
  const canDelete = may('delete', 'incident');
  const canRowWrite = canEdit || canTransition || canDelete;

  // ── States ──────────────────────────────────────────────────────────────
  const state: 'loading' | 'empty' | 'error' | undefined = isPending || (isPlaceholderData && !rows?.length)
    ? 'loading'
    : isError || !data
      ? 'error'
      : !isPlaceholderData && allTotal === 0
        ? 'empty'
        : undefined;

  const assigneeName = useMemo(
    () => new Map((assigneeOptions ?? []).map((option) => [option.value, option.label])),
    [assigneeOptions],
  );
  const columns = useMemo(() => incidentColumns({ t, tStatus, assigneeName }), [t, tStatus, assigneeName]);
  const columnVisibility = useColumnVisibility('incidents', columns, currentUser?.id);

  const projectOptions = useProjectOptions();
  const filterDefs = useMemo(() => (isScoped ? [] : incidentFilterDefs(t, projectOptions.data ?? [])), [isScoped, t, projectOptions.data]);
  const groupOptions = useMemo(() => [
    ...incidentGroupOptions(t),
    ...(scope?.projectId ? [{ value: 'workOrder', label: `${t('groupBy.label', { defaultValue: 'Group by' })}: ${t('groupBy.workOrder', 'SPK')}` }] : []),
  ], [scope?.projectId, t]);
  // Not yet answered, failed, or answered without this record: three different words, never a raw id.
  const recovery = lookupRecovery(workOrders);
  const missingWorkOrderLabel = workOrders.isError ? t('groupBy.unavailable', 'SPK unavailable')
    : workOrders.isPending ? t('groupBy.loading', 'Loading SPK…')
    : t('groupBy.notFound', 'SPK not found');
  const groupOf = (mode: string, i: IncidentRow): string => mode === 'workOrder'
    ? (i.work_order_id ? workOrderLabels.get(i.work_order_id) ?? missingWorkOrderLabel : t('groupBy.noWorkOrder', 'No SPK'))
    : incidentGroupOf(mode, i, tStatus, assigneeName) ?? '';

  // One active view: a workflow state, the overdue segment, or the whole list. The strip's pill
  // writes its own URL key and clears the others — the read carries one narrowing at a time.
  const viewValue = statusFilter || (overdueOnly ? 'overdue' : '');
  const onViewChange = useCallback((next: string) => {
    const status = next === 'overdue' ? '' : next;
    const due = next === 'overdue' ? 'overdue' : '';
    // One batched write (react-router 8 does not queue same-tick setSearchParams calls): the
    // new pill pushes its own history entry and the reset to page 1 rides along.
    setFilters({ status, due, page: '' });
    trackFilterApplied('status', VIEW_PILL_COUNT, 'incidents');
  }, [setFilters]);

  const rowMenu = useCallback((i: IncidentRow): RowMenuItem[] => {
    const items: RowMenuItem[] = [];
    const next = NEXT_STATUS[i.status];
    if (canTransition && next) {
      items.push({
        label: getTransitionCopy(t, next).menu,
        // A High or Critical issue closes with a photo: open its page, where the close form takes one.
        onClick: () => (next === 'Closed' && needsCloseProof(i.severity) ? navigate(`/incidents/${i.id}`) : setTransitionTarget({ incident: i, to: next })),
      });
    }
    if (canEdit) items.push({ label: t('action.edit', 'Edit'), onClick: () => setFormTarget({ incident: i }) });
    if (canDelete) items.push({ label: t('action.delete', 'Delete'), onClick: () => setDeleteTarget(i), danger: true });
    return items;
  }, [canTransition, canEdit, canDelete, navigate, t]);

  // A row only carries a menu when THIS row has at least one permitted action;
  // a Closed incident for a non-Admin manager has none → no empty `⋯`.
  const rowMenuOrNone = useCallback((i: IncidentRow): RowMenuItem[] | undefined => {
    const items = rowMenu(i);
    return items.length ? items : undefined;
  }, [rowMenu]);

  const onTransitionConfirm = async () => {
    if (!transitionTarget) return;
    const { incident, to } = transitionTarget;
    try {
      await transition.mutateAsync({ id: incident.id, status: to });
      toast(
        to === 'Closed' ? t('toast.closed', 'Incident closed') : t('toast.started', 'Investigation started'),
        incident.type,
        'success',
      );
      setTransitionTarget(null);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };

  const onDeleteConfirm = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    try {
      await remove.mutateAsync(target.id);
      toast(t('toast.deleted', 'Incident deleted'), target.type, 'success');
      setDeleteTarget(null);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
      setDeleteTarget(null);
    }
  };

  const transitionCopy = transitionTarget ? getTransitionCopy(t, transitionTarget.to) : null;

  return (
    <ListPage
      resultsPending={isPlaceholderData}
      embedded={embedded}
      headingLevel={embedded ? 2 : 1}
      // Inside a project the list IS that project's incidents (AC-3283); inside one SPK it is the SPK's,
      // where the tab already names the record and the plain title is the honest one.
      title={scope?.projectId && !scope?.workOrderId ? t('projectScope', 'Project incidents') : t('title', 'Incidents')}
      count={allTotal}
      toolbarCount={!isPending && !isError && !isPlaceholderData && allTotal !== undefined
        ? listCountText(t, { shown: total, total: allTotal, noun: t('countNoun', { count: allTotal, defaultValue_one: 'incident', defaultValue_other: 'incidents' }) })
        : undefined}
      primaryAction={
        closingReportSettings?.enabled ? (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={() => navigate('/incidents/closing-time')}
              data-testid="incidents-closing-report-btn"
            >
              <Icon name="reports" />
              {t('viewClosingReport', 'Closing-time report')}
            </Button>
            {canCreate && (
              <Button variant="primary" onClick={() => setFormTarget({ incident: null })}>
                <Icon name="plus" />
                {t('file', 'File incident')}
              </Button>
            )}
          </div>
        ) : canCreate ? (
          <Button variant="primary" onClick={() => setFormTarget({ incident: null })}>
            <Icon name="plus" />
            {t('file', 'File incident')}
          </Button>
        ) : null
      }
      // #1991: the page holds ONE server page; Export still delivers EVERY incident matching
      // the current status/search, read at click time.
      exportImport={{
        content: (
          <ExportAllButton
            entity="Incidents"
            columns={columns}
            hasRows={total > 0}
            fetchRows={() => exportAll.mutateAsync({ status: statusFilter || undefined, search: searchInput.trim() || undefined, overdue: overdueOnly || undefined, projectId, workOrderId })}
          />
        ),
      }}
      searchConfig={{
        value: searchInput,
        onChange: setSearch,
        placeholder: t('search', 'Search incidents'),
        ariaLabel: t('search', 'Search incidents'),
        // search_used analytics (2026-07-13 wiring plan): the SearchMini reports through the block.
        searchSurface: 'incidents-list',
        module: 'incidents',
        resultCount: total,
      }}
      viewsConfig={{
        options: incidentViewOptions(t, tStatus),
        value: viewValue,
        onChange: onViewChange,
        ariaLabel: t('filterByStatus', 'Filter by status'),
        semantics: 'toggle',
      }}
      filterBuilder={isScoped ? undefined : (
        <ListFilterChips
          defs={filterDefs}
          values={{ project: values.project }}
          onChange={(next) => setFilters({ project: next.project ?? '', page: '' })}
          testId="incidents-filter-chips"
        />
      )}
      groupConfig={{
        label: t('groupBy.label', { defaultValue: 'Group by' }),
        value: groupMode,
        onChange: (next) => setGroupMode(next),
        options: groupOptions,
      }}
      columnsConfig={columnVisibility.columnsConfig}
      showing={allTotal !== undefined ? { shown: total, total: allTotal } : undefined}
      mobileToolbarTestId="incidents-mobile-toolbar"
      desktopToolbarTestId="incidents-toolbar-row"
      mobileCountTestId="incidents-mobile-count"
    >
      {/* Body */}
      {state === 'loading' && (
        <ListState variant="loading" shape="table" columns={5} rows={6} framed />
      )}

      {state === 'error' && (
        <ListState
          variant="error"
          title={t('error.title', "Couldn't load incidents")}
          sub={t('error.sub', 'The request failed. Check your connection and try again.')}
          onRetry={() => refetch()}
        />
      )}

      {state === 'empty' && (
        <ListState
          variant="empty"
          icon="alert"
          title={t('empty.title', 'No incidents reported')}
          sub={t('empty.sub', 'When something goes wrong on a project or site, file it here so it can be investigated and closed out.')}
          stateId="incidents-empty"
          role={realRole ?? undefined}
          module="incidents"

        />
      )}

      {state === undefined && groupMode === 'workOrder' && recovery.visible && (
        <div role="status" className="flex items-center gap-2 px-1 pb-2 text-sm text-muted-foreground">
          <span>{recovery.retrying ? t('groupBy.loading', 'Loading SPK…') : t('groupBy.loadFailed', "Couldn't load SPK names.")}</span>
          <Button variant="outline" size="sm" {...recovery.button}>
            {t('groupBy.retry', 'Retry')}
          </Button>
        </div>
      )}

      {state === undefined && (
        <DataTable<IncidentRow>
          rows={rows ?? []}
          rowKey={(i) => i.id}
          columns={columns}
          hiddenColumns={columnVisibility.hiddenColumns}
          groupBy={groupMode === 'none' ? undefined : (i) => groupOf(groupMode, i)}
          // CW-4a: rows now OPEN the routable `/incidents/:id` detail page (they were inert — a
          // functional dead-end). Create/edit-in-modal are unchanged; only the row-open behavior
          // is added. RLS scopes which records the detail page can read.
          onActivate={(i) => navigate(`/incidents/${i.id}`)}
          rowHref={(i) => `/incidents/${i.id}`}
          rowLabel={(i) => t('openRow', 'Open {{type}}', { type: i.type })}
          rowMenu={canRowWrite ? rowMenuOrNone : undefined}
          pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }}
          total={total}
          state={(rows ?? []).length === 0 ? 'empty' : undefined}
          emptyTitle={t('empty.noMatchTitle', 'No incidents match your filters')}
          emptySub={t('empty.noMatchSub', 'Try a different status or clear the search.')}
          emptyAction={{ label: t('action.clearFilters', 'Clear filters'), onClick: () => clear() }}
          tableId="incidents"
        />
      )}

      {/* File / edit incident modal */}
      {formTarget && (
        <IncidentFormModal
          incident={formTarget.incident}
          defaultProjectId={scope?.projectId || values.project || undefined}
          onClose={() => setFormTarget(null)}
          onCreate={(input) => create.mutateAsync(input)}
          onCreated={(_row, input) => {
            toast(t('toast.filed', 'Incident filed'), input.type, 'success');
            setFormTarget(null);
          }}
          onUpdate={async (id, input) => {
            await update.mutateAsync({ id, input });
            toast(t('toast.updated', 'Incident updated'), input.type, 'success');
            setFormTarget(null);
          }}
          onError={(err) => {
            const { headline, detail } = classifyMutationError(err);
            toast(headline, detail, 'warning');
          }}
        />
      )}

      {/* Status transition confirm (default tone — a state-machine move, not destructive) */}
      <ConfirmDialog
        open={!!transitionTarget}
        tone="default"
        title={
          transitionTarget && transitionCopy
            ? transitionCopy.title(transitionTarget.incident.type)
            : t('transition.advance', 'Advance incident?')
        }
        description={transitionCopy?.body ?? ''}
        confirmLabel={transitionCopy?.confirm ?? t('transition.confirm', 'Confirm')}
        loading={transition.isPending}
        onConfirm={onTransitionConfirm}
        onCancel={() => setTransitionTarget(null)}
      />

      {/* Delete confirm (destructive tone) */}
      <ConfirmDialog
        open={!!deleteTarget}
        tone="destructive"
        title={deleteTarget ? t('delete.title', 'Delete {{type}}?', { type: deleteTarget.type }) : t('delete.titleFallback', 'Delete incident?')}
        description={t('delete.body', "This permanently removes the incident report. This can't be undone; consider closing it instead to keep the audit trail.")}
        confirmLabel={t('delete.confirm', 'Delete incident')}
        loading={remove.isPending}
        onConfirm={onDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />
    </ListPage>
  );
};

export default IncidentsList;

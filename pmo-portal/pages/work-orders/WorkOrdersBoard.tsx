import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { useFeature } from '@/src/auth/useFeature';
import { useTranslation } from 'react-i18next';
import {
  Button, buttonClasses, Icon, DataTable, ListPage, ProgressBar, StatusPill, cycleSort, sortTableRows,
  useColumnVisibility, useUrlFilters,
  type Column, type SortState,
} from '@/src/components/ui';
import type { PaginationState } from '@/src/components/ui/PaginationFooter';
import { Filters } from '@/src/components/reui/filters/filters';
import { ExportButton } from '@/src/components/export/ExportButton';
import { useTerms } from '@/src/lib/i18n/terms';
import { statusLabel } from '@/src/lib/status/statusMap';
import { formatDay, formatTableMoney } from '@/src/lib/format';
import { planVariance } from '@/src/lib/workOrderPlanVsActual';
import { useWorkOrderDashboard } from '@/src/hooks/useWorkOrderDashboard';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';
import { WorkOrderProjectPanels } from './WorkOrderProjectPanels';
import { WorkOrderImport } from '../project-detail/WorkOrderImport';
import { NewWorkOrderModal } from './NewWorkOrderModal';
import { useWorkOrderProjectChoices } from '@/src/hooks/useWorkOrderProjectChoices';
import { dropBlankColumns } from '@/src/components/ui/dataTableColumns';
import {
  ALL_VIEW, WORK_ORDERS_LIST_ID, applyWorkOrderListView, workOrderDisciplines, workOrderFilterFields,
  workOrderImportProject, workOrderProjects, workOrderSortValue, workOrderSummaryConfig, workOrderViewOptions,
  EMPTY_WORK_ORDER_LIST_VIEW,
} from './workOrdersListView';
import { builderLabels } from '../projects/ProjectFilterBuilder';

const FILTER_KEYS = ['q', 'status', 'project', 'discipline'] as const;

/**
 * The work-order dashboard (#2805): every work order the reader may see, or one project's on its Work orders tab, with
 * the figures its own page computes (progress, direct cost against budget, billed, open and late steps). A row opens the
 * work order. Money appears only where the work-order page shows it to the same role (invoice view right for billing,
 * plan view right for cost); the reads are a fixed set, never one per row.
 *
 * #3278: what a pill, a chip or a summary figure does to the rows is the list block's configuration
 * (workOrdersListView), so the module list and a project's tab cannot drift apart.
 */

export const WorkOrdersBoard: React.FC<{ projectId?: string }> = ({ projectId }) => {
  const { t } = useTranslation('workOrders');
  const { t: ts } = useTranslation();
  const terms = useTerms();
  const navigate = useNavigate();
  const { values, setFilters, clear } = useUrlFilters(FILTER_KEYS);
  // Walk M8: work in hand (the company's order book in months) is reached from the work orders, for the roles its route admits.
  const may = usePermission();
  const { currentUser } = useAuth();
  const revenueOn = useFeature('revenue');
  const workInHand = !projectId && revenueOn && may('view', 'workInHand')
    ? <Link to="/finance/work-in-hand" className={buttonClasses('outline')} data-testid="work-orders-work-in-hand">{t('all.workInHand', 'Work in hand')}</Link>
    : undefined;

  // Create (the Work orders page and one project's tab share it): the form opens here, the project is chosen in it or, from a project's tab, preset.
  const canCreate = may('create', 'workOrder');
  const [creating, setCreating] = useState(false);
  // The project list is read when the form is asked for, not when the page opens: the page itself shows none of it.
  const projectChoices = useWorkOrderProjectChoices(canCreate && creating);
  useEffect(() => { if (creating && projectChoices.isError) setCreating(false); }, [creating, projectChoices.isError]);
  const newButton = canCreate ? (
    <Button id="new-work-order" variant="primary" onClick={() => setCreating(true)} disabled={creating && !projectChoices.data}>
      <Icon name="plus" />
      {t('new.action', 'New work order')}
    </Button>
  ) : undefined;

  // Cost reads follow the projects in view, so the project filter is applied before the reads are chosen.
  const all = useWorkOrderDashboard(projectId, values.project ? [values.project] : undefined);
  const { rows, canBilling, costState, disciplines } = all;

  const filtered = useMemo(() => applyWorkOrderListView(rows, {
    q: values.q, status: values.status, project: values.project, discipline: values.discipline,
  }), [rows, values.q, values.status, values.project, values.discipline]);

  const projects = useMemo(() => workOrderProjects(rows), [rows]);
  const usedDisciplines = useMemo(() => workOrderDisciplines(rows, disciplines), [rows, disciplines]);

  const viewOptions = workOrderViewOptions(t, ts, { costShown: costState === 'shown' });
  const filterFields = workOrderFilterFields(t, { projects, disciplines: usedDisciplines, showProject: !projectId });

  const pendingMark = all.figuresPending ? '…' : '—';
  const columns = useMemo<Column<DashboardRow>[]>(() => [
    { key: 'number', header: t('all.col.workOrder', 'Work order'), kind: 'primary', rowHeader: true,
      // A work order with no number leads with its title, so unnumbered rows do not all read the same.
      cell: (r) => r.wo_number ?? <span className="line-clamp-2" title={r.title}>{r.title}</span>,
      secondaryCell: (r) => (r.wo_number ? <span className="line-clamp-2" title={r.title}>{r.title}</span> : null), size: 200,
      primaryTitle: (r) => `${r.wo_number ?? ''} ${r.title}`.trim(), exportValue: (r) => r.wo_number ?? '' },
    ...(projectId ? [] : [{ key: 'project', header: t('project', 'Project'), size: 200, cell: (r: DashboardRow) => (r.project_name ? <span className="line-clamp-2" title={r.project_name}>{r.project_name}</span> : '—'), exportValue: (r: DashboardRow) => r.project_name ?? '' }]),
    { key: 'status', header: t('common:projects.columns.status', 'Status'), kind: 'status', size: 122, cell: (r) => <StatusPill record="workOrder" state={r.status} />,
      exportValue: (r) => statusLabel('workOrder', r.status, ts) },
    { key: 'progress', header: t('all.col.progress', 'Progress'), kind: 'percent', size: 96, keepWhenBlank: true,
      cell: (r) => r.progress === null ? pendingMark : (
        <span className="flex items-center justify-end gap-2" data-testid={`wo-progress-${r.id}`}>
          <ProgressBar value={r.progress} tone="primary" compact widthless className="w-14" aria-label={t('all.col.progress', 'Progress')} />
          <span className="w-10 text-right tabular-nums">{Math.round(r.progress)}%</span>
        </span>
      ),
      exportValue: (r) => (r.progress === null ? '' : Math.round(r.progress)), exportType: 'number' },
    ...(costState === 'shown' ? [{ key: 'cost', header: t('all.col.cost', 'Direct cost'), kind: 'money' as const, size: 176, keepWhenBlank: true,
      cell: (r: DashboardRow) => !r.cost || r.cost.direct === null ? pendingMark : <span data-testid={`wo-cost-${r.id}`}>{formatTableMoney(r.cost.direct, r.cost.currency)}</span>,
      exportValue: (r: DashboardRow) => r.cost?.direct ?? '', exportType: 'number' as const },
    { key: 'costBasis', header: t('all.col.costBasis', 'Budget / overrun'), kind: 'money' as const, size: 208,
      cell: (r: DashboardRow) => {
        if (!r.cost || r.cost.direct === null) return pendingMark;
        const v = planVariance(r.cost.plan, r.cost.direct);
        return v.state === 'over'
          ? <span className="text-destructive-text">{t('all.costOver', 'Over budget by {{amount}}', { amount: formatTableMoney(v.by, r.cost.currency) })}</span>
          : r.cost.plan !== null ? t('all.costBudget', 'Budget {{amount}}', { amount: formatTableMoney(r.cost.plan, r.cost.currency) }) : '—';
      },
      exportValue: (r: DashboardRow) => {
        if (!r.cost || r.cost.direct === null) return '';
        const variance = planVariance(r.cost.plan, r.cost.direct);
        return variance.state === 'over' ? variance.by : r.cost.plan ?? '';
      }, exportType: 'number' as const }] : []),
    ...(canBilling ? [{ key: 'value', header: t('all.tile.orderValue', 'Order value'), kind: 'money' as const, size: 176, cell: (r: DashboardRow) => r.billing?.complete ? formatTableMoney(r.billing.orderNet, r.billing.currency) : pendingMark, exportValue: (r: DashboardRow) => r.billing?.complete ? r.billing.orderNet : '' }] : []),
    ...(canBilling ? [{ key: 'billed', header: t('all.col.billed', 'Billed'), kind: 'money' as const, size: 176, keepWhenBlank: true,
      cell: (r: DashboardRow) => (!r.billing ? pendingMark : !r.billing.complete ? t('all.cannotTotal', "Can't total")
        : <span data-testid={`wo-billed-${r.id}`} className="tabular-nums whitespace-nowrap">{formatTableMoney(r.billing.invoiced, r.billing.currency)}</span>),
      exportValue: (r: DashboardRow) => (r.billing?.complete ? r.billing.invoiced : ''), exportType: 'number' as const }] : []),
    { key: 'missing', header: t('missing.title', 'Still missing'), align: 'num', size: 118,
      cell: (r) => (r.openSteps === 0 && r.late === 0 ? '—' : (
        <span className="block text-right tabular-nums" data-testid={`wo-missing-${r.id}`}>
          {r.openSteps > 0 && <span className="block whitespace-nowrap">{t('all.openSteps', '{{count}} open', { count: r.openSteps })}</span>}
          {r.late > 0 && <span className="block whitespace-nowrap font-medium text-warning-foreground">{t('all.late', '{{count}} late', { count: r.late })}</span>}
        </span>
      )) },
    { key: 'end', header: t('all.col.end', 'End'), kind: 'date', align: 'num', size: 108, cell: (r) => (r.end_date ? <span className="whitespace-nowrap">{formatDay(r.end_date)}</span> : '—'),
      exportValue: (r) => r.end_date ?? '', exportType: 'date' },
  ], [t, ts, projectId, costState, canBilling, pendingMark]);
  // #3278: every column header sorts and every column can be hidden; both read the column's own key,
  // so a new column is sortable and choosable the moment it is declared.
  const tableColumns = useMemo<Column<DashboardRow>[]>(() => columns.map((column) => ({
    ...column,
    label: column.label ?? (typeof column.header === 'string' ? column.header : column.key),
    sortKey: column.key,
    sortValue: (row: DashboardRow) => workOrderSortValue(row, column.key),
  })), [columns]);

  // The dashboard's head: money for the work orders in scope (one currency only; a second would need a second line per
  // figure), then the two exceptions as counts that filter the table. Scope = the project (tab or filter), not the search.
  const mobileColumns = useMemo(() => dropBlankColumns(columns, filtered, undefined, !all.isPending)
    .filter((column) => !['number', 'project', 'status'].includes(column.key)), [columns, filtered, all.isPending]);

  const scoped = useMemo(() => (values.project ? rows.filter((r) => r.project_id === values.project) : rows), [rows, values.project]);
  // #3278: the strip's figures — the money the reader may see, then the two exceptions that filter the
  // table — are the list block's configuration (workOrdersListView), so the tab and the module list agree.
  // Import needs ONE project: this tab's, or the Project chip's on the module list (floor doc §3).
  // The wizard is pinned to the project's currency, so the import appears only when the rows agree on one.
  const importProject = workOrderImportProject(projectId, { ...EMPTY_WORK_ORDER_LIST_VIEW, project: values.project });
  const importCurrency = useMemo(() => {
    if (!importProject) return null;
    const currencies = new Set(scoped.flatMap((row) => [row.cost?.currency, row.billing?.currency]).filter((c): c is string => Boolean(c)));
    return currencies.size === 1 ? [...currencies][0] : null;
  }, [importProject, scoped]);

  const summary = useMemo(() => workOrderSummaryConfig(scoped, t, {
    canBilling,
    costShown: costState === 'shown',
    activeView: values.status,
    onView: (view) => setFilters({ status: view }),
  }), [scoped, canBilling, costState, values.status, setFilters, t]);

  // #3278: sort and column visibility are the block's, per person per list.
  const [sort, setSort] = useState<SortState | undefined>(undefined);
  const onSort = useCallback((key: string) => setSort((current) => cycleSort(current, key)), []);
  const columnVisibility = useColumnVisibility(WORK_ORDERS_LIST_ID, tableColumns, currentUser?.id);
  const sorted = useMemo(() => (sort ? sortTableRows(filtered, tableColumns, sort) : filtered), [filtered, sort, tableColumns]);
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(sorted.length / pageSize)));
  const pageRows = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const pagination: PaginationState = { page: currentPage, pageSize, onPageChange: setPage };

  const state = all.isPending ? 'loading' : all.isError ? 'error' : filtered.length === 0 ? 'empty' : undefined;
  return (
    <ListPage
      embedded={Boolean(projectId)}
      title={terms.clientWorkOrder}
      headingLevel={projectId ? 2 : 1}
      count={all.isPending ? undefined : rows.length}
      primaryAction={newButton}
      headerSecondaryActions={workInHand}
      summary={rows.length > 0 ? summary : undefined}
      exportImport={{
        content: <>
          <ExportButton rows={sorted} columns={tableColumns} entity="WorkOrders" />
          {importProject && importCurrency && <WorkOrderImport projectId={importProject} currency={importCurrency} />}
        </>,
      }}
      viewsConfig={{
        options: viewOptions,
        value: values.status,
        onChange: (view) => setFilters({ status: view }),
        ariaLabel: t('all.filter.status', 'Filter by status'),
        semantics: 'tabs',
      }}
      searchConfig={{
        value: values.q,
        onChange: (value) => setFilters({ q: value }),
        placeholder: t('all.searchShort', 'Search'),
        ariaLabel: t('all.search', 'Search by number, title or project'),
        searchSurface: 'work-orders-list',
        module: 'work-orders',
        resultCount: filtered.length,
      }}
      filterBuilder={filterFields.length === 0 ? undefined : (
        <div data-testid="work-orders-filter-builder" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <Filters<string>
            fields={filterFields}
            size="sm"
            labels={builderLabels(t)}
            onQueryChange={(next) => {
              const state = { project: ALL_VIEW, discipline: ALL_VIEW };
              for (const node of next.rules) {
                if (node.type !== 'rule' || node.negated) continue;
                const value = Array.isArray(node.value) ? node.value[0] : node.value;
                if (typeof value !== 'string') continue;
                if (node.path[0] === 'project') state.project = value;
                if (node.path[0] === 'discipline') state.discipline = value;
              }
              setFilters(state);
            }}
          />
          {(values.project || values.discipline) && <button type="button" onClick={clear}
            className="touch-target shrink-0 whitespace-nowrap text-sm font-semibold text-primary-text underline-offset-2 hover:underline">
            {t('common:ui.filterBar.clear', 'Clear all')}
          </button>}
        </div>
      )}
      columnsConfig={columnVisibility.columnsConfig}
      showing={{ shown: filtered.length, total: rows.length }}
      mobileOptionsLabel={t('ui:table.options', 'Options')}
      mobileToolbarTestId="work-orders-mobile-toolbar"
      desktopToolbarTestId="work-orders-toolbar-row"
      mobileCountTestId="work-orders-mobile-count"
    >
      <DataTable<DashboardRow>
        rows={pageRows}
        total={sorted.length}
        pagination={pagination}
        columns={tableColumns}
        hiddenColumns={columnVisibility.hiddenColumns}
        sort={sort}
        onSort={onSort}
        mobileCardTitle={(row) => <div className="space-y-1.5">
          <span className="block font-semibold">{row.wo_number ?? row.title}</span>
          {row.wo_number && <span className="block text-control text-muted-foreground">{row.title}</span>}
          {!projectId && <span className="block text-control text-muted-foreground">{row.project_name ?? '—'}</span>}
          <StatusPill record="workOrder" state={row.status} />
        </div>}
        mobileCardDetails={(row) => <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 text-control">
          {mobileColumns.map((column) => <React.Fragment key={column.key}>
            <dt className="text-muted-foreground">{column.header}</dt>
            <dd className="min-w-0 text-right tabular-nums">{column.cell(row)}</dd>
          </React.Fragment>)}
        </dl>}
        rowKey={(r) => r.id}
        rowHref={(r) => `/work-orders/${r.id}`}
        onActivate={(r) => navigate(`/work-orders/${r.id}`)}
        rowLabel={(r) => t('all.openRow', 'Open {{label}}', { label: [r.wo_number, r.title].filter(Boolean).join(' · ') })}
        accessibleName={terms.clientWorkOrder}
        tableId={projectId ? 'project-work-orders' : 'work-orders'}
        compactRows
        cardBelow={640}
        state={state}
        onRetry={() => all.refetch()}
        errorTitle={t('all.error', "Couldn't load your work orders")}
        emptyAction={rows.length === 0 && canCreate ? { label: t('new.action', 'New work order'), onClick: () => setCreating(true) } : undefined}
        emptyTitle={rows.length > 0 ? t('all.noMatch', 'No work order matches your search') : t('all.empty', 'You have no work orders yet')}
        cardValuesEnd
        filteredEmpty={rows.length > 0 ? { message: t('all.noMatch', 'No work order matches your search'), clearFiltersLabel: ts('ui.filterBar.clear', 'Clear all'), onClearFilters: clear } : undefined}
      />
      {all.figuresError && (
        <p className="mt-2 text-control text-muted-foreground" role="status">
          {t('all.figuresError', "Some figures couldn't load.")}{' '}
          <button type="button" className="font-medium text-primary-text hover:underline" onClick={() => { void all.retryFigures(); }}>{ts('ui.listState.retry', 'Retry')}</button>
        </p>
      )}
      {creating && projectChoices.data && (
        <NewWorkOrderModal projects={projectChoices.data} projectId={projectId ?? undefined} onClose={() => setCreating(false)} />
      )}
      {(projectId || values.project) && <WorkOrderProjectPanels projectId={projectId ?? values.project} />}
    </ListPage>
  );
};

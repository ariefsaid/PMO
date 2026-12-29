import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { firstContentState } from '@/src/components/shell/firstContentState';
import { useFeature } from '@/src/auth/useFeature';
import { useTranslation } from 'react-i18next';
import { ProgressBar } from '@/src/components/blocks/figures';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { useUrlSearchInput } from '@/src/hooks/useListWorkingSet';
import { parsePageParam, useClampPage } from '@/src/hooks/usePageParam';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { ListPage } from '@/src/components/templates/ListPage';
import { MobileToolbarDisclosure } from '@/src/components/blocks/MobileToolbarDisclosure';
import { NativeSelect } from '@/src/components/shadcn/native-select';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { cn } from '@/src/lib/ui/cn';
import { Drawer } from '@/src/components/templates/Drawer';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import type { PaginationState } from '@/src/components/templates/table/PaginationFooter';
import { ExportButton } from '@/src/components/export/ExportButton';
import { useTerms } from '@/src/lib/i18n/terms';
import { statusLabel } from '@/src/lib/status/statusMap';
import { formatDay, formatTableMoney } from '@/src/lib/format';
import { planVariance } from '@/src/lib/workOrderPlanVsActual';
import { ProjectMoneyScopeContext } from '@/src/hooks/useProjectMoneyScope';
import { useWorkOrderDashboard } from '@/src/hooks/useWorkOrderDashboard';
import { useWorkOrderBilling } from '@/src/hooks/useWorkOrderBilling';
import { deriveBillingMilestoneStatus } from '@/src/lib/billingMilestones';
import { canInvoiceWorkOrder } from '@/src/lib/workOrderBilling';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useProjectWorkOrderLines, useWorkOrderAcceptances } from '@/src/hooks/useWorkOrderAcceptances';
import { EMPTY_WORK_ORDER_LISTS } from '@/src/hooks/useWorkOrderLists';
import { bucketWorkOrders } from '@/src/lib/workOrderGrouping';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';
import type { WorkOrderAcceptanceWithLines } from '@/src/lib/db/workOrderAcceptances';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { useWorkOrderProjectChoices } from '@/src/hooks/useWorkOrderProjectChoices';
import {
  WORK_ORDERS_LIST_ID, applyWorkOrderListView, workOrderDisciplines,
  DEFAULT_WORK_ORDER_PAGE_SIZE, EMPTY_WORK_ORDER_LIST_VIEW, parseWorkOrderPageSize, WORK_ORDER_PAGE_SIZES,
  ALL_STATUS_OPTION, workOrderFilterDefs, workOrderFilterValues, workOrderGroupOptions,
  workOrderImportProject, workOrderProjects, workOrderSortValue, workOrderLoadingSummary, workOrderSummaryConfig, workOrderViewOptions, isOverBudget,
  type WorkOrderGroupMode,
} from './workOrdersListView';
import { isReadTimeout, READ_TIMEOUT_MS } from '@/src/lib/supabase/readTimeoutFetch';
import { FigureHiddenLine, FigureScope, useFigureReport } from '@/src/components/blocks/figures';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';

import {
  DataTable,
  cycleSort,
  sortTableRows,
  useColumnVisibility,
  type Column,
  type RowMenuItem,
  type SortState,
} from '@/src/components/templates/table';
const WorkOrderProjectPanels = lazyWithPreload(() => import('./WorkOrderProjectPanels').then((m) => ({ default: m.WorkOrderProjectPanels })));
// The wide toolbar shows the filters at once, so their code comes with the page. Asked for only when drawn, they showed "Loading…" for
// 0.45 s after the orders were ready (#3785). A phone opens them in a panel and loads them then.
const ListFilterChips = lazyWithPreload(() => import('../lists/ListFilterChips').then((m) => ({ default: m.ListFilterChips })));
if (typeof window !== 'undefined' && window.matchMedia?.('(min-width: 1280px)').matches) ListFilterChips.preload().catch(() => undefined);
const WorkOrderImport = lazyWithPreload(() => import('../project-detail/WorkOrderImport').then((m) => ({ default: m.WorkOrderImport })));
const NewWorkOrderModal = lazyWithPreload(() => import('./NewWorkOrderModal').then((m) => ({ default: m.NewWorkOrderModal })));
const ADDED_HIDDEN_COLUMNS = ['budget'] as const;
/** The URL parameters this list owns (`q` is the search; `page` and `pageSize` persist the pager). */
const FILTER_KEYS = ['q', 'status', 'project', 'discipline', 'wo', 'groupBy', 'page', 'pageSize'] as const;

export interface WorkOrdersBoardProps {
  projectId?: string;
  projectCurrency?: string;
  projectManagerId?: string | null;
  sectionNavigation?: React.ReactNode;
}

/**
 * The work-order dashboard (#2805): every work order the reader may see, or one project's on its Work orders tab, with
 * the figures its own page computes (progress, direct cost against budget, billed, open and late steps). A row opens the
 * work order. Money appears only where the work-order page shows it to the same role (invoice view right for billing,
 * plan view right for cost); the reads are a fixed set, never one per row.
 *
 * #3278: what a pill, a chip or a summary figure does to the rows is the list block's configuration
 * (workOrdersListView), so the module list and a project's tab cannot drift apart.
 */

const WorkOrdersBoardContent: React.FC<WorkOrdersBoardProps> = ({ projectId, projectCurrency, projectManagerId, sectionNavigation }) => {
  const { t } = useTranslation('workOrders');
  const { t: ts } = useTranslation();
  const terms = useTerms();
  const navigate = useNavigate();
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const { values, setFilters, clear } = useUrlFilters(FILTER_KEYS);
  // The typed text stays local and reaches the address after a pause, so the list is filtered once for the word, not once for each letter.
  const [search, setSearch] = useUrlSearchInput(values.q, (q) => setFilters({ q, page: '' }));
  // Walk M8: work in hand (the company's order book in months) is reached from the work orders, for the roles its route admits.
  const may = usePermission();
  const moneyInScope = useContext(ProjectMoneyScopeContext);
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
  const newOrderRef = React.useRef<HTMLButtonElement>(null);
  const waitingForChoices = creating && !projectChoices.data;
  const retryChoices = lookupRecovery(projectChoices);
  const failed = projectChoices.isError && !projectChoices.isFetching;
  const choiceFeedback = waitingForChoices && (
    <div role={failed ? 'alert' : 'status'} className="flex flex-wrap items-center gap-2 text-control text-muted-foreground">
      <span>{failed ? t('new.projectsFailed', "Projects couldn't load. Your work order form is not open yet.") : t('new.loadingProjects', 'Loading projects…')}</span>
      {retryChoices.visible && (
        <Button variant="outline" size="sm" {...retryChoices.button}>
          {ts('ui.listState.retry', 'Retry')}
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={() => { setCreating(false); (newOrderRef.current ?? document.querySelector<HTMLElement>('[data-list-return-focus="work-orders:new"]'))?.focus(); }}>
        {t('new.cancel', 'Cancel')}
      </Button>
    </div>
  );
  const newButton = canCreate ? (
    <Button ref={newOrderRef} id="new-work-order" variant="primary" className={projectId ? undefined : 'max-sm:px-2.5 max-sm:text-control'} aria-disabled={waitingForChoices || undefined}
      onClick={() => { if (!waitingForChoices) setCreating(true); }}>
      <Icon name="plus" />
      {t('new.action', 'New work order')}
    </Button>
  ) : undefined;

  // Cost reads follow the projects in view, so the project filter is applied before the reads are chosen.
  const [contentPainted, setContentPainted] = useState(false);
  const needsDetails = values.status === 'late' || values.status === 'over' || Boolean(values.discipline) || values.groupBy === 'discipline';
  const all = useWorkOrderDashboard(projectId, !projectId && values.project ? [values.project] : undefined, Boolean(projectId) || contentPainted || needsDetails);
  useEffect(() => {
    if (projectId || contentPainted || all.isPending || all.isError) return undefined;
    // Two frames let the list commit and paint before secondary reads start on this route.
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => { secondFrame = requestAnimationFrame(() => setContentPainted(true)); });
    return () => { cancelAnimationFrame(firstFrame); cancelAnimationFrame(secondFrame); };
  }, [projectId, contentPainted, all.isPending, all.isError]);
  const { rows, canBilling, costState, disciplines } = all;
  const lists = all.lists ?? EMPTY_WORK_ORDER_LISTS;
  const [actionsRequested, setActionsRequested] = useState(false);
  const afterFirstData = useAfterFirstData();
  const projectBilling = useWorkOrderBilling(projectId ?? '', Boolean(projectId && canBilling && (afterFirstData || actionsRequested)));
  const projectBillingByOrder = useMemo(() => new Map((projectBilling.data ?? []).map((row) => [row.workOrderId, row] as const)), [projectBilling.data]);
  const projectOrders = useProjectWorkOrders(projectId ?? '', Boolean(projectId));
  const projectLines = useProjectWorkOrderLines(projectId ?? '', actionsRequested);
  const acceptances = useWorkOrderAcceptances(projectId ?? '', actionsRequested);
  const projectOrderMetadata = useMemo(() => new Map((projectOrders.data ?? []).map((row) => [row.id, row])), [projectOrders.data]);
  const allocatedOrderIds = useMemo(() => new Set((projectLines.data ?? []).map((line) => line.work_order_id)), [projectLines.data]);
  const acceptancesByOrder = useMemo(() => {
    const grouped = new Map<string, WorkOrderAcceptanceWithLines[]>();
    for (const acceptance of acceptances.data ?? []) {
      const current = grouped.get(acceptance.work_order_id);
      if (current) current.push(acceptance); else grouped.set(acceptance.work_order_id, [acceptance]);
    }
    return grouped;
  }, [acceptances.data]);
  const onRowMenuOpenChange = useCallback((open: boolean) => {
    if (open) setActionsRequested(true);
  }, []);

  const filtered = useMemo(() => applyWorkOrderListView(rows, {
    q: values.q, status: values.status, project: values.project, discipline: values.discipline, wo: values.wo,
  }), [rows, values.q, values.status, values.project, values.discipline, values.wo]);

  const projects = useMemo(() => workOrderProjects(rows), [rows]);
  const usedDisciplines = useMemo(() => workOrderDisciplines(rows, disciplines), [rows, disciplines]);

  const viewOptions = useMemo(
    () => workOrderViewOptions(t, ts, { costShown: costState === 'shown', projectMode: Boolean(projectId) }),
    [t, ts, costState, projectId],
  );
  // #3488: below the list block's wide toolbar (1280px) the status views are one dropdown with counts,
  // as on the procurement list, so no view is cut off; the wide row stays as it was.
  const wideViews = useIsDesktop(1280);
  const phone = !useIsDesktop(640);
  const viewMenuOptions = useMemo(() => wideViews ? viewOptions : viewOptions.map((o) => ({
    ...o, count: (o.value === 'late' && (all.exceptionPending || all.exceptionError)) || (o.value === 'over' && (all.costPending || all.costError))
      ? undefined : applyWorkOrderListView(rows, { ...EMPTY_WORK_ORDER_LIST_VIEW, status: o.value }).length,
  })), [wideViews, viewOptions, rows, all.exceptionPending, all.exceptionError, all.costPending, all.costError]);
  const filterDefs = workOrderFilterDefs(t, {
    projects,
    disciplines: usedDisciplines,
    showProject: !projectId,
    statusOptions: projectId ? undefined : viewMenuOptions,
    orders: rows.map((row) => [row.id, row.wo_number ?? row.title] as [string, string]),
    showOrder: Boolean(projectId),
  });
  const filterValues = workOrderFilterValues({ ...EMPTY_WORK_ORDER_LIST_VIEW, status: projectId ? '' : values.status, project: values.project, discipline: values.discipline, wo: values.wo });
  const groupOptions = workOrderGroupOptions(t, {
    showProject: !projectId,
    showDiscipline: usedDisciplines.length > 0,
    showArea: Boolean(projectId && lists.liveAreas.length > 0),
    showGroup: Boolean(projectId && lists.liveGroups.length > 0),
  });

  // Exception emphasis belongs to the worst row in each complete filtered group, even across pages.
  const exceptionGroup = useCallback((row: DashboardRow) => values.groupBy === 'status' ? row.status
    : values.groupBy === 'project' ? (row.project_name ?? row.project_id)
      : values.groupBy === 'discipline' ? (row.disciplineIds[0] ?? '') : '', [values.groupBy]);
  const compareWorst = useCallback((a: DashboardRow, b: DashboardRow) =>
    b.late - a.late || (costState === 'shown' ? Number(isOverBudget(b)) - Number(isOverBudget(a)) : 0) || b.openSteps - a.openSteps,
  [costState]);
  const worstIds = useMemo(() => {
    if (projectId || all.exceptionPending || all.exceptionError) return new Set<string>();
    const worst = new Map<string, DashboardRow>();
    for (const row of filtered) {
      if (!row.late && !(costState === 'shown' && !all.costPending && !all.costError && isOverBudget(row))) continue;
      const group = exceptionGroup(row);
      const previous = worst.get(group);
      if (!previous || compareWorst(row, previous) < 0) worst.set(group, row);
    }
    return new Set([...worst.values()].map((row) => row.id));
  }, [projectId, all.exceptionPending, all.exceptionError, all.costPending, all.costError, filtered, costState, exceptionGroup, compareWorst]);

  // A role that sees only some steps gets no Still missing column and no Late figure: both would be wrong numbers.
  // The closing value column only earns its width once a closed work order has one.
  const hasClosed = rows.some((row) => row.status === 'Closed');
  const stepsVisible = Boolean(projectId) || canBilling;
  // #3846: the drawer links the open steps for whoever reads billing steps on the work order's own page.
  const canOpenSteps = may('view', 'billingStage') && moneyInScope;
  const pendingMark = all.figuresPending ? '…' : '—';
  // A failed read is never drawn as the dash that means unknown.
  const failedMark = useMemo(() => <span className="text-destructive" title={ts('ui.recordHeader.failed', 'Could not be loaded')}><Icon name="alert" aria-label={ts('ui.recordHeader.failed', 'Could not be loaded')} /></span>, [ts]);
  const billingMilestonePill = useCallback((row: DashboardRow) => {
    const billing = projectId && canBilling ? projectBillingByOrder.get(row.id) : undefined;
    if (!billing) return null;
    const milestone = deriveBillingMilestoneStatus(row.status, billing);
    return <Tooltip content={ts('project:projectDetail.billingMilestones.statusSource', "Source: this work order's invoices and drafts (Contract & billing).")}>
      <span data-testid={`billing-milestone-${row.id}`} tabIndex={0} className="text-control text-muted-foreground">
        {milestone.status === 'unknown' ? ts('common:projectDetail.workOrders.billing.status.incomplete', "Can't total") : statusLabel('billingMilestone', milestone.status, ts)}
        {milestone.overInvoiced && <> · {statusLabel('billingMilestone', 'overInvoiced', ts)}</>}
      </span>
    </Tooltip>;
  }, [canBilling, projectBillingByOrder, projectId, ts]);
  const issueGate = useCallback((rowId: string) => {
    const eligibility = projectOrderMetadata.get(rowId)?.issue_eligibility;
    const message = projectOrders.isPending
      ? ts('project:workOrderEligibility.checking', 'Checking issue eligibility…')
      : projectOrders.isError
        ? ts('project:workOrderEligibility.unavailable', 'Issue eligibility could not be checked. Refresh this page and try again.')
        : eligibility === 'missing_witness'
          ? ts('project:projectDetail.workOrders.issueGate.unstampedBody', 'The value must be set by an authorized reviewer before this order can be issued.')
          : eligibility === 'self'
            ? ts('project:projectDetail.workOrders.issueGate.body', 'You set its value. Ask another authorized reviewer to review and issue it.')
            : eligibility === 'reviewer_required' || eligibility === 'inactive_reviewer'
              ? ts('project:projectDetail.workOrders.issueGate.peerBody', 'The value must be set by your supervisor or a more senior active reviewer before this order can be issued.')
              : ts('project:workOrderEligibility.unavailable', 'Issue eligibility could not be checked. Refresh this page and try again.');
    return <GateNotice variant="blocked" inline className="mt-1 text-sm">{message}</GateNotice>;
  }, [projectOrderMetadata, projectOrders.isError, projectOrders.isPending, ts]);
  const lateLine = useCallback((r: DashboardRow) => r.late > 0 && (
    <span className={projectId ? "block whitespace-nowrap font-medium text-warning-foreground" : worstIds.has(r.id) ? "block whitespace-nowrap font-medium text-destructive-text" : "block whitespace-nowrap"}>{t('all.late', '{{count}} late', { count: r.late })}</span>
  ), [projectId, worstIds, t]);
  const columns = useMemo<Column<DashboardRow>[]>(() => [
    { key: 'number', header: t('all.col.workOrder', 'Work order'), kind: 'primary', rowHeader: true,
      // A work order with no number leads with its title, so unnumbered rows do not all read the same.
      cell: (r) => projectId ? (r.wo_number ?? <span className="line-clamp-2" title={r.title}>{r.title}</span>) : <span className="line-clamp-1" title={r.title}>{r.title}</span>,
      secondaryCell: (r) => <>
        {r.wo_number && (projectId ? <span className="line-clamp-2" title={r.title}>{r.title}</span> : <span className="text-muted-foreground [overflow-wrap:anywhere]">{r.wo_number}</span>)}
        {projectId && r.status === 'Draft' && may('transition', 'workOrder')
          && projectOrderMetadata.get(r.id)?.issue_eligibility !== 'allowed' && issueGate(r.id)}
      </>, size: 160,
      primaryTitle: (r) => `${r.wo_number ?? ''} ${r.title}`.trim(), sortValue: (r) => projectId ? (r.wo_number ?? r.title).toLowerCase() : r.title.toLowerCase(), exportValue: (r) => r.wo_number ?? '' },
    ...(projectId ? [] : [{ key: 'project', header: t('project', 'Project'), size: 200, minSize: 96, colClassName: '[overflow-wrap:anywhere]', cell: (r: DashboardRow) => (r.project_name ? <span className="line-clamp-2 text-label text-muted-foreground" title={r.project_name}>{r.project_name}</span> : '—'), exportValue: (r: DashboardRow) => r.project_name ?? '' }]),
    { key: 'status', header: t('common:projects.columns.status', 'Status'), kind: 'status', size: 122, cell: (r) => <div className="flex flex-wrap items-center gap-1">
      <StatusPill record="workOrder" state={r.status} />
      {billingMilestonePill(r)}
    </div>,
      exportValue: (r) => statusLabel('workOrder', r.status, ts) },
    ...(projectId ? [{ key: 'customerPo', header: t('projectBoard.customerPo', 'Customer PO'), kind: 'meta' as const, size: 150,
      cell: (r: DashboardRow) => projectOrderMetadata.get(r.id)?.client_po_number ?? '—',
      sortValue: (r: DashboardRow) => projectOrderMetadata.get(r.id)?.client_po_number?.toLocaleLowerCase() ?? null,
      exportValue: (r: DashboardRow) => projectOrderMetadata.get(r.id)?.client_po_number ?? '' }] : []),
    ...(projectId && lists.hasLists ? [
      { key: 'area', header: t('projectBoard.area', 'Area'), kind: 'meta' as const, size: 140,
        cell: (r: DashboardRow) => lists.areas.find((entry) => entry.id === projectOrderMetadata.get(r.id)?.area_id)?.name ?? '—',
        sortValue: (r: DashboardRow) => lists.areas.find((entry) => entry.id === projectOrderMetadata.get(r.id)?.area_id)?.name?.toLocaleLowerCase() ?? null,
        exportValue: (r: DashboardRow) => lists.areas.find((entry) => entry.id === projectOrderMetadata.get(r.id)?.area_id)?.name ?? '' },
      { key: 'group', header: t('projectBoard.group', 'Group'), kind: 'meta' as const, size: 140,
        cell: (r: DashboardRow) => lists.groups.find((entry) => entry.id === projectOrderMetadata.get(r.id)?.group_id)?.name ?? '—',
        sortValue: (r: DashboardRow) => lists.groups.find((entry) => entry.id === projectOrderMetadata.get(r.id)?.group_id)?.name?.toLocaleLowerCase() ?? null,
        exportValue: (r: DashboardRow) => lists.groups.find((entry) => entry.id === projectOrderMetadata.get(r.id)?.group_id)?.name ?? '' },
    ] : []),
    ...(projectId ? [{ key: 'orderDate', defaultHidden: true, header: t('projectBoard.orderDate', 'Order date'), kind: 'date' as const, size: 118,
      cell: (r: DashboardRow) => projectOrderMetadata.get(r.id)?.order_date ? formatDay(projectOrderMetadata.get(r.id)!.order_date!) : '—',
      sortValue: (r: DashboardRow) => projectOrderMetadata.get(r.id)?.order_date ?? null,
      exportValue: (r: DashboardRow) => projectOrderMetadata.get(r.id)?.order_date ?? '', exportType: 'date' as const }] : []),
    { key: 'progress', header: t('all.col.progress', 'Progress'), kind: 'percent', size: 96, keepWhenBlank: true,
      cell: (r) => r.progress === null ? (all.progressError ? failedMark : pendingMark) : (
        <span className="flex items-center justify-end gap-2" data-testid={`wo-progress-${r.id}`}>
          <ProgressBar value={r.progress} tone="info" compact widthless className="w-14" aria-label={t('all.col.progress', 'Progress')} />
          <span className="w-10 text-right tabular-nums">{Math.round(r.progress)}%</span>
        </span>
      ),
      exportValue: (r) => (r.progress === null ? '' : Math.round(r.progress)), exportType: 'number' },
    ...(costState === 'shown' ? [{ key: 'cost', header: t('all.col.cost', 'Direct cost'), kind: 'money' as const, size: 120, keepWhenBlank: true,
      cell: (r: DashboardRow) => !r.cost || r.cost.direct === null ? pendingMark : !projectId && r.status === 'Draft' ? '—' : <span data-testid={`wo-cost-${r.id}`}>{formatTableMoney(r.cost.direct, r.cost.currency)}</span>,
      exportValue: (r: DashboardRow) => r.cost?.direct ?? '', exportType: 'number' as const },
    { key: 'costBasis', header: projectId ? t('all.col.costBasis', 'Budget / overrun') : t('all.col.budgetVariance', 'Budget variance'), kind: 'money' as const, size: 150,
      // Let the explanation wrap without splitting the amount or pushing the last column off screen.
      colClassName: projectId ? undefined : 'whitespace-normal',
      sortValue: (r: DashboardRow) => {
        if (projectId) return workOrderSortValue(r, 'costBasis');
        const v = planVariance(r.cost?.plan ?? null, r.cost?.direct ?? null);
        return v.by === null ? null : Number(v.by) * (v.state === 'over' ? -1 : 1);
      },
      cell: (r: DashboardRow) => {
        if (!r.cost || r.cost.direct === null) return pendingMark;
        const v = planVariance(r.cost.plan, r.cost.direct);
        return v.state === 'over'
          ? <span className={projectId ? "text-destructive-text" : worstIds.has(r.id) ? "rounded-md bg-destructive/10 px-2 py-0.5 text-destructive-text" : undefined}>{t('all.costOver', 'Over budget by {{amount}}', { amount: formatTableMoney(v.by, r.cost.currency) })}</span>
          : v.state === 'within' && !projectId ? t('all.costRemaining', 'Remaining {{amount}}', { amount: formatTableMoney(v.by, r.cost.currency) }) : r.cost.plan !== null ? t('all.costBudget', 'Budget {{amount}}', { amount: formatTableMoney(r.cost.plan, r.cost.currency) }) : '—';
      },
      exportValue: (r: DashboardRow) => {
        if (!r.cost || r.cost.direct === null) return '';
        const variance = planVariance(r.cost.plan, r.cost.direct);
        return variance.state === 'over' ? variance.by : r.cost.plan ?? '';
      }, exportType: 'number' as const }] : []),
    ...(!projectId && costState === 'shown' ? [{ key: 'budget', header: t('all.col.budget', 'Budget'), kind: 'money' as const, size: 150, defaultHidden: true, cell: (r: DashboardRow) => r.cost?.plan != null ? formatTableMoney(r.cost.plan, r.cost.currency) : pendingMark, exportValue: (r: DashboardRow) => r.cost?.plan ?? '' }] : []),
    ...(canBilling ? [{ key: 'value', header: t('all.tile.orderValue', 'Order value'), kind: 'money' as const, size: 120, defaultHidden: true, cell: (r: DashboardRow) => r.billing?.complete ? formatTableMoney(r.billing.orderNet, r.billing.currency) : pendingMark, exportValue: (r: DashboardRow) => r.billing?.complete ? r.billing.orderNet : '' }] : []),
    ...(canBilling ? [{ key: 'billed', header: t('all.col.billed', 'Billed'), kind: 'money' as const, size: 120, minSize: projectId ? undefined : 96, keepWhenBlank: true,
      cell: (r: DashboardRow) => (!r.billing ? pendingMark : !r.billing.complete ? t('all.cannotTotal', "Can't total") : !projectId && r.status === 'Draft' ? '—'
        : <span data-testid={`wo-billed-${r.id}`} className="tabular-nums whitespace-nowrap">{formatTableMoney(r.billing.invoiced, r.billing.currency)}</span>),
      exportValue: (r: DashboardRow) => (r.billing?.complete ? r.billing.invoiced : ''), exportType: 'number' as const }] : []),
    ...(projectId && canBilling && hasClosed ? [{ key: 'closing', header: t('projectBoard.closingValue', 'Closing value'), kind: 'money' as const, size: 120, keepWhenBlank: true,
      cell: (r: DashboardRow) => {
        const value = projectOrderMetadata.get(r.id)?.closing_value;
        return r.status === 'Closed' && value !== null && value !== undefined
          ? <span data-testid={`wo-closing-${r.id}`} className="tabular-nums whitespace-nowrap">{formatTableMoney(value, projectCurrency ?? '')}</span>
          : '—';
      },
      sortValue: (r: DashboardRow) => {
        const value = projectOrderMetadata.get(r.id)?.closing_value;
        return r.status === 'Closed' && value !== null && value !== undefined ? Number(value) : null;
      },
      exportValue: (r: DashboardRow) => {
        const value = projectOrderMetadata.get(r.id)?.closing_value;
        return r.status === 'Closed' && value !== null && value !== undefined ? value : '';
      }, exportType: 'number' as const }] : []),
    ...(stepsVisible ? [{ key: 'missing', header: t('missing.title', 'Still missing'), align: 'num' as const, size: 118,
      cell: (r: DashboardRow) => all.exceptionPending ? '…' : all.exceptionError ? failedMark : (r.openSteps === 0 && r.late === 0 ? '—' : (
        <span className="block text-right tabular-nums" data-testid={`wo-missing-${r.id}`}>
          {!projectId && lateLine(r)}
          {r.openSteps > 0 && <span className={projectId ? 'block whitespace-nowrap' : 'block whitespace-nowrap text-muted-foreground'}>{t('all.openSteps', '{{count}} open', { count: r.openSteps })}</span>}
          {projectId && lateLine(r)}
        </span>
      )) }] : []),
    ...(projectId ? [{ key: 'openTasks', defaultHidden: true, header: t('projectBoard.openTasks', 'Open tasks'), size: 122, cell: (r: DashboardRow) => (
      <Link to={`/projects/${encodeURIComponent(projectId)}/tasks?wo=${encodeURIComponent(r.id)}`} className="whitespace-nowrap font-medium text-primary-text hover:underline">
        {t('projectBoard.openTasksCount', 'Open tasks · {{count}}', { count: r.openTaskCount ?? 0 })}
      </Link>
    ) }] : []),
    { key: 'end', header: t('all.col.end', 'End'), kind: 'date', align: 'num', size: 108, defaultHidden: true, cell: (r) => (r.end_date ? <span className="whitespace-nowrap">{formatDay(r.end_date)}</span> : '—'),
      exportValue: (r) => r.end_date ?? '', exportType: 'date' },
  ], [t, ts, lateLine, projectId, projectCurrency, projectOrderMetadata, billingMilestonePill, issueGate, may, lists.hasLists, lists.areas, lists.groups, costState, canBilling, stepsVisible, hasClosed, pendingMark, all.exceptionPending, all.exceptionError, all.progressError, failedMark, worstIds]);
  // #3278: every column header sorts and every column can be hidden; both read the column's own key,
  // so a new column is sortable and choosable the moment it is declared.
  const tableColumns = useMemo<Column<DashboardRow>[]>(() => columns.map((column) => ({
    ...column,
    // Keep the outer insets aligned with the toolbar and give the eight default columns room inside.
    colClassName: projectId ? column.colClassName : `[--table-cell-inset:0.75rem] [--table-edge-inset:var(--space-content-inset)] ${column.colClassName ?? ''}`,
    // A filter can leave every cell blank. Keep the list layout set by the chooser.
    keepWhenBlank: !projectId || column.keepWhenBlank,
    label: column.label ?? (typeof column.header === 'string' ? column.header : column.key),
    sortKey: column.key,
    sortValue: column.sortValue ?? ((row: DashboardRow) => workOrderSortValue(row, column.key)),
  })), [columns, projectId]);
  const selectedOrder = rows.find((row) => row.id === selectedOrderId);
  const closeDrawerOnFollow = (event: React.MouseEvent) => {
    // Back can restore the mounted list, including an open modal.
    if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) setSelectedOrderId(null);
  };
  // #3846: the drawer adds the start date, which the table does not carry, and ends its money with the dates and what is missing.
  const drawerFacts = useMemo<Column<DashboardRow>[]>(() => {
    const pick = (key: string) => columns.filter((column) => column.key === key);
    const start: Column<DashboardRow> = { key: 'start', header: t('headerFacts.start', 'Start'), cell: (r) => {
      const date = projectId ? projectOrderMetadata.get(r.id)?.start_date : r.start_date;
      return date ? <span className="whitespace-nowrap">{formatDay(date)}</span> : '—';
    } };
    // A role that reads billing steps but no invoices has no such column, so its drawer names the fact itself.
    const missing = pick('missing').length > 0 || !canOpenSteps ? pick('missing')
      : [{ key: 'missing', header: t('missing.title', 'Still missing'), cell: () => (all.exceptionPending ? '…' : failedMark) }];
    const dates = [start, ...pick('end'), ...missing];
    return projectId
      ? [...columns.filter((column) => !['number', 'end', 'missing'].includes(column.key)), ...dates]
      : [...['project', 'status', 'progress', 'cost', 'costBasis', 'billed'].flatMap(pick), ...dates, ...['budget', 'value'].flatMap(pick)];
  }, [columns, projectId, projectOrderMetadata, canOpenSteps, all.exceptionPending, failedMark, t]);
  const exportColumns = useMemo<Column<DashboardRow>[]>(() => projectId
    ? [...tableColumns, {
      key: 'title', header: t('projectBoard.title', 'Title'), exportOnly: true,
      cell: () => '', exportValue: (row: DashboardRow) => row.title,
    }]
    : tableColumns, [projectId, tableColumns, t]);

  const rowMenu = useCallback((row: DashboardRow): RowMenuItem[] | undefined => {
    if (!projectId) return undefined;
    const order = projectOrderMetadata.get(row.id);
    const billing = projectBillingByOrder.get(row.id);
    const bastRows = acceptancesByOrder.get(row.id) ?? [];
    const draftBasts = bastRows.filter((acceptance) => acceptance.status === 'Draft' && !acceptance.withdrawn_at);
    const record = { status: row.status };
    const contractAction = (action: string, acceptanceId?: string) => {
      const query = new URLSearchParams({ wo: row.id, action });
      if (acceptanceId) query.set('acceptance', acceptanceId);
      query.set('from', 'orders');
      navigate(`/projects/${encodeURIComponent(projectId)}/contract?${query.toString()}`);
    };
    return [
      // The phone card carries four figures; every other figure of the row opens here (E09-REQ-18).
      { label: t('projectBoard.actions.viewDetails', 'View details'), onClick: () => setSelectedOrderId(row.id) },
      ...(order?.client_po_number ? [{ label: t('projectBoard.actions.viewPo', 'View customer PO'), onClick: () => contractAction('po') }] : []),
      ...(may('edit', 'workOrder', { record }) ? [{ label: t('projectBoard.actions.edit', 'Edit work order'), onClick: () => contractAction('edit') }] : []),
      ...(may('setValue', 'workOrder', { record }) ? [{ label: t('projectBoard.actions.setValue', 'Set value'), onClick: () => contractAction('value') }] : []),
      ...(may('create', 'workOrderLine', { record }) ? [{ label: t('projectBoard.actions.allocateLines', 'Allocate contract lines'), onClick: () => contractAction('allocate') }] : []),
      ...(row.status === 'Issued' && !projectLines.isPending && !projectLines.isError && allocatedOrderIds.has(row.id)
        && may('create', 'workOrderAcceptance', { currentUserId: currentUser?.id, record: { ...record, project_manager_id: projectManagerId } })
        ? [{ label: t('projectBoard.actions.recordDelivery', 'Record delivery'), onClick: () => contractAction('delivery') }] : []),
      ...(row.status === 'Issued' && !projectLines.isPending && !projectLines.isError && !allocatedOrderIds.has(row.id) && may('transition', 'workOrder')
        ? [{ label: t('projectBoard.actions.closeOrder', 'Close order'), onClick: () => contractAction('close') }] : []),
      ...((row.status === 'Draft' || row.status === 'Issued') && may('transition', 'workOrder')
        ? [{ label: t('projectBoard.actions.cancelOrder', 'Cancel order'), danger: true, onClick: () => contractAction('cancel') }] : []),
      ...(row.status === 'Draft' && order?.issue_eligibility === 'allowed' && may('transition', 'workOrder')
        ? [{ label: t('projectBoard.actions.issueOrder', 'Issue work order'), onClick: () => contractAction('issue') }] : []),
      ...draftBasts.flatMap((acceptance) => {
        const canEditBast = row.status === 'Issued' && may('create', 'workOrderAcceptance', {
          currentUserId: currentUser?.id,
          record: { status: row.status, project_manager_id: projectManagerId },
        });
        const canWithdrawBast = may('withdraw', 'workOrderAcceptance', {
          currentUserId: currentUser?.id,
          record: { status: acceptance.status, prepared_by: acceptance.prepared_by },
        });
        const canConfirmBast = row.status === 'Issued' && may('confirm', 'workOrderAcceptance', {
          currentUserId: currentUser?.id,
          record: { status: acceptance.status, prepared_by: acceptance.prepared_by },
        });
        const date = formatDay(acceptance.acceptance_date);
        return [
          ...(canConfirmBast ? [{ label: `${t('projectBoard.actions.confirmBast', 'Confirm draft BAST')} · ${date}`, onClick: () => contractAction('confirmAcceptance', acceptance.id) }] : []),
          ...(canEditBast ? [{ label: `${t('projectBoard.actions.editBast', 'Edit draft BAST')} · ${date}`, onClick: () => contractAction('editAcceptance', acceptance.id) }] : []),
          ...(canWithdrawBast ? [{ label: `${t('projectBoard.actions.withdrawBast', 'Withdraw draft BAST')} · ${date}`, onClick: () => contractAction('withdrawAcceptance', acceptance.id) }] : []),
        ];
      }),
      ...(bastRows.some((acceptance) => acceptance.status === 'Confirmed') && may('create', 'progressClaim')
        ? [{ label: t('projectBoard.actions.startClaim', 'Start a claim from this BAST'), onClick: () => contractAction('claim') }] : []),
      ...(billing && canInvoiceWorkOrder(row.status, billing) && may('create', 'salesInvoice')
        ? [{ label: t('projectBoard.actions.raiseInvoice', 'Raise invoice'), onClick: () => navigate(`/projects/${encodeURIComponent(projectId)}/contract?wo=${encodeURIComponent(row.id)}&invoice=1`) }] : []),
    ];
  }, [acceptancesByOrder, allocatedOrderIds, currentUser?.id, may, navigate, projectBillingByOrder, projectId, projectLines.isError, projectLines.isPending, projectManagerId, projectOrderMetadata, t]);

  // The dashboard's head: money for the work orders in scope (one currency only; a second would need a second line per
  // figure), then the two exceptions as counts that filter the table. Scope = the project (tab or filter), not the search.
  // The phone card of the module list and of the project tab carries the same four figures; the rest open with the row.
  const mobileColumns = useMemo(() => (projectId ? ['missing', 'progress', 'cost', 'costBasis'] : ['missing', 'end', 'progress', 'cost'])
    .flatMap((key) => columns.filter((column) => column.key === key)), [columns, projectId]);

  const scoped = useMemo(() => (values.project ? rows.filter((r) => r.project_id === values.project) : rows), [rows, values.project]);
  // #3278: the strip's figures — the money the reader may see, then the two exceptions that filter the
  // table — are the list block's configuration (workOrdersListView), so the tab and the module list agree.
  // Import needs ONE project: this tab's, or the Project chip's on the module list (floor doc §3).
  // The wizard is pinned to the project's currency, so the import appears only when the rows agree on one.
  const importProject = workOrderImportProject(projectId, { ...EMPTY_WORK_ORDER_LIST_VIEW, project: values.project });
  const importCurrency = useMemo(() => {
    if (!importProject) return null;
    if (projectId && projectCurrency) return projectCurrency;
    const currencies = new Set(scoped.flatMap((row) => [row.cost?.currency, row.billing?.currency]).filter((c): c is string => Boolean(c)));
    return currencies.size === 1 ? [...currencies][0] : null;
  }, [importProject, projectCurrency, projectId, scoped]);

  const retryFigures = all.retryFigures;
  const summary = useMemo(() => workOrderSummaryConfig(scoped, t, {
    canBilling,
    costShown: costState === 'shown',
    exceptionTone: !projectId,
    lateHidden: !projectId && !canBilling,
    exceptionPending: all.exceptionPending,
    costPending: all.costPending,
    exceptionError: all.exceptionError || all.isError,
    costError: all.costError || all.isError,
    billingError: all.billingError,
    onRetryFigures: () => { void retryFigures(); },
    activeView: values.status,
    onView: (view) => setFilters({ status: view, page: '' }),
  }), [scoped, canBilling, costState, projectId, values.status, setFilters, t, all.exceptionPending, all.costPending, all.exceptionError, all.costError, all.billingError, all.isError, retryFigures]);

  const loadingSummary = useMemo(() => workOrderLoadingSummary(t, { canBilling, costShown: costState === 'shown', lateShown: stepsVisible }), [t, canBilling, costState, stepsVisible]);

  // #3278: sort and column visibility are the block's, per person per list.
  const requestedGroupMode = values.groupBy as WorkOrderGroupMode;
  const groupMode: WorkOrderGroupMode = groupOptions.some((option) => option.value === requestedGroupMode)
    ? requestedGroupMode
    : 'none';
  const setGroupMode = useCallback((next: WorkOrderGroupMode) => {
    setFilters({ groupBy: next === 'none' ? '' : next });
  }, [setFilters]);
  const groupedRows = useMemo(() => (groupMode === 'area' || groupMode === 'group')
    ? bucketWorkOrders(
      filtered,
      groupMode === 'area' ? lists.liveAreas : lists.liveGroups,
      (row) => projectOrderMetadata.get(row.id)?.[groupMode === 'area' ? 'area_id' : 'group_id'],
    )
    : null, [filtered, groupMode, lists.liveAreas, lists.liveGroups, projectOrderMetadata]);
  const groupEntries = groupMode === 'area' ? lists.liveAreas : lists.liveGroups;
  const groupEntryIds = useMemo(() => new Set(groupEntries.map((entry) => entry.id)), [groupEntries]);
  const groupOrder = useMemo(() => groupedRows?.map((bucket) => bucket.key ?? '') ?? [], [groupedRows]);
  const groupLabels = useMemo(() => new Map((groupedRows ?? []).map((bucket) => [
    bucket.key ?? '',
    bucket.entry?.name ?? (groupMode === 'area' ? t('projectBoard.groupBy.noArea', 'No area') : t('projectBoard.groupBy.noGroup', 'No group')),
  ])), [groupMode, groupedRows, t]);
  const groupCounts = useMemo(() => new Map((groupedRows ?? []).map((bucket) => [bucket.key ?? '', bucket.rows.length])), [groupedRows]);
  const [sort, setSort] = useState<SortState | undefined>(() => projectId || !canBilling ? undefined : { key: 'missing', dir: 'desc' });
  const [defaultSort, setDefaultSort] = useState(!projectId && canBilling);
  const onSort = useCallback((key: string) => { setDefaultSort(false); setSort((current) => cycleSort(current, key)); }, []);
  const columnVisibility = useColumnVisibility(WORK_ORDERS_LIST_ID, tableColumns, currentUser?.id, projectId ? undefined : ADDED_HIDDEN_COLUMNS);
  const sorted = useMemo(() => defaultSort ? [...filtered].sort(compareWorst) : (sort ? sortTableRows(filtered, tableColumns, sort) : filtered), [filtered, sort, tableColumns, defaultSort, compareWorst]);
  // The drawer steps through the whole filtered list in its sort order, not one page of it.
  const selectedPosition = selectedOrderId ? sorted.findIndex((row) => row.id === selectedOrderId) : -1;
  // The module list keeps its page and page size in the address (E09-REQ-05); the project tab keeps
  // its local state, exactly as it was.
  const isModuleList = !projectId;
  const filterPending = (values.status === 'late' && all.exceptionPending) || (values.status === 'over' && all.costPending) || (Boolean(values.discipline) && all.disciplinePending);
  const filterError = (values.status === 'late' && all.exceptionError) || (values.status === 'over' && all.costError) || (Boolean(values.discipline) && all.disciplineError);
  // A pending or failed list reports no total. An unanswered or failed filter keeps the known total but
  // withholds the filtered figure, so a count never reads as a settled zero.
  const totalKnown = !all.isPending && !all.isError;
  const filteredKnown = totalKnown && !filterPending && !filterError;
  const [projectTabPage, setProjectTabPage] = useState(1);
  const pageSize = isModuleList ? parseWorkOrderPageSize(values.pageSize) : DEFAULT_WORK_ORDER_PAGE_SIZE;
  const modulePage = parsePageParam(values.page);
  const setUrlPage = useCallback((next: number, options?: { replace?: boolean }) => {
    setFilters({ page: next > 1 ? String(next) : '' }, options);
  }, [setFilters]);
  const onPageSizeChange = useCallback((size: number) => {
    // A new page size moves the rows: the page that was in force no longer names them.
    setFilters({ pageSize: size === DEFAULT_WORK_ORDER_PAGE_SIZE ? '' : String(size), page: '' });
  }, [setFilters]);
  // Clamp only once the filtered length is known, so a reload on a deep page never resets it while
  // the first read is still in flight.
  useClampPage(modulePage, isModuleList && filteredKnown ? sorted.length : undefined, pageSize, setUrlPage);
  const page = isModuleList ? modulePage : projectTabPage;
  const setCurrentPage = isModuleList ? setUrlPage : setProjectTabPage;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(sorted.length / pageSize)));
  const pageRows = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const pagination: PaginationState = {
    page: currentPage, pageSize, onPageChange: setCurrentPage,
    ...(isModuleList ? { onPageSizeChange, pageSizes: [...WORK_ORDER_PAGE_SIZES] } : {}),
  };

  // The toolbar's count (E09-REQ-01/02): the total when nothing is filtered, matching of total when
  // a filter or search is active and its figure has settled, the total alone while it has not.
  const listCountLine = totalKnown
    ? t('listCount', { count: rows.length, defaultValue_one: '{{count}} work order', defaultValue_other: '{{count}} work orders' })
    : undefined;
  const anyFilterActive = Boolean(values.q.trim() || values.status || values.project || values.discipline || values.wo);
  // The number reads dark and bold, the words muted ("16 work orders").
  const countFigure = (text: string | undefined) => {
    const match = text ? /^(\d[\d.,]*)(.*)$/.exec(text) : null;
    return match ? <><span className="font-semibold text-foreground">{match[1]}</span>{match[2]}</> : text;
  };
  const toolbarCount = isModuleList && totalKnown
    ? (anyFilterActive && filteredKnown
      // The plural follows the total: "1 of 2 work orders".
      ? t('listCountFiltered', {
        matching: filtered.length, count: rows.length, total: rows.length,
        defaultValue_one: '{{matching}} of {{total}} work order', defaultValue_other: '{{matching}} of {{total}} work orders',
      })
      : listCountLine)
    : undefined;
  const toolbarCountNode = countFigure(toolbarCount);
  // A role without a right sees fewer strip figures. One line names them, the reason and the fix (picture, "hidden for this role").
  const hiddenFigureNames = isModuleList && totalKnown && rows.length > 0 ? [
    ...(canBilling ? [] : [t('all.tile.orderValue', 'Order value'), t('all.tile.billed', 'Billed'), t('all.tile.toBill', 'Left to bill')]),
    ...(costState === 'shown' ? [] : [t('all.tile.over', 'Over budget')]),
    ...(stepsVisible ? [] : [t('all.tile.late', 'Late'), t('missing.title', 'Still missing')]),
  ].map((name) => name.toLocaleLowerCase()) : [];
  const hiddenFiguresLine = hiddenFigureNames.length > 0 ? <WorkOrdersHiddenFigures names={hiddenFigureNames} /> : null;
  const state = all.isPending || filterPending ? 'loading' : all.isError || filterError ? 'error' : filtered.length === 0 ? 'empty' : undefined;
  return (
    <ListPage
      firstContent={firstContentState({ isPending: state === 'loading', isError: state === 'error' })}
      sectionNavigation={sectionNavigation}
      embedded={Boolean(projectId)}
      title={terms.clientWorkOrder}
      headingLevel={projectId ? 2 : 1}
      count={totalKnown ? rows.length : undefined}
      countLine={totalKnown ? t('listCount', { count: rows.length, defaultValue_one: '{{count}} work order', defaultValue_other: '{{count}} work orders' }) : undefined}
      primaryAction={newButton}
      toolbarCount={toolbarCountNode}
      banner={choiceFeedback || undefined}
      summaryNotice={hiddenFiguresLine ?? undefined}
      keepBodyHeight={state === 'error'}
      headerSecondaryActions={workInHand}
      summary={rows.length > 0 || all.isError ? summary : all.isPending ? loadingSummary : undefined}
      headerActionBesideOnPhone={!projectId}
      phoneListControls={!projectId ? <>
        <MobileToolbarDisclosure label={t('ui:filters', 'Filters')} icon="funnel" hideChevron className="relative shrink-0 [&>[role=region]]:absolute! [&>[role=region]]:left-0 [&>[role=region]]:top-full [&>[role=region]]:z-20 [&>[role=region]]:w-[min(20rem,calc(100vw-2rem))]" panelClassName="mt-1 shadow-md">
          <React.Suspense fallback={<span role="status">{ts('common:ui.listState.loading', 'Loading…')}</span>}>
            <ListFilterChips defs={filterDefs} values={filterValues} onChange={(next) => setFilters({ status: next.status === ALL_STATUS_OPTION ? '' : next.status ?? '', project: next.project ?? '', discipline: next.discipline ?? '', wo: next.wo ?? '', page: '' })} />
          </React.Suspense>
        </MobileToolbarDisclosure>
        <div className="relative min-w-0 flex-1"><Icon name="sort" aria-hidden className="pointer-events-none absolute left-2 top-1/2 z-10 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <NativeSelect aria-label={t('all.phoneSort', 'Sort work orders')} className="w-full [&>select]:min-h-11 [&>select]:text-control [&>select]:pl-6 [&>select]:pr-1 [&>select]:text-ellipsis [&>svg:last-child]:hidden" value={defaultSort ? 'worst' : sort ? `${sort.key}:${sort.dir}` : 'none'} onChange={(event) => {
          const value = event.target.value;
          if (value === 'worst') { setDefaultSort(true); setSort({ key: 'missing', dir: 'desc' }); }
          else if (value === 'none') { setDefaultSort(false); setSort(undefined); }
          else { const [key, dir] = value.split(':'); setDefaultSort(false); setSort({ key, dir: dir as 'asc' | 'desc' }); }
        }}>
          {stepsVisible && <option value="worst">{t('all.phoneWorstFirst', 'Late first')}</option>}
          <option value="none">{t('all.phoneUnsorted', 'Original order')}</option>
          {tableColumns.flatMap((column) => ['asc', 'desc'].map((dir) => <option key={`${column.key}:${dir}`} value={`${column.key}:${dir}`}>{column.header} ({dir === 'asc' ? '↑' : '↓'})</option>))}
        </NativeSelect></div>
      </> : undefined}
      exportImport={{
        content: <>
          <ExportButton rows={sorted} columns={exportColumns} entity="WorkOrders" disabled={all.figuresPending || all.exceptionPending} />
          {importProject && importCurrency && <React.Suspense fallback={null}><WorkOrderImport projectId={importProject} currency={importCurrency} projectManagerId={projectManagerId} /></React.Suspense>}
        </>,
      }}
      viewsConfig={projectId ? {
        options: viewMenuOptions,
        value: values.status,
        onChange: (view) => setFilters({ status: view, page: '' }),
        ariaLabel: t('all.filter.status', 'Filter by status'),
        semantics: wideViews ? 'tabs' : 'menu',
      } : undefined}
      searchConfig={{
        value: search,
        onChange: setSearch,
        placeholder: phone ? t('all.searchPhone', 'Search work orders') : t('all.searchPlaceholder', 'Search work orders, titles or projects'),
        ariaLabel: t('all.search', 'Search by number, title or project'),
        wide: true,
        searchSurface: 'work-orders-list',
        module: 'work-orders',
        resultCount: filteredKnown ? filtered.length : undefined,
      }}
      filterBuilder={filterDefs.length === 0 ? undefined : (
        <React.Suspense fallback={<span role="status">{ts('common:ui.listState.loading', 'Loading…')}</span>}>
        <ListFilterChips
          defs={filterDefs}
          values={filterValues}
          onChange={(next) => setFilters({ ...(projectId ? {} : { status: next.status === ALL_STATUS_OPTION ? '' : next.status ?? '' }), project: next.project ?? '', discipline: next.discipline ?? '', wo: next.wo ?? '', page: '' })}
          testId="work-orders-filter-chips"
        />
        </React.Suspense>
      )}
      deferMobileFilterBuilder
      activeFilterCount={filterDefs.filter(({ key }) => Boolean(filterValues[key])).length}
      groupConfig={{
        label: t('workOrders:projectBoard.groupBy.label', 'Group by'),
        value: groupMode,
        onChange: (next) => setGroupMode(next as WorkOrderGroupMode),
        options: groupOptions.map((option) => ({ ...option, label: option.value === 'none' || option.value === 'status' ? option.label : `${t('workOrders:projectBoard.groupBy.label', 'Group by')}: ${option.label}` })),
      }}
      columnsConfig={columnVisibility.columnsConfig}
      showing={filteredKnown ? { shown: filtered.length, total: rows.length } : undefined}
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
        groupBy={groupMode === 'none' ? undefined : (row) => (
          groupMode === 'status' ? row.status
            : groupMode === 'project' ? (row.project_name ?? row.project_id)
              : groupMode === 'area' || groupMode === 'group'
                ? (() => {
                  const id = projectOrderMetadata.get(row.id)?.[groupMode === 'area' ? 'area_id' : 'group_id'];
                  return id && groupEntryIds.has(id) ? id : '';
                })()
                : (row.disciplineIds[0] ? usedDisciplines.find((d) => d.id === row.disciplineIds[0])?.name ?? row.disciplineIds[0] : '—')
        )}
        groupOrder={groupMode === 'area' || groupMode === 'group' ? groupOrder : undefined}
        groupLabel={groupMode === 'area' || groupMode === 'group' ? (key) => <>
          {groupLabels.get(key) ?? (groupMode === 'area' ? t('projectBoard.groupBy.noArea', 'No area') : t('projectBoard.groupBy.noGroup', 'No group'))}
          <span className="ml-2 font-normal text-muted-foreground">{groupCounts.get(key) ?? 0}</span>
        </> : undefined}
        sort={sort}
        onSort={onSort}
        mobileCardTitle={(row) => <div className="space-y-1.5">
          <div data-testid="wo-card-head" className="flex items-start justify-between gap-2">
            <span className="min-w-0 font-semibold">{row.title}</span>
            <span className="shrink-0"><StatusPill record="workOrder" state={row.status} /></span>
          </div>
          {row.wo_number && <span className="block text-label text-muted-foreground">{row.wo_number}</span>}
          {billingMilestonePill(row) && <span className="block">{billingMilestonePill(row)}</span>}
          {projectId && row.status === 'Draft' && may('transition', 'workOrder')
            && projectOrderMetadata.get(row.id)?.issue_eligibility !== 'allowed' && issueGate(row.id)}
        </div>}
        mobileCardDetails={(row) => <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-control">
          {mobileColumns.map((column) => <div key={column.key} className="min-w-0">
            <dt className="text-label text-muted-foreground">{column.header}</dt>
            <dd className="min-w-0 tabular-nums [&>div]:items-start [&>div]:text-left [&>span]:text-left">{column.key === 'missing' && !all.exceptionPending && !all.exceptionError && (row.late > 0 || row.openSteps > 0)
              ? <>{row.late > 0 && <span className={projectId ? 'text-warning-foreground' : worstIds.has(row.id) ? 'text-destructive-text' : undefined}>{t('all.late', '{{count}} late', { count: row.late })}</span>}{row.late > 0 && row.openSteps > 0 && ' · '}{row.openSteps > 0 && <span className="text-muted-foreground">{t('all.openSteps', '{{count}} open', { count: row.openSteps })}</span>}</>
              : column.key === 'progress' && row.progress !== null
                ? <span className="flex items-center justify-start gap-2" data-testid={`wo-progress-${row.id}`}>
                  <ProgressBar value={row.progress} tone="info" compact widthless className="w-14" aria-label={t('all.col.progress', 'Progress')} />
                  <span className="tabular-nums">{Math.round(row.progress)}%</span>
                </span>
                : column.cell(row)}</dd>
          </div>)}
        </dl>}
        rowKey={(r) => r.id}
        rowHref={projectId ? (r) => `/work-orders/${r.id}` : undefined}
        onActivate={(r) => projectId ? navigate(`/work-orders/${r.id}`) : setSelectedOrderId(r.id)}
        selectedKey={selectedOrderId ?? (projectId && values.wo ? values.wo : undefined)}
        rowLabel={(r) => t('all.openRow', 'Open {{label}}', { label: [r.wo_number, r.title].filter(Boolean).join(' · ') })}
        rowMenu={projectId ? rowMenu : undefined}
        onRowMenuOpenChange={onRowMenuOpenChange}
        accessibleName={terms.clientWorkOrder}
        tableId={projectId ? 'project-work-orders' : 'work-orders'}
        compactRows
        cardBelow={640}
        state={state}
        onRetry={() => { if (filterError) all.retryFigures(); else all.refetch(); }}
        errorSub={isReadTimeout(all.error) ? t('all.errorTimeout', { seconds: READ_TIMEOUT_MS / 1000, defaultValue: 'No answer in {{seconds}} seconds.' }) : t('all.errorReason', 'The list did not arrive. Try again.')}
        errorTitle={t('all.error', "Work orders couldn't load.")}
        emptyAction={rows.length === 0 && !anyFilterActive && canCreate ? { label: t('new.action', 'New work order'), onClick: () => setCreating(true), create: true, returnFocus: 'work-orders:new' } : undefined}
        emptyTitle={rows.length > 0 || anyFilterActive ? t('all.noMatch', 'No work order matches these filters.') : t('all.empty', 'No work orders yet.')}
        cardValuesEnd
        filteredEmpty={rows.length > 0 || anyFilterActive ? { message: t('all.noMatch', 'No work order matches these filters.'), clearFiltersLabel: t('all.clearAllFilters', 'Clear all filters'), onClearFilters: () => { setSearch(''); clear(); } } : undefined}
      />
      {selectedOrder && (
        <Drawer open title={selectedOrder.title} subtitle={selectedOrder.wo_number} onClose={() => setSelectedOrderId(null)}
          width="lg"
          headerContent={<div className="flex min-w-0 flex-1 items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="break-words text-section font-semibold text-popover-foreground">{selectedOrder.title}</h2>
              {selectedOrder.wo_number && <p className="mt-1 text-control text-muted-foreground">{selectedOrder.wo_number}</p>}
            </div>
            <Link className={buttonClasses('outline')} to={`/work-orders/${selectedOrder.id}`}
              onClick={closeDrawerOnFollow}><Icon name="arrow-up" aria-hidden className="size-3.5 rotate-45" />{t('all.openFullPage', 'Open full page')}</Link>
          </div>}
          footer={selectedPosition >= 0 ? (
            <div className="flex items-center justify-between gap-2 text-control text-muted-foreground">
              <span data-testid="work-orders-drawer-position" className="tabular-nums">
                {t('all.rowPosition', { position: selectedPosition + 1, total: sorted.length, defaultValue: 'Row {{position}} of {{total}}' })}
              </span>
              <span className="flex items-center gap-1">
                <Button variant="ghost" size="sm" className="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8" aria-label={t('all.previousRow', 'Previous row')}
                  disabled={selectedPosition <= 0} onClick={() => setSelectedOrderId(sorted[selectedPosition - 1].id)}>
                  <Icon name="chev" aria-hidden className="size-3.5 rotate-180" />
                </Button>
                <Button variant="ghost" size="sm" className="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8" aria-label={t('all.nextRow', 'Next row')}
                  disabled={selectedPosition >= sorted.length - 1} onClick={() => setSelectedOrderId(sorted[selectedPosition + 1].id)}>
                  <Icon name="chev" aria-hidden className="size-3.5" />
                </Button>
              </span>
            </div>
          ) : undefined}>
          <dl data-testid="work-orders-drawer-facts" className="grid grid-cols-2 gap-x-6 gap-y-4 text-control">
            {drawerFacts.map((column) => (
                <div key={column.key} className={cn('min-w-0', (column.key === 'project' || column.key === 'missing') && 'col-span-2')}>
                  <dt className="text-label text-muted-foreground">{column.header}</dt>
                  <dd className="mt-0.5 tabular-nums [&>span]:justify-start [&>span]:text-left">{column.key === 'project' ? (selectedOrder.project_name ?? '—')
                    : column.key === 'missing' && canOpenSteps && !all.exceptionPending && !all.exceptionError && selectedOrder.late === 0 && selectedOrder.openSteps === 0
                      ? t('drawer.none', 'None')
                    : column.key === 'missing' && !all.exceptionPending && !all.exceptionError && (selectedOrder.late > 0 || selectedOrder.openSteps > 0)
                      ? <span className="flex flex-wrap items-baseline gap-x-1.5" data-testid={`wo-missing-${selectedOrder.id}`}>
                        {selectedOrder.late > 0 && lateLine(selectedOrder)}
                        {selectedOrder.late > 0 && selectedOrder.openSteps > 0 && <span aria-hidden className="text-muted-foreground">·</span>}
                        {selectedOrder.openSteps > 0 && (canOpenSteps
                          ? <Link className="inline-flex items-center gap-1 font-medium text-primary-text hover:underline" to={`/work-orders/${encodeURIComponent(selectedOrder.id)}/billing#billing-steps`} onClick={closeDrawerOnFollow}>
                            {t('drawer.stepsLink', { count: selectedOrder.openSteps, defaultValue_one: '{{count}} billing step open', defaultValue_other: '{{count}} billing steps open' })}
                            <Icon name="arrow-up" aria-hidden className="size-3.5 rotate-90" />
                          </Link>
                          : <span className="text-muted-foreground">{t('all.openSteps', '{{count}} open', { count: selectedOrder.openSteps })}</span>)}
                      </span>
                      : column.cell(selectedOrder)}</dd>
                </div>
              ))}
          </dl>
        </Drawer>
      )}
      {/* A figure with no strip cell of its own keeps the single line of recovery; a failed cell carries its own Retry. */}
      {all.figuresError && (projectId || !(all.exceptionError || all.costError || all.billingError)) && (
        <p className="mt-2 text-control text-muted-foreground" role="status">
          {t('all.figuresError', 'Some figures could not be loaded.')}{' '}
          <button type="button" className="font-medium text-primary-text hover:underline" onClick={() => { void all.retryFigures(); }}>{ts('ui.listState.retry', 'Retry')}</button>
        </p>
      )}
      {creating && projectChoices.data && (
        <React.Suspense fallback={<span role="status">{ts('ui.listState.loading', 'Loading…')}</span>}>
        <NewWorkOrderModal refreshProjects={async () => { const result = await projectChoices.refetch(); if (result.error) throw result.error; }} projects={projectChoices.data} projectId={projectId ?? undefined} onClose={() => { setCreating(false); window.setTimeout(() => { const a = document.activeElement; if (!a || a === document.body || a.getAttribute('tabindex') === '-1') newOrderRef.current?.focus(); }, 0); }} />
        </React.Suspense>
      )}
      {(projectId || values.project) && (
        <React.Suspense fallback={null}>
        <WorkOrderProjectPanels projectId={projectId ?? values.project} projectManagerId={projectManagerId ?? null} />
        </React.Suspense>
      )}
    </ListPage>
  );
};

/** The page's one hidden-figures line (the library part), naming the strip figures this role does not see. */
const WorkOrdersHiddenFigures: React.FC<{ names: string[] }> = ({ names }) => {
  const { t } = useTranslation('workOrders');
  const reason = t('all.hiddenReason', 'Your role does not see them. Ask an admin for access.');
  useFigureReport(names.map((label) => ({ label, reason })));
  return <FigureHiddenLine named />;
};

export const WorkOrdersBoard: React.FC<WorkOrdersBoardProps> = (props) => <FigureScope><WorkOrdersBoardContent {...props} /></FigureScope>;

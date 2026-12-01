import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { useFeature } from '@/src/auth/useFeature';
import { useTranslation } from 'react-i18next';
import {
  Button, buttonClasses, cn, DataTable, GateNotice, Icon, FilterBar, ListPage, ProgressBar, StatTiles, StatusPill, useUrlFilters,
  type Column, type FilterBarFilter, type RowMenuItem, type StatTile,
} from '@/src/components/ui';
import { ExportButton } from '@/src/components/export/ExportButton';
import { useTerms } from '@/src/lib/i18n/terms';
import { statusLabel } from '@/src/lib/status/statusMap';
import { formatDay, formatTableMoney, formatTileMoney } from '@/src/lib/format';
import { planVariance } from '@/src/lib/workOrderPlanVsActual';
import { useWorkOrderDashboard } from '@/src/hooks/useWorkOrderDashboard';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useProjectWorkOrderLines, useWorkOrderAcceptances } from '@/src/hooks/useWorkOrderAcceptances';
import { useTasks } from '@/src/hooks/useTasks';
import { useWorkOrderLists } from '@/src/hooks/useWorkOrderLists';
import { WorkOrderListsProvider } from '@/src/components/WorkOrderListsProvider';
import { bucketWorkOrders, type WorkOrderGroupBy } from '@/src/lib/workOrderGrouping';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';
import type { WorkOrderStatus } from '@/src/lib/db/workOrders';
import type { WorkOrderAcceptanceWithLines } from '@/src/lib/db/workOrderAcceptances';
import { WorkOrderProjectPanels } from './WorkOrderProjectPanels';
import { NewWorkOrderModal } from './NewWorkOrderModal';
import { useWorkOrderProjectChoices } from '@/src/hooks/useWorkOrderProjectChoices';
import { useIsDesktop } from '@/src/components/ui/useIsDesktop';
import { dropBlankColumns } from '@/src/components/ui/dataTableColumns';
import { WorkOrderImport } from '../project-detail/WorkOrderImport';
import { ListFilterChips, type ListFilterDef } from '@/pages/lists/ListFilterChips';

const STATUSES: WorkOrderStatus[] = ['Draft', 'Issued', 'Closed', 'Cancelled'];
const FILTER_KEYS = ['q', 'status', 'project', 'discipline', 'wo', 'groupBy'] as const;

export interface WorkOrdersBoardProps {
  projectId?: string;
  projectCurrency?: string;
  projectManagerId?: string | null;
}

/**
 * The work-order dashboard (#2805): every work order the reader may see, or one project's on its Work orders tab, with
 * the figures its own page computes (progress, direct cost against budget, billed, open and late steps). A row opens the
 * work order. Money appears only where the work-order page shows it to the same role (invoice view right for billing,
 * plan view right for cost); the reads are a fixed set, never one per row.
 */
/** Direct cost above its planned budget: the work-order page's own variance rule. */
const isOver = (r: DashboardRow) => Boolean(r.cost) && planVariance(r.cost!.plan, r.cost!.direct).state === 'over';

const WorkOrdersBoardContent: React.FC<WorkOrdersBoardProps> = ({ projectId, projectCurrency, projectManagerId }) => {
  const { t } = useTranslation('workOrders');
  const { t: ts } = useTranslation();
  const terms = useTerms();
  const navigate = useNavigate();
  const isDesktop = useIsDesktop();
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
  const all = useWorkOrderDashboard(projectId, !projectId && values.project ? [values.project] : undefined);
  const { rows, canBilling, costState, disciplines } = all;
  const projectOrders = useProjectWorkOrders(projectId ?? '', Boolean(projectId));
  const projectLines = useProjectWorkOrderLines(projectId ?? '');
  const acceptances = useWorkOrderAcceptances(projectId ?? '');
  const tasks = useTasks(projectId ?? '', { tab: true });
  const lists = useWorkOrderLists();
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
  const openTasksByWorkOrder = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of tasks.data ?? []) {
      if (task.work_order_id && task.status !== 'Done' && !task.archived_at) {
        counts.set(task.work_order_id, (counts.get(task.work_order_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [tasks.data]);
  const projectRows = useMemo(() => projectId ? rows.map((row) => {
    const metadata = projectOrderMetadata.get(row.id);
    return { ...row, area_id: metadata?.area_id ?? null, group_id: metadata?.group_id ?? null };
  }) : rows, [projectId, projectOrderMetadata, rows]);

  const filtered = useMemo<DashboardRow[]>(() => {
    const q = values.q.trim().toLowerCase();
    return projectRows.filter((r) => (!q || [r.wo_number, r.title, r.project_name].some((v) => v?.toLowerCase().includes(q)))
      && (!values.status || (values.status === 'late' ? r.late > 0 : values.status === 'over' ? isOver(r)
        : values.status === 'active' ? r.status !== 'Cancelled'
          : values.status === 'performance' ? r.status === 'Issued' || r.status === 'Closed'
            : r.status === values.status))
      && (!values.project || Boolean(projectId) || r.project_id === values.project)
      && (!values.wo || r.id === values.wo)
      && (!values.discipline || r.disciplineIds.includes(values.discipline)));
  }, [projectId, projectRows, values.q, values.status, values.project, values.wo, values.discipline]);

  const projects = useMemo(() => [...new Map(rows.map((r) => [r.project_id, r.project_name ?? r.project_id])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1])), [rows]);
  const usedDisciplines = useMemo(() => {
    const used = new Set(rows.flatMap((r) => r.disciplineIds));
    return disciplines.filter((d) => used.has(d.id));
  }, [rows, disciplines]);
  const projectFilterDefs = useMemo<ListFilterDef[]>(() => [
    ...(usedDisciplines.length > 0 ? [{
      key: 'discipline',
      label: t('all.filter.discipline', 'Discipline'),
      kind: 'select' as const,
      options: usedDisciplines.map((discipline) => ({ value: discipline.id, label: discipline.name })),
    }] : []),
    ...(projectId && rows.length > 0 ? [{
      key: 'wo',
      label: t('projectBoard.orderFilter', 'Order'),
      kind: 'select' as const,
      options: rows.map((row) => ({ value: row.id, label: row.wo_number ?? row.title })),
    }] : []),
  ], [projectId, rows, t, usedDisciplines]);

  const filters: FilterBarFilter[] = [
    { key: 'status', label: t('all.filter.status', 'Filter by status'), kind: 'segment', semantics: 'tabs',
      // Late sits first: what is off track leads (screen rules); it is not a status, so it has no pill colour.
      options: [{ value: 'late', label: t('all.filter.late', 'Late') },
        ...(costState === 'shown' ? [{ value: 'over', label: t('all.filter.over', 'Over budget') }] : []),
        ...(projectId ? [
          { value: 'active', label: t('projectBoard.filter.active', 'Active') },
          { value: 'performance', label: t('projectBoard.filter.performance', 'Performance') },
        ] : []),
        ...STATUSES.map((s) => ({ value: s, label: statusLabel('workOrder', s, ts) }))] },
    ...(!projectId && projects.length > 1 ? [{ key: 'project', label: t('all.filter.project', 'Project'), kind: 'select' as const,
      options: projects.map(([value, label]) => ({ value, label })) }] : []),
    ...(usedDisciplines.length > 0 ? [{ key: 'discipline', label: t('all.filter.discipline', 'Discipline'), kind: 'select' as const,
      options: usedDisciplines.map((d) => ({ value: d.id, label: d.name })) }] : []),
  ];

  const pendingMark = all.figuresPending ? '…' : '—';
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
  }, [projectOrders.isError, projectOrders.isPending, projectOrderMetadata, ts]);
  const columns = useMemo<Column<DashboardRow>[]>(() => [
    { key: 'number', header: t('all.col.workOrder', 'Work order'), kind: 'primary', rowHeader: true,
      // A work order with no number leads with its title, so unnumbered rows do not all read the same.
      cell: (r) => r.wo_number ?? <span className="line-clamp-2" title={r.title}>{r.title}</span>,
      secondaryCell: (r) => <>
        {r.wo_number && <span className="line-clamp-2" title={r.title}>{r.title}</span>}
        {projectId && r.status === 'Draft' && may('transition', 'workOrder')
          && projectOrderMetadata.get(r.id)?.issue_eligibility !== 'allowed' && issueGate(r.id)}
      </>, size: 200,
      primaryTitle: (r) => `${r.wo_number ?? ''} ${r.title}`.trim(), exportValue: (r) => r.wo_number ?? '' },
    ...(projectId ? [] : [{ key: 'project', header: t('project', 'Project'), size: 200, cell: (r: DashboardRow) => (r.project_name ? <span className="line-clamp-2" title={r.project_name}>{r.project_name}</span> : '—'), exportValue: (r: DashboardRow) => r.project_name ?? '' }]),
    { key: 'status', header: t('common:projects.columns.status', 'Status'), kind: 'status', size: 122, cell: (r) => <StatusPill record="workOrder" state={r.status} />,
      exportValue: (r) => statusLabel('workOrder', r.status, ts) },
    ...(projectId ? [{ key: 'customerPo', header: t('projectBoard.customerPo', 'Customer PO'), kind: 'meta' as const, size: 150,
      cell: (r: DashboardRow) => projectOrderMetadata.get(r.id)?.client_po_number ?? '—',
      exportValue: (r: DashboardRow) => projectOrderMetadata.get(r.id)?.client_po_number ?? '' }] : []),
    ...(projectId && lists.hasLists ? [
      { key: 'area', header: t('projectBoard.area', 'Area'), kind: 'meta' as const, size: 140,
        cell: (r: DashboardRow) => lists.areas.find((entry) => entry.id === projectOrderMetadata.get(r.id)?.area_id)?.name ?? '—',
        exportValue: (r: DashboardRow) => lists.areas.find((entry) => entry.id === projectOrderMetadata.get(r.id)?.area_id)?.name ?? '' },
      { key: 'group', header: t('projectBoard.group', 'Group'), kind: 'meta' as const, size: 140,
        cell: (r: DashboardRow) => lists.groups.find((entry) => entry.id === projectOrderMetadata.get(r.id)?.group_id)?.name ?? '—',
        exportValue: (r: DashboardRow) => lists.groups.find((entry) => entry.id === projectOrderMetadata.get(r.id)?.group_id)?.name ?? '' },
    ] : []),
    ...(projectId ? [{ key: 'orderDate', header: t('projectBoard.orderDate', 'Order date'), kind: 'date' as const, size: 118,
      cell: (r: DashboardRow) => projectOrderMetadata.get(r.id)?.order_date ? formatDay(projectOrderMetadata.get(r.id)!.order_date!) : '—',
      exportValue: (r: DashboardRow) => projectOrderMetadata.get(r.id)?.order_date ?? '', exportType: 'date' as const }] : []),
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
    ...(projectId && canBilling ? [{ key: 'closing', header: t('projectBoard.closingValue', 'Closing value'), kind: 'money' as const, size: 176, keepWhenBlank: true,
      cell: (r: DashboardRow) => {
        const value = projectOrderMetadata.get(r.id)?.closing_value;
        return r.status === 'Closed' && value !== null && value !== undefined
          ? <span data-testid={`wo-closing-${r.id}`} className="tabular-nums whitespace-nowrap">{formatTableMoney(value, projectCurrency ?? '')}</span>
          : '—';
      },
      exportValue: (r: DashboardRow) => {
        const value = projectOrderMetadata.get(r.id)?.closing_value;
        return r.status === 'Closed' && value !== null && value !== undefined ? value : '';
      }, exportType: 'number' as const }] : []),
    { key: 'missing', header: t('missing.title', 'Still missing'), align: 'num', size: 118,
      cell: (r) => (r.openSteps === 0 && r.late === 0 ? '—' : (
        <span className="block text-right tabular-nums" data-testid={`wo-missing-${r.id}`}>
          {r.openSteps > 0 && <span className="block whitespace-nowrap">{t('all.openSteps', '{{count}} open', { count: r.openSteps })}</span>}
          {r.late > 0 && <span className="block whitespace-nowrap font-medium text-warning-foreground">{t('all.late', '{{count}} late', { count: r.late })}</span>}
        </span>
      )) },
    ...(projectId ? [{ key: 'openTasks', header: t('projectBoard.openTasks', 'Open tasks'), size: 122, cell: (r: DashboardRow) => (
      <Link to={`/projects/${encodeURIComponent(projectId)}/tasks?wo=${encodeURIComponent(r.id)}`} className="whitespace-nowrap font-medium text-primary-text hover:underline">
        {tasks.isPending || tasks.isError ? '—' : t('projectBoard.openTasksCount', 'Open tasks · {{count}}', { count: openTasksByWorkOrder.get(r.id) ?? 0 })}
      </Link>
    ) }] : []),
    { key: 'end', header: t('all.col.end', 'End'), kind: 'date', align: 'num', size: 108, cell: (r) => (r.end_date ? <span className="whitespace-nowrap">{formatDay(r.end_date)}</span> : '—'),
      exportValue: (r) => r.end_date ?? '', exportType: 'date' },
  ], [t, ts, projectId, projectCurrency, projectOrderMetadata, issueGate, may, lists.hasLists, lists.areas, lists.groups, costState, canBilling, pendingMark, tasks.isError, tasks.isPending, openTasksByWorkOrder]);
  const exportColumns = useMemo<Column<DashboardRow>[]>(() => projectId
    ? [...columns, {
      key: 'title', header: t('projectBoard.title', 'Title'), cell: () => '', exportValue: (row) => row.title,
    }]
    : columns, [columns, projectId, t]);

  // The dashboard's head: money for the work orders in scope (one currency only; a second would need a second line per
  // figure), then the two exceptions as counts that filter the table. Scope = the project (tab or filter), not the search.
  const mobileColumns = useMemo(() => dropBlankColumns(columns, filtered, undefined, !all.isPending)
    .filter((column) => !['number', 'project', 'status'].includes(column.key)), [columns, filtered, all.isPending]);

  const scoped = useMemo(() => (values.project ? rows.filter((r) => r.project_id === values.project) : rows), [rows, values.project]);
  const tiles = useMemo<StatTile[]>(() => {
    const billed = scoped.map((r) => r.billing).filter((b): b is NonNullable<DashboardRow['billing']> => Boolean(b?.complete));
    const currency = billed[0]?.currency;
    const sum = (f: (b: typeof billed[number]) => number) => billed.reduce((s, b) => s + f(b), 0);
    const money: StatTile[] = canBilling && currency && !billed.some((b) => b.currency !== currency) ? [
      { label: t('all.tile.orderValue', 'Order value'), value: formatTileMoney(sum((b) => b.orderNet), currency) },
      { label: t('all.tile.billed', 'Billed'), value: formatTileMoney(sum((b) => b.invoiced), currency) },
      { label: t('all.tile.toBill', 'Left to bill'), value: formatTileMoney(sum((b) => Math.max(0, b.orderNet - b.invoiced)), currency) },
    ] : [];
    const count = (key: 'late' | 'over', n: number, label: string) => ({
      label,
      value: (
        <button type="button" data-testid={`work-orders-tile-${key}`} aria-pressed={values.status === key}
          aria-label={t(`all.tile.${key}Show`, key === 'late' ? 'Show late work orders ({{count}})' : 'Show work orders over budget ({{count}})', { count: n })}
          onClick={() => setFilters({ status: values.status === key ? '' : key })}
          className={`-my-0.5 rounded-sm text-left leading-10 tabular-nums hover:underline focus-visible:outline-2 focus-visible:outline-ring ${n > 0 ? 'text-warning-foreground' : ''}`}>
          {n}
        </button>
      ),
    });
    return [
      ...money,
      count('late', scoped.filter((r) => r.late > 0).length, t('all.tile.late', 'Late')),
      ...(costState === 'shown' ? [count('over', scoped.filter(isOver).length, t('all.tile.over', 'Over budget'))] : []),
    ];
  }, [scoped, canBilling, costState, values.status, setFilters, t]);

  const exceptionCount = costState === 'shown' ? 2 : 1;
  const positionTiles = tiles.slice(0, -exceptionCount);
  const exceptionTiles = tiles.slice(-exceptionCount);
  const hasSummary = positionTiles.length > 0 || scoped.some((row) => row.late > 0 || (costState === 'shown' && isOver(row)));
  const summary = (
    <div className="space-y-4">
      {scoped.some((r) => r.late > 0 || (costState === 'shown' && isOver(r))) && <div className="flex flex-wrap gap-x-8 gap-y-1 rounded-md border border-border bg-card px-4 py-1">
        {exceptionTiles.map((tile, index) => <div key={index} className="flex items-center gap-2 text-control"><span>{tile.label}</span>{tile.value}</div>)}
      </div>}
      {positionTiles.length > 0 && <StatTiles tiles={positionTiles} columns={positionTiles.length} />}
    </div>
  );

  const state = all.isPending ? 'loading' : all.isError ? 'error' : filtered.length === 0 ? 'empty' : undefined;
  const groupBy: WorkOrderGroupBy | null = projectId && lists.hasLists && (values.groupBy === 'area' || values.groupBy === 'group')
    ? values.groupBy
    : null;
  const groupedRows = useMemo(() => groupBy
    ? bucketWorkOrders(filtered, groupBy === 'area' ? lists.liveAreas : lists.liveGroups,
      (row) => projectOrderMetadata.get(row.id)?.[groupBy === 'area' ? 'area_id' : 'group_id'])
    : null, [filtered, groupBy, lists.liveAreas, lists.liveGroups, projectOrderMetadata]);
  const groupEntries = groupBy === 'area' ? lists.liveAreas : lists.liveGroups;
  const groupEntryIds = useMemo(() => new Set(groupEntries.map((entry) => entry.id)), [groupEntries]);
  const nativeGroupBy = groupBy ? (row: DashboardRow) => {
    const id = projectOrderMetadata.get(row.id)?.[groupBy === 'area' ? 'area_id' : 'group_id'];
    return id && groupEntryIds.has(id) ? id : '';
  } : undefined;
  const nativeGroupOrder = groupedRows?.map((bucket) => bucket.key ?? '') ?? [];
  const nativeGroupLabels = useMemo(() => new Map((groupedRows ?? []).map((bucket) => [
    bucket.key ?? '',
    bucket.entry?.name ?? (groupBy === 'area' ? t('projectBoard.groupBy.noArea', 'No area') : t('projectBoard.groupBy.noGroup', 'No group')),
  ])), [groupBy, groupedRows, t]);
  const nativeGroupCounts = useMemo(() => new Map((groupedRows ?? []).map((bucket) => [bucket.key ?? '', bucket.rows.length])), [groupedRows]);
  const renderTable = (tableRows: DashboardRow[], tableId: string) => (
    <DataTable<DashboardRow>
      rows={tableRows}
      columns={columns}
      mobileCardTitle={(row) => <div className="space-y-1.5">
        <span className="block font-semibold">{row.wo_number ?? row.title}</span>
        {row.wo_number && <span className="block text-control text-muted-foreground">{row.title}</span>}
        {!projectId && <span className="block text-control text-muted-foreground">{row.project_name ?? '—'}</span>}
        <StatusPill record="workOrder" state={row.status} />
        {projectId && row.status === 'Draft' && may('transition', 'workOrder')
          && projectOrderMetadata.get(row.id)?.issue_eligibility !== 'allowed' && issueGate(row.id)}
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
      rowMenu={projectId ? (row): RowMenuItem[] => {
        const order = projectOrderMetadata.get(row.id);
        const bastRows = acceptancesByOrder.get(row.id) ?? [];
        const draftBasts = bastRows.filter((acceptance) => acceptance.status === 'Draft' && !acceptance.withdrawn_at);
        const record = { status: row.status };
        const contractAction = (action: string, acceptanceId?: string) => {
          const query = new URLSearchParams({ wo: row.id, action });
          if (acceptanceId) query.set('acceptance', acceptanceId);
          navigate(`/projects/${encodeURIComponent(projectId)}/contract?${query.toString()}`);
        };
        return [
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
          ...((row.status === 'Issued' || row.status === 'Closed') && may('create', 'salesInvoice')
            ? [{ label: t('projectBoard.actions.raiseInvoice', 'Raise invoice'), onClick: () => navigate(`/projects/${encodeURIComponent(projectId)}/contract?wo=${encodeURIComponent(row.id)}&invoice=1`) }] : []),
        ];
      } : undefined}
      accessibleName={terms.clientWorkOrder}
      tableId={tableId}
      groupBy={nativeGroupBy}
      groupOrder={groupBy ? nativeGroupOrder : undefined}
      groupLabel={groupBy ? (key) => <>
        {nativeGroupLabels.get(key) ?? (groupBy === 'area' ? t('projectBoard.groupBy.noArea', 'No area') : t('projectBoard.groupBy.noGroup', 'No group'))}
        <span className="ml-2 font-normal text-muted-foreground">{nativeGroupCounts.get(key) ?? 0}</span>
      </> : undefined}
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
  );
  return (
    <ListPage
      title={terms.clientWorkOrder}
      desktopToolbarClassName="max-sm:!grid-cols-[minmax(0,1fr)_auto] max-sm:[&_[data-testid=list-page-action-group]]:col-start-2"
      embedded={Boolean(projectId)}
      primaryAction={projectId
        ? (all.isPending || rows.length > 0 ? newButton : undefined)
        : newButton || workInHand ? <div className="flex flex-wrap items-center gap-2">{workInHand}{newButton}</div> : undefined}
      headingLevel={projectId ? 2 : 1}
      count={all.isPending ? undefined : rows.length}
      exportAction={!projectId && <ExportButton rows={filtered} columns={exportColumns} entity="WorkOrders" />}
      exportImport={projectId ? {
        content: <>
          {projectCurrency && <WorkOrderImport projectId={projectId} currency={projectCurrency} projectManagerId={projectManagerId} />}
          <ExportButton rows={filtered} columns={exportColumns} entity="WorkOrders" />
        </>,
      } : undefined}
      searchConfig={projectId ? {
        value: values.q,
        onChange: (q) => setFilters({ q }),
        placeholder: t('all.searchShort', 'Search'),
        ariaLabel: t('all.search', 'Search by number, title or project'),
        module: 'work-orders',
        resultCount: filtered.length,
      } : undefined}
      viewsConfig={projectId ? {
        options: [
          { value: 'all', label: t('all.filter.all', 'All') },
          ...(filters.find((filter) => filter.key === 'status')?.options ?? []).map((option) => ({ value: option.value, label: option.label })),
        ],
        value: values.status || 'all',
        onChange: (status) => setFilters({ status: status === 'all' ? '' : status }),
        ariaLabel: t('all.filter.status', 'Filter by status'),
        semantics: 'tabs',
      } : undefined}
      filterBuilder={projectId && projectFilterDefs.length > 0 ? <ListFilterChips
        defs={projectFilterDefs}
        values={{ discipline: values.discipline, wo: values.wo }}
        onChange={(next) => setFilters({ discipline: next.discipline ?? '', wo: next.wo ?? '' })}
      /> : undefined}
      groupConfig={projectId && lists.hasLists ? {
        label: t('projectBoard.groupBy.label', 'Group by'),
        value: groupBy ?? 'none',
        onChange: (value) => setFilters({ groupBy: value === 'none' ? '' : value }),
        options: [
          { value: 'none', label: t('projectBoard.groupBy.none', 'None') },
          ...(lists.liveAreas.length > 0 ? [{ value: 'area', label: t('projectBoard.groupBy.area', 'Area') }] : []),
          ...(lists.liveGroups.length > 0 ? [{ value: 'group', label: t('projectBoard.groupBy.group', 'Group') }] : []),
        ],
      } : undefined}
      showing={projectId && !all.isPending ? { shown: filtered.length, total: projectRows.length } : undefined}
      banner={rows.length > 0 && hasSummary ? (isDesktop
        ? <div className={cn('mb-4', projectId && '[--space-content-inset:var(--panel-inset)]')}>{summary}</div>
        : <details className="mb-4 rounded-md border border-border bg-card"><summary className="cursor-pointer px-4 py-3 text-control font-medium">{t('all.summary', 'Summary')}</summary><div className="px-4 pb-4">{summary}</div></details>) : undefined}
      filters={!projectId && (
        <FilterBar
          searchKey="q"
          searchLabel={t('all.search', 'Search by number, title or project')}
          searchPlaceholder={t('all.searchShort', 'Search')}
          filters={filters}
          values={values}
          onChange={(key, value) => setFilters({ [key]: value })}
          onClear={clear}
          shown={filtered.length}
          total={filtered.length < rows.length ? rows.length : undefined}
          className="[&_[data-testid=status-filter-scroll]]:order-last [&_[data-testid=status-filter-scroll]]:!w-full [&_[role=tablist]]:!flex-nowrap [&_[role=tablist]]:!w-max [&_[role=tab]]:whitespace-nowrap"
          module="work-orders"
        />
      )}
    >
      {renderTable(filtered, projectId ? 'project-work-orders' : 'work-orders')}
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

export const WorkOrdersBoard: React.FC<WorkOrdersBoardProps> = (props) => props.projectId
  ? <WorkOrderListsProvider><WorkOrdersBoardContent {...props} /></WorkOrderListsProvider>
  : <WorkOrdersBoardContent {...props} />;

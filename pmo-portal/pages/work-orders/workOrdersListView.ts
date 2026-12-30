/**
 * The SPK list's block configuration (#3278 slice 2, map #3277).
 *
 * One component serves both places this list appears — the module list `/work-orders` and a
 * project's SPK tab (`/projects/:projectId/orders`) — so its view lives here, not in either page.
 * The assembled `ListPage` block owns the chrome; this module produces the props it takes: its view
 * pills (the status bar the tab shipped with, plus the two exception views), its + Add filter
 * chips, the reduction, the summary strip's figures and the import scope rule.
 *
 * Pure: no React state, no hooks. Money is formatted here with the app's formatter so a figure never
 * re-implements money formatting.
 */
import type { TFunction } from 'i18next';
import type { ListFilterDef, ListFilterValues } from '../lists/ListFilterChips';
import type { ListSummaryConfig } from '@/src/components/templates/ListPageSummary';
import type { StatusTranslate } from '@/src/lib/status/statusMap';
import { statusLabel } from '@/src/lib/status/statusMap';
import type { WorkOrderStatus } from '@/src/lib/db/workOrders';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';
import { planVariance } from '@/src/lib/workOrderPlanVsActual';
import type { ExactMoney } from '@/src/lib/projectFinances';
import { formatBandMoney, formatCurrency } from '@/src/lib/format';

/** Per-person, per-list key for the column chooser (and the sort, once saved). */
export const WORK_ORDERS_LIST_ID = 'work-orders';

/** The page sizes the SPK list offers (owner ruling 2026-12-20): 25 is the default. */
export const WORK_ORDER_PAGE_SIZES = [25, 50, 100] as const;
export const DEFAULT_WORK_ORDER_PAGE_SIZE = 25;

/** A `pageSize` address value as one of the offered sizes; anything else is the default. */
export function parseWorkOrderPageSize(raw: string): number {
  const n = Number.parseInt(raw, 10);
  return (WORK_ORDER_PAGE_SIZES as readonly number[]).includes(n) ? n : DEFAULT_WORK_ORDER_PAGE_SIZE;
}

/** The status views, in the order the bar reads them: what is off track leads. */
export const WORK_ORDER_STATUSES: readonly WorkOrderStatus[] = ['Draft', 'Issued', 'Closed', 'Cancelled'];
/** The two exception views. They are not statuses, so they carry no pill colour. */
export const LATE_VIEW = 'late';
export const OVER_VIEW = 'over';
/** No view chosen: every row the reader may see. */
export const ALL_VIEW = '';
// The chip builder reserves an empty value for an unfinished rule.
export const ALL_STATUS_OPTION = 'all';

/** The URL parameters this list owns (`q` is the search). */
export const WORK_ORDER_FILTER_KEYS = ['q', 'status', 'project', 'discipline', 'wo'] as const;
export type WorkOrderFilterKey = (typeof WORK_ORDER_FILTER_KEYS)[number];

export interface WorkOrderListViewState {
  q: string;
  /** `''` (all) · `late` · `over` · a work order status. */
  status: string;
  /** `''` (all projects) · a project id. */
  project: string;
  /** `''` (all disciplines) · a discipline id. */
  discipline: string;
  /** `''` (all SPKs) · a work-order id. Used by the project's Orders tab. */
  wo?: string;
}

export const EMPTY_WORK_ORDER_LIST_VIEW: WorkOrderListViewState = { q: '', status: '', project: '', discipline: '', wo: '' };

/** Direct cost above its planned budget: the work-order page's own variance rule. */
export function isOverBudget(row: DashboardRow): boolean {
  return Boolean(row.cost) && planVariance(row.cost!.plan, row.cost!.direct).state === 'over';
}

/** The rows the pills, the chips and the search keep. */
export function applyWorkOrderListView(
  rows: readonly DashboardRow[],
  state: WorkOrderListViewState,
): DashboardRow[] {
  const q = state.q.trim().toLowerCase();
  return rows.filter((row) => (
    (!q || [row.wo_number, row.title, row.project_name].some((value) => value?.toLowerCase().includes(q)))
    && (!state.status
      || (state.status === LATE_VIEW ? row.late > 0
        : state.status === OVER_VIEW ? isOverBudget(row)
          : state.status === 'active' ? row.status !== 'Cancelled'
            : state.status === 'performance' ? row.status === 'Issued' || row.status === 'Closed'
          : row.status === state.status))
    && (!state.project || row.project_id === state.project)
    && (!state.wo || row.id === state.wo)
    && (!state.discipline || row.disciplineIds.includes(state.discipline))
  ));
}

/** The projects in view, named, for the Project chip and the import scope rule below. */
export function workOrderProjects(rows: readonly DashboardRow[]): [string, string][] {
  return [...new Map(rows.map((row) => [row.project_id, row.project_name ?? row.project_id])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]));
}

/** The disciplines actually in use, named — a discipline no row carries is not offered. */
export function workOrderDisciplines(
  rows: readonly DashboardRow[],
  disciplines: readonly { id: string; name: string }[],
): { id: string; name: string }[] {
  const used = new Set(rows.flatMap((row) => row.disciplineIds));
  return disciplines.filter((discipline) => used.has(discipline.id));
}

/**
 * The + Add filter chips (Project where more than one is in view, Discipline where a row carries
 * one). The chips themselves are the shared builder (`pages/lists/ListFilterChips.tsx`).
 */
export function workOrderFilterDefs(
  t: TFunction,
  options: {
    projects: readonly [string, string][];
    disciplines: readonly { id: string; name: string }[];
    showProject: boolean;
    statusOptions?: readonly { value: string; label: string; count?: number }[];
    orders?: readonly [string, string][];
    showOrder?: boolean;
  },
): ListFilterDef[] {
  return [
    ...(options.statusOptions ? [{ key: 'status', label: t('common:projects.columns.status', 'Status'), kind: 'select' as const, options: options.statusOptions.map(({ value, label, count }) => ({
      value: value || ALL_STATUS_OPTION, label: count == null ? label : `${label} ${count}`,
    })) }] : []),
    ...(options.showProject && options.projects.length > 1
      ? [{
        key: 'project',
        label: t('workOrders:all.filter.project', 'Project'),
        kind: 'select' as const,
        options: options.projects.map(([value, label]) => ({ value, label })),
      }]
      : []),
    ...(options.showOrder && options.orders?.length
      ? [{
        key: 'wo',
        label: t('projectBoard.orderFilter', 'Order'),
        kind: 'select' as const,
        options: options.orders.map(([value, label]) => ({ value, label })),
      }]
      : []),
    ...(options.disciplines.length > 0
      ? [{
        key: 'discipline',
        label: t('workOrders:all.filter.discipline', 'Discipline'),
        kind: 'select' as const,
        options: options.disciplines.map((discipline) => ({ value: discipline.id, label: discipline.name })),
      }]
      : []),
  ];
}

/** The chips' values for the filters in force. */
export function workOrderFilterValues(state: WorkOrderListViewState): ListFilterValues {
  const values: ListFilterValues = {};
  if (state.status) values.status = state.status;
  if (state.project) values.project = state.project;
  if (state.discipline) values.discipline = state.discipline;
  if (state.wo) values.wo = state.wo;
  return values;
}

/** The groupings the list offers (map: Group is on every table). */
export const WORK_ORDER_GROUPS = ['none', 'status', 'project', 'discipline', 'area', 'group'] as const;
export type WorkOrderGroupMode = (typeof WORK_ORDER_GROUPS)[number];

export function workOrderGroupOptions(
  t: TFunction,
  options: { showProject: boolean; showDiscipline: boolean; showArea?: boolean; showGroup?: boolean },
): { value: WorkOrderGroupMode; label: string }[] {
  return [
    { value: 'none', label: t('projects:groupBy.none', 'Group by: None') },
    { value: 'status', label: t('projects:groupBy.status', 'Group by: Status') },
    ...(options.showProject ? [{ value: 'project' as const, label: t('workOrders:all.filter.project', 'Project') }] : []),
    ...(options.showDiscipline ? [{ value: 'discipline' as const, label: t('workOrders:all.filter.discipline', 'Discipline') }] : []),
    ...(options.showArea ? [{ value: 'area' as const, label: t('workOrders:projectBoard.groupBy.area', 'Area') }] : []),
    ...(options.showGroup ? [{ value: 'group' as const, label: t('workOrders:projectBoard.groupBy.group', 'Group') }] : []),
  ];
}

/**
 * The view pills: All, then Late, Over budget (only where cost is readable) and the four statuses.
 * The tab's status bar, as pills.
 */
export function workOrderViewOptions(
  t: TFunction,
  tStatus: StatusTranslate,
  options: { costShown: boolean; projectMode?: boolean },
): { value: string; label: string }[] {
  return [
    { value: ALL_VIEW, label: t('common:ui.filterBar.all', 'All') },
    { value: LATE_VIEW, label: t('workOrders:all.filter.late', 'Late') },
    ...(options.costShown ? [{ value: OVER_VIEW, label: t('workOrders:all.filter.over', 'Over budget') }] : []),
    ...(options.projectMode ? [
      { value: 'active', label: t('projectBoard.filter.active', 'Active') },
      { value: 'performance', label: t('projectBoard.filter.performance', 'Performance') },
    ] : []),
    ...WORK_ORDER_STATUSES.map((status) => ({ value: status as string, label: statusLabel('workOrder', status, tStatus) })),
  ];
}

/**
 * The summary strip over the rows in view (the project scope, never the search — a figure must not
 * hide itself): the money the reader may see, then the two exception counts that filter the list.
 * Money appears only when every billing figure in view is complete and in one currency; a second
 * currency would need a second line per figure.
 */
export function workOrderSummaryConfig(
  rows: readonly DashboardRow[],
  t: TFunction,
  options: {
    canBilling: boolean;
    costShown: boolean;
    exceptionTone?: boolean;
    /** The reader cannot see every step, so a late count would be a wrong number: the figure is left out. */
    lateHidden?: boolean;
    exceptionPending?: boolean;
    costPending?: boolean;
    exceptionError?: boolean;
    costError?: boolean;
    /** The billing read failed: the money figures keep their labels and offer Retry. */
    billingError?: boolean;
    /** One recovery for every failed strip figure (E09-REQ-27). */
    onRetryFigures?: () => void;
    /** The view in force, so the figure that is applied reads as pressed. */
    activeView: string;
    onView: (view: string) => void;
  },
): ListSummaryConfig {
  const billed = rows.map((row) => row.billing).filter((b): b is NonNullable<DashboardRow['billing']> => Boolean(b?.complete));
  const currency = billed[0]?.currency;
  const sum = (pick: (billing: NonNullable<DashboardRow['billing']>) => number) =>
    billed.reduce((total, billing) => total + pick(billing), 0);

  const context = t('workOrders:all.tile.ofWorkOrders', { count: rows.length, defaultValue_one: 'of {{count}} work order', defaultValue_other: 'of {{count}} work orders' });
  // The money figures carry the short caption so it stays on the figure's own line in a longer language.
  const billedContext = t('workOrders:all.tile.ofCount', { count: billed.length, defaultValue: 'of {{count}}' });
  const figures = options.canBilling && currency && !billed.some((b) => b.currency !== currency)
    ? [
      { label: t('workOrders:all.tile.orderValue', 'Order value'), value: options.billingError ? undefined : formatBandMoney(sum((b) => b.orderNet), currency), exactValue: options.billingError ? undefined : formatCurrency(sum((b) => b.orderNet), currency, { precision: 'minor' }), sub: billedContext, error: Boolean(options.billingError), ...(options.billingError && options.onRetryFigures ? { onRetry: options.onRetryFigures } : {}) },
      { label: t('workOrders:all.tile.billed', 'Billed'), value: options.billingError ? undefined : formatBandMoney(sum((b) => b.invoiced), currency), exactValue: options.billingError ? undefined : formatCurrency(sum((b) => b.invoiced), currency, { precision: 'minor' }), sub: billedContext, error: Boolean(options.billingError), ...(options.billingError && options.onRetryFigures ? { onRetry: options.onRetryFigures } : {}) },
      { label: t('workOrders:all.tile.toBill', 'Left to bill'), value: options.billingError ? undefined : formatBandMoney(sum((b) => Math.max(0, b.orderNet - b.invoiced)), currency), exactValue: options.billingError ? undefined : formatCurrency(sum((b) => Math.max(0, b.orderNet - b.invoiced)), currency, { precision: 'minor' }), sub: billedContext, error: Boolean(options.billingError), ...(options.billingError && options.onRetryFigures ? { onRetry: options.onRetryFigures } : {}) },
    ]
    : [];

  const exceptions = [
    ...(options.lateHidden ? [] : [{ key: 'late', label: t('workOrders:all.tile.late', 'Late'), value: rows.filter((row) => row.late > 0).length, view: LATE_VIEW }]),
    ...(options.costShown
      ? [{ key: 'over', label: t('workOrders:all.tile.over', 'Over budget'), value: rows.filter(isOverBudget).length, view: OVER_VIEW }]
      : []),
  ].map((figure) => {
    const pending = figure.key === 'late' ? options.exceptionPending : options.costPending;
    const error = figure.key === 'late' ? options.exceptionError : options.costError;
    return {
      key: figure.key,
      tone: options.exceptionTone && !pending && !error && figure.value > 0 ? 'destructive' as const : 'default' as const,
      label: figure.label,
      value: pending ? '…' : error ? undefined : figure.value,
      error: Boolean(error),
      ...(error && options.onRetryFigures ? { onRetry: options.onRetryFigures } : {}),
      sub: context,
      testId: `work-orders-tile-${figure.key}`,
      active: options.activeView === figure.view,
      ariaLabel: figure.key === 'late'
        ? t('workOrders:all.tile.lateShow', 'Show late work orders ({{count}})', { count: figure.value })
        : t('workOrders:all.tile.overShow', 'Show work orders over budget ({{count}})', { count: figure.value }),
      onClick: pending || error ? undefined : () => options.onView(options.activeView === figure.view ? ALL_VIEW : figure.view),
    };
  });

  return { exceptions, figures, oneLineCaptions: true };
}

/**
 * The strip while the rows load: the same labels with grey blocks, so the toolbar and the table do not
 * jump down when the figures arrive (picture state 4).
 */
export function workOrderLoadingSummary(t: TFunction, options: { canBilling: boolean; costShown: boolean; lateShown: boolean }): ListSummaryConfig {
  const exceptions = [
    ...(options.lateShown ? [{ key: 'late', label: t('workOrders:all.tile.late', 'Late') }] : []),
    ...(options.costShown ? [{ key: 'over', label: t('workOrders:all.tile.over', 'Over budget') }] : []),
  ].map((figure) => ({ ...figure, value: '', testId: `work-orders-tile-${figure.key}` }));
  const figures = options.canBilling
    ? [t('workOrders:all.tile.orderValue', 'Order value'), t('workOrders:all.tile.billed', 'Billed'), t('workOrders:all.tile.toBill', 'Left to bill')].map((label) => ({ label, value: '' }))
    : [];
  return { pending: true, exceptions, figures, oneLineCaptions: true };
}

/**
 * Import needs ONE project: a work order draws down that project's contract ceiling, so the wizard
 * reads that project's currency, areas and contract lines. The project's SPK tab passes its id; the
 * module list passes nothing and the Project chip supplies it. With neither, the Import item is
 * absent rather than dead (stated exception, floor doc §3).
 */
export function workOrderImportProject(projectId: string | undefined, state: WorkOrderListViewState): string | null {
  return projectId || state.project || null;
}

/** An exact-money figure (`string` in this codebase) as a comparable number, or null when unread. */
const unitsOrNull = (value: ExactMoney | null | undefined): number | null => {
  if (value === null || value === undefined) return null;
  const units = Number(value);
  return Number.isFinite(units) ? units : null;
};

/**
 * The value a column sorts by, for the block's `sortTableRows`: a string, a number, or null (an
 * unread figure), which the block always sorts to the bottom.
 */
export function workOrderSortValue(row: DashboardRow, key: string): string | number | null {
  switch (key) {
    case 'number': return (row.wo_number ?? row.title).toLowerCase();
    case 'project': return (row.project_name ?? '').toLowerCase();
    case 'status': return WORK_ORDER_STATUSES.indexOf(row.status);
    case 'progress': return typeof row.progress === 'number' ? row.progress : null;
    case 'cost': return unitsOrNull(row.cost?.direct);
    case 'costBasis': {
      if (!row.cost) return null;
      const variance = planVariance(row.cost.plan, row.cost.direct);
      return variance.state === 'over' ? unitsOrNull(variance.by) : unitsOrNull(row.cost.plan);
    }
    case 'budget': return unitsOrNull(row.cost?.plan);
    case 'value': return row.billing?.orderNet ?? row.order_value ?? null;
    case 'billed': return row.billing?.invoiced ?? null;
    case 'missing': return row.openSteps + row.late;
    case 'end': return row.end_date;
    default: return null;
  }
}

/**
 * The SPK list's view, as configuration (#3278 slice 2, map #3277).
 *
 * One component serves both places this list appears — the module list `/work-orders` and a
 * project's SPK tab (`/projects/:projectId/orders`) — so the view lives here, not in either page.
 * The shared list block owns the chrome; this module owns what only this list knows: its view
 * pills (the status pills it shipped with, plus the two exception views), its Add-filter chips,
 * the reduction, the summary strip's figures and the sort order of each column.
 *
 * Pure: no React, no hooks. Money is returned as a number and a currency; the page formats it with
 * the app's formatter, so a figure never re-implements money formatting.
 */
import type { TFunction } from 'i18next';
import type { StatusTranslate } from '@/src/lib/status/statusMap';
import { statusLabel } from '@/src/lib/status/statusMap';
import type { WorkOrderStatus } from '@/src/lib/db/workOrders';
import type { DashboardRow } from '@/src/lib/workOrderDashboard';
import { planVariance } from '@/src/lib/workOrderPlanVsActual';
import type { ExactMoney } from '@/src/lib/projectFinances';

/** The status views, in the order the bar reads them: what is off track leads. */
export const WORK_ORDER_STATUSES: readonly WorkOrderStatus[] = ['Draft', 'Issued', 'Closed', 'Cancelled'];
/** The two exception views. They are not statuses, so they carry no pill colour. */
export const LATE_VIEW = 'late';
export const OVER_VIEW = 'over';

/** The URL parameters this list owns (`q` is the search). */
export const WORK_ORDER_FILTER_KEYS = ['q', 'status', 'project', 'discipline'] as const;
export type WorkOrderFilterKey = (typeof WORK_ORDER_FILTER_KEYS)[number];

export interface WorkOrderListViewState {
  q: string;
  /** `''` (all) · `late` · `over` · a work order status. */
  status: string;
  /** `''` (all projects) · a project id. */
  project: string;
  /** `''` (all disciplines) · a discipline id. */
  discipline: string;
}

export const EMPTY_WORK_ORDER_LIST_VIEW: WorkOrderListViewState = { q: '', status: '', project: '', discipline: '' };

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
          : row.status === state.status))
    && (!state.project || row.project_id === state.project)
    && (!state.discipline || row.disciplineIds.includes(state.discipline))
  ));
}

/** The projects in view, named, for the Project chip and the scope rule below. */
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
 * The view pills: All (added by the block), Late, Over budget (only where cost is readable),
 * then the four statuses. The tab's status bar, as pills.
 */
export function workOrderViewPills(
  t: TFunction,
  tStatus: StatusTranslate,
  options: { costShown: boolean },
): { value: string; label: string }[] {
  return [
    { value: LATE_VIEW, label: t('all.filter.late', 'Late') },
    ...(options.costShown ? [{ value: OVER_VIEW, label: t('all.filter.over', 'Over budget') }] : []),
    ...WORK_ORDER_STATUSES.map((status) => ({ value: status, label: statusLabel('workOrder', status, tStatus) })),
  ];
}

/** One Add-filter chip: a value picker with a name and its choices (untouched, it shows its own name). */
export interface WorkOrderFilterChip {
  key: Exclude<WorkOrderFilterKey, 'q'>;
  label: string;
  kind: 'select';
  options: { value: string; label: string }[];
}

/**
 * The chips: Project (module list only, and only where more than one is in view) and Discipline
 * (only where some row carries one).
 */
export function workOrderFilterChips(
  t: TFunction,
  options: {
    projects: readonly [string, string][];
    disciplines: readonly { id: string; name: string }[];
    showProject: boolean;
  },
): WorkOrderFilterChip[] {
  return [
    ...(options.showProject && options.projects.length > 1 ? [{
      key: 'project' as const,
      label: t('all.filter.project', 'Project'),
      kind: 'select' as const,
      options: options.projects.map(([value, label]) => ({ value, label })),
    }] : []),
    ...(options.disciplines.length > 0 ? [{
      key: 'discipline' as const,
      label: t('all.filter.discipline', 'Discipline'),
      kind: 'select' as const,
      options: options.disciplines.map((discipline) => ({ value: discipline.id, label: discipline.name })),
    }] : []),
  ];
}

export type WorkOrderSummaryFigure =
  | {
    /** A money figure: read-only, net of tax, one currency for the whole strip. */
    key: 'orderValue' | 'billed' | 'toBill';
    kind: 'money';
    label: string;
    amount: number;
    currency: string;
  }
  | {
    /** An exception count: clicking it filters the list (and clicking it again clears). */
    key: 'late' | 'over';
    kind: 'count';
    label: string;
    count: number;
    /** The view the figure applies. */
    filter: typeof LATE_VIEW | typeof OVER_VIEW;
  };

/**
 * The summary strip's figures over the rows in view (the project scope, never the search — a figure
 * must not hide itself): the money the reader may see, then the two exception counts.
 * Money appears only when every billing figure in view is complete and in one currency; a second
 * currency would need a second line per figure, which the strip does not have.
 */
export function workOrderSummaryFigures(
  rows: readonly DashboardRow[],
  t: TFunction,
  options: { canBilling: boolean; costShown: boolean },
): WorkOrderSummaryFigure[] {
  const billed = rows.map((row) => row.billing).filter((b): b is NonNullable<DashboardRow['billing']> => Boolean(b?.complete));
  const currency = billed[0]?.currency;
  const sum = (pick: (billing: NonNullable<DashboardRow['billing']>) => number) =>
    billed.reduce((total, billing) => total + pick(billing), 0);

  const money: WorkOrderSummaryFigure[] = options.canBilling && currency && !billed.some((b) => b.currency !== currency)
    ? [
      { key: 'orderValue', kind: 'money', label: t('all.tile.orderValue', 'Order value'), amount: sum((b) => b.orderNet), currency },
      { key: 'billed', kind: 'money', label: t('all.tile.billed', 'Billed'), amount: sum((b) => b.invoiced), currency },
      { key: 'toBill', kind: 'money', label: t('all.tile.toBill', 'Left to bill'), amount: sum((b) => Math.max(0, b.orderNet - b.invoiced)), currency },
    ]
    : [];

  const late: WorkOrderSummaryFigure = {
    key: 'late', kind: 'count', label: t('all.tile.late', 'Late'),
    count: rows.filter((row) => row.late > 0).length, filter: LATE_VIEW,
  };
  const over: WorkOrderSummaryFigure = {
    key: 'over', kind: 'count', label: t('all.tile.over', 'Over budget'),
    count: rows.filter(isOverBudget).length, filter: OVER_VIEW,
  };
  return [...money, late, ...(options.costShown ? [over] : [])];
}

/** The strip earns its place when it carries money or an exception (as today). */
export function hasWorkOrderSummary(figures: readonly WorkOrderSummaryFigure[]): boolean {
  return figures.some((figure) => figure.kind === 'money' || figure.count > 0);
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

export type WorkOrderSortKey =
  | 'number' | 'project' | 'status' | 'progress' | 'cost' | 'costBasis' | 'value' | 'billed' | 'missing' | 'end';
export type SortDirection = 'asc' | 'desc';

export const WORK_ORDER_SORT_KEYS: readonly WorkOrderSortKey[] = [
  'number', 'project', 'status', 'progress', 'cost', 'costBasis', 'value', 'billed', 'missing', 'end',
];

const numberOrNull = (value: number | null | undefined): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** An exact-money figure (`string` in this codebase) as a comparable number, or null when unread. */
const unitsOrNull = (value: ExactMoney | null | undefined): number | null => {
  if (value === null || value === undefined) return null;
  const units = Number(value);
  return Number.isFinite(units) ? units : null;
};

/** The comparable value of one row for one column: a string, a number, or null (unread → last). */
export function workOrderSortValue(row: DashboardRow, key: WorkOrderSortKey): string | number | null {
  switch (key) {
    case 'number': return (row.wo_number ?? row.title).toLowerCase();
    case 'project': return (row.project_name ?? '').toLowerCase();
    case 'status': return WORK_ORDER_STATUSES.indexOf(row.status);
    case 'progress': return numberOrNull(row.progress);
    case 'cost': return unitsOrNull(row.cost?.direct);
    case 'costBasis': {
      if (!row.cost) return null;
      const variance = planVariance(row.cost.plan, row.cost.direct);
      return variance.state === 'over' ? unitsOrNull(variance.by) : unitsOrNull(row.cost.plan);
    }
    case 'value': return numberOrNull(row.billing?.orderNet ?? null);
    case 'billed': return numberOrNull(row.billing?.invoiced ?? null);
    case 'missing': return row.openSteps + row.late;
    case 'end': return row.end_date;
    default: return null;
  }
}

/** Ascending per column; `desc` flips it. An unread value sorts last in both directions. */
export function compareWorkOrders(
  key: WorkOrderSortKey,
  direction: SortDirection = 'asc',
): (a: DashboardRow, b: DashboardRow) => number {
  const flip = direction === 'desc' ? -1 : 1;
  return (a, b) => {
    const left = workOrderSortValue(a, key);
    const right = workOrderSortValue(b, key);
    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    if (typeof left === 'number' && typeof right === 'number') return flip * (left - right);
    return flip * String(left).localeCompare(String(right));
  };
}

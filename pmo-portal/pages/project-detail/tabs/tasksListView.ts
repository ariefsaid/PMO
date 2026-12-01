/**
 * The project Tasks tab's list view, as configuration (#3278 slice 2, map #3277).
 *
 * The shared list block owns the chrome: header, summary strip, toolbar (view pills + Add filter
 * chips + Group), body and pager. This module owns what only the Tasks tab knows — which filters it
 * offers, what each one means, how the chosen state reduces the rows, the view pills, the group
 * options, the layout switch, the summary figures and the sort order — so the page keeps only its
 * data and its permissions.
 *
 * Pure: no React, no hooks, no i18n instance. The caller passes its `t` (the page's own namespaces),
 * so the strings stay in the screen's catalogue.
 */
import type { TFunction } from 'i18next';
import type { TaskStatus, TaskWithRefs } from '@/src/lib/db/tasks';
import { statusLabel, type StatusTranslate } from '@/src/lib/status/statusMap';
import { STATUSES, type GroupMode, type TaskScope, type ViewMode } from './taskViewModel';

/** The URL parameters this list owns, beside `view` / `scope` / `group` / `open` it already used. */
export const TASK_FILTER_KEYS = ['status', 'wo', 'assignee'] as const;
export type TaskFilterKey = (typeof TASK_FILTER_KEYS)[number];

/** The work-order filter's two non-id choices, as in the select the tab shipped with. */
export const WORK_ORDER_NONE = 'none';
/** The assignee filter's non-id choice, as in the select the tab shipped with. */
export const ASSIGNEE_UNASSIGNED = 'unassigned';
/** "No filter" for every chip. */
export const FILTER_ALL = 'all';

export interface TaskListViewState {
  status: TaskStatus | 'all';
  /** `all` · `none` (no work order) · a work order id. */
  workOrder: string;
  /** `all` · `unassigned` · a profile id. */
  assignee: string;
}

export const EMPTY_TASK_LIST_VIEW: TaskListViewState = { status: FILTER_ALL, workOrder: FILTER_ALL, assignee: FILTER_ALL };

const asStatus = (value: string | null): TaskStatus | 'all' =>
  value && (STATUSES as string[]).includes(value) ? (value as TaskStatus) : FILTER_ALL;

/** Read the three chips out of the address, so a reload (and a shared link) keeps them. */
export function taskListViewFromParams(params: URLSearchParams): TaskListViewState {
  return {
    status: asStatus(params.get('status')),
    workOrder: params.get('wo') || FILTER_ALL,
    assignee: params.get('assignee') || FILTER_ALL,
  };
}

/** Write the three chips back into a copy of the address; an unchosen chip leaves no trace. */
export function taskListViewToParams(state: TaskListViewState, base: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(base);
  if (state.status === FILTER_ALL) next.delete('status'); else next.set('status', state.status);
  if (state.workOrder === FILTER_ALL) next.delete('wo'); else next.set('wo', state.workOrder);
  if (state.assignee === FILTER_ALL) next.delete('assignee'); else next.set('assignee', state.assignee);
  return next;
}

/**
 * The rows the chips and the search keep. The same reduction the tab shipped with:
 * the work-order chip can name "no work order", the assignee chip "unassigned", and the search
 * matches a task's name or its id.
 */
export function applyTaskListView(
  tasks: readonly TaskWithRefs[],
  state: TaskListViewState,
  search = '',
): TaskWithRefs[] {
  const query = search.trim().toLocaleLowerCase();
  return tasks.filter((task) => {
    if (state.workOrder === WORK_ORDER_NONE ? task.work_order_id != null
      : state.workOrder !== FILTER_ALL && task.work_order_id !== state.workOrder) return false;
    if (state.status !== FILTER_ALL && task.status !== state.status) return false;
    if (state.assignee === ASSIGNEE_UNASSIGNED ? task.assignee_id != null
      : state.assignee !== FILTER_ALL && task.assignee_id !== state.assignee) return false;
    if (!query) return true;
    return task.name.toLocaleLowerCase().includes(query) || task.id.toLocaleLowerCase().includes(query);
  });
}

/**
 * One Add-filter chip: a value picker with a name and its choices. Untouched it shows its own name;
 * once chosen it shows the choice (the shared filter bar's behaviour), so it carries no "All" label.
 */
export interface TaskFilterChip {
  key: TaskFilterKey;
  label: string;
  /** Always `select`: these are value pickers, never segmented status bars. */
  kind: 'select';
  options: { value: string; label: string }[];
}

export interface TaskFilterChipSources {
  /** The people who may be assigned, for the assignee chip. */
  assignees: readonly { id: string; full_name: string }[];
  /** The project's work orders, id → the label the grouped list already shows. */
  workOrders: ReadonlyMap<string, string>;
}

/**
 * The three filters the tab offers today, in the order the toolbar showed them:
 * status, then the work order (SPK), then the assignee.
 */
export function taskFilterChips(t: TFunction, sources: TaskFilterChipSources): TaskFilterChip[] {
  return [
    {
      key: 'status',
      label: t('projectDetail.tasks.filter.status', 'Filter by status'),
      kind: 'select',
      options: STATUSES.map((status) => ({ value: status, label: status })),
    },
    {
      key: 'wo',
      label: t('tasks:workOrderFilter.label', 'Filter by work order'),
      kind: 'select',
      options: [
        { value: WORK_ORDER_NONE, label: t('tasks:workOrderFilter.none', 'No work order') },
        ...[...sources.workOrders].map(([value, label]) => ({ value, label })),
      ],
    },
    {
      key: 'assignee',
      label: t('projectDetail.tasks.filter.assignee', 'Filter by assignee'),
      kind: 'select',
      options: [
        { value: ASSIGNEE_UNASSIGNED, label: t('projectDetail.tasks.filter.unassigned', 'Unassigned') },
        ...sources.assignees.map((profile) => ({ value: profile.id, label: profile.full_name })),
      ],
    },
  ];
}

/** The view pills. "Mine" always means the person signed in (map rule 4); Mine leads, as it shipped. */
export function taskScopeOptions(t: TFunction): { value: TaskScope; label: string }[] {
  return [
    { value: 'mine', label: t('projectDetail.tasks.scope.mine', 'Mine') },
    { value: 'all', label: t('projectDetail.tasks.scope.all', 'All') },
  ];
}

/** The layout switch. The accessible name stays "Task view" — three e2e specs use it as their readiness oracle. */
export function taskLayoutOptions(t: TFunction): { value: ViewMode; label: string }[] {
  return [
    { value: 'list', label: t('projectDetail.tasks.view.list', 'List') },
    { value: 'board', label: t('projectDetail.tasks.view.board', 'Board') },
    { value: 'timeline', label: t('projectDetail.tasks.view.timeline', 'Timeline') },
    { value: 'calendar', label: t('projectDetail.tasks.view.calendar', 'Calendar') },
  ];
}

export const TASK_LAYOUT_ARIA_LABEL = 'Task view';

/** The Group control: the two ways the list sections tasks today. */
export function taskGroupOptions(t: TFunction): { value: GroupMode; label: string }[] {
  return [
    { value: 'phase', label: t('projectDetail.tasks.groupBy.phase', 'By phase') },
    { value: 'workOrder', label: t('projectDetail.tasks.groupBy.workOrder', 'By work order') },
  ];
}

/** The order the status bar reads in: the work's own order, blocked before done. */
export const TASK_SUMMARY_STATUSES: readonly TaskStatus[] = ['To Do', 'In Progress', 'Blocked', 'Done'];

export interface TaskSummaryFigure {
  status: TaskStatus;
  label: string;
  count: number;
  /** The one accent the strip carries: what is stuck. */
  accent: boolean;
  /** The filter the figure applies when clicked (map: clicking a figure filters the list). */
  filter: TaskStatus;
}

/**
 * The Done / To do bar as a summary strip: one figure per status, counted over the tasks in scope
 * (the scope pill and the archived disclosure, never the chips — a figure must not hide itself).
 */
export function taskSummaryFigures(tasks: readonly TaskWithRefs[], tStatus: StatusTranslate): TaskSummaryFigure[] {
  return TASK_SUMMARY_STATUSES.map((status) => ({
    status,
    label: statusLabel('task', status, tStatus),
    count: tasks.filter((task) => task.status === status).length,
    accent: status === 'Blocked',
    filter: status,
  }));
}

/** The strip appears only when the mix says something: three or more tasks in scope (as today). */
export const TASK_SUMMARY_MIN = 3;

export type TaskSortKey = 'name' | 'assignee' | 'due' | 'status';
export type SortDirection = 'asc' | 'desc';

/** Every column of the Tasks list is sortable (map: a column header sorts). */
export const TASK_SORT_KEYS: readonly TaskSortKey[] = ['name', 'assignee', 'due', 'status'];

const statusRank = (status: TaskStatus): number => STATUSES.indexOf(status);

/**
 * Ascending order per column; `desc` flips it. A missing value (no assignee, no due date) sorts
 * last in BOTH directions, so "sort by due" never buries the dated work under the undated.
 */
export function compareTasks(
  key: TaskSortKey,
  direction: SortDirection = 'asc',
): (a: TaskWithRefs, b: TaskWithRefs) => number {
  const flip = direction === 'desc' ? -1 : 1;
  return (a, b) => {
    if (key === 'name') return flip * a.name.localeCompare(b.name);
    if (key === 'status') return flip * (statusRank(a.status) - statusRank(b.status));
    const left = key === 'assignee' ? a.assignee?.full_name ?? null : a.end_date ?? null;
    const right = key === 'assignee' ? b.assignee?.full_name ?? null : b.end_date ?? null;
    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return flip * left.localeCompare(right);
  };
}

/**
 * The project Tasks tab's block configuration (#3278 slice 2, map #3277).
 *
 * The assembled `ListPage` block owns the chrome: header, summary strip, toolbar (view pills,
 * + Add filter chips, Group, Columns), body and pager. This module produces what only the Tasks tab
 * knows — which filters it offers, what each one means, how the chosen state reduces the rows, the
 * view pills, the group options, the layout switch and the summary figures — so the page keeps only
 * its data and its permissions. Nothing here duplicates the block's own types: filters are
 * `FilterField`s, figures are `ListSummaryConfig` figures.
 *
 * Pure: no React state, no hooks. The caller passes its `t`, so the words stay in the screen's
 * catalogue.
 */
import type { TFunction } from 'i18next';
import type { FilterField, FilterQuery, FilterRule } from '@/src/components/reui/filters/filters-types';
import type { ListSummaryConfig } from '@/src/components/ui/ListPageSummary';
import type { StatusTranslate } from '@/src/lib/status/statusMap';
import { statusLabel } from '@/src/lib/status/statusMap';
import type { TaskStatus, TaskWithRefs } from '@/src/lib/db/tasks';
import { STATUSES, type GroupMode, type TaskScope, type ViewMode } from './taskViewModel';

/** Per-person, per-list key for the column chooser. */
export const TASKS_LIST_ID = 'project-tasks';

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

export interface TaskFilterSources {
  /** The people who may be assigned, for the assignee chip. */
  assignees: readonly { id: string; full_name: string }[];
  /** The project's work orders, id → the label the grouped list already shows. */
  workOrders: ReadonlyMap<string, string>;
}

/**
 * The three filters the tab offers today, in the order the toolbar showed them:
 * status, the work order (SPK), the assignee. Each takes one value, as the selects did.
 */
export function taskFilterFields(t: TFunction, sources: TaskFilterSources): FilterField<string>[] {
  const single = (id: string, label: string, choices: { value: string; label: string }[]): FilterField<string> => ({
    id, label, type: 'select', options: choices,
    operators: [{ value: 'is', label: t('projects:filterBuilder.is', 'is'), arity: 'one' }],
  });
  return [
    single('status', t('project:projectDetail.tasks.filter.status', 'Filter by status'),
      STATUSES.map((status) => ({ value: status, label: status }))),
    single('wo', t('tasks:workOrderFilter.label', 'Filter by work order'), [
      { value: WORK_ORDER_NONE, label: t('tasks:workOrderFilter.none', 'No work order') },
      ...[...sources.workOrders].map(([value, label]) => ({ value, label })),
    ]),
    single('assignee', t('project:projectDetail.tasks.filter.assignee', 'Filter by assignee'), [
      { value: ASSIGNEE_UNASSIGNED, label: t('project:projectDetail.tasks.filter.unassigned', 'Unassigned') },
      ...sources.assignees.map((profile) => ({ value: profile.id, label: profile.full_name })),
    ]),
  ];
}

/** The chip row's query for the filters in force. */
export function taskFilterQuery(state: TaskListViewState): FilterQuery<string> {
  const rules: FilterRule<string>[] = [];
  if (state.status !== FILTER_ALL) rules.push({ id: 'status', type: 'rule', path: ['status'], operator: 'is', value: state.status });
  if (state.workOrder !== FILTER_ALL) rules.push({ id: 'wo', type: 'rule', path: ['wo'], operator: 'is', value: state.workOrder });
  if (state.assignee !== FILTER_ALL) rules.push({ id: 'assignee', type: 'rule', path: ['assignee'], operator: 'is', value: state.assignee });
  return { id: 'tasks', type: 'group', combinator: 'and', rules };
}

/** The filters a chip row names, back in the address's three choices. */
export function taskFilterStateOf(query: FilterQuery<string>): TaskListViewState {
  const state: TaskListViewState = { ...EMPTY_TASK_LIST_VIEW };
  for (const node of query.rules) {
    if (node.type !== 'rule' || node.negated) continue;
    const value = Array.isArray(node.value) ? node.value[0] : node.value;
    if (typeof value !== 'string' || value === '') continue;
    if (node.path[0] === 'status') state.status = asStatus(value);
    else if (node.path[0] === 'wo') state.workOrder = value;
    else if (node.path[0] === 'assignee') state.assignee = value;
  }
  return state;
}

/** The view pills. "Mine" always means the person signed in (map rule 4); Mine leads, as it shipped. */
export function taskScopeOptions(t: TFunction): { value: TaskScope; label: string }[] {
  return [
    { value: 'mine', label: t('project:projectDetail.tasks.scope.mine', 'Mine') },
    { value: 'all', label: t('project:projectDetail.tasks.scope.all', 'All') },
  ];
}

/** The layout switch. The accessible name stays "Task view" — three e2e specs use it as their readiness oracle. */
export function taskLayoutOptions(t: TFunction): { value: ViewMode; label: string }[] {
  return [
    { value: 'list', label: t('project:projectDetail.tasks.view.list', 'List') },
    { value: 'board', label: t('project:projectDetail.tasks.view.board', 'Board') },
    { value: 'timeline', label: t('project:projectDetail.tasks.view.timeline', 'Timeline') },
    { value: 'calendar', label: t('project:projectDetail.tasks.view.calendar', 'Calendar') },
  ];
}

export const TASK_LAYOUT_ARIA_LABEL = 'Task view';

/** The Group control: the two ways the list sections tasks today. */
export function taskGroupOptions(t: TFunction): { value: GroupMode; label: string }[] {
  return [
    { value: 'phase', label: t('project:projectDetail.tasks.groupBy.phase', 'By phase') },
    { value: 'workOrder', label: t('project:projectDetail.tasks.groupBy.workOrder', 'By work order') },
  ];
}

/** The order the status bar reads in: the work's own order, blocked before done. */
export const TASK_SUMMARY_STATUSES: readonly TaskStatus[] = ['To Do', 'In Progress', 'Blocked', 'Done'];

/** The strip appears only when the mix says something: three or more tasks in scope (as today). */
export const TASK_SUMMARY_MIN = 3;

/**
 * The Done / To do bar as the block's summary strip: one clickable figure per status, counted over
 * the tasks in scope (the scope pill and the archived disclosure, never the chips — a figure must
 * not hide itself). Clicking a figure applies that status filter; the applied one reads as pressed.
 */
export function taskSummaryConfig(
  tasks: readonly TaskWithRefs[],
  tStatus: StatusTranslate,
  options: { activeStatus: TaskStatus | 'all'; onStatus: (status: TaskStatus | 'all') => void },
): ListSummaryConfig {
  const exceptions = TASK_SUMMARY_STATUSES.map((status) => ({
    key: status,
    label: statusLabel('task', status, tStatus),
    value: tasks.filter((task) => task.status === status).length,
    testId: `tasks-tile-${status.toLowerCase().replace(/\s+/g, '-')}`,
    active: options.activeStatus === status,
    ariaLabel: statusLabel('task', status, tStatus),
    onClick: () => options.onStatus(options.activeStatus === status ? FILTER_ALL : status),
  }));
  return { exceptions, figures: [] };
}

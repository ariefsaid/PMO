import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/ui';
import { statusLabel } from '@/src/lib/status/statusMap';
import type { MyTask, TaskPriority, TaskStatus } from '@/src/lib/db/tasks';
import {
  sortRows,
  textMatches,
  type ListBaseline,
  type ListFilterSpec,
  type ListFilterOption,
  type ListGroupSpec,
  type ListSortSpec,
  type ListViewSpec,
} from './listBaseline';

/**
 * My tasks — the Tasks list block, scoped to the person signed in (map #3277 rule 2, ticket #3287).
 *
 * Everything the screen does today keeps a home here: the queue (Open / Overdue / Completed) becomes
 * the view pills, the work-order select and the due-this-week drill become filter chips, the project
 * sections become the default group, and the status control, comments and "Log time" stay row
 * actions. The floor doc is `docs/plans/2026-12-01-3287-floor.md`.
 */

export const MY_TASKS_LIST_ID = 'my-tasks';

export type MyTaskQueue = 'all' | 'open' | 'overdue' | 'completed';

export const MY_TASK_STATUSES: TaskStatus[] = ['To Do', 'In Progress', 'Done', 'Blocked'];
export const MY_TASK_PRIORITIES: TaskPriority[] = ['Urgent', 'High', 'Normal', 'Low'];

/** Today's calendar day in the organisation's timezone, as the queue compares it. */
export type OrgDay = string;

/** A task is overdue when its due day has passed and it is not Done. */
export function isOverdueTask(task: Pick<MyTask, 'end_date' | 'status'>, today: OrgDay): boolean {
  return Boolean(task.end_date && task.end_date < today && task.status !== 'Done');
}

/** Does the task belong in the chosen queue view? */
export function inTaskQueue(task: Pick<MyTask, 'end_date' | 'status'>, queue: MyTaskQueue, today: OrgDay): boolean {
  if (queue === 'all') return true;
  if (queue === 'completed') return task.status === 'Done';
  if (task.status === 'Done') return false;
  return queue === 'overdue' ? isOverdueTask(task, today) : true;
}

/** The fields the search reads: what the row shows, plus the project's contractual name. */
export function myTaskSearchMatches(task: MyTask, query: string): boolean {
  return textMatches([task.name, task.project_name, task.project_contractual_name, task.work_order_name], query);
}

/** Sunday of `day`'s week (a Mon-based week — the dashboard "Tasks due" figure's own window). */
export function weekEndDay(day: OrgDay): OrgDay {
  const [year, month, date] = day.split('-').map(Number);
  const local = new Date(year, month - 1, date);
  const weekday = local.getDay();
  local.setDate(local.getDate() + (weekday === 0 ? 0 : 7 - weekday));
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
}

/** Urgent first; a task with no priority set trails (it is "not set", not "Normal"). */
function priorityRank(priority: TaskPriority | null): number | null {
  if (!priority) return null;
  return MY_TASK_PRIORITIES.indexOf(priority);
}

/** One option per value actually present in the rows (a filter that offers a choice finds nothing). */
function optionsOf(labels: Map<string, string>): ListFilterOption[] {
  return [...labels.entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([value, label]) => ({ value, label }));
}

function projectGroupUrgencyKey(tasks: readonly MyTask[], today: OrgDay): string {
  const overdueDates = tasks
    .filter((task) => isOverdueTask(task, today) && task.end_date !== null)
    .map((task) => task.end_date as string)
    .sort();
  if (overdueDates[0]) return `0|${overdueDates[0]}`;
  const dueDates = tasks.map((task) => task.end_date).filter((date): date is string => date !== null).sort();
  return dueDates[0] ? `1|${dueDates[0]}` : '2';
}

/** The project heading order follows the queue's worst overdue task, then its soonest dated task. */
function projectGroupOrder(tasks: readonly MyTask[], today: OrgDay, noProject: string): string[] {
  const byProjectLabel = new Map<string, MyTask[]>();
  for (const task of tasks) {
    const label = task.project_name ?? noProject;
    const group = byProjectLabel.get(label);
    if (group) group.push(task);
    else byProjectLabel.set(label, [task]);
  }
  return [...byProjectLabel.entries()]
    .sort(([, left], [, right]) => {
      const a = projectGroupUrgencyKey(left, today);
      const b = projectGroupUrgencyKey(right, today);
      return a < b ? -1 : a > b ? 1 : 0;
    })
    .map(([label]) => label);
}

export interface MyTasksBaselineInput {
  t: TFunction;
  /** The organisation's today, for the Open/Overdue split and the due-this-week window. */
  today: OrgDay;
  tasks: readonly MyTask[];
}

/** The my-tasks sort keys, shared by the block and the workbook. */
export function myTaskSorts(t: TFunction): ListSortSpec<MyTask>[] {
  return [
    { key: 'due', label: t('myTasks.columns.due', 'Due'), kind: 'date', value: (task) => task.end_date },
    { key: 'name', label: t('myTasks.columns.task', 'Task'), kind: 'text', value: (task) => task.name },
    { key: 'project', label: t('myTasks.columns.project', 'Project'), kind: 'text', value: (task) => task.project_name },
    { key: 'workOrder', label: t('myTasks.columns.workOrder', 'Work order'), kind: 'text', value: (task) => task.work_order_name },
    { key: 'status', label: t('myTasks.columns.status', 'Status'), kind: 'text', value: (task) => statusLabel('task', task.status, t) },
    { key: 'priority', label: t('myTasks.columns.priority', 'Priority'), kind: 'number', value: (task) => priorityRank(task.priority) },
  ];
}

/** The Tasks list block, scoped to me. */
export function myTasksBaseline({ t, today, tasks }: MyTasksBaselineInput): ListBaseline<MyTask> {
  const projects = new Map<string, string>();
  for (const task of tasks) if (task.project_id) projects.set(task.project_id, task.project_name ?? task.project_id);
  const workOrders = new Map<string, string>();
  for (const task of tasks) if (task.work_order_id && task.work_order_name) workOrders.set(task.work_order_id, task.work_order_name);

  const views: ListViewSpec<MyTask>[] = [
    { key: 'all', label: t('myTasks.views.all', 'All my tasks') },
    { key: 'open', label: t('myTasks.views.open', 'Open') },
    { key: 'overdue', label: t('myTasks.views.overdue', 'Overdue') },
    { key: 'completed', label: t('myTasks.views.completed', 'Completed') },
  ];

  const filters: ListFilterSpec<MyTask>[] = [
    {
      key: 'project',
      label: t('myTasks.filters.project', 'Project'),
      control: 'select',
      where: 'client',
      options: optionsOf(projects),
      passes: (task, value) => !value || task.project_id === value,
    },
    {
      key: 'workOrder',
      label: t('tasks:workOrderFilter.label', 'Filter by work order'),
      control: 'select',
      where: 'client',
      options: [
        { value: 'none', label: t('tasks:workOrderFilter.none', 'No work order') },
        ...optionsOf(workOrders),
      ],
      passes: (task, value) => !value || (value === 'none' ? task.work_order_id == null : task.work_order_id === value),
    },
    {
      key: 'status',
      label: t('myTasks.columns.status', 'Status'),
      control: 'select',
      where: 'client',
      options: MY_TASK_STATUSES.map((status) => ({ value: status, label: statusLabel('task', status, t) })),
      passes: (task, value) => !value || task.status === value,
    },
    {
      key: 'priority',
      label: t('myTasks.columns.priority', 'Priority'),
      control: 'select',
      where: 'client',
      options: MY_TASK_PRIORITIES.map((priority) => ({
        value: priority,
        label: t(`myTasks.priority.${priority.toLowerCase()}`, priority),
      })),
      passes: (task, value) => !value || task.priority === value,
    },
    {
      key: 'dueThisWeek',
      label: t('tasks:dueThisWeek', 'Due this week'),
      control: 'toggle',
      where: 'client',
      // Preserve the existing drill exactly: completed rows pass; open rows need a due date by Sunday.
      passes: (task) => task.status === 'Done' || (task.end_date !== null && task.end_date <= weekEndDay(today)),
    },
  ];

  const noProject = t('myTasks.noProjectGroup', 'No project');
  const groups: ListGroupSpec<MyTask>[] = [
    { key: 'project', label: t('myTasks.columns.project', 'Project'), of: (task) => task.project_name ?? noProject, order: projectGroupOrder(tasks, today, noProject) },
    { key: 'workOrder', label: t('myTasks.columns.workOrder', 'Work order'), of: (task) => task.work_order_name ?? t('tasks:workOrderFilter.none', 'No work order') },
    { key: 'priority', label: t('myTasks.columns.priority', 'Priority'), of: (task) => (task.priority ? t(`myTasks.priority.${task.priority.toLowerCase()}`, task.priority) : t('myTasks.filters.noPriority', 'Not set')) },
  ];

  return {
    listId: MY_TASKS_LIST_ID,
    title: t('shell.nav.myTasks', 'My Tasks'),
    search: {
      label: t('myTasks.searchLabel', 'Search your tasks'),
      fields: ['task', 'project', 'project contractual name', 'work order'],
      where: 'client',
      matches: myTaskSearchMatches,
    },
    views,
    filters,
    sorts: myTaskSorts(t),
    defaultSort: { key: 'due', dir: 'asc' },
    groups,
    defaultGroup: 'project',
    layouts: [{ layout: 'table', label: t('projects.view.table', 'Table') }],
    // No cross-project "New": a task is created in a project or a meeting, where its phase and its
    // parent are known. The create affordances stay on the project's Tasks tab and the meeting.
    newAction: null,
    export: { entity: t('shell.nav.myTasks', 'My Tasks'), fields: ['name', 'project', 'workOrder', 'status', 'priority', 'start', 'due'] },
    import: { entity: null, reason: 'Tasks carry a project, a phase and a parent; a spreadsheet cannot say where they belong.' },
    columns: {
      fields: ['name', 'project', 'workOrder', 'status', 'priority', 'start', 'due'],
      hideable: ['project', 'workOrder', 'due', 'start', 'status', 'priority'],
    },
    exceptions: [
      { control: 'new', reason: 'A task is created inside its project (or meeting), where its phase and parent are known; My tasks only works them.' },
      { control: 'layout', reason: 'One layout: the groupings people ask for (project, work order, priority) are the group control; no board or calendar is built for my queue yet.' },
    ],
  };
}

/**
 * The workbook's columns: what the printed queue must say, built from the same labels the screen
 * uses. Export-only — the table's own cells are richer (links, controls) and stay on the page.
 */
export function myTaskExportColumns(t: TFunction): Column<MyTask>[] {
  return [
    { key: 'name', header: t('myTasks.columns.task', 'Task'), cell: (task) => task.name, exportValue: (task) => task.name },
    { key: 'project', header: t('myTasks.columns.project', 'Project'), cell: (task) => task.project_name ?? '', exportValue: (task) => task.project_name ?? '' },
    { key: 'workOrder', header: t('myTasks.columns.workOrder', 'Work order'), cell: (task) => task.work_order_name ?? '', exportValue: (task) => task.work_order_name ?? '' },
    { key: 'status', header: t('myTasks.columns.status', 'Status'), cell: (task) => statusLabel('task', task.status, t), exportValue: (task) => statusLabel('task', task.status, t) },
    { key: 'priority', header: t('myTasks.columns.priority', 'Priority'), cell: (task) => task.priority ?? '', exportValue: (task) => task.priority ?? '' },
    { key: 'start', header: t('myTasks.columns.start', 'Start'), cell: (task) => task.start_date ?? '', exportValue: (task) => task.start_date ?? '', exportType: 'date' },
    { key: 'due', header: t('myTasks.columns.due', 'Due'), cell: (task) => task.end_date ?? '', exportValue: (task) => task.end_date ?? '', exportType: 'date' },
  ];
}

/** The rows the workbook writes: the visible rows, in the list's current order. */
export function myTaskExportRows(tasks: readonly MyTask[], t: TFunction, sort: { key: string; dir: 'asc' | 'desc' } = { key: 'due', dir: 'asc' }): MyTask[] {
  return sortRows(tasks, sort, myTaskSorts(t));
}

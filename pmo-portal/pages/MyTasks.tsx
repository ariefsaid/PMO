import { QueueSummary } from '@/src/components/blocks/AttentionRow';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import React from 'react';
import { safeTrack, trackJobStarted } from '@/src/lib/analytics';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { isMostUrgentLateRow } from '@/src/lib/ui/lateTextRows';
import { parsePageParam, useClampPage } from '@/src/hooks/usePageParam';
import { usePageSize } from '@/src/hooks/usePageSize';
import { LateText } from '@/src/components/blocks/LateText';
import { ListPage } from '@/src/components/templates/ListPage';
import { SelectField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportButton } from '@/src/components/export';
import { useMyTasks, useMyTaskMutations } from '@/src/hooks/useMyTasks';
import { useTaskLinkedRecords } from '@/src/hooks/useTaskLinkedRecords';
import { useTaskSourceIssues } from '@/src/hooks/useTaskSourceIssues';
import { LinkedRecordLine } from '@/src/components/tasks/LinkedRecordLine';
import { SourceIssueLink } from '@/src/components/tasks/SourceIssueLink';
import { recordLinkOf } from '@/src/lib/db/tasks';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { TaskCommentsDrawer } from '@/src/components/comments/TaskCommentsDrawer';
import { MyTasksDrawerHost } from './my-tasks/MyTasksDrawerHost';
import { formatDay, formatCalendarDayInTimeZone, formatDaysOverdue } from '@/src/lib/format';
import { getActiveOrgTimezone } from '@/src/lib/locale/activeLocale';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { MyTask, TaskPriority, TaskStatus } from '@/src/lib/db/tasks';
import { statusLabel } from '@/src/lib/status/statusMap';
import { MY_TASKS_LIST_ID, myTaskSearchMatches, MY_TASK_STATUSES, MY_TASK_PRIORITIES } from './my-work/myTasksList';
import { ListFilterChips } from './lists/ListFilterChips';

import { DataTable, useColumnVisibility, type Column } from '@/src/components/templates/table';
/** AC-IFW-TASKS-01 / PGA03-008: Today's calendar date string (YYYY-MM-DD) in user's timezone. */
function todayIso(timezone = getActiveOrgTimezone()): string {
  return formatCalendarDayInTimeZone(new Date(), timezone);
}

/** AC-IFW-TASKS-01: True when a task is overdue (past due date, not Done/Blocked-complete). */
function isOverdueTask(
  task: { end_date: string | null; status: string },
  today = todayIso(),
): boolean {
  return Boolean(task.end_date && task.end_date < today && task.status !== 'Done');
}

/** AC-IFW-TASKS-01: Overdue open tasks precede the remaining tasks in each queue. */
function urgencyKey(
  task: { end_date: string | null; status: string },
  today = todayIso(),
): number {
  if (isOverdueTask(task, today)) return 0;
  return 1;
}

/** The earliest due date among a group's late rows — its worst lateness (null = nothing late). */
function worstLateDueDate(
  items: ReadonlyArray<{ end_date: string | null; status: string }> | undefined,
  today: string,
): string | null {
  let worst: string | null = null;
  for (const item of items ?? []) {
    if (!item.end_date || !isOverdueTask(item, today)) continue;
    if (worst === null || item.end_date < worst) worst = item.end_date;
  }
  return worst;
}

/** The earliest due date among a group's dated rows (null = the group holds no dated row). */
function soonestDueDate(
  items: ReadonlyArray<{ end_date: string | null }> | undefined,
): string | null {
  let soonest: string | null = null;
  for (const item of items ?? []) {
    if (!item.end_date) continue;
    if (soonest === null || item.end_date < soonest) soonest = item.end_date;
  }
  return soonest;
}

/**
 * Director B6's stated order rule: "the group holding the most overdue task comes first". A group
 * ranks by the same key its rows use — late first by the earliest due date (earlier = worse), then
 * the rest by soonest due date, and an undated group trails. Two ties are stated, not left to
 * chance: groups equally overdue keep the read's order (`Array#sort` is stable), and so do groups
 * that share the same soonest due date.
 */
function groupUrgencyKey(
  items: ReadonlyArray<{ end_date: string | null; status: string }> | undefined,
  today: string,
): string {
  const worst = worstLateDueDate(items, today);
  if (worst) return `0|${worst}`;
  const soonest = soonestDueDate(items);
  return soonest ? `1|${soonest}` : '2';
}

/** Sunday of the week `day` (ISO YYYY-MM-DD) belongs to — the figure's due-by bound (Mon-based week). */
function weekEndDate(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const local = new Date(year, month - 1, date);
  const weekday = local.getDay();
  local.setDate(local.getDate() + (weekday === 0 ? 0 : 7 - weekday));
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
}

/**
 * PGA03-008: Reactive today date in the user's timezone that automatically
 * updates when midnight rolls over without requiring a page refresh.
 */
const useZonedToday = useOrgToday;

/**
 * B-1 — "My Tasks" IC landing (AC-W2-IXD-001/002, OUTSTANDING D1 · Blocker).
 *
 * An assignee-scoped, cross-project list of the signed-in user's own assigned tasks.
 * An Engineer lands on something actionable instead of the all-projects financial table.
 * Status can be updated inline (the `taskStatus` policy already permits own-task edits).
 *
 * Data: `useMyTasks()` — a cross-project assignee-scoped read (org-scoped by RLS;
 * filtered to own assignee_id server-side). No new RLS migration per the plan.
 *
 * Responsive: rows stack as a simple list at mobile widths (the full mobile pass is
 * Theme C; this ships a non-broken stacked layout now).
 */

// DB enum values (database.types.ts: "To Do" | "In Progress" | "Done" | "Blocked").
// Must match the `task_status` Postgres enum — see TasksTab.tsx for the same list.
const TASK_STATUS_OPTIONS: TaskStatus[] = ['To Do', 'In Progress', 'Done', 'Blocked'];

/**
 * Director ruling B6 (14 Nov): the row controls carry their words at both widths — "Comments" and
 * "Log time" beside their icons — because a bare clock is not "log time" and there is room. The
 * shape is ghost (DESIGN.md: the calm home for a rare or secondary action repeated down a list),
 * one 38px control height per row beside the 38px status select, the 44px coarse-pointer target
 * from `.touch-target`, and a one-line label (`whitespace-nowrap`).
 */
/**
 * N10 (#3088): a queue holds 180-250 rows, each with a control and a native select. Laying out and painting all of them
 * on every mount was the whole cost of opening this screen (reads are 10-100 ms and the cache already serves a reopen).
 * A row below the first screen skips layout and paint until it nears the viewport; find-in-page, anchors and focus still
 * reach it, and `auto` makes the browser remember the real height once drawn.
 */
const MY_TASKS_PAGE_SIZE = 50;

const ROW_ACTION_CLASS = `${buttonClasses('ghost')} whitespace-nowrap max-sm:min-h-11`;

const MyTasks: React.FC = () => {
  const { t } = useTranslation();
  // #1461: the drill-window chip lives in the tasks feature namespace.
  const { t: tasksT } = useTranslation('tasks');
  const { t: tStatus } = useTranslation('status');
  const today = useZonedToday();
  // #1461: the dashboard 'Tasks due' figure counts open tasks due by the end of this week, and its
  // drill carries `due=week`, so the list can show exactly that set (shareable URL, clearable chip).
  const [searchParams, setSearchParams] = useSearchParams();
  const dueThisWeekOnly = searchParams.get('due') === 'week';
  const dueBy = dueThisWeekOnly && today ? weekEndDate(today) : null;
  const [groupBy, setGroupBy] = React.useState<'project' | 'workOrder' | 'priority'>('project');
  const [commentsTask, setCommentsTask] = React.useState<{ id: string; name: string; status: TaskStatus; proofRequired?: boolean } | null>(null);
  // R2: queue and search are URL-owned like the due=week drill, so Back/refresh keep them;
  // defaults stay out of the URL (empty = open queue, no search).
  const setParams = (patch: Record<string, string>) => setSearchParams((current) => {
    const next = new URLSearchParams(current);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    return next;
  }, { replace: true });
  const requestedStatus = searchParams.get('status') as TaskStatus | null;
  const statusFilter = requestedStatus && MY_TASK_STATUSES.includes(requestedStatus) ? requestedStatus : 'all';
  const requestedPriority = searchParams.get('priority') as TaskPriority | null;
  const priorityFilter = requestedPriority && MY_TASK_PRIORITIES.includes(requestedPriority) ? requestedPriority : 'all';
  // The work-order filter and the open task are URL-owned too (#3281): Back/refresh keep them.
  const workOrderFilter = searchParams.get('wo') ?? 'all';
  const openTaskId = searchParams.get('open');
  const taskOpenSearch = React.useCallback((taskId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('open', taskId);
    return `?${next.toString()}`;
  }, [searchParams]);
  // Closing the panel returns the focus to the task that opened it. A panel that was already open when the page came up (Back, or a link)
  // was opened by no task here, so its focus goes to that task in the list.
  const arrivedOpen = React.useRef(openTaskId);
  React.useEffect(() => {
    const taskId = arrivedOpen.current;
    if (!taskId || openTaskId === taskId) return;
    arrivedOpen.current = null;
    if (openTaskId) return;
    // Two frames: the panel first gives the focus back to where it was before the panel opened.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="my-task-row-${CSS.escape(taskId)}"] a`)?.focus());
    });
    return () => cancelAnimationFrame(frame);
  }, [openTaskId]);
  const queue = searchParams.get('queue') === 'completed' ? 'completed'
    : searchParams.get('queue') === 'overdue' ? 'overdue' : 'open';
  const setQueue = (next: 'open' | 'overdue' | 'completed') => setParams({ queue: next === 'open' ? '' : next, page: '' });
  const search = searchParams.get('q') ?? '';
  const setSearch = (value: string) => setParams({ q: value, page: '' });
  const [searchResetKey, resetSearchBox] = React.useReducer((n: number) => n + 1, 0);
  const [pageSize, setPageSize] = usePageSize(MY_TASKS_PAGE_SIZE);
  const page = parsePageParam(searchParams.get('page') ?? '');
  const setPage = (next: number, options?: { replace?: boolean }) => setSearchParams((current) => {
    const params = new URLSearchParams(current);
    if (next > 1) params.set('page', String(next));
    else params.delete('page');
    return params;
  }, options);
  const taskRead = useMyTasks();
  const { data: tasks, isPending, isError } = taskRead;
  // A project none of my tasks belong to (a stale link) falls back to every project.
  const requestedProject = searchParams.get('project');
  const projectFilter = requestedProject && tasks?.some((task) => task.project_id === requestedProject) ? requestedProject : 'all';
  const retry = lookupRecovery(taskRead);
  const loaded = Boolean(tasks) && !isPending && !isError;
  const hasTasks = loaded && (tasks?.length ?? 0) > 0;
  React.useEffect(() => { if (hasTasks) safeTrack(() => trackJobStarted('ENG-11')); }, [hasTasks]);
  const { updateStatus } = useMyTaskMutations();
  const { toast } = useToast();

  // Display labels for the DB `task_status` enum. The VALUES stay the raw enum strings (they are
  // persisted); only the labels are translated. Static keys, one per member — a computed
  // `t(`task.status.${s}`)` would be invisible to i18next-parser and so to the completeness gate.
  const statusLabels: Record<TaskStatus, string> = React.useMemo(() => ({
    'To Do': statusLabel('task', 'To Do', t),
    'In Progress': statusLabel('task', 'In Progress', t),
    Done: statusLabel('task', 'Done', t),
    Blocked: statusLabel('task', 'Blocked', t),
  }), [t]);

  // C13 (DS my-tasks #4): the priority the record holds, said in words. An UNSET priority prints
  // nothing at all — "Normal" is a real, chosen value, so it must never stand in for "not set".
  const priorityLabels: Record<TaskPriority, string> = React.useMemo(() => ({
    Urgent: t('myTasks.priority.urgent', 'Priority: Urgent'),
    High: t('myTasks.priority.high', 'Priority: High'),
    Normal: t('myTasks.priority.normal', 'Priority: Normal'),
    Low: t('myTasks.priority.low', 'Priority: Low'),
  }), [t]);

  const visibleTasks = React.useMemo(() => {
    if (!tasks) return [];
    return tasks.filter((task) => {
      if (workOrderFilter === 'none' ? task.work_order_id != null : workOrderFilter !== 'all' && task.work_order_id !== workOrderFilter) return false;
      if (projectFilter !== 'all' && task.project_id !== projectFilter) return false;
      if (statusFilter !== 'all' && task.status !== statusFilter) return false;
      if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;
      const isCompleted = task.status === 'Done';
      if (queue === 'completed' ? !isCompleted : isCompleted) return false;
      // M6: the Overdue queue is every open task past its deadline — the set a manager chases.
      if (queue === 'overdue' && !isOverdueTask(task, today)) return false;
      // #1461 due=week: open tasks due by the end of this week (the figure's counted set).
      if (dueBy && !isCompleted && !(task.end_date !== null && task.end_date <= dueBy)) return false;
      return myTaskSearchMatches(task, search);
    });
  }, [tasks, queue, search, dueBy, workOrderFilter, projectFilter, statusFilter, priorityFilter, today]);

  // Unknown (list not loaded) is null: the open-task figure is a fact only once the read has
  // landed, and it never renders as a fabricated 0 (unknown-as-zero audit F19).
  const openTaskCount = tasks ? tasks.filter((task) => task.status !== 'Done').length : null;
  const lateTasks = React.useMemo(
    () => visibleTasks
      .filter((task) => isOverdueTask(task, today))
      .sort((a, b) => (a.end_date ?? '').localeCompare(b.end_date ?? '')),
    [visibleTasks, today],
  );

  // Keep project grouping/context and urgency ordering after search/status filtering.
  // AC-IFW-TASKS-01: overdue open tasks precede other open work; dates sort soonest first.
  const grouped = React.useMemo(() => {
    if (!tasks) return [];
    // #525 FR-FCT-041: null is a stable key for the single project-less task group.
    const map = new Map<string | null, { projectId: string | null; projectName: string; legalName?: string | null; items: typeof tasks }>();
    for (const task of visibleTasks) {
      const key = task.project_id;
      if (!map.has(key)) {
        map.set(key, {
          projectId: task.project_id,
          projectName: task.project_name ?? t('myTasks.noProjectGroup', 'No project'),
          legalName: task.project_contractual_name,
          items: [],
        });
      }
      map.get(key)!.items.push(task);
    }
    const groups = [...map.values()];
    // Sort within each group
    for (const g of groups) {
      g.items.sort((a, b) => {
        const ka = urgencyKey(a, today);
        const kb = urgencyKey(b, today);
        if (ka !== kb) return ka - kb;
        // Secondary: end_date asc, nulls last
        if (a.end_date === b.end_date) return 0;
        if (!a.end_date) return 1;
        if (!b.end_date) return -1;
        return a.end_date < b.end_date ? -1 : 1;
      });
    }
    // Director B6: "the group holding the most overdue task comes first" — so the task that needs
    // attention today is not buried in a later group. Plain string compare (not localeCompare): the
    // key is a rank prefix plus an ISO date. Equal keys keep the read's order (stable sort).
    groups.sort((a, b) => {
      const aKey = groupUrgencyKey(a.items, today);
      const bKey = groupUrgencyKey(b.items, today);
      if (aKey === bKey) return 0;
      return aKey < bKey ? -1 : 1;
    });
    return groups;
  }, [tasks, visibleTasks, t, today]);

  const projectOptions = [...new Map((tasks ?? []).filter((task) => task.project_id && task.project_name)
    .map((task) => [task.project_id!, task.project_name!] as const)).entries()]
    .map(([value, label]) => ({ value, label }));
  const workOrderOptions = [...new Map((tasks ?? []).filter((task) => task.work_order_id && task.work_order_name)
    .map((task) => [task.work_order_id!, task.work_order_name!] as const)).entries()]
    .map(([value, label]) => ({ value, label }));
  const hasActiveFilters = Boolean(search.trim() || dueBy || workOrderFilter !== 'all' || projectFilter !== 'all' || statusFilter !== 'all' || priorityFilter !== 'all' || queue !== 'open');
  useClampPage(page, isPending || isError || !tasks ? undefined : visibleTasks.length, pageSize, setPage);
  const orderedTasks = React.useMemo(() => [...visibleTasks].sort((a, b) => {
    const urgency = urgencyKey(a, today) - urgencyKey(b, today);
    if (urgency !== 0) return urgency;
    if (a.end_date === b.end_date) return 0;
    if (!a.end_date) return 1;
    if (!b.end_date) return -1;
    return a.end_date.localeCompare(b.end_date);
  }), [visibleTasks, today]);
  const pageStart = (page - 1) * pageSize;
  const pageRows = orderedTasks.slice(pageStart, pageStart + pageSize);
  // A deep-linked drawer may open a task outside this page; it still needs its source issue.
  const pageTaskIds = pageRows.map((task) => task.id);
  const sourceTaskIds = openTaskId && !pageTaskIds.includes(openTaskId) ? [...pageTaskIds, openTaskId] : pageTaskIds;
  const { data: sourceIssues } = useTaskSourceIssues(sourceTaskIds);
  const { data: linkedRecords } = useTaskLinkedRecords(
    pageRows.filter((task) => recordLinkOf({ procurement_id: task.procurement_id ?? null, expense_claim_id: task.expense_claim_id ?? null, material_request_id: task.material_request_id ?? null, expiry_document_id: task.expiry_document_id ?? null })).map((task) => task.id),
  );

  const columns = React.useMemo<Column<MyTask>[]>(() => [
    {
      key: 'task', header: tasksT('myTasks.columns.task', 'Task'), kind: 'primary', rowHeader: true,
      cell: (task) => (
        <div data-testid={`my-task-row-${task.id}`} className="min-w-0 space-y-1">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
            {/* #3281: the name opens the shared ?open=<id> drawer, keeping the active filters; Open full page goes to /tasks/<id>. */}
            <Link to={{ pathname: '/my-tasks', search: taskOpenSearch(task.id) }}
              className="min-w-0 break-words font-medium hover:underline" title={task.name}>{task.name}</Link>
            {task.archived_at && <StatusPill variant="neutral">{t('myTasks.archived', 'Archived')}</StatusPill>}
            {task.priority && <StatusPill variant={task.priority === 'Urgent' ? 'overdue' : task.priority === 'High' ? 'warn' : 'neutral'}>{priorityLabels[task.priority]}</StatusPill>}
          </div>
          {sourceIssues?.get(task.id) && <SourceIssueLink incidentId={sourceIssues.get(task.id)!} className="inline-block text-control font-medium text-primary-text underline-offset-2 hover:underline" />}
          <LinkedRecordLine className="flex flex-wrap items-center gap-x-2 gap-y-1 text-control" task={{
            procurement_id: task.procurement_id ?? null,
            expense_claim_id: task.expense_claim_id ?? null,
            material_request_id: task.material_request_id ?? null,
            closed_by_record_type: task.closed_by_record_type ?? null,
            closed_by_record_status: task.closed_by_record_status ?? null,
          }} linked={linkedRecords?.get(task.id)} />
        </div>
      ),
      sortValue: (task) => task.name,
      exportValue: (task) => task.name,
    },
    {
      key: 'workOrder', header: tasksT('myTasks.columns.workOrder', 'Work order'), kind: 'meta',
      cell: (task) => task.work_order_id && task.work_order_name
        ? <Link to={`/work-orders/${task.work_order_id}`} className="text-primary-text hover:underline">{task.work_order_name}</Link>
        : '—',
      sortValue: (task) => task.work_order_name,
      exportValue: (task) => task.work_order_name ?? '',
    },
    {
      key: 'due', header: tasksT('myTasks.columns.due', 'Due'), kind: 'date',
      cell: (task) => <div className="space-y-1 text-control text-muted-foreground">
        {task.end_date && <span className="block">{t('myTasks.due', 'Due {{date}}', { date: formatDay(task.end_date) })}</span>}
        {task.start_date && <span className="block">{t('myTasks.start', 'Start {{date}}', { date: formatDay(task.start_date) })}</span>}
        {isOverdueTask(task, today) && <LateText data-testid={`my-task-late-status-${task.id}`} emphasis={isMostUrgentLateRow(lateTasks, task)}>
          {formatDaysOverdue(task.end_date, tStatus) ?? t('myTasks.overdue', 'Overdue')}
        </LateText>}
      </div>,
      sortValue: (task) => task.end_date,
      exportValue: (task) => task.end_date ?? '',
      exportType: 'date',
    },
    {
      key: 'status', header: tasksT('myTasks.columns.status', 'Status'), kind: 'status',
      // The width reads only plain text, so the column states the room its status box needs.
      size: 208, minSize: 176,
      cell: (task) => <SelectField hideLabel label={`${t('myTasks.changeStatusOf', 'Change status of')} ${task.name}`}
        value={task.status} disabled={updateStatus.isPending}
        onChange={(value) => updateStatus.mutate({ id: task.id, projectId: task.project_id, status: value as TaskStatus }, {
          onError: (error) => { const { headline, detail } = classifyMutationError(error); toast(headline, detail, 'warning'); },
        })}
        options={TASK_STATUS_OPTIONS.map((status) => ({ value: status, label: statusLabels[status] }))}
        className="w-full min-w-0 max-sm:[&_button]:min-h-11" />,
      sortValue: (task) => task.status,
      exportValue: (task) => task.status,
    },
    {
      key: 'actions', header: tasksT('myTasks.actions', 'Actions'), kind: 'actions', sortable: false, hideable: false,
      cell: (task) => <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-label={`${t('comments.open', 'Comments')} ${task.name}`} title={t('comments.open', 'Comments')}
          onClick={() => setCommentsTask({ id: task.id, name: task.name, status: task.status, proofRequired: task.proof_required })} className={`${ROW_ACTION_CLASS} max-lg:px-0`}>
          <Icon name="message" className="size-4" />{t('comments.open', 'Comments')}
        </button>
        {task.project_id && <Link to={`/timesheets?project=${task.project_id}`} aria-label={t('myTasks.logTime', 'Log time')}
          title={t('myTasks.logTime', 'Log time')} className={ROW_ACTION_CLASS}>
          <Icon name="clock" className="size-4" />{t('myTasks.logTime', 'Log time')}
        </Link>}
      </div>,
      exportValue: () => '',
    },
  ], [t, tasksT, statusLabels, priorityLabels, sourceIssues, linkedRecords, today, tStatus, lateTasks, updateStatus, toast, taskOpenSearch]);
  const columnVisibility = useColumnVisibility(MY_TASKS_LIST_ID, columns);
  const exportColumns = React.useMemo(() => columns.filter((column) => column.key !== 'actions'), [columns]);
  const viewOptions = [
    { value: 'open', label: t('tasks:myTasks.openTasksShort', 'Open'), ariaLabel: t('myTasks.openTasks', 'Open tasks'), count: openTaskCount ?? undefined },
    { value: 'overdue', label: t('tasks:myTasks.overdueShort', 'Overdue'), count: tasks ? lateTasks.length : undefined },
    { value: 'completed', label: t('myTasks.completed', 'Completed'), count: tasks?.filter((task) => task.status === 'Done').length },
  ];
  const groupOptions = [
    { value: 'project', label: tasksT('myTasks.columns.project', 'Project') },
    { value: 'workOrder', label: tasksT('myTasks.columns.workOrder', 'Work order') },
    { value: 'priority', label: tasksT('myTasks.columns.priority', 'Priority') },
  ];
  const filterBuilder = <>
    <ListFilterChips
      defs={[
        { key: 'workOrder', label: tasksT('workOrderFilter.label', 'Filter by work order'), kind: 'select', options: [
          { value: 'none', label: tasksT('workOrderFilter.none', 'No work order'), exclusive: true },
          ...workOrderOptions,
        ] },
        { key: 'project', label: tasksT('myTasks.filters.project', 'Project'), kind: 'select', options: projectOptions },
        { key: 'status', label: tasksT('myTasks.columns.status', 'Status'), kind: 'select', options: MY_TASK_STATUSES.map((status) => ({ value: status, label: statusLabels[status] })) },
        { key: 'priority', label: tasksT('myTasks.columns.priority', 'Priority'), kind: 'select', options: MY_TASK_PRIORITIES.map((priority) => ({ value: priority, label: priorityLabels[priority] })) },
        { key: 'due', label: tasksT('myTasks.columns.due', 'Due'), kind: 'select', options: [{ value: 'week', label: tasksT('thisWeek', 'This week') }] },
      ]}
      values={{
        ...(workOrderFilter !== 'all' ? { workOrder: workOrderFilter } : {}),
        ...(projectFilter !== 'all' ? { project: projectFilter } : {}),
        ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
        ...(priorityFilter !== 'all' ? { priority: priorityFilter } : {}),
        ...(dueThisWeekOnly ? { due: 'week' } : {}),
      }}
      onChange={(next) => {
        setParams({
          project: next.project ?? '',
          status: next.status ?? '',
          priority: next.priority ?? '',
          wo: next.workOrder && next.workOrder !== 'all' ? next.workOrder : '',
          due: next.due ?? '',
          page: '',
        });
      }}
    />
    {search && <Button variant="ghost" size="sm" onClick={() => { resetSearchBox(); setSearch(''); }}>{t('myTasks.clearSearch', 'Clear search')}</Button>}
    {hasActiveFilters && <Button variant="ghost" size="sm" onClick={() => {
      resetSearchBox();
      setParams({ project: '', status: '', priority: '', wo: '', q: '', due: '', queue: '', page: '' });
    }}>{tasksT('myTasks.clearFilters', 'Clear all filters')}</Button>}
  </>;
  const summary = queue === 'open' && openTaskCount !== null && (tasks?.length ?? 0) > 0 ? (
    <QueueSummary tone="waiting" layout="inline" data-testid="my-tasks-waiting-summary">
      <span data-testid="my-tasks-open-count" aria-label={`${openTaskCount} ${t('myTasks.openTasks', 'Open tasks')}`} className="text-metric font-semibold tabular-nums text-foreground">{openTaskCount}</span>{' '}
      <span aria-hidden="true" className="text-control font-medium text-foreground">{t('tasks:myTasks.openTasksShort', 'Open')}</span>
      {lateTasks.length > 0 && <>{' '}<span aria-hidden="true" className="text-muted-foreground">·</span>{' '}
        <StatusPill variant="overdue" wrap={false} role="status" data-testid="my-tasks-overdue-count"
          aria-label={`${lateTasks.length} ${t('myTasks.overdue', 'Overdue')}`} title={`${lateTasks.length} ${t('myTasks.overdue', 'Overdue')}`}>
          {lateTasks.length} {t('myTasks.overdue', 'Overdue')}
        </StatusPill></>}
    </QueueSummary>
  ) : undefined;
  const noProjectGroupKey = '__no-project__';
  const groupKey = (task: MyTask) => groupBy === 'project'
    ? task.project_id ?? noProjectGroupKey
    : groupBy === 'workOrder'
      ? task.work_order_name ?? tasksT('workOrderFilter.none', 'No work order')
      : task.priority ? priorityLabels[task.priority] : tasksT('myTasks.filters.noPriority', 'Not set');
  const groupOrder = groupBy === 'project'
    ? grouped.map((group) => group.projectId ?? noProjectGroupKey).filter((id) => pageRows.some((task) => (task.project_id ?? noProjectGroupKey) === id))
    : undefined;
  const groupHeader = groupBy === 'project' ? (key: string, groupTasks: MyTask[]) => {
    const task = groupTasks[0];
    const projectId = task?.project_id;
    return projectId
      ? <Link to={`/projects/${projectId}/tasks`} title={task.project_contractual_name ?? undefined}
          className="text-control font-medium text-primary-text hover:underline">{task.project_name ?? key}</Link>
      : <span data-testid="my-tasks-no-project-heading">{t('myTasks.noProjectGroup', 'No project')}</span>;
  } : undefined;
  const groupLabel = groupBy === 'project' ? (key: string) => key === noProjectGroupKey
    ? t('myTasks.noProjectGroup', 'No project')
    : grouped.find((group) => group.projectId === key)?.projectName ?? key
    : undefined;

  return (
    <ListPage
      title={t('shell.nav.myTasks', 'My Tasks')}
      count={tasks && !isPending && !isError ? visibleTasks.length : undefined}
      total={hasActiveFilters && loaded ? tasks?.length : undefined}
      summary={summary}
      searchConfig={{ value: search, onChange: setSearch, settled: true, resetKey: searchResetKey, placeholder: t('myTasks.searchPlaceholder', 'Search your tasks'),
        ariaLabel: t('myTasks.searchLabel', 'Search your tasks'), searchSurface: 'my-tasks-list', module: 'tasks', resultCount: loaded ? visibleTasks.length : undefined }}
      viewsConfig={{ options: viewOptions, value: queue, onChange: setQueue, ariaLabel: t('myTasks.queueLabel', 'Task status'), semantics: 'toggle' }}
      filterBuilder={filterBuilder}
      groupConfig={{ label: t('ui:listPage.groupBy', 'Group by'), value: groupBy, onChange: (value) => { setGroupBy(value as typeof groupBy); setPage(1); }, options: groupOptions }}
      columnsConfig={columnVisibility.columnsConfig}
      showing={tasks && !isPending && !isError ? { shown: pageRows.length, total: visibleTasks.length } : undefined}
      exportImport={{ label: t('ui:table.export', 'Export'), content: <ExportButton rows={visibleTasks} columns={exportColumns} entity={t('shell.nav.myTasks', 'My Tasks')} /> }}
    >
      {isPending && !retry.visible && <ListState variant="loading" shape="table" columns={5} rows={5} />}
      {retry.visible && <ListState variant="error" title={t('myTasks.error.title', 'Your tasks could not be loaded.')}
        sub={t('myTasks.error.sub', 'Something went wrong fetching your assigned tasks.')}
        retrying={retry.retrying} onRetry={retry.button.onClick} />}
      {!isPending && !isError && tasks && tasks.length === 0 && <ListState variant="empty" icon="check"
        title={t('myTasks.empty.title', 'No tasks assigned to you')}
        sub={t('myTasks.empty.sub', 'When tasks are assigned to you they will appear here across all your projects.')} />}
      {!isPending && !isError && tasks && tasks.length > 0 && visibleTasks.length === 0 && <div className="py-8 text-center" role="status">
        <p className="text-sm text-muted-foreground">{search.trim() ? t('myTasks.noSearchResults', 'No tasks match these filters.')
          : queue === 'overdue' ? tasksT('myTasks.nothingOverdue', 'Nothing is overdue') : t('myTasks.noTasksInView', 'No tasks in this view')}</p>
      </div>}
      {!isPending && !isError && visibleTasks.length > 0 && <DataTable<MyTask>
        rows={pageRows}
        columns={columns}
        rowKey={(task) => task.id}
        tableId="my-tasks-list"
        accessibleName={t('shell.nav.myTasks', 'My Tasks')}
        hiddenColumns={columnVisibility.hiddenColumns}
        defaultSort={{ key: 'due', dir: 'asc' }}
        groupBy={groupKey}
        groupLabel={groupLabel}
        groupOrder={groupOrder}
        groupHeader={groupHeader}
        groupHeaderSpan
        total={visibleTasks.length}
        pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }}
      />}
      <TaskCommentsDrawer task={commentsTask} onClose={() => setCommentsTask(null)} />
      {openTaskId && (
        <MyTasksDrawerHost
          taskId={openTaskId}
          fallbackRow={(tasks ?? []).find((row) => row.id === openTaskId)}
          sourceIssueId={sourceIssues?.get(openTaskId) ?? null}
          onSelectTask={(nextId) => setParams({ open: nextId })}
          onClose={() => setParams({ open: '' })}
        />
      )}
    </ListPage>
  );
};

export default MyTasks;

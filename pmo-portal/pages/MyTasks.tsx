import { QueueSummary } from '@/src/components/blocks/AttentionRow';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import React from 'react';
import { safeTrack, trackJobStarted } from '@/src/lib/analytics';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useClampPage } from '@/src/hooks/usePageParam';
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
import { ExportAllButton } from '@/src/components/export';
import { useMyTasksPage, useMyTaskMutations } from '@/src/hooks/useMyTasks';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';
import { useTaskLinkedRecords } from '@/src/hooks/useTaskLinkedRecords';
import { useTaskSourceIssues } from '@/src/hooks/useTaskSourceIssues';
import { LinkedRecordLine } from '@/src/components/tasks/LinkedRecordLine';
import { SourceIssueLink } from '@/src/components/tasks/SourceIssueLink';
import { recordLinkOf } from '@/src/lib/db/tasks';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { TaskCommentsDrawer } from '@/src/components/comments/TaskCommentsDrawer';
import { MyTasksDrawerHost } from './my-tasks/MyTasksDrawerHost';
import { formatDay, formatDaysOverdue } from '@/src/lib/format';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { MyTask, TaskPriority, TaskStatus } from '@/src/lib/db/tasks';
import { statusLabel } from '@/src/lib/status/statusMap';
import { MY_TASKS_PAGE_SIZE, MY_TASK_PRIORITIES, MY_TASK_STATUSES, myTasksPageInput } from '@/src/lib/myTasksAddress';
import { MY_TASKS_LIST_ID, isOverdueTask, myTasksMatching } from './my-work/myTasksList';
import { ListFilterChips } from './lists/ListFilterChips';

import { DataTable, useColumnVisibility, type Column } from '@/src/components/templates/table';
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
 * Data: `useMyTasksPage()` — one page of the person's own tasks (org-scoped by RLS). The database filters, searches,
 * orders and counts, so the read stays one page however long the history is (#2970).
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
  const input = React.useMemo(() => myTasksPageInput(searchParams, today), [searchParams, today]);
  const { queue, page } = input;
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
  const statusFilter = input.status ?? 'all';
  const priorityFilter = input.priority ?? 'all';
  // The work-order filter and the open task are URL-owned too (#3281): Back/refresh keep them.
  const workOrderFilter = input.workOrder ?? 'all';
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
  const setQueue = (next: 'open' | 'overdue' | 'completed') => setParams({ queue: next === 'open' ? '' : next, page: '' });
  const search = searchParams.get('q') ?? '';
  const setSearch = (value: string) => setParams({ q: value, page: '' });
  const [searchResetKey, resetSearchBox] = React.useReducer((n: number) => n + 1, 0);
  const [pageSize, setPageSize] = usePageSize(MY_TASKS_PAGE_SIZE);
  const setPage = (next: number, options?: { replace?: boolean }) => setSearchParams((current) => {
    const params = new URLSearchParams(current);
    if (next > 1) params.set('page', String(next));
    else params.delete('page');
    return params;
  }, options);
  const taskRead = useMyTasksPage(input);
  const { data, isPending, isError } = taskRead;
  // A project none of my tasks belong to (a stale link) falls back to every project.
  const projectFilter = input.project && data?.projects.some((project) => project.id === input.project) ? input.project : 'all';
  const retry = lookupRecovery(taskRead);
  const loaded = Boolean(data) && !isPending && !isError;
  const hasTasks = loaded && (data?.all ?? 0) > 0;
  const total = data?.total ?? 0;
  const lateCount = data?.late ?? 0;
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

  // Unknown (list not loaded) is null: the open-task figure is a fact only once the read has
  // landed, and it never renders as a fabricated 0 (unknown-as-zero audit F19).
  const openTaskCount = data ? data.open : null;
  // Late tasks come first, the most overdue one leading, so only the first row of the first page can be the most urgent.
  const pageRows = React.useMemo(() => data?.rows ?? [], [data]);
  const mostUrgentId = page === 1 ? pageRows[0]?.id : undefined;

  const projectOptions = (data?.projects ?? []).map((project) => ({ value: project.id, label: project.name }));
  const workOrderOptions = (data?.workOrders ?? []).map((order) => ({ value: order.id, label: order.name }));
  const hasActiveFilters = Boolean(search.trim() || input.dueBy || workOrderFilter !== 'all' || projectFilter !== 'all' || statusFilter !== 'all' || priorityFilter !== 'all' || queue !== 'open');
  useClampPage(page, loaded && !taskRead.isPlaceholderData ? total : undefined, pageSize, setPage);
  // The export still holds every matching task, so it reads them when it is asked for.
  const { currentUser } = useAuth();
  const readAllMatching = async () => myTasksMatching(await repositories.task.listByAssignee(currentUser?.id ?? ''), input);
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
        {isOverdueTask(task, today) && <LateText data-testid={`my-task-late-status-${task.id}`} emphasis={task.id === mostUrgentId}>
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
  ], [t, tasksT, statusLabels, priorityLabels, sourceIssues, linkedRecords, today, tStatus, mostUrgentId, updateStatus, toast, taskOpenSearch]);
  const columnVisibility = useColumnVisibility(MY_TASKS_LIST_ID, columns);
  const exportColumns = React.useMemo(() => columns.filter((column) => column.key !== 'actions'), [columns]);
  const viewOptions = [
    { value: 'open', label: t('tasks:myTasks.openTasksShort', 'Open'), ariaLabel: t('myTasks.openTasks', 'Open tasks'), count: openTaskCount ?? undefined },
    { value: 'overdue', label: t('tasks:myTasks.overdueShort', 'Overdue'), count: data?.late },
    { value: 'completed', label: t('myTasks.completed', 'Completed'), count: data?.done },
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
  const summary = queue === 'open' && openTaskCount !== null && (data?.all ?? 0) > 0 ? (
    <QueueSummary tone="waiting" layout="inline" data-testid="my-tasks-waiting-summary">
      <span data-testid="my-tasks-open-count" aria-label={`${openTaskCount} ${t('myTasks.openTasks', 'Open tasks')}`} className="text-metric font-semibold tabular-nums text-foreground">{openTaskCount}</span>{' '}
      <span aria-hidden="true" className="text-control font-medium text-foreground">{t('tasks:myTasks.openTasksShort', 'Open')}</span>
      {lateCount > 0 && <>{' '}<span aria-hidden="true" className="text-muted-foreground">·</span>{' '}
        <StatusPill variant="overdue" wrap={false} role="status" data-testid="my-tasks-overdue-count"
          aria-label={`${lateCount} ${t('myTasks.overdue', 'Overdue')}`} title={`${lateCount} ${t('myTasks.overdue', 'Overdue')}`}>
          {lateCount} {t('myTasks.overdue', 'Overdue')}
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
    ? (data?.projectOrder ?? []).map((id) => id ?? noProjectGroupKey)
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
    : pageRows.find((task) => task.project_id === key)?.project_name ?? key
    : undefined;

  return (
    <ListPage
      title={t('shell.nav.myTasks', 'My Tasks')}
      count={loaded ? total : undefined}
      resultsPending={taskRead.isPlaceholderData}
      total={hasActiveFilters && loaded ? data?.all : undefined}
      summary={summary}
      searchConfig={{ value: search, onChange: setSearch, settled: true, resetKey: searchResetKey, placeholder: t('myTasks.searchPlaceholder', 'Search your tasks'),
        ariaLabel: t('myTasks.searchLabel', 'Search your tasks'), searchSurface: 'my-tasks-list', module: 'tasks', resultCount: loaded ? total : undefined }}
      viewsConfig={{ options: viewOptions, value: queue, onChange: setQueue, ariaLabel: t('myTasks.queueLabel', 'Task status'), semantics: 'toggle' }}
      filterBuilder={filterBuilder}
      groupConfig={{ label: t('ui:listPage.groupBy', 'Group by'), value: groupBy, onChange: (value) => { setGroupBy(value as typeof groupBy); setPage(1); }, options: groupOptions }}
      columnsConfig={columnVisibility.columnsConfig}
      showing={loaded ? { shown: pageRows.length, total } : undefined}
      exportImport={{ label: t('ui:table.export', 'Export'), content: <ExportAllButton<MyTask> fetchRows={readAllMatching} hasRows={loaded && total > 0} columns={exportColumns} entity={t('shell.nav.myTasks', 'My Tasks')} /> }}
    >
      {(isPending ? !retry.visible : hasTasks && total === 0 && taskRead.isPlaceholderData) && <ListState variant="loading" shape="table" columns={5} rows={5} />}
      {retry.visible && <ListState variant="error" title={t('myTasks.error.title', 'Your tasks could not be loaded.')}
        sub={t('myTasks.error.sub', 'Something went wrong fetching your assigned tasks.')}
        retrying={retry.retrying} onRetry={retry.button.onClick} />}
      {loaded && data?.all === 0 && <ListState variant="empty" icon="check"
        title={t('myTasks.empty.title', 'No tasks assigned to you')}
        sub={t('myTasks.empty.sub', 'When tasks are assigned to you they will appear here across all your projects.')} />}
      {hasTasks && total === 0 && !taskRead.isPlaceholderData && <div className="py-8 text-center" role="status">
        <p className="text-sm text-muted-foreground">{search.trim() ? t('myTasks.noSearchResults', 'No tasks match these filters.')
          : queue === 'overdue' ? tasksT('myTasks.nothingOverdue', 'Nothing is overdue') : t('myTasks.noTasksInView', 'No tasks in this view')}</p>
      </div>}
      {loaded && total > 0 && <DataTable<MyTask>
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
        total={total}
        pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }}
      />}
      <TaskCommentsDrawer task={commentsTask} onClose={() => setCommentsTask(null)} />
      {openTaskId && (
        <MyTasksDrawerHost
          taskId={openTaskId}
          fallbackRow={pageRows.find((row) => row.id === openTaskId)}
          sourceIssueId={sourceIssues?.get(openTaskId) ?? null}
          onSelectTask={(nextId) => setParams({ open: nextId })}
          onClose={() => setParams({ open: '' })}
        />
      )}
    </ListPage>
  );
};

export default MyTasks;

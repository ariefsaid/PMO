import React from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LateText, ListState, PageHeader, SearchMini, StatusPill, SelectField, Icon, buttonClasses, useToast, ViewToggle, isMostUrgentLateRow } from '@/src/components/ui';
import { useMyTasks, useMyTaskMutations } from '@/src/hooks/useMyTasks';
import { useTaskLinkedRecords } from '@/src/hooks/useTaskLinkedRecords';
import { useTaskSourceIssues } from '@/src/hooks/useTaskSourceIssues';
import { LinkedRecordLine } from '@/src/components/tasks/LinkedRecordLine';
import { SourceIssueLink } from '@/src/components/tasks/SourceIssueLink';
import { recordLinkOf } from '@/src/lib/db/tasks';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { TaskCommentsDrawer } from '@/src/components/comments/TaskCommentsDrawer';
import { formatDay, formatCalendarDayInTimeZone, formatDaysOverdue } from '@/src/lib/format';
import { getActiveOrgTimezone } from '@/src/lib/locale/activeLocale';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { TaskPriority, TaskStatus } from '@/src/lib/db/tasks';
import { statusLabel } from '@/src/lib/status/statusMap';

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
const ROW_BELOW_FOLD = '[content-visibility:auto] [contain-intrinsic-size:auto_5rem]';

/** N10: the rows drawn at once on open, and the slice added per setTimeout(0) step until the whole queue is on screen. */
const FIRST_ROWS = 24;
const ROW_SLICE = 24;

/**
 * How many rows of a long queue to draw now. A 250-row queue drawn in one commit blocks the page for 0.4 s at full speed
 * and 2 s on a slow phone; the first screenful is drawn at once and the rest in setTimeout(0) slices (each a separate
 * task, so a tap or a scroll is never kept waiting). Every row ends up in the page, so find-in-page, Tab and screen readers reach them.
 */
function useRowBudget(total: number): number {
  const [budget, setBudget] = React.useState(FIRST_ROWS);
  React.useEffect(() => {
    if (budget >= total) return undefined;
    const timer = window.setTimeout(() => React.startTransition(() => setBudget((current) => current + ROW_SLICE)), 0);
    return () => window.clearTimeout(timer);
  }, [budget, total]);
  return budget;
}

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
  const clearDueFilter = () => setSearchParams((current) => {
    const next = new URLSearchParams(current);
    next.delete('due');
    return next;
  }, { replace: true });
  const [workOrderFilter, setWorkOrderFilter] = React.useState('all');
  const [commentsTask, setCommentsTask] = React.useState<{ id: string; name: string; status: TaskStatus } | null>(null);
  // R2: queue and search are URL-owned like the due=week drill, so Back/refresh keep them;
  // defaults stay out of the URL (empty = open queue, no search).
  const setParam = (key: string, value: string) => setSearchParams((current) => {
    const next = new URLSearchParams(current);
    if (value) next.set(key, value);
    else next.delete(key);
    return next;
  }, { replace: true });
  const queue = searchParams.get('queue') === 'completed' ? 'completed'
    : searchParams.get('queue') === 'overdue' ? 'overdue' : 'open';
  const setQueue = (next: 'open' | 'overdue' | 'completed') => setParam('queue', next === 'open' ? '' : next);
  const search = searchParams.get('q') ?? '';
  const setSearch = (value: string) => setParam('q', value);
  const { data: tasks, isPending, isError, refetch } = useMyTasks();
  const { updateStatus } = useMyTaskMutations();
  // JOB-F17: the issue each task was made from — one read for the page, keyed by the sorted ids.
  const { data: sourceIssues } = useTaskSourceIssues((tasks ?? []).map((task) => task.id));
  // #2587: the live status of every followed record on the page, one read for all rows (never one per row).
  const { data: linkedRecords } = useTaskLinkedRecords(
    (tasks ?? []).filter((task) => recordLinkOf({ procurement_id: task.procurement_id ?? null, expense_claim_id: task.expense_claim_id ?? null, material_request_id: task.material_request_id ?? null })).map((task) => task.id),
  );
  const { toast } = useToast();

  // Display labels for the DB `task_status` enum. The VALUES stay the raw enum strings (they are
  // persisted); only the labels are translated. Static keys, one per member — a computed
  // `t(`task.status.${s}`)` would be invisible to i18next-parser and so to the completeness gate.
  const statusLabels: Record<TaskStatus, string> = {
    'To Do': statusLabel('task', 'To Do', t),
    'In Progress': statusLabel('task', 'In Progress', t),
    Done: statusLabel('task', 'Done', t),
    Blocked: statusLabel('task', 'Blocked', t),
  };

  // C13 (DS my-tasks #4): the priority the record holds, said in words. An UNSET priority prints
  // nothing at all — "Normal" is a real, chosen value, so it must never stand in for "not set".
  const priorityLabels: Record<TaskPriority, string> = {
    Urgent: t('myTasks.priority.urgent', 'Priority: Urgent'),
    High: t('myTasks.priority.high', 'Priority: High'),
    Normal: t('myTasks.priority.normal', 'Priority: Normal'),
    Low: t('myTasks.priority.low', 'Priority: Low'),
  };

  const visibleTasks = React.useMemo(() => {
    if (!tasks) return [];
    const normalizedSearch = search.trim().toLocaleLowerCase();
    return tasks.filter((task) => {
      if (workOrderFilter === 'none' ? task.work_order_id != null : workOrderFilter !== 'all' && task.work_order_id !== workOrderFilter) return false;
      const isCompleted = task.status === 'Done';
      if (queue === 'completed' ? !isCompleted : isCompleted) return false;
      // M6: the Overdue queue is every open task past its deadline — the set a manager chases.
      if (queue === 'overdue' && !isOverdueTask(task, today)) return false;
      // #1461 due=week: open tasks due by the end of this week (the figure's counted set).
      if (dueBy && !isCompleted && !(task.end_date !== null && task.end_date <= dueBy)) return false;
      if (!normalizedSearch) return true;
      return `${task.name} ${task.project_name ?? ''} ${task.project_contractual_name ?? ''}`.toLocaleLowerCase().includes(normalizedSearch);
    });
  }, [tasks, queue, search, dueBy, workOrderFilter, today]);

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

  const rowBudget = useRowBudget(visibleTasks.length);
  const drawn = React.useMemo(() => {
    let left = rowBudget;
    return grouped.map((group) => {
      const items = group.items.slice(0, left);
      left -= items.length;
      return { ...group, items };
    }).filter((group) => group.items.length > 0);
  }, [grouped, rowBudget]);

  return (
    <div>
      {/* Judging my-tasks #4 (place confirms its name): the rail and the breadcrumb already call
          this place "My Tasks"; the page said "Tasks". One place, one name — and one key: the same
          `shell.nav.myTasks` the rail and breadcrumb read, so the two cannot drift apart again. */}
      <PageHeader title={t('shell.nav.myTasks', 'My Tasks')} />

      {!isPending && !isError && tasks && tasks.length > 0 && (
        <div className={`mb-4 flex min-w-0 flex-wrap items-center gap-4 ${queue === 'open' ? 'border-b border-border pb-4' : 'border-b border-border pb-4'}`}>
          {queue === 'open' && openTaskCount !== null && (
            // Judging my-tasks #1 (Emphasis): one bare "17" and one bare red "15" made the reader
            // guess what was counted. Each figure now carries its word — "17 Open · 15 Overdue" —
            // and the exception colour sits once, on the overdue count, not on both.
            <div data-testid="my-tasks-waiting-summary" className="flex w-full flex-wrap items-baseline gap-x-2 gap-y-1 rounded-lg bg-waiting-surface p-4">
              <span
                data-testid="my-tasks-open-count"
                aria-label={`${openTaskCount} ${t('myTasks.openTasks', 'Open tasks')}`}
                className="text-metric font-semibold tabular-nums text-foreground"
              >
                {openTaskCount}
              </span>{' '}
              {/* The visible word is the figure's label. It is hidden from assistive tech because
                  the figure's own name already says "N Open tasks" — the word is not announced twice. */}
              <span aria-hidden="true" className="text-control font-medium text-foreground">
                {t('tasks:myTasks.openTasksShort', 'Open')}
              </span>
              {lateTasks.length > 0 && (
                <>
                  {' '}
                  <span aria-hidden="true" className="text-muted-foreground">
                    ·
                  </span>{' '}
                  <StatusPill
                    variant="overdue"
                    wrap={false}
                    role="status"
                    data-testid="my-tasks-overdue-count"
                    aria-label={`${lateTasks.length} ${t('myTasks.overdue', 'Overdue')}`}
                    title={`${lateTasks.length} ${t('myTasks.overdue', 'Overdue')}`}
                  >
                    {lateTasks.length} {t('myTasks.overdue', 'Overdue')}
                  </StatusPill>
                </>
              )}
            </div>
          )}
          {/* DESIGN.md `seg`: the shared inline segmented control, `toggle` semantics — a queue
              filter with no tabpanels, so aria-pressed beats role="tab" (ViewToggle doc). */}
          <ViewToggle
            className="max-sm:flex max-sm:w-full max-sm:[&>button]:flex-1"
            semantics="toggle"
            ariaLabel={t('myTasks.queueLabel', 'Task status')}
            value={queue}
            onChange={setQueue}
            options={[
              { value: 'open', label: t('tasks:myTasks.openTasksShort', 'Open'), ariaLabel: t('myTasks.openTasks', 'Open tasks') },
              { value: 'overdue', label: t('tasks:myTasks.overdueShort', 'Overdue') },
              { value: 'completed', label: t('myTasks.completed', 'Completed') },
            ]}
          />
          <div className="w-full min-w-0 sm:w-auto sm:max-w-xs"><SelectField id="my-task-work-order-filter" hideLabel
            label={tasksT('workOrderFilter.label', 'Filter by work order')} value={workOrderFilter} onChange={setWorkOrderFilter}
            options={[{ value: 'all', label: tasksT('workOrderFilter.all', 'All work orders') }, { value: 'none', label: tasksT('workOrderFilter.none', 'No work order') }, ...Array.from(new Map((tasks ?? []).filter((task) => task.work_order_id && task.work_order_name).map((task) => [task.work_order_id!, task.work_order_name!])).entries()).map(([value, label]) => ({ value, label }))]} /></div>
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:basis-full xl:basis-auto xl:flex-1">
            {/* #1461: a due=week drill names the active window and can clear it. */}
            {dueBy && (
              <StatusPill variant="warn" className="shrink-0">
                <button type="button" onClick={clearDueFilter} className="inline-flex items-center gap-1" aria-label={tasksT('clearDueWeek', 'Clear the due-this-week filter')}>
                  {tasksT('dueThisWeek', 'Due this week')}
                  <span aria-hidden="true">✕</span>
                </button>
              </StatusPill>
            )}
            {/* Shared list search (Companies/Projects pattern): DESIGN search shell + the
                `search_used` analytics contract; `flex-1` fills the toolbar row, and below `sm`
                the variant classes drop the base `min-w-[190px]` clip (clsx cannot merge). */}
            <SearchMini
              aria-label={t('myTasks.searchLabel', 'Search your tasks')}
              placeholder={t('myTasks.searchPlaceholder', 'Search your tasks')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              searchSurface="my-tasks-list"
              module="tasks"
              resultCount={visibleTasks.length}
              containerClassName="min-w-0 flex-1 max-sm:w-full"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="touch-target h-8 shrink-0 rounded-lg px-2 text-control font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t('myTasks.clearSearch', 'Clear search')}
              </button>
            )}
          </div>
        </div>
      )}

      {isPending && <ListState variant="loading" rows={4} />}

      {isError && (
        <ListState
          variant="error"
          title={t('myTasks.error.title', "Couldn't load your tasks")}
          sub={t('myTasks.error.sub', 'Something went wrong fetching your assigned tasks.')}
          onRetry={() => refetch()}
        />
      )}

      {!isPending && !isError && tasks && tasks.length === 0 && (
        <ListState
          variant="empty"
          icon="check"
          title={t('myTasks.empty.title', 'No tasks assigned to you')}
          sub={t(
            'myTasks.empty.sub',
            'When tasks are assigned to you they will appear here across all your projects.',
          )}
        />
      )}

      {!isPending && !isError && tasks && tasks.length > 0 && visibleTasks.length === 0 && (
        <div className="py-8 text-center" role="status">
          <p className="text-sm text-muted-foreground">
            {search.trim()
              ? t('myTasks.noSearchResults', 'No tasks match your search')
              : queue === 'overdue'
                ? tasksT('myTasks.nothingOverdue', 'Nothing is overdue')
                : t('myTasks.noTasksInView', 'No tasks in this view')}
          </p>
        </div>
      )}

      {!isPending && !isError && grouped.length > 0 && (
        <div className="space-y-6">
          {drawn.map((group) => (
            <section key={group.projectId} aria-label={group.projectName} className="min-w-0 rounded-lg border border-border bg-card">
              <h2 className="break-words px-4 pb-3 pt-4 text-group font-semibold text-foreground">
                {/* CW-7: the Engineer's task entry point deep-links to the project's Tasks tab
                    explicitly (/projects/:id/tasks) — the project URL default is role-invariant
                    Overview, so this link carries the intent rather than mutating the default. */}
                {group.projectId ? (
                  <Link
                    to={`/projects/${group.projectId}/tasks`}
                    title={group.legalName && group.legalName !== group.projectName ? group.legalName : undefined}
                    className="rounded hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {group.projectName}
                  </Link>
                ) : (
                  // FR-FCT-041: a heading, NOT a link — there is nothing to navigate to, and a link
                  // to `/projects/null/tasks` is what this replaces.
                  <span data-testid="my-tasks-no-project-heading">{group.projectName}</span>
                )}
              </h2>
              <div className="divide-y divide-border border-t border-border">
                {group.items.map((task) => (
                  <div
                    key={task.id}
                    data-testid={`my-task-row-${task.id}`}
                    className={`grid min-w-0 gap-2 px-4 py-3 xl:grid-cols-[minmax(0,1fr)_9rem_minmax(0,23rem)] xl:items-baseline xl:gap-4 ${ROW_BELOW_FOLD}`}
                  >
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                        {/* Fix #6 (AC-FIX6-NAV-01): task name opens the project's Tasks tab.
                            No /tasks/:id route exists; navigating to /projects/:id/tasks is the
                            lower-risk option — the tab is already deep-linkable (App.tsx). */}
                        {/* AC-JR-T25: task name deep-links to the specific task row via
                            #task-<id> anchor — TasksTab scrolls to and highlights it. */}
                        {task.project_id || task.meeting_id ? (
                          <Link
                            to={task.project_id ? `/projects/${task.project_id}/tasks#task-${task.id}` : `/meetings/${task.meeting_id}#task-${task.id}`}
                            className="block min-w-0 basis-full break-words text-control font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
                            title={task.name}
                          >
                            {task.name}
                          </Link>
                        ) : (
                          <span
                            className="block min-w-0 basis-full break-words text-control font-medium"
                            title={task.name}
                          >
                            {task.name}
                          </span>
                        )}
                        {/* C13 (DS my-tasks #1/#4): the queue's own record facts — an archived
                            task says so (its project hides it), and a priority is printed in words.
                            Both are named, never left to a colour. */}
                        {task.archived_at && (
                          <StatusPill variant="neutral">{t('myTasks.archived', 'Archived')}</StatusPill>
                        )}
                        {task.priority && (
                          <StatusPill variant={task.priority === 'Urgent' ? 'overdue' : task.priority === 'High' ? 'warn' : 'neutral'}>
                            {priorityLabels[task.priority]}
                          </StatusPill>
                        )}
                      </div>
                      {sourceIssues?.get(task.id) && (
                        <SourceIssueLink
                          incidentId={sourceIssues.get(task.id)!}
                          className="mt-0.5 inline-block text-control font-medium text-primary underline-offset-2 hover:underline"
                        />
                      )}
                      <LinkedRecordLine
                        className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-control"
                        task={{
                          procurement_id: task.procurement_id ?? null,
                          expense_claim_id: task.expense_claim_id ?? null,
                          material_request_id: task.material_request_id ?? null,
                          closed_by_record_type: task.closed_by_record_type ?? null,
                          closed_by_record_status: task.closed_by_record_status ?? null,
                        }}
                        linked={linkedRecords?.get(task.id)}
                      />
                      {task.work_order_id && task.work_order_name && (
                        <Link to={`/work-orders/${task.work_order_id}`} className="mt-0.5 inline-block text-control font-medium text-primary underline-offset-2 hover:underline">
                          {task.work_order_name}
                        </Link>
                      )}
                    </div>
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-control text-muted-foreground xl:flex-col">
                      {task.end_date && (
                        <span>{t('myTasks.due', 'Due {{date}}', { date: formatDay(task.end_date) })}</span>
                      )}
                      {task.start_date && (
                        <span>{t('myTasks.start', 'Start {{date}}', { date: formatDay(task.start_date) })}</span>
                      )}
                    {/* AC-IFW-TASKS-01: overdue badge — color+shape, not color-only (WCAG AA).
                        Words (docs/ux/screen-rules.md): a task past its due date is "overdue"
                        everywhere — rows read "N days overdue"; "late" is reserved for phases. */}
                    {isOverdueTask(task, today) && (
                      <LateText
                        data-testid={`my-task-late-status-${task.id}`}
                        emphasis={isMostUrgentLateRow(lateTasks, task)}
                      >
                        {formatDaysOverdue(task.end_date, tStatus) ?? t('myTasks.overdue', 'Overdue')}
                      </LateText>
                    )}
                    </div>
                    {/* Action cluster: Log time + status control. */}
                    <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                      {/* #790: comments for ANY task of mine — also the only surface for a project-less task.
                          Director B6: the word "Comments" is painted beside the icon at both widths;
                          its accessible name still names the row it opens. */}
                      <button
                        type="button"
                        aria-label={`${t('comments.open', 'Comments')} ${task.name}`}
                        title={t('comments.open', 'Comments')}
                        onClick={() => setCommentsTask({ id: task.id, name: task.name, status: task.status })}
                        className={`${ROW_ACTION_CLASS} max-lg:px-0`}
                      >
                        <Icon name="message" className="size-4" />
                        {t('comments.open', 'Comments')}
                      </button>
                      {/* AC-IFW-TASKS-02: Log time → Timesheets pre-filled with this task's project.
                          ⚑ FR-FCT-042: absent entirely on a project-less task. `timesheet_entries`
                          keeps `project_id NOT NULL` (FR-FCT-005), so the destination CANNOT accept
                          this task — offering the control and failing at the far end would be worse
                          than not offering it. Director B6: the word is back beside the clock. */}
                      {task.project_id ? (
                        <Link
                          to={`/timesheets?project=${task.project_id}`}
                          aria-label={t('myTasks.logTime', 'Log time')}
                          title={t('myTasks.logTime', 'Log time')}
                          className={ROW_ACTION_CLASS}
                        >
                          <Icon name="clock" className="size-4" />
                          {t('myTasks.logTime', 'Log time')}
                        </Link>
                      ) : null}
                      {/* Fix #6 (AC-FIX6-NAV-02/03): use SelectField (app's shared status
                          control, matching the TasksTab pattern) instead of a raw OS <select>.
                          Engineer may set own task status per the `taskStatus` policy. */}
                      <SelectField
                        hideLabel
                        label={`${t('myTasks.changeStatusOf', 'Change status of')} ${task.name}`}
                        value={task.status}
                        disabled={updateStatus.isPending}
                        onChange={(v) =>
                          updateStatus.mutate(
                            { id: task.id, projectId: task.project_id, status: v as TaskStatus },
                            {
                              onError: (err) => {
                                const { headline, detail } = classifyMutationError(err);
                                toast(headline, detail, 'warning');
                              },
                            },
                          )
                        }
                        options={TASK_STATUS_OPTIONS.map((s) => ({ value: s, label: statusLabels[s] }))}
                        className="w-full min-w-[120px] sm:w-auto max-sm:[&_button]:min-h-11"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
      <TaskCommentsDrawer task={commentsTask} onClose={() => setCommentsTask(null)} />
    </div>
  );
};

export default MyTasks;

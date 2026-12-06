/**
 * Task list columns (XG03-005 / T-44) — the list view's column definitions, isolated from
 * TasksTab's navigation and mutation orchestration. TasksTab stays the owner of permissions
 * and mutation callbacks and hands them in through {@link TaskColumnDeps}; the columns render
 * whatever the current role allows (ADR-0016: FE is the clarity projection, RLS is the authority).
 * Every cell is drawn from library parts (shadcn Avatar and Button, the ReUI Badge); the grouped
 * grid (MilestoneGroupedList) turns these specs into ReUI data-grid columns.
 */
import React, { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ChevronRightIcon } from 'lucide-react';
import { Avatar, AvatarFallback } from '@/src/components/shadcn/avatar';
import { Button } from '@/src/components/shadcn/button';
import { Badge } from '@/src/components/reui/badge';
import { RollupDates, RollupProgress } from './TaskRollupCells';
import type { TaskRollup } from '@/src/lib/tasks/taskTree';
import type { PendingPushState } from '@/src/lib/adapterSeam/pendingPush';
import { IDLE_PENDING_PUSH } from '@/src/lib/adapterSeam/pendingPush';
import type { TaskWithRefs, TaskStatus } from '@/src/lib/db/tasks';
import { formatDay } from '@/src/lib/format';
import { STATUSES, daysLate } from './taskViewModel';
import { TaskStatusCell } from './TaskStatusCell';
import { SourceIssueLink } from '@/src/components/tasks/SourceIssueLink';

/** One step of indent per subtask level (a multiple of the 4px spacing unit). */
const SUBTASK_INDENT_PX = 20;
const PRIORITY_ORDER = ['Urgent', 'High', 'Normal', 'Low'];
const PRIORITY_TONE: Record<string, string> = {
  Urgent: 'border-destructive/15 bg-status-danger-surface text-destructive-text',
  High: 'border-warning/20 bg-status-warning-surface text-warning-foreground',
  Normal: 'border-violet/15 bg-status-violet-surface text-status-violet-text',
  Low: 'border-border bg-status-neutral-surface text-muted-foreground',
};

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

/** One column of the task list: its key, header, cell and sort value (the list block's column contract). */
export interface TaskColumn {
  key: string;
  header: string;
  label: string;
  cell: (task: TaskWithRefs) => React.ReactNode;
  kind?: 'primary';
  sortKey?: string;
  sortValue?: (task: TaskWithRefs) => string | number | null | undefined;
  /** Preferred width in px; the primary column fills what is left. */
  size?: number;
  /** Hidden on a phone, where the row keeps the name, the status and its actions. */
  phoneHidden?: boolean;
}

/** What the columns need from the workspace: today's org day, the tasks' source issues (JOB-F17),
 *  and the permission/write seam (all decided in TasksTab, never re-derived here). */
export interface TaskColumnDeps {
  today: string;
  highlightedTaskId: string | null;
  /** JOB-F17: the issue each task was made from (one page read), for the link back inside the task's anchor. */
  sourceIssues: ReadonlyMap<string, string>;
  /** The row's open action (the drawer); the name cell draws its own open control for the keyboard. */
  onOpenTask: (task: TaskWithRefs) => void;
  canSetStatus: (task: TaskWithRefs) => boolean;
  statusBusy: boolean;
  onStatusChange: (task: TaskWithRefs, status: TaskStatus) => void;
  pendingPushByTask: Record<string, PendingPushState>;
}

/** The outline the grouped list hands the columns (#2807): depth, which rows are parents, and their roll-up. */
export interface TaskTreeView {
  depths: Map<string, number>;
  /** Roll-up of every task with a live child (buildRollups over the whole project). */
  rollups: Map<string, TaskRollup>;
  collapsed: ReadonlySet<string>;
  onToggle: (taskId: string) => void;
}

function buildTaskColumns(t: TFunction, deps: TaskColumnDeps, tree: TaskTreeView): TaskColumn[] {
  const { today, highlightedTaskId, sourceIssues, onOpenTask, canSetStatus, statusBusy, onStatusChange, pendingPushByTask } = deps;
  const { depths, rollups, collapsed, onToggle } = tree;
  return [
    {
      key: 'name',
      header: t('projectDetail.tasks.column.task', 'Task'),
      label: t('projectDetail.tasks.column.task', 'Task'),
      kind: 'primary',
      sortKey: 'name',
      sortValue: (task) => task.name.toLocaleLowerCase(),
      cell: (task) => {
        const depth = depths.get(task.id) ?? 0;
        const rollup = rollups.get(task.id);
        const open = !collapsed.has(task.id);
        const sourceIssueId = sourceIssues.get(task.id);
        return <span className="flex min-w-0 items-center gap-1.5" style={depth > 0 ? { paddingInlineStart: depth * SUBTASK_INDENT_PX } : undefined}>
          {/* The fold toggle sits before the open-task button, never inside it (nested-interactive). */}
          {rollup ? <Button
            variant="ghost"
            size="icon-xs"
            aria-expanded={open}
            aria-label={open
              ? t('projectDetail.tasks.tree.collapse', 'Hide subtasks of {{name}}', { name: task.name })
              : t('projectDetail.tasks.tree.expand', 'Show subtasks of {{name}}', { name: task.name })}
            onClick={(e) => { e.stopPropagation(); onToggle(task.id); }}
            className="-ms-1 text-muted-foreground"
          >
            <ChevronRightIcon className={open ? 'rotate-90 transition-transform' : 'transition-transform'} />
          </Button> : (rollups.size > 0 || depth > 0) && <span aria-hidden className="-ms-1 size-6 shrink-0" />}
          {/* AC-JR-T25: the anchor My Tasks deep-links to; JOB-F17's issue link sits inside it. */}
          <span
            id={`task-${task.id}`}
            className={`flex min-w-0 items-center gap-2${highlightedTaskId === task.id ? ' rounded ring-2 ring-ring' : ''}`}
          >
            <button
              type="button"
              aria-label={t('projectDetail.tasks.openTask', 'Open task {{name}}', { name: task.name })}
              title={task.name}
              onClick={(e) => { e.stopPropagation(); onOpenTask(task); }}
              className={`min-w-0 truncate rounded-sm text-left max-md:line-clamp-2 max-md:whitespace-normal outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${task.status === 'Done' && !rollup ? 'text-muted-foreground line-through' : depth > 0 ? '' : 'font-medium'}`}
            >
              {depth > 0 && <span className="sr-only">{`${t('projectDetail.tasks.subtaskLevel', 'Subtask, level')} ${depth}. `}</span>}
              {task.name}
            </button>
            {sourceIssueId && <span onClick={(e) => e.stopPropagation()} className="shrink-0">
              <SourceIssueLink incidentId={sourceIssueId} className="text-xs text-primary-text underline-offset-2 hover:underline" />
            </span>}
          </span>
        </span>;
      },
    },
    {
      key: 'status',
      header: t('projectDetail.tasks.column.status', 'Status'),
      label: t('projectDetail.tasks.column.status', 'Status'),
      sortKey: 'status',
      sortValue: (task) => STATUSES.indexOf(task.status),
      size: 150,
      cell: (task) => rollups.has(task.id) ? <RollupProgress rollup={rollups.get(task.id)!} /> : (
        <TaskStatusCell
          task={task}
          editable={canSetStatus(task)}
          disabled={statusBusy}
          onChange={onStatusChange}
          pendingPush={pendingPushByTask[task.id] ?? IDLE_PENDING_PUSH}
        />
      ),
    },
    {
      key: 'assignee',
      header: t('projectDetail.tasks.column.assignee', 'Assignee'),
      label: t('projectDetail.tasks.column.assignee', 'Assignee'),
      sortKey: 'assignee',
      sortValue: (task) => task.assignee?.full_name?.toLocaleLowerCase() ?? null,
      size: 180,
      phoneHidden: true,
      cell: (task) => {
        if (!task.assignee) return <span className="text-muted-foreground">{t('projectDetail.tasks.unassigned', 'Unassigned')}</span>;
        return <span className="flex min-w-0 items-center gap-2" title={task.assignee.full_name}>
          <Avatar size="sm" className="size-5"><AvatarFallback className="text-[9px]">{initials(task.assignee.full_name)}</AvatarFallback></Avatar>
          <span className="truncate">{task.assignee.full_name}</span>
        </span>;
      },
    },
    {
      key: 'priority',
      header: t('projectDetail.tasks.column.priority', 'Priority'),
      label: t('projectDetail.tasks.column.priority', 'Priority'),
      sortKey: 'priority',
      sortValue: (task) => (task.priority ? PRIORITY_ORDER.indexOf(task.priority) : null),
      size: 100,
      phoneHidden: true,
      cell: (task) => task.priority
        ? <Badge title={t('projectDetail.tasks.prioritySource', 'Source: task priority field')} className={`font-normal ${PRIORITY_TONE[task.priority] ?? ''}`}>{task.priority}</Badge>
        : null,
    },
    {
      key: 'due',
      header: t('projectDetail.tasks.column.due', 'Due'),
      label: t('projectDetail.tasks.column.due', 'Due'),
      sortKey: 'due',
      sortValue: (task) => task.end_date,
      size: 200,
      phoneHidden: true,
      cell: (task) => {
        if (rollups.has(task.id)) return <RollupDates rollup={rollups.get(task.id)!} />;
        if (!task.end_date) return <span className="text-muted-foreground">—</span>;
        const late = task.status !== 'Done' && task.end_date < today;
        const days = late ? daysLate(task.end_date, today) : 0;
        return <span
          title={t('projectDetail.tasks.dueTooltip', 'Due date from the task record. Late days compare the due date with today in the organization timezone.')}
          className={`tabular-nums ${late ? 'text-destructive-text' : 'text-muted-foreground'}`}
        >
          {formatDay(task.end_date)}
          {late && <span> · {days} {days === 1 ? t('projectDetail.tasks.dayLate', 'day overdue') : t('projectDetail.tasks.daysLate', 'days overdue')}</span>}
        </span>;
      },
    },
  ];
}

/**
 * The workspace's column factory. Binds the `project` namespace here and hands TasksTab a
 * stable-shaped `buildColumns(tree)` factory. The factory's identity follows `deps` — TasksTab
 * memoises that object (#2104), so an unrelated re-render does not rebuild the columns and the
 * memoised grid keeps bailing out.
 */
export function useProjectTaskColumns(
  deps: TaskColumnDeps,
): (tree: TaskTreeView) => TaskColumn[] {
  const { t } = useTranslation('project');
  return useCallback((tree) => buildTaskColumns(t, deps, tree), [t, deps]);
}

/**
 * Task board view (XG03-005 / T-44) — the status-column kanban, extracted from TasksTab.
 * Dragging a card to another column (pointer and touch, DND #1637) and the card menu's "Move to"
 * items (the keyboard path) are two ways to ask for the SAME write, gated by the same permission. TasksTab owns the permission decision (`canSetStatus`) and
 * the mutation callback (`onStatusChange`); this module owns only board presentation and the
 * optimistic-move choreography around that single write.
 */
import React, { useMemo } from 'react';
import { statusLabel } from '@/src/lib/status/statusMap';
import { cn } from '@/src/components/shadcn/cn';
import { Avatar } from '@/src/components/blocks/Avatar';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Kanban, KanbanCardSurface, KanbanColumn } from '@/src/components/blocks/Kanban';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { HelpPopover } from '@/src/components/blocks/HelpPopover';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/src/components/shadcn/dropdown-menu';
import { TaskPushBadge } from '@/src/components/tasks/TaskPushBadge';
import { BoardDnd, DraggableCard, DroppableColumn } from '@/src/components/kanban/BoardDnd';
import { useOptimisticMoves } from '@/src/components/kanban/useOptimisticMoves';
import type { PendingPushState } from '@/src/lib/adapterSeam/pendingPush';
import { IDLE_PENDING_PUSH } from '@/src/lib/adapterSeam/pendingPush';
import type { ProjectTabTask, TaskStatus } from '@/src/lib/db/tasks';
import { formatDay } from '@/src/lib/format';
import { BOARD_STATUSES, daysLate, isOverdue } from './taskViewModel';

import { MenuReason } from '@/src/components/templates/table/MenuReason';
import { type RowMenuItem } from '@/src/components/templates/table';
// ── Card menu (Base UI Menu: focus, arrow keys, Escape, positioning come from the library) ──

/** The card's press (#2130). Its menu opens on press, so a press there must not move the card under it. */
const CARD_PRESS = 'transition-transform not-has-[[aria-haspopup]:active]:active:scale-[0.98] motion-reduce:not-has-[[aria-haspopup]:active]:active:scale-100';

const TaskCardMenu: React.FC<{ items: RowMenuItem[]; reason?: string }> = ({ items, reason }) => {
  const { t } = useTranslation('project');
  const reasonId = React.useId();
  // The popup is portaled but React events still bubble to the card: a menu click must not open the task.
  return <span className="shrink-0" onClick={(event) => event.stopPropagation()}>
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={t('table.rowActions', 'Row actions')} className="touch-target grid size-8 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
        <span aria-hidden="true" className="text-base leading-none">⋯</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-describedby={reason ? reasonId : undefined} className="w-auto min-w-[160px]">
        {items.map((item) => <DropdownMenuItem key={item.label} disabled={item.disabled} variant={item.danger ? 'destructive' : 'default'} onClick={item.onClick}>{item.label}</DropdownMenuItem>)}
        {reason && <MenuReason id={reasonId}>{reason}</MenuReason>}
      </DropdownMenuContent>
    </DropdownMenu>
  </span>;
};

interface TaskBoardProps {
  tasks: ProjectTabTask[];
  canSetStatus: (t: ProjectTabTask) => boolean;
  onStatusChange: (t: ProjectTabTask, status: TaskStatus) => Promise<boolean>;
  onActivate: (t: ProjectTabTask) => void;
  rowMenu: (task: ProjectTabTask) => RowMenuItem[];
  rowMenuReason?: (task: ProjectTabTask) => string | undefined;
  today: string;
  statusBusy: boolean;
  externallyOwned: boolean;
  /** The card whose new position is being saved. */
  reorderingId?: string | null;
  /** The card whose new position was refused. */
  failedId?: string | null;
  /** #3707: drop a card between two cards of its own column. Absent when the person may not reorder, and while a new position is saved. */
  onReorder?: (id: string, anchorId: string, edge: 'before' | 'after') => void;
  pendingPushByTask: Record<string, PendingPushState>;
  orgId: string | undefined;
  projectId: string;
}

/**
 * Status-column board. The column is the status, so a card shows no status control: it is
 * dragged to a column (pointer and touch, DND #1637) or moved with the menu's "Move to" items
 * (the keyboard and screen-reader path), both the same write gated by the same `canSetStatus`
 * (managers: any; Engineer: own task only).
 */
const TaskBoard: React.FC<TaskBoardProps> = ({
  tasks,
  canSetStatus,
  onStatusChange,
  onActivate,
  rowMenu,
  rowMenuReason,
  today,
  statusBusy,
  externallyOwned,
  onReorder,
  reorderingId = null,
  failedId = null,
  pendingPushByTask,
  orgId,
  projectId,
}) => {
  const { t } = useTranslation('project');
  const { t: tStatus } = useTranslation('status');
  const qc = useQueryClient();
  const moves = useOptimisticMoves();
  const byId = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const byStatus = (s: TaskStatus) => tasks.filter((task) => moves.columnOf(task.id, task.status) === s);
  // Same write, toasts and external routing as the select. The card is held in the target column
  // while it saves and released once the tasks query has refetched, or at once on a failed write.
  const dropTask = async (id: string, to: TaskStatus) => {
    const task = byId.get(id);
    if (!task || !canSetStatus(task) || to === task.status) return;
    moves.hold(id, to);
    moves.save(id);
    let ok = false;
    try {
      ok = await onStatusChange(task, to);
      if (ok) await qc.invalidateQueries({ queryKey: ['tasks', orgId, projectId] }, { cancelRefetch: false });
    } finally {
      if (ok) await moves.releaseAfterRender(id);
      else moves.release(id);
    }
  };
  const cardMenu = (task: ProjectTabTask): RowMenuItem[] => [
    ...(canSetStatus(task) ? BOARD_STATUSES.filter((to) => to !== task.status).map((to) => ({
      label: t('projectDetail.tasks.moveTo', 'Move to {{status}}', { status: to }),
      disabled: statusBusy,
      onClick: () => void dropTask(task.id, to),
    })) : []),
    ...rowMenu(task),
  ];
  // Every due date has the same help: the keyboard reads it on the first card and is not stopped again.
  const firstDueId = BOARD_STATUSES.flatMap(byStatus).find((task) => task.end_date)?.id;
  return (
    <BoardDnd
      canDrop={(id, col) => { const task = byId.get(id); return !!task && canSetStatus(task) && col !== task.status; }}
      isHome={(id, col) => byId.get(id)?.status === col}
      onMove={(id, col) => void dropTask(id, col as TaskStatus)}
      onReorder={onReorder}
      cardLabel={(id) => byId.get(id)?.name ?? ''}
      columnLabel={(id) => id}
      renderOverlay={(id) => (
        // The card being held, at its own width (dnd-kit sizes the overlay to the source card).
        <KanbanCardSurface overlay>
          <span className="block whitespace-normal break-words text-sm font-semibold leading-snug">{byId.get(id)?.name}</span>
          {byId.get(id)?.assignee && <span className="mt-2 flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
            <Avatar name={byId.get(id)!.assignee!.full_name} size="xs" decorative fallback="" />
            <span className="truncate">{byId.get(id)!.assignee!.full_name}</span>
          </span>}
        </KanbanCardSurface>
      )}
    >
    <Kanban className="gap-3">
      {BOARD_STATUSES.map((s) => {
        const col = byStatus(s);
        return (
          <DroppableColumn key={s} id={s} testId={`task-col-${s}`} className="flex min-w-0 flex-col">
            {(dropState) => (
          <KanbanColumn
            title={statusLabel('task', s, tStatus)}
            presentation="flat"
            dropState={dropState}
            count={col.length}
            emptyMessage={t('projectDetail.tasks.board.noTasks', 'No tasks')}
            totals={<HelpPopover subject={s} ariaLabel={t('projectDetail.tasks.board.countHelp', 'Explain status count')}>{t('projectDetail.tasks.board.countTooltip', 'Count of current filtered project tasks in this status. Source: the current task list and filters.')}</HelpPopover>}
          >
            {col.map((task) => <DraggableCard key={task.id} id={task.id} place={s} disabled={!canSetStatus(task)} moveState={reorderingId === task.id ? 'saving' : moves.stateOf(task.id)}>
            <KanbanCardSurface onClick={() => onActivate(task)} className={cn(CARD_PRESS, failedId === task.id && 'border-destructive/40 bg-destructive/5')}>
              <div className="flex items-start justify-between gap-2">
                <button type="button" aria-label={t('projectDetail.tasks.openTask', 'Open task {{name}}', { name: task.name })} onClick={(event) => { event.stopPropagation(); onActivate(task); }} className="min-w-0 text-left text-sm font-semibold leading-snug hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <span className="block whitespace-normal break-words">{task.name}</span>
                </button>
                <div className="flex shrink-0 items-center gap-1">
                  {externallyOwned && <TaskPushBadge state={pendingPushByTask[task.id] ?? IDLE_PENDING_PUSH} />}
                  <TaskCardMenu items={cardMenu(task)} reason={rowMenuReason?.(task)} />
                </div>
              </div>
              <div className="mt-2 flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
                {task.assignee ? <>
                  <Avatar name={task.assignee.full_name} size="xs" decorative fallback="" />
                  <span className="truncate">{task.assignee.full_name}</span>
                </> : t('projectDetail.tasks.unassigned', 'Unassigned')}
                {task.end_date && <Tooltip content={t('projectDetail.tasks.dueTooltip', 'Due date from the task record. Late days compare the due date with today in the organization timezone.')}>
                  <span tabIndex={task.id === firstDueId ? 0 : undefined} className={`ml-auto shrink-0 tabular ${isOverdue(task, today) ? 'text-destructive-text' : ''}`}>
                    {isOverdue(task, today) ? t('projectDetail.tasks.daysOverdueCount', '{{count}}d overdue', { count: daysLate(task.end_date, today) }) : formatDay(task.end_date)}
                  </span>
                </Tooltip>}
              </div>
              {(reorderingId === task.id || moves.stateOf(task.id) === 'saving') && (
                <p className="mt-1 text-sm text-muted-foreground">{t('boardDrag:saving', 'Saving…')}</p>
              )}
            </KanbanCardSurface>
            </DraggableCard>)}
          </KanbanColumn>
            )}
          </DroppableColumn>
        );
      })}
    </Kanban>
    {/* Outside the cards: a saving card is aria-busy, which can hold back an announcement made inside it (#2087). */}
    <span role="status" className="sr-only">
      {tasks.some((task) => reorderingId === task.id || moves.stateOf(task.id) === 'saving') ? t('boardDrag:saving', 'Saving…') : ''}
    </span>
    </BoardDnd>
  );
};

export default TaskBoard;

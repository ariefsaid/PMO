/**
 * Task status cell (XG03-005 / T-44) — the task list's one editable status affordance. A quiet status
 * badge, or, for those who may set the status (managers: any; Engineer: own task only — the gating
 * decision arrives via the `editable` prop; TasksTab owns the permission and the write), a badge that
 * opens a native select of every status. The ADR-0056 pending-push badge rides alongside when the
 * write routes externally. Built from library parts: the ReUI Badge and the shadcn NativeSelect.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/src/components/reui/badge';
import { NativeSelect, NativeSelectOption } from '@/src/components/shadcn/native-select';
import { TaskPushBadge } from '@/src/components/tasks/TaskPushBadge';
import { statusLabel } from '@/src/lib/status/statusMap';
import type { PendingPushState } from '@/src/lib/adapterSeam/pendingPush';
import type { ProjectTabTask, TaskStatus } from '@/src/lib/db/tasks';
import { STATUSES } from './taskViewModel';

/** The dot beside each status word (the word always rides along: colour is never the only signal). */
const STATUS_DOT: Record<TaskStatus, string> = {
  'To Do': 'bg-status-open-text', 'In Progress': 'bg-warning', Blocked: 'bg-destructive', Done: 'bg-success',
};

/** The status as a small outlined badge with its dot. */
export const TaskStatusBadge: React.FC<{ status: TaskStatus }> = ({ status }) => {
  const { t } = useTranslation('status');
  return <Badge variant="outline" className="gap-1.5 font-normal">
    <span aria-hidden className={`size-1.5 rounded-full ${STATUS_DOT[status] ?? 'bg-muted-foreground'}`} />
    {statusLabel('task', status, t)}
  </Badge>;
};

interface TaskStatusCellProps {
  task: ProjectTabTask;
  editable: boolean;
  disabled: boolean;
  pendingPush: PendingPushState;
  onChange: (task: ProjectTabTask, status: TaskStatus) => void;
}

export const TaskStatusCell: React.FC<TaskStatusCellProps> = ({ task, editable, disabled, pendingPush, onChange }) => {
  const { t } = useTranslation('project');
  const { t: tStatus } = useTranslation('status');
  const [editing, setEditing] = useState(false);
  const selectRef = useRef<HTMLSelectElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const label = `${t('projectDetail.tasks.statusFor', 'Status for')} ${task.name}`;

  useEffect(() => {
    if (editing) selectRef.current?.focus();
  }, [editing]);

  // #2084: a change or Esc removes the focused select, and the save then disables the button; a browser drops focus
  // to the page both times. Give it back to the button, unless the person has moved to another control.
  const returnFocus = useRef(false);
  useLayoutEffect(() => {
    const button = buttonRef.current;
    if (editing || !button) return;
    const active = document.activeElement;
    if (disabled) {
      if (active === button) returnFocus.current = true;
      return;
    }
    if (!returnFocus.current) return;
    returnFocus.current = false;
    if (!active || active === document.body) button.focus();
  }, [editing, disabled]);

  const status = !editable ? <TaskStatusBadge status={task.status} /> : editing ? (
    <NativeSelect
      ref={selectRef}
      size="sm"
      aria-label={label}
      value={task.status}
      disabled={disabled}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => {
        returnFocus.current = true;
        setEditing(false);
        onChange(task, event.target.value as TaskStatus);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          returnFocus.current = true;
          setEditing(false);
        }
      }}
      onBlur={() => setEditing(false)}
      className="min-w-28 max-md:[&_select]:h-11!"
    >
      {STATUSES.map((s) => <NativeSelectOption key={s} value={s}>{statusLabel('task', s, tStatus)}</NativeSelectOption>)}
    </NativeSelect>
  ) : (
    <button
      ref={buttonRef}
      type="button"
      aria-label={`${label}: ${statusLabel('task', task.status, tStatus)}`}
      disabled={disabled}
      onClick={(event) => { event.stopPropagation(); setEditing(true); }}
      className="inline-flex items-center rounded-sm outline-none max-md:min-h-11 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <TaskStatusBadge status={task.status} />
    </button>
  );

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {status}
      <TaskPushBadge state={pendingPush} />
    </div>
  );
};

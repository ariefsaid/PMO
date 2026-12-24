/**
 * The calendar's detail drawer: the facts of one task or phase and, for a task the viewer may edit,
 * the date move that touch and keyboard users have in place of dragging. The save goes through the
 * host's own `onMoveTask`, the same path a drag takes. Everything it says comes from items already loaded.
 */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Drawer } from '@/src/components/templates/Drawer';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { DateField } from '@/src/components/blocks/fields';
import { formatDay } from '@/src/lib/format';
import {
  dueDateMove,
  otherTasksInWeek,
  type WorkItem,
  type WorkTask,
} from '@/src/lib/calendar/workCalendar';
import type { TaskPatch } from '@/src/lib/db/tasks';

export interface WorkItemDrawerProps {
  item: WorkItem | null;
  /** The task as the calendar now shows it (a moved task shows its new date). */
  task?: WorkTask;
  canMove: boolean;
  /** Every task already loaded, for the workload line. */
  tasks: readonly WorkTask[];
  /** The `[from, to)` window those tasks were read for. The workload line needs its week inside it. */
  loaded: { from: string; to: string } | null;
  weekStartsOn: 0 | 1;
  saving: boolean;
  onClose: () => void;
  onOpen: (item: WorkItem) => void;
  onMove: (task: WorkTask, patch: Pick<TaskPatch, 'start_date' | 'end_date'>) => void;
}

const Facts: React.FC<{ rows: { label: string; value: React.ReactNode }[] }> = ({ rows }) => (
  <dl className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-y-3 text-control">
    {rows.map((row) => (
      <React.Fragment key={row.label}>
        <dt className="text-muted-foreground">{row.label}</dt>
        <dd className="m-0 font-medium wrap-anywhere">{row.value}</dd>
      </React.Fragment>
    ))}
  </dl>
);

export const WorkItemDrawer: React.FC<WorkItemDrawerProps> = ({ item, task, canMove, tasks, loaded, weekStartsOn, saving, onClose, onOpen, onMove }) => {
  const { t } = useTranslation('calendar');
  // The date being typed, for the task it was typed on. Opening another task starts from its own due date.
  const [edit, setEdit] = useState<{ id: string; value: string } | null>(null);
  const isTask = item?.kind === 'task' && task;
  const draft = isTask ? (edit && edit.id === task.id ? edit.value : task.end_date) : '';
  const move = isTask ? dueDateMove(task, draft) : null;
  const beforeStart = Boolean(isTask && draft && task.start_date && draft < task.start_date);
  const others = isTask && move ? otherTasksInWeek(task, draft, tasks, loaded, weekStartsOn) : null;
  const who = isTask ? task.assignee_name ?? '' : '';
  const close = () => { setEdit(null); onClose(); };
  const late = item?.lateDays != null ? t('item.late', { count: item.lateDays }) : null;
  const kind = item?.kind === 'milestone' ? t('drawer.phase') : t('drawer.task');
  const header = item && (
    <div className="min-w-0 flex-1 space-y-2">
      <p className="text-control text-muted-foreground">{[kind, item.projectName].filter(Boolean).join(' · ')}</p>
      <h2 className="text-section font-semibold wrap-anywhere">{item.name}</h2>
      <div className="flex flex-wrap items-center gap-2">
        {isTask && <StatusPill record="task" state={task.status} />}
        {late && <StatusPill variant="overdue">{late}</StatusPill>}
      </div>
    </div>
  );
  const facts = isTask ? [
    { label: t('drawer.due'), value: formatDay(task.end_date) },
    ...(task.start_date ? [{ label: t('drawer.start'), value: formatDay(task.start_date) }] : []),
    ...(task.assignee_name ? [{ label: t('drawer.assignee'), value: task.assignee_name }] : []),
    ...(item?.phaseName ? [{ label: t('drawer.phase'), value: item.phaseName }] : []),
  ] : item ? [{ label: t('drawer.due'), value: formatDay(item.date) }] : [];
  return (
    <Drawer
      open={item !== null}
      sheetOnPhone
      onClose={close}
      loading={saving}
      title={item?.name ?? ''}
      headerContent={header ?? undefined}
      footer={item && (
        <>
          {item.projectId && (
            <Button variant="outline" className="max-sm:min-h-11" onClick={() => onOpen(item)}>
              {item.kind === 'milestone' ? t('drawer.openPhase') : t('drawer.openTask')}
            </Button>
          )}
          {isTask && canMove && (
            <Button
              className="max-sm:min-h-11"
              disabled={!move || saving}
              loading={saving}
              onClick={() => move && onMove(task, move.patch)}
            >
              {move ? t('drawer.moveButton', { date: formatDay(draft) }) : t('drawer.moveIdle')}
            </Button>
          )}
        </>
      )}
    >
      {item && (
        <div className="flex flex-col gap-4" data-testid="work-item-drawer">
          <Facts rows={facts} />
          {isTask && canMove && (
            <div className="flex flex-col gap-2 border-t border-border pt-4">
              <DateField
                label={t('drawer.moveTo')}
                value={draft}
                onChange={(value) => setEdit({ id: task.id, value })}
                fullWidth
                error={beforeStart ? t('drawer.startBefore', { date: formatDay(task.start_date) }) : undefined}
              />
              {move && (
                <div className="space-y-1 text-control text-muted-foreground" data-testid="work-drawer-move-note">
                  <p>
                    {t(move.days > 0 ? 'drawer.later' : 'drawer.earlier', { count: Math.abs(move.days) })}
                    {task.start_date && <>{' '}{t('drawer.startKept', { date: formatDay(task.start_date) })}</>}
                  </p>
                  {others && others.length > 0 && who && (
                    <div data-testid="work-drawer-workload">
                      <p>
                        {t('drawer.workload', {
                          count: others.length,
                          who,
                          list: others.length === 1 ? `${others[0].name}, ${formatDay(others[0].end_date)}` : '',
                        })}
                      </p>
                      {others.length > 1 && (
                        <ul className="list-inside list-disc">
                          {others.map((other) => <li key={other.id}>{`${other.name}, ${formatDay(other.end_date)}`}</li>)}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {isTask && !canMove && (
            <p className="border-t border-border pt-4 text-control text-muted-foreground" data-testid="work-drawer-read-only">{t('drawer.cannotMove')}</p>
          )}
        </div>
      )}
    </Drawer>
  );
};

import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import type { MyHomeTask } from '@/src/lib/repositories/myHome';
import { formatDay, formatDaysOverdue, type AgeTranslate } from '@/src/lib/format';
import { statusLabel } from '@/src/lib/status/statusMap';
import { MySection } from './MySection';

/** My tasks: assigned to the person, any project. A light account may only change the status (database-enforced). */
export const MyTasks: React.FC<{ today?: string; tasks: MyHomeTask[]; busyId: string | null; onSetStatus: (id: string, status: 'In Progress' | 'Done') => void }> = ({ today, tasks, busyId, onSetStatus }) => {
  const { t } = useTranslation(['myHome', 'status']);
  const dueText = (end: string): string => {
    if (today && end === today) return t('myHome:tasks.dueToday', 'Due today');
    if (today && end < today) return formatDaysOverdue(end, t as unknown as AgeTranslate, new Date(`${today}T12:00:00Z`)) ?? formatDay(end);
    return formatDay(end);
  };
  const open = tasks.filter((x) => x.status !== 'Done');
  return (
    <MySection id="my-tasks" title={t('myHome:tasks.title', 'My tasks')}>
      {open.length === 0 ? <p className="text-control text-muted-foreground">{t('myHome:tasks.empty', 'No tasks assigned to you')}</p> : (
        <ul className="space-y-2">
          {open.map((task) => (
            <li key={task.id} className="rounded-card border border-border bg-card p-4">
              <p className="text-control font-semibold">{task.name}</p>
              <p className="text-control text-muted-foreground">{task.project_name} · {statusLabel('task', task.status, t)}{task.end_date ? ` · ${dueText(task.end_date)}` : ''}</p>
              <div className="mt-2 flex gap-2">
                {task.status === 'To Do' && (
                  <Button variant="outline" className="min-h-11" disabled={busyId === task.id} onClick={() => onSetStatus(task.id, 'In Progress')}>
                    {t('myHome:tasks.start', 'Start')}
                  </Button>
                )}
                <Button variant="outline" className="min-h-11" disabled={busyId === task.id} onClick={() => onSetStatus(task.id, 'Done')}>
                  {t('myHome:tasks.done', 'Mark done')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </MySection>
  );
};

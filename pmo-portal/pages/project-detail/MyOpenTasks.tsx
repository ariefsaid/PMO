import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { ListState } from '@/src/components/blocks/ListState';
import { useTasks } from '@/src/hooks/useTasks';
import { useAuth } from '@/src/auth/useAuth';
import { useOrgToday } from '@/src/hooks/useOrgToday';

/** The signed-in person's open tasks on this project — the engineer's overview lead. */
export const MyOpenTasks: React.FC<{ projectId: string }> = ({ projectId }) => {
  const { t } = useTranslation('project');
  const { currentUser } = useAuth();
  // #2088: "overdue" is decided against the organization's day, never the UTC day.
  const today = useOrgToday();
  const tasks = useTasks(projectId);
  const title = t('projectDetail.myTasks.title', 'My open tasks');
  if (tasks.isPending) return <RecordSection headingId="pd-my-tasks" title={title} subline={t('recordFrame.tasks', 'Tasks assigned to you on this project.')}><ListState variant="loading" shape="table" rows={3} /></RecordSection>;
  if (tasks.isError) return <RecordSection headingId="pd-my-tasks" title={title} subline={t('recordFrame.tasks', 'Tasks assigned to you on this project.')}><ListState variant="error" title={t('projectDetail.myTasks.error', 'Your tasks could not be loaded.')} onRetry={() => void tasks.refetch()} /></RecordSection>;
  const mine = (tasks.data ?? [])
    .filter((task) => task.assignee_id === currentUser?.id && task.status !== 'Done' && !task.archived_at)
    .sort((a, b) => (a.end_date ?? '9999').localeCompare(b.end_date ?? '9999'));
  const overdue = mine.filter((task) => task.end_date && task.end_date < today).length;
  const tasksHref = `/projects/${encodeURIComponent(projectId)}/tasks?scope=mine&status=open`;
  return (
    <RecordSection headingId="pd-my-tasks" title={title} subline={t('recordFrame.tasks', 'Tasks assigned to you on this project.')} className="min-w-0" actions={<>
        <Tooltip content={t('projectDetail.myTasks.countTooltip', 'Open tasks assigned to you on this project.')}>
          <Link to={tasksHref} className="font-normal text-primary-text hover:underline">
            {t('projectDetail.myTasks.openCount', '{{count}} open tasks', { count: mine.length })}
          </Link>
        </Tooltip>
        {overdue > 0 && <Tooltip content={t('projectDetail.myTasks.overdueTooltip', 'Open tasks assigned to you with a due date before today.')}>
          <span tabIndex={0} className="font-medium text-destructive-text">{t('projectDetail.myTasks.overdueCount', '{{count}} overdue', { count: overdue })}</span>
        </Tooltip>}
        <Link to={`/projects/${encodeURIComponent(projectId)}/tasks`} className="touch-target inline-flex items-center text-sm font-semibold text-primary-text hover:underline">
          {t('projectDetail.myTasks.all', 'All tasks')}
        </Link>
      </>}>
      {mine.length === 0 ? (
        <p data-empty="" className="text-sm text-muted-foreground">{t('projectDetail.myTasks.empty', 'Nothing assigned to you here.')}</p>
      ) : null}
    </RecordSection>
  );
};

import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  Button,
  Icon,
  RecordHeader,
  StatusPill,
  type PageStat,
  type RecordMenuItem,
} from '@/src/components/ui';
import type { BreadcrumbPart } from '@/src/components/shell/Breadcrumb';
import type { PendingPushState } from '@/src/lib/adapterSeam/pendingPush';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import { formatDay } from '@/src/lib/format';
import { TaskPushBadge } from '@/src/components/tasks/TaskPushBadge';

export interface TaskDetailHeaderProps {
  task: TaskWithRefs;
  project?: { id: string; name: string; short_name?: string | null } | null;
  workOrder?: { id: string; wo_number: string | null; title: string } | null;
  meeting?: { id: string; title: string } | null;
  /** Passed for future #3279 record-shell swap without changing TaskDetail callers. */
  trail?: BreadcrumbPart[];
  externallyOwned: boolean;
  pendingPush: PendingPushState;
  canEdit: boolean;
  canArchive: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

/**
 * Isolated header composition for `/tasks/:id` (#3281) so swapping in the
 * #3279 record shell header is a single-component change.
 */
export const TaskDetailHeader: React.FC<TaskDetailHeaderProps> = ({
  task,
  project,
  workOrder,
  meeting,
  trail,
  externallyOwned,
  pendingPush,
  canEdit,
  canArchive,
  canDelete,
  onEdit,
  onArchive,
  onDelete,
}) => {
  void trail;
  const { t } = useTranslation('project');

  const menuItems: RecordMenuItem[] = [
    ...(canArchive
      ? [
          {
            key: 'archive',
            label: task.archived_at
              ? t('projectDetail.tasks.action.unarchive', 'Unarchive')
              : t('projectDetail.tasks.action.archive', 'Archive'),
            onSelect: onArchive,
          },
        ]
      : []),
    ...(canDelete
      ? [
          {
            key: 'delete',
            label: t('projectDetail.tasks.action.delete', 'Delete'),
            onSelect: onDelete,
            danger: true,
          },
        ]
      : []),
  ];

  const stats: PageStat[] = [
    {
      label: t('projectDetail.tasks.column.assignee', 'Assignee'),
      value: task.assignee?.full_name ?? t('projectDetail.tasks.unassigned', 'Unassigned'),
    },
    {
      label: t('projectDetail.tasks.column.due', 'Due'),
      value: task.end_date ? formatDay(task.end_date) : '—',
    },
    {
      label: t('projectDetail.tasks.form.priority', 'Priority'),
      value: task.priority ?? t('projectDetail.tasks.noPriority', 'No priority'),
      secondaryOnMobile: true,
    },
  ];

  const metaParts: React.ReactNode[] = [];
  if (project) {
    metaParts.push(
      <Link key="project" to={`/projects/${project.id}/tasks`} className="hover:underline">
        {project.short_name?.trim() || project.name}
      </Link>,
    );
  }
  if (workOrder) {
    metaParts.push(
      <Link key="wo" to={`/work-orders/${workOrder.id}/tasks`} className="hover:underline">
        {workOrder.wo_number ?? workOrder.title}
      </Link>,
    );
  }
  if (meeting) {
    metaParts.push(
      <Link key="meeting" to={`/meetings/${meeting.id}`} className="hover:underline">
        {meeting.title}
      </Link>,
    );
  }

  return (
    <RecordHeader
      panelInset
      actionsOnTitleRow
      statusBelowMetaOnMobile
      icon={<Icon name="tasks" aria-hidden />}
      name={task.name}
      status={<StatusPill record="task" state={task.status} />}
      meta={
        metaParts.length > 0 ? (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {metaParts}
          </span>
        ) : undefined
      }
      stats={stats}
      primaryAction={
        canEdit ? (
          <Button variant="primary" size="sm" onClick={onEdit}>
            <Icon name="pencil" aria-hidden className="size-3.5" />
            {t('projectDetail.tasks.action.edit', 'Edit')}
          </Button>
        ) : undefined
      }
      menuItems={menuItems.length > 0 ? menuItems : undefined}
      menuLabel={t('projectDetail.tasks.action.moreLabel', 'More actions')}
    >
      {externallyOwned && <TaskPushBadge state={pendingPush} />}
    </RecordHeader>
  );
};

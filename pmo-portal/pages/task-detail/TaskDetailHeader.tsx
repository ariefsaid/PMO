import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RecordHolderLine, type RecordHolderLineProps } from '@/src/components/templates/RecordHolderLine';
import { RecordHeader, type PageStat } from '@/src/components/templates/RecordHeader';
import type { RecordMenuItem } from '@/src/components/templates/RecordMenu';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import type { PendingPushState } from '@/src/lib/adapterSeam/pendingPush';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import { formatDay } from '@/src/lib/format';
import { RecordHistoryDrawer } from '@/src/components/history/RecordHistoryLink';
import { TaskPushBadge } from '@/src/components/tasks/TaskPushBadge';

export interface TaskDetailHeaderProps {
  task: TaskWithRefs;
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
  externallyOwned,
  pendingPush,
  canEdit,
  canArchive,
  canDelete,
  onEdit,
  onArchive,
  onDelete,
}) => {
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

  // Held line: the assignee holds a task until it is done.
  const assignee = task.assignee?.full_name;
  let holderProps: RecordHolderLineProps = {};
  if (task.status !== 'Done') {
    holderProps = assignee
      ? { holder: assignee, next: task.status === 'Blocked' ? t('projectDetail.tasks.holder.nextBlocked', 'clear the blocker.') : task.status === 'To Do' ? t('projectDetail.tasks.holder.nextStart', 'start the task.') : t('projectDetail.tasks.holder.nextFinish', 'finish the task.') }
      : { unavailable: t('projectDetail.tasks.holder.nobody', 'Nobody is assigned yet.'), next: t('projectDetail.tasks.holder.nextAssign', 'assign the task.') };
  }

  const [historyOpen, setHistoryOpen] = useState(false);
  return (
    <RecordHeader
      holder={<RecordHolderLine {...holderProps} onHistory={() => setHistoryOpen(true)} />}
      panelInset
      showAllStats
      dockPrimaryOnMobile
      actionsOnTitleRow
      statusNoShrinkOnMobile
      icon={<Icon name="tasks" aria-hidden />}
      name={task.name}
      status={<StatusPill record="task" state={task.status} />}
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
      {historyOpen && <RecordHistoryDrawer entityType="task" entityId={task.id} onClose={() => setHistoryOpen(false)} />}
    </RecordHeader>
  );
};

import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Drawer } from '@/src/components/templates/Drawer';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import type { ProjectTabTask } from '@/src/lib/db/tasks';
import type { PendingPushState } from '@/src/lib/adapterSeam/pendingPush';
import { useRowReturn } from '@/src/hooks/useRowReturn';
import { TaskRecordBody } from '@/src/components/tasks/TaskRecordBody';
import { ClientPickupPanel } from '../../task-detail/ClientPickupPanel';

import { MenuButton } from '@/src/components/templates/table';
interface TaskRecordDrawerProps {
  task: ProjectTabTask | null;
  allTasks: ProjectTabTask[];
  projectId?: string;
  canEdit: boolean;
  canArchive: boolean;
  canDelete: boolean;
  externallyOwned: boolean;
  pendingPush: PendingPushState;
  openEdit: (task: ProjectTabTask) => void;
  onArchive: (task: ProjectTabTask) => void;
  onDelete: (task: ProjectTabTask) => void;
  openTask: (task: ProjectTabTask) => void;
  onClose: () => void;
  nestedOpen: boolean;
  sourceIssueId?: string | null;
  /** #2531: proof-of-completion affordances; the panel supports both required and optional attachments. */
  /** #2587: clear the record link; present only when `can('link', 'task')` holds for this task. */
  onUnlink?: (task: ProjectTabTask) => Promise<void> | void;
  proof?: { canAttach: boolean; canSetStatus: boolean; onMarkDone: (task: ProjectTabTask) => Promise<void> | void };
}

/** Task record inspection drawer (#3281 shares body via TaskRecordBody and links Open full page to /tasks/:id). */
const TaskRecordDrawer: React.FC<TaskRecordDrawerProps> = ({
  task, allTasks, canEdit, canArchive, canDelete, externallyOwned, pendingPush,
  openEdit, onArchive, onDelete, openTask, onClose, nestedOpen, sourceIssueId, onUnlink, proof,
}) => {
  const { t } = useTranslation('project');
  const location = useLocation();
  const navigate = useNavigate();

  const returnPath = React.useMemo(() => {
    const params = new URLSearchParams(location.search);
    params.delete('open');
    const qs = params.toString();
    return `${location.pathname}${qs ? `?${qs}` : ''}`;
  }, [location.pathname, location.search]);

  // The address keeps the panel open, so Back from a record it links to shows it again: put the focus back on that link.
  const { panelRef, remember } = useRowReturn({ scope: 'task-panel', rowIds: task ? [task.id] : [], ready: Boolean(task) });
  const rememberRecord = (event: React.MouseEvent) => {
    const opener = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-return-open]')?.dataset.returnOpen : undefined;
    if (task && opener) remember(event, task.id, opener);
  };

  if (!task) return null;

  return <Drawer
    open
    width="lg"
    title={task.name}
    status={<StatusPill record="task" state={task.status} />}
    onClose={onClose}
    nestedOpen={nestedOpen}
    // The panel's own first focus must not take it from a link that already has it back.
    initialFocus={() => !panelRef.current?.contains(document.activeElement)}
    // Same header as every record drawer: main action · Open full page · ⋯ for the rare ones.
    headerActions={<>
      {canEdit && (
        <Button variant="primary" size="sm" onClick={() => openEdit(task)}>
          {t('projectDetail.tasks.action.edit', 'Edit')}
        </Button>
      )}
      <Link
        to={`/tasks/${task.id}`}
        state={{ returnPath }}
        className={buttonClasses('outline', 'sm')}
      >
        {t('projectDetail.tasks.openFullRecord', 'Open full page')}
      </Link>
      {(canArchive || canDelete) && <MenuButton
        ariaLabel={t('projectDetail.tasks.drawerMoreActions', 'More task actions')}
        items={[
          ...(canArchive ? [{ label: task.archived_at ? t('projectDetail.tasks.action.unarchive', 'Unarchive') : t('projectDetail.tasks.action.archive', 'Archive'), onClick: () => onArchive(task) }] : []),
          ...(canDelete ? [{ label: t('projectDetail.tasks.action.delete', 'Delete'), onClick: () => onDelete(task), danger: true }] : []),
        ]}
      />}
    </>}
  >
    {/* The links inside are the controls; this only notes which one opened a record. */}
    <div ref={panelRef as React.RefObject<HTMLDivElement | null>} data-return-row={task.id} onClick={rememberRecord}>
    <TaskRecordBody
      task={task}
      allTasks={allTasks}
      externallyOwned={externallyOwned}
      pendingPush={pendingPush}
      sourceIssueId={sourceIssueId}
      layout="drawer"
      afterDescription={task.work_order_id ? <ClientPickupPanel taskId={task.id} workOrderId={task.work_order_id} asRecordSection={false} /> : undefined}
      onOpenTask={(candidate, taskId) => {
        if (candidate) {
          openTask(candidate);
          return;
        }
        void navigate(`/tasks/${taskId}`, { state: { returnPath } });
      }}
      onUnlink={onUnlink}
      proof={proof}
    />
    </div>
  </Drawer>;
};

export default TaskRecordDrawer;

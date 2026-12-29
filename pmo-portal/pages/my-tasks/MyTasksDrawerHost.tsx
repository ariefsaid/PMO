import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Drawer } from '@/src/components/templates/Drawer';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { can as authCan } from '@/src/auth/policy';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { useTaskRouteState } from '@/src/hooks/useOwnershipCacheSync';
import { useMilestones } from '@/src/hooks/useMilestones';
import { useTaskGroups } from '@/src/hooks/useTaskGroups';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { saveDependencyEdges } from '@/src/lib/saveDependencyEdges';
import { useTask, useTaskMutations, useTasks } from '@/src/hooks/useTasks';
import type { MyTask } from '@/src/hooks/useMyTasks';
import type { ProjectTabTask, TaskWithRefs } from '@/src/lib/db/tasks';
import { recordLinkOf } from '@/src/lib/db/tasks';
import { classifyExternalError, IDLE_PENDING_PUSH } from '@/src/lib/adapterSeam/pendingPush';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { statusLabel } from '@/src/lib/status/statusMap';
import TaskFormModal from '@/pages/project-detail/tabs/TaskFormModal';
import TaskRecordDrawer from '@/pages/project-detail/tabs/TaskRecordDrawer';

export interface MyTasksDrawerHostProps {
  taskId: string;
  fallbackRow?: MyTask;
  sourceIssueId?: string | null;
  onSelectTask: (taskId: string) => void;
  onClose: () => void;
}

/**
 * Loads full task detail, permissions, and edit/delete modals for the MyTasks `?open=<id>`
 * drawer only when a task is open, leaving list-only renders free of extra reads (#3281).
 */
export const MyTasksDrawerHost: React.FC<MyTasksDrawerHostProps> = ({
  taskId,
  fallbackRow,
  sourceIssueId,
  onSelectTask,
  onClose,
}) => {
  const { t } = useTranslation('project');
  const { t: tTasks } = useTranslation('tasks');
  const { toast } = useToast();
  const { realRole } = useEffectiveRole();
  const { currentUser } = useAuth();
  const currentUserId = currentUser?.id;

  const taskQuery = useTask(taskId);
  const task = taskQuery.data ?? null;
  const projectId = task?.project_id ?? '';

  const projectTasksQuery = useTasks(projectId, { enabled: Boolean(projectId) });
  const { data: milestones } = useMilestones(projectId);
  const { data: taskGroups } = useTaskGroups(projectId);
  const workOrdersQuery = useProjectWorkOrders(projectId);
  const workOrders = workOrdersQuery.data;

  const route = useTaskRouteState(projectId);
  const routeKnown = route !== 'unknown';
  const externallyOwned = route === 'external';

  const {
    create,
    createTree,
    update,
    updateStatus,
    remove,
    archive,
    batch,
    addDependency,
    removeDependency,
    pendingPushByTask,
  } = useTaskMutations(projectId);

  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const classifyWriteError = (err: unknown) =>
    externallyOwned ? classifyExternalError(err) : classifyMutationError(err);

  if (taskQuery.isPending || taskQuery.isError || !task) {
    return (
      <Drawer
        open
        onClose={onClose}
        title={fallbackRow?.name ?? tTasks('detail.loadingTitle', 'Task')}
        status={fallbackRow ? <StatusPill record="task" state={fallbackRow.status} /> : undefined}
      >
        {taskQuery.isPending ? (
          <ListState variant="loading" shape="detail" rows={4} />
        ) : taskQuery.isError ? (
          <ListState
            variant="error"
            title={tTasks('detail.loadFailed', 'This task could not be loaded.')}
            onRetry={() => void taskQuery.refetch()}
          />
        ) : (
          <ListState
            variant="empty"
            icon="doc"
            title={tTasks('detail.notFoundTitle', 'Task not found')}
            sub={tTasks('detail.notFoundHint', 'This task does not exist or you do not have permission to view it.')}
          />
        )}
      </Drawer>
    );
  }

  const allTasks: TaskWithRefs[] = projectTasksQuery.data ?? [];
  const canEdit =
    routeKnown &&
    authCan('edit', 'task', {
      realRole,
      currentUserId,
      record: { created_by: task.created_by, assignee_id: task.assignee_id, externallyOwned },
    });
  const canArchive = routeKnown && authCan('archive', 'task', { realRole });
  const canDelete = routeKnown && authCan('delete', 'task', { realRole });
  const canStructure = routeKnown && authCan('create', 'task', { realRole }) && !externallyOwned;
  const canLinkWorkOrder = routeKnown && authCan('linkWorkOrder', 'task', { realRole }) && !externallyOwned;
  const canLinkTask =
    routeKnown &&
    authCan('link', 'task', {
      realRole,
      currentUserId,
      record: { created_by: task.created_by, assignee_id: task.assignee_id, externallyOwned },
    });
  const canSetStatus =
    routeKnown &&
    authCan('edit', 'taskStatus', { realRole, currentUserId, record: { assignee_id: task.assignee_id } });

  const pendingPush = externallyOwned
    ? (pendingPushByTask[task.id] ?? IDLE_PENDING_PUSH)
    : IDLE_PENDING_PUSH;

  const handleArchive = async (target: ProjectTabTask) => {
    if (!canArchive || externallyOwned) return;
    try {
      await archive.mutateAsync({ id: target.id, archived: target.archived_at == null });
      toast(
        target.archived_at == null
          ? t('projectDetail.tasks.toast.archived', 'Task archived')
          : t('projectDetail.tasks.toast.restored', 'Task restored'),
        target.name,
        'success',
      );
    } catch (err) {
      const { headline, detail } = classifyWriteError(err);
      toast(headline, detail, 'warning');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!canDelete) return;
    try {
      await remove.mutateAsync(task.id);
      toast(t('projectDetail.tasks.toast.deleted', 'Task deleted'), task.name, 'success');
      setConfirmDelete(false);
      onClose();
    } catch (err) {
      const { headline, detail } = classifyWriteError(err);
      toast(headline, detail, 'warning');
      setConfirmDelete(false);
    }
  };

  const handleUnlink = async (target: ProjectTabTask) => {
    if (!canLinkTask) return;
    try {
      await update.mutateAsync({
        id: target.id,
        patch: { procurement_id: null, expense_claim_id: null, material_request_id: null },
      });
    } catch (err) {
      const { headline, detail } = classifyWriteError(err);
      toast(headline, detail, 'warning');
    }
  };

  const handleMarkDone = async (target: ProjectTabTask) => {
    if (!canSetStatus || target.status === 'Done') return;
    try {
      await updateStatus.mutateAsync({ id: target.id, status: 'Done' });
      toast(
        t('projectDetail.tasks.toast.statusUpdated', 'Status updated'),
        t('projectDetail.tasks.toast.statusDetail', '{{task}} is now {{status}}', {
          task: target.name,
          status: statusLabel('task', 'Done', t),
        }),
        'success',
      );
    } catch (err) {
      const { headline, detail } = classifyWriteError(err);
      toast(headline, detail, 'warning');
    }
  };

  const activeTaskGroups = (taskGroups ?? []).filter((g) => g.archived_at == null);

  return (
    <>
      <TaskRecordDrawer
        task={task}
        allTasks={allTasks}
        projectId={projectId}
        canEdit={canEdit}
        canArchive={canArchive && !externallyOwned}
        canDelete={canDelete}
        externallyOwned={externallyOwned}
        pendingPush={pendingPush}
        sourceIssueId={sourceIssueId}
        openEdit={() => setEditing(true)}
        onArchive={(target) => void handleArchive(target)}
        onDelete={() => setConfirmDelete(true)}
        openTask={(target) => onSelectTask(target.id)}
        onClose={onClose}
        nestedOpen={editing || confirmDelete}
        onUnlink={recordLinkOf(task) && canLinkTask ? handleUnlink : undefined}
        proof={{
          canAttach: !externallyOwned && (canStructure || (!!currentUserId && task.assignee_id === currentUserId)),
          canSetStatus,
          onMarkDone: handleMarkDone,
        }}
      />

      {editing && canEdit && (
        <TaskFormModal
          key={task.id}
          task={task}
          projectId={projectId}
          allTasks={allTasks}
          milestones={milestones ?? []}
          taskGroups={activeTaskGroups}
          workOrders={workOrders ?? []}
          workOrdersStatus={
            workOrdersQuery.isError && !workOrders ? 'error' : workOrdersQuery.isLoading ? 'loading' : workOrdersQuery.isSuccess ? 'ready' : undefined
          }
          onRetryWorkOrders={() => void workOrdersQuery.refetch()}
          canStructure={canStructure}
          canLinkWorkOrder={canLinkWorkOrder}
          canMarkCheck={!externallyOwned}
          pendingPushState={pendingPush}
          onClose={() => setEditing(false)}
          onCreate={async (input, subtasks) => {
            if (subtasks.length) {
              const place = {
                project_id: projectId,
                milestone_id: input.milestone_id ?? null,
                task_group_id: canStructure ? input.task_group_id ?? null : null,
              };
              await createTree.mutateAsync([input, null, subtasks, place]);
            } else {
              await create.mutateAsync(input);
            }
          }}
          onUpdate={async (targetId, patch, deps, subtasks) => {
            await update.mutateAsync({ id: targetId, patch });
            if (subtasks.length) {
              const place = {
                project_id: projectId,
                milestone_id: task.milestone_id ?? null,
                task_group_id: canStructure ? (task as TaskWithRefs & { task_group_id?: string | null }).task_group_id ?? null : null,
              };
              await createTree.mutateAsync([null, task.id, subtasks, place]);
            }
            await saveDependencyEdges(batch, deps, (depId) => addDependency.mutateAsync({ taskId: targetId, dependsOnId: depId }), (depId) => removeDependency.mutateAsync({ taskId: targetId, dependsOnId: depId }));
            toast(
              t('projectDetail.tasks.toast.updated', 'Task updated'),
              patch.name ?? t('projectDetail.tasks.fallbackName', 'Task'),
              'success',
            );
            setEditing(false);
          }}
          onError={(err) => {
            const { headline, detail } = classifyWriteError(err);
            toast(headline, detail, 'warning');
          }}
        />
      )}

      <ConfirmDialog
        open={confirmDelete && canDelete}
        tone="destructive"
        title={`${t('projectDetail.tasks.action.delete', 'Delete')} ${task.name}?`}
        description={t(
          'projectDetail.tasks.deleteConfirm.body',
          "This permanently removes the task and any dependency links to it. This can't be undone.",
        )}
        confirmLabel={t('projectDetail.tasks.deleteConfirm.confirm', 'Delete task')}
        loading={remove.isPending}
        onConfirm={() => void handleDeleteConfirm()}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
};

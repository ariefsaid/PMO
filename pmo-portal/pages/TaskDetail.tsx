import React, { useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordShell, type RecordTrailPart } from '@/src/components/templates/RecordShell';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { can as authCan } from '@/src/auth/policy';
import { saveDependencyEdges } from '@/src/lib/saveDependencyEdges';
import { useRelatedTasks, useTask, useTaskMutations, useTasks } from '@/src/hooks/useTasks';
import { useProject } from '@/src/hooks/useProjects';
import { useWorkOrder } from '@/src/hooks/useWorkOrderRecord';
import { useMeeting } from '@/src/hooks/useMeetings';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useMilestones } from '@/src/hooks/useMilestones';
import { useTaskGroups } from '@/src/hooks/useTaskGroups';
import { useTaskSourceIssues } from '@/src/hooks/useTaskSourceIssues';
import { useTaskRouteState } from '@/src/hooks/useOwnershipCacheSync';
import { type TaskWithRefs } from '@/src/lib/db/tasks';
import { classifyExternalError, IDLE_PENDING_PUSH } from '@/src/lib/adapterSeam/pendingPush';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { statusLabel } from '@/src/lib/status/statusMap';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { TaskRecordBody } from '@/src/components/tasks/TaskRecordBody';
import TaskFormModal from '@/pages/project-detail/tabs/TaskFormModal';
import { ClientPickupPanel } from './task-detail/ClientPickupPanel';
import { TaskDetailHeader } from './task-detail/TaskDetailHeader';

interface ReturnState {
  returnPath?: string;
}

/**
 * Full-page view for one task (`/tasks/:id`, #3281). Uses the shared TaskRecordBody so fields,
 * links, proof, subtasks, comments, and history match TaskRecordDrawer with one source of truth.
 */
const TaskDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation('project');
  const { t: tTasks } = useTranslation('tasks');
  const { t: tCommon } = useTranslation('common');
  const { toast } = useToast();
  const { realRole } = useEffectiveRole();
  const { currentUser } = useAuth();
  const currentUserId = currentUser?.id;

  const taskQuery = useTask(id);
  const task = taskQuery.data ?? null;
  const projectId = task?.project_id ?? '';
  const workOrderId = task?.work_order_id ?? '';
  const meetingId = task?.meeting_id ?? '';

  const projectQuery = useProject(projectId || undefined);
  const workOrderQuery = useWorkOrder(workOrderId || undefined);
  const meetingQuery = useMeeting(projectId ? undefined : meetingId || undefined) /* names the meeting in the trail of a task without a project */;
  const sourceIssuesQuery = useTaskSourceIssues(id ? [id] : []);

  const route = useTaskRouteState(projectId);
  const routeKnown = route !== 'unknown';
  const externallyOwned = route === 'external';

  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Only the edit form lists these, so they are read when it opens (#3757).
  const relatedTasksQuery = useRelatedTasks(task);
  // #1574: a parent's schedule is counted over its whole branch, and the related read holds only direct subtasks.
  const hasSubtasks = (relatedTasksQuery.data ?? []).some((x) => x.parent_task_id === task?.id && x.archived_at == null);
  const projectTasksQuery = useTasks(projectId, { enabled: editing || hasSubtasks });
  const { data: milestones } = useMilestones(projectId, editing);
  const { data: taskGroups } = useTaskGroups(projectId, editing);
  const workOrdersQuery = useProjectWorkOrders(projectId, editing);
  const workOrders = workOrdersQuery.data;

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

  const returnPath = (location.state as ReturnState | null)?.returnPath;
  const fallbackBackPath = useMemo(() => {
    if (workOrderId) return `/work-orders/${workOrderId}/tasks`;
    if (projectId) return `/projects/${projectId}/tasks`;
    if (meetingId) return `/meetings/${meetingId}`;
    return '/my-tasks';
  }, [meetingId, projectId, workOrderId]);

  const backLabel = returnPath?.startsWith('/my-tasks')
    ? tCommon('nav.myTasks', 'My tasks')
    : tTasks('detail.backToTasks', 'tasks');

  const goBack = () => {
    if (returnPath) {
      void navigate(returnPath);
      return;
    }
    if (window.history.length > 1) {
      void navigate(-1);
      return;
    }
    void navigate(fallbackBackPath);
  };

  const classifyWriteError = (err: unknown) =>
    externallyOwned ? classifyExternalError(err) : classifyMutationError(err);

  // Trail from data (#3277 rule 9): Projects › project › SPK (when the task has one) › Tasks › task;
  // a meeting task without a project: Meetings › meeting › task; otherwise it lives on My tasks.
  const trail = useMemo<RecordTrailPart[]>(() => {
    const current: RecordTrailPart = { label: task?.name ?? '' };
    if (!task) return [current];
    if (projectId) {
      const parts: RecordTrailPart[] = [
        { label: tCommon('shell.nav.projects', 'Projects'), href: '/projects' },
      ];
      if (projectQuery.data) {
        parts.push({ label: projectDisplayName(projectQuery.data), href: `/projects/${projectId}` });
      }
      if (workOrderId) {
        const label = workOrderQuery.data
          ? workOrderQuery.data.wo_number ?? workOrderQuery.data.title
          : undefined;
        if (label) parts.push({ label, href: `/work-orders/${workOrderId}` });
        parts.push({ label: t('projectDetail.tabs.tasks', 'Tasks'), href: `/work-orders/${workOrderId}/tasks` });
      } else {
        parts.push({ label: t('projectDetail.tabs.tasks', 'Tasks'), href: `/projects/${projectId}/tasks` });
      }
      return [...parts, current];
    }
    if (meetingId) {
      const parts: RecordTrailPart[] = [
        { label: tCommon('shell.nav.meetings', 'Meetings'), href: '/meetings' },
      ];
      if (meetingQuery.data) {
        parts.push({ label: meetingQuery.data.title, href: `/meetings/${meetingId}` });
      }
      return [...parts, current];
    }
    return [{ label: tCommon('shell.nav.myTasks', 'My Tasks'), href: '/my-tasks' }, current];
  }, [meetingId, meetingQuery.data, projectId, projectQuery.data, t, tCommon, task, workOrderId, workOrderQuery.data]);

  if (taskQuery.isPending) {
    return (
      <>
        <BackBar label={backLabel} phoneOnly onBack={goBack} />
        <ListState variant="loading" shape="detail" rows={5} testId="task-detail-loading" />
      </>
    );
  }

  if (taskQuery.isError) {
    return (
      <>
        <BackBar label={backLabel} phoneOnly onBack={goBack} />
        <ListState
          variant="error"
          title={tTasks('detail.loadFailed', 'This task could not be loaded.')}
          titleAsPageHeading
          onRetry={() => void taskQuery.refetch()}
        />
      </>
    );
  }

  if (!task) {
    return (
      <>
        <BackBar label={backLabel} onBack={goBack} />
        <ListState
          variant="empty"
          icon="doc"
          titleAsPageHeading
          title={tTasks('detail.notFoundTitle', 'Task not found')}
          sub={tTasks('detail.notFoundHint', 'This task does not exist or you do not have permission to view it.')}
        />
      </>
    );
  }

  const relatedTasks: TaskWithRefs[] = relatedTasksQuery.data ?? [];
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
  const sourceIssueId = sourceIssuesQuery.data?.get(task.id) ?? null;

  const handleArchive = async () => {
    if (!canArchive || externallyOwned) return;
    try {
      await archive.mutateAsync({ id: task.id, archived: task.archived_at == null });
      toast(
        task.archived_at == null
          ? t('projectDetail.tasks.toast.archived', 'Task archived')
          : t('projectDetail.tasks.toast.restored', 'Task restored'),
        task.name,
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
      void navigate(returnPath ?? fallbackBackPath, { replace: true });
    } catch (err) {
      const { headline, detail } = classifyWriteError(err);
      toast(headline, detail, 'warning');
      setConfirmDelete(false);
    }
  };

  const handleUnlink = async () => {
    if (!canLinkTask) return;
    try {
      await update.mutateAsync({
        id: task.id,
        patch: { procurement_id: null, expense_claim_id: null, material_request_id: null },
      });
    } catch (err) {
      const { headline, detail } = classifyWriteError(err);
      toast(headline, detail, 'warning');
    }
  };

  const handleMarkDone = async () => {
    if (!canSetStatus || task.status === 'Done') return;
    try {
      await updateStatus.mutateAsync({ id: task.id, status: 'Done' });
      toast(
        t('projectDetail.tasks.toast.statusUpdated', 'Status updated'),
        t('projectDetail.tasks.toast.statusDetail', '{{task}} is now {{status}}', {
          task: task.name,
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
  const taskHref = (targetId: string) => `/tasks/${targetId}`;

  return (
    <div className="space-y-6">
      <RecordShell
        trail={trail}
        header={(
          <TaskDetailHeader
            task={task}
            externallyOwned={externallyOwned}
            pendingPush={pendingPush}
            canEdit={canEdit}
            canArchive={canArchive}
            canDelete={canDelete}
            onEdit={() => setEditing(true)}
            onArchive={() => void handleArchive()}
            onDelete={() => setConfirmDelete(true)}
          />
        )}
        back={{ label: backLabel, onBack: goBack, testId: 'task-detail-back' }}
        items={[{ value: 'overview', label: tTasks('detail.overview', 'Overview') }]}
        value="overview"
        onChange={() => {}}
        ariaLabel={tTasks('detail.sectionsLabel', 'Task sections')}
        idBase="task-detail"
      >
        <TaskRecordBody
          task={task}
          allTasks={relatedTasks}
          rollupTasks={projectTasksQuery.data ?? relatedTasks}
          rollupPending={!!projectId && !projectTasksQuery.data}
          externallyOwned={externallyOwned}
          pendingPush={pendingPush}
          sourceIssueId={sourceIssueId}
          layout="page"
          taskHref={taskHref}
          onUnlink={canLinkTask ? handleUnlink : undefined}
          proof={{
            canAttach: canEdit,
            canSetStatus,
            onMarkDone: handleMarkDone,
          }}
          relatedError={projectId ? relatedTasksQuery.isError : false}
          onRetryRelated={() => void relatedTasksQuery.refetch()}
          afterDescription={workOrderId ? <ClientPickupPanel taskId={task.id} workOrderId={workOrderId} /> : undefined}
        />
      </RecordShell>

      {editing && canEdit && (
        <TaskFormModal
          key={task.id}
          task={task}
          projectId={projectId}
          allTasks={projectTasksQuery.data ?? relatedTasks}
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
          canSetPercent={canSetStatus && !externallyOwned}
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
    </div>
  );
};

export default TaskDetail;

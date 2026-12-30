import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { formatDay, formatDayRangeShort } from '@/src/lib/format';
import { recordLinkOf, type ProjectTabTask } from '@/src/lib/db/tasks';
import { taskPriorityLabel } from '@/src/lib/tasks/taskPriorityLabel';
import { buildRollups, orderedTasks } from '@/src/lib/tasks/taskTree';
import { leafPercent, planOfRow } from '@/src/lib/tasks/taskBaseline';
import type { PendingPushState } from '@/src/lib/adapterSeam/pendingPush';
import { TaskLinkedRecord } from './TaskLinkedRecord';
import { TaskProofPanel } from './TaskProofPanel';
import { TaskPushBadge } from './TaskPushBadge';
import { SourceIssueLink } from './SourceIssueLink';
import { CommentsSection } from '@/src/components/comments/CommentsSection';
import { RecordHistory } from '@/src/components/history/RecordHistory';

export interface TaskRecordBodyProps {
  task: ProjectTabTask;
  allTasks: ProjectTabTask[];
  /** #1574: true while the project's whole list, which a parent's roll-up needs, is not read yet (the full page). */
  rollupPending?: boolean;
  /** The list a parent's roll-up is counted over. Defaults to `allTasks`. */
  rollupTasks?: ProjectTabTask[];
  externallyOwned: boolean;
  pendingPush: PendingPushState;
  sourceIssueId?: string | null;
  layout?: 'drawer' | 'page';
  /** Provide a route link builder on the full task page so dependencies & subtasks link directly. */
  taskHref?: (taskId: string) => string;
  /** Imperative opener inside the drawer when clicking a dependency or subtask. */
  onOpenTask?: (task: ProjectTabTask | null, taskId: string) => void;
  onUnlink?: (task: ProjectTabTask) => Promise<void> | void;
  proof?: {
    canAttach: boolean;
    canSetStatus: boolean;
    onMarkDone: (task: ProjectTabTask) => Promise<void> | void;
  };
  relatedError?: boolean;
  onRetryRelated?: () => void;
  /** A panel that says more about what the task asks for, right under its description (#3853). */
  afterDescription?: React.ReactNode;
}

const linkClassName = 'font-medium text-primary-text underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring';
const rowButtonClassName = 'min-w-0 flex-1 truncate text-left text-sm hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring';

/**
 * Shared body for a task record, rendered inside TaskRecordDrawer (`layout="drawer"`)
 * and the full /tasks/:id page (`layout="page"`). Single source of truth for task fields,
 * links, proof, subtasks, comments, and history (#3281).
 */
export const TaskRecordBody: React.FC<TaskRecordBodyProps> = ({
  task,
  allTasks,
  rollupPending = false,
  rollupTasks = allTasks,
  externallyOwned,
  pendingPush,
  sourceIssueId,
  layout = 'drawer',
  taskHref,
  onOpenTask,
  onUnlink,
  proof,
  relatedError = false,
  onRetryRelated,
  afterDescription,
}) => {
  const { t } = useTranslation('project');
  const { t: tTasks } = useTranslation('tasks');
  const { t: tCommon } = useTranslation('common');
  const subtasks = React.useMemo(
    () => orderedTasks(allTasks.filter((candidate) => candidate.parent_task_id === task.id && candidate.tombstoned_at == null)),
    [allTasks, task.id],
  );
  const isPage = layout === 'page';
  const rollup = React.useMemo(() => buildRollups(rollupTasks).get(task.id), [rollupTasks, task.id]);

  const renderTaskRef = (candidate: ProjectTabTask | undefined, taskId: string, fallbackName: string) => {
    const label = candidate?.name ?? fallbackName;
    if (taskHref) {
      return (
        <Link to={taskHref(taskId)} className={isPage ? linkClassName : rowButtonClassName}>
          {label}
        </Link>
      );
    }
    if (onOpenTask) {
      return (
        <button
          type="button"
          className={isPage ? linkClassName : rowButtonClassName}
          onClick={() => onOpenTask(candidate ?? null, taskId)}
        >
          {label}
        </button>
      );
    }
    return <span>{label}</span>;
  };

  const descriptionContent = task.description ? (
    <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{task.description}</p>
  ) : (
    <p className="text-sm text-muted-foreground">
      {t('projectDetail.tasks.drawer.noDescription', 'No description provided.')}
    </p>
  );

  const detailsContent = (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      <dt className="text-muted-foreground">{t('projectDetail.tasks.column.assignee', 'Assignee')}</dt>
      <dd className="min-w-0 break-words">
        {task.assignee?.full_name ?? t('projectDetail.tasks.unassigned', 'Unassigned')}
      </dd>

      <dt className="text-muted-foreground">{t('projectDetail.tasks.column.due', 'Due')}</dt>
      <dd>{task.end_date ? formatDay(task.end_date) : '—'}</dd>

      <dt className="text-muted-foreground">{t('projectDetail.tasks.form.priority', 'Priority')}</dt>
      <dd>{task.priority ? taskPriorityLabel(task.priority, tTasks) : t('projectDetail.tasks.noPriority', 'No priority')}</dd>

      {sourceIssueId && (
        <>
          <dt className="text-muted-foreground">{tTasks('sourceIssue.label', 'Source issue')}</dt>
          <dd className="min-w-0 break-words">
            <SourceIssueLink incidentId={sourceIssueId} />
          </dd>
        </>
      )}

      {recordLinkOf(task) && (
        <>
          <dt className="text-muted-foreground">{tTasks('linkedRecord.region', 'Linked record')}</dt>
          <dd className="min-w-0 break-words space-y-1">
            <TaskLinkedRecord task={task} />
            {onUnlink && task.status !== 'Done' && (
              <Button size="sm" variant="ghost" onClick={() => void onUnlink(task)}>
                {tTasks('linkedRecord.unlink', 'Stop following this record')}
              </Button>
            )}
          </dd>
        </>
      )}

      <dt className="text-muted-foreground">{t('projectDetail.tasks.form.dependsOnLegend', 'Depends on')}</dt>
      <dd className="min-w-0 break-words">
        {task.dependencies.length ? (
          <ul className="space-y-1.5">
            {task.dependencies.map((dependency) => {
              const upstream = allTasks.find((candidate) => candidate.id === dependency.depends_on_id);
              return (
                <li key={dependency.depends_on_id}>
                  {renderTaskRef(upstream, dependency.depends_on_id, dependency.depends_on_id)}
                  {upstream && (
                    <span className="block text-muted-foreground">
                      {upstream.assignee?.full_name ?? t('projectDetail.tasks.unassigned', 'Unassigned')}
                      {' · '}
                      {upstream.end_date ? formatDay(upstream.end_date) : t('projectDetail.tasks.noDueDate', 'No due date')}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          t('projectDetail.tasks.drawer.noDependencies', 'No dependencies are linked.')
        )}
      </dd>
    </dl>
  );

  const hasSubtasks = subtasks.some((s) => s.archived_at == null);
  const waiting = hasSubtasks && rollupPending;
  const plan = planOfRow(task, rollup);
  const [from, to] = rollup ? [rollup.start, rollup.end] : [task.start_date ?? task.end_date, task.end_date ?? task.start_date];
  const days = plan?.varianceDays;
  const scheduleContent = (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      {plan && !waiting && (
        <>
          <dt className="text-muted-foreground">{t('projectDetail.baseline.planned', 'Planned (baseline)')}</dt>
          <dd className="tabular-nums">{formatDayRangeShort(plan.start, plan.end)}</dd>
        </>
      )}
      <dt className="text-muted-foreground">{t('projectDetail.baseline.now', 'Now')}</dt>
      <dd className="tabular-nums">{!waiting && from && to ? formatDayRangeShort(from, to) : '—'}</dd>
      {days != null && !waiting && (
        <>
          <dt className="text-muted-foreground">{t('projectDetail.baseline.versus', 'Vs baseline')}</dt>
          <dd>
            {days > 0 ? t('projectDetail.baseline.daysLate', { count: days, defaultValue_one: '{{count}} day late', defaultValue_other: '{{count}} days late' })
              : days < 0 ? t('projectDetail.baseline.daysEarly', { count: -days, defaultValue_one: '{{count}} day early', defaultValue_other: '{{count}} days early' })
                : t('projectDetail.baseline.onTime', 'On time')}
          </dd>
        </>
      )}
      <dt className="text-muted-foreground">{t('projectDetail.baseline.complete', 'Complete')}</dt>
      <dd className="tabular-nums">
        {waiting ? '—' : `${Math.round(rollup?.pct ?? leafPercent(task))}%`}
        {rollup && !waiting && (
          <span className="block text-muted-foreground">
            {t('projectDetail.baseline.fromSubtasks', { count: rollup.leafCount, defaultValue_one: 'From {{count}} subtask', defaultValue_other: 'From {{count}} subtasks' })}
          </span>
        )}
      </dd>
    </dl>
  );

  const subtasksContent = (
    <>
      {relatedError && onRetryRelated && (
        <div className="mb-3">
          <ListState
            variant="error"
            quiet
            title={tTasks('detail.relatedLoadFailed', 'Some related tasks could not be loaded.')}
            onRetry={onRetryRelated}
          />
        </div>
      )}
      {subtasks.length ? (
        <ul className="divide-y divide-border rounded-md border border-border">
          {subtasks.map((subtask) => (
            <li key={subtask.id} className="flex min-w-0 items-center gap-2 px-3 py-2">
              {taskHref ? (
                <Link to={taskHref(subtask.id)} className={rowButtonClassName}>
                  {subtask.name}
                </Link>
              ) : onOpenTask ? (
                <button
                  type="button"
                  className={rowButtonClassName}
                  onClick={() => onOpenTask(subtask, subtask.id)}
                >
                  {subtask.name}
                </button>
              ) : (
                <span className="min-w-0 flex-1 truncate text-sm">{subtask.name}</span>
              )}
              <StatusPill record="task" state={subtask.status} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t('projectDetail.tasks.drawer.noSubtasks', 'No subtasks.')}
        </p>
      )}
    </>
  );

  const proofNode = !externallyOwned ? (
    <TaskProofPanel
      taskId={task.id}
      status={task.status}
      proofRequired={task.proof_required ?? false}
      canAttach={proof?.canAttach ?? false}
      canSetStatus={proof?.canSetStatus ?? false}
      onMarkDone={() => proof?.onMarkDone(task)}
      asRecordSection={isPage}
    />
  ) : null;

  if (isPage) {
    return (
      <RecordStack>
        <RecordSection
          headingId="task-page-description"
          title={t('projectDetail.tasks.form.description', 'Description')}
        >
          {descriptionContent}
        </RecordSection>

        {afterDescription}

        <RecordSection
          headingId="task-page-details"
          title={t('projectDetail.tasks.drawer.details', 'Details')}
        >
          {detailsContent}
        </RecordSection>

        <RecordSection headingId="task-page-schedule" title={t('projectDetail.baseline.schedule', 'Schedule')}>
          {scheduleContent}
        </RecordSection>

        {proofNode}

        <RecordSection
          headingId="task-page-subtasks"
          title={t('projectDetail.tasks.drawer.subtasks', 'Subtasks')}
        >
          {subtasksContent}
        </RecordSection>

        <RecordSection
          headingId="task-page-comments"
          title={tCommon('comments.title', 'Comments')}
        >
          <CommentsSection entityType="task" entityId={task.id} hideTitle />
        </RecordSection>

        <RecordSection
          headingId="task-page-history"
          title={t('projectDetail.tasks.drawer.history', 'History')}
        >
          <RecordHistory entityType="task" entityId={task.id} />
        </RecordSection>
      </RecordStack>
    );
  }

  return (
    <div className="space-y-5">
      {externallyOwned && <TaskPushBadge state={pendingPush} />}
      <section aria-labelledby="task-drawer-description" className="space-y-2">
        <h2 id="task-drawer-description" className="text-sm font-semibold">
          {t('projectDetail.tasks.form.description', 'Description')}
        </h2>
        {descriptionContent}
      </section>
      {afterDescription}
      <section aria-labelledby="task-drawer-details" className="space-y-2">
        <h2 id="task-drawer-details" className="text-sm font-semibold">
          {t('projectDetail.tasks.drawer.details', 'Details')}
        </h2>
        {detailsContent}
      </section>
      <section aria-labelledby="task-drawer-schedule" className="space-y-2">
        <h2 id="task-drawer-schedule" className="text-sm font-semibold">
          {t('projectDetail.baseline.schedule', 'Schedule')}
        </h2>
        {scheduleContent}
      </section>
      {proofNode}
      <section aria-labelledby="task-drawer-subtasks" className="space-y-2">
        <h2 id="task-drawer-subtasks" className="text-sm font-semibold">
          {t('projectDetail.tasks.drawer.subtasks', 'Subtasks')}
        </h2>
        {subtasksContent}
      </section>
      <div className="space-y-2">
        <h2 className="text-sm font-semibold">{tCommon('comments.title', 'Comments')}</h2>
        <CommentsSection entityType="task" entityId={task.id} hideTitle />
      </div>
      <section aria-labelledby="task-drawer-history" className="space-y-2">
        <h2 id="task-drawer-history" className="text-sm font-semibold">
          {t('projectDetail.tasks.drawer.history', 'History')}
        </h2>
        <RecordHistory entityType="task" entityId={task.id} />
      </section>
    </div>
  );
};

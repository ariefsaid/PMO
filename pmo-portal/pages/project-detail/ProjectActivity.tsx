import React, { useMemo, useState } from 'react';
import { skipToken, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { Drawer } from '@/src/components/templates/Drawer';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { RecordActivity } from '@/src/components/blocks/RecordActivity';
import { ListState } from '@/src/components/blocks/ListState';
import { CommentsSection } from '@/src/components/comments/CommentsSection';
import { CommentComposer } from '@/src/components/comments/CommentComposer';
import { RecordHistory } from '@/src/components/history/RecordHistory';
import { KIND_FILTERS } from '@/src/components/history/historyFields';
import { filterLabels } from '@/src/components/history/historyLabels';
import { useComments } from '@/src/hooks/useComments';
import { useTasks } from '@/src/hooks/useTasks';
import { useAuth } from '@/src/auth/useAuth';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';

type ActivityView = 'all' | 'comments' | 'changes';

/** Activity = the project's conversation and its change history, two views of one job (UX NV3). */
export const ProjectActivity: React.FC<{ projectId: string; compact?: boolean; title?: string; side?: boolean; deferSecondary?: boolean; referencesReady?: boolean; onHistoryCount?: (count: number | null, hasMore: boolean) => void }> = ({ projectId, compact = false, title, side = false, deferSecondary = false, referencesReady = true, onHistoryCount }) => {
  const { t } = useTranslation('project');
  const afterFirstData = useAfterFirstData();
  const showComments = !deferSecondary || afterFirstData;
  // The record-kind chips read their words from the same map the history uses (one name per state),
  // and those keys live in the default catalogue — the record tabs' own words.
  const { t: tCommon } = useTranslation();
  // The deal Overview card keeps today's All · Comments · Changes switcher over the history's own kind chips.
  const [view, setView] = useState<ActivityView>('all');
  // The drawer has ONE filter row: the comment view is a chip in it beside the recorded-change kinds,
  // so the two filter sets no longer stack. 'changes' is the whole recorded history (every kind).
  const [filter, setFilter] = useState('all');
  // The side card holds the empty comments text until the history above it has loaded: one state at a time.
  const [historyLoading, setHistoryLoading] = useState(true);
  const kindChips = useMemo(() => {
    const labels = filterLabels(tCommon);
    return KIND_FILTERS
      .filter((k) => k.key !== 'all')
      .map((k) => ({ value: k.key, label: labels[k.key] ?? k.label }));
  }, [tCommon]);
  const activityFilters = [
    { value: 'all', label: t('projectDetail.activity.all', 'All') },
    { value: 'comments', label: t('projectDetail.activity.comments', 'Comments') },
    { value: 'changes', label: t('projectDetail.activity.changes', 'Changes') },
    ...kindChips,
  ];
  // A kind chip narrows the recorded changes; All and Changes read every kind.
  const kind = kindChips.some((chip) => chip.value === filter) ? filter : 'all';
  const drawerBody = (
    <>
      <div role="group" aria-label={t('projectDetail.activity.viewLabel', 'Activity view')} className="flex flex-wrap gap-1.5">
        {activityFilters.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            data-value={value}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={
              'touch-target touch-target-overlay inline-flex h-[var(--control-height-sm)] items-center whitespace-nowrap rounded-badge border px-2.5 text-control font-medium transition-colors ' +
              'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ' +
              (filter === value
                ? 'border-border bg-secondary text-foreground'
                : 'border-border bg-background text-muted-foreground hover:text-foreground')
            }
          >
            {label}
          </button>
        ))}
      </div>
      {filter !== 'comments' && (
        <RecordHistory entityType="project" entityId={projectId} includeChildren kindFilters kind={kind} deferReferences={deferSecondary} referencesReady={referencesReady} />
      )}
      {(filter === 'comments' || (filter === 'all' && showComments)) && <CommentsSection entityType="project" entityId={projectId} hideTitle firstContent={deferSecondary && filter === 'comments'} />}

    </>
  );
  const compactBody = (
    <>
      <ViewToggle<ActivityView>
        ariaLabel={t('projectDetail.activity.viewLabel', 'Activity view')}
        value={view}
        onChange={setView}
        options={[
          { value: 'all', label: t('projectDetail.activity.all', 'All') },
          { value: 'comments', label: t('projectDetail.activity.comments', 'Comments') },
          { value: 'changes', label: t('projectDetail.activity.changes', 'Changes') },
        ]}
      />
      {(view === 'all' || view === 'changes') && (
        <RecordHistory entityType="project" entityId={projectId} includeChildren kindFilters={view === 'all'} activity={side} onCountChange={onHistoryCount} onLoadingChange={setHistoryLoading} deferReferences={deferSecondary} referencesReady={referencesReady} />
      )}
      {showComments && (view === 'comments' || (view === 'all' && !historyLoading)) && <CommentsSection entityType="project" entityId={projectId} hideTitle hideComposer={side} />}

    </>
  );
  // In the drawer the header already names this screen: a card and a head inside it would say
  // "Activity" a second time and box a sheet's feed in a card. Inline on a deal's Overview the card
  // IS the title and the named region the record page (and its journey) reaches for.
  if (!compact) return <div className="flex min-w-0 flex-col gap-4">{drawerBody}</div>;
  const cardTitle = title ?? t('projectDetail.activity.title', 'Activity');
  if (side) return <div className="flex min-w-0 flex-col gap-4">{compactBody}</div>;
  return (
    <Card role="region" aria-label={cardTitle} className="min-w-0">
      <CardHead subline={t('recordFrame.activity', 'Notes and changes on this project.')}>{cardTitle}</CardHead>
      <CardPad className="flex min-w-0 flex-col gap-4">{compactBody}</CardPad>
    </Card>
  );
};

/** Reuses the project's existing conversation and change history in the record side column. */
export const ProjectSideActivity: React.FC<{ projectId: string; title?: string }> = ({ projectId, title }) => {
  const { t } = useTranslation('project');
  return <RecordActivity title={title ?? t('projectDetail.activity.title', 'Activity')} description={t('recordFrame.activity', 'Notes and changes on this project.')} entityType="project" entityId={projectId} includeChildren footer={<div className="w-full"><CommentComposer key={projectId} entityType="project" entityId={projectId} /></div>}>
    {(onCountChange) => <ProjectActivity projectId={projectId} compact side onHistoryCount={onCountChange} />}
  </RecordActivity>;
};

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

/**
 * Activity on demand (owner, 2026-10-27): a quiet line at the foot of the Overview —
 * there when you need it, never competing with the work. It opens the conversation in a drawer.
 */
export const ActivityFooter: React.FC<{ projectId: string; initialOpen?: boolean; openExternal?: () => void }> = ({ projectId, initialOpen = false, openExternal }) => {
  const { t } = useTranslation('project');
  const [open, setOpen] = useState(initialOpen);
  const orgId = useAuth().currentUser?.org_id;
  // The Overview read (AC-PERF-007) seeds the count; the list itself loads when the drawer opens, or here when no count was seeded.
  // Cache-only observer: follows the current project and any refetch of the overview read.
  const { data: seededCount } = useQuery<number>({ queryKey: ['project-comment-count', orgId, projectId], queryFn: skipToken });
  const comments = useComments('project', projectId, { enabled: open || seededCount === undefined });
  const count = comments.data?.length ?? seededCount ?? 0;
  const label = t('projectDetail.activity.title', 'Activity');
  return (
    <>
      {/* A heading-only panel like every other block on the page: Activity, and its count as the way in. */}
      <RecordSection title={label} subline={t('recordFrame.activity', 'Notes and changes on this project.')} actions={(
        <Tooltip content={t('projectDetail.activity.countTooltip', 'Count of project comments. Open Activity to read comments and recorded changes.')}>
          <button type="button" onClick={() => openExternal ? openExternal() : setOpen(true)} aria-haspopup="dialog"
            aria-label={`${label} · ${t('projectDetail.activity.count', '{{count}} comments', { count })}`}
            className="touch-target inline-flex items-center rounded-sm text-sm font-medium text-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {t('projectDetail.activity.count', '{{count}} comments', { count })}
          </button>
        </Tooltip>
      )} />
      <Drawer open={open} title={label} onClose={() => setOpen(false)}>
        <ProjectActivity projectId={projectId} />
      </Drawer>
    </>
  );
};

/** The Activity drawer: history first, the other reads once the page has its first data. */
export const ProjectActivityDrawer: React.FC<{ open: boolean; projectId: string; onClose: () => void; referencesReady: boolean }> = ({ open, projectId, onClose, referencesReady }) => {
  const { t } = useTranslation('project');
  return (
    <Drawer open={open} title={t('projectDetail.activity.title', 'Activity')} onClose={onClose}>
      {/* Overview seeds several reference queries; wait for it before asking for the remaining names. */}
      <ProjectActivity projectId={projectId} deferSecondary referencesReady={referencesReady} />
    </Drawer>
  );
};

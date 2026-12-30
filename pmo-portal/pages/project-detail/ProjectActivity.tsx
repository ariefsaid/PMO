import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ViewToggle } from '@/src/components/blocks/ViewToggle';
import { Drawer } from '@/src/components/templates/Drawer';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { RecordActivity } from '@/src/components/blocks/RecordActivity';
import { CommentsSection } from '@/src/components/comments/CommentsSection';
import { CommentComposer } from '@/src/components/comments/CommentComposer';
import { RecordHistory } from '@/src/components/history/RecordHistory';
import { KIND_FILTERS } from '@/src/components/history/historyFields';
import { filterLabels } from '@/src/components/history/historyLabels';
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

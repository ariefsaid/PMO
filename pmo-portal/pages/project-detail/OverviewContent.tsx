import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useMayViewProjectMoney } from '@/src/hooks/useProjectMoneyScope';
import { useProjectAttention } from '@/src/hooks/useProjectPosition';
import { useProjectFinances } from '@/src/hooks/useProjectFinances';
import { WhenNearViewport } from '@/src/components/blocks/WhenNearViewport';
import { ListState } from '@/src/components/blocks/ListState';
import { firstContentState } from '@/src/components/shell/firstContentState';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { Area } from '@/src/lib/projectDetailAreas';
import { DocumentsTab, ProjectSCurve } from './lazyProjectChunks';
import { ProjectAttention } from './ProjectAttention';
import { CostBlock, DeliveryBlock, MoneyBlock, type PhasePlannerRequest } from './ProjectBlocks';
import { BillingMilestonesBlock } from './BillingMilestonesBlock';
import { ProjectPerformance } from './ProjectPerformance';
import { ProjectFinancesSection } from './ProjectFinancesSection';
import { MyOpenTasks } from './MyOpenTasks';

/** Below the first screen: the browser skips layout and paint until the block nears the viewport (find-in-page, anchors and print still reach it). */
const BELOW_FOLD = '[content-visibility:auto] [contain-intrinsic-size:auto_480px]';

/** The deal's documents stay in the Overview; its notes and activity move to the side panel. */
const PipelineRecordBlocks: React.FC<{ project: ProjectWithRefs }> = ({ project }) => {
  return (
    <div className="min-w-0"><React.Suspense fallback={<ListState variant="loading" rows={3} className="min-h-40" />}><DocumentsTab projectId={project.id} projectCode={project.code} /></React.Suspense></div>
  );
};

/** The overview, led by the approved role-specific composition: money cockpit for finance roles, task lead for engineers. */
const OverviewContent: React.FC<{ project: ProjectWithRefs; isPipeline: boolean; lens: 'money' | 'delivery'; onOpen: (a: Area) => void; planner?: PhasePlannerRequest }> = ({ project, isPipeline, lens, onOpen, planner }) => {
  const { t } = useTranslation('project');
  // The header's health pill links to Needs attention (#2133): bring the block into view and move focus to it.
  const { hash, key: visit } = useLocation();
  useEffect(() => {
    const heading = hash === '#pd-attention' ? document.getElementById('pd-attention') : null;
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView?.({ block: 'center' });
  }, [hash, visit]);
  const attention = useProjectAttention(project, lens, { moneyReads: !(isPipeline && lens === 'money') }); // a deal's money view shows no attention rows
  const attentionProps = { items: attention.items, isPending: attention.isPending, pendingSources: attention.pendingSources, error: attention.error, excludeKeys: lens === 'delivery' ? attention.myVisibleTaskKeys : undefined };
  const visibleDeliveryAttention = lens === 'delivery'
    ? attention.items.filter((item) => !attention.myVisibleTaskKeys.has(item.key))
    : [];
  const showDeliveryAttention = lens === 'delivery'
    && (attention.isPending || Boolean(attention.error) || visibleDeliveryAttention.length > 0);
  // F8: the curve is gated on data only (ProjectSCurve draws nothing without dated phases), never on role.
  // Mount after Overview commits so a warm prefetched overview never blocks first paint on the chart chunk. The chart library is
  // the largest file of the page (#2972), so it also waits for the first content, and on a phone until the curve is near.
  const [chartMounted, setChartMounted] = useState(false);
  useEffect(() => { setChartMounted(true); }, []);
  const showChart = useAfterFirstData() && chartMounted;
  const curve = useMemo(() => !isPipeline
    ? showChart
      ? <WhenNearViewport minHeight={288}><React.Suspense fallback={<div className="h-72" />}><ProjectSCurve projectId={project.id} /></React.Suspense></WhenNearViewport>
      : <div className="h-72" />
    : null, [isPipeline, project.id, showChart]);
  const openBudget = useCallback(() => onOpen('budget'), [onOpen]);
  const canSeeMoney = useMayViewProjectMoney();
  // Phase actions and progress must exist before scrolling; defer their paint, not their mount.
  const delivery = <div className={BELOW_FOLD}><DeliveryBlock projectId={project.id} planner={planner}>{curve}</DeliveryBlock>{(lens === 'delivery' || !canSeeMoney) && <ProjectPerformance projectId={project.id} />}</div>;
  const costFooter = useMemo(() => <>
    <WhenNearViewport minHeight={0} rootMargin="0px"><BillingMilestonesBlock projectId={project.id} empty="line" /></WhenNearViewport>
    {canSeeMoney && <ProjectPerformance projectId={project.id} fold />}
  </>, [project.id, canSeeMoney]);
  // A deal's money view opens on its finances; every other view opens beside the attention rows.
  const dealFinances = useProjectFinances(project.id, { enabled: isPipeline && lens === 'money' && canSeeMoney });
  const firstContent = firstContentState({
    isPending: attention.isPending || dealFinances.isLoading,
    isError: Boolean(attention.error) || dealFinances.isError,
  });
  if (isPipeline) {
    if (lens === 'delivery') {
      return (
        <div className="flex min-w-0 flex-col gap-[var(--space-panel-gap)]" data-first-content={firstContent}>
          <div className={`grid min-w-0 gap-[var(--space-panel-gap)] ${showDeliveryAttention ? 'xl:grid-cols-2' : 'xl:grid-cols-1'}`}>
            <MyOpenTasks projectId={project.id} />
            {showDeliveryAttention && <ProjectAttention {...attentionProps} className="min-w-0" />}
          </div>
          <DeliveryBlock projectId={project.id} isPipeline />
          <PipelineRecordBlocks project={project} />
        </div>
      );
    }
    return (
      <div className="grid min-w-0 gap-[var(--space-panel-gap)] xl:grid-cols-2" data-first-content={firstContent}>
        <details className="min-w-0 xl:col-span-2">
          <summary className="cursor-pointer py-2 text-control font-semibold">{t('executionPlan', 'Execution plan')}</summary>
          <div className="mt-3 grid min-w-0 gap-4 xl:grid-cols-2">
            <CostBlock project={project} isPipeline onOpenBudget={openBudget} />
            <DeliveryBlock projectId={project.id} isPipeline={isPipeline} />
          </div>
        </details>
        {/* AC-PMP-006: invoices and spending already recorded against a deal stay visible before it is won. */}
        {/* One surface language: the finances sit in a panel like their neighbours, never bare on the page. */}
        {canSeeMoney && <div className="panel-card min-w-0 p-[var(--panel-inset)] xl:col-span-2 [&>section]:border-y-0 [&>section]:py-0"><ProjectFinancesSection project={project} /></div>}
        <div className="min-w-0 xl:col-span-2"><PipelineRecordBlocks project={project} /></div>
      </div>
    );
  }
  return (
    lens === 'delivery' ? (
      // Nothing assigned and no phases yet: the two one-line panels share a row instead of stacking as near-empty cards.
      <div className={`grid min-w-0 gap-[var(--space-panel-gap)] ${showDeliveryAttention ? '' : 'xl:[&:has(>:nth-child(1)_[data-empty]):has(>:nth-child(2)_[data-empty])]:grid-cols-2 [&>:nth-child(n+3)]:col-[1/-1]'}`} data-first-content={firstContent}>
        <div className={`grid min-w-0 gap-[var(--space-panel-gap)] ${showDeliveryAttention ? 'xl:grid-cols-2' : 'xl:grid-cols-1'}`}>
          <MyOpenTasks projectId={project.id} />
          {showDeliveryAttention && <ProjectAttention {...attentionProps} className="min-w-0" />}
        </div>
        {/* AC-PERF-003 (plan 1c): the work-order billing block sits below the fold — its three reads
            wait until the block nears the viewport (WhenNearViewport renders children immediately
            where IntersectionObserver is absent, so unit tests and old browsers are unchanged).
            A short list takes a third beside the wide timeline, not a full-width card. */}
        {/* A role that cannot see the milestones leaves the slot empty: it takes no gap, and the timeline spans the row like its neighbours. */}
        <div className="grid min-w-0 items-start gap-[var(--space-panel-gap)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:has-[>[data-near-viewport=seen]:empty]:grid-cols-1 [&>[data-near-viewport=seen]:empty]:hidden">
          {delivery}
          <WhenNearViewport>
            <BillingMilestonesBlock projectId={project.id} />
          </WhenNearViewport>
        </div>
      </div>
    ) : (
      // Owner-approved order (2026-12-23): what needs me beside the money, then progress, then the budget by category.
      // A panel whose data does not exist yet (no active budget, no phases) is one line: two of those share a row.
      <div className="grid min-w-0 grid-cols-1 gap-[var(--space-panel-gap)] xl:[&:has(>:nth-child(2)_[data-empty]):has(>:nth-child(3)_[data-empty])]:grid-cols-2 [&>:not(:nth-child(2)):not(:nth-child(3))]:col-[1/-1]" data-first-content={firstContent}>
        <div className={`grid min-w-0 gap-[var(--space-panel-gap)] ${canSeeMoney ? 'xl:grid-cols-2' : ''}`}>
          <ProjectAttention items={attention.items} isPending={attention.isPending} pendingSources={attention.pendingSources} error={attention.error} band={!canSeeMoney} fillRow={canSeeMoney} className="min-w-0" />
          {canSeeMoney && <MoneyBlock project={project} fillRow />}
        </div>
        {delivery}
        <CostBlock project={project} onOpenBudget={openBudget} showUnit={!canSeeMoney} footer={costFooter} />
      </div>
    )
  );
};

export default OverviewContent;

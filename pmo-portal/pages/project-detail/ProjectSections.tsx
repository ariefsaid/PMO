import React, { useCallback, useMemo, useState, useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { WhenNearViewport } from '@/src/components/blocks/WhenNearViewport';
import type { TabItem } from '@/src/components/blocks/Tabs';
import { MobileActionBar } from '@/src/components/templates/MobileActionBar';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { canOpenBreadcrumbParent } from '@/src/components/shell/routeMatch';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';
import { ProjectMoneyScopeContext, useMayViewProjectMoney } from '@/src/hooks/useProjectMoneyScope';
import { useProjectFinances } from '@/src/hooks/useProjectFinances';
import { useProjectBilling } from '@/src/hooks/useProgressBilling';
import {
  BudgetTab, BillingTab, ContractCascade, DocumentsTab, MaterialsTab, OrdersTab,
  IssuesTab, ProcurementTab, ProjectSCurve, TasksTab, WorkOrdersTab, preloadProjectTab,
} from './lazyProjectChunks';
import { ProjectAttention } from './ProjectAttention';
import { useOverdueReceivables, useProjectAttention } from '@/src/hooks/useProjectPosition';
import { CostBlock, DeliveryBlock, MoneyBlock } from './ProjectBlocks';
import { BillingMilestonesBlock } from './BillingMilestonesBlock';
import { ProjectPerformance } from './ProjectPerformance';
import { ProjectFinancesSection } from './ProjectFinancesSection';
import { ActivityFooter, MyOpenTasks, ProjectActivity, ProjectSideActivity } from './ProjectActivity';

import { AREAS, type Area } from './projectDetailAreas';
import { useTerms } from '@/src/lib/i18n/terms';

import { afterPaintIdle } from '@/src/lib/afterPaintIdle';

type Lens = 'money' | 'delivery';

interface Props {
  project: ProjectWithRefs;
  area: Area;
  setArea: (area: Area) => void;
  isPipeline: boolean;
  header: React.ReactNode;
  afterHeader?: React.ReactNode;
  back?: { label: string; onBack: () => void };
  /** The overview's shared read has not answered: the shell shows, the overview content loads. */
  overviewPending?: boolean;
  openExternalActivity?: () => void;
}

type CountedArea = 'procurement' | 'tasks' | 'issues' | 'documents';
type ProjectTabCounts = Partial<Record<CountedArea, number>>;

function useLens(): Lens {
  const { realRole } = useEffectiveRole();
  // A Project Manager on a project not their own reads it like a role with no money (DD-R1125-14).
  if (!React.useContext(ProjectMoneyScopeContext)) return 'delivery';
  if (realRole === 'Admin' || realRole === 'Executive' || realRole === 'Finance') return 'money';
  if (realRole === 'Project Manager') return 'money';
  return 'delivery';
}

const Suspended: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <React.Suspense fallback={<ListState variant="loading" rows={4} className="min-h-80" testId="project-detail-panel-loading" />}>{children}</React.Suspense>
);

/** Below the first screen: the browser skips layout and paint until the block nears the viewport (find-in-page, anchors and print still reach it). */
const BELOW_FOLD = '[content-visibility:auto] [contain-intrinsic-size:auto_480px]';

/** The deal's documents stay in the Overview; its notes and activity move to the side panel. */
const PipelineRecordBlocks: React.FC<{ project: ProjectWithRefs }> = ({ project }) => {
  return (
    <div className="min-w-0"><React.Suspense fallback={<ListState variant="loading" rows={3} className="min-h-40" />}><DocumentsTab projectId={project.id} projectCode={project.code} /></React.Suspense></div>
  );
};

/** The overview, led by the approved role-specific composition: money cockpit for finance roles, task lead for engineers. */
const OverviewContent: React.FC<{ project: ProjectWithRefs; isPipeline: boolean; onOpen: (a: Area) => void; /** The Activity panel (delivery projects only). */ activity?: React.ReactNode }> = ({ project, isPipeline, onOpen, activity }) => {
  const { t } = useTranslation('project');
  const lens = useLens();
  const attention = useProjectAttention(project, lens);
  const attentionProps = { items: attention.items, isPending: attention.isPending, pendingSources: attention.pendingSources, error: attention.error, excludeKeys: lens === 'delivery' ? attention.myVisibleTaskKeys : undefined };
  const visibleDeliveryAttention = lens === 'delivery'
    ? attention.items.filter((item) => !attention.myVisibleTaskKeys.has(item.key))
    : [];
  const showDeliveryAttention = lens === 'delivery'
    && (attention.isPending || Boolean(attention.error) || visibleDeliveryAttention.length > 0);
  // F8: the curve is gated on data only (ProjectSCurve draws nothing without dated phases), never on role.
  // Mount after Overview commits so a warm prefetched overview never blocks first paint on the chart chunk.
  const [chartMounted, setChartMounted] = useState(false);
  useEffect(() => { setChartMounted(true); }, []);
  const curve = useMemo(() => !isPipeline
    ? chartMounted
      ? <React.Suspense fallback={<div className="h-72" />}><ProjectSCurve projectId={project.id} /></React.Suspense>
      : <div className="h-72" />
    : null, [isPipeline, project.id, chartMounted]);
  const openBudget = useCallback(() => onOpen('budget'), [onOpen]);
  const canSeeMoney = useMayViewProjectMoney();
  // Phase actions and progress must exist before scrolling; defer their paint, not their mount.
  const delivery = <div className={BELOW_FOLD}><DeliveryBlock projectId={project.id}>{curve}</DeliveryBlock><ProjectPerformance projectId={project.id} /></div>;
  if (isPipeline) {
    if (lens === 'delivery') {
      return (
        <div className="flex min-w-0 flex-col gap-[var(--space-section)]">
          <div className={`grid min-w-0 gap-[var(--space-section)] ${showDeliveryAttention ? 'xl:grid-cols-2' : 'xl:grid-cols-1'}`}>
            <MyOpenTasks projectId={project.id} />
            {showDeliveryAttention && <ProjectAttention {...attentionProps} className="min-w-0" />}
          </div>
          <DeliveryBlock projectId={project.id} isPipeline />
          <PipelineRecordBlocks project={project} />
        </div>
      );
    }
    return (
      <div className="grid min-w-0 gap-[var(--space-section)] xl:grid-cols-2">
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
      <div className={`grid min-w-0 gap-[var(--space-section)] ${showDeliveryAttention ? '' : 'xl:[&:has(>:nth-child(1)_[data-empty]):has(>:nth-child(2)_[data-empty])]:grid-cols-2 [&>:nth-child(n+3)]:col-[1/-1]'}`}>
        <div className={`grid min-w-0 gap-[var(--space-section)] ${showDeliveryAttention ? 'xl:grid-cols-2' : 'xl:grid-cols-1'}`}>
          <MyOpenTasks projectId={project.id} />
          {showDeliveryAttention && <ProjectAttention {...attentionProps} className="min-w-0" />}
        </div>
        {/* AC-PERF-003 (plan 1c): the work-order billing block sits below the fold — its three reads
            wait until the block nears the viewport (WhenNearViewport renders children immediately
            where IntersectionObserver is absent, so unit tests and old browsers are unchanged).
            A short list takes a third beside the wide timeline, not a full-width card. */}
        {/* A role that cannot see the milestones leaves the slot empty: it takes no gap, and the timeline spans the row like its neighbours. */}
        <div className="grid min-w-0 items-start gap-[var(--space-section)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:has-[>[data-near-viewport=seen]:empty]:grid-cols-1 [&>[data-near-viewport=seen]:empty]:hidden">
          {delivery}
          <WhenNearViewport>
            <BillingMilestonesBlock projectId={project.id} />
          </WhenNearViewport>
        </div>
        {activity}
      </div>
    ) : (
      // One question: is this project OK, and what needs me now? Needs attention leads; the money figures answer
      // contracted, billed, paid and spent; then Budget and the Phase timeline. A panel whose data does not exist yet
      // (no active budget, no phases) is one line: two of those share a row rather than stacking as near-empty cards.
      <div className="grid min-w-0 gap-[var(--space-section)] xl:[&:has(>:nth-child(2)_[data-empty]):has(>:nth-child(3)_[data-empty])]:grid-cols-2 [&>:not(:nth-child(2)):not(:nth-child(3))]:col-[1/-1] [&>[data-near-viewport=seen]:empty]:hidden">
        {/* Needs attention leads as a full-width band, its rows two abreast on a wide screen; Money position spans the row
            under it. Neither panel is ever stretched to the other's height, in either language (Bahasa rows wrap taller). */}
        <div className="grid min-w-0 gap-[var(--space-section)]">
          <ProjectAttention items={attention.items} isPending={attention.isPending} pendingSources={attention.pendingSources} error={attention.error} band className="min-w-0" />
          {canSeeMoney && <div className="min-w-0"><MoneyBlock project={project} footer={<WhenNearViewport minHeight={0} rootMargin="0px"><BillingMilestonesBlock projectId={project.id} empty="line" /></WhenNearViewport>} /></div>}
        </div>
        <CostBlock project={project} onOpenBudget={openBudget} showUnit={!canSeeMoney} />
        {delivery}
        {/* An empty milestones slot (its line lives in Money position) takes no gap. */}
        <WhenNearViewport>
          <BillingMilestonesBlock projectId={project.id} empty={canSeeMoney ? 'none' : 'panel'} />
        </WhenNearViewport>
        {/* Activity closes the overview: present, but never competing with the work above (Lessons). */}
        {activity}
      </div>
    )
  );
};

/** One area's working surface, identical in every layout. */
const AreaContent: React.FC<{ project: ProjectWithRefs; area: Exclude<Area, 'overview'>; onCountChange?: (count: number | null) => void }> = ({ project, area, onCountChange }) => {
  switch (area) {
    case 'orders': return <OrdersTab projectId={project.id} projectCurrency={project.currency} projectManagerId={project.project_manager_id ?? null} />;
    case 'budget': return <BudgetTab projectId={project.id} />;
    case 'procurement': return <ProcurementTab projectId={project.id} projectName={project.name} onCountChange={onCountChange} />;
    case 'tasks': return <TasksTab projectId={project.id} projectName={project.name} onCountChange={onCountChange} />;
    case 'issues': return <IssuesTab projectId={project.id} onCountChange={onCountChange} />;
    case 'materials': return <MaterialsTab projectId={project.id} />;
    case 'documents': return <DocumentsTab projectId={project.id} projectCode={project.code} onCountChange={onCountChange} />;
    case 'activity': return <ProjectActivity projectId={project.id} />;
    case 'contract': {
      const workOrders = <Suspended><div className="flex min-w-0 flex-col gap-[var(--space-panel-gap)]">
        <WorkOrdersTab projectId={project.id} currency={project.currency} clientId={project.client_id ?? null}
          focusWorkOrderId={new URLSearchParams(window.location.search).get('wo')}
          autoInvoiceWorkOrderId={new URLSearchParams(window.location.search).get('invoice') === '1' ? new URLSearchParams(window.location.search).get('wo') : null}
          projectManagerId={project.project_manager_id ?? null} showSettlementNote={false}
          projectName={project.name} projectStatus={project.status} showOrderList={false} />
      </div></Suspended>;
      const timeAndMaterials = <Suspended><BillingTab projectId={project.id} currency={project.currency} clientId={project.client_id ?? null}
        projectManagerId={project.project_manager_id ?? null} mode="contract-time-materials" /></Suspended>;
      return (
        <ContractCascade project={project} contractTools={<React.Suspense fallback={<ListState variant="loading" rows={1} />}><BillingTab projectId={project.id} currency={project.currency} clientId={project.client_id ?? null}
          projectManagerId={project.project_manager_id ?? null} mode="contract-tools" /></React.Suspense>}
          timeAndMaterials={timeAndMaterials}>
          {workOrders}
        </ContractCascade>
      );
    }
  }
};

function useAreaLabels(): Record<Area, string> {
  const { t } = useTranslation('project');
  const terms = useTerms();
  return {
    overview: t('projectDetail.tabs.overview', 'Overview'),
    orders: terms.clientWorkOrder,
    budget: t('projectDetail.tabs.budget', 'Budget'),
    procurement: t('projectDetail.tabs.procurement', 'Procurement'),
    tasks: t('projectDetail.tabs.tasks', 'Tasks'),
    issues: t('projectDetail.tabs.issues', 'Issues'),
    contract: t('projectDetail.tabs.contract', 'Contract'),
    materials: t('projectDetail.tabs.materials', 'Materials'),
    documents: t('projectDetail.tabs.documents', 'Documents'),
    activity: t('projectDetail.tabs.activity', 'Activity'),
  };
}

function useVisibleAreas(isPipeline: boolean): Area[] {
  const may = usePermission();
  const lens = useLens();
  const moneyInScope = React.useContext(ProjectMoneyScopeContext);
  return AREAS.filter((a) => {
    // Another project's contract and purchases are money; its delivery areas stay (DD-R1125-14).
    if ((a === 'contract' || a === 'procurement') && !moneyInScope) return false;
    // A deal not yet won has no orders, billing or purchases (brief addendum, #1402).
    if (a === 'contract') return !isPipeline && (lens !== 'delivery' || may('view', 'progressClaim')) && may('view', 'workOrder');
    if (a === 'orders') return !isPipeline && may('view', 'workOrder');
    if (a === 'procurement' || a === 'materials' || a === 'issues') return !isPipeline;
    if (a === 'budget') return lens !== 'delivery';
    return true;
  });
}

/** The project's areas as tabs under one header (owner pick A+C, #1402); activity opens from the Overview foot. */
const ProjectSections: React.FC<Props> = ({ project, area, setArea, isPipeline, header, afterHeader, back, overviewPending = false, openExternalActivity }) => {
  const { t } = useTranslation('project');
  const labels = useAreaLabels();
  const sectionsLabel = t('projectDetail.tabs.ariaLabel', 'Project sections');
  const areas = useVisibleAreas(isPipeline).filter((a) => a !== 'activity');
  const [loadedCounts, setLoadedCounts] = useState<{ projectId: string; values: ProjectTabCounts }>(() => ({ projectId: project.id, values: {} }));
  const updateCount = useCallback((key: CountedArea, count: number | null) => {
    setLoadedCounts((current) => {
      const values = current.projectId === project.id ? current.values : {};
      const nextCount = count ?? undefined;
      if (values[key] === nextCount) return current;
      const next = { ...values };
      if (nextCount === undefined) delete next[key];
      else next[key] = nextCount;
      return { projectId: project.id, values: next };
    });
  }, [project.id]);
  const reportProcurementCount = useCallback((count: number | null) => updateCount('procurement', count), [updateCount]);
  const reportTaskCount = useCallback((count: number | null) => updateCount('tasks', count), [updateCount]);
  const reportIssuesCount = useCallback((count: number | null) => updateCount('issues', count), [updateCount]);
  const reportDocumentCount = useCallback((count: number | null) => updateCount('documents', count), [updateCount]);
  const currentCounts = loadedCounts.projectId === project.id ? loadedCounts.values : {};
  // A deep link to an area this role or stage doesn't have lands on the Overview (AC-PB-008, SUB-A).
  const panel: Area = (areas as Area[]).includes(area) ? area : 'overview';
  const [activityProject, setActivityProject] = useState<string | null>(null);
  useEffect(() => {
    if (overviewPending && panel === 'overview') return;
    return afterPaintIdle(() => setActivityProject(project.id));
  }, [overviewPending, panel, project.id]);
  useEffect(() => {
    if (overviewPending || panel !== 'overview') return;
    return afterPaintIdle(() => {
      for (const next of AREAS) preloadProjectTab(next);
    });
  }, [project.id, overviewPending, panel]);
  const items: TabItem<Area>[] = areas.map((a) => {
    if (a === 'procurement' || a === 'tasks' || a === 'issues' || a === 'documents') {
      return { value: a, label: labels[a], count: currentCounts[a] ?? null, countPresentation: 'inline' };
    }
    return { value: a, label: labels[a] };
  });
  const onCountChange = panel === 'procurement' ? reportProcurementCount
    : panel === 'tasks' ? reportTaskCount
      : panel === 'issues' ? reportIssuesCount
      : panel === 'documents' ? reportDocumentCount : undefined;
  // #1834: a tab's chunk downloads on hover, focus and pointerdown — the same
  // intent-driven preload the rail nav links use — instead of only after the
  // click, where it lands behind the Suspense boundary as one more serial
  // step. preloadProjectTab is memoized per chunk, so repeats are free.
  const preloadTab = (event: React.PointerEvent<HTMLElement> | React.FocusEvent<HTMLElement>) => {
    const prefix = `${tabId('project-detail', '')}`;
    const tab = (event.target as HTMLElement).closest('[role="tab"]');
    if (!tab || !tab.id.startsWith(prefix)) return;
    const next = tab.id.slice(prefix.length) as Area;
    preloadProjectTab(next);
  };
  const { realRole } = useEffectiveRole();
  const parentHref = isPipeline ? '/sales' : '/projects';
  return (
      <RecordShell<Area>
        headerCard
        parentInBreadcrumb={canOpenBreadcrumbParent(parentHref, realRole)}
        trail={[
          { label: isPipeline ? t('common:shell.nav.sales', 'Sales Pipeline') : t('projectDetail.backToProjects', 'Projects'), href: parentHref },
          { label: projectDisplayName(project) },
        ]}
        header={header}
        afterHeader={afterHeader}
        back={back}
        items={items}
        value={panel}
        onChange={setArea}
        ariaLabel={sectionsLabel}
        idBase="project-detail"
        mobileSelectorTestId="mobile-project-area-select"
        tabsTestId="project-section-tabs"
        tabsInsetFirstTab="panel"
        onTabIntent={preloadTab}
        sidePanel={<>{activityProject === project.id && <WhenNearViewport minHeight={0}><ProjectSideActivity projectId={project.id} title={isPipeline ? t('projectDetail.activity.notesTitle', 'Notes and activity') : undefined} /></WhenNearViewport>}</>}
      >
      <div role="tabpanel" id={tabPanelId('project-detail', panel)} aria-labelledby={tabId('project-detail', panel)} data-testid={tabPanelId('project-detail', panel)} className="pt-0 md:pt-6">
        <Suspended>
          {panel === 'overview' && overviewPending
            ? <ListState variant="loading" shape="detail" rows={6} className="min-h-80" testId="project-detail-panel-loading" />
            : panel === 'overview'
            ? <OverviewContent project={project} isPipeline={isPipeline} onOpen={setArea}
                activity={isPipeline ? null : <ActivityFooter projectId={project.id} initialOpen={area === 'activity' && !openExternalActivity} openExternal={openExternalActivity} />} />
            : <AreaContent project={project} area={panel} onCountChange={onCountChange} />}
        </Suspended>
      </div>
      {/* Activity is about the project as a whole, so it lives on Overview only (owner, 2026-10-27), placed inside it. */}
      </RecordShell>
  );
};

/**
 * The one filled action for this project's state (brief Q4). Money already owed outranks billing more:
 * an overdue customer invoice makes it "Chase payment"; otherwise "Raise invoice" while a meaningful
 * share (≥5%) of the contract is still to invoice; otherwise none.
 */
export const PrimaryProjectAction: React.FC<{ project: ProjectWithRefs; isPipeline: boolean; mobileBar?: boolean; chaseOnly?: boolean }> = ({ project, isPipeline, mobileBar = false, chaseOnly = false }) => {
  const { t } = useTranslation('project');
  const may = usePermission();
  const canInvoice = may('create', 'salesInvoice') && !isPipeline;
  const receivables = useOverdueReceivables(project);
  if (!canInvoice) return null;
  if (receivables.data) {
    return <ProjectActionButton mobileBar={mobileBar} to={receivables.data.to}>{t('projectDetail.action.chasePayment', 'Chase payment')}</ProjectActionButton>;
  }
  // Pending reads show the slot's loading state (no label that could change); a failed read holds a disabled button. Permission still returns null above.
  if (receivables.isPending) return <ActionSlotLoading mobileBar={mobileBar} />;
  if (receivables.isError) {
    return <HeldActionButton mobileBar={mobileBar} unavailable>{chaseOnly ? t('projectDetail.action.chasePayment', 'Chase payment') : t('projectDetail.action.raiseInvoice', 'Raise invoice')}</HeldActionButton>;
  }
  if (chaseOnly) return null;
  return <RaiseInvoiceAction project={project} mobileBar={mobileBar} />;
};

const RaiseInvoiceAction: React.FC<{ project: ProjectWithRefs; mobileBar: boolean }> = ({ project, mobileBar }) => {
  const { t } = useTranslation('project');
  const finances = useProjectFinances(project.id);
  const billing = useProjectBilling(project.id);
  if (finances.isError || billing.isError) {
    return <HeldActionButton mobileBar={mobileBar} unavailable>{t('projectDetail.action.raiseInvoice', 'Raise invoice')}</HeldActionButton>;
  }
  if (finances.isPending || billing.isPending) return <ActionSlotLoading mobileBar={mobileBar} />;
  const lines = billing.data?.contractLines ?? [];
  const billableQuantity = lines.reduce((sum, line) => sum + line.allocations.reduce(
    (allocationSum, allocation) => allocationSum + (allocation.acceptedQuantity ?? 0) - allocation.claimedQuantity,
    0,
  ), 0);
  const contract = project.contract_value ?? 0;
  const remaining = Number(finances.data?.remaining_to_invoice ?? 0);
  const canRaise = lines.length > 0 ? billableQuantity > 0 : contract > 0 && remaining / contract >= 0.05;
  if (!canRaise) return null;
  return <ProjectActionButton mobileBar={mobileBar} to={`/projects/${project.id}/contract`}>{t('projectDetail.action.raiseInvoice', 'Raise invoice')}</ProjectActionButton>;
};

/** The action's slot while the reads that decide it are loading: the button's space, no label. */
const ActionSlotLoading: React.FC<{ mobileBar: boolean }> = ({ mobileBar }) => {
  const block = <span aria-busy="true" data-testid="primary-action" className={`block animate-pulse rounded-md bg-muted ${mobileBar ? 'h-11 w-full' : 'h-8 w-32'}`} />;
  return mobileBar
    ? (
      <>
        <div aria-hidden="true" className="h-20 md:hidden" />
        <MobileActionBar className="fixed inset-x-0 bottom-[var(--phone-nav-height)] z-20 border-t border-border bg-background px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 md:hidden">{block}</MobileActionBar>
      </>
    )
    : block;
};

/** The action's slot when a read it depends on failed: same label and size, disabled. */
const HeldActionButton: React.FC<{ mobileBar: boolean; unavailable: boolean; children: React.ReactNode }> = ({ mobileBar, unavailable, children }) => {
  const { t } = useTranslation('project');
  const button = (
    <Button variant="primary" size={mobileBar ? 'default' : 'sm'} className={mobileBar ? 'touch-target w-full' : undefined} disabled data-testid={unavailable ? 'primary-action' : undefined}>
      {children}
    </Button>
  );
  const held = unavailable
    ? <Tooltip content={t('projectDetail.billing.summary.unavailable', 'Billing summary is unavailable.')}>{button}</Tooltip>
    : <span aria-busy="true" data-testid="primary-action" className="inline-flex">{button}</span>;
  return mobileBar
    ? (
      <>
        <div aria-hidden="true" className="h-20 md:hidden" />
        <MobileActionBar className="fixed inset-x-0 bottom-[var(--phone-nav-height)] z-20 border-t border-border bg-background px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 md:hidden">{held}</MobileActionBar>
      </>
    )
    : held;
};

const ProjectActionButton: React.FC<{ mobileBar: boolean; to: string; children: React.ReactNode }> = ({ mobileBar, to, children }) => {
  const navigate = useNavigate();
  const button = (
    <Button variant="primary" size={mobileBar ? 'default' : 'sm'} className={mobileBar ? 'touch-target w-full' : undefined} onClick={() => navigate(to)} data-testid="primary-action">
      {children}
    </Button>
  );
  // UX AC2: on phone the primary lives in the bottom action bar; the shell's inset (which reads the
  // bar's published height) keeps page content clear of it, so no spacer here.
  return mobileBar
    ? <MobileActionBar className="fixed inset-x-0 bottom-[var(--phone-nav-height)] z-20 border-t border-border bg-background px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 md:hidden">{button}</MobileActionBar>
    : button;
};

export default ProjectSections;

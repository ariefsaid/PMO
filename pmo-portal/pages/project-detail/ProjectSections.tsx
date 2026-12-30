import React, { useCallback, useState, useEffect } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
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
import type { ProjectTabCounts } from '@/src/lib/db/projectTabCounts';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { seesEveryProjectBudget } from '@/src/auth/policy';
import { usePermission } from '@/src/auth/usePermission';
import { ProjectMoneyScopeContext } from '@/src/hooks/useProjectMoneyScope';
import { useProjectFinances } from '@/src/hooks/useProjectFinances';
import { useProjectBilling } from '@/src/hooks/useProgressBilling';
import {
  BudgetTab, BillingTab, ContractCascade, DocumentsTab, MaterialsTab, OrdersTab,
  IssuesTab, ProcurementTab, OverviewContent, TasksTab, WorkOrdersTab, preloadProjectTab,
} from './lazyProjectChunks';
import { useOverdueReceivables } from '@/src/hooks/useProjectPosition';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { useBudgetFirstContent } from './BudgetFirstContentContext';

import { AREAS, type Area } from '@/src/lib/projectDetailAreas';
import type { PhasePlannerRequest } from './ProjectBlocks';
import { useTerms } from '@/src/lib/i18n/terms';

import { afterPaintIdle } from '@/src/lib/afterPaintIdle';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { useDeferredRoutePreload } from '@/src/components/shell/useDeferredRoutePreload';

const ProjectActivity = lazyWithPreload(() => import('./ProjectActivity').then((m) => ({ default: m.ProjectActivity })));
const ProjectSideActivity = lazyWithPreload(() => import('./ProjectActivity').then((m) => ({ default: m.ProjectSideActivity })));

type Lens = 'money' | 'delivery';

function useLens(): Lens {
  const { realRole } = useEffectiveRole();
  // A Project Manager on a project not their own reads it like a role with no money (DD-R1125-14).
  if (!React.useContext(ProjectMoneyScopeContext)) return 'delivery';
  if (seesEveryProjectBudget(realRole)) return 'money';
  if (realRole === 'Project Manager') return 'money';
  return 'delivery';
}


interface Props {
  project: ProjectWithRefs;
  area: Area;
  setArea: (area: Area) => void;
  isPipeline: boolean;
  header: React.ReactNode;
  afterHeader?: React.ReactNode;
  /** A muted note at the end of the section tab row (the record's last update). */
  tabsEnd?: React.ReactNode;
  back?: { label: string; onBack: () => void };
  /** The overview's shared read has not answered: the shell shows, the overview content loads. */
  overviewPending?: boolean;
  /** The header's "Update phases", answered by the Overview's phase panel. */
  planner?: PhasePlannerRequest;
  /** Every tab's count, read with the page. A tab's own list replaces its count once it has answered (#2133). */
  tabCounts?: ProjectTabCounts;
}

type CountedArea = keyof ProjectTabCounts;

const Suspended: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <React.Suspense fallback={<div data-first-content="pending"><ListState variant="loading" rows={4} className="min-h-80" testId="project-detail-panel-loading" /></div>}>{children}</React.Suspense>
);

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

const preloadAreas = (next: Area[]) => next.forEach((area) => preloadProjectTab(area));

/** The project's areas as tabs under one header (owner pick A+C, #1402); activity opens from the Overview foot. */
const ProjectSections: React.FC<Props> = ({ project, area, setArea, isPipeline, header, afterHeader, tabsEnd, back, overviewPending = false, planner, tabCounts }) => {
  const lens = useLens();
  const firstContentReady = useAfterFirstData();
  const { ready: budgetContentReady } = useBudgetFirstContent();
  const preloadOnIntent = useDeferredRoutePreload(preloadAreas, firstContentReady);
  const { t } = useTranslation('project');
  const labels = useAreaLabels();
  const sectionsLabel = t('projectDetail.tabs.ariaLabel', 'Project sections');
  const areas = useVisibleAreas(isPipeline).filter((a) => a !== 'activity');
  const [loadedCounts, setLoadedCounts] = useState<{ projectId: string; values: Partial<Record<CountedArea, number | null>> }>(() => ({ projectId: project.id, values: {} }));
  const updateCount = useCallback((key: CountedArea, count: number | null) => {
    setLoadedCounts((current) => {
      const values = current.projectId === project.id ? current.values : {};
      // Until the tab's own list first answers, the count read with the page stays.
      if (values[key] === count || (count === null && values[key] === undefined)) return current;
      return { projectId: project.id, values: { ...values, [key]: count } };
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
    if (!budgetContentReady || (overviewPending && panel === 'overview')) return;
    return afterPaintIdle(() => setActivityProject(project.id));
  }, [overviewPending, panel, project.id, budgetContentReady]);
  useEffect(() => {
    // Another section readies Tasks, the most opened one, once its own content shows. Overview readies none: every section
    // together was a quarter of the page's code, for people who mostly open one (#2972). The pointer or the focus readies it.
    if (!firstContentReady || panel === 'overview') return;
    return afterPaintIdle(() => preloadProjectTab('tasks'));
  }, [project.id, panel, firstContentReady]);
  const items: TabItem<Area>[] = areas.map((a) => {
    if (a === 'procurement' || a === 'tasks' || a === 'issues' || a === 'documents') {
      return { value: a, label: labels[a], count: (currentCounts[a] === undefined ? tabCounts?.[a] : currentCounts[a]) ?? null, countPresentation: 'inline' };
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
    const target = event.target as HTMLElement;
    // A phone shows one button that opens a list of the sections, so reaching for that button readies them all.
    if (target.closest('[aria-haspopup="dialog"]')) { preloadOnIntent(areas.filter((a) => a !== panel)); return; }
    const prefix = `${tabId('project-detail', '')}`;
    const tab = target.closest('[role="tab"]');
    if (!tab || !tab.id.startsWith(prefix)) return;
    const next = tab.id.slice(prefix.length) as Area;
    preloadOnIntent([next]);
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
        tabsEnd={tabsEnd}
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
        phonePicker={{ title: t('projectDetail.tabs.pickerTitle', 'Project sections'), position: (index, total) => t('projectDetail.tabs.position', '{{index}} of {{total}}', { index, total }) }}
        sidePanel={<>{activityProject === project.id && <WhenNearViewport minHeight={0}><React.Suspense fallback={null}><ProjectSideActivity projectId={project.id} title={isPipeline ? t('projectDetail.activity.notesTitle', 'Notes and activity') : undefined} /></React.Suspense></WhenNearViewport>}</>}
      >
      <div role="tabpanel" id={tabPanelId('project-detail', panel)} aria-labelledby={tabId('project-detail', panel)} data-testid={tabPanelId('project-detail', panel)} className="pt-0">
        <Suspended>
          {panel === 'overview' && overviewPending
            // The waiting sections carry their real titles, so the page keeps its shape and a slow one names itself.
            ? <div data-testid="project-detail-panel-loading" data-first-content="pending" className="flex flex-col gap-[var(--space-panel-gap)]">
              {[t('projectDetail.money.positionTitle', 'Money position'), t('projectDetail.cost.title', 'Budget'), t('projectDetail.delivery.timelineTitle', 'Phase timeline')].map((title) => (
                <RecordSection key={title} title={title}><ListState variant="loading" rows={3} section={title} holdClass="min-h-24" /></RecordSection>
              ))}
            </div>
            : panel === 'overview'
            ? <OverviewContent project={project} isPipeline={isPipeline} onOpen={setArea} lens={lens} planner={planner} />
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
  const block = <span aria-busy="true" data-testid="primary-action" className={`block skel rounded-md bg-muted ${mobileBar ? 'h-11 w-full' : 'h-8 w-32'}`} />;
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

import { BudgetFirstContentProvider } from './BudgetFirstContent';
import { useBudgetFirstContent } from './BudgetFirstContentContext';
import { usePermission } from '@/src/auth/usePermission';
import { ProjectStatementCatalogueProvider } from './ProjectStatementCatalogue';
import { companyDisplayName } from '@/src/lib/companyDisplayName';
import { pickClassification } from '@/src/lib/projectClassification';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useLocation, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ProgressBar } from '@/src/components/blocks/figures';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell';
import { useProjectMutations, useProject } from '@/src/hooks/useProjects';
import { projectStatusGroup } from '@/src/lib/db/projectTransitions';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { withTabSwitchNavState } from '@/src/lib/tabSwitchNav';
import type { ProjectHeaderInput } from '@/src/lib/db/projects';
import { useAgentContextPublisher } from '@/src/lib/agent/context/useAgentContext';
import { useListReturn } from '@/src/hooks/useListReturn';
import { trackProjectTabViewed } from '@/src/lib/analytics';
import { useMilestones } from '@/src/hooks/useMilestones';
import { useProjectOverviewRead } from '@/src/hooks/useProjectOverviewRead';
import { useTasks } from '@/src/hooks/useTasks';
import { useProjectBudgetPositions } from '@/src/hooks/useProjectBudgetPositions';
import { useProjectOrdersTable } from '@/src/hooks/useProjectOrdersTable';
import { useRecordHistory } from '@/src/hooks/useRecordHistory';
import { ContractBatchProvider, useContractBatch } from '@/src/hooks/useContractBatch';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { ProjectMoneyScopeContext, useMayViewProjectMoney, useProjectMoneyInScope } from '@/src/hooks/useProjectMoneyScope';
import { completionPct, formatDay, formatDayRange } from '@/src/lib/format';
import { formatRelativeTime } from '@/src/lib/relativeTime';
import ProjectDetailHeader from './ProjectDetailHeader';
import { ProjectBudgetFigures } from './ProjectBudgetFigures';
import { HeaderFact } from './HeaderFact';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { RecordHolderLine } from '@/src/components/templates/RecordHolderLine';
import { useFeature } from '@/src/auth/useFeature';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { projectLateDays } from '@/src/lib/projects/projectHealth';
import ProjectSections, { PrimaryProjectAction } from './ProjectSections';
import { areaFromParam, type Area } from './projectDetailAreas';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const DealBand = React.lazy(() => import('../sales/DealBand'));
const StageHistory = React.lazy(() => import('./StageHistory'));
const ProjectFormModal = React.lazy(() => import('../../components/ProjectFormModal'));
const ProjectDetailRail = React.lazy(() => import('./ProjectDetailRail'));
const ProjectPerformancePrefetch = React.lazy(() => import('./ProjectPerformance').then((m) => ({ default: m.ProjectPerformancePrefetch })));
const ProjectActivityDrawer = React.lazy(() => import('./ProjectActivity').then((m) => ({ default: m.ProjectActivityDrawer })));

/** Start the visible Orders table read while its panel chunk loads. */
const ProjectOrdersReadAhead: React.FC<{ projectId: string }> = ({ projectId }) => {
  useProjectOrdersTable(projectId, true);
  return null;
};

export const ProjectHeaderFacts: React.FC<{ project: ProjectWithRefs; showBudgetFigures: boolean; /** The held line above already names the manager (phone). */ managerNamed?: boolean }> = ({ project, showBudgetFigures, managerNamed = false }) => {
  const { ready: secondaryReady } = useBudgetFirstContent();
  const { t } = useTranslation('project');
  const orgToday = useOrgToday();
  const canViewBudgetFigures = useMayViewProjectMoney();
  const phases = useMilestones(secondaryReady ? project.id : '');
  const milestones = phases.data ?? [];
  const totalWeight = milestones.reduce((sum, phase) => sum + phase.weight, 0);
  const progress = totalWeight > 0
    ? completionPct(milestones.reduce((sum, phase) => sum + phase.weight * phase.effective_pct, 0) / totalWeight)
    : null;
  const manager = project.pm?.full_name;
  const statusGroup = projectStatusGroup(project.status as never);
  const isDeliveryProject = statusGroup === 'onHand' || statusGroup === 'internal';
  const dates = project.start_date || project.end_date
    ? formatDayRange(project.start_date, project.end_date)
    : t('projectDetail.facts.noDates', 'Dates not set');
  // The facts line (muted, one step under the identity line): facts joined by one middle dot on a wide
  // desktop, plain 16px gaps where the line can wrap (below xl), so no dot is left hanging at a line end.
  // "Updated" is system information, so it sits at the right end.
  const lateDays = projectLateDays(project, orgToday);
  const facts = [
    manager && !managerNamed && (
      <HeaderFact stacked key="manager" label={t('projects:filterBuilder.manager', 'Project manager')} title={manager}>{manager}</HeaderFact>
    ),
    <HeaderFact stacked key="dates" className={managerNamed ? 'col-span-full' : undefined} label={t('projectDetail.facts.datesLabel', 'Dates')}
      caption={lateDays !== null && lateDays > 0 ? <span className="text-warning-foreground">{t('projectDetail.header.pastEnd', { count: lateDays, defaultValue_one: '{{count}} day past end date', defaultValue_other: '{{count}} days past end date' })}</span> : undefined}>
      <span className="md:whitespace-nowrap">{dates}</span>
    </HeaderFact>,
    // L6: the contract value lives once on the screen — in Money position (Overview) / Contract & billing.
    progress !== null && (
      <Tooltip key="progress" content={t('projectDetail.facts.progressTooltip', 'Weighted average of phase completion using each phase weight; source: project phase plan. Phase progress is not billable quantity.')}>
        <span tabIndex={0} className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs font-medium text-muted-foreground">{t('projectDetail.facts.progress', 'Progress')}</span>
          <ProgressBar value={progress} tone={progress >= 100 ? 'success' : 'primary'} showValue compact className="[&>span:last-child]:min-w-0 [&>span:last-child]:text-left [&>span:last-child]:text-control [&>span:last-child]:font-semibold [&>span:last-child]:text-foreground" aria-label={t('projectDetail.facts.progressAria', 'Project progress {{percent}}%', { percent: progress })} />
        </span>
      </Tooltip>
    ),
    phases.isPending && <HeaderFact stacked key="progress-loading" label={t('projectDetail.facts.progress', 'Progress')}>{t('projectDetail.facts.progressLoading', 'Progress loading')}</HeaderFact>,
    showBudgetFigures && canViewBudgetFigures && isDeliveryProject && (
      <ProjectBudgetFigures key="budget" project={project} enabled={secondaryReady} stacked className="max-w-full" />
    ),
  ].filter(Boolean);
  return (
    <section data-testid="project-facts-line" aria-label={t('projectDetail.facts.ariaLabel', 'Project facts')} className="grid w-full min-w-0 grid-cols-2 gap-x-4 gap-y-3 text-control sm:grid-cols-4">
      {facts.map((fact, i) => <React.Fragment key={i}>{fact}</React.Fragment>)}
    </section>
  );
};

/** The four header facts as waiting blocks, so the header keeps its height while the overview read runs. */
const ProjectHeaderFactsPending: React.FC<{ managerNamed?: boolean }> = ({ managerNamed = false }) => {
  const { t } = useTranslation('project');
  const labels = [t('projects:filterBuilder.manager', 'Project manager'), t('projectDetail.facts.datesLabel', 'Dates'), t('projectDetail.facts.progress', 'Progress'), t('projects:columns.budgetUsed', 'Budget used')].slice(managerNamed ? 1 : 0);
  return (
    <section data-testid="project-facts-pending" aria-busy="true" className="grid w-full min-w-0 grid-cols-2 gap-x-4 gap-y-3 text-control sm:grid-cols-4">
      {labels.map((label) => <HeaderFact stacked key={label} label={label} className={managerNamed && label === labels[0] ? 'col-span-full' : undefined}><Skeleton aria-hidden="true" className="h-5 w-24" /></HeaderFact>)}
    </section>
  );
};

/** "Updated 5 days ago", on the same row as the incidents link under the header facts. */
const ProjectUpdated: React.FC<{ project: ProjectWithRefs }> = ({ project }) => {
  const { t } = useTranslation('project');
  if (!project.last_update) return null;
  return (
    <span className="text-xs">
      <Tooltip content={t('projectDetail.facts.updatedTooltip', 'Last updated on {{date}}.', { date: formatDay(project.last_update) })}>
        <time tabIndex={0} dateTime={project.last_update} className="whitespace-nowrap text-muted-foreground">
          {t('projectDetail.facts.updated', 'Updated {{when}}', { when: formatRelativeTime(project.last_update) })}
        </time>
      </Tooltip>
    </span>
  );
};

/**
 * The on-hand project's sales-history doorway (AC-PSH-013): a collapsed disclosure around the stage
 * history. It lives in the header's Project details panel (#design-1115), so it costs the page no
 * band above the tabs on any width and every tab's work starts right under the header.
 *
 * AC-PERF-002 (plan Step 1b): the stage-entries read is the disclosure's, not the page's — StageHistory
 * mounts on the FIRST open (react-query caches it for later opens). Closed, it costs zero reads; the
 * first open trades a moment of loading for that, acceptable inside a closed disclosure.
 */
const SalesHistoryDisclosure: React.FC<{ projectId: string; className: string }> = ({ projectId, className }) => {
  const { t } = useTranslation('project');
  const [opened, setOpened] = useState(false);
  return (
    <details
      className={className}
      onToggle={(event) => {
        if ((event.target as HTMLDetailsElement).open) setOpened(true);
      }}
    >
      <summary className="cursor-pointer text-sm font-semibold">{t('projectDetail.stageHistory.salesHistory', 'Sales history')}</summary>
      <div className="pt-2">{opened && <React.Suspense fallback={<ListState variant="loading" rows={2} />}><StageHistory projectId={projectId} hideHeading /></React.Suspense>}</div>
    </details>
  );
};

/**
 * Route shell for `/projects/:projectId[/:tab]`, the one detail route for a project at every stage
 * (ADR-0021). Header, then the project's areas as tabs (#1402): Overview · Budget · Procurement · Tasks ·
 * Contract & billing · Documents. Old `work-orders`/`billing`/`history` links land on their merged area.
 * A pipeline deal gets the deal banner above the tabs. Activity opens in a drawer from the Overview foot.
 */
const ProjectDetailBody: React.FC = () => {
  const { ready: budgetContentReady } = useBudgetFirstContent();
  const may = usePermission();
  const incidentsOn = useFeature('incidents');
  const phone = !useIsDesktop(640);
  const { projectId = '', tab: tabParam } = useParams<{ projectId: string; tab?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation('project');
  const area = areaFromParam(tabParam);
  const activityEntry = area === 'activity';
  const [activityOpen, setActivityOpen] = useState(activityEntry);
  useEffect(() => { if (activityEntry) setActivityOpen(true); }, [activityEntry, projectId]);
  const afterFirstData = useAfterFirstData();
  // The drawer can show history before the project shell exists. The shared query also lets the
  // drawer reuse the navigation prefetch instead of reading the first history page again.
  const history = useRecordHistory({ entityType: 'project', entityId: projectId, includeChildren: true, enabled: activityEntry });
  const secondaryReady = !activityEntry || !activityOpen || afterFirstData;
  const {
    data: project,
    isPending,
    isError: projectError,
    refetch: refetchProject,
  } = useProject(projectId, secondaryReady);
  // F4: the work-order form's tax setup link asks for the contract-value editor, the one place
  // the project's tax fields live. Consume the request once, so closing the editor does not reopen it.
  const [searchParams, setSearchParams] = useSearchParams();
  const [editValueRequest, setEditValueRequest] = useState(0);
  const editRequestConsumed = useRef(false);
  useEffect(() => {
    if (searchParams.get('edit') !== 'contract-value' || editRequestConsumed.current) return;
    editRequestConsumed.current = true;
    setEditValueRequest((count) => count + 1);
    const next = new URLSearchParams(searchParams);
    next.delete('edit');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);
  // AC-PERF-007/008: the Overview's summaries arrive in one request, in parallel with the project; leaf hooks mount
  // only after it settles (success or error), so they find seeded data or fall back to their own reads.
  const showsOverview = area === 'overview' || area === 'activity';
  const overview = useProjectOverviewRead(projectId, showsOverview && secondaryReady);
  const moneyInScope = useProjectMoneyInScope(project ?? { id: projectId });
  const contractBatchEnabled = area === 'contract' && Boolean(project) && moneyInScope && may('view', 'salesInvoice');
  const contractBatch = useContractBatch(projectId, contractBatchEnabled);
  const contractBatchPending = area === 'contract' && (!project || (contractBatchEnabled && contractBatch.isPending));
  // The Tasks tab only needs the route ID, so start its shared read with the project record.
  useTasks(projectId, { tab: true, enabled: area === 'tasks' && secondaryReady });
  // Other tabs start the shared position with the project; Budget waits until its lines paint.
  useProjectBudgetPositions(projectId && secondaryReady && budgetContentReady && (!showsOverview || !overview.isPending) && !contractBatchPending ? [projectId] : []);
  const { updateHeader } = useProjectMutations();
  const pipelineGroup = project ? projectStatusGroup(project.status as never) : null;
  const isPipelineRecord = pipelineGroup === 'pipeline' || pipelineGroup === 'lost';
  const primaryActionAllowed = moneyInScope && area === 'overview';
  const chaseOnly = area === 'contract';
  const { toast } = useToast();
  const [editOpen, setEditOpen] = useState(false);

  // FR-AXP-021 (Track C): publish the loaded record to the live agent context so a
  // follow-up like "summarize this" grounds to the viewed project — grounding only
  // (NFR-AXP-SEC-003), never an authorization signal. Cleared on unmount/navigate.
  const { setEntity } = useAgentContextPublisher();
  // Publish before paint. Combined with AgentContextProvider's ref-backed snapshot,
  // this closes both sides of the first-turn race: late publication and stale readers.
  useLayoutEffect(() => {
    if (!project) return;
    setEntity({ type: 'project', id: project.id, label: project.name });
    return () => setEntity(undefined);
  }, [project, setEntity]);

  const setArea = useCallback((next: Area) => {
    trackProjectTabViewed(next);
    // #682: keep the captured list-return context; #879: an in-page tab switch keeps focus in the tab bar.
    navigate(`/projects/${projectId}${next === 'overview' ? '' : `/${next}`}`, { replace: true, state: withTabSwitchNavState(location.state) });
  }, [navigate, projectId, location.state]);

  // Back to the Projects index (AC-NAV-007/AC-LRC-003): `returnToList` navigates to the
  // captured Projects list URL when the record was opened from a narrowed list, and falls
  // back to the bare index with clean state for a direct/copied link. The desktop parent
  // breadcrumb reads the same context via App.tsx's `contextualListReturnNavigation`.
  const { returnToList } = useListReturn({ list: 'projects' });
  const { returnToList: returnToSales } = useListReturn({ list: 'sales' });
  const goBack = () => {
    if (location.key !== 'default') {
      navigate(-1);
      return;
    }
    if (isPipelineRecord) returnToSales('sales');
    else returnToList('projects');
  };

  const openEditProject = () => setEditOpen(true);
  const closeEditProject = () => setEditOpen(false);

  const saveProjectHeader = async (id: string, input: ProjectHeaderInput) => {
    await updateHeader.mutateAsync({ id, input });
    toast(t('projectDetail.toast.projectUpdated', 'Project updated'), input.name, 'success');
    closeEditProject();
  };

  const onProjectEditError = (err: unknown) => {
    const { headline, detail } = classifyMutationError(err);
    toast(headline, detail, 'warning');
  };

  const activityDrawer = activityEntry ? (
    <ProjectMoneyScopeContext.Provider value={moneyInScope}>
      <React.Suspense fallback={<ListState variant="loading" rows={2} />}><ProjectActivityDrawer open={activityOpen} projectId={projectId} onClose={() => setActivityOpen(false)} referencesReady={afterFirstData && !overview.isLoading} /></React.Suspense>
    </ProjectMoneyScopeContext.Provider>
  ) : null;
  const loadingView = (
    // The history request can finish before the drawer chunk mounts. Only its rendered
    // result can release the opening gate, never this heading behind the drawer.
    <div data-first-content={!secondaryReady ? 'pending' : undefined}>
      {activityEntry && !history.isPending ? (
        <h1>{t('projectDetail.activity.title', 'Activity')}</h1>
      ) : <>
        <BackBar label={isPipelineRecord ? t('common:shell.nav.sales', 'Sales Pipeline') : t('projectDetail.backToProjects', 'Projects')} phoneOnly onBack={goBack} />
        {/* O18: the page keeps a level-one heading while the project loads. */}
        <h1 className="sr-only">{t('projectDetail.loadingTitle', 'Loading project')}</h1>
        <ListState variant="loading" shape="detail" loadingLabel={t('projectDetail.loadingTitle', 'Loading project')} rows={6} />
      </>}
    </div>
  );
  // The shell (header, tabs) renders with the project alone; only the Overview content waits for its read, so a
  // tab change never swaps the page for a skeleton (it would unmount the tablist and drop focus).

  if (!project) {
    if (isPending) return <>{loadingView}{activityDrawer}</>;
    // #695: absence cannot be claimed from a FAILED read. A by-id fetch that errored says nothing
    // about whether the record exists, so it is a load error with Retry - never "not found".
    if (projectError) {
      return (
        <>
          <BackBar label={isPipelineRecord ? t('common:shell.nav.sales', 'Sales Pipeline') : t('projectDetail.backToProjects', 'Projects')} phoneOnly onBack={goBack} />
          <ListState
            variant="error"
            titleAsPageHeading
            title={t('projectDetail.loadError.title', 'This project could not be loaded.')}
            sub={t('projectDetail.loadError.sub', 'The request failed. Check your connection and try again.')}
            retryLabel={t('projectDetail.loadError.retry', 'Retry')}
            onRetry={() => {
              void refetchProject();
            }}
          />
        </>
      );
    }
    return (
      <>
        <BackBar label={isPipelineRecord ? t('common:shell.nav.sales', 'Sales Pipeline') : t('projectDetail.backToProjects', 'Projects')} phoneOnly onBack={goBack} />
        <ListState
          variant="empty"
          icon="inbox"
          titleAsPageHeading
          title={t('projectDetail.notFound.title', 'Project not found')}
          sub={t(
            'projectDetail.notFound.sub',
            "This project does not exist or you don't have access to it. Use Back to Projects to return.",
          )}
        />
      </>
    );
  }

  // One header band (#design-1115): title, status and late pill, the facts row and the actions,
  // with the tabs directly under it. Sales history sits in the Project details panel.
  // Phone: the facts, the held line and the last update stay on Overview. Every other tab keeps the name, the status
  // and the tabs, so its own work starts on the first screen.
  const holderName = isPipelineRecord ? undefined : project.pm?.full_name?.trim() || undefined;
  const brief = phone && !showsOverview;
  const managerNamed = phone && Boolean(holderName);
  const header = (
    <>
      <ProjectDetailHeader project={project} metaEnd={isPipelineRecord || brief ? undefined : <span className="sm:hidden" data-testid="project-updated-phone"><ProjectUpdated project={project} /></span>} holder={!holderName || brief ? undefined : <RecordHolderLine holder={holderName} role={t('projectDetail.header.holderRole', 'project manager')} onHistory={() => setActivityOpen(true)} />} incidentsHref={isPipelineRecord || !incidentsOn ? undefined : `/incidents?project=${encodeURIComponent(project.id)}`} onEditProject={openEditProject} editIsPrimary={area === 'overview'} compact editValueRequest={editValueRequest}
        primaryAction={primaryActionAllowed ? <PrimaryProjectAction project={project} isPipeline={isPipelineRecord} chaseOnly={chaseOnly} /> : undefined}
        facts={brief ? undefined : (showsOverview && overview.isPending) || contractBatchPending ? <ProjectHeaderFactsPending managerNamed={managerNamed} /> : <ProjectHeaderFacts project={project} showBudgetFigures managerNamed={managerNamed} />}
        detailsFacts={undefined}
        menuContent={(
          <>
            <React.Suspense fallback={<ListState variant="loading" rows={2} />}><ProjectDetailRail project={project} detailsOnly /></React.Suspense>
            {pipelineGroup === 'onHand' && <SalesHistoryDisclosure projectId={project.id} className="px-1 pt-3" />}
          </>
        )} />
    </>
  );

  return (<>
    <ProjectMoneyScopeContext.Provider value={moneyInScope}>
    <div data-first-content={!secondaryReady ? 'pending' : undefined}>
      {area === 'orders' && !isPipelineRecord && moneyInScope && may('view', 'workOrder') && <ProjectOrdersReadAhead projectId={project.id} />}
      {/* #735: the top-bar breadcrumb hides its parent crumbs at <= 920px, so the record shows the in-page BackBar there. */}
      {!isPipelineRecord && showsOverview && <React.Suspense fallback={null}><ProjectPerformancePrefetch projectId={project.id} /></React.Suspense>}
      <ProjectStatementCatalogueProvider projectId={project.id} enabled={showsOverview && moneyInScope && may('view', 'salesInvoice')}>
        <ContractBatchProvider projectId={project.id} enabled={area === 'contract'}><ProjectSections
          project={project}
          area={area}
          setArea={setArea}
          isPipeline={isPipelineRecord}
          header={header}
          afterHeader={isPipelineRecord ? <div className="my-6"><React.Suspense fallback={<ListState variant="loading" rows={2} />}><DealBand project={project} onEditValue={pipelineGroup === 'pipeline' && moneyInScope && may('editContractValue', 'project', { record: { status: project.status } }) ? () => setEditValueRequest((count) => count + 1) : undefined} /></React.Suspense></div> : undefined}
          tabsEnd={isPipelineRecord ? undefined : <span className="max-sm:hidden"><ProjectUpdated project={project} /></span>}
          back={{ label: isPipelineRecord ? t('common:shell.nav.sales', 'Sales Pipeline') : t('projectDetail.backToProjects', 'Projects'), onBack: goBack }}
          overviewPending={overview.isLoading}
          openExternalActivity={activityEntry ? () => setActivityOpen(true) : undefined}
        /></ContractBatchProvider>
      </ProjectStatementCatalogueProvider>
      {editOpen && (
        <React.Suspense fallback={<ListState variant="loading" rows={2} />}>
        <ProjectFormModal
          mode="editHeader"
          initial={{
            ...pickClassification(project),
            id: project.id,
            status: project.status,
            name: project.name,
            short_name: project.short_name,
            code: project.code,
            client_id: project.client_id,
            project_manager_id: project.project_manager_id,
            deputy_manager_id: project.deputy_manager_id ?? null,
            clientName: project.client ? companyDisplayName(project.client) : null,
            end_client_id: project.end_client_id,
            endClientName: project.end_client ? companyDisplayName(project.end_client) : null,
            pmName: project.pm?.full_name ?? null,
            start_date: project.start_date,
            end_date: project.end_date,
            receipt_withholding_article: project.receipt_withholding_article as 'pph23' | 'pph4_2' | null,
          }}
          onClose={closeEditProject}
          onSave={saveProjectHeader}
          onError={onProjectEditError}
        />
        </React.Suspense>
      )}
    </div>
    </ProjectMoneyScopeContext.Provider>
    {activityDrawer}
    </>
  );
};

const ProjectDetail: React.FC = () => {
  const { projectId, tab } = useParams<{ projectId: string; tab?: string }>();
  const budget = areaFromParam(tab) === 'budget';
  return <BudgetFirstContentProvider projectId={projectId ?? ''} budget={budget}><ProjectDetailBody /></BudgetFirstContentProvider>;
};

export default ProjectDetail;

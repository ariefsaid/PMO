import { BudgetFirstContentProvider } from './BudgetFirstContent';
import { useBudgetFirstContent } from './BudgetFirstContentContext';
import { usePermission } from '@/src/auth/usePermission';
import { ProjectStatementCatalogueProvider } from './ProjectStatementCatalogue';
import { companyDisplayName } from '@/src/lib/companyDisplayName';
import { pickClassification } from '@/src/lib/projectClassification';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { useParams, useNavigate, useLocation, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { FigureContent, ProgressBar, TaxBasisLabel } from '@/src/components/blocks/figures';
import FxEquivalent from '@/src/components/fx/FxEquivalent';
import { useEffectiveRole } from '@/src/auth/impersonation';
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
import { useProjectTabCounts } from '@/src/hooks/useProjectTabCounts';
import { useTasks } from '@/src/hooks/useTasks';
import { useProjectBudgetPositions } from '@/src/hooks/useProjectBudgetPositions';
import { useProjectOrdersTable } from '@/src/hooks/useProjectOrdersTable';
import { useRecordHistory } from '@/src/hooks/useRecordHistory';
import { ContractBatchProvider, useContractBatch } from '@/src/hooks/useContractBatch';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { ProjectMoneyScopeContext, useMayViewProjectMoney, useProjectMoneyInScope } from '@/src/hooks/useProjectMoneyScope';
import { completionPct, formatDay, formatDayRange, formatTableMoney, formatTileMoney } from '@/src/lib/format';
import { formatRelativeTime } from '@/src/lib/relativeTime';
import ProjectDetailHeader, { hasFinanceView } from './ProjectDetailHeader';
import { HeaderFact } from './HeaderFact';
import { AwaitingFacts, AwaitingHolderLine, AwaitingNotice, ConfirmContractValueAction, useAwaitingViewer } from './ContractValueAwaiting';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { RecordHolderLine } from '@/src/components/templates/RecordHolderLine';
import { useFeature } from '@/src/auth/useFeature';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { projectLateDays } from '@/src/lib/projects/projectHealth';
import ProjectSections, { PrimaryProjectAction } from './ProjectSections';
import { areaFromParam, type Area } from '@/src/lib/projectDetailAreas';
import { ProjectActivityDrawer } from './lazyProjectChunks';
import type { RecordMenuItem } from '@/src/components/templates/RecordMenu';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const DealBand = lazyWithPreload(() => import('../sales/DealBand'));
const StageHistory = lazyWithPreload(() => import('./StageHistory'));
const ProjectFormModal = lazyWithPreload(() => import('../../components/ProjectFormModal'));
const ProjectDetailRail = lazyWithPreload(() => import('./ProjectDetailRail'));
const ProjectPerformancePrefetch = lazyWithPreload(() => import('./ProjectPerformance').then((m) => ({ default: m.ProjectPerformancePrefetch })));

/** Start the visible Orders table read while its panel chunk loads. */
const ProjectOrdersReadAhead: React.FC<{ projectId: string }> = ({ projectId }) => {
  useProjectOrdersTable(projectId, true);
  return null;
};

/** On a phone the dates take the last row, with their label beside them, so the attention list starts higher. */
const DATES_ON_PHONE = 'max-sm:order-last max-sm:col-span-full max-sm:flex-row max-sm:flex-wrap max-sm:items-baseline max-sm:gap-x-2';

export const ProjectHeaderFacts: React.FC<{ project: ProjectWithRefs; /** The contract value belongs to a delivery project; a deal shows it in its own band. */ showContract: boolean; /** The held line above already names the manager. */ managerNamed?: boolean; /** Opens the contract value editor, for the roles that may change it. */ onEditValue?: () => void }> = ({ project, showContract, managerNamed = false, onEditValue }) => {
  const { ready: secondaryReady } = useBudgetFirstContent();
  const { t } = useTranslation('project');
  const orgToday = useOrgToday();
  const canViewMoney = useMayViewProjectMoney();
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
    <HeaderFact stacked key="dates" className={managerNamed ? DATES_ON_PHONE : undefined} label={t('projectDetail.facts.datesLabel', 'Dates')}
      caption={lateDays !== null && lateDays > 0 ? <span className="text-warning-foreground">{t('projectDetail.header.pastEnd', { count: lateDays, defaultValue_one: '{{count}} day past end date', defaultValue_other: '{{count}} days past end date' })}</span> : undefined}>
      <span className="md:whitespace-nowrap">{dates}</span>
    </HeaderFact>,
    progress !== null && (
      <Tooltip key="progress" content={t('projectDetail.facts.progressTooltip', 'Weighted average of phase completion using each phase weight; source: project phase plan. Phase progress is not billable quantity.')}>
        <span tabIndex={0} className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs font-medium text-muted-foreground">{t('projectDetail.facts.progress', 'Progress')}</span>
          <ProgressBar value={progress} tone={progress >= 100 ? 'success' : 'primary'} showValue compact className="[&>span:last-child]:min-w-0 [&>span:last-child]:text-left [&>span:last-child]:text-control [&>span:last-child]:font-semibold [&>span:last-child]:text-foreground" aria-label={t('projectDetail.facts.progressAria', 'Project progress {{percent}}%', { percent: progress })} />
        </span>
      </Tooltip>
    ),
    phases.isPending && <HeaderFact stacked key="progress-loading" label={t('projectDetail.facts.progress', 'Progress')}>{t('projectDetail.facts.progressLoading', 'Progress loading')}</HeaderFact>,
    showContract && canViewMoney && isDeliveryProject && (
      <HeaderFact stacked key="contract" label={t('projectDetail.money.contract', 'Contract')}
        caption={project.contract_value == null
          ? t('projectDetail.money.contractUnavailable', 'Contract value is not recorded.')
          : <>
            {/* The money panel and the Contract section read without tax, so a value that holds tax says so. */}
            {project.tax_treatment === 'inclusive' && <TaxBasisLabel treatment={project.tax_treatment} showDetails={false} className="block text-xs text-muted-foreground" />}
            <FxEquivalent amount={project.contract_value} currency={project.currency} date={project.contract_date} compact />
          </>}>
        <span className="inline-flex flex-wrap items-baseline gap-x-2">
          <span data-testid="contract-value-amount" className="tabular-nums">{project.contract_value == null ? '—'
            : <FigureContent value={formatTileMoney(project.contract_value, project.currency) ?? '—'} exactValue={formatTableMoney(project.contract_value, project.currency) ?? undefined} />}</span>
          {onEditValue && <button type="button" onClick={onEditValue} className="hit-target touch-target text-sm font-medium text-primary-text hover:underline max-sm:hidden">{t('projectDetail.header.changeValueShort', 'Change value')}</button>}
        </span>
      </HeaderFact>
    ),
  ].filter(Boolean);
  return (
    <section data-testid="project-facts-line" aria-label={t('projectDetail.facts.ariaLabel', 'Project facts')} className="grid w-full min-w-0 grid-cols-2 gap-x-4 gap-y-3 text-control sm:grid-cols-3">
      {facts.map((fact, i) => <React.Fragment key={i}>{fact}</React.Fragment>)}
    </section>
  );
};

/** The header facts as waiting blocks, so the header keeps its height while the overview read runs. */
const ProjectHeaderFactsPending: React.FC<{ managerNamed?: boolean }> = ({ managerNamed = false }) => {
  const { t } = useTranslation('project');
  const labels = [t('projects:filterBuilder.manager', 'Project manager'), t('projectDetail.facts.datesLabel', 'Dates'), t('projectDetail.facts.progress', 'Progress'), t('projectDetail.money.contract', 'Contract')].slice(managerNamed ? 1 : 0);
  return (
    <section data-testid="project-facts-pending" aria-busy="true" className="grid w-full min-w-0 grid-cols-2 gap-x-4 gap-y-3 text-control sm:grid-cols-3">
      {labels.map((label) => <HeaderFact stacked key={label} label={label} className={managerNamed && label === labels[0] ? DATES_ON_PHONE : undefined}><Skeleton aria-hidden="true" className="h-5 w-24" /></HeaderFact>)}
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
  // The header's History opens the same drawer on any section; it stays mounted so closing returns focus to the button.
  const [historyAsked, setHistoryAsked] = useState(false);
  const afterFirstData = useAfterFirstData();
  // The drawer can show history before the project shell exists. The shared query also lets the
  // drawer reuse the navigation prefetch instead of reading the first history page again.
  const history = useRecordHistory({ entityType: 'project', entityId: projectId, includeChildren: true, enabled: activityEntry });
  const secondaryReady = !activityEntry || !activityOpen || afterFirstData;
  // The page behind the drawer is read once the history has answered, and drawn once the drawer has arrived (#3757).
  const readsReady = secondaryReady || !history.isPending;
  const {
    data: project,
    isPending,
    isError: projectError,
    refetch: refetchProject,
  } = useProject(projectId, readsReady);
  const [drawnBefore] = useState(Boolean(project));
  // F4: the work-order form's tax setup link asks for the contract-value editor, the one place
  // the project's tax fields live. Consume the request once, so closing the editor does not reopen it.
  const [searchParams, setSearchParams] = useSearchParams();
  const [editValueRequest, setEditValueRequest] = useState(0);
  const { realRole } = useEffectiveRole();
  /** A deal's outcomes on a phone: the band offers them, the header's one menu shows them. */
  const [dealMenuItems, setDealMenuItems] = useState<RecordMenuItem[]>([]);
  const [plannerRequested, setPlannerRequested] = useState(false);
  const plannerOpened = useCallback(() => setPlannerRequested(false), []);
  /** Counts the closings of the phase form: the header then takes the focus back to its "Update phases". */
  const [plannerClosings, setPlannerClosings] = useState(0);
  const plannerClosed = useCallback(() => setPlannerClosings((count) => count + 1), []);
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
  const overview = useProjectOverviewRead(projectId, showsOverview && readsReady);
  const moneyInScope = useProjectMoneyInScope(project ?? { id: projectId });
  const tabCounts = useProjectTabCounts(projectId, moneyInScope, readsReady);
  // #3708: while the contract value waits, the header carries the contract, who confirms it and the confirm action.
  const awaiting = useAwaitingViewer(project);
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

  const planner = useMemo(() => ({ requested: plannerRequested, onOpened: plannerOpened, onClosed: plannerClosed }), [plannerRequested, plannerOpened, plannerClosed]);

  const openEditProject = () => setEditOpen(true);
  const closeEditProject = () => setEditOpen(false);

  const saveProjectHeader = async (id: string, input: ProjectHeaderInput, opened?: Partial<ProjectHeaderInput>) => {
    await updateHeader.mutateAsync({ id, input, opened });
    toast(t('projectDetail.toast.projectUpdated', 'Project updated'), input.name, 'success');
    closeEditProject();
  };

  const onProjectEditError = (err: unknown) => {
    const { headline, detail } = classifyMutationError(err);
    toast(headline, detail, 'warning');
  };

  const activityDrawer = activityEntry || historyAsked ? (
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

  if (!project || (!secondaryReady && !drawnBefore)) {
    if (isPending || project) return <>{loadingView}{activityDrawer}</>;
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
  const managerNamed = Boolean(holderName);
  const mayEditValue = !isPipelineRecord && moneyInScope && hasFinanceView(realRole) && may('editContractValue', 'project', { record: { status: project.status } });
  const readsDailyProfit = !isPipelineRecord && moneyInScope && may('view', 'salesInvoice');
  const updatePhases = isPipelineRecord || brief ? undefined : () => { if (!showsOverview) setArea('overview'); setPlannerRequested(true); };
  const openHistory = () => { setHistoryAsked(true); setActivityOpen(true); };
  const header = (
    <>
      <ProjectDetailHeader project={project} holder={brief || !(awaiting || holderName) ? undefined : <div className="[&>div]:max-sm:flex-row">{awaiting ? <AwaitingHolderLine viewer={awaiting} onHistory={openHistory} /> : <RecordHolderLine holder={holderName} role={t('projectDetail.header.holderRole', 'project manager')} onHistory={openHistory} />}</div>} incidentsHref={isPipelineRecord || !incidentsOn ? undefined : `/incidents?project=${encodeURIComponent(project.id)}`} onEditProject={openEditProject} editIsPrimary={area === 'overview'} compact editValueRequest={editValueRequest} onUpdatePhases={updatePhases} phasesFocusRequest={plannerClosings}
        // Overview reads every fact of the health pill, so one it does not hold yet is on its way. Another tab reads only some.
        healthReads={showsOverview || !afterFirstData || !budgetContentReady || contractBatchPending ? 'opening' : 'settled'}
        notice={awaiting && !brief ? <AwaitingNotice project={project} viewer={awaiting} /> : undefined}
        // An invoice cannot be raised while the value waits, so the confirm action takes the slot, for the person who may confirm.
        primaryAction={awaiting ? (awaiting === 'confirmer' && !brief ? <ConfirmContractValueAction project={project} /> : undefined) : primaryActionAllowed ? <PrimaryProjectAction project={project} isPipeline={isPipelineRecord} chaseOnly={chaseOnly} /> : undefined}
        facts={brief ? undefined : awaiting ? <AwaitingFacts project={project} /> : (showsOverview && overview.isPending) || contractBatchPending ? <ProjectHeaderFactsPending managerNamed={managerNamed} /> : <ProjectHeaderFacts project={project} showContract managerNamed={managerNamed} onEditValue={mayEditValue ? () => setEditValueRequest((n) => n + 1) : undefined} />}
        // Phone: the header is short, so Project details holds the last update, and the facts on every tab but Overview.
        detailsFacts={isPipelineRecord || !(phone || awaiting) ? undefined : <div className="space-y-3">{(brief || awaiting) && <ProjectHeaderFacts project={project} showContract={brief} managerNamed={managerNamed && !awaiting} />}<ProjectUpdated project={project} /></div>}
        extraMenuItems={readsDailyProfit ? [...dealMenuItems, { key: 'daily-profit', label: t('shell.nav.dailyProfit', 'Daily profit'), onSelect: () => navigate(`/daily-profit?project=${encodeURIComponent(project.id)}`) }] : dealMenuItems}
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
        <ContractBatchProvider projectId={project.id} enabled={area === 'contract'} waiting={overview.isLoading}><ProjectSections
          project={project}
          area={area}
          setArea={setArea}
          isPipeline={isPipelineRecord}
          header={header}
          afterHeader={isPipelineRecord ? <div className="my-6"><React.Suspense fallback={<ListState variant="loading" rows={2} />}><DealBand project={project} onPhoneMenuItems={setDealMenuItems} onEditValue={pipelineGroup === 'pipeline' && moneyInScope && may('editContractValue', 'project', { record: { status: project.status } }) ? () => setEditValueRequest((count) => count + 1) : undefined} /></React.Suspense></div> : undefined}
          tabsEnd={isPipelineRecord ? undefined : <span className="max-sm:hidden"><ProjectUpdated project={project} /></span>}
          back={{ label: isPipelineRecord ? t('common:shell.nav.sales', 'Sales Pipeline') : t('projectDetail.backToProjects', 'Projects'), onBack: goBack }}
          overviewPending={overview.isLoading}
          planner={planner}
          tabCounts={tabCounts}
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

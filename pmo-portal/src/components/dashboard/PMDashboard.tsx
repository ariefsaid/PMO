import { HomeSection } from './HomeSection';
import React, { useCallback, useMemo } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { DashboardPage } from '@/src/components/templates/DashboardPage';
import { WorkOrdersTile } from './WorkOrdersTile';
import { WorkInHandSummary } from '@/src/components/workInHand/WorkInHandSummary';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { can } from '@/src/auth/policy';
import { usePermission } from '@/src/auth/usePermission';
import { useHomeLayout } from '@/src/hooks/useHomeLayout';
import { usePMDashboardProjects } from '@/src/hooks/useDashboard';
import type { PMDashboardProject } from '@/src/lib/repositories';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { useProcurements } from '@/src/hooks/useProcurements';
import { useProjectsDelivery } from '@/src/hooks/useProjectsDelivery';
import { useProjectBudgetPositions } from '@/src/hooks/useProjectBudgetPositions';
import { useTimesheetsAwaitingApproval } from '@/src/hooks/useTimesheetApproval';
import { pendingProcurementApprovals } from '@/src/lib/selectors/approvals';
import { INTERNAL_STATUSES, ON_HAND_STATUSES } from '@/src/lib/db/projectTransitions';
import { expenseClaimsAwaitingKey } from '@/src/hooks/approvalsQueryKeys';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { useNeedsYou } from './restructure/useNeedsYou';
import { Button } from '@/src/components/blocks/ActionButton';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { ListState } from '@/src/components/blocks/ListState';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { FigureHiddenLine, FigureScope } from '@/src/components/blocks/figures';
import { KPIRow, KPITile } from '@/src/components/blocks/figures';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { PageHeader } from '@/src/components/templates/PageHeader';
import { Icon } from '@/src/components/blocks/Icon';
import { moneyTileValue } from './dashMoney';
import { DashboardWaitsOnYou, ProjectRows, type ProjectRow, type WaitRow } from './DashParts';
import { WhenNearViewport } from '@/src/components/blocks/WhenNearViewport';
import {
  formatHours,
  projectAtRisk,
  projectBudgetUsagePct,
  sumAwaitingTimesheetHours,
} from './hub/pm/metrics';

/** "Menunggu Anda": the body's loaded height at each width. Only its loading and failed states take it. */
const WAITS_HOLD = 'min-h-[114px] max-[899px]:min-h-[259px]';
const PlanVsActualChart = lazyWithPreload(() => import('./hub/company/PlanVsActualChart').then((m) => ({ default: m.PlanVsActualChart })));
const DELIVERY_PROJECT_STATUSES = new Set([...ON_HAND_STATUSES, ...INTERNAL_STATUSES]);
/** #1461: the drill lands on exactly the figure's set — my delivery projects (the figure's
 *  universe is get_pm_dashboard_projects ∩ delivery statuses), so the URL carries both the
 *  delivery filter and my PM id. */
const projectsHref = (userId: string | null | undefined) =>
  userId ? `/projects?filter=delivery&pm=${encodeURIComponent(userId)}` : '/projects?filter=delivery';

/** Project Manager home: what waits on me, my projects worst first, my contract value. */
export const PMDashboard: React.FC = () => {
  const { t } = useTranslation('dashboard');
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();
  const { realRole } = useEffectiveRole();
  const may = usePermission();
  const canViewWorkInHand = may('view', 'workInHand');
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  const needs = useNeedsYou('Project Manager');
  // The home snapshot already carries this person's projects and their budget positions (the same database functions): read once, from it.
  const standaloneProjects = usePMDashboardProjects(!needs.sourceRead);
  const projectsQuery = needs.sourceRead ? needs.sourceRead<PMDashboardProject[]>('pmProjects') : standaloneProjects;
  const deliveryQuery = useProjectsDelivery((projectsQuery.data ?? []).map((project) => project.id));
  const timesheetsQuery = useTimesheetsAwaitingApproval();
  const procurementsQuery = useProcurements({ status: 'Requested' });
  const orgCurrency = useOrgCurrency();
  const overview = useHomeLayout().homeLayout === 'overview';

  const projects = useMemo(
    () => (projectsQuery.data ?? []).filter((project) => DELIVERY_PROJECT_STATUSES.has(project.status)),
    [projectsQuery.data],
  );
  const standaloneBudgetPositions = useProjectBudgetPositions(needs.sourceRead ? [] : projects.map((project) => project.id));
  const budgetPositionsQuery = needs.sourceRead
    ? needs.sourceRead<ReturnType<typeof useProjectBudgetPositions>['data']>('pmBudgetPositions')
    : standaloneBudgetPositions;
  const budgetPositions = useMemo(() => budgetPositionsQuery.data ?? {}, [budgetPositionsQuery.data]);
  const budgetPositionsPending = budgetPositionsQuery.isPending && budgetPositionsQuery.fetchStatus !== 'idle';
  const projectIds = useMemo(() => new Set(projects.map((project) => project.id)), [projects]);
  const assignedProjectIds = useMemo(() => new Set((projectsQuery.data ?? []).map((project) => project.id)), [projectsQuery.data]);
  const procurementsAwaiting = useMemo(
    () => pendingProcurementApprovals(procurementsQuery.data, userId, can('decide', 'procurement', { realRole }))
      .filter((procurement) => procurement.project_id !== null && projectIds.has(procurement.project_id)),
    [procurementsQuery.data, projectIds, realRole, userId],
  );
  const purchasesByProject = useMemo(() => {
    const grouped = new Map<string, number>();
    for (const procurement of procurementsAwaiting) {
      if (procurement.project_id) grouped.set(procurement.project_id, (grouped.get(procurement.project_id) ?? 0) + 1);
    }
    return grouped;
  }, [procurementsAwaiting]);

  // Worst first: at risk, then most overdue tasks, then most purchases to approve. Projects that need nothing sort last.
  const rows = useMemo<ProjectRow[]>(() => {
    const score = (projectId: string, atRisk: boolean) =>
      (atRisk ? 1_000 : 0) + (needs.pmOverdueTasksByProject[projectId] ?? 0) * 10 + (purchasesByProject.get(projectId) ?? 0);
    return [...projects].sort((a, b) => score(b.id, projectAtRisk(budgetPositions[b.id], b.currency)) - score(a.id, projectAtRisk(budgetPositions[a.id], a.currency))).map((project) => {
      const overdue = needs.pmOverdueTasksByProject[project.id] ?? 0;
      const purchases = purchasesByProject.get(project.id) ?? 0;
      const reading = budgetPositions[project.id];
      const atRisk = projectAtRisk(reading, project.currency);
      const reason = [
        overdue > 0 ? t('home.overdueTasks', { count: overdue, defaultValue_one: '{{count}} task overdue', defaultValue_other: '{{count}} tasks overdue' }) : null,
        purchases > 0 ? t('home.purchasesToApprove', { count: purchases, defaultValue_one: '{{count}} purchase to approve', defaultValue_other: '{{count}} purchases to approve' }) : null,
        atRisk ? t('home.budgetAtRisk', 'budget at risk') : null,
      ].filter(Boolean).join(' · ');
      const delivery = deliveryQuery.data?.[project.id];
      return {
        id: project.id,
        name: projectDisplayName(project),
        title: projectDisplayName(project) !== project.name ? project.name : undefined,
        reason: reason || null,
        delivery: delivery !== undefined && Number.isFinite(delivery) ? delivery : null,
        budgetUsed: projectBudgetUsagePct(reading, project.currency),
        status: project.status,
        offTrack: atRisk || overdue > 0,
        href: `/projects/${project.id}`,
      };
    });
  }, [budgetPositions, deliveryQuery.data, needs.pmOverdueTasksByProject, projects, purchasesByProject, t]);

  // Position: my contract value. Any contract missing draws nothing and is reported once under the title.
  const contractTotals = useMemo(() => {
    const byCurrency = new Map<string, number>();
    for (const project of projects) {
      if (project.contract_value === null || !Number.isFinite(project.contract_value) || !project.currency) return null;
      byCurrency.set(project.currency, (byCurrency.get(project.currency) ?? 0) + project.contract_value);
    }
    return [...byCurrency].map(([currency, amount]) => ({ currency, amount }));
  }, [projects]);
  const contract = moneyTileValue(projects.length === 0 ? null : contractTotals, orgCurrency);
  const approvedHours = sumAwaitingTimesheetHours(timesheetsQuery.data);

  const refresh = useCallback(() => {
    void projectsQuery.refetch();
    if (projectIds.size > 0) void deliveryQuery.refetch();
    if (projectIds.size > 0) void budgetPositionsQuery.refetch();
    void timesheetsQuery.refetch();
    void procurementsQuery.refetch();
    void queryClient.invalidateQueries({
      predicate: (query) => {
        const [key, queryOrgId, recordId] = query.queryKey;
        if (queryOrgId !== orgId) return false;
        if (key === 'fx-context' || key === 'fx-org-day') return true;
        if (key === 'my-tasks') return recordId === userId;
        return typeof recordId === 'string' && key === 'tasks' && assignedProjectIds.has(recordId);
      },
    });
    void queryClient.invalidateQueries({ queryKey: expenseClaimsAwaitingKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: ['timesheets-awaiting', orgId, userId] });
  }, [assignedProjectIds, budgetPositionsQuery, deliveryQuery, orgId, projectIds, projectsQuery, procurementsQuery, queryClient, timesheetsQuery, userId]);

  // Three reads each fill one part of a row. A failed one names that part and retries alone; a first-load failure stays on screen while it re-reads (#3630).
  const deliveryHold = useHeldFailure(deliveryQuery.isError, deliveryQuery.isPending, { fetching: deliveryQuery.fetchStatus !== 'idle' });
  const purchasesHold = useHeldFailure(procurementsQuery.isError, procurementsQuery.isPending, { fetching: procurementsQuery.fetchStatus !== 'idle' });
  const hoursHold = useHeldFailure(timesheetsQuery.isError, timesheetsQuery.isPending, { fetching: timesheetsQuery.fetchStatus !== 'idle' });
  const rowNotices = (
    <>
      {deliveryHold.failed && <ListState variant="error" quiet section={t('home.colDelivery', 'Delivery')} retrying={deliveryHold.retrying} onRetry={() => void deliveryQuery.refetch()} />}
      {purchasesHold.failed && <ListState variant="error" quiet section={t('home.purchasesToApproveTitle', 'Purchases to approve')} retrying={purchasesHold.retrying} onRetry={() => void procurementsQuery.refetch()} />}
      {purchasesHold.pending && <p role="status" className="pt-2 text-control text-muted-foreground">{t('home.purchasesToApproveChecking', 'Checking purchases to approve…')}</p>}
    </>
  );

  const budgetUseStatus = budgetPositionsQuery.isError
    ? <span className="inline-flex items-center gap-2" role="status">
      <span>{t('home.budgetUseError', "Budget use couldn't be checked.")}</span>
      <Button variant="ghost" size="sm" onClick={() => void budgetPositionsQuery.refetch()}>{t('home.retry', 'Retry')}</Button>
    </span>
    : budgetPositionsPending
      ? t('home.budgetUseChecking', 'Checking budget use…')
      : undefined;

  const waitRows: WaitRow[] = needs.items
    .filter((item) => ['approvals', 'team-timesheets', 'billing-steps-waiting', 'closeout-items-waiting'].includes(item.id))
    .map((item) => ({
      id: item.id,
      count: item.countLabel ?? item.count,
      label: item.label,
      // The hours are named (never a bare "36 h"), and the number never parts from its unit.
      detail: item.id !== 'team-timesheets' ? undefined
        : approvedHours !== null ? t('home.hoursInTotal', '{{hours}}\u00a0h in total', { hours: formatHours(approvedHours) })
          : hoursHold.pending ? <Skeleton aria-hidden="true" className="inline-block h-4 w-24 align-middle" /> : undefined,
      detailFailure: item.id === 'team-timesheets' && hoursHold.failed
        ? { section: t('home.hoursInTotalTitle', 'Total hours'), retrying: hoursHold.retrying, onRetry: () => void timesheetsQuery.refetch() } : undefined,
      href: item.href,
      tone: item.tone === 'lost' ? 'lost' as const : item.tone === 'neutral' ? 'neutral' as const : 'warn' as const,
    }));
  // A failed read keeps its cell, with its label and link, so a partial count never reads as the whole queue.
  // The hold keeps the failure on screen while Retry re-reads (the read is pending again with nothing loaded).
  const approvalsCell = useHeldFailure(needs.isError && !waitRows.some((row) => row.id === 'approvals'), needs.isPending);
  const timesheetsCell = useHeldFailure(
    (needs.approvalsFailedKinds ?? []).includes('timesheets') && !waitRows.some((row) => row.id === 'team-timesheets'),
    (needs.approvalsPendingKinds ?? []).includes('timesheets'),
  );
  if (timesheetsCell.failed) {
    waitRows.splice(0, 0, { id: 'team-timesheets', count: '', label: t('needs.pmTimesheetsFailedLabel', 'Team timesheets to approve'), href: '/approvals?scope=timesheets', tone: 'warn', failed: true, retrying: timesheetsCell.retrying });
  }
  if (approvalsCell.failed) {
    waitRows.unshift({ id: 'approvals', count: '', label: t('home.approvalsFailedLabel', 'Approvals waiting for you'), href: '/approvals', tone: 'warn', failed: true, retrying: approvalsCell.retrying });
  }
  // The rows are ordered by their late tasks, so they are drawn once, when both reads are here.
  const rowsHold = useHeldFailure(projectsQuery.isError, projectsQuery.isPending || Boolean(needs.pmTasksPending && !projectsQuery.isError), { fetching: projectsQuery.fetchStatus !== 'idle' });
  const projectsHold = useHeldFailure(projectsQuery.isError, projectsQuery.isPending, { fetching: projectsQuery.fetchStatus !== 'idle' });
  const projectsError = projectsHold.failed;
  const projectsPending = projectsHold.pending;

  const header = (
    <div>
      <PageHeader
        className="mb-2"
        title={t('hub.pm.title', 'My dashboard')}
        help={t('home.pm.help', 'Delivery projects assigned to you. Spent as a share of budget, before tax.')}
        action={<Button variant="outline" size="sm" onClick={refresh} aria-label={t('hub.pm.refresh', 'Refresh')}><Icon name="refresh" /><span className="hidden sm:inline">{t('hub.pm.refresh', 'Refresh')}</span></Button>}
      />
      <FigureHiddenLine compact />
    </div>
  );
  const waitsEl = <DashboardWaitsOnYou calm holdClass={WAITS_HOLD} rows={waitRows} pending={needs.isPending} error={needs.isError} onRetry={needs.refetch} />;
  const projectsEl = (
    <ProjectRows
      title={t('home.myProjects', 'My projects')}
      rows={rows}
      pending={rowsHold.pending}
      error={projectsError}
      retrying={projectsHold.retrying}
      holdClass="min-h-[378px] max-[899px]:min-h-[706px]"
      onRetry={() => void projectsQuery.refetch()}
      footer={budgetUseStatus}
      allLink={{ to: projectsHref(userId), label: projectsPending || projectsError || projects.length === 0 ? t('home.allProjectsBare', 'All projects') : t('home.allMine', 'All {{count}} projects', { count: projects.length }) }}
      emptyLabel={t('hub.pm.noProjects', 'No delivery projects assigned to you yet')}
      testId="pm-projects"
      deliveryPending={deliveryHold.pending && projects.length > 0}
      deliveryError={deliveryHold.failed}
      notices={rowNotices}
      skeletonRows={5}
    />
  );
  // A failed read keeps the tile in its place: its label and one line, never a hole in the figure strip.
  // A failed read keeps the tile in its place, with its icon, label and caption line: the value slot says it could
  // not load and offers Retry (the tile keeps its place while Retry re-reads).
  const contractTile = (
    <KPITile
      testId={projectsError ? 'kpi-my-contract-value-error' : 'kpi-my-contract-value'}
      tone="green"
      icon="dollar"
      label={t('hub.pm.myContractValue', 'My contract value')}
      value={contract?.value ?? null}
      exactValue={contract?.exact}
      unavailableReason={contract ? undefined : t('home.reasonMyContract', 'a project contract value is missing')}
      caption={contract ? t('home.projectCount', { count: projects.length, defaultValue_one: '{{count}} project', defaultValue_other: '{{count}} projects' }) : projectsPending ? '\u00a0' : projectsError ? '' : undefined}
      loading={projectsPending}
      error={projectsError}
      retrying={projectsHold.retrying || projectsQuery.fetchStatus === 'fetching'}
      onRetry={() => void projectsQuery.refetch()}
      className={projectsPending || projectsError ? 'min-h-[147px]! max-sm:min-h-[139px]!' : undefined}
      to={projectsHref(userId)}
      linkLabel={t('hub.pm.openMyProjects', 'Open my projects')}
      help={t('hub.pm.contractHelp', 'Contract value for your delivery projects, in each project currency; currencies are not converted or added together.')}
    />
  );

  // A tile with nothing to show draws nothing (it still reports why to the hidden-figures line): no empty box, no
  // stray rule, and its neighbour closes the gap.
  const contractShown = projectsPending || projectsError || contract != null;
  const contractRow = (className: string) => (contractShown
    ? <KPIRow panelInset dashboardCount={1} aria-label={t('hub.pm.kpiBand', 'My project figures')} className={className}>{contractTile}</KPIRow>
    : contractTile);

  const groupTitle = (label: string) => <p className="-mb-2 mt-2 text-label font-medium uppercase tracking-wide text-muted-foreground">{label}</p>;
  const positionTitle = groupTitle(t('hub.pm.position', 'Position'));
  const listsTitle = groupTitle(t('hub.pm.lists', 'Lists'));

  if (overview) {
    // One question: what needs me today across my projects. Waits on you leads into the My projects table,
    // then the contract figure follows, and one chart adds what the table cannot: contract, budget and
    // spending side by side across projects. Overdue tasks are stated once per place: my own in Waits on you, each
    // project's in its row (no separate total or chart repeats them).
    const planTitle = t('hub.company.planVsActual.title', 'Plan vs actual');
    return (
      <FigureScope>
        <div className="space-y-[var(--space-panel-gap)]" data-home-layout="overview">
          <DashboardPage header={header} figuresLabel={t('hub.pm.kpiBand', 'My project figures')} tiles={[]}>
          <div className="grid items-stretch gap-[var(--space-panel-gap)] min-[900px]:grid-cols-12">
            <div className="min-w-0 min-[900px]:col-span-12 min-[900px]:row-start-1">
              {/* Exception colour once per group: a neutral panel where only overdue counts are coloured. */}
              <DashboardWaitsOnYou calm holdClass={WAITS_HOLD} className="h-full" band overdueOnly rows={waitRows} pending={needs.isPending} error={needs.isError} onRetry={needs.refetch} />
            </div>
            <div className="min-w-0 min-[900px]:col-span-12 min-[900px]:row-start-2">{projectsEl}</div>
            <div className="min-w-0 min-[900px]:col-span-12">{positionTitle}</div>
            <div className="min-w-0 min-[900px]:col-span-12">{contractRow('grid-cols-1')}</div>
          </div>
          <div data-testid="pm-position-pair" className={canViewWorkInHand ? "grid items-start gap-[var(--space-panel-gap)] min-[900px]:grid-cols-2" : "grid items-start gap-[var(--space-panel-gap)]"}>
          {canViewWorkInHand && <HomeSection>{(enabled) => <WorkInHandSummary testId="dashboard-work-in-hand" enabled={enabled} />}</HomeSection>}
          <WhenNearViewport>
          <Card>
            <CardHead level={2}>{planTitle}</CardHead>
            <CardPad className="min-w-0">
              {projectsPending ? <ListState variant="loading" shape="bars" rows={8} section={planTitle} className="max-[899px]:[&_[data-skeleton-shape]>div]:min-h-16" />
                : projectsError ? <ListState variant="error" section={planTitle} retrying={projectsHold.retrying || projectsQuery.fetchStatus === 'fetching'} holdClass="min-h-[352px]" onRetry={() => { void projectsQuery.refetch(); }} quiet />
                  : <React.Suspense fallback={<ListState variant="loading" shape="bars" rows={8} />}><PlanVsActualChart dense projects={projects} currency={orgCurrency} /></React.Suspense>}
            </CardPad>
          </Card>
          </WhenNearViewport>
          </div>
          {listsTitle}
          <HomeSection>{(enabled) => <WorkOrdersTile enabled={enabled} />}</HomeSection>
          </DashboardPage>
        </div>
      </FigureScope>
    );
  }

  return (
    <FigureScope>
      <div className="space-y-[var(--space-panel-gap)]" data-home-layout="focused">
        <DashboardPage header={header} figuresLabel={t('hub.pm.kpiBand', 'My project figures')} tiles={[]}>
        {waitsEl}
        {projectsEl}
        {(contractShown || canViewWorkInHand) && positionTitle}
        {contractRow('grid-cols-1')}
        {canViewWorkInHand && <HomeSection>{(enabled) => <WorkInHandSummary testId="dashboard-work-in-hand" enabled={enabled} />}</HomeSection>}
        {listsTitle}
        <HomeSection>{(enabled) => <WorkOrdersTile enabled={enabled} />}</HomeSection>
        </DashboardPage>
      </div>
    </FigureScope>
  );
};

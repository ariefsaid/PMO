import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import React from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { cn } from '@/src/lib/ui/cn';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { Figure, FigureHiddenLine, FigureScope } from '@/src/components/blocks/figures';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { KPIRow, KPITile, type KPITone } from '@/src/components/blocks/figures';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { ListState } from '@/src/components/blocks/ListState';
import { Tooltip } from '@/src/components/blocks/Tooltip';
import { ExportButton } from '@/src/components/export/ExportButton';
import { PageHeader } from '@/src/components/templates/PageHeader';
import { DashboardPage, DashboardPair } from '@/src/components/templates/DashboardPage';
import { ClaimsBoardLink } from '@/src/components/finance/ClaimsBoardLink';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useHomeLayout } from '@/src/hooks/useHomeLayout';
import { can } from '@/src/auth/policy';
import { useDashboard, useFinanceBudgetReview, useSalesPipeline } from '@/src/hooks/useDashboard';
import { useProcurements } from '@/src/hooks/useProcurements';
import type { BudgetReviewRow } from '@/src/lib/repositories';
import { useProjects } from '@/src/hooks/useProjects';
import { useNearViewport } from '@/src/hooks/useNearViewport';
import { useProjectManagementOverview, useProjectsDelivery, useProjectsDeliverySummary } from '@/src/hooks/useProjectsDelivery';
import { useFinancePosition } from '@/src/hooks/useFinancePosition';
import { useErpPurchases } from '@/src/hooks/useErpPurchases';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { useCompanyFigures } from '@/src/components/dashboard/restructure/useCompanyFigures';
import { useNeedsYou } from '@/src/components/dashboard/restructure/useNeedsYou';
import { PeriodPicker } from '@/src/components/dashboard/restructure/PeriodPicker';
import { usePeriod } from '@/src/components/dashboard/restructure/usePeriod';
import type { DashboardFigure } from '@/src/components/dashboard/restructure/FigureGroup';
import { moneyTileValue } from '@/src/components/dashboard/dashMoney';
import { Analysis, DashboardWaitsOnYou, ProjectRows, type ProjectRow, type WaitRow } from '@/src/components/dashboard/DashParts';
import { StageSegments } from '@/src/components/dashboard/StageSegments';
import { WinRateCard } from '@/src/components/dashboard/WinRateCard';
import { chartTheme } from '@/src/components/blocks/figures';
import { stageForStatus, PROCUREMENT_STAGES, type ProcurementStage } from '@/src/lib/procurement/stage';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { ACTIVE_PROJECT_STATUSES } from '@/src/lib/db/projects';
import { ON_HAND_STATUSES } from '@/src/lib/db/projectTransitions';
import { trendWindow } from '@/src/lib/dashboardTrend';
import { monthsBetween } from '@/src/lib/reports/months';
import type { Role } from '@/src/auth/AuthContext';
import { loadingCopy } from '@/src/lib/i18n/loading';
import { InvoicedTrendCard } from './InvoicedTrendCard';
import { ProjectHealthFrame } from './ProjectHealthFrame';
import { SalesFunnel } from './SalesFunnel';
import { PHONE_TABLE_HOLD } from './phoneTableHold';
import { useSupplierUnpaid } from './financeData';
import { budgetReviewColumns } from './budgetReviewColumns';
import { ApprovalItems } from './ApprovalItems';
import { scopeLabelText } from '@/src/lib/approvals/waitingKinds';
import { FindingLine, PipelineCurrencyReport, UncheckedReport } from './FindingLine';
import { ProjectHealthCard } from './ProjectHealthCard';
import { healthOrder, overBudget, overdueTaskCount } from './homeHealth';
import { WorkOrdersTile } from '@/src/components/dashboard/WorkOrdersTile';
import { WorkInHandSummary } from '@/src/components/workInHand/WorkInHandSummary';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { firstContentState } from '@/src/components/shell/firstContentState';

// #3526: the data-grid tables are their own chunks. The overdue card and the portfolio load as they near the screen; the
// wide project table loads beside the first reads, and a phone (which shows the card list) never loads it.
const OverdueClientsTable = lazyWithPreload(() => import('./OverdueClientsTable').then((module) => ({ default: module.OverdueClientsTable })));
const ProjectHealthTable = lazyWithPreload(() => import('./ProjectHealthTable').then((module) => ({ default: module.ProjectHealthTable })));
const ProjectPortfolioTable = lazyWithPreload(() => import('./ProjectPortfolioTable').then((module) => ({ default: module.ProjectPortfolioTable })));
const ReadyToPayCard = lazyWithPreload(() => import('./FinanceBlocks').then((module) => ({ default: module.ReadyToPayCard })));
const BudgetReviewCard = lazyWithPreload(() => import('./FinanceBlocks').then((module) => ({ default: module.BudgetReviewCard })));
const FinanceAnalysis = lazyWithPreload(() => import('./FinanceBlocks').then((module) => ({ default: module.FinanceAnalysis })));
// The chart cards (and the chart library behind them) are one chunk, requested once the first figures show.
const lazyOf = <M, P extends object>(load: () => Promise<M>, pick: (module: M) => React.ComponentType<P>) => {
  const Card = lazyWithPreload(() => load().then((module) => ({ default: pick(module) })));
  const hold = <ListState variant="loading" shape="chart" rows={2} />;
  // The chart library is 360 KB: it loads after the first figures are drawn, not while they draw (#3757).
  return function LazyCard(props: P) {
    return useAfterFirstData() ? <React.Suspense fallback={hold}><Card {...(props as React.ComponentProps<typeof Card>)} /></React.Suspense> : hold;
  };
};
const lazyCard = <P extends object>(pick: (module: typeof import('./OverviewCards')) => React.ComponentType<P>) => lazyOf(() => import('./OverviewCards'), pick);
const FinancesCard = lazyOf(() => import('./FinancesCard'), (m) => m.FinancesCard);
const LeftToBillSection = lazyOf(() => import('./FinancesCard'), (m) => m.LeftToBillSection);
const InvoicedCollectedCard = lazyCard((m) => m.InvoicedCollectedCard);
const LossReasonsCard = lazyCard((m) => m.LossReasonsCard);
const PurchasingCard = lazyCard((m) => m.PurchasingCard);
const ReceivablesAgeCard = lazyCard((m) => m.ReceivablesAgeCard);
const SalesOverviewCard = lazyCard((m) => m.SalesOverviewCard);
const tableHold = <ListState variant="loading" shape="rows" rows={4} />;

// #3490: the chart's own code is a separate chunk, so the opening screen does not parse and run it for its first paint.
const PlanVsActualChart = lazyWithPreload(() => import('./PlanVsActualChart').then((module) => ({ default: module.PlanVsActualChart })));

type TileOpts = { icon?: IconName; tone?: KPITone; label?: string; sublabel?: string; linkLabel?: string; caption?: string; reason?: string; link?: { to: string; label: string }; hide?: boolean; trend?: number[]; trendLabel?: string; compact?: boolean };
const MARGIN_HINT_KEY = 'pmo.home.marginTile';
/** The order of "waits on you" rows per role (a row is drawn only when its count is above zero). */
const WAIT_ORDER: Record<'Executive' | 'Admin' | 'Finance', string[]> = {
  Executive: ['approvals', 'billing-steps-waiting', 'check-ins-waiting'],
  Admin: ['approvals', 'billing-steps-waiting', 'check-ins-waiting'],
  Finance: ['approvals', 'supplier-invoices', 'overdue-invoices', 'ready-to-bill', 'billing-steps-waiting'],
};



export function CompanyDashboard({ role }: { role: Extract<Role, 'Executive' | 'Admin' | 'Finance'> }) {
  const { t } = useTranslation('dashboard');
  const { currentUser } = useAuth();
  const { realRole } = useEffectiveRole();
  // #3490: the plan chart and the project health table wait for the opening screen's data, so they never work at first paint.
  const afterFirstData = useAfterFirstData();
  const managementViewsEnabled = useOrgSwitch('managementViews').data === true;
  const overview = useHomeLayout().homeLayout === 'overview';
  const canOpenAccounting = can('edit', 'budgetLine', { realRole });
  const periodState = usePeriod();
  // #3180: below the first screen, each section's reads start when it comes near the viewport, not on mount.
  // The focused layout has no such sections to watch, so it reads everything at once as before.
  const [bandRef, bandNear] = useNearViewport();
  const [billingRef, billingNear] = useNearViewport();
  const [salesRef, salesNear] = useNearViewport();
  const [workOrdersRef, workOrdersNear] = useNearViewport();
  const [workInHandRef, workInHandNear] = useNearViewport();
  const [portfolioRef, portfolioNear] = useNearViewport();
  const [readyRef, readyNear] = useNearViewport();
  const near = (seen: boolean) => !overview || seen;
  // First show the dashboard, then reuse the waiting snapshot's facts in the later figures.
  const firstDashboard = useDashboard();
  // The shell gate is sticky across navigation, so also wait for this Home's own first read.
  // Once that read has answered or failed, a Retry of it must not switch the other reads off and on again (#3630).
  const needsEnabled = afterFirstData && (firstDashboard.isFetched || !firstDashboard.isPending);
  const needs = useNeedsYou(role, needsEnabled);
  // Each section enables the reads its own figures need when it comes near (the portfolio's contract value and billed come from the pack).
  const figures = useCompanyFigures(periodState.period, { figures: near(bandNear || billingNear || portfolioNear), trend: near(billingNear), sales: near(salesNear) }, needs.sourceRead, firstDashboard);
  // An organisation that may be empty settles every read at once (the empty page needs them), so nothing is held back there.
  const financeNear = near(billingNear) || figures.mayBeEmpty;
  const salesReads = (near(salesNear) || figures.mayBeEmpty) && figures.periodKnown;
  // The portfolio table is the only overview reader of the project list, and only with management views on.
  const projectsWanted = managementViewsEnabled && (near(portfolioNear) || figures.mayBeEmpty) || !overview;
  const projects = useProjects({ enabled: projectsWanted });
  const portfolioProjects = managementViewsEnabled
    ? (projects.data ?? []).filter((project) => ON_HAND_STATUSES.includes(project.status))
    : [];
  const portfolioIds = portfolioProjects.map((project) => project.id);
  const portfolioMilestones = useProjectManagementOverview(portfolioIds);
  const portfolioDelivery = useProjectsDeliverySummary(portfolioIds);
  const finance = role === 'Finance';
  // #3045: only Finance's Ready to pay list needs the purchase rows; every home figure comes summed from the server.
  const financeReads = finance && financeNear;
  // The home's narrow Vendor Invoiced read feeds only the Ready to pay card, far down the page.
  const purchaseReads = finance && (near(readyNear) || figures.mayBeEmpty);
  const procurements = useProcurements({ homeReadyToPay: true, enabled: purchaseReads });
  const pipeline = useSalesPipeline({ enabled: near(salesNear) || figures.mayBeEmpty });
  // The later snapshot still supplies budget review to its dependent panels.
  const standaloneBudgetReview = useFinanceBudgetReview(!needs.sourceRead);
  const budgetReview = needs.sourceRead ? needs.sourceRead<BudgetReviewRow[]>('budgetReview') : standaloneBudgetReview;
  const orgCurrency = useOrgCurrency();
  const data = figures.dashboard;
  // A failed summary carries no marker, so the page's other reads start on the settle rule instead of waiting for good (#3630).
  const firstContent = firstContentState({ isPending: figures.dashboardPending, isError: figures.dashboardError });
  // Finance's billing chart grows to the ageing list beside it on a wide screen; on a phone it is the usual chart height.
  const wide = useIsDesktop(900);
  const atLeast1100 = useIsDesktop(1100);
  const atLeast1440 = useIsDesktop(1440);
  const contractFits = !atLeast1100 || atLeast1440;
  const unpaidOf = useSupplierUnpaid(purchaseReads, procurements.data);
  const financePosition = useFinancePosition(financeReads, { purchases: false });
  // Finance only: the Ready to pay list's linked accounting documents; present so Retry can re-run it.
  const erpPurchases = useErpPurchases(undefined, { enabled: purchaseReads });
  // refetch() runs even a disabled query, so the rows are re-read only where they are read at all.
  const refetchPurchaseRows = () => { if (purchaseReads) { void procurements.refetch(); void erpPurchases.refetch(); } };
  const [refreshToken, setRefreshToken] = React.useState(0);
  const dashboardReadKey = JSON.stringify([currentUser?.org_id ?? null, refreshToken]);
  const needsReadKey = JSON.stringify([currentUser?.org_id ?? null, currentUser?.id ?? null, role, refreshToken]);
  const needsWaiting = needsEnabled && needs.isPending && needs.sourceRead?.('approvals').fetchStatus === 'fetching';
  const dashboardWaiting = afterFirstData && firstDashboard.fetchStatus === 'fetching';
  const [refreshing, setRefreshing] = React.useState(false);
  const refreshSequence = React.useRef(0);
  React.useEffect(() => () => { refreshSequence.current += 1; }, []);
  const todayFigure = (id: string) => figures.today.find((figure) => figure.id === id);
  // ponytail: one browser-wide hint (not per organisation); a sign-in to a different organisation can still jump once.
  const marginSettled = !figures.figureStatus('billed-margin').pending && !figures.figureStatus('billed-margin').error;
  const marginShownNow = Boolean(todayFigure('billed-margin')?.amounts);
  React.useEffect(() => {
    if (marginSettled) try { localStorage.setItem(MARGIN_HINT_KEY, marginShownNow ? '1' : '0'); } catch { /* the hint is optional */ }
  }, [marginSettled, marginShownNow]);
  const marginShownBefore = React.useMemo(() => { try { return localStorage.getItem(MARGIN_HINT_KEY) === '1'; } catch { return false; } }, []);
  const { period } = periodState;
  const periodLabel = period.key === 'custom'
    ? [period.from, period.to].filter(Boolean).join(' – ')
    : ({ month: t('period.month', 'This month'), quarter: t('period.quarter', 'This quarter'), ytd: t('period.ytd', 'Year to date'), '12m': t('period.12m', 'Last 12 months') } as Record<string, string>)[period.key];
  const periodFigure = (id: string) => figures.period.find((figure) => figure.id === id);
  const setUp = canOpenAccounting ? { to: '/administration/accounting', label: t('home.setUp', 'Set up') } : undefined;

  // Projects off track: over budget or with overdue work, worst first (the server's order), at most five.
  const attention = data?.attention_projects ?? [];
  const offTrackRows = attention.filter((row) => overBudget(row) || row.overdue_items > 0)
    .sort((a, b) => (overdueTaskCount(b) ?? -1) - (overdueTaskCount(a) ?? -1));
  // Project health (overview): every attention project, worst first; one delivery read covers both layouts.
  const healthRows = healthOrder(attention);
  const healthDelivery = useProjectsDelivery(afterFirstData ? attention.map((row) => row.id) : []);
  const deliveryQuery = healthDelivery;
  const offTrackCount = offTrackRows.length;
  // The server sends the top five by attention; when all five are off track there may be more.
  const offTrackSaturated = attention.length >= 5 && offTrackCount === attention.length;
  const activeProjectCount = data?.active_delivery_projects ?? data?.active_projects;
  const projectRows: ProjectRow[] = offTrackRows.slice(0, 5).map((row) => {
    // F2: an unknown count stays unknown (null), never a printed 0.
    const overdueTasks = overdueTaskCount(row);
    return {
    id: row.id,
    name: projectDisplayName(row),
    title: projectDisplayName(row) !== row.name ? row.name : undefined,
    reason: null,
    needs: {
      tasksOverdue: overdueTasks,
      phasesLate: row.overdue_milestones,
      invoicesOverdue: row.overdue_invoices,
      awaitingApproval: row.waiting_approvals,
      overBudget: overBudget(row),
    },
    status: row.status,
    offTrack: true,
    href: `/projects/${row.id}`,
    delivery: deliveryQuery.data?.[row.id] ?? null,
    budgetUsed: row.budget_used_ratio === null ? null : row.budget_used_ratio * 100,
  }; });
  // A7: project rows and the plan chart are drawn from the dashboard read alone; the project list only names the link.
  // A dashboard read that failed before it loaded keeps its failure, marked as retrying, while Retry re-reads.
  const dashboardHold = useHeldFailure(figures.dashboardError, figures.dashboardPending);
  const projectsPending = dashboardHold.pending;
  const projectsError = dashboardHold.failed;
  const unchecked = data?.risk_unchecked_projects ?? 0;

  const refresh = () => {
    const sequence = ++refreshSequence.current;
    figures.todayRetry(); figures.periodRetry();
    const dashboardRefresh = figures.dashboardRetry();
    figures.pipelineRetry(); needs.refetch();
    refetchPurchaseRows(); void budgetReview.refetch();
    if (projectsWanted) void projects.refetch();
    if (finance) void financePosition.retry();
    if (attention.length > 0) void healthDelivery.refetch();
    figures.trendRetry();
    setRefreshToken((current) => current + 1);
    setRefreshing(true);
    void dashboardRefresh.then(
      () => { if (refreshSequence.current === sequence) setRefreshing(false); },
      () => { if (refreshSequence.current === sequence) setRefreshing(false); },
    );
  };

  const hasEvidence = Boolean(data && ((data.projects_by_status ?? []).some((row) => row.count > 0) || (data.procurements_by_status ?? []).some((row) => row.count > 0)))
    || Boolean(figures.pipeline?.projects?.length);
  if (!figures.todayPending && !figures.periodPending && !figures.pipelinePending && !(finance && procurements.isPending) && !needs.isPending
    && !figures.dashboardError && !figures.periodError && !figures.pipelineError && !needs.isError && figures.isEmpty && !hasEvidence) {
    return <div className="space-y-4" data-first-content="ready"><h1 className="text-page font-bold">{t('dashboard:hub.company.title', 'Dashboard')}</h1><ListState variant="empty" icon="grid" title={t('dashboard:hub.company.emptyTitle', 'No company activity yet')} sub={t('dashboard:hub.company.emptySub', 'Projects, sales, billing, and purchasing will appear here as records are added.')} /></div>;
  }

  // "Waits on you": one row per kind, each a link to the fix.
  const orderedNeeds = [
    ...WAIT_ORDER[role].flatMap((id) => needs.items.filter((item) => item.id === id)),
    ...needs.items.filter((item) => !WAIT_ORDER[role].includes(item.id)),
  ];
  const waitRows: WaitRow[] = orderedNeeds.map((item) => ({
    id: item.id,
    count: item.countLabel ?? item.count,
    label: item.id === 'approvals' ? t('home.approvalsCompact', 'Approvals') : item.label,
    amount: finance && ['supplier-invoices', 'overdue-invoices'].includes(item.id) ? undefined : item.amount,
    detail: item.detail,
    href: item.href,
    tone: item.tone,
  }));

  const helpText: Record<string, string> = {
    'contract-on-hand': t('dashboard:hub.company.help.contract', 'Sum of contract values for delivery work, in each project currency.'),
    'billed-margin': t('dashboard:hub.company.help.margin', 'Known margin is billed-work revenue less recorded spending. It is not cash received.'),
    'owed-clients': t('home.help.owedClients', 'Outstanding balance of every open client invoice. Hidden while any balance is unknown.'),
    'supplier-payables': t('dashboard:hub.company.help.supplierPayables', 'Sum of procurement cases in the supplier-invoiced state awaiting payment.'),
    invoiced: t('dashboard:hub.company.help.invoiced', 'Sum of invoices issued within the selected period, excluding tax.'),
    collected: t('dashboard:hub.company.help.collected', 'Sum of recorded incoming payments received within the selected period.'),
    'left-to-bill': t('dashboard:hub.company.help.leftToBill', 'Signed contract value less invoices issued, in each contract currency.'),
  };
  // One money tile from a figure: unknown (no amounts) draws nothing and is reported to the page's one hidden-figures line.
  const moneyTile = (figure: DashboardFigure | undefined, opts: TileOpts = {}) => {
    if (!figure) return null;
    const money = opts.hide ? null : moneyTileValue(figure.amounts, orgCurrency);
    const label = opts.label ?? figure.label;
    const caption = opts.caption ?? (typeof figure.subline === 'string' ? figure.subline : undefined);
    // A1/A4: a tile waits on (and fails with) the one read it is made of; a failed read says so, never blank, never 0.
    const figureStatus = figures.figureStatus(figure.id);
    const status = figure.id === 'supplier-payables' && erpPurchases.isError
      ? { ...figureStatus, error: true, retry: () => { figureStatus.retry?.(); refetchPurchaseRows(); } }
      : figureStatus;
    // While loading, the caption line is held (a blank line) so the tile is already its filled height. Every band
    // caption is read whole, wrapping when a language needs it: a phone has no hover for a cut-off title.
    return <KPITile key={figure.id} testId={status.error ? `figure-error-${figure.id}` : undefined} error={status.error} onRetry={() => status.retry?.()} icon={opts.icon ?? 'grid'} tone={opts.tone ?? 'blue'} label={label} sublabel={opts.sublabel} value={money?.primaryValue ?? null} exactValue={money?.primaryExact} facts={money?.footerFacts} unavailableReason={money ? undefined : opts.reason ?? figure.unavailableReason} hiddenLink={opts.link} caption={status.pending && caption !== undefined ? caption || '\u00a0' : caption} captionWrap to={figure.href} linkLabel={opts.linkLabel ?? label} loading={status.pending} help={helpText[figure.id]} trend={opts.trend} trendLabel={opts.trendLabel} compact={opts.compact} />;
  };

  const supplier = todayFigure('supplier-payables');
  // #2203: the held contracts with no value, left out of Left to bill, take the tile's one caption when any exist.
  const leftToBill = todayFigure('left-to-bill');
  const leftToBillNote = typeof leftToBill?.subline === 'string' ? leftToBill.subline : undefined;
  const toPay = typeof supplier?.subline === 'string' ? supplier.subline.replace(/^(\d+)\s.*$/, (_, n: string) => t('home.toPay', '{{count}} to pay', { count: Number(n) })) : undefined;
  const invoiced = periodFigure('invoiced');
  const collected = periodFigure('collected');
  const margin = todayFigure('billed-margin');
  // The caption counts the same projects the contract figure sums: every on-hand state, not only "ongoing".
  const onHandCount = data ? (data.projects_by_status ?? []).filter((row) => ON_HAND_STATUSES.includes(row.status)).reduce((sum, row) => sum + row.count, 0) : undefined;
  // Collected: no receipts recorded is not evidence of "nothing collected" while client balances are not synced.
  const collectedUnsynced = (collected?.amounts ?? []).every((row) => row.amount === 0) && todayFigure('owed-clients')?.amounts == null;
  const collectedOpts = { label: t('home.collected', 'Collected'), caption: periodLabel, hide: collectedUnsynced, reason: t('home.reasonCollected', 'incoming payments are not synced'), link: setUp };
  // A1: each tile fills in on its own read (no shared skeleton row).
  const positionTiles = (finance
    ? [
      moneyTile(todayFigure('owed-clients'), { link: setUp }),
      moneyTile(supplier, { caption: toPay }),
      moneyTile(invoiced, { label: t('home.invoiced', 'Invoiced'), caption: periodLabel }),
      moneyTile(collected, collectedOpts),
    ]
    : [
      moneyTile(todayFigure('contract-on-hand'), { caption: onHandCount === undefined ? undefined : t('home.projectCount', { count: onHandCount, defaultValue_one: '{{count}} project', defaultValue_other: '{{count}} projects' }), reason: t('home.reasonContract', 'contract values are missing') }),
      moneyTile(invoiced, { label: t('home.invoiced', 'Invoiced'), caption: periodLabel }),
      moneyTile(collected, collectedOpts),
      moneyTile(leftToBill, { label: t('home.leftToBill', 'Left to bill'), caption: leftToBillNote ?? '' }),
      moneyTile(todayFigure('owed-clients'), { link: setUp }),
      moneyTile(supplier, { caption: toPay }),
      // Known margin is a fifth tile only when the accounting source provides it.
      margin?.amounts ? moneyTile(margin, { caption: '' }) : null,
    ]).filter((tile) => tile !== null);

  const linkClass = 'hit-target inline-flex items-center gap-1 text-control font-medium text-primary-text hover:underline pointer-coarse:min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
  const cardLink = (to: string, label: string) => <Link to={to} className={linkClass}><span>{label}</span><Icon name="chev" className="size-4" /></Link>;
  // The header's Export and Finance's Budget review card save the same rows.
  const activeStatuses = new Set<string>(ACTIVE_PROJECT_STATUSES);
  const budgetRows = (budgetReview.data ?? []).filter((row) => activeStatuses.has(row.status)).slice(0, 5);
  const refreshLabel = t('dashboard:hub.company.refresh', 'Refresh dashboard');
  const refreshAction = (
    <div className="flex flex-wrap items-end gap-2">
      <PeriodPicker period={periodState.period} selectPeriod={periodState.selectPeriod} setCustomMonth={periodState.setCustomMonth} compact />
      {!budgetReview.isPending && !budgetReview.isError && budgetRows.length > 0 && (
        <ExportButton size="sm" rows={budgetRows} columns={budgetReviewColumns(budgetRows, t)} entity={t('dashboard:hub.company.budgetReview', 'Budget review')} label={<span className="max-sm:sr-only">{t('dashboard:hub.company.export', 'Export')}</span>} />
      )}
      <Tooltip content={refreshLabel} className="w-auto"><Button variant="ghost" iconOnly onClick={refresh} aria-label={refreshLabel}><Icon name="refresh" className={refreshing ? 'animate-spin motion-reduce:animate-none' : undefined} /></Button></Tooltip>
      {refreshing && <span role="status" aria-live="polite" className="text-control text-muted-foreground">{loadingCopy().updating}</span>}
    </div>
  );

  // Sales (exec/admin): the open stages as one bar set, then what was won in the period.
  const won = periodFigure('won');
  const pipelineProjects = pipeline.data?.projects;
  const openCurrencies = new Set(pipelineProjects?.map((project) => project.currency) ?? []);
  const pipelineMixed = openCurrencies.size > 1;
  // 0187:101 stamps new budgets in org currency; this proxy breaks if budgets gain their own currency.
  const marginMismatch = pipelineProjects?.some((project) => project.currency !== orgCurrency) ?? false;
  const safeMargin = pipelineProjects && !marginMismatch ? data?.pipeline_projected_margin : null;
  const weighted = pipelineProjects && !pipelineMixed ? moneyTileValue(todayFigure('pipeline')?.amounts, orgCurrency) : null;
  const salesCard = (
    <Card>
      <CardHead level={2} actions={cardLink('/sales', t('dashboard:hub.company.openSales', 'Open sales'))}>{t('home.sales', 'Sales')}</CardHead>
      <CardPad className="grid gap-3">
        {weighted && <div><div className="text-control text-muted-foreground">{t('home.pipelineWeighted', 'Weighted pipeline')}</div><Figure className="block" title={weighted.exact}>{weighted.value}</Figure>{safeMargin != null && <div className="text-control text-muted-foreground">{t('dashboard:hub.company.forecastMargin', 'Forecast margin')}: {(safeMargin * 100).toFixed(1)}%</div>}</div>}
        {pipeline.isPending ? <ListState variant="loading" shape="chart" rows={2} />
          : pipeline.isError ? <ListState variant="error" title={t('dashboard:hub.company.pipelineError', 'Pipeline stages could not be loaded.')} onRetry={() => { void pipeline.refetch(); }} />
          : <SalesFunnel stages={pipeline.data?.stages ?? []} projects={pipelineProjects} currency={orgCurrency} period="" won={won?.amounts && won.count !== undefined ? { count: won.count, amounts: won.amounts, href: won.href } : undefined} />}
      </CardPad>
    </Card>
  );

  // Analysis (no page of its own yet): plan vs actual, win rate with loss reasons, purchasing, billing trend.
  const stageCounts = PROCUREMENT_STAGES.map((stage) => ({
    status: stage,
    count: (data?.procurements_by_status ?? []).filter((row) => stageForStatus(row.status) === stage).reduce((sum, row) => sum + row.count, 0),
  }));
  const stageName = (stage: ProcurementStage) => ({
    Request: t('dashboard:hub.company.stageRequest', 'Request'),
    Order: t('dashboard:hub.company.stageOrder', 'Order'),
    Receive: t('dashboard:hub.company.stageReceive', 'Receive'),
    Pay: t('dashboard:hub.company.stagePay', 'Pay'),
  })[stage];
  const planCard = (
    <Card>
      <CardHead level={2} actions={cardLink('/projects', t('dashboard:hub.company.openProjects', 'Open projects'))}>{t('dashboard:hub.company.planVsActual.title', 'Plan vs actual')}</CardHead>
      <CardPad>{!afterFirstData || projectsPending ? <ListState variant="loading" shape="chart" rows={4} section={t('dashboard:hub.company.planVsActual.title', 'Plan vs actual')} holdClass="min-h-56" waiting={dashboardWaiting} readKey={dashboardReadKey} /> : projectsError ? <ListState variant="error" section={t('dashboard:hub.company.planVsActual.title', 'Plan vs actual')} holdClass="min-h-56" retrying={dashboardHold.retrying} onRetry={() => { figures.dashboardRetry(); void projects.refetch(); }} /> : <React.Suspense fallback={<ListState variant="loading" shape="chart" rows={4} waiting={false} />}><PlanVsActualChart projects={data?.top_projects ?? []} currency={orgCurrency} /></React.Suspense>}</CardPad>
    </Card>
  );
  const purchasingCard = (
    <Card>
      <CardHead level={2} actions={cardLink('/procurement', t('dashboard:hub.company.openProcurements', 'Open procurements'))}>{t('dashboard:hub.company.purchasingByStage', 'Purchasing by stage')}</CardHead>
      <CardPad>
        {figures.dashboardError ? <ListState variant="error" title={t('dashboard:hub.company.purchasesError', 'Purchasing stages could not be loaded.')} onRetry={figures.dashboardRetry} /> : figures.dashboardPending ? <ListState variant="loading" shape="chart" rows={2} /> : stageCounts.every((row) => row.count === 0) ? <ListState variant="empty" icon="cart" title={t('dashboard:hub.company.noPurchases', 'No procurements to show')} /> : <StageSegments data={stageCounts} toneFor={(stage) => chartTheme.categorical[PROCUREMENT_STAGES.indexOf(stage)] ?? chartTheme.categorical[0]} label={t('dashboard:hub.company.purchasingByStage', 'Purchasing by stage')} noun={t('dashboard:hub.company.procurementPlural', 'procurements')} hrefFor={(stage) => `/procurement?stage=${stage.toLowerCase()}`} labelFor={stageName} />}
      </CardPad>
    </Card>
  );
  // One tap from home to the board of claims by step and age; only where the board's own route is open to this person.
  const billingActions = (
    <>
      <ClaimsBoardLink className={linkClass} chevron={<Icon name="chev" className="size-4" />} />
      {cardLink('/finance/receivables', t('dashboard:hub.company.openInvoices', 'Open invoices'))}
    </>
  );
  const billingCard = (
    <Card>
      <CardHead level={2} shortTitle actions={billingActions}>{t('home.billing', 'Billing')}</CardHead>
      <CardPad className="grid gap-3">
        <InvoicedTrendCard bare trend={figures.invoicedTrend} pending={figures.trendPending} error={figures.trendError} onRetry={figures.trendRetry} />
      </CardPad>
    </Card>
  );
  const analysis = finance ? <>{planCard}<React.Suspense fallback={tableHold}><FinanceAnalysis /></React.Suspense></> : (
    <>
      {planCard}
      <Card><CardPad><WinRateCard currency={orgCurrency} range={figures.winRateRange} hidePeriodControl embedded helpInPage enabled={figures.periodKnown} /></CardPad></Card>
      {purchasingCard}
      {billingCard}
    </>
  );

  // Finance: who owes us, worst first (the full list is Receivables).
  const overdueRows = financePosition.position.overdue.slice(0, 5);
  const budgetByProject = new Map((budgetReview.data ?? []).map((row) => [row.id, row]));
  const portfolioRows = portfolioProjects.map((project) => {
    const budget = budgetByProject.get(project.id);
    const milestones = portfolioMilestones.data?.[project.id];
    const money = figures.projectMoney[project.id];
    return {
      id: project.id,
      name: projectDisplayName(project),
      spent: budget?.spent ?? null,
      actualCurrency: budget?.actual_currency ?? null,
      budget: budget?.budget ?? null,
      budgetCurrency: budget?.budget_currency ?? null,
      doneMilestones: milestones?.doneCount ?? null,
      totalMilestones: milestones?.totalCount ?? null,
      lateMilestones: milestones?.lateCount ?? null,
      plannedPct: milestones?.plannedPct ?? null,
      actualPct: portfolioDelivery.data?.[project.id]?.deliveryPct ?? null,
      contractValue: money?.contractValue ?? null,
      billed: money?.billed ?? null,
      contractCurrency: money?.currency ?? null,
    };
  });
  const portfolioPending = projects.isPending || (portfolioIds.length > 0 && (portfolioMilestones.isPending || portfolioDelivery.isPending || budgetReview.isPending));
  const portfolioError = projects.isError || (portfolioIds.length > 0 && (portfolioMilestones.isError || portfolioDelivery.isError || budgetReview.isError));
  const retryPortfolio = () => { void projects.refetch(); void portfolioMilestones.refetch(); void portfolioDelivery.refetch(); void budgetReview.refetch(); };

  const waitsEl = <DashboardWaitsOnYou rows={waitRows} pending={needs.isPending} error={needs.isError} onRetry={needs.refetch} tasksEnabled={afterFirstData && !figures.dashboardPending}
    waiting={needsWaiting} readKey={needsReadKey} />;
  const overdueCard = (
    <Card id="client-overdue">
      <CardHead level={2} actions={cardLink('/finance/receivables?overdue=true', t('home.allOverdue', 'All overdue'))}>{t('home.overdueFromClients', 'Client overdue')}</CardHead>
      {financePosition.isError && !financePosition.isPending
        ? <div className="px-[var(--panel-inset)] pb-1"><ListState variant="error" title={t('home.overdueError', 'Overdue invoices could not be loaded.')} onRetry={financePosition.retry} quiet /></div>
        : (
          <div className={cn('overflow-x-auto [--table-cell-inset:var(--panel-inset)]', financePosition.isPending && PHONE_TABLE_HOLD)}>
            <React.Suspense fallback={tableHold}><OverdueClientsTable rows={overdueRows} loading={financePosition.isPending} /></React.Suspense>
          </div>
        )}
    </Card>
  );
  const readyCard = <React.Suspense fallback={tableHold}><ReadyToPayCard rows={procurements.data ?? []} pending={procurements.isPending} error={procurements.isError} retry={() => void procurements.refetch()} unpaidOf={unpaidOf} today={figures.organizationToday} /></React.Suspense>;
  const offTrackEl = (
    <ProjectRows
      title={t('home.offTrack', 'Projects off track')}
      rows={projectRows}
      pending={projectsPending}
      error={projectsError}
      retrying={dashboardHold.retrying}
      onRetry={() => { figures.dashboardRetry(); void projects.refetch(); }}
      allLink={{ to: '/projects', label: projects.isPending || projects.isError || !projects.data?.length ? t('home.allProjectsBare', 'All projects') : t('home.allProjects', 'All {{count}} projects', { count: projects.data.length }) }}
      emptyLabel={unchecked > 0 ? t('home.noneCheckedOffTrack', 'No checked project is off track.') : t('home.noneOffTrack', 'No project is off track.')}
    />
  );
  const header = (
    <div>
      <PageHeader
        className="mb-2"
        title={t('dashboard:hub.company.title', 'Dashboard')}
        subtitleLine={<><span>{periodLabel}</span><FigureHiddenLine compact /></>}
        help={t('home.help.basis', 'Position today in each record currency. Invoiced, collected and won cover the period chosen.')}
        action={refreshAction}
      />
    </div>
  );
  // Each tile carries its own error, so one failed read never hides the healthy figures beside it.
  /** A quiet label over a group of the hub (Position, Lists): small capitals, no heading level, no frame. */
  // The director dashboard (approved 21 Dec picture) draws no visible Position label: it stays for screen readers so the figures keep their group name.
  const groupLabel = (id: string, text: string, quiet = false) => <p data-testid={`group-label-${id}`} className={cn('mb-2 text-control font-medium uppercase tracking-wide text-muted-foreground', quiet && 'sr-only')}>{text}</p>;
  const tilesRow = (tileList: React.ReactNode[]) => <KPIRow panelInset dashboardCount={tileList.length} className="max-[639px]:grid-cols-2" aria-label={t('dashboard:hub.company.keyFigures', 'Company figures')}>{tileList}</KPIRow>;

  if (overview) {
    // The page is the `DashboardPage` template (one 12-column grid, one gutter). Hub order:
    // Every role (approved 21 Dec 2026, Finance since 23 Dec): Figure tiles (12) · Project health (8) beside Waits on you (4) · Billing (12) ·
    //   Finances beside Purchasing · Sales (12) · SPK beside work in hand · Portfolio. A phone moves the health and waits row above the tiles, waits first.
    // Finance has a fifth figure tile, and below Billing its own rows: Finances ·
    //   Client overdue (12) · Ready to pay (12) · SPK beside work in hand · Portfolio.
    // Below 1100px every block takes the full width in the same order, so the phone stacks the groups the same way.
    const lossRange = figures.winRateRange;
    const wonAmounts = won?.amounts && won.count !== undefined ? { count: won.count, amounts: won.amounts, href: won.href } : undefined;
    const trendRange = trendWindow(figures.organizationToday);
    const trendMonths = trendRange.from && trendRange.to ? monthsBetween(trendRange.from, trendRange.to).map((month) => month.slice(0, 7)) : [];
    // A1: every tile fills in on its own read; there is no band-wide skeleton or band-wide error.
    // Each tile carries a secondary line so their captions end together at the band's foot.
    const marginStatus = figures.figureStatus('billed-margin');
    // The picture has four cards. Known margin stays on the page as a secondary figure in the Project health header.
    const marginFigure = !finance && ((marginStatus.pending && marginShownBefore) || marginStatus.error || margin?.amounts) ? (() => {
      const label = t('hub.company.knownMarginOnBilledWork', 'Known margin on billed work');
      const value = margin?.amounts ? moneyTileValue(margin.amounts, orgCurrency) : null;
      return (
        <span data-testid="health-known-margin" className="text-control text-muted-foreground tabular">
          {marginStatus.error
            ? <>{label}: <button type="button" className="font-medium text-primary-text hover:underline" onClick={() => marginStatus.retry?.()}>{t('common:retry', 'Retry')}</button></>
            : marginStatus.pending || !value ? <>{label}: …</>
              : <Link to={margin?.href ?? '/finance'} title={helpText['billed-margin']} className="hit-target inline-block hover:underline">{label}: <span className="font-medium text-foreground" title={value.primaryExact}>{value.primaryValue}</span></Link>}
        </span>
      );
    })() : undefined;
    const bandTiles = [
      moneyTile(todayFigure('contract-on-hand'), { compact: !finance, icon: 'doc', tone: 'blue', label: t('hub.company.contractOnHandShort', 'Contract on hand'), sublabel: t('hub.company.excludingTax', 'excl. tax'), linkLabel: t('figures.contractOnHand', 'Contract on hand · excl. tax'), caption: onHandCount === undefined ? '' : t('home.signedContractCount', { count: onHandCount, defaultValue_one: '{{count}} with a signed contract', defaultValue_other: '{{count}} with a signed contract' }), reason: t('home.reasonContract', 'contract values are missing') }),
      moneyTile(invoiced, { compact: !finance, icon: 'invoices', tone: 'violet', label: t('home.invoiced', 'Invoiced'), caption: periodLabel, trend: figures.trendInvoicedByMonth && figures.trendInvoicedByMonth.length >= 3 ? figures.trendInvoicedByMonth.map((month) => month.amount) : undefined, trendLabel: t('home.invoicedByMonth', 'Invoiced · last 12 completed months') }),
      moneyTile(collected, { ...collectedOpts, compact: !finance, icon: 'payments', tone: 'green', trend: !collectedUnsynced && figures.collectedByMonth && trendMonths.length >= 3 ? trendMonths.map((month) => figures.collectedByMonth?.get(month) ?? 0) : undefined, trendLabel: t('home.collectedByMonth', 'Collected · last 12 completed months') }),
      moneyTile(leftToBill, { compact: !finance, icon: 'clock', tone: 'amber', label: t('home.leftToBill', 'Left to bill'), caption: leftToBillNote ?? t('home.onSignedContracts', 'On signed contracts') }),
      // Finance keeps its fifth card. One label in every state: the figure is always the known amount (AC-1414).
      finance && ((marginStatus.pending && marginShownBefore) || marginStatus.error || margin?.amounts)
        ? moneyTile(margin, { icon: 'chart-column', tone: 'blue', label: t('hub.company.knownMarginShort', 'Known margin'), sublabel: t('hub.company.onBilledWork', 'on billed work'), linkLabel: t('hub.company.knownMarginOnBilledWork', 'Known margin on billed work'), caption: t('home.marginCaption', 'Billed revenue less spending') }) : null,
    ].filter((tile) => tile !== null);
    // Each card takes its natural height; for Executive/Admin, Purchasing by stage (the right column's last card)
    // absorbs the few pixels that let the column end level with Project health.
    // First row: Project health beside what waits on you and what is owed each way, so both questions
    // (are operations running well, are the finances in order) and the decisions waiting are answered before scrolling.
    const overdue = needs.overdueInvoices;
    const retryOwed = () => { figures.todayRetry(); figures.periodRetry(); refetchPurchaseRows(); };
    const owedCard = (
      <FinancesCard currency={orgCurrency}
        receivables={figures.receivables} receivablesPending={figures.receivablesPending} receivablesError={figures.receivablesError}
        payables={figures.payables} payablesPending={figures.payablesPending} payablesError={figures.payablesError || erpPurchases.isError}
        retry={retryOwed} />
    );
    // 900px and wider: Project health is the work queue, one table across the page. A phone keeps the list.
    const positionLabel = groupLabel('position', t('home.groupPosition', 'Position · {{period}}', { period: periodLabel }), true);
    const healthLoading = <ListState variant="loading" shape="rows" rows={5} section={t('home.projectHealth', 'Project health')} waiting={dashboardWaiting} readKey={dashboardReadKey} />;
    // The failed state keeps a typed 480px floor beside a loaded queue: it has no loading state to copy. When the queue
    // failed too, both cards are short and end together (#2431). A failed first read never opens the page gate, so the failure is asked first.
    const queueFailed = needs.approvalsError || needs.isError;
    const healthState = projectsError ? <ListState variant="error" section={t('home.projectHealth', 'Project health')} holdClass={queueFailed ? undefined : 'min-h-[480px]'} retrying={dashboardHold.retrying} onRetry={figures.dashboardRetry} quiet />
      : !afterFirstData || projectsPending ? healthLoading : undefined;
    // Director: the table sits in two thirds of the page, so the contract column shows only where it fits (1440px and wider, or below 1100px).
    const healthClass = 'min-w-0 max-sm:order-[-1]';
    const healthCard = wide
      // The hold is the card's own frame and loading state, so it is as tall as them: a shorter one makes the billing section below count as near and start its reads (#3757).
      ? <React.Suspense fallback={<ProjectHealthFrame testId="project-health-hold" className={healthClass} headerFigure={marginFigure} padded>{healthLoading}</ProjectHealthFrame>}><ProjectHealthTable className={healthClass} showContract={contractFits} rows={healthRows} delivery={healthDelivery.data} total={activeProjectCount} stateSlot={healthState} budgetLinkOnOverBudget={finance} headerFigure={marginFigure} /></React.Suspense>
      : (
        <ProjectHealthCard className="min-w-0 max-sm:order-[-1]" total={activeProjectCount} rows={healthRows} delivery={healthDelivery.data}
          pending={projectsPending} error={projectsError} retry={figures.dashboardRetry}
          budgetLinkOnOverBudget={finance} headerFigure={marginFigure} />
      );
    const availableApprovals = needs.availableApprovals ?? needs.approvals;
    const approvalsTotal = availableApprovals?.length ?? 0;
    const otherWaits = waitRows.filter((row) => row.id !== 'approvals');
    const nothingYet = otherWaits.length === 0 && approvalsTotal === 0;
    // The badge counts the items themselves (each approval, each invoice in a row), never the number of rows.
    const waitingTotal = approvalsTotal + otherWaits.reduce((sum, row) => sum + (typeof row.count === 'number' ? row.count : 0), 0);
    // A final total needs every contributing read finished: the approval sources and every follow-up source (needs.isPending / isError), not approvals alone.
    const queueComplete = !needs.isPending && !needs.isError && !needs.approvalsPending && !needs.approvalsError && !(needs.approvalsPendingKinds?.length);
    // The helper line under a lower-bound count names what is still missing: each approval source still loading, and the follow-up read when it is loading or failed.
    const missingSources = [
      ...(needs.approvalsPendingKinds ?? []).map((kind) => scopeLabelText(kind, (key, fallback) => t(key, fallback))),
      ...(needs.isPending || needs.isError ? [t('home.groupFollowUp', 'Follow-up work')] : []),
    ];
    const waits = (
      <DashboardWaitsOnYou queueComplete={queueComplete} missingSources={missingSources} emptyLink={{ to: '/approvals', label: t('home.allApprovalsBare', 'All approvals') }} count={waitingTotal || undefined} linkCount={approvalsTotal} skeletonRows={finance ? 5 : 3} rows={otherWaits} tasksEnabled={afterFirstData && !figures.dashboardPending}
        waiting={needsWaiting} readKey={needsReadKey}
        pending={needs.approvalsPending || (nothingYet && needs.isPending)} error={needs.approvalsError || (nothingYet && needs.isError)} onRetry={needs.refetch}
        lead={availableApprovals?.length || (needsEnabled && needs.approvalsPendingKinds?.length) ? <>
          {availableApprovals && <ApprovalItems entries={availableApprovals} />}
          {needsEnabled && needs.approvalsPendingKinds?.length ? <li className="py-2"><ListState variant="loading" shape="items" rows={2} waiting section={t('home.waits', 'Waits on you')} /></li> : null}
        </> : undefined}
        actions={!needs.approvalsPending && !needs.approvalsError && approvalsTotal > 0 ? cardLink('/approvals', t('home.allApprovals', { count: approvalsTotal, defaultValue_one: 'All {{count}} approvals', defaultValue_other: 'All {{count}} approvals' })) : undefined} />
    );
    // Money in: invoiced and collected by month beside what is left to bill on signed work (one band, one card).
    const billingBand = (
      <div ref={billingRef}>
      <Card data-testid="billing">
        <CardHead level={2} shortTitle actions={billingActions}>{t('home.billing', 'Billing')}</CardHead>
        {/* The main block is 8 columns: the chart takes the card's width, with what is left to bill under it. */}
        <CardPad data-testid="billing-body" className={cn('grid gap-y-5', !finance && 'min-[1100px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] min-[1100px]:gap-x-6')}>
          <InvoicedCollectedCard className={cn('min-w-0', !finance && 'min-[1100px]:h-full')} fill={!finance} embedded chartHeight={188} months={figures.trendInvoicedByMonth} periodMonths={trendMonths} collectedByMonth={figures.collectedByMonth} collectedUnsynced={collectedUnsynced} pending={figures.trendPending || figures.collectedPending} error={figures.trendError} retry={figures.trendRetry} collectedError={figures.figureStatus('collected').error} collectedRetry={figures.figureStatus('collected').retry} currency={orgCurrency} />
          <div className="flex min-w-0 flex-col gap-5">
            <LeftToBillSection limit={finance ? 3 : 5} currency={orgCurrency} rows={figures.leftToBillByProject} pending={figures.figureStatus('left-to-bill').pending} error={figures.figureStatus('left-to-bill').error} retry={retryOwed} />
            {/* Finance: what clients owe, by how long it has been due, under what is left to bill. */}
            {finance && <ReceivablesAgeCard embedded rowPitch={36} ageing={financePosition.position.receivablesAgeing} unknownCount={financePosition.position.receivablesUnknownCount} noDueDateCount={financePosition.position.receivablesNoDueDateCounts?.[orgCurrency] ?? 0} currency={orgCurrency} pending={financePosition.isPending} error={financePosition.isError} retry={financePosition.retry} />}
          </div>
        </CardPad>
      </Card>
      </div>
    );
    const portfolio = managementViewsEnabled
      ? <React.Suspense fallback={tableHold}><ProjectPortfolioTable rows={portfolioRows} pending={portfolioPending} error={portfolioError} retry={retryPortfolio} /></React.Suspense>
      : null;
    // Finance: who owes us (worst first), then what is ready to pay.
    // Executive and Admin: Sales as one full-width band (purchasing by stage sits under Finances).
    const lowerRows = finance ? [
      <div key="overdue">{overdueCard}</div>,
      <div key="ready" ref={readyRef}>{readyCard}</div>,
    ] : [
      <div key="sales" ref={salesRef}>
        <SalesOverviewCard wide readsEnabled={salesReads} weighted={weighted} forecastMargin={safeMargin} stages={pipeline.data?.stages ?? []} projects={pipelineProjects} pending={pipeline.isPending} error={pipeline.isError} retry={() => { void pipeline.refetch(); }} currency={orgCurrency} period="" won={wonAmounts} range={lossRange}
          aside={<LossReasonsCard embedded range={lossRange} refreshToken={refreshToken} enabled={salesReads} />} />
      </div>,
    ];
    // The finding chips: they sit in the grid so a phone can show what waits first, then the chips.
    const findingStrip = (
              <div className="flex min-h-7 flex-wrap items-center justify-start gap-x-6 gap-y-2">
                <FindingLine offTrack={figures.dashboardPending || figures.dashboardError ? undefined : { count: offTrackCount, atLeast: offTrackSaturated, total: activeProjectCount, unchecked }} overdue={overdue /* undefined until its own invoices read and the org day resolve */} approvals={needs.approvals?.length}
                  failed={!figures.dashboardPending && !needs.approvalsPending && (figures.dashboardError || needs.isError)} onRetry={refresh} />
                {figures.dashboardPending || needs.approvalsPending ? <div aria-hidden className="flex gap-2"><div className="skel h-7 w-52 rounded-full" /><div className="skel h-7 w-64 rounded-full max-[639px]:hidden" /></div> : null}
              </div>
            
    );
    return (
      <FigureScope>
        <UncheckedReport count={unchecked} />
        {!finance && <PipelineCurrencyReport mixed={pipelineMixed} margin={marginMismatch} />}
        <div data-company-role={role} data-home-layout="overview" data-first-content={firstContent}>
          {/* Every card ends at its own content in every state: a column may end higher than its neighbour, never a blank band inside a card. */}
          {/* Hub order (epic-ux-hub-order): the figures, project health beside what waits on you, the cards, then the list links. */}
          <DashboardPage
            header={(
              <PageHeader
                className="mb-1"
                title={t('dashboard:hub.company.title', 'Dashboard')}
                subtitleLine={<FigureHiddenLine compact />}
                help={t('home.help.basis', 'Position today in each record currency. Invoiced, collected and won cover the period chosen.')}
                action={refreshAction}
              />
            )}
            figuresLabel={t('dashboard:hub.company.keyFigures', 'Company figures')}
            tiles={[]}
            testId="home-grid"
            rowClasses={{ main: 'max-[1099px]:contents', chips: 'max-sm:order-[-2]' }}
          >
            {/* The figure tiles first, then Project health (two thirds) beside Waits on you (one third). */}
            <div key="chips" data-testid="finding-chips" className="min-[640px]:-mb-1 min-[640px]:-mt-2.5">{findingStrip}</div>
            <div ref={bandRef}>{positionLabel}{tilesRow(bandTiles)}</div>
            <div key="main" data-testid="health-waits-row" className={cn('grid min-w-0 gap-[var(--space-panel-gap)] max-[1099px]:contents min-[1100px]:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]', projectsError && queueFailed ? 'items-stretch min-[1100px]:[&>[data-testid=waits-slot]>*]:h-full' : 'items-start')}>
              {healthCard}
              <div data-testid="waits-slot" className="min-w-0 max-sm:order-[-3]">{waits}</div>
            </div>
            {billingBand}
            {finance ? owedCard : (
              <DashboardPair fit>
                {owedCard}
                <PurchasingCard counts={stageCounts} stageName={stageName} pending={figures.dashboardPending} error={figures.dashboardError} retry={figures.dashboardRetry} />
              </DashboardPair>
            )}
            {lowerRows}
            {/* Group 4: the list links, SPK and work in hand. */}
            {groupLabel('lists', t('home.groupLists', 'Lists'))}
            <DashboardPair fit>
              <div ref={workOrdersRef}><WorkOrdersTile enabled={near(workOrdersNear)} /></div>
              <div ref={workInHandRef}><WorkInHandSummary testId="dashboard-work-in-hand" enabled={near(workInHandNear)} /></div>
            </DashboardPair>
            {portfolio && <div ref={portfolioRef}>{portfolio}</div>}
            {finance && <Analysis title={t('home.analysis', 'Analysis')}><React.Suspense fallback={tableHold}><FinanceAnalysis /></React.Suspense></Analysis>}
          </DashboardPage>
        </div>
      </FigureScope>
    );
  }
  return (
    <FigureScope>
      <UncheckedReport count={unchecked} />
        {!finance && <PipelineCurrencyReport mixed={pipelineMixed} margin={marginMismatch} />}
      <div className="space-y-[var(--space-panel-gap)]" data-company-role={role} data-home-layout="focused" data-first-content={firstContent}>
        {/* Hub order here too: what waits, what is off track, the figures and cards, then the list links. */}
        <DashboardPage header={header} figuresLabel={t('dashboard:hub.company.keyFigures', 'Company figures')} tiles={[]}>
        {waitsEl}
        {finance ? <>{overdueCard}{readyCard}</> : offTrackEl}
        {tilesRow(positionTiles)}
        {finance && <React.Suspense fallback={tableHold}><BudgetReviewCard rows={budgetRows} pending={budgetReview.isPending} error={budgetReview.isError} retry={() => void budgetReview.refetch()} /></React.Suspense>}
        {managementViewsEnabled && <React.Suspense fallback={tableHold}><ProjectPortfolioTable rows={portfolioRows} pending={portfolioPending} error={portfolioError} retry={retryPortfolio} /></React.Suspense>}
        {!finance && salesCard}
        <DashboardPair fit>
          <WorkOrdersTile />
          <WorkInHandSummary testId="dashboard-work-in-hand" />
        </DashboardPair>
        <Analysis title={t('home.analysis', 'Analysis')}>{analysis}</Analysis>
        </DashboardPage>
      </div>
    </FigureScope>
  );
}

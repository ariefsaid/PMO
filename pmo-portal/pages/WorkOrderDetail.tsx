import React, { useEffect, useId, useMemo, useState } from 'react';
import { isReadRefusal } from '@/src/lib/isReadRefusal';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useQueueBack } from '@/src/hooks/useRowReturn';
import { useTranslation } from 'react-i18next';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { WhenNearViewport } from '@/src/components/blocks/WhenNearViewport';
import { cn } from '@/src/components/shadcn/cn';
import { buttonVariants } from '@/src/components/shadcn/button';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { RecordHolderLine, type RecordHolderLineProps } from '@/src/components/templates/RecordHolderLine';
import { RecordShell, RecordShellSkeleton } from '@/src/components/templates/RecordShell';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { RecordSection, RecordStack } from '@/src/components/blocks/RecordSection';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { withTabSwitchNavState } from '@/src/lib/tabSwitchNav';
import { holdersBeforeAdmin } from '@/src/hooks/useGateRoles';
import { useAuth } from '@/src/auth/useAuth';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { WorkOrderAcceptanceWithLines } from '@/src/lib/db/workOrderAcceptances';
import { BackBar } from '@/src/components/shell';
import { usePermission } from '@/src/auth/usePermission';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { useFeature } from '@/src/auth/useFeature';
import { useModuleOn, useStoredOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useWorkOrderCloseoutItems } from '@/src/hooks/useCloseoutChecklist';
import { closeoutNextItem } from '@/src/lib/closeoutChecklist';
import { stepStatus } from '@/src/lib/workOrderBillingSteps';
import { useWorkOrderAcceptanceMutations, useWorkOrderAcceptancesFor } from '@/src/hooks/useWorkOrderAcceptances';
import { useWorkOrderBilledMonths, useWorkOrderBilling } from '@/src/hooks/useWorkOrderBilling';
import { useWorkOrderDocuments } from '@/src/hooks/useDocuments';
import { useCostDisciplines, useWorkOrderCostLines, useWorkOrderCostMoney, useWorkOrderCostLinks, useWorkOrderTimesheetLabels } from '@/src/hooks/useWorkOrderCosts';
import { useProjectPlanVsActual } from '@/src/hooks/useWorkOrderPlanVsActual';
import { useWorkOrderCategoryRollup } from '@/src/hooks/useWorkOrderCostCategoryMaps';
import { PERFORMANCE_SETTINGS_KEY } from '@/src/hooks/useWorkOrderPerformance';
import { useWorkOrder, useWorkOrderAllocations, useWorkOrderBoq, useWorkOrderClaimDocuments, useWorkOrderScopeRates, workOrderIssuesQuery } from '@/src/hooks/useWorkOrderRecord';
import { useOperationalWaitingRoute } from '@/src/hooks/useOperationalWaitingRoute';
import { useRoleOptions } from '@/src/hooks/useRoleOptions';
import { deriveScopeProgress } from '@/src/lib/workOrderProgress';
import { buildCostView } from '@/src/lib/workOrderCostView';
import { formatDay, formatNumberExact, formatTableMoney } from '@/src/lib/format';
import { missingStepsFromSource } from '@/src/lib/workOrderMissing';
import { useWorkOrderSteps } from '@/src/hooks/useBillingSteps';
import { workOrderStepsQuery } from '@/src/lib/routeQueries/useBillingSteps';
import { costDisciplinesQuery, workOrderCostLinesQuery } from '@/src/lib/routeQueries/useWorkOrderCosts';
import { projectCostRead } from '@/src/lib/routeQueries/projectCostRead';
import { projectPlanVsActualQuery } from '@/src/lib/routeQueries/useWorkOrderPlanVsActual';
import { workOrderBilledMonthsQuery, workOrderBillingRowQuery } from '@/src/lib/routeQueries/useWorkOrderBilling';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { WorkOrderAheadBadge } from './project-detail/tabs/WorkOrderAheadBadge';
import { isMicrosoftFolder } from './project-detail/tabs/documentUtils';
import { AreaHelpButton, AreaHelpProvider, AreaNotes } from './work-order-detail/AreaHelp';
import { useWorkOrderDecision } from './work-order-detail/WorkOrderDecision';
import { PlanFiguresProvider } from './work-order-detail/PlanFiguresProvider';
import { MATERIAL_SECTION } from './work-order-detail/materialSections';
import { WorkOrderCancellation } from './work-order-detail/WorkOrderCancellation';
import { WorkOrderHistoryDrawer } from './work-order-detail/WorkOrderHistoryDrawer';

// Each section waits for its own code. One shared boundary swapped the whole area for a skeleton every time a
// late section started loading, which shrank the page and threw the reader back to the top.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- same bound as React.lazy
function lazySection<T extends React.ComponentType<any>>(load: () => Promise<{ default: T }>) {
  const Lazy = lazyWithPreload(load);
  return function LazySection(props: React.ComponentProps<T>) {
    return <React.Suspense fallback={<span data-section-loading hidden />}><Lazy {...props} /></React.Suspense>;
  };
}
const WorkOrderSupplyWarning = lazySection(() => import('@/src/components/SupplyRiskWarning').then((module) => ({ default: module.WorkOrderSupplyWarning })));
const ScopeSection = lazySection(() => import('./work-order-detail/ScopeSection').then((module) => ({ default: module.ScopeSection })));
const ProgressCurveSection = lazySection(() => import('./work-order-detail/ProgressCurveSection').then((module) => ({ default: module.ProgressCurveSection })));
const SiteReportsSection = lazySection(() => import('./work-order-detail/SiteReportsSection').then((module) => ({ default: module.SiteReportsSection })));
const SectionsSection = lazySection(() => import('./work-order-detail/SectionsSection').then((module) => ({ default: module.SectionsSection })));
const SiteCheckpointFlag = lazySection(() => import('./work-order-detail/SiteCheckpointFlag').then((module) => ({ default: module.SiteCheckpointFlag })));
const WorkOrderCheckpoints = lazySection(() => import('./work-order-detail/WorkOrderCheckpoints').then((module) => ({ default: module.WorkOrderCheckpoints })));
const SiteLocationSection = lazySection(() => import('./work-order-detail/SiteLocationSection').then((module) => ({ default: module.SiteLocationSection })));
const ResponsiblePersonSection = lazySection(() => import('./work-order-detail/ResponsiblePersonSection').then((module) => ({ default: module.ResponsiblePersonSection })));
const WorkOrderCrewLink = lazySection(() => import('./work-order-detail/WorkOrderCrewLink').then((module) => ({ default: module.WorkOrderCrewLink })));
const WorkOrderChecksSection = lazySection(() => import('./work-order-detail/WorkOrderChecksSection').then((module) => ({ default: module.WorkOrderChecksSection })));
const SafetySection = lazySection(() => import('./work-order-detail/SafetySection').then((module) => ({ default: module.SafetySection })));
const SafetyTodayLink = lazySection(() => import('./work-order-detail/SafetySection').then((module) => ({ default: module.SafetyTodayLink })));
// Each path tab loads its own panels; the record header never waits for an inactive list.
const CostSection = lazySection(() => import('./work-order-detail/CostSection').then((module) => ({ default: module.CostSection })));
const DoneNotClaimedSection = lazySection(() => import('./work-order-detail/DoneNotClaimedSection').then((module) => ({ default: module.DoneNotClaimedSection })));
const BillingSection = lazySection(() => import('./work-order-detail/BillingSection').then((module) => ({ default: module.BillingSection })));
const PlanVsActualSection = lazySection(() => import('./work-order-detail/PlanVsActualSection').then((module) => ({ default: module.PlanVsActualSection })));
const PlanFiguresStrip = lazySection(() => import('./work-order-detail/PlanFiguresStrip').then((module) => ({ default: module.PlanFiguresStrip })));
const RevenuePlanGate = lazySection(() => import('./work-order-detail/RevenuePlanGate').then((module) => ({ default: module.RevenuePlanGate })));
const PerformanceIndices = lazySection(() => import('./work-order-detail/PerformanceIndices').then((module) => ({ default: module.PerformanceIndices })));
const DailyTargetGate = lazySection(() => import('./work-order-detail/DailyTargetGate').then((module) => ({ default: module.DailyTargetGate })));
const DocumentsSection = lazySection(() => import('./work-order-detail/DocumentsSection').then((module) => ({ default: module.DocumentsSection })));
const CloseoutSection = lazySection(() => import('./work-order-detail/CloseoutSection').then((module) => ({ default: module.CloseoutSection })));
const MaterialCompletionLink = lazySection(() => import('./work-order-detail/MaterialCompletionLink').then((module) => ({ default: module.MaterialCompletionLink })));
const MissingSection = lazySection(() => import('./work-order-detail/MissingSection').then((module) => ({ default: module.MissingSection })));
const BillingStepsSection = lazySection(() => import('./work-order-detail/BillingStepsSection').then((module) => ({ default: module.BillingStepsSection })));
const SurveySection = lazySection(() => import('./work-order-detail/SurveySection').then((module) => ({ default: module.SurveySection })));
const QuantityChangesSection = lazySection(() => import('./work-order-detail/QuantityChangesSection').then((module) => ({ default: module.QuantityChangesSection })));
const ConsumablePlanSection = lazySection(() => import('./work-order-detail/ConsumablePlanSection').then((module) => ({ default: module.ConsumablePlanSection })));
const InspectionsSection = lazySection(() => import('./work-order-detail/InspectionsSection').then((module) => ({ default: module.InspectionsSection })));
const MaterialIndex = lazySection(() => import('./work-order-detail/MaterialIndex').then((module) => ({ default: module.MaterialIndex })));
const ClientMaterialSection = lazySection(() => import('./work-order-detail/ClientMaterialSection').then((module) => ({ default: module.ClientMaterialSection })));
const WorkOrderEquipmentSection = lazySection(() => import('./work-order-detail/WorkOrderEquipmentSection').then((module) => ({ default: module.WorkOrderEquipmentSection })));
const IncidentsList = lazySection(() => import('./incidents/IncidentsList').then((module) => ({ default: module.IncidentsList })));
const WorkOrderStockBalance = lazySection(() => import('./stock/WorkOrderStockBalance').then((module) => ({ default: module.WorkOrderStockBalance })));
const WorkOrderCostVariations = lazySection(() => import('./project-detail/WorkOrderCostVariations').then((module) => ({ default: module.WorkOrderCostVariations })));
const WorkOrderUsageWarningBanner = lazySection(() => import('./materialRequests/WorkOrderUsageWarningBanner').then((module) => ({ default: module.WorkOrderUsageWarningBanner })));
const TasksTab = lazySection(() => import('./project-detail/tabs/TasksTab'));

/**
 * The page's areas, ordered by the question asked most (#1126, #3282): how far has it got, is it costing what we planned,
 * what was billed, what was received, what is left to close, its papers, its issues and its tasks. One area shows at a time;
 * the path segment keeps it (`/work-orders/:id/<area>`) so Back and a shared link return to it.
 */
const AREAS = ['scope', 'cost', 'billing', 'material', 'checks', 'documents', 'issues', 'tasks'] as const;
type Area = typeof AREAS[number];
/** Earlier addresses named two areas that are now one (`inspections`, `closeout`). */
const AREA_ALIASES: Record<string, Area> = { inspections: 'checks', closeout: 'checks' };
const resolveArea = (raw: string | undefined): Area | null => {
  if (!raw) return null;
  const key = decodeURIComponent(raw).replace(/^wo-/, '');
  return (AREAS as readonly string[]).includes(key) ? (key as Area) : AREA_ALIASES[key] ?? null;
};

/**
 * `/work-orders/:id/:area?` (#2518, #3282): one page for a work order — scope and progress, costs, billing and
 * acceptances, the close-out checklist (#2593), documents, issues and tasks. Every read is the caller's own RLS (an absent, foreign or unreadable id
 * looks identical: not found). Its write surfaces are the sections block (#2576) and the close-out checklist (#2593), gated by `can()`.
 */
const WorkOrderDetail: React.FC = () => {
  const { t } = useTranslation(['workOrders', 'waitingList']);
  const [historyOpen, setHistoryOpen] = useState(false);
  const { id, area: areaParam } = useParams<{ id: string; area?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const may = usePermission();
  const stockOn = useFeature('stock');
  const issuesOn = useFeature('incidents');
  const qc = useQueryClient();
  // #3079: the page starts only the first tab's reads; each other tab's reads start when it is shown (or hovered/focused).
  // #3097: the machines on the order live here too, so this tab shows whenever the equipment reference is readable.
  const hasMaterial = stockOn || may('view', 'clientRequisition') || may('view', 'equipmentAsset');
  const areas = useMemo(
    () => AREAS.filter((key) => (key !== 'material' || hasMaterial) && (key !== 'issues' || issuesOn)),
    [hasMaterial, issuesOn],
  );
  const hashArea = location.hash.startsWith('#wo-') ? resolveArea(location.hash.slice(4)) : null;
  const paramArea = resolveArea(areaParam);
  const requested = paramArea ?? hashArea;
  const area: Area = requested && areas.includes(requested) ? requested : 'scope';
  // #3282: redirect legacy `#wo-<area>` hashes and aliases (`inspections`, `closeout`) to canonical path segments using replace.
  useEffect(() => {
    if (!id) return;
    if (hashArea && areas.includes(hashArea)) {
      navigate(`/work-orders/${encodeURIComponent(id)}/${hashArea}${location.search}`, {
        replace: true,
        state: withTabSwitchNavState(location.state),
      });
      return;
    }
    if (areaParam && paramArea && paramArea !== areaParam && areas.includes(paramArea)) {
      navigate(`/work-orders/${encodeURIComponent(id)}/${paramArea}${location.search}${location.hash}`, {
        replace: true,
        state: withTabSwitchNavState(location.state),
      });
    }
  }, [areaParam, areas, hashArea, id, location.hash, location.search, location.state, navigate, paramArea]);
  const wo = useWorkOrder(id);
  // The record header is useful on its own. On Checks, let the browser paint it before
  // starting the panels and the scope reads those panels need.
  const [machineSelection, setMachineSelection] = useState<{ workOrderId: string; machine: string } | null>(null);
  const machineFilter = machineSelection && machineSelection.workOrderId === id ? machineSelection.machine : null;
  // The cost ledger is not drawn under the breakdown. It opens from a "view lines in cost ledger" link and stays open until the work order changes.
  const [ledgerOpenFor, setLedgerOpenFor] = useState<string | null>(null);
  // #3873: `?machine=<asset id>` (the equipment section's link) opens the ledger on that machine, like the breakdown's own button.
  const machineParam = area === 'cost' ? new URLSearchParams(location.search).get('machine') : null;
  useEffect(() => {
    if (!id || !machineParam) return;
    setMachineSelection({ workOrderId: id, machine: `/equipment/assets/${encodeURIComponent(machineParam)}` });
    setLedgerOpenFor(id);
  }, [id, machineParam]);
  const ledgerOpen = ledgerOpenFor === id;
  useEffect(() => {
    if (ledgerOpen) document.getElementById('work-order-cost-ledger')?.scrollIntoView?.({ block: 'start' });
  }, [ledgerOpen, machineFilter]);
  useEffect(() => {
    setMachineSelection((selection) => selection && selection.workOrderId !== id ? null : selection);
  }, [id]);
  const [paintedChecksId, setPaintedChecksId] = useState<string | null>(null);
  const checksReady = area !== 'checks' || Boolean(id && paintedChecksId === id);
  useEffect(() => {
    if (area !== 'checks' || !id || !wo.data || paintedChecksId === id) return;
    let second = 0;
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setPaintedChecksId(id)); });
    return () => { cancelAnimationFrame(first); if (second) cancelAnimationFrame(second); };
  }, [area, id, wo.data, paintedChecksId]);
  // The site-day switch starts with the record; Checks waits until the header paints. The location's settings load with its section.
  // The panels themselves still mount on demand.
  const [costPrefetchPending, setCostPrefetchPending] = useState(false);
  const siteDayModuleNeeded = Boolean(id && wo.data) && (area !== 'documents' || costPrefetchPending) && checksReady;
  const siteDayOn = useModuleOn('moduleSiteDay', siteDayModuleNeeded);
  const siteDaySwitch = useStoredOrgSwitch('moduleSiteDay', siteDayModuleNeeded);
  // Other areas keep their route-ID reads with the record; Checks starts its secondary reads after paint.
  // Project-scoped reads also need the record's `project_id`.
  // Who holds an Issued order: the close-out items the close guard counts, then the billing step that is current (#3852).
  const issuedReady = wo.data?.status === 'Issued' && checksReady;
  const closeoutItems = useWorkOrderCloseoutItems(issuedReady ? id : undefined);
  const nextCloseout = closeoutItems.data ? closeoutNextItem(closeoutItems.data) : null;
  const stepsHold = issuedReady && Boolean(closeoutItems.data) && !nextCloseout;
  const woSteps = useWorkOrderSteps(id, (area === 'checks' && checksReady) || stepsHold);
  const roleName = useBuiltInRoleName();
  // The route owns assignment rules, including when the viewer cannot read the price.
  const issueWaitingApplies = wo.data?.status === 'Draft';
  const issueWaiting = useOperationalWaitingRoute('work_order_issue', id, issueWaitingApplies && checksReady);
  const { label: roleLabel } = useRoleOptions();
  const projectId = wo.data?.project_id ?? '';
  // #3249: the project's own facts (its name, manager and client) ride the record read; there is no second project read.
  const project = wo.data?.project ?? null;
  const allocations = useWorkOrderAllocations(checksReady ? id : undefined);
  const claimDocs = useWorkOrderClaimDocuments(id, area === 'documents');
  // #3063: this order's own contract lines, read through its allocation join — never the project's whole BoQ.
  const boq = useWorkOrderBoq(checksReady ? id : undefined);
  const bastList = useWorkOrderAcceptancesFor(checksReady ? id : undefined);
  const bastMutations = useWorkOrderAcceptanceMutations(projectId);
  const { currentUser } = useAuth();
  const { toast } = useToast();
  const [confirmFor, setConfirmFor] = useState<{ acceptance: WorkOrderAcceptanceWithLines; error: string | null } | null>(null);
  const canBilling = may('view', 'salesInvoice');
  const billing = useWorkOrderBilling(projectId, canBilling && Boolean(wo.data) && area === 'billing', id);
  const billedMonths = useWorkOrderBilledMonths(id, canBilling && area === 'billing');
  const maySeePrices = useMaySeePrices();
  // #3191: read only for a person who sees prices; the database returns no rate to anyone else.
  const scopeRates = useWorkOrderScopeRates(id, wo.data?.area_id, maySeePrices && Boolean(wo.data) && area === 'scope');
  const canPlanView = may('view', 'workOrderPlan', { record: { pricesHidden: !maySeePrices } });
  const performanceRight = may('view', 'workOrderPerformance');
  // The optimistic module value cannot decide which sections a one-shot bundle must include.
  const costGatePending = performanceRight && siteDaySwitch.isPending;
  const canPerformanceView = siteDayOn && performanceRight;
  const costFlags = useMemo(() => ({ idle: canPlanView, performance: canPerformanceView }), [canPlanView, canPerformanceView]);
  const costInstance = useId();
  const [costVisit, setCostVisit] = useState({ area, number: 0 });
  const nextVisit = costVisit.area === area ? costVisit : { area, number: costVisit.number + (costVisit.area === 'cost' ? 1 : 0) };
  if (nextVisit !== costVisit) setCostVisit(nextVisit);
  const costSession = `${costInstance}:${id ?? ''}:${nextVisit.number}`;
  const costScope = useMemo(() => ({
    key: ['cost-tab', projectId, costFlags.idle, costFlags.performance, currentUser?.id, currentUser?.role, maySeePrices, costSession],
    read: projectCostRead(qc, currentUser?.org_id, currentUser?.id, `${currentUser?.role ?? ''}:${maySeePrices}`, costSession, costFlags),
  }), [qc, currentUser?.org_id, currentUser?.id, currentUser?.role, maySeePrices, projectId, costSession, costFlags]);
  const planScope = useMemo(() => ({ key: costScope.key, read: costScope.read.plan }), [costScope]);
  const costLines = useWorkOrderCostLines(id ?? null, area === 'cost');
  const flatLines = useMemo(() => Object.values(costLines.data ?? {}).flat(), [costLines.data]);
  const labels = useWorkOrderTimesheetLabels(id ?? null, flatLines);
  const links = useWorkOrderCostLinks(id ?? null, flatLines);
  const money = useWorkOrderCostMoney(id ?? null, flatLines, { ...costScope, read: costScope.read.money, enabled: area === 'cost' && Boolean(wo.data) && !costGatePending });
  // Invalidation of either independent panel also invalidates its shared input before that panel refetches.
  useEffect(() => {
    let refreshingFromInput = false;
    return qc.getQueryCache().subscribe((event) => {
      if (area !== 'cost' || event.type !== 'updated') return;
      const key = event.query.queryKey;
      const sameScope = (queryKey: readonly unknown[]) => JSON.stringify(queryKey.slice(-costScope.key.length)) === JSON.stringify(costScope.key);
      if (event.action.type === 'invalidate' && key[0] === PERFORMANCE_SETTINGS_KEY && key[1] === currentUser?.org_id) {
        void costScope.read.invalidate(projectId);
        for (const query of qc.getQueryCache().findAll({ queryKey: ['work-order-performance', currentUser?.org_id, projectId] })) {
          if (sameScope(query.queryKey)) void qc.invalidateQueries({ queryKey: query.queryKey, exact: true });
        }
        return;
      }
      if (event.action.type === 'invalidate' && !refreshingFromInput && (key[0] === 'idle-cost' || key[0] === 'work-order-performance') && key[1] === currentUser?.org_id && sameScope(key)) {
        void costScope.read.invalidate(projectId);
        return;
      }
      if (event.action.type !== 'success' || key[0] !== 'work-order-plan-vs-actual' || key[1] !== currentUser?.org_id || key[2] !== projectId || key[3] !== 'cost-input' || key[4] !== currentUser?.id || key[5] !== `${currentUser?.role ?? ''}:${maySeePrices}` || key[6] !== costSession || JSON.stringify(key[7]) !== JSON.stringify(costFlags)) return;
      refreshingFromInput = true;
      try {
        for (const prefix of [['work-order-plan-vs-actual', currentUser?.org_id, projectId, 'cost-tab'], ['work-order-cost-money', currentUser?.org_id, id], ['idle-cost', currentUser?.org_id, 'project', projectId], ['work-order-performance', currentUser?.org_id, projectId]]) {
          for (const query of qc.getQueryCache().findAll({ queryKey: prefix })) {
            if (sameScope(query.queryKey) && query.state.status === 'success' && query.state.fetchStatus === 'idle') {
              void qc.invalidateQueries({ queryKey: query.queryKey, exact: true });
            }
          }
        }
      } finally { refreshingFromInput = false; }
    });
  }, [area, qc, currentUser?.org_id, currentUser?.id, currentUser?.role, maySeePrices, projectId, costSession, id, costScope, costFlags]);
  const disciplines = useCostDisciplines(area === 'cost');
  const costRecords = new URLSearchParams(location.search).get('costRecords') === '1';
  const pva = useProjectPlanVsActual(projectId, canPlanView && Boolean(wo.data) && area === 'cost' && !costGatePending, planScope);
  // MP3.12: the database's per-category rollup of this work order, read once the cost read shows the money is readable.
  const categoryRollup = useWorkOrderCategoryRollup(id ?? '', Boolean(id) && area === 'cost' && pva.data?.rollup.restricted === false);
  // A hover before the module setting resolves starts the same scoped prefetch once it settles.
  useEffect(() => {
    if (!costPrefetchPending) return;
    if (area === 'cost') { setCostPrefetchPending(false); return; }
    if (costGatePending || !wo.data) return;
    if (canPlanView) void qc.prefetchQuery(projectPlanVsActualQuery(currentUser?.org_id, projectId, true, planScope));
    setCostPrefetchPending(false);
  }, [costPrefetchPending, area, costGatePending, wo.data, canPlanView, qc, currentUser?.org_id, projectId, planScope]);
  const decision = useWorkOrderDecision(wo.data ?? null);

  const surveyLines = useMemo(
    () => (allocations.data ?? []).flatMap((a) => {
      const item = (boq.data ?? []).find((b) => b.id === a.boq_item_id);
      return item && item.earning_basis !== 'lump_sum' ? [{ id: item.id, label: `${item.item_code} · ${item.description}`, unit: item.unit }] : [];
    }),
    [allocations.data, boq.data],
  );

  const areaLabels: Record<Area, string> = {
    scope: t('pageIndex.scope', 'Site and scope'),
    cost: t('pageIndex.cost', 'Cost and plan'),
    material: t('pageIndex.material', 'Materials'),
    billing: t('pageIndex.billing', 'Billing'),
    checks: t('pageIndex.checks', 'Inspections and close-out'),
    documents: t('pageIndex.documents', 'Documents and safety'),
    issues: t('pageIndex.issues', 'Issues'),
    tasks: t('pageIndex.tasks', 'Tasks'),
  };
  const backLabel = projectId ? t('backToProject', 'Project') : t('back', 'Work orders');
  const goBack = useQueueBack(() => navigate(projectId ? `/projects/${encodeURIComponent(projectId)}/orders?wo=${encodeURIComponent(id ?? '')}` : '/work-orders'));

  const acceptances = useMemo(() => (bastList.data ?? []).filter((a) => a.work_order_id === id), [bastList.data, id]);
  // The register slice waits for the two reads that name its linked documents (settled, success or error), then reads only
  // this order's rows plus those documents — never the project's whole register.
  const linkedDocIds = useMemo(
    () => [...acceptances.map((a) => a.document_id).filter((d): d is string => Boolean(d)), ...(claimDocs.data ?? [])],
    [acceptances, claimDocs.data],
  );
  const progressRefused = isReadRefusal(allocations.error) || isReadRefusal(boq.error) || isReadRefusal(bastList.error);
  const docs = useWorkOrderDocuments(projectId, id, linkedDocIds, area === 'documents' && !bastList.isPending && !claimDocs.isPending);
  const progress = useMemo(
    () => (allocations.data && boq.data ? deriveScopeProgress(allocations.data, boq.data, acceptances) : null),
    [allocations.data, boq.data, acceptances],
  );
  const groups = useMemo(() => (costLines.data ? buildCostView(flatLines, money.data ?? {}) : null), [costLines.data, flatLines, money.data]);
  // A machine is matched by its asset link, so its rows wait for the links; the page then scrolls to them once the blocks above have their size.
  const machineLinksPending = machineFilter !== null && flatLines.length > 0 && links.isPending;
  const machineArrived = Boolean(machineParam && ledgerOpen && wo.data && groups) && !machineLinksPending
    && !(canPlanView && pva.isPending) && !(pva.data?.rollup.restricted === false && categoryRollup.isPending);
  useEffect(() => {
    if (machineArrived) document.getElementById('work-order-cost-ledger')?.scrollIntoView?.({ block: 'start' });
  }, [machineArrived, machineParam]);
  // The cost read's reason per record, so a line says why it carries no amount (PU16), from the one read that decides it.
  const costReasons = useMemo(() => Object.fromEntries((pva.data?.costLines ?? []).flatMap((l) => l.recordId ? [[`${l.source}:${l.recordId}`, l.reason]] : [])), [pva.data]);
  const woFolderDoc = useMemo(
    () => (docs.data ?? []).find((d) => d.work_order_id === id && isMicrosoftFolder(d)) ?? null,
    [docs.data, id],
  );
  const documents = useMemo(() => {
    const ids = new Set([...acceptances.map((a) => a.document_id).filter((d): d is string => Boolean(d)), ...(claimDocs.data ?? [])]);
    return (docs.data ?? []).filter((d) => (d.work_order_id === id && !isMicrosoftFolder(d)) || ids.has(d.id));
  }, [docs.data, acceptances, claimDocs.data, id]);

  if (wo.isPending || (wo.data && wo.data.id !== id)) return <><BackBar label={backLabel} phoneOnly onBack={goBack} /><RecordShellSkeleton /></>;
  if (wo.isError) {
    return <><BackBar label={backLabel} phoneOnly onBack={goBack} />
      <ListState variant="error" title={t('errorTitle', "Couldn't load this work order")} onRetry={() => void wo.refetch()} /></>;
  }
  const row = wo.data;
  if (!row) {
    return <ListState variant="empty" framed icon="doc" title={t('notFound', 'Work order not found')}
      sub={t('notFoundSub', "It doesn't exist, or you don't have access to it.")}
      action={{ label: t('common:shell.backBar.label', 'Back to {{label}}', { label: backLabel }), onClick: () => navigate('/work-orders') }} />;
  }
  const refreshCostInput = () => qc.invalidateQueries({
    queryKey: ['work-order-plan-vs-actual', currentUser?.org_id, projectId, 'cost-input', currentUser?.id, `${currentUser?.role ?? ''}:${maySeePrices}`, costSession],
    exact: false, refetchType: 'none',
  });
  const billingRow = (billing.data ?? []).find((b) => b.workOrderId === row.id) ?? null;
  const waitingPeople = issueWaiting.data?.approvers ?? [];
  // An Admin may issue any order, so the Admin is named only when nobody else can. More than two people read as their roles.
  const holders = holdersBeforeAdmin(waitingPeople);
  const waitingNames = [...new Set(holders.map((person) => person.name.trim()).filter(Boolean))];
  const waitingRoles = [...new Set(holders.map((person) => roleLabel(person.role)).filter(Boolean))];
  const separator = t('waitingList:waitingFor.or', ' or ');
  const waitingHolder = waitingNames.length ? [waitingNames.length > 2 && waitingRoles.length ? '' : waitingNames.join(separator), waitingRoles.join(separator)].filter(Boolean).join(', ') : '';
  // A missing embedded profile is not proof that the assigned person is absent.
  const currentStep = nextCloseout ? undefined : woSteps.data?.find((step) => stepStatus(step) === 'current');
  const stepOwner = currentStep ? currentStep.assigneeName ?? (currentStep.ownerRoleKey ? roleName(currentStep.ownerRoleKey) : null) : null;
  const checklistDone = !nextCloseout && Boolean(closeoutItems.data?.length);
  let holderProps: RecordHolderLineProps | null = null;
  if (row.status === 'Issued') {
    const held = closeoutItems.isError ? closeoutItems : nextCloseout ? null : woSteps.isError ? woSteps : null;
    // Closing and an unowned item belong to the project's manager; the work itself belongs to the responsible engineer.
    const byManager = Boolean(nextCloseout || currentStep || checklistDone) || !row.responsible_person_id;
    const name = byManager ? project?.pm?.full_name?.trim() : row.responsible_person?.full_name?.trim();
    const next = nextCloseout ? t('holder.nextCloseoutItem', 'complete the close-out item “{{item}}”.', { item: nextCloseout.name })
      : currentStep ? t('holder.nextBillingStep', 'complete the billing step “{{step}}”.', { step: currentStep.name })
        : checklistDone ? t('holder.nextClose', 'close this work order.')
          : t('holder.nextWork', 'finish the work.');
    const owner = nextCloseout ? (nextCloseout.ownerJobRole ? roleName(nextCloseout.ownerJobRole) : null) : stepOwner;
    holderProps = held ? { state: 'failed', onRetry: () => void held.refetch() }
      : closeoutItems.isPending || (!nextCloseout && woSteps.isPending) ? { state: 'loading' }
        : owner ? { holder: owner, next }
          : name ? { holder: name, role: byManager ? t('holder.roleManager', 'project manager') : t('holder.roleEngineer', 'site engineer'), next }
            : { next, unavailable: !byManager
              ? t('holder.engineerUnavailable', 'Assigned site engineer is not available to show.')
              : !project || project.project_manager_id
                ? t('holder.managerUnavailable', 'Project manager is not available to show.')
                : t('holder.none', 'No site engineer or project manager is assigned.') };
  } else if (issueWaitingApplies) {
    holderProps = issueWaiting.isError ? { state: 'failed', onRetry: () => void issueWaiting.refetch() }
      : issueWaiting.isPending || !checksReady ? { state: 'loading' }
        : { holder: waitingHolder || project?.pm?.full_name?.trim() || undefined, role: waitingHolder || !project?.pm?.full_name?.trim() ? undefined : t('holder.roleManager', 'project manager'), next: t('holder.nextIssue', 'issue work order.') };
  } else if (row.status === 'Closed' || row.status === 'Cancelled') {
    holderProps = row.status === 'Cancelled' && may('create', 'workOrder')
      ? { noHolder: true, next: t('holder.nextReplace', 'create a replacement work order if the work continues.') }
      : {};
  }
  const orgId = currentUser?.org_id;
  const frozen = row.status === 'Cancelled' || row.status === 'Closed';
  // #3873: the plan and target figures and the daily target (#2672, same switch and role gate as the revenue plan) follow the cost figures.
  const planAndTarget = <>
    <PlanFiguresStrip />
    <DailyTargetGate workOrderId={row.id} woLabel={row.wo_number ?? row.title} frozen={frozen} costGroups={groups} />
  </>;
  // Pointer over or focus on a tab starts that tab's reads, so opening it is instant (read from the tab's id; the Tabs component stays shared and untouched).
  const prefetchFromTab = (e: React.SyntheticEvent) => {
    const tab = (e.target as HTMLElement).closest?.('[role="tab"]');
    const next = AREAS.find((key) => tab?.id === tabId('wo', key));
    if (next) prefetchArea(next);
  };
  const prefetchArea = (next: Area) => {
    if (next === area) return;
    if (next === 'cost') {
      void qc.prefetchQuery(workOrderCostLinesQuery(orgId, row.id));
      void qc.prefetchQuery(costDisciplinesQuery(orgId));
      if (canPlanView) {
        if (costGatePending) setCostPrefetchPending(true);
        else void qc.prefetchQuery(projectPlanVsActualQuery(orgId, projectId, true, planScope));
      }
    } else if (next === 'billing' && canBilling) {
      void qc.prefetchQuery(workOrderBillingRowQuery(orgId, projectId, row.id));
      void qc.prefetchQuery(workOrderBilledMonthsQuery(orgId, row.id));
    } else if (next === 'checks') void qc.prefetchQuery(workOrderStepsQuery(orgId, row.id));
    // #3249: the Issues tab's count rides the record read; hovering the tab starts its two lists so opening it is instant.
    else if (next === 'issues') {
      if (issuesOn) void qc.prefetchQuery(workOrderIssuesQuery(orgId, row.id));
    }
  };
  const setArea = (next: Area) =>
    navigate(`/work-orders/${encodeURIComponent(row.id)}/${next}`, { replace: true, state: withTabSwitchNavState(location.state) });
  // #3282: each collection tab carries its own count before it is opened. #3249: both counts ride the record read,
  // so no list is read until its tab shows (the tab's own list reads then).
  const issuesCount = issuesOn ? row.counts.openIssues : null;
  const tasksCount = row.counts.openTasks;
  const countForArea = (key: Area): number | null => (key === 'issues' ? issuesCount : key === 'tasks' ? tasksCount : null);
  const tabItems = areas.map((key) => {
    const count = countForArea(key);
    return { value: key, label: areaLabels[key], count: count ? count : null, countPresentation: 'inline' as const };
  });
  const headerFactHelp = [
    { id: 'header-progress', title: t('headerFacts.helpProgressTitle', 'Progress'), body: t('headerFacts.helpProgressBody', 'The share of contract lines accepted so far, weighted by the value of each line.') },
    ...(maySeePrices ? [{ id: 'header-value', title: t('headerFacts.helpValueTitle', 'Order value'), body: t('headerFacts.helpValueBody', 'The agreed value of this work order. It is hidden for roles that may not see prices.') }] : []),
  ];
  const areasLabel = t('pageIndex.label', 'Sections of this work order');
  // The record's own lines sit between the header and the section navigation: what the record is
  // waiting for, why it was cancelled, its supply risk, and today's safety doorway.
  const recordBand = (
    <>
      {decision.dialogs}
      {area !== 'documents' && checksReady && <SafetyTodayLink workOrderId={row.id} projectManagerId={project?.project_manager_id ?? null} status={row.status} />}
      {/* #3063: a page for one order reads only its own rows; the project lists share one project read. */}
      {checksReady && <WorkOrderSupplyWarning workOrderId={row.id} projectId={row.project_id} ownRow />}
      {checksReady && row.status === 'Draft' && <WorkOrderChecksSection workOrderId={row.id} projectId={row.project_id} />}
    </>
  );
  return (
    <>
      {historyOpen && <WorkOrderHistoryDrawer workOrderId={row.id} hideAmounts={typeof window === 'undefined' || !maySeePrices} onClose={() => setHistoryOpen(false)} />}
      <AreaHelpProvider>{(help, notes) => (<>
      <RecordShell<Area>
        parentInBreadcrumb
        trail={[
          { label: t('common:shell.nav.projects', 'Projects'), href: '/projects' },
          ...(project ? [{ label: project.name, href: `/projects/${row.project_id}` }] : []),
          { label: row.wo_number ?? row.title },
        ]}
        // The page's ONE help control sits at the end of the title row (the record pattern); the
        // definitions belong to the open area, so it is built here where the provider hands them over.
        header={
          <div data-first-content="ready"><RecordHeader panelInset actionsOnTitleRow showAllStats dockPrimaryOnMobile statusBelowMetaOnMobile name={row.title}
            leading={row.status === 'Cancelled' ? <WorkOrderCancellation id={row.id} reason={row.cancel_reason} at={row.cancelled_at} /> : undefined}
            status={<StatusPill record="workOrder" state={row.status} />}
            meta={<span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>{row.wo_number ?? t('notNumbered', 'Not yet numbered')}</span>
              {row.client_po_number && <span>{t('clientPo', 'Client PO {{po}}', { po: row.client_po_number })}</span>}
              {row.short_name && <span data-testid="wo-short-name">{t('shortNameMeta', 'Short name {{name}}', { name: row.short_name })}</span>}
              {row.type_label && <span data-testid="wo-type">{t('typeMeta', 'Type {{type}}', { type: row.type_label })}</span>}
            </span>}
            holder={holderProps ? <RecordHolderLine testId={row.status === 'Issued' ? 'wo-issued-holder' : 'wo-issue-waiting'} {...holderProps} onHistory={() => setHistoryOpen(true)} /> : undefined}
            primaryAction={decision.primaryAction}
            menuItems={decision.menuItems.length > 0 ? decision.menuItems : undefined}
            // #3490: no empty band between the title and its key facts, so the rule and what follows it take the standard 8px step.
            className="[&>[data-slot=separator]]:mt-2 [&>[data-slot=separator]+div]:mt-2"
            hiddenFix={t('headerFacts.hiddenFix', 'Ask an administrator for access')}
            stats={[
              { label: t('project', 'Project'), wide: true, title: project?.name, value: <span className="line-clamp-2"><Link className={cn(buttonVariants({ variant: 'link' }), 'inline h-auto whitespace-normal p-0 text-left font-semibold text-primary-text underline underline-offset-4')} to={`/projects/${row.project_id}`}>{project?.name ?? '—'}</Link></span> },
              { label: t('client', 'Client'), value: project?.client?.name ?? '—' },
              !maySeePrices
                ? { label: t('orderValue', 'Order value'), value: null, state: 'hidden' as const }
                : row.order_value == null
                  ? { label: t('orderValue', 'Order value'), value: null, state: 'unknown' as const, caption: t('headerFacts.unknown', 'Not yet known') }
                  : { label: t('orderValue', 'Order value'), figure: true, value: <span data-testid="wo-order-value">{formatTableMoney(row.order_value, row.currency ?? '') ?? '—'}</span>, caption: Number(row.order_value) === 0 ? t('headerFacts.zeroValue', 'No order value recorded') : undefined },
              progressRefused
                ? { label: t('headerFacts.progress', 'Progress'), value: <span className="font-normal text-muted-foreground">{t('headerFacts.progressHidden', 'Hidden for your role')}</span> }
                : allocations.isError || boq.isError || bastList.isError
                ? { label: t('headerFacts.progress', 'Progress'), value: null, state: 'failed' as const, onRetry: () => { void allocations.refetch(); void bastList.refetch(); } }
                : allocations.isPending || boq.isPending || bastList.isPending || !checksReady
                  ? { label: t('headerFacts.progress', 'Progress'), value: null, state: 'loading' as const }
                  : progress?.overallPercent == null
                    ? { label: t('headerFacts.progress', 'Progress'), value: null, state: 'unknown' as const, caption: t('headerFacts.unknown', 'Not yet known') }
                    : { label: t('headerFacts.progress', 'Progress'), figure: true, value: <span data-testid="wo-complete">{`${formatNumberExact(Math.round(progress.overallPercent * 10) / 10)}%`}</span>, caption: progress.overallPercent === 0 ? t('headerFacts.zeroProgress', 'No progress accepted yet') : t('headerFacts.progressBasis', 'Weighted by contract line value') },
              { label: t('headerFacts.start', 'Start'), value: <span data-testid="wo-start-date">{row.start_date ? formatDay(row.start_date) : '—'}</span> },
              { label: t('headerFacts.end', 'End'), value: <span data-testid="wo-end-date">{row.end_date ? formatDay(row.end_date) : '—'}</span> },
            ]}></RecordHeader></div>
        }
        beforeTabs={
          <div data-testid="wo-record-band" className="mb-[var(--space-panel-gap)] empty:hidden">
            <WorkOrderAheadBadge workOrderId={row.id} alertCount={row.counts.materialAlerts} href={`/projects/${encodeURIComponent(row.project_id)}/orders?wo=${encodeURIComponent(row.id)}`} />
            <React.Suspense fallback={<ListState variant="loading" testId="wo-band-loading" />}>{recordBand}</React.Suspense>
          </div>
        }
        back={{ label: backLabel, onBack: goBack }}
        // Every tab keeps the help at the end of the row: a tab with no definitions of its own defines the header facts.
        tabsEnd={<AreaHelpButton subject={areaLabels[area]} entries={help.length > 0 ? help : headerFactHelp} />}
        items={tabItems}
        value={area}
        onChange={setArea}
        ariaLabel={areasLabel}
        idBase="wo"
        mobileSelectorTestId="wo-area-select"
        tabsTestId="wo-area-tabs"
        tabsInsetFirstTab="panel"
        onTabIntent={prefetchFromTab}
      >
      <div role="tabpanel" id={tabPanelId('wo', area)} aria-labelledby={tabId('wo', area)} data-testid={`wo-area-${area}`}>
        <AreaNotes notes={notes} />
        <React.Suspense fallback={<ListState variant="loading" testId="wo-area-loading" />}>
        <RecordStack className="[&>[data-near-viewport=seen]:empty]:hidden">
          {area === 'scope' && <>
            <React.Suspense fallback={<ListState variant="loading" rows={1} />}>
              <SiteCheckpointFlag workOrderId={row.id} />
            </React.Suspense>
            <WorkOrderCheckpoints workOrderId={row.id} projectManagerId={project?.project_manager_id ?? null} status={row.status} />
            <WhenNearViewport rootMargin="0px" minHeight={0} force={location.hash === '#site-location'}>
              <SiteLocationSection workOrderId={row.id} projectId={row.project_id} siteWarehouseId={row.site_warehouse_id ?? null}
                areaId={row.area_id} groupId={row.group_id} checkInRadius={row.area_radius_m} status={row.status}
                nameType={{ woNumber: row.wo_number, shortName: row.short_name ?? null, typeId: row.work_order_type_id ?? null, typeLabel: row.type_label ?? null }} />
            </WhenNearViewport>
            <ResponsiblePersonSection workOrderId={row.id} responsiblePersonId={row.responsible_person_id ?? null} responsiblePerson={row.responsible_person} />
            <ScopeSection projectId={row.project_id} workOrderId={row.id} progress={progress} isPending={allocations.isPending || boq.isPending || bastList.isPending} isError={allocations.isError || boq.isError || bastList.isError}
              onRetry={() => { void allocations.refetch(); void bastList.refetch(); }}
              prices={maySeePrices ? { currency: row.currency ?? '', rates: scopeRates.data, pending: scopeRates.isPending, error: scopeRates.isError } : null} />
            {/* The scope section above reads the same data and owns its error and Retry; the curve waits for it. */}
            {!(allocations.isError || boq.isError || bastList.isError) && <ProgressCurveSection
              startDate={row.start_date}
              endDate={row.end_date}
              allocations={allocations.data ?? []}
              items={boq.data ?? []}
              acceptances={acceptances}
              isPending={allocations.isPending || boq.isPending || bastList.isPending}
              isError={allocations.isError || boq.isError || bastList.isError}
              onRetry={() => { void allocations.refetch(); void boq.refetch(); void bastList.refetch(); }}
            />}
            <WhenNearViewport rootMargin="0px" minHeight={112}>
              <SectionsSection workOrder={{ id: row.id, project_id: row.project_id, status: row.status, currency: row.currency }} />
            </WhenNearViewport>
            <WhenNearViewport rootMargin="0px" minHeight={112}><WorkOrderCrewLink workOrderId={row.id} /></WhenNearViewport>
            <WhenNearViewport rootMargin="0px"><SiteReportsSection workOrderId={row.id} /></WhenNearViewport>
          </>}
          {area === 'cost' && <PlanFiguresProvider key={row.id}>
            {/* Is it costing what we planned? first; the records behind the actual follow. */}
            {(!maySeePrices || !canPlanView) && <p role="status" className="text-control text-muted-foreground">{t('costs.pricesHidden', 'Cost and plan are hidden for your role. Ask an administrator for access.')} {' '}<Link className="text-primary-text underline" to={costRecords ? location.pathname : `${location.pathname}?costRecords=1`}>{costRecords ? t('costs.backToCost', 'Back to cost') : t('costs.openRecords', 'Open cost records')}</Link></p>}
            {canPlanView && <PlanVsActualSection afterFigures={planAndTarget} workOrderId={row.id} projectId={projectId} query={{ ...pva, refetch: () => refreshCostInput().then(() => pva.refetch()) }} disciplines={disciplines.data ?? []} ledgerGroups={groups} links={links.data ?? {}} labels={labels.data ?? {}} onOpenMachineLedger={(machine) => { setMachineSelection({ workOrderId: row.id, machine }); setLedgerOpenFor(row.id); }} onOpenLedger={() => { setMachineSelection(null); setLedgerOpenFor(row.id); }} idleScope={{ key: costScope.key, read: costScope.read.idle, invalidate: costScope.read.invalidate }} canPlan={may('manage', 'workOrderPlan', { record: { pricesHidden: !maySeePrices } })} categoryRollup={categoryRollup.data ?? null} categoryRead={categoryRollup} />}
            {(ledgerOpen || costRecords) && <div id="work-order-cost-ledger"><CostSection machineFilter={machineFilter} onClearMachineFilter={() => setMachineSelection(null)} reasons={costReasons} labels={labels.data ?? {}} links={links.data ?? {}} groups={groups} disciplines={disciplines.data ?? []} isPending={costLines.isPending || machineLinksPending} isError={costLines.isError || money.isError || disciplines.isError || links.isError || labels.isError}
              error={[costLines, money, disciplines, links, labels].map((read) => read.error).find(isReadRefusal)}
              onRetry={() => { void costLines.refetch(); void refreshCostInput().then(() => money.refetch()); void disciplines.refetch(); void links.refetch(); void labels.refetch(); }} moneyPending={money.isPending && flatLines.length > 0} /></div>}
            {!canPlanView && planAndTarget}
            {/* #2671: the dated revenue plan; renders nothing unless the organisation switched it on. */}
            <RevenuePlanGate workOrderId={row.id} woLabel={row.wo_number ?? row.title} frozen={frozen} />
            {!costGatePending && <PerformanceIndices projectId={row.project_id} workOrderId={row.id} recordedProgress={progress?.overallPercent} scope={{ key: costScope.key, read: costScope.read.performance, invalidate: costScope.read.invalidate }} />}
            {/* Last under the table, as the approved picture orders it. */}
            <WorkOrderCostVariations card workOrderId={row.id} currency={row.currency ?? ''} />
          </PlanFiguresProvider>}
          {area === 'billing' && <>
            <BillingSection contractHref={canBilling ? `/projects/${row.project_id}/contract?wo=${row.id}` : null} billing={canBilling ? { row: billingRow, isPending: billing.isPending, isError: billing.isError, error: billing.error, onRetry: () => void billing.refetch() } : null}
              perMonth={canBilling ? { months: billedMonths.data, isPending: billedMonths.isPending, isError: billedMonths.isError, error: billedMonths.error, onRetry: () => void billedMonths.refetch() } : null}
              acceptances={acceptances} acceptancesPending={bastList.isPending} acceptancesError={bastList.isError} acceptancesCause={bastList.error} onRetryAcceptances={() => void bastList.refetch()}
              confirm={{
                canConfirm: (a) => row.status === 'Issued' && may('confirm', 'workOrderAcceptance', { currentUserId: currentUser?.id ?? null, record: { status: a.status, prepared_by: a.prepared_by } }),
                onConfirm: (a) => setConfirmFor({ acceptance: a, error: null }),
              }} />
            {/* #3130: what this work order can still claim, beside what it invoiced. */}
            {canBilling && <React.Suspense fallback={<ListState variant="loading" rows={2} />}>
              <DoneNotClaimedSection projectId={row.project_id} workOrderId={row.id} />
            </React.Suspense>}
            {confirmFor && (
              <ConfirmDialog
                open
                title={confirmFor.acceptance.is_final ? t('billing.confirmFinalTitle', 'Confirm the final BAST?') : t('billing.confirmTitle', 'Confirm this BAST?')}
                description={<div className="flex flex-col gap-2">
                  <p>{confirmFor.acceptance.is_final
                    ? t('billing.confirmFinalBody', 'Confirming a final BAST closes the work order at the accepted quantities. This cannot be undone.')
                    : t('billing.confirmBody', 'The accepted quantities are recorded as of this BAST. The work order stays open and nothing is invoiced.')}</p>
                  {confirmFor.error && <p role="alert" className="font-medium text-destructive-text">{confirmFor.error}</p>}
                </div>}
                confirmLabel={t('billing.confirmAction', 'Confirm BAST')}
                loading={bastMutations.confirm.isPending}
                onConfirm={() => {
                  void bastMutations.confirm.mutateAsync(confirmFor.acceptance.id).then(
                    () => { toast(t('billing.confirmedToast', 'BAST confirmed'), undefined, 'success'); setConfirmFor(null); },
                    (err: unknown) => {
                      const { headline, detail } = classifyMutationError(err, undefined, { suppressCapture: true });
                      setConfirmFor({ acceptance: confirmFor.acceptance, error: detail ? `${headline} ${detail}` : headline });
                    },
                  );
                }}
                onCancel={() => setConfirmFor(null)}
              />
            )}
            <React.Suspense fallback={<ListState variant="loading" rows={2} />}>
              <BillingStepsSection workOrderId={row.id} projectId={row.project_id} status={row.status} />
              {may('view', 'surveyRecord') && <SurveySection workOrderId={row.id} projectId={row.project_id} status={row.status}
                projectManagerId={project?.project_manager_id ?? null} lines={surveyLines} />}
              {may('view', 'quantityChange') && <QuantityChangesSection workOrderId={row.id} projectId={row.project_id} status={row.status} />}
            </React.Suspense>
          </>}
          {area === 'material' && <>
            <WorkOrderUsageWarningBanner workOrderId={row.id} />
            <MaterialIndex workOrderId={row.id} showStock={stockOn} showClient={may('view', 'clientRequisition')} />
            {/* #2885: quantities for the stock roles, who have no Contract area; value shows only where the server sends it. */}
            {/* What is on site for it, framed like its siblings: the table flush to the panel, a message or link on the inset. */}
            {stockOn && (
              <RecordSection title={t('stock:siteWork.balance.open', 'Stock for this work order')} actions={<span className="flex flex-wrap gap-x-4 gap-y-2">
                  <Link to={`/work-orders/${encodeURIComponent(row.id)}/material-completion`} className="text-control text-primary-text hover:underline">{t('stock:materialCompletion.title', 'Material completion')}</Link>
                  <Link to="/stock" className="text-control text-primary-text hover:underline">{t('stockOpen', 'Open stock')}</Link>
                </span>} flush headingId={MATERIAL_SECTION.stock} data-testid="wo-stock"
                bodyClassName="pb-[var(--panel-inset)] [&>section>p]:px-[var(--panel-inset)]">
                <WorkOrderStockBalance workOrderId={row.id} currency={row.currency} />
              </RecordSection>
            )}
            {stockOn && <ConsumablePlanSection workOrderId={row.id} workOrderStatus={row.status} project={project} />}
            <WorkOrderEquipmentSection workOrderId={row.id} workOrderStatus={row.status} costHref={canPlanView ? `/work-orders/${encodeURIComponent(row.id)}/cost` : null} />
            {may('view', 'clientRequisition') && <ClientMaterialSection workOrderId={row.id} workOrderNumber={row.wo_number ?? row.title} projectId={row.project_id} workOrderStatus={row.status} siteWarehouseId={row.site_warehouse_id ?? null}
              markedRequisitionId={new URLSearchParams(location.search).get('csr')} />}
          </>}
          {area === 'checks' && checksReady && <>
            <InspectionsSection workOrderId={row.id} currency={row.currency} />
            <CloseoutSection workOrderId={row.id} projectId={row.project_id} status={row.status} />
            <MissingSection actions={<MaterialCompletionLink workOrderId={row.id} />} workOrderId={row.id} projectId={row.project_id} status={row.status} canBilling={canBilling}
              steps={woSteps.data ? missingStepsFromSource(woSteps.data, roleName) : undefined} stepsLoading={woSteps.isLoading} stepsError={woSteps.isError} onRetrySteps={() => void woSteps.refetch()}
              scopeLines={progress ? progress.lines.map((l) => ({ id: l.id, boqItemId: l.boqItemId, itemCode: l.itemCode, description: l.description, unit: l.unit, accepted: l.accepted })) : null}
              scopeError={allocations.isError || boq.isError || bastList.isError} />
          </>}
          {area === 'documents' && <>
            <DocumentsSection
              workOrderId={row.id}
              projectId={row.project_id}
              folderDoc={woFolderDoc}
              documents={documents}
              isPending={docs.isPending || bastList.isPending || claimDocs.isPending}
              isError={docs.isError || bastList.isError || claimDocs.isError}
              onRetry={() => { void docs.refetch(); void bastList.refetch(); void claimDocs.refetch(); }}
            />
            <SafetySection workOrderId={row.id} projectManagerId={project?.project_manager_id ?? null} status={row.status} />
          </>}
          {area === 'issues' && issuesOn && (
            <IncidentsList scope={{ projectId: row.project_id, workOrderId: row.id }} embedded />
          )}
          {area === 'tasks' && (
            <TasksTab projectId={row.project_id} projectName={project?.name ?? ''} workOrderId={row.id} />
          )}
        </RecordStack>
        </React.Suspense>
      </div>
      </RecordShell>
      </>)}</AreaHelpProvider>
    </>
  );
};

export default WorkOrderDetail;

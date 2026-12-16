import { LoginPage, TermsPage, PrivacyPage, ResetPasswordPage, UpdatePasswordPage, OAuthConsentPage, ExecutiveDashboard,
  Projects, ProjectNew, ProjectDetail, SalesPipeline, ProcurementPage, ProcurementDetails, ProcurementCreate,
  TimesheetsPage, TimesheetReviewPage, ImprestFloatsPage, WorkOrdersPage, WorkOrderDetailPage,
  ImprestFloatDetailPage, MaterialRequestsPage, MaterialRequestNewPage, MaterialRequestDetailPage,
  DeliveryNotePrintPage, PurchaseOrderPrintPage, MaterialRequestSettingsPage, PurchaseTypeSettingsPage,
  EquipmentPlansPage, EquipmentPlanSettingsPage, EquipmentHomePage, EquipmentAvailabilityPage,
  EquipmentAssetsPage, ExpiringDocumentsPage, PersonDetailPage, EquipmentAssetDetailPage, SiteReportsPage,
  SiteReportDetailPage, CrewPunctualityPage, SafetyDayFormPage, SafetySummaryPage, QuantityChangesPage,
  QuantityChangeDetailPage, CrewsPage, LeaveRequestsPage, SubcontractCertificatesPage,
  SubcontractCertificateDetailPage, ApprovalsPage, CompaniesPage, MasterDataPage, CompanyDetailPage,
  ContactsPage, ContactDetailPage, IncidentsPage, ClosingTimeReportPage, IncidentDetailPage,
  AdministrationPage, PersonClearancePage, AllSettingsPage, IntegrationsPage, MyTasksPage, CalendarPage,
  NotFoundPage, UserViewRenderer, MyViewsPage, ViewBuilderPage, MeetingsPage, MeetingDetailPage,
  MeetingCreatePage, ExpenseClaimsPage, ExpenseClaimNewPage, ExpenseClaimDetailPage, SalesInvoicesPage,
  IncomingPaymentsPage, ErpPurchasesPage, FinancialStatementsPage, JournalsPage, ManagementPackPage,
  FinanceHubPage, ReceivablesPage, BillingBoardPage, BillingPlanPage, PayablesPage, WorkInHandPage,
  OpeningBalancesPage, ProfileSettingsPage, StockSetupPage, StockOnHandPage, StockDocumentsPage,
  StockDocumentDetailPage, StockLedgerPage, StockMovementFormPage, StockCountPage, StockReorderPage,
  StockTransfersPage, StockTransferSendPage, StockTransferDetailPage, WorkOrderMaterialCompletionPage,
  StockTransferPrintPage, StockWorkOrderTransferPage, StockWorkOrderTransferDetailPage, UsageStandardsPage,
  StockAtRiskPage, StockOpeningHistoryPage, PeoplePage, ClearancePage, MaterialsPage, TaskDetailPage, preloadForPath as preloadRouteCode, preloadRuleForPath,
  normalizePath, namespacesForPath } from './routePreload';
import { isPriceVisibilityResolved, subscribeHidePrices } from '@/src/lib/priceReadPath';
import type { ProjectOverviewAccess } from '@/src/auth/projectOverviewAccess';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  createBrowserRouter,
  Navigate,
  matchPath,
  Outlet,
  useLocation,
  useNavigate,
  useParams,
  useRoutes,
  type RouteObject,
  type DataRouter,
  type RouterState,
} from 'react-router';
import { RouterProvider } from 'react-router/dom';
import type { QueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { queryClient } from '@/src/lib/queryClient';
import type { ProjectOrdersViewer } from '@/src/hooks/useWorkOrders';
import { preloadProjectActivity, preloadProjectHeader, preloadProjectOverview, preloadClaimDrawer, preloadContractProject, preloadOrderReconciliation, preloadProjectOrders, preloadTask, preloadWorkOrder } from '@/src/lib/routeData';
import { NavigationFeedback } from './src/components/shell/NavigationFeedback';
import { LoadingFallback } from './components/LoadingFallback';
import { DEFAULT_NS } from '@/src/lib/i18n';
import { RouteCatalogues } from '@/src/lib/i18n/RouteCatalogues';
import { RequireAuth } from '@/src/auth/RequireAuth';
import { RequireInviteAccepted } from '@/src/auth/RequireInviteAccepted';
import { AnalyticsProvider } from '@/src/lib/analytics';
import { ImpersonationBanner } from '@/src/auth/ImpersonationBanner';
import { useAuth } from '@/src/auth/useAuth';
import { useOperatorMembership } from '@/src/auth/useIsOperator';
import {
  AppShell,
  ContextBar,
  PhoneNavBar,
  LegacyHomeRedirect,
  agentEntityForPath,
  breadcrumbForPath,
  recordLabelForPath,
  recordContractualNameForPath,
  recordStatusGroupForPath,
  deriveRailActiveOverride,
} from '@/src/components/shell';
import type { BreadcrumbPart, TaskTrailContext } from '@/src/components/shell';
import { useCachedRecordLists } from '@/src/hooks/useCachedRecordLists';
import { useEffectiveRole, useOptionalRealRole } from '@/src/auth/impersonation';
import { usePrimaryRoutePrefetch } from '@/src/lib/usePrimaryRoutePrefetch';
import { ShellSyncs, EligibleImpersonationProvider, AnalyticsPlanSync } from '@/src/components/shell/ShellSyncs';
import { useBuiltInRoleKey, usePermission } from '@/src/auth/usePermission';
import { roleHasCapability } from '@/src/auth/builtInRoles';
import { UserRole } from './types';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { TOOLTIP_OPEN_DELAY_MS } from '@/src/components/blocks/tooltipDelay';
import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import { EnvBadge } from '@/src/components/EnvBadge';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import { isLightAccount } from '@/src/auth/lightAccount';
import { LightShell } from '@/src/components/shell/LightShell';
import { DocumentViewerProvider } from '@/src/components/documents/DocumentViewerProvider';
import { FeatureRoute } from '@/src/components/FeatureRoute';
import { useFeature } from '@/src/auth/useFeature';
import type { EntitleableKey } from '@/src/lib/features';
import { useOrgFeatures } from '@/src/hooks/useOrgFeatures';
import { contextualListReturnNavigation } from '@/src/lib/listReturnContext';
import { useReturnNavigate } from '@/src/hooks/useListReturn';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { PROJECT_TAB_CHUNKS } from './pages/project-detail/lazyProjectChunks';
// A2 (ADR-0040): AssistantPanel + provider + hotkey — flag-gated, absent when off.
import { AgentRuntimeProvider } from '@/src/lib/agent/runtime/AgentRuntimeProvider';
import { useAgentRuntimeContext } from '@/src/lib/agent/runtime/AgentRuntimeContext';
import { AssistantPanelSlot } from '@/src/components/panel/AssistantPanelSlot';
import { useAssistantHotkey } from '@/src/hooks/useAssistantHotkey';
// ADR-0056: seeds the fail-closed task-write ownership cache load-on-auth (mounted once in Shell).
// ADR-0045 §3: live context (route/entity/selection) source for agent runs.
import { AgentContextProvider } from '@/src/lib/agent/context/AgentContextProvider';
import { useAgentContextPublisher } from '@/src/lib/agent/context/useAgentContext';
import { DeferredAccountMenu } from '@/src/components/shell/DeferredAccountMenu';
import { AfterFirstData } from '@/src/components/shell/AfterFirstData';
import { RailSlot } from '@/src/components/shell/RailSlot';
import { DeferredFeedbackWidget } from '@/src/components/shell/DeferredFeedbackWidget';
import { DeferredSurveyHost } from '@/src/components/shell/DeferredSurveyHost';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { useDeferredRoutePreload } from '@/src/components/shell/useDeferredRoutePreload';
import { afterPaintIdle } from '@/src/lib/afterPaintIdle';
import { usePriceVisibilitySync } from '@/src/hooks/useHidePrices';

// ── Lazy route chunks (lazyWithPreload: each carries an idempotent preload() —
//    #1834 fires it on nav-link hover/focus/pointerdown and on route entry, so
//    the chunk downloads in parallel with the route's data instead of after it) ─
// AppShell mounts the rail on wide signed-in screens and on drawer open elsewhere.
// Starting this import at module load would also fetch the rail on public and light-account routes.
const LazyRail = lazyWithPreload(() => import('@/src/components/shell/Rail').then((m) => ({ default: m.Rail })));
// Perf: the palette and cmdk are needed only once ⌘K / Search is first used. Own chunk, mounted on first open, then kept mounted.
const CommandPaletteHost = lazyWithPreload(() => import('@/src/components/shell/CommandPaletteHost').then((m) => ({ default: m.CommandPaletteHost })));
interface RouteDataContext {
  overviewAccess?: ProjectOverviewAccess;
  orgId: string;
  client: QueryClient;
  canViewWorkOrderPlan?: boolean;
  canReadClaims?: boolean;
  canViewBilling?: boolean;
  viewer?: ProjectOrdersViewer;
}

interface PreloadRule {
  path: string;
  data?: (params: Readonly<Record<string, string | undefined>>, context: RouteDataContext, search: URLSearchParams, hash?: string) => void;
}

/** Activity opens with history; other tabs start their shared header reads. */
const preloadProjectEntry: NonNullable<PreloadRule['data']> = ({ projectId, tab }, { client, orgId, overviewAccess }) => {
  if (!projectId) return;
  if (tab === 'activity' || tab === 'history') preloadProjectActivity(client, orgId, projectId);
  else preloadProjectHeader(client, orgId, projectId, overviewAccess);
};

const PRELOAD_RULES: PreloadRule[] = [
    {
        path: '/projects/:projectId/orders',
        data: (params, context, search) => {
            const { projectId } = params;
            preloadProjectEntry(params, context, search);
            if (projectId)
                preloadProjectOrders(context.client, context.orgId, projectId, context.canViewWorkOrderPlan === true, context.viewer);
        }
    },
    ...['contract', 'billing', 'work-orders'].map((tab): PreloadRule => ({
        path: `/projects/:projectId/${tab}`,
        data: (params, context, search) => {
            const { projectId } = params;
            const { client, orgId, canReadClaims, canViewBilling, viewer } = context;
            preloadProjectEntry(params, context, search);
            if (projectId && tab === 'contract') {
                preloadContractProject(client, orgId, projectId, canViewBilling === true, viewer);
            }
            const id = search.get('open');
            const type = search.get('openType');
            if (!projectId || !id)
                return;
            if (canReadClaims && (type === 'billingClaim' || type === 'workOrderClaim')) {
                preloadClaimDrawer(client, orgId, projectId, id);
            }
            if (canViewBilling && type === 'workOrder') {
                preloadOrderReconciliation(client, orgId, projectId, id, viewer);
            }
        }
    })),
    ...Object.keys(PROJECT_TAB_CHUNKS)
      .map((area) => `/projects/:projectId/${area}`)
      .filter((path) => path !== '/projects/:projectId/orders' && path !== '/projects/:projectId/contract')
      .map((path) => ({ path, data: preloadProjectEntry })),
    { path: '/projects/:projectId/overview', data: ({ projectId }, { client, orgId, overviewAccess }) => {
            if (projectId)
                preloadProjectOverview(client, orgId, projectId, overviewAccess);
        } },
    { path: '/projects/:projectId/:tab', data: preloadProjectEntry },
    { path: '/projects/:projectId', data: ({ projectId }, { client, orgId, overviewAccess }) => {
            if (projectId)
                preloadProjectOverview(client, orgId, projectId, overviewAccess);
        } },
    { path: '/work-orders/:id/:area', data: ({ id, area }, { orgId, client }) => {
            if (id)
                preloadWorkOrder(client, orgId, id, { primaryOnly: ['checks', 'inspections', 'closeout'].includes(area ?? '') });
        } },
    { path: '/work-orders/:id', data: ({ id }, { orgId, client }, _search, hash) => {
            if (id)
                preloadWorkOrder(client, orgId, id, { primaryOnly: isWorkOrderChecksHash(hash ?? '') });
        } },
    { path: '/tasks/:id', data: ({ id }, { orgId, client }) => {
            if (id)
                preloadTask(client, orgId, id);
        } }
];

const isWorkOrderChecksHash = (hash: string): boolean => /^#wo-(checks|inspections|closeout)$/.test(hash);
const preloadHref = (pathname: string, search: string, hash: string): string =>
  pathname + search + (/^\/work-orders\/[^/]+\/?$/.test(pathname) && isWorkOrderChecksHash(hash) ? hash : '');

/** Start code immediately; identity-scoped data is available only inside the authenticated shell. */
// eslint-disable-next-line react-refresh/only-export-components -- shared navigation entry point
export function preloadForPath(pathname: string, context?: RouteDataContext): void {
  preloadRouteCode(pathname);
  const codeRule = preloadRuleForPath(pathname);
  const rule = PRELOAD_RULES.find((candidate) => candidate.path === codeRule?.path);
  if (context && rule?.data) {
    const match = matchPath(rule.path, normalizePath(pathname));
    const [, search] = pathname.split('#', 1)[0].split('?', 2);
    const hash = pathname.includes('#') ? `#${pathname.split('#', 2)[1]}` : '';
    if (match) rule.data(match.params, context, new URLSearchParams(search), hash);
  }
}

/** Observe navigation before a React transition can wait for the destination to render. */
// eslint-disable-next-line react-refresh/only-export-components -- the shell and navigation tests use the same subscription
export function subscribeToRoutePreloads(router: DataRouter, preload: (href: string) => void): () => void {
  let previousHref: string | undefined;
  const onRoute = ({ navigation, location }: RouterState) => {
    const { pathname, search, hash } = navigation.location ?? location;
    const href = preloadHref(pathname, search, hash);
    if (href === previousHref) return;
    previousHref = href;
    preload(href);
  };
  const unsubscribe = router.subscribe(onRoute);
  onRoute(router.state);
  return unsubscribe;
}

const AppRouterContext = React.createContext<DataRouter | null>(null);

/**
 * Model B (ADR-0020, AC-IXD-PROJ-002): the legacy `/sales/:opportunityId` deep link redirects
 * (replace) to the ONE canonical detail route `/projects/:opportunityId`. `:opportunityId` IS
 * the `projects.id`, so no id translation. Kept as a transitional route so old links + any cached
 * ⌘K rows still resolve; once external links are confirmed migrated it can be dropped.
 */
const SalesDetailRedirect: React.FC = () => {
  const { opportunityId = '' } = useParams<{ opportunityId: string }>();
  return <Navigate to={`/projects/${opportunityId}`} replace />;
};

/** Compatibility entry for the former all-in-one Administration page. */
const AdministrationEntryRedirect: React.FC = () => {
  const { hash } = useLocation();
  const { role } = useAuth();
  const holdsPersonDocuments = roleHasCapability(useBuiltInRoleKey(), 'people_documents_view');
  const target = hash === '#budget-account-map'
    ? '/administration/accounting#budget-account-map'
    : hash === '#org-project-number-pattern'
      ? '/administration/projects#org-project-number-pattern'
      : role === 'Finance'
        ? '/administration/exchange-rates'
        // Walk G9: the roles the menu sends to the people register land there, not on Users (which refuses them).
        : role === 'Project Manager' || (role === 'Engineer' && holdsPersonDocuments)
          ? '/administration/people'
          : '/administration/users';
  return <Navigate to={target} replace />;
};

// 2895: the billing board and billing plan gate on billingWork, so the Billing Officer job role reaches them without the rest of Finance.
export const FinanceAccessRoute: React.FC<{ children: React.ReactNode; entity?: 'finance' | 'billingWork' }> = ({ children, entity = 'finance' }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const may = usePermission();
  if (!may('view', entity)) {
    return <AccessDenied title={t('financeHub:hub.noAccessTitle', 'Finance')} sub={t('financeHub:hub.noAccessDescription', 'Finance is available to Finance, Executive and Admin roles.')} onBack={() => navigate('/')} />;
  }
  return <>{children}</>;
};

export const BillingPlanAccessRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const may = usePermission();
  if (!may('view', 'billingPlan')) {
    return <AccessDenied title={t('financeHub:hub.noAccessTitle', 'Finance')} sub={t('financeHub:hub.noAccessDescription', 'Finance is available to Finance, Executive and Admin roles.')} onBack={() => navigate('/')} />;
  }
  return <>{children}</>;
};

const WorkInHandAccessRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useTranslation('workInHand');
  const navigate = useNavigate();
  const may = usePermission();
  if (!may('view', 'workInHand')) {
    return <AccessDenied title={t('title', 'Work in hand')} sub={t('access.denied', 'Work in hand is available to Finance, Executive, Admin, and Project Managers for their assigned projects.')} onBack={() => navigate('/')} />;
  }
  return <>{children}</>;
};

const AdministrationSettingsFrame = React.lazy(() => import('./pages/Administration').then(({ AdministrationAllSettingsFrame }) => ({ default: AdministrationAllSettingsFrame })));
const InAdministration: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AdministrationSettingsFrame section={null}>{children}</AdministrationSettingsFrame>
);

export const FinanceLegacyRedirect: React.FC<{ to: string; paymentsView?: boolean }> = ({ to, paymentsView = false }) => {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  if (paymentsView) params.set('view', 'payments');
  const search = params.toString();
  return <Navigate to={{ pathname: to, search: search ? `?${search}` : '', hash: location.hash }} replace />;
};

/**
 * The application's route table as DATA (NFR-M365SEP-008). `AppRoutes` renders this config via
 * `useRoutes`, so the array is the single source of truth shared by the running app AND by tests
 * that must prove a redirect target resolves to a real route — never the `*` catch-all. Asserting
 * against THIS array (not a hand-written list of paths, not a router a test invented) is what
 * catches a redirect to a route the application does not serve: the token-custody callback used to
 * redirect to `/admin/integrations`, which does not exist, so every completed connect landed on
 * Not Found (m365-operator-client-separation spec §1.3).
 */
/**
 * Gate one route on a resolved switch (AC-PLN-008). A one-line wrapper so every gated route reads
 * the same way and nobody hand-rolls a second resolution path; `<FeatureRoute>` owns the states.
 */
const gated = (feature: EntitleableKey, element: React.ReactNode): React.ReactNode => (
  <FeatureRoute feature={feature} element={element} />
);

// eslint-disable-next-line react-refresh/only-export-components -- route data is shared with route-table tests
export const appRouteConfig: RouteObject[] = [
  { path: '/', element: <ExecutiveDashboard /> },
  { path: '/home', element: <LegacyHomeRedirect /> },
  { path: '/projects', element: <Projects /> },
  // B-9 (AC-W2-IA-004): /projects/:id/:tab? — all five tabs are deep-linkable symmetrically
  //   (budget is just another :tab value). Both routes render ProjectDetail; the component reads
  //   :tab and defaults to 'overview'. A backward-compat alias keeps old /budget links working.
  // One-step create (#806): a static segment, so it outranks `:projectId` below.
  { path: '/projects/new', element: <ProjectNew /> },
  { path: '/projects/work-in-hand', element: <WorkInHandAccessRoute><WorkInHandPage /></WorkInHandAccessRoute> },
  { path: '/projects/:projectId/:tab', element: <ProjectDetail /> },
  { path: '/projects/:projectId', element: <ProjectDetail /> },
  { path: '/sales', element: gated('sales_pipeline', <SalesPipeline />) },
  // Model B: the canonical detail route is /projects/:id; /sales/:id redirects there.
  { path: '/sales/:opportunityId', element: gated('sales_pipeline', <SalesDetailRedirect />) },
  {
    path: '/procurement',
    element: gated('procurement', (
      <Suspense fallback={<LoadingFallback />}>
        <ProcurementPage />
      </Suspense>
    )),
  },
  { path: '/procurement/new', element: gated('procurement', <ProcurementCreate />) },
  { path: '/procurement/:procurementId/purchase-orders/:orderId/print', element: gated('procurement', <PurchaseOrderPrintPage />) },
  // Tabbed record shell (mirrors /projects/:id/:tab). The bare /procurement/:id keeps working
  //   (defaults to the Overview tab); :tab deep-links a panel.
  { path: '/procurement/:procurementId', element: gated('procurement', <ProcurementDetails />) },
  { path: '/procurement/:procurementId/:tab', element: gated('procurement', <ProcurementDetails />) },
  { path: '/timesheets/review', element: gated('timesheets', <TimesheetReviewPage />) },
  { path: '/timesheets', element: gated('timesheets', <TimesheetsPage />) },
  { path: '/approvals', element: <ApprovalsPage /> },
  { path: '/companies', element: gated('crm', <CompaniesPage />) },
  // #1504 S5 (FR-ODC-111): the Odoo directories, read from PMO's mirror. Reached from the Odoo card.
  { path: '/master-data/:kind', element: <MasterDataPage /> },
  // CW-4b: /companies/:id — the routable Company record page (retires the drawer-as-record).
  { path: '/companies/:companyId/:tab', element: gated('crm', <CompanyDetailPage />) },
  { path: '/companies/:companyId', element: gated('crm', <CompanyDetailPage />) },
  { path: '/contacts', element: gated('crm', <ContactsPage />) },
  // CW-4b: /contacts/:id — the routable Contact record page (retires the drawer-as-record).
  { path: '/contacts/:contactId/:tab', element: gated('crm', <ContactDetailPage />) },
  { path: '/contacts/:contactId', element: gated('crm', <ContactDetailPage />) },
  // Incidents is hidden behind the interim `incidents` UI feature flag (UI-hide-first):
  //   FeatureRoute renders the page when enabled, else redirects deep-links to home instead of
  //   404. CW-4a: /incidents/:id is the routable detail page when the module is on.
  { path: '/incidents', element: <FeatureRoute feature="incidents" element={<IncidentsPage />} /> },
  { path: '/incidents/closing-time', element: <FeatureRoute feature="incidents" element={<ClosingTimeReportPage />} /> },
  { path: '/incidents/:incidentId/:tab', element: <FeatureRoute feature="incidents" element={<IncidentDetailPage />} /> },
  { path: '/incidents/:incidentId', element: <FeatureRoute feature="incidents" element={<IncidentDetailPage />} /> },
  // B-1 (AC-W2-IXD-001/002): My Tasks — IC-scoped own-assigned cross-project task list.
  { path: '/my-tasks', element: <MyTasksPage /> },
  // #3281: Task record page — RLS enforces read scope; absent or unreadable id renders not-found.
  { path: '/tasks/:id', element: <TaskDetailPage /> },
  // #1982: Calendar — tasks by due date + milestones by target date across projects (RLS-scoped reads, every role).
  { path: '/calendar', element: <CalendarPage /> },
  // #526: Meetings — minuted meetings with attendees, action items and view-only shares.
  //   Reads are RLS-scoped (attendance ∪ author ∪ grant ∪ Admin, migration 0205), so the routes
  //   exist for every role; the detail renders a calm not-found for an unshared meeting.
  { path: '/meetings', element: <MeetingsPage /> },
  { path: '/meetings/new', element: <MeetingCreatePage /> },
  { path: '/meetings/:meetingId/:tab', element: <MeetingDetailPage /> },
  { path: '/meetings/:meetingId', element: <MeetingDetailPage /> },
  // #775: expense claims and cash advances.
  { path: '/expenses', element: <ExpenseClaimsPage /> },
  { path: '/expenses/new', element: <ExpenseClaimNewPage /> },
  { path: '/expenses/:claimId', element: <ExpenseClaimDetailPage /> },
  { path: '/material-requests', element: <MaterialRequestsPage /> },
  { path: '/material-requests/new', element: <MaterialRequestNewPage /> },
  { path: '/material-requests/settings', element: <InAdministration><MaterialRequestSettingsPage /></InAdministration> },
  { path: '/purchase-types/settings', element: gated('procurement', <InAdministration><PurchaseTypeSettingsPage /></InAdministration>) },
  { path: '/equipment-plans', element: gated('procurement', <EquipmentPlansPage />) },
  { path: '/equipment-plans/settings', element: gated('procurement', <InAdministration><EquipmentPlanSettingsPage /></InAdministration>) },
  { path: '/material-requests/:requestId/edit', element: <MaterialRequestNewPage /> },
  { path: '/material-requests/:requestId/delivery-note', element: <DeliveryNotePrintPage /> },
  { path: '/material-requests/:requestId', element: <MaterialRequestDetailPage /> },
  { path: '/work-orders', element: <WorkOrdersPage /> },
  { path: '/work-orders/:id/:area', element: <WorkOrderDetailPage /> },
  { path: '/work-orders/:id', element: <WorkOrderDetailPage /> },
  // #2596: daily safety records per work order and day, and the monthly safety summary.
  { path: '/safety-days/:dayId', element: <SafetyDayFormPage /> },
  { path: '/safety', element: <SafetySummaryPage /> },
  { path: '/imprest', element: gated('imprest', <ImprestFloatsPage />) },
  { path: '/imprest/:floatId', element: gated('imprest', <ImprestFloatDetailPage />) },
  // #1519: equipment usage grid, asset reference and per-asset costing.
  { path: '/equipment', element: <EquipmentHomePage /> },
  { path: '/equipment/assets', element: <EquipmentAssetsPage /> },
  // #3275: expiring documents moved under HR; the old Equipment address keeps working.
  { path: '/expiring-documents', element: <ExpiringDocumentsPage /> },
  { path: '/equipment/expiring', element: <Navigate to="/expiring-documents" replace /> },
  { path: '/equipment/availability', element: <EquipmentAvailabilityPage /> },
  { path: '/equipment/assets/:assetId', element: <EquipmentAssetDetailPage /> },
  // #1522: daily site reports per work order and the QS validation queue.
  { path: '/site-reports', element: <SiteReportsPage /> },
  { path: '/site-reports/crews', element: <CrewPunctualityPage /> },
  { path: '/site-reports/:reportId', element: <SiteReportDetailPage /> },
  { path: '/quantity-changes', element: <QuantityChangesPage /> },
  { path: '/quantity-changes/:requestId', element: <QuantityChangeDetailPage /> },
  // #3275: the HR group — the people register, crews and clearance.
  { path: '/people', element: <PeoplePage /> },
  // #2528: crews, the roster per work order and the daily attendance tick.
  { path: '/crews', element: <CrewsPage /> },
  { path: '/clearance', element: <ClearancePage /> },
  { path: '/clearance/:personId', element: <PersonClearancePage /> },
  // #2708: leave and sick requests; the rail entry appears only where the organisation switched them on.
  { path: '/leave', element: <LeaveRequestsPage /> },
  // #2584: subcontractor progress certificates and the subcontractor rate card (gated by the procurement plan switch).
  { path: '/subcontract-certificates', element: gated('procurement', <SubcontractCertificatesPage />) },
  { path: '/subcontract-certificates/:certificateId', element: gated('procurement', <SubcontractCertificateDetailPage />) },
  { path: '/equipment/people/:personId', element: <PersonDetailPage /> },
  { path: '/reports', element: <FinanceLegacyRedirect to="/finance/reports" /> },
  { path: '/administration', element: <AdministrationEntryRedirect /> },
  { path: '/administration/users', element: <AdministrationPage /> },
  { path: '/administration/people', element: <AdministrationPage /> },
  // #3275: Clearance lives under HR now; the Administration address keeps working.
  { path: '/administration/clearance', element: <InAdministration><ClearancePage /></InAdministration> },
  { path: '/administration/clearance/:personId', element: <InAdministration><PersonClearancePage /></InAdministration> },
  { path: '/administration/all-settings', element: <AllSettingsPage /> },
  { path: '/administration/integrations', element: <AdministrationPage /> },
  { path: '/administration/accounting', element: <AdministrationPage /> },
  { path: '/administration/projects', element: <AdministrationPage /> },
  { path: '/administration/credits', element: <AdministrationPage /> },
  { path: '/administration/exchange-rates', element: gated('multi_currency', <AdministrationPage />) },
  { path: '/administration/cost-attribution', element: <AdministrationPage /> },
  { path: '/administration/usage', element: <AdministrationPage /> },
  { path: '/administration/features', element: <AdministrationPage /> },
  { path: '/administration/terminology', element: <AdministrationPage /> },
  // Keep malformed/deprecated Administration section links inside the Administration shell so
  // they can be replaced with Users instead of falling through to the global 404 route.
  { path: '/administration/:section', element: <AdministrationPage /> },
  // Finance section. Each area has one canonical URL; Statements keeps its existing page.
  { path: '/finance', element: <FinanceAccessRoute><FinanceHubPage /></FinanceAccessRoute> },
  { path: '/finance/receivables', element: <FinanceAccessRoute><FeatureRoute feature="revenue" element={<ReceivablesPage />} /></FinanceAccessRoute> },
  { path: '/finance/receivables/invoices', element: <FinanceAccessRoute><FeatureRoute feature="revenue" element={<ReceivablesPage />} /></FinanceAccessRoute> },
  { path: '/finance/receivables/payments', element: <FinanceAccessRoute><FeatureRoute feature="revenue" element={<ReceivablesPage />} /></FinanceAccessRoute> },
  { path: '/finance/billing-board', element: <FinanceAccessRoute entity="billingWork"><FeatureRoute feature="revenue" element={<BillingBoardPage />} /></FinanceAccessRoute> },
  { path: '/finance/billing-plan', element: <BillingPlanAccessRoute><FeatureRoute feature="revenue" element={<BillingPlanPage />} /></BillingPlanAccessRoute> },
  { path: '/finance/payables', element: <FinanceAccessRoute><FeatureRoute feature="procurement" element={<PayablesPage />} /></FinanceAccessRoute> },
  { path: '/finance/reports', element: <FinanceAccessRoute><FeatureRoute feature="management_pack" element={<ManagementPackPage />} /></FinanceAccessRoute> },
  { path: '/finance/work-in-hand', element: <WorkInHandAccessRoute><FeatureRoute feature="revenue" element={<WorkInHandPage />} /></WorkInHandAccessRoute> },
  { path: '/finance/opening-balances', element: <FinanceAccessRoute><OpeningBalancesPage /></FinanceAccessRoute> },
  { path: '/finance/statements', element: <FinanceAccessRoute>{gated('financial_statements', <FinancialStatementsPage />)}</FinanceAccessRoute> },
  // #895 manual journals: role-gated like the Finance hub (Finance·Executive·Admin); the RPCs re-check the role.
  { path: '/journals', element: <FinanceAccessRoute><JournalsPage /></FinanceAccessRoute> },
  { path: '/sales-invoices', element: <FinanceLegacyRedirect to="/finance/receivables" /> },
  { path: '/sales-invoices/:invoiceId', element: gated('sales_invoices', <SalesInvoicesPage />) },
  { path: '/incoming-payments', element: <FinanceLegacyRedirect to="/finance/receivables" paymentsView /> },
  { path: '/incoming-payments/:receiptId', element: <IncomingPaymentsPage /> },
  { path: '/revenue-by-project', element: <FinanceLegacyRedirect to="/finance/reports" /> },
  { path: '/erp-purchases', element: gated('erp_purchases', <ErpPurchasesPage />) },
  { path: '/financial-statements', element: <FinanceLegacyRedirect to="/finance/statements" /> },
  // M365 connection-model (D2): the personal-connect surface any active member of an entitled
  //   org can reach. This is the route the token-custody callback redirects to (Phase A) —
  //   AC-M365SEP-018 asserts it resolves here so the callback never falls through to the catch-all.
  { path: '/integrations', element: <IntegrationsPage /> },
  // I4: My Views list (/views) — before /:viewId to avoid wildcard collision.
  { path: '/views', element: <FeatureRoute feature="user_views" element={<MyViewsPage />} /> },
  // I4: Create builder — literal 'new' before /:viewId param.
  { path: '/views/new', element: <FeatureRoute feature="user_views" element={<ViewBuilderPage mode="create" />} /> },
  // I4: Edit builder — /:viewId/edit is more specific than /:viewId alone.
  { path: '/views/:viewId/edit', element: <FeatureRoute feature="user_views" element={<ViewBuilderPage mode="edit" />} /> },
  // I3: User-view renderer: /views/:viewId. Declared after /views/new and /views/:viewId/edit to
  //   avoid wildcard collision.
  { path: '/views/:viewId', element: <FeatureRoute feature="user_views" element={<UserViewRenderer />} /> },
  // Personal profile language settings (RIS slice): every signed-in user's interface-language
  //   override. Declared before the `*` catch-all so it resolves to a real route.
  { path: '/settings/profile', element: <ProfileSettingsPage /> },
  // Stock (#1512). Every segment is static or under /documents, so none can shadow another.
  { path: '/stock', element: gated('stock', <StockOnHandPage />) },
  // #3275: the material master list, Stock's item list (setup keeps units and locations only).
  { path: '/stock/materials', element: gated('stock', <MaterialsPage />) },
  { path: '/stock/setup', element: gated('stock', <StockSetupPage />) },
  { path: '/stock/documents', element: gated('stock', <StockDocumentsPage />) },
  { path: '/stock/documents/:documentId', element: gated('stock', <StockDocumentDetailPage />) },
  { path: '/stock/documents/:documentId/edit', element: gated('stock', <StockCountPage />) },
  { path: '/stock/ledger', element: gated('stock', <StockLedgerPage />) },
  { path: '/stock/reorder', element: gated('stock', <StockReorderPage />) },
  { path: '/stock/transfers', element: gated('stock', <StockTransfersPage />) },
  { path: '/stock/transfers/new', element: gated('stock', <StockTransferSendPage />) },
  { path: '/stock/transfers/:transferId/print', element: gated('stock', <StockTransferPrintPage />) },
  { path: '/work-orders/:id/material-completion', element: gated('stock', <WorkOrderMaterialCompletionPage />) },
  { path: '/stock/transfers/:transferId', element: gated('stock', <StockTransferDetailPage />) },
  { path: '/stock/work-order-transfer', element: gated('stock', <StockWorkOrderTransferPage />) },
  { path: '/stock/work-order-transfer/:transferId', element: gated('stock', <StockWorkOrderTransferDetailPage />) },
  { path: '/stock/usage-standards', element: gated('stock', <UsageStandardsPage />) },
  { path: '/stock/at-risk', element: gated('stock', <StockAtRiskPage />) },
  { path: '/stock/opening', element: gated('stock', <StockOpeningHistoryPage />) },
  { path: '/stock/new/:kind', element: gated('stock', <StockMovementFormPage />) },
  { path: '*', element: <NotFoundPage /> },
];

// memo: ShellChrome re-renders on every record-cache settle; the routes only depend on the location.
export const AppRoutes: React.FC = React.memo(function AppRoutes() {
  const location = useLocation();
  const routes = useRoutes(appRouteConfig);
  return <Suspense fallback={<LoadingFallback />}><RouteCatalogues namespaces={namespacesForPath(location.pathname)}>{routes}</RouteCatalogues></Suspense>;
});

// ── Shell chrome (inside the workspace provider + AgentRuntimeProvider) ───────
/**
 * #3041: the palette is its own chunk. Once the opening screen's data has settled, fetch it on the person's first sign of presence
 * (pointer, touch, scroll or key) or after a long quiet, whichever is first, and only when the browser is idle. The download never
 * competes with the first screen on a slow link, and the shortcut still finds the chunk ready. (If the shortcut itself is first,
 * opening the palette starts the same download.)
 */
const PALETTE_PREFETCH_QUIET_MS = 8000;
const PALETTE_PRESENCE_EVENTS = ['pointermove', 'pointerdown', 'touchstart', 'scroll', 'keydown'] as const;
const PalettePrefetch: React.FC = () => {
  const settled = useAfterFirstData();
  useEffect(() => {
    if (!settled) return;
    let idle: number | undefined;
    let done = false;
    const warm = () => { void CommandPaletteHost.preload(); };
    const start = () => {
      if (done) return;
      done = true;
      cleanupListeners();
      if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(warm, { timeout: 5000 });
      else warm();
    };
    const cleanupListeners = () => {
      for (const type of PALETTE_PRESENCE_EVENTS) window.removeEventListener(type, start, true);
      window.clearTimeout(timer);
    };
    for (const type of PALETTE_PRESENCE_EVENTS) window.addEventListener(type, start, { capture: true, passive: true, once: true });
    const timer = window.setTimeout(start, PALETTE_PREFETCH_QUIET_MS);
    return () => {
      done = true;
      cleanupListeners();
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, [settled]);
  return null;
};

export const ShellChrome: React.FC = React.memo(function ShellChrome() {
  const realRole = useOptionalRealRole();
  const { effectiveRole } = useEffectiveRole();
  const priceVisibilityReady = React.useSyncExternalStore(subscribeHidePrices, isPriceVisibilityResolved, () => false);
  const location = useLocation();
  const { pathname, search, hash } = location;
  const router = React.useContext(AppRouterContext);
  usePrimaryRoutePrefetch(router, effectiveRole);
  const { currentUser, session, loading } = useAuth();
  const orgId = currentUser?.org_id;
  const may = usePermission();
  const canViewWorkOrderPlan = may('view', 'workOrderPlan');
  const canReadClaims = may('view', 'progressClaim');
  const canViewBilling = may('view', 'salesInvoice');
  const preload = useCallback((href: string) => {
    // #3392: access travels while the price answer is still in flight, so the price-free project row read
    // starts at the page commit instead of behind the answer. The price-bearing reads stay gated on the
    // resolved answer inside the preloaders; priceVisibilityReady re-fires this preload for the current
    // route the moment the answer lands, so those reads still start without a navigation.
    preloadForPath(href, orgId && currentUser ? { orgId, client: queryClient, canViewWorkOrderPlan, canReadClaims, canViewBilling, viewer: currentUser, overviewAccess: !loading && session ? { may, realRole } : undefined } : undefined);
  // #3392: priceVisibilityReady stays a dependency though the body no longer reads it — its flip re-creates this callback so the subscription effect below re-fires the route preload and the masked reads start the moment the answer lands.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the deliberate retrigger above
  }, [orgId, canViewWorkOrderPlan, canReadClaims, canViewBilling, currentUser, may, realRole, loading, session, priceVisibilityReady]);
  const firstContentReady = useAfterFirstData();
  const preloadOnIntent = useDeferredRoutePreload(preload, firstContentReady);
  useEffect(() => {
    if (!firstContentReady || (pathname !== '/' && pathname !== '/approvals')) return;
    return afterPaintIdle(() => { void import('@/src/lib/repositories/expenseClaims').catch(() => undefined); });
  }, [pathname, firstContentReady]);
  const { t } = useTranslation();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteSeen, setPaletteSeen] = useState(false);
  useEffect(() => { if (paletteOpen) setPaletteSeen(true); }, [paletteOpen]);
  const [railOpen, setRailOpen] = useState(false);
  usePriceVisibilitySync();
  const paletteTriggerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (router) return subscribeToRoutePreloads(router, preload);
  }, [router, preload]);

  // Standalone shell renders can still use a declarative router.
  useEffect(() => {
    if (!router) preload(preloadHref(pathname, search, hash));
  }, [router, pathname, search, hash, preload]);

  // A2: Read panel open-state controls from AgentRuntimeProvider context.
  // These are stable callbacks (never change identity), safe to use here.
  const { togglePanel, openPanel, open: assistantOpen } = useAgentRuntimeContext();
  // The two deployment-gated keys: entitlement AND the env kill switch, in ONE place (useFeature).
  // An operator cannot grant what the deployment turned off, and the env flag still hides the
  // surface for every org (S3 constraint; `aiComposer` stays an env-only sub-flag).
  const assistantEntitled = useFeature('agent_assistant');
  const userViewsEntitled = useFeature('user_views');

  // A2: Register ⌘J / Ctrl+J global hotkey — flag-gated (FR-AP-004).
  useAssistantHotkey({
    enabled: assistantEntitled,
    onToggle: togglePanel,
  });

  // Cache-only record lists (#840) — read from whatever the index / detail pages already loaded;
  // the shell NEVER triggers a list fetch just to name a crumb. A cold deep link keeps its parent
  // until the page's own query resolves, then shows the record name or "Not found". A Loss-Tender deal (Blocker 1,
  // AC-IXD-PROJ-005, ADR-0020 §4) lives in neither the active-projects nor open-pipeline cache, so
  // it resolves from the project detail record or the lost-deals cache (unioned into
  // `opportunities`). The incidents list is read although the `incidents` flag hides the module
  // (CW-4a): the routes redirect, so it stays dormant — a one-line flag flip, do NOT "tidy" it away.
  const { lists: cachedLists, resolved: recordResolved } = useCachedRecordLists(pathname);
  const { projects, opportunities, procurements, companies, contacts } = cachedLists;
  const userViewsList = cachedLists.userViews;
  const contextualParent = useMemo(() => {
    return contextualListReturnNavigation(pathname, location.state);
  }, [location.state, pathname]);

  // Desktop breadcrumb navigation pushes the same clean return entry the mobile BackBar uses:
  // the validated list path plus its one-shot scroll-restore state (no pmoListReturn on the list).
  const breadcrumbNavigate = useReturnNavigate();

  // The shell already has enough cached record data to render the detail breadcrumb before a lazy
  // page chunk mounts. Publish that same identity before paint so an immediate Assistant turn made
  // from the loading shell is grounded; detail pages republish the identical value once mounted.
  const { setEntity } = useAgentContextPublisher();
  const routeEntity = useMemo(
    () =>
      agentEntityForPath(pathname, {
        projects,
        opportunities,
        procurements,
        companies,
        contacts,
      }),
    [pathname, projects, opportunities, procurements, companies, contacts],
  );
  useLayoutEffect(() => {
    setEntity(routeEntity);
    return () => setEntity(undefined);
  }, [routeEntity, setEntity]);

  // ⌘K record search and the palette rows live with the palette's own chunk (CommandPaletteHost, #3041): the record lists load only
  // while it is open (#840) — never on a cold page load. (AC-CMDK-001/003/004/005)

  // Global ⌘K / Ctrl-K → open the command palette.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        paletteTriggerRef.current = document.activeElement as HTMLElement;
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const openPalette = useCallback(() => {
    paletteTriggerRef.current = document.activeElement as HTMLElement;
    setPaletteOpen(true);
  }, []);
  // Stable callbacks/elements so the memoised Rail and ContextBar skip shell re-renders.
  const closeRail = useCallback(() => setRailOpen(false), []);
  const toggleRail = useCallback(() => setRailOpen((v) => !v), []);
  const feedbackWidget = useMemo(() => <DeferredFeedbackWidget />, []);
  const assistantPanel = useMemo(() => <AssistantPanelSlot open={assistantOpen} />, [assistantOpen]);

  // Breadcrumb derives from the ROUTE (URL is the source of truth) — no tab
  // state. A detail route resolves its record name from the cached index lists;
  // a placeholder route reads its own page title; the module segment navigates
  // to its index. (AC-NAV-003/004/005)
  const breadcrumb = useMemo<BreadcrumbPart[]>(() => {
    if (pathname === '/settings/profile') {
      return [{ label: t('shell.nav.profileSettings', 'Profile & preferences') }];
    }
    if (pathname === '/administration/clearance' || pathname.startsWith('/administration/clearance/')) {
      const detail = pathname !== '/administration/clearance';
      return [
        { label: t('admin.nav.title', 'Administration'), href: '/administration', onClick: () => breadcrumbNavigate('/administration') },
        { label: t('administration:clearance.navLabel', 'Clearance'), ...(detail ? { href: '/administration/clearance', onClick: () => breadcrumbNavigate('/administration/clearance') } : {}) },
        ...(detail ? [{ label: recordLabelForPath(pathname, cachedLists) ?? t('administration:clearance.person.heading', 'Cleared-for-site checklist') }] : []),
      ];
    }
    const recordListPath = (location.state as { recordContext?: { listPath?: string } } | null)?.recordContext?.listPath;
    const invoiceRecordLabel = (location.state as { recordContext?: { recordLabel?: string } } | null)?.recordContext?.recordLabel;
    const canonicalReceivablesList = (fallbackPayments = false) => {
      const legacyPath = /^\/(sales-invoices|incoming-payments)(?:$|\?)/.test(recordListPath ?? '')
        ? recordListPath!
        : '';
      const source = legacyPath || recordListPath || `/finance/receivables${location.search}`;
      const parsed = new URL(source, window.location.origin);
      if (parsed.pathname === '/sales-invoices' || parsed.pathname === '/incoming-payments') parsed.pathname = '/finance/receivables';
      parsed.searchParams.delete('layout');
      if (fallbackPayments) parsed.searchParams.set('view', 'payments');
      return `${parsed.pathname}${parsed.search}`;
    };
    if (/^\/sales-invoices\/[^/]+$/.test(pathname)) {
      const listPath = canonicalReceivablesList();
      return [
        {
          label: t('financeHub:nav.finance', 'Finance'),
          href: '/finance',
          onClick: () => breadcrumbNavigate('/finance'),
        },
        {
          label: t('financeHub:hub.receivables', 'Receivables'),
          href: listPath,
          onClick: () => breadcrumbNavigate(listPath),
        },
        { label: invoiceRecordLabel ?? t('shell.nav.invoiceRecord', 'Invoice record') },
      ];
    }
    if (/^\/incoming-payments\/[^/]+$/.test(pathname)) {
      const listPath = canonicalReceivablesList(true);
      return [
        {
          label: t('financeHub:nav.finance', 'Finance'),
          href: '/finance',
          onClick: () => breadcrumbNavigate('/finance'),
        },
        {
          label: t('financeHub:hub.receivables', 'Receivables'),
          href: listPath,
          onClick: () => breadcrumbNavigate(listPath),
        },
        { label: t('financeHub:nav.incomingPayment', 'Incoming payment') },
      ];
    }
    const fromPayables = (location.state as { recordContext?: { origin?: string } } | null)?.recordContext?.origin === 'finance-payables';
    if (fromPayables && /^\/procurement\/[^/]+$/.test(pathname)) {
      const recordLabel = recordLabelForPath(pathname, cachedLists);
      return [
        {
          label: t('financeHub:hub.payablesTitle', 'Payables'),
          href: '/finance/payables',
          onClick: () => breadcrumbNavigate('/finance/payables'),
        },
        {
          label: t('shell.nav.procurement', 'Procurement'),
          href: '/procurement',
          onClick: () => breadcrumbNavigate('/procurement'),
        },
        ...(recordLabel ? [{ label: recordLabel }] : recordResolved ? [{ label: t('shell.breadcrumb.recordNotFound', 'Not found') }] : []),
      ];
    }
    // The pipeline partition the resolvers read = open pipeline ∪ lost deals (Blocker 1). A lost
    // deal is absent from both the open-pipeline cache and the active-projects cache, so it must be
    // unioned in here or its crumb resolves to "Projects > Not found".
    const recordLabel = recordLabelForPath(pathname, cachedLists);
    const orderId = /^\/work-orders\/([^/]+)(?:\/[^/]+)?$/.exec(pathname)?.[1];
    const safetyDay = /^\/safety-days\/([^/]+)$/.test(pathname) ? cachedLists.safetyDays?.[0] : undefined;
    const taskId = /^\/tasks\/([^/]+)$/.exec(pathname)?.[1];
    const taskRecord = taskId ? cachedLists.tasks?.find((item) => item.id === taskId) : undefined;
    const order = orderId
      ? cachedLists.workOrders?.find((item) => item.id === orderId)
      : safetyDay
        ? cachedLists.workOrders?.find((item) => item.id === safetyDay.work_order_id)
        : taskRecord?.work_order_id
          ? cachedLists.workOrders?.find((item) => item.id === taskRecord.work_order_id)
          : undefined;
    const resolvedProjectId = order?.project_id ?? taskRecord?.project_id ?? undefined;
    const parentProject = resolvedProjectId
      ? cachedLists.projects?.find((item) => item.id === resolvedProjectId)
      : undefined;
    const taskMeeting = taskRecord?.meeting_id
      ? cachedLists.meetings?.find((item) => item.id === taskRecord.meeting_id)
      : undefined;
    const taskTrail: TaskTrailContext | undefined = taskRecord
      ? {
          projectId: taskRecord.project_id ?? null,
          workOrderId: taskRecord.work_order_id ?? null,
          workOrder: order ? { id: order.id, label: order.wo_number ?? order.title } : undefined,
          meetingId: taskRecord.meeting_id ?? null,
          meeting: taskMeeting ? { id: taskMeeting.id, title: taskMeeting.title } : undefined,
        }
      : undefined;
    const parts = breadcrumbForPath(
      pathname,
      recordLabel,
      breadcrumbNavigate,
      recordResolved,
      contextualParent,
      // A filtered doorway (e.g. Vendors = Companies?type=Vendor) owns its visible
      // vocabulary in the route-derived parts; the Breadcrumb component keeps a
      // render-level fallback for direct mounts without the router location.
      location.search,
      parentProject ? { id: parentProject.id, name: projectDisplayName(parentProject) } : undefined,
      safetyDay ? { id: safetyDay.work_order_id, label: order?.wo_number ?? order?.title } : undefined,
      taskTrail,
    );
    const contractualName = recordContractualNameForPath(pathname, cachedLists);
    const stageGroup = recordStatusGroupForPath(pathname, { projects, opportunities });
    if ((stageGroup === 'pipeline' || stageGroup === 'lost') && /^\/projects\/[^/]+/.test(pathname) && parts.length > 0) {
      parts[0] = { label: t('shell.nav.sales', 'Sales Pipeline'), href: '/sales', onClick: () => breadcrumbNavigate('/sales') };
    }
    if (!contractualName || parts.length === 0) return parts;
    const current = parts.length - 1;
    return parts.map((part, index) => index === current ? { ...part, title: contractualName } : part);
  }, [
    pathname,
    location.search,
    location.state,
    contextualParent,
    t,
    breadcrumbNavigate,
    cachedLists,
    recordResolved,
    projects,
    opportunities,
  ]);

  // Option A (Task D): stage-aware rail highlight for /projects/:id detail routes.
  // Reuses the same cached lists as the breadcrumb — no new query. The override is
  // null while caches are pending (NavLink URL-based fallback) and resolves on the
  // next render once the pipeline/projects lists settle.
  const railActiveOverride = useMemo<'salesPipeline' | 'projects' | null>(() => {
    const statusGroup = recordStatusGroupForPath(pathname, { projects, opportunities });
    return deriveRailActiveOverride(pathname, statusGroup);
  }, [pathname, projects, opportunities]);

  // AC-W3-N3: filter Navigate items by the viewer's REAL role, plus verified Operator membership.
  // A plain Engineer does not see Sales/Procurement/Companies/Administration; a verified Operator
  // gains Administration. Outside the provider there are no Navigate items.

  // AC-ADMIA-002: a REAL server-confirmed platform Operator gains Administration in ⌘K regardless
  // of base role. Sourced from the settled `useIsOperator()` projection — never effective/preview
  // role — so a plain Engineer stays hidden. Fail-closed (false) while loading.
  const operatorMembership = useOperatorMembership();
  const isOperator = operatorMembership.isOperator;
  const { data: orgFeatures } = useOrgFeatures();
  const needsOperatorRecovery = Boolean(realRole) && operatorMembership.isError &&
    realRole !== UserRole.Admin && realRole !== UserRole.Executive;

  return (
    <>
      {/* ShellChrome already sits inside Shell's AfterFirstData gate, so the prefetch reads the same settled state. */}
      <PalettePrefetch />
      <AppShell
        phoneNav={
          <PhoneNavBar
            onOpenMore={toggleRail}
            onOpenSearch={openPalette}
            moreOpen={railOpen}
          />
        }
        drawerActions={<DeferredAccountMenu showIdentity />}
        rail={
          <RailSlot
            source={LazyRail}
            onNavigate={closeRail}
            onPreloadHref={preloadOnIntent}
            railActiveOverride={railActiveOverride}
            operatorAccessError={needsOperatorRecovery}
            // A2: pass openPanel so the Rail "Assistant" button opens the panel (FR-AP-005).
            onOpenAssistant={assistantEntitled ? openPanel : undefined}
            // A2: thread open state so aria-pressed reflects the actual panel state (WCAG 4.1.2).
            assistantPanelOpen={assistantEntitled ? assistantOpen : undefined}
          />
        }
        header={
          <ContextBar
            breadcrumb={breadcrumb}
            onOpenPalette={openPalette}
            onOpenMore={toggleRail}
            moreOpen={railOpen}
            beforeBell={feedbackWidget}
          />
        }
        banner={<ImpersonationBanner />}
        railOpen={railOpen}
        onCloseRail={closeRail}
        assistantOpen={assistantEntitled ? assistantOpen : false}
        // A2: mount the panel as a sibling of <main> when flag is on (FR-AP-002, D-A2-6).
        assistant={assistantEntitled ? assistantPanel : undefined}
      >
        <AppRoutes />
      </AppShell>
      <DeferredSurveyHost />
      {(paletteOpen || paletteSeen) && (
        <Suspense fallback={null}>
          <CommandPaletteHost
            open={paletteOpen}
            onClose={() => setPaletteOpen(false)}
            returnFocusTo={paletteTriggerRef.current}
            realRole={realRole}
            isOperator={isOperator}
            needsOperatorRecovery={needsOperatorRecovery}
            orgFeatures={orgFeatures}
            userViewsEntitled={userViewsEntitled}
            userViewsList={userViewsList}
            onAskAi={
              assistantEntitled
                ? (query) => {
                    setPaletteOpen(false);
                    openPanel(query);
                  }
                : undefined
            }
          />
        </Suspense>
      )}
    </>
  );
});

// ── Shell (eager — renders after auth is confirmed) ────────────────────────
const Shell: React.FC = () => {
  const { role } = useAuth();
  // The shell's own secondary reads (ownership sync, demo gate, rail facts, badge) start once the
  // opening route's data has settled — the gate lives HERE, above every shell reader.
  return (
    <AfterFirstData>
    <ShellSyncs />
    <AnalyticsPlanSync />
    <EligibleImpersonationProvider realRole={role}>
      <ToastProvider>
        {/* #2123: one tooltip delay group for the whole shell. 400ms of hover intent stops a
            pointer sweeping a table from flashing a panel per cell; Base UI then opens a
            neighbour instantly (data-instant) once one tooltip has opened. */}
        <BaseTooltip.Provider delay={TOOLTIP_OPEN_DELAY_MS} closeDelay={0}>
          {/* A2 (D-A2-5): AgentRuntimeProvider above ShellChrome (above the router)
              so the runtime + open state survive route changes. It is the SOLE
              importer of PmoNativeRuntime (port isolation, AC-AP-024).
              Flag-off: provides runtime=null, open=false — zero overhead.
              ADR-0045 §3: AgentContextProvider nests inside — it reads the router
              location (useLocation, available here since Shell renders inside
              the data router) and is the source useAssistantPanel reads via
              useAgentContext() when threading context on createRun/followUp. */}
          <AgentRuntimeProvider>
            <AgentContextProvider>
              {/* Reliability harden #4: a render throw anywhere in the authenticated
                  shell/routes renders the ErrorBoundary fallback (retry / reload / home)
                  instead of white-screening the SPA. Wrapped inside the providers so a
                  recovery keeps auth/runtime/toast context intact. */}
              <ErrorBoundary>
                {/* #1474: one side-panel document viewer for every document entry point; it sits inside the
                    router (route change closes it) and above the routes so the panel survives list re-renders. */}
                <DocumentViewerProvider>
                  <ShellChrome />
                </DocumentViewerProvider>
              </ErrorBoundary>
            </AgentContextProvider>
          </AgentRuntimeProvider>
        </BaseTooltip.Provider>
      </ToastProvider>
    </EligibleImpersonationProvider>
    </AfterFirstData>
  );
};

/**
 * #2710: a light account (Foreman, Field user) gets its one phone home screen instead of the full shell. Everyone else renders the
 * same `Shell` as before. The database enforces the limit; this only chooses the surface.
 */
const ShellGate: React.FC = () => {
  const { currentUser } = useAuth();
  return isLightAccount(currentUser) ? <AfterFirstData><AnalyticsPlanSync /><LightShell /></AfterFirstData> : <Shell />;
};

const RouteLayout = () => {
  const router = React.useContext(AppRouterContext);
  return <AnalyticsProvider>
    {router && <NavigationFeedback router={router} />}
    <Outlet />
  </AnalyticsProvider>;
};

// ── Router (data router — enables router-level Back/Forward blocking) ──────
/**
 * The application's router, as DATA (#1525). `createBrowserRouter` replaces the plain
 * `<BrowserRouter><Routes>` tree so the shared unsaved-changes guard can hold a browser
 * Back/Forward change (`useBlocker` needs a data router): the router reverts the history entry
 * and keeps the form mounted until the user confirms.
 *
 * Every path, layout, redirect, lazy chunk and the `/` + `/*` history envelope is unchanged:
 * the five public pages stay outside the gates, `<RequireAuth>` then `<RequireInviteAccepted>`
 * still wrap `/oauth/consent` and the whole authenticated shell, and the authenticated shell
 * still resolves its own `appRouteConfig` table via `AppRoutes`, exactly as before.
 * `<AnalyticsProvider>` keeps the position it had between the router and the routes (it reads
 * `useLocation`), now as the root layout route.
 */
// eslint-disable-next-line react-refresh/only-export-components -- the entry point creates the one router instance
export const createAppRouter = (): DataRouter => createBrowserRouter([
  {
    element: <RouteLayout />,
    children: [
      { path: '/login', element: <Suspense fallback={<LoadingFallback />}><LoginPage /></Suspense> },
      { path: '/terms', element: <Suspense fallback={<LoadingFallback />}><TermsPage /></Suspense> },
      { path: '/privacy', element: <Suspense fallback={<LoadingFallback />}><PrivacyPage /></Suspense> },
      { path: '/reset-password', element: <Suspense fallback={<LoadingFallback />}><ResetPasswordPage /></Suspense> },
      { path: '/update-password', element: <UpdatePasswordPage /> },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <RequireInviteAccepted />,
            children: [
              // #728: Supabase's OAuth server sends the browser here to approve an outside
              // client (the PMO CLI). Signed-in only, but outside the app shell.
              { path: '/oauth/consent', element: <OAuthConsentPage /> },
              { path: '/*', element: <ShellGate /> },
            ],
          },
        ],
      },
    ],
  },
]);

// ── Routed application (auth provider lives in the eager Startup boundary) ─────────────────────────
export interface AppProps {
  /**
   * The router instance, created once by the entry point outside React. Tests that mount the root
   * omit it and get a router per mount, so each mount starts from the URL it set up.
   */
  router?: DataRouter;
}

export const RoutedApp: React.FC<AppProps> = ({ router: injectedRouter }) => {
  const { currentUser, role } = useAuth();
  const [router] = useState<DataRouter>(() => injectedRouter ?? createAppRouter());
  usePrimaryRoutePrefetch(router, role, true);
  return (
    <>
      {/* Non-prod backend ribbon (renders null in prod) — see VITE_APP_ENV in docs/environments.md. */}
      <EnvBadge />
      <Suspense fallback={<LoadingFallback />}>
        <RouteCatalogues namespaces={currentUser ? [DEFAULT_NS, 'home'] : [DEFAULT_NS]}>
          <AppRouterContext.Provider value={router}>
            <RouterProvider router={router} />
          </AppRouterContext.Provider>
        </RouteCatalogues>
      </Suspense>
    </>
  );
};


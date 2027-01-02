/**
 * The route table and what loads with it (#3617, F4b): the page stubs, the route data preloaders, the breadcrumb and
 * agent route matching, and the full icon set. The frame (App.tsx) draws without this module and loads it beside the
 * startup code, so the frame no longer parses about 110 page stubs before it paints.
 */
import { ExecutiveDashboard,
  Projects, ProjectNew, ProjectDetail, SalesPipeline, PaymentRequestsPage, PaymentRequestNewPage, PaymentRequestRecordPage, ProcurementPage, ProcurementDetails, ProcurementCreate,
  TimesheetsPage, TimesheetReviewPage, ImprestFloatsPage, WorkOrdersPage, WorkOrderDetailPage,
  ImprestFloatDetailPage, MaterialRequestsPage, MaterialRequestNewPage, MaterialRequestDetailPage,
  DeliveryNotePrintPage, PurchaseOrderPrintPage, MaterialRequestSettingsPage, PurchaseTypeSettingsPage,
  EquipmentPlansPage, EquipmentPlanSettingsPage, EquipmentHomePage, EquipmentAvailabilityPage,
  EquipmentAssetsPage, ExpiringDocumentsPage, PersonDetailPage, EquipmentAssetDetailPage, SiteReportsPage, DailySalesPage, DailyProfitPage,
  SiteReportDetailPage, CrewPunctualityPage, SafetyDayFormPage, SafetySummaryPage, QuantityChangesPage,
  QuantityChangeDetailPage, CrewsPage, LeaveRequestsPage, SubcontractCertificatesPage,
  SubcontractCertificateDetailPage, ApprovalsPage, CompaniesPage, MasterDataPage, CompanyDetailPage,
  ContactsPage, ContactDetailPage, IncidentsPage, ClosingTimeReportPage, IncidentDetailPage,
  AdministrationPage, PersonClearancePage, AllSettingsPage, IntegrationsPage, MyTasksPage, CalendarPage,
  NotFoundPage, UserViewRenderer, MyViewsPage, ViewBuilderPage, MeetingsPage, MeetingDetailPage,
  MeetingCreatePage, ExpenseClaimsPage, ExpenseClaimNewPage, ExpenseClaimDetailPage, SalesInvoicesPage,
  IncomingPaymentsPage, ErpPurchasesPage, FinancialStatementsPage, JournalsPage, ManagementPackPage,
  FinanceHubPage, ReceivablesPage, BillingBoardPage, BillingPlanPage, PayablesPage, PaymentListsPage, PaymentListRecordPage, WorkInHandPage,
  OpeningBalancesPage, ProfileSettingsPage, StockSetupPage, StockOnHandPage, StockDocumentsPage,
  StockDocumentDetailPage, StockLedgerPage, StockMovementFormPage, StockCountPage, StockReorderPage,
  StockTransfersPage, StockTransferSendPage, StockTransferDetailPage, WorkOrderMaterialCompletionPage,
  StockTransferPrintPage, StockWorkOrderTransferPage, StockWorkOrderTransferDetailPage, UsageStandardsPage,
  StockAtRiskPage, StockOpeningHistoryPage, PeoplePage, ClearancePage, MaterialsPage, TaskDetailPage, preloadForPath as preloadRouteCode, preloadRuleForPath,
  normalizePath, namespacesForPath } from './routePreload';
import type { ProjectOverviewAccess } from '@/src/auth/projectOverviewAccess';
import React, { Suspense } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { Navigate, matchPath, useLocation, useNavigate, useParams, useRoutes, type RouteObject } from 'react-router';
import type { QueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { ProjectOrdersViewer } from '@/src/hooks/useWorkOrders';
import { certificateViewQuery, incidentQuery, incomingPaymentQuery, materialCompletionQuery, meetingQuery, personQuery, procurementDetailQuery, quantityChangeQuery, salesInvoiceQuery, siteReportQuery, subjectDocumentsQuery } from '@/src/lib/routeQueries/recordDetails';
import { workOrderQuery } from '@/src/lib/routeQueries/useWorkOrderRecord';
import { orgFeatureQueryKey } from '@/src/hooks/useOrgFeatures';
import type { ResolvedFeatureSet } from '@/src/lib/features';
import { preloadProjectActivity, preloadProjectHeader, preloadProjectOverview, preloadClaimDrawer, preloadContractProject, preloadOrderReconciliation, preloadProjectOrders, preloadTask, preloadWorkOrder } from '@/src/lib/routeData';
import { LoadingFallback } from './components/LoadingFallback';
import { RouteCatalogues } from '@/src/lib/i18n/RouteCatalogues';
// The shell barrel rides in this chunk: pages import BackBar and the route matching through it (#3617).
import { LegacyHomeRedirect } from '@/src/components/shell';
import { usePermission } from '@/src/auth/usePermission';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { FeatureRoute } from '@/src/components/FeatureRoute';
import type { EntitleableKey } from '@/src/lib/features';
import { PROJECT_TAB_CHUNKS } from './pages/project-detail/lazyProjectChunks';
import { ICON_PATHS } from '@/src/components/blocks/Icon/iconPaths';
import { registerIconPaths } from '@/src/components/blocks/Icon';
import { AdministrationEntryRedirect, isWorkOrderChecksHash } from './App';

// eslint-disable-next-line react-refresh/only-export-components -- the frame reads the route matching from this module
export { agentEntityForPath, breadcrumbForPath, recordLabelForPath, recordContractualNameForPath, recordStatusGroupForPath, deriveRailActiveOverride } from '@/src/components/shell/routeMatch';

// Pages render after this module, so they draw every icon at once; the frame drew its own few before it.
registerIconPaths(ICON_PATHS);

export interface RouteDataContext {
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
  else preloadProjectHeader(client, orgId, projectId, overviewAccess, tab !== 'contract' && tab !== 'billing' && tab !== 'work-orders');
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A module the organisation switched off starts no read. While the answer is unknown the page holds anyway, so the read may start. */
const featureIsOn = (client: QueryClient, orgId: string, key: EntitleableKey): boolean =>
  client.getQueryData<ResolvedFeatureSet>(orgFeatureQueryKey(orgId))?.display[key] !== false;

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
            if (projectId) preloadProjectHeader(client, orgId, projectId, context.overviewAccess, false);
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
    // The section is written in these paths, so the entry gets it by name. `history` is the old address of Activity.
    ...[...Object.keys(PROJECT_TAB_CHUNKS), 'history']
      .filter((area) => area !== 'orders' && area !== 'contract')
      .map((tab): PreloadRule => ({ path: `/projects/:projectId/${tab}`, data: (params, context, search) => preloadProjectEntry({ ...params, tab }, context, search) })),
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
    // Detail pages: the record's own read starts with the navigation, under the page hook's key.
    ...['/procurement/:procurementId', '/procurement/:procurementId/:tab'].map((path): PreloadRule => ({ path, data: ({ procurementId }, { orgId, client, viewer }) => {
            if (procurementId) void client.prefetchQuery(procurementDetailQuery(orgId, procurementId, viewer?.id, viewer?.role));
        } })),
    // The print page reads the same record, under the same key.
    { path: '/procurement/:procurementId/purchase-orders/:orderId/print', data: ({ procurementId }, { orgId, client, viewer }) => {
            if (procurementId && featureIsOn(client, orgId, 'procurement')) void client.prefetchQuery(procurementDetailQuery(orgId, procurementId, viewer?.id, viewer?.role));
        } },
    // Money records start with the same view right the page checks; a screen the organisation switched off starts nothing.
    { path: '/sales-invoices/:invoiceId', data: ({ invoiceId }, { orgId, client, canViewBilling }) => {
            if (invoiceId && canViewBilling && featureIsOn(client, orgId, 'sales_invoices')) void client.prefetchQuery(salesInvoiceQuery(orgId, invoiceId));
        } },
    { path: '/incoming-payments/:receiptId', data: ({ receiptId }, { orgId, client, canViewBilling }) => {
            if (receiptId && canViewBilling) void client.prefetchQuery(incomingPaymentQuery(orgId, receiptId));
        } },
    { path: '/quantity-changes/:requestId', data: ({ requestId }, { orgId, client }) => {
            if (requestId) void client.prefetchQuery(quantityChangeQuery(orgId, requestId));
        } },
    { path: '/subcontract-certificates/:certificateId', data: ({ certificateId }, { orgId, client }) => {
            if (certificateId && featureIsOn(client, orgId, 'procurement')) void client.prefetchQuery(certificateViewQuery(orgId, certificateId));
        } },
    { path: '/work-orders/:id/material-completion', data: ({ id }, { orgId, client }) => {
            if (id && UUID.test(id) && featureIsOn(client, orgId, 'stock')) {
                void client.prefetchQuery(workOrderQuery(orgId, id));
                void client.prefetchQuery(materialCompletionQuery(orgId, id));
            }
        } },
    ...['/meetings/:meetingId', '/meetings/:meetingId/:tab'].map((path): PreloadRule => ({ path, data: ({ meetingId }, { orgId, client }) => {
            if (meetingId) void client.prefetchQuery(meetingQuery(orgId, meetingId));
        } })),
    ...['/incidents/:incidentId', '/incidents/:incidentId/:tab'].map((path): PreloadRule => ({ path, data: ({ incidentId }, { orgId, client }) => {
            if (incidentId) void client.prefetchQuery(incidentQuery(orgId, incidentId));
        } })),
    { path: '/site-reports/:reportId', data: ({ reportId }, { orgId, client }) => {
            if (reportId) void client.prefetchQuery(siteReportQuery(orgId, reportId));
        } },
    { path: '/people/:personId', data: ({ personId }, { orgId, client }) => {
            if (!personId) return;
            void client.prefetchQuery(personQuery(orgId, personId));
            void client.prefetchQuery(subjectDocumentsQuery(orgId, 'person', personId));
        } },
    { path: '/tasks/:id', data: ({ id }, { orgId, client }) => {
            if (id)
                preloadTask(client, orgId, id);
        } }
];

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

const PersonAddressRedirect: React.FC = () => {
  const { personId } = useParams();
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: `/people/${personId}`, search, hash }} replace />;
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

const AdministrationSettingsFrame = lazyWithPreload(() => import('./pages/Administration').then(({ AdministrationAllSettingsFrame }) => ({ default: AdministrationAllSettingsFrame })));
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
  { path: '/payment-requests', element: gated('procurement', <PaymentRequestsPage />) },
  { path: '/payment-requests/new', element: gated('procurement', <PaymentRequestNewPage />) },
  { path: '/payment-requests/:id', element: gated('procurement', <PaymentRequestRecordPage />) },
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
  // #3953: daily sales, a read of the progress lines of site reports.
  { path: '/daily-sales', element: <DailySalesPage /> },
  // Daily profit, a read of revenue and cost by day. Its screen sits in the daily sales file.
  { path: '/daily-profit', element: <DailyProfitPage /> },
  { path: '/site-reports/crews', element: <CrewPunctualityPage /> },
  { path: '/site-reports/:reportId', element: <SiteReportDetailPage /> },
  { path: '/quantity-changes', element: <QuantityChangesPage /> },
  { path: '/quantity-changes/:requestId', element: <QuantityChangeDetailPage /> },
  // #3275: the HR group — the people register, crews and clearance.
  { path: '/people', element: <PeoplePage /> },
  { path: '/people/:personId', element: <PersonDetailPage /> },
  // #2528: crews, the roster per work order and the daily attendance tick.
  { path: '/crews', element: <CrewsPage /> },
  { path: '/clearance', element: <ClearancePage /> },
  { path: '/clearance/:personId', element: <PersonClearancePage /> },
  // #2708: leave and sick requests; the rail entry appears only where the organisation switched them on.
  { path: '/leave', element: <LeaveRequestsPage /> },
  // #2584: subcontractor progress certificates and the subcontractor rate card (gated by the procurement plan switch).
  { path: '/subcontract-certificates', element: gated('procurement', <SubcontractCertificatesPage />) },
  { path: '/subcontract-certificates/:certificateId', element: gated('procurement', <SubcontractCertificateDetailPage />) },
  // #3856: a person's page moved from Equipment to People; the old address (saved links, notifications) keeps working.
  { path: '/equipment/people/:personId', element: <PersonAddressRedirect /> },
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
  { path: '/administration/labour-cost', element: <AdministrationPage /> },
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
  { path: '/finance/payment-lists', element: <FinanceAccessRoute><FeatureRoute feature="procurement" element={<PaymentListsPage />} /></FinanceAccessRoute> },
  { path: '/finance/payment-lists/:id', element: <FinanceAccessRoute><FeatureRoute feature="procurement" element={<PaymentListRecordPage />} /></FinanceAccessRoute> },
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


import { lazyWithPreload, type PreloadableLazy } from '@/src/lib/lazyWithPreload';
import { preloadNamespaces } from '@/src/lib/i18n';
import { preloadMinutesEditor } from '@/src/components/meetings/minutesEditorPreload';
import { preloadAdministrationSection } from './pages/admin/panels';
import { OverviewContent, PROJECT_TAB_CHUNKS } from './pages/project-detail/lazyProjectChunks';
import { LoginPage, TermsPage, PrivacyPage, ResetPasswordPage, UpdatePasswordPage, OAuthConsentPage } from './publicPages';

export { LoginPage, TermsPage, PrivacyPage, ResetPasswordPage, UpdatePasswordPage, OAuthConsentPage };

export const ExecutiveDashboard = lazyWithPreload(() => import('./pages/ExecutiveDashboard'));
export const Projects = lazyWithPreload(() => import('./pages/Projects'));
export const ProjectNew = lazyWithPreload(() => import('./pages/ProjectNew'));
export const ProjectDetail = lazyWithPreload(() => import('./pages/project-detail/ProjectDetail'));
export const SalesPipeline = lazyWithPreload(() => import('./pages/SalesPipeline'));
export const ProcurementPage = lazyWithPreload(() => import('./pages/Procurement'));
// The payment request screens are part of the two modules that carry them, so they add no script file.
export const PaymentRequestsPage = lazyWithPreload(() => import('./pages/Procurement').then((module) => ({ default: module.PaymentRequestList })));
export const PaymentRequestNewPage = lazyWithPreload(() => import('./pages/Procurement').then((module) => ({ default: module.PaymentRequestForm })));
export const PaymentRequestRecordPage = lazyWithPreload(() => import('./pages/Procurement').then((module) => ({ default: module.PaymentRequestPage })));
export const ProcurementDetails = lazyWithPreload(() => import('./pages/ProcurementDetails'));
export const ProcurementCreate = lazyWithPreload(() => import('./pages/ProcurementCreate'));
export const TimesheetsPage = lazyWithPreload(() => import('./pages/Timesheets'));
export const TimesheetReviewPage = lazyWithPreload(() => import('./pages/TimesheetReview'));
export const ImprestFloatsPage = lazyWithPreload(() => import('./pages/ImprestFloats'));
export const WorkOrdersPage = lazyWithPreload(() => import('./pages/WorkOrders'));
export const WorkOrderDetailPage = lazyWithPreload(() => import('./pages/WorkOrderDetail'));
export const ImprestFloatDetailPage = lazyWithPreload(() => import('./pages/ImprestFloatDetail'));
export const MaterialRequestsPage = lazyWithPreload(() => import('./pages/MaterialRequests'));
export const MaterialRequestNewPage = lazyWithPreload(() => import('./pages/MaterialRequestNew'));
export const MaterialRequestDetailPage = lazyWithPreload(() => import('./pages/MaterialRequestDetail'));
export const DeliveryNotePrintPage = lazyWithPreload(() => import('./pages/DeliveryNotePrint'));
export const PurchaseOrderPrintPage = lazyWithPreload(() => import('./pages/PurchaseOrderPrint'));
export const MaterialRequestSettingsPage = lazyWithPreload(() => import('./pages/MaterialRequestSettings'));
export const PurchaseTypeSettingsPage = lazyWithPreload(() => import('./pages/PurchaseTypeSettings'));
export const EquipmentPlansPage = lazyWithPreload(() => import('./pages/EquipmentPlans'));
export const EquipmentPlanSettingsPage = lazyWithPreload(() => import('./pages/EquipmentPlanSettings'));
export const EquipmentHomePage = lazyWithPreload(() => import('./pages/equipment/EquipmentHome'));
export const EquipmentAvailabilityPage = lazyWithPreload(() => import('./pages/equipment/EquipmentAvailability'));
export const EquipmentAssetsPage = lazyWithPreload(() => import('./pages/equipment/EquipmentAssets'));
export const ExpiringDocumentsPage = lazyWithPreload(() => import('./pages/equipment/ExpiringDocuments'));
export const PersonDetailPage = lazyWithPreload(() => import('./pages/equipment/PersonDetail'));
export const EquipmentAssetDetailPage = lazyWithPreload(() => import('./pages/equipment/EquipmentAssetDetail'));
export const SiteReportsPage = lazyWithPreload(() => import('./pages/siteReports/SiteReports'));
export const DailySalesPage = lazyWithPreload(() => import('./pages/dailySales/DailySales'));
// The same file as daily sales, so the build makes no extra script file (chunkCount.test.ts).
export const DailyProfitPage = lazyWithPreload(() => import('./pages/dailySales/DailySales').then((m) => ({ default: m.DailyProfitScreen })));
export const SiteReportDetailPage = lazyWithPreload(() => import('./pages/siteReports/SiteReportDetail'));
export const CrewPunctualityPage = lazyWithPreload(() => import('./pages/siteReports/CrewPunctuality'));
export const SafetyDayFormPage = lazyWithPreload(() => import('./pages/safetyDays/SafetyDayForm'));
export const SafetySummaryPage = lazyWithPreload(() => import('./pages/SafetySummary'));
export const QuantityChangesPage = lazyWithPreload(() => import('./pages/quantityChanges/QuantityChanges'));
export const QuantityChangeDetailPage = lazyWithPreload(() => import('./pages/quantityChanges/QuantityChangeDetail'));
export const CrewsPage = lazyWithPreload(() => import('./pages/crews/Crews'));
export const LeaveRequestsPage = lazyWithPreload(() => import('./pages/leave/LeaveRequests'));
export const SubcontractCertificatesPage = lazyWithPreload(() => import('./pages/subcontractCertificates/SubcontractCertificates'));
export const SubcontractCertificateDetailPage = lazyWithPreload(() => import('./pages/subcontractCertificates/SubcontractCertificateDetail'));
export const ApprovalsPage = lazyWithPreload(() => import('./pages/Approvals'));
export const CompaniesPage = lazyWithPreload(() => import('./pages/Companies'));
export const MasterDataPage = lazyWithPreload(() => import('./pages/MasterData'));
export const CompanyDetailPage = lazyWithPreload(() => import('./pages/CompanyDetail'));
export const ContactsPage = lazyWithPreload(() => import('./pages/Contacts'));
export const ContactDetailPage = lazyWithPreload(() => import('./pages/ContactDetail'));
export const IncidentsPage = lazyWithPreload(() => import('./pages/Incidents'));
export const ClosingTimeReportPage = lazyWithPreload(() => import('./pages/incidents/ClosingTimeReport'));
export const IncidentDetailPage = lazyWithPreload(() => import('./pages/IncidentDetail'));
export const AdministrationPage = lazyWithPreload(() => import('./pages/Administration'));
export const PersonClearancePage = lazyWithPreload(() => import('./pages/admin/PersonClearance'));
export const PeoplePage = lazyWithPreload(() => import('./pages/people/People'));
export const ClearancePage = lazyWithPreload(() => import('./pages/people/Clearance'));
export const MaterialsPage = lazyWithPreload(() => import('./pages/stock/Materials'));
export const TaskDetailPage = lazyWithPreload(() => import('./pages/TaskDetail'));
export const AllSettingsPage = lazyWithPreload(() => import('./pages/admin/AllSettings'));
export const IntegrationsPage = lazyWithPreload(() => import('./pages/Integrations'));
export const MyTasksPage = lazyWithPreload(() => import('./pages/MyTasks'));
export const CalendarPage = lazyWithPreload(() => import('./pages/Calendar'));
export const NotFoundPage = lazyWithPreload(() => import('./pages/NotFound'));
export const UserViewRenderer = lazyWithPreload(() => import('./pages/UserViewRenderer'));
export const MyViewsPage = lazyWithPreload(() => import('./pages/MyViewsPage'));
export const ViewBuilderPage = lazyWithPreload(() => import('./pages/ViewBuilderPage'));
export const MeetingsPage = lazyWithPreload(() => import('./pages/Meetings'));
export const MeetingDetailPage = lazyWithPreload(() => import('./pages/MeetingDetail'));
export const MeetingCreatePage = lazyWithPreload(() => import('./pages/MeetingCreate'));
export const ExpenseClaimsPage = lazyWithPreload(() => import('./pages/ExpenseClaims'));
export const ExpenseClaimNewPage = lazyWithPreload(() => import('./pages/ExpenseClaimNew'));
export const ExpenseClaimDetailPage = lazyWithPreload(() => import('./pages/ExpenseClaimDetail'));
export const SalesInvoicesPage: PreloadableLazy<typeof import('./pages/SalesInvoices').default> = lazyWithPreload(() => import('./pages/SalesInvoices'));
export const IncomingPaymentsPage: PreloadableLazy<typeof import('./pages/IncomingPayments').default> = lazyWithPreload(() => import('./pages/IncomingPayments'));
export const ErpPurchasesPage = lazyWithPreload(() => import('./pages/ErpPurchases'));
export const FinancialStatementsPage = lazyWithPreload(() => import('./pages/FinancialStatements'));
export const JournalsPage = lazyWithPreload(() => import('./pages/Journals'));
export const ManagementPackPage = lazyWithPreload(() => import('./pages/ManagementPack'));
export const FinanceHubPage = lazyWithPreload(() => import('./pages/finance/FinanceHubRoute'));
export const ReceivablesPage = lazyWithPreload(() => import('./pages/finance/ReceivablesPage'));
export const BillingBoardPage = lazyWithPreload(() => import('./pages/BillingBoard'));
export const BillingPlanPage = lazyWithPreload(() => import('./pages/BillingPlan'));
export const PayablesPage = lazyWithPreload(() => import('./pages/finance/PayablesPage'));
export const PaymentListsPage = lazyWithPreload(() => import('./pages/finance/PayablesPage').then((module) => ({ default: module.PaymentListsIndex })));
export const PaymentListRecordPage = lazyWithPreload(() => import('./pages/finance/PayablesPage').then((module) => ({ default: module.PaymentListPage })));
export const WorkInHandPage = lazyWithPreload(() => import('./pages/finance/WorkInHand'));
export const OpeningBalancesPage = lazyWithPreload(() => import('./pages/finance/OpeningBalances'));
export const ProfileSettingsPage = lazyWithPreload(() => import('./pages/ProfileSettings'));
export const StockSetupPage = lazyWithPreload(() => import('./pages/stock/StockSetup'));
export const StockOnHandPage = lazyWithPreload(() => import('./pages/stock/StockOnHand'));
export const StockDocumentsPage = lazyWithPreload(() => import('./pages/stock/StockDocuments'));
export const StockDocumentDetailPage = lazyWithPreload(() => import('./pages/stock/StockDocumentDetail'));
export const StockLedgerPage = lazyWithPreload(() => import('./pages/stock/StockLedger'));
export const StockMovementFormPage = lazyWithPreload(() => import('./pages/stock/StockNewEntry'));
export const StockCountPage = lazyWithPreload(() => import('./pages/stock/StockCount'));
export const StockReorderPage = lazyWithPreload(() => import('./pages/stock/StockReorder'));
export const StockTransfersPage = lazyWithPreload(() => import('./pages/stock/StockTransfers'));
export const StockTransferSendPage = lazyWithPreload(() => import('./pages/stock/StockTransferSend'));
export const StockTransferDetailPage = lazyWithPreload(() => import('./pages/stock/StockTransferDetail'));
export const WorkOrderMaterialCompletionPage = lazyWithPreload(() => import('./pages/stock/WorkOrderMaterialCompletion'));
export const StockTransferPrintPage = lazyWithPreload(() => import('./pages/stock/StockTransferPrint'));
export const StockWorkOrderTransferPage = lazyWithPreload(() => import('./pages/stock/StockWorkOrderTransfer'));
export const StockWorkOrderTransferDetailPage = lazyWithPreload(() => import('./pages/stock/StockWorkOrderTransferDetail'));
export const UsageStandardsPage = lazyWithPreload(() => import('./pages/stock/UsageStandards'));
export const StockAtRiskPage = lazyWithPreload(() => import('./pages/stock/StockAtRisk'));
export const StockOpeningHistoryPage = lazyWithPreload(() => import('./pages/stock/StockOpeningHistory'));


interface PreloadableRouteChunk {
  preload: () => Promise<unknown>;
}

/** The lazy chunks the contract deep-link tab pulls in one go (see lazyProjectChunks). */
const PROJECT_TAB_CHUNKS_BY_PATH: Record<string, PreloadableRouteChunk[]> = Object.fromEntries(
  Object.entries(PROJECT_TAB_CHUNKS).map(([area, chunks]) => [
    `/projects/:projectId/${area}`,
    [ProjectDetail, ...(chunks ?? [])],
  ]),
);


const OVERVIEW_NAMESPACES = ['project', 'projects', 'recordFolders', 'status', 'workOrderPva', 'commonPages', 'finance'] as const;

const PROJECT_TAB_NAMESPACES: Record<string, readonly string[]> = {
  orders: ['project', 'workOrderPva', 'workOrders', 'status', 'commonPages'],
  budget: ['project', 'commonPages', 'finance', 'ui', 'status', 'dashboard', 'projects', 'home', 'recordFolders'],
  procurement: ['project', 'dashboard', 'procurement', 'procurementList', 'projects', 'status', 'finance', 'recordFolders', 'ui', 'commonPages'],
  materials: ['project', 'stock', 'commonPages'],
  tasks: ['project', 'commonPages', 'tasks'],
  issues: ['project', 'incidents', 'projects', 'status', 'finance', 'recordFolders', 'ui', 'commonPages'],
  documents: ['project', 'documentViewer', 'commonPages'],
  contract: ['project', 'projectTabs', 'stock', 'timeAndMaterials', 'commonPages'],
  // The Overview is drawn behind the Activity drawer.
  activity: OVERVIEW_NAMESPACES,
};


/** Everything a route starts: its code, its text files and the code that reads its first data. One row for each route. */
interface PreloadRule {
  path: string;
  chunks: PreloadableRouteChunk[];
  namespaces?: readonly string[];
  /**
   * The data files of the page's first read (#3392). A data file otherwise starts to download at the first call, which
   * put 300-670 ms between the start of the query and its request.
   */
  dataCode?: () => Promise<unknown>;
}

/** Several data files at once. */
const together = (...codes: (() => Promise<unknown>)[]) => () => Promise.all(codes.map((code) => code()));
const projectCode = () => import('@/src/lib/repositories/projects');
const projectOverviewCode = () => import('@/src/lib/repositories/projectOverview');
const taskCode = () => import('@/src/lib/repositories/tasks');
const workOrderCode = () => import('@/src/lib/repositories/workOrders');
const stockCode = () => import('@/src/lib/repositories/stock');
const purchaseCode = () => import('@/src/lib/repositories/procurement');
const incidentCode = () => import('@/src/lib/repositories/incidents');
const meetingCode = () => import('@/src/lib/repositories/meetings');
const revenueCode = () => import('@/src/lib/repositories/revenue');
const billingBoardCode = () => Promise.all([import('@/src/lib/repositories/billingOverview'), import('@/src/lib/repositories/workOrderBillingSteps')]);
const billingPlanCode = () => import('@/src/lib/repositories/billingPlan');
const equipmentCode = () => import('@/src/lib/repositories/equipment');
const workInHandCode = () => import('@/src/lib/repositories/workInHand');
/** Saved views and their pickers live in the administration repository. */
const viewCode = () => import('@/src/lib/repositories/admin');
const overviewCode = together(projectCode, projectOverviewCode, taskCode, revenueCode, purchaseCode);
const contractCode = together(projectCode, projectOverviewCode, revenueCode, workOrderCode);

/** A project tab without a row here reads the project itself first. */
const PROJECT_TAB_DATA_CODE: Record<string, () => Promise<unknown>> = {
  orders: together(projectCode, () => import('@/src/lib/repositories/workOrderDashboard')),
  procurement: together(projectCode, purchaseCode, () => import('@/src/lib/repositories/erpPurchases')),
  tasks: together(projectCode, taskCode),
  issues: together(projectCode, incidentCode),
};

const PRELOAD_RULES: PreloadRule[] = [
    // #3526: the sign-in form is its own chunk, started at entry on /login only (its own hook loads the `auth` namespace).
    { path: '/login', chunks: [LoginPage] },
    { path: '/', chunks: [ExecutiveDashboard], namespaces: ['dashboard', 'home', 'waitingList', 'commonPages', 'status', 'materialRequests', 'workOrders', 'myHome', 'lostReason', 'workInHand', 'finance'] },
    { path: '/projects', chunks: [Projects], namespaces: ['projects', 'workInHand'] },
    { path: '/projects/new', chunks: [ProjectNew], namespaces: ['projects'] },
    { path: '/projects/work-in-hand', chunks: [WorkInHandPage], namespaces: ['workInHand', 'financeHub', 'dashboard'], dataCode: workInHandCode },
    {
        path: '/projects/:projectId/orders',
        chunks: PROJECT_TAB_CHUNKS_BY_PATH['/projects/:projectId/orders'],
        namespaces: PROJECT_TAB_NAMESPACES.orders,
        dataCode: PROJECT_TAB_DATA_CODE.orders
    },
    ...['contract', 'billing', 'work-orders'].map((tab): PreloadRule => ({
        path: `/projects/:projectId/${tab}`,
        chunks: PROJECT_TAB_CHUNKS_BY_PATH['/projects/:projectId/contract'],
        namespaces: PROJECT_TAB_NAMESPACES.contract,
        dataCode: contractCode
    })),
    ...Object.entries(PROJECT_TAB_CHUNKS_BY_PATH)
        .filter(([path]) => path !== '/projects/:projectId/orders' && path !== '/projects/:projectId/contract')
        .map(([path, chunks]) => ({
        path,
        chunks,
        namespaces: PROJECT_TAB_NAMESPACES[path.split('/').pop() ?? ''] ?? ['project', 'commonPages'],
        dataCode: PROJECT_TAB_DATA_CODE[path.split('/').pop() ?? ''] ?? projectCode
    })),
    // The old address of Activity.
    { path: '/projects/:projectId/history', chunks: PROJECT_TAB_CHUNKS_BY_PATH['/projects/:projectId/activity'], namespaces: PROJECT_TAB_NAMESPACES.activity, dataCode: projectCode },
    { path: '/projects/:projectId/overview', chunks: [ProjectDetail, OverviewContent], namespaces: OVERVIEW_NAMESPACES, dataCode: overviewCode },
    // Any other address part opens the Overview (areaFromParam), such as the old schedule, team and stock addresses.
    { path: '/projects/:projectId/:tab', chunks: [ProjectDetail, OverviewContent], namespaces: OVERVIEW_NAMESPACES, dataCode: overviewCode },
    { path: '/projects/:projectId', chunks: [ProjectDetail, OverviewContent], namespaces: OVERVIEW_NAMESPACES, dataCode: overviewCode },
    { path: '/sales', chunks: [SalesPipeline], namespaces: ['sales', 'dashboard', 'project'] },
    // /sales/:id redirects to /projects/:projectId — start that download now.
    { path: '/sales/:opportunityId', chunks: [ProjectDetail, OverviewContent], namespaces: OVERVIEW_NAMESPACES },
    { path: '/procurement', chunks: [ProcurementPage], namespaces: ['procurement', 'procurementList', 'commonPages', 'ui', 'dashboard', 'home', 'status', 'paymentRequests'] },
    { path: '/payment-requests/new', chunks: [PaymentRequestNewPage], namespaces: ['paymentRequests', 'commonPages'] },
    { path: '/payment-requests/:id', chunks: [PaymentRequestRecordPage], namespaces: ['paymentRequests', 'commonPages', 'paymentRequestsSteps', 'paymentRequestsImport'] },
    { path: '/payment-requests', chunks: [PaymentRequestsPage], namespaces: ['paymentRequests', 'commonPages'] },
    { path: '/procurement/new', chunks: [ProcurementCreate], namespaces: ['procurementCreate', 'purchaseTypes'] },
    { path: '/procurement/:procurementId/purchase-orders/:orderId/print', chunks: [PurchaseOrderPrintPage], namespaces: ['procurement'], dataCode: purchaseCode },
    { path: '/procurement/:procurementId/:tab', chunks: [ProcurementDetails], namespaces: ['procurement', 'procurementCreate', 'procurementRecord', 'purchaseTypes', 'equipment', 'commonPages', 'waitingList', 'workOrderCost', 'approvalInbox', 'paymentRequests'], dataCode: purchaseCode },
    { path: '/procurement/:procurementId', chunks: [ProcurementDetails], namespaces: ['procurement', 'procurementCreate', 'procurementRecord', 'purchaseTypes', 'equipment', 'commonPages', 'waitingList', 'workOrderCost', 'approvalInbox', 'paymentRequests'], dataCode: purchaseCode },
    { path: '/purchase-types/settings', chunks: [PurchaseTypeSettingsPage], namespaces: ['purchaseTypes', 'administration', 'emailNotifications', 'plans', 'costAttribution'] },
    { path: '/equipment-plans', chunks: [EquipmentPlansPage], namespaces: ['equipmentPlans', 'equipment'] },
    { path: '/equipment-plans/settings', chunks: [EquipmentPlanSettingsPage], namespaces: ['equipmentPlans', 'administration', 'emailNotifications', 'plans', 'costAttribution'] },
    { path: '/timesheets/review', chunks: [TimesheetReviewPage], namespaces: ['timesheets', 'projects'], dataCode: () => import('@/src/lib/repositories/timesheets') },
    { path: '/timesheets', chunks: [TimesheetsPage], namespaces: ['timesheets'] },
    // The triage queue renders one section per approval domain; all four are static imports.
    { path: '/approvals', chunks: [ApprovalsPage], namespaces: ['approvalInbox', 'procurement', 'imprest', 'timesheets', 'finance', 'materialRequests', 'waitingList', 'commonPages', 'crews', 'refusals'] },
    { path: '/companies', chunks: [CompaniesPage], namespaces: ['crm', 'supplyRisk'] },
    { path: '/master-data/:kind', chunks: [MasterDataPage], namespaces: ['administration'], dataCode: () => Promise.all([import('@/src/lib/repositories/odoo'), import('@/src/lib/repositories/integrations')]) },
    { path: '/companies/:companyId/:tab', chunks: [CompanyDetailPage], namespaces: ['crm', 'supplyRisk', 'commonPages'] },
    { path: '/companies/:companyId', chunks: [CompanyDetailPage], namespaces: ['crm', 'supplyRisk', 'commonPages'] },
    { path: '/contacts', chunks: [ContactsPage], namespaces: ['crm', 'commonPages'] },
    { path: '/contacts/:contactId/:tab', chunks: [ContactDetailPage], namespaces: ['crm', 'commonPages'] },
    { path: '/contacts/:contactId', chunks: [ContactDetailPage], namespaces: ['crm', 'commonPages'] },
    { path: '/incidents', chunks: [IncidentsPage], namespaces: ['incidents'] },
    { path: '/incidents/closing-time', chunks: [ClosingTimeReportPage], namespaces: ['incidents'], dataCode: () => import('@/src/lib/repositories/issueClosingReport') },
    { path: '/incidents/:incidentId/:tab', chunks: [IncidentDetailPage], namespaces: ['incidents'], dataCode: incidentCode },
    { path: '/incidents/:incidentId', chunks: [IncidentDetailPage], namespaces: ['incidents'], dataCode: incidentCode },
    { path: '/my-tasks', chunks: [MyTasksPage], namespaces: ['tasks', 'projects', 'commonPages'], dataCode: taskCode },
    { path: '/tasks/:id', chunks: [TaskDetailPage], namespaces: ['project', 'tasks', 'status', 'commonPages', 'refusals'] },
    { path: '/calendar', chunks: [CalendarPage], namespaces: ['calendar', 'dashboard'] },
    { path: '/meetings', chunks: [MeetingsPage], namespaces: ['meetings'] },
    { path: '/meetings/new', chunks: [MeetingCreatePage, { preload: preloadMinutesEditor }], namespaces: ['meetingCreate', 'meetings', 'commonPages'] },
    { path: '/meetings/:meetingId/:tab', chunks: [MeetingDetailPage, { preload: preloadMinutesEditor }], namespaces: ['meetings', 'commonPages', 'meetingCreate'], dataCode: meetingCode },
    { path: '/meetings/:meetingId', chunks: [MeetingDetailPage, { preload: preloadMinutesEditor }], namespaces: ['meetings', 'commonPages', 'meetingCreate'], dataCode: meetingCode },
    { path: '/expenses', chunks: [ExpenseClaimsPage], namespaces: ['expenseClaims', 'projects', 'finance'] },
    { path: '/expenses/new', chunks: [ExpenseClaimNewPage], namespaces: ['expenseClaims', 'imprest'], dataCode: () => Promise.all([import('@/src/lib/repositories/expenseClaims'), import('@/src/lib/repositories/imprest')]) },
    { path: '/expenses/:claimId', chunks: [ExpenseClaimDetailPage], namespaces: ['imprest', 'procurement', 'commonPages', 'expenseClaims', 'finance', 'tasks', 'approvalInbox', 'waitingList'], dataCode: () => import('@/src/lib/repositories/expenseClaims') },
    { path: '/material-requests/settings', chunks: [MaterialRequestSettingsPage], namespaces: ['materialRequests', 'administration', 'emailNotifications', 'plans', 'costAttribution', 'refusals'] },
    { path: '/material-requests/new', chunks: [MaterialRequestNewPage], namespaces: ['materialRequests'] },
    { path: '/material-requests/:requestId/edit', chunks: [MaterialRequestNewPage], namespaces: ['materialRequests'], dataCode: () => Promise.all([stockCode(), import('@/src/lib/repositories/materialRequests')]) },
    { path: '/material-requests/:requestId/delivery-note', chunks: [DeliveryNotePrintPage], namespaces: ['materialRequests', 'stock'] },
    { path: '/material-requests/:requestId', chunks: [MaterialRequestDetailPage], namespaces: ['materialRequests', 'stock', 'commonPages', 'materialTrace', 'tasks', 'approvalInbox'], dataCode: () => import('@/src/lib/repositories/materialRequests') },
    { path: '/material-requests', chunks: [MaterialRequestsPage], namespaces: ['materialRequests', 'projects', 'materialTrace'] },
    { path: '/work-orders', chunks: [WorkOrdersPage], namespaces: ['workOrders', 'status'] },
    { path: '/work-orders/:id/material-completion', chunks: [WorkOrderMaterialCompletionPage], namespaces: ['stock', 'workOrders'], dataCode: workOrderCode },
    { path: '/work-orders/:id/:area', chunks: [WorkOrderDetailPage], namespaces: ['workOrders', 'stock', 'workOrderCost', 'workOrderPva', 'workOrderSections', 'status', 'usageStandards', 'supplyRisk', 'safety', 'billingSteps', 'refusals', 'commonPages', 'waitingList', 'dashboard', 'siteReport', 'project'], dataCode: workOrderCode },
    { path: '/work-orders/:id', chunks: [WorkOrderDetailPage], namespaces: ['workOrders', 'stock', 'workOrderCost', 'workOrderPva', 'workOrderSections', 'status', 'usageStandards', 'supplyRisk', 'safety', 'billingSteps', 'refusals', 'commonPages', 'waitingList', 'dashboard', 'siteReport', 'project'], dataCode: workOrderCode },
    { path: '/safety-days/:dayId', chunks: [SafetyDayFormPage], namespaces: ['safety', 'status'] },
    { path: '/safety', chunks: [SafetySummaryPage], namespaces: ['safety', 'meetingCreate', 'dashboard'], dataCode: () => Promise.all([import('@/src/lib/repositories/safetyDays'), incidentCode()]) },
    { path: '/imprest', chunks: [ImprestFloatsPage], namespaces: ['imprest', 'projects'], dataCode: () => Promise.all([import('@/src/lib/repositories/imprest'), import('@/src/lib/repositories/projects')]) },
    { path: '/imprest/:floatId', chunks: [ImprestFloatDetailPage], namespaces: ['imprest', 'commonPages'], dataCode: () => import('@/src/lib/repositories/imprest') },
    { path: '/equipment', chunks: [EquipmentHomePage], namespaces: ['equipment', 'import', 'dashboard'], dataCode: equipmentCode },
    { path: '/equipment/assets', chunks: [EquipmentAssetsPage], namespaces: ['equipment', 'import', 'dailyProfit'], dataCode: equipmentCode },
    { path: '/equipment/expiring', chunks: [ExpiringDocumentsPage], namespaces: ['equipment'] },
    { path: '/expiring-documents', chunks: [ExpiringDocumentsPage], namespaces: ['equipment'] },
    { path: '/people', chunks: [PeoplePage], namespaces: ['administration', 'dailyProfit'], dataCode: () => import('@/src/lib/repositories/people') },
    { path: '/clearance', chunks: [ClearancePage], namespaces: ['administration'] },
    { path: '/stock/materials', chunks: [MaterialsPage], namespaces: ['stock'] },
    { path: '/equipment/availability', chunks: [EquipmentAvailabilityPage], namespaces: ['equipment', 'dashboard'], dataCode: () => Promise.all([import('@/src/lib/repositories/equipment'), import('@/src/lib/repositories/equipmentAvailability')]) },
    { path: '/equipment/assets/:assetId', chunks: [EquipmentAssetDetailPage], namespaces: ['equipment', 'dailyProfit'], dataCode: equipmentCode },
    { path: '/site-reports', chunks: [SiteReportsPage], namespaces: ['siteReport', 'emailNotifications'] },
    { path: '/daily-sales', chunks: [DailySalesPage], namespaces: ['dailySales', 'ui'] },
    { path: '/daily-profit', chunks: [DailyProfitPage], namespaces: ['dailyProfit', 'ui'] },
    { path: '/site-reports/crews', chunks: [CrewPunctualityPage], namespaces: ['siteReport', 'dashboard'] },
    { path: '/site-reports/:reportId', chunks: [SiteReportDetailPage], namespaces: ['siteReport', 'commonPages', 'waitingList', 'refusals'], dataCode: () => import('@/src/lib/repositories/dailySiteReports') },
    { path: '/quantity-changes', chunks: [QuantityChangesPage], namespaces: ['quantityChanges', 'status'], dataCode: () => import('@/src/lib/repositories/quantityChanges') },
    { path: '/quantity-changes/:requestId', chunks: [QuantityChangeDetailPage], namespaces: ['quantityChanges', 'status', 'commonPages'] },
    { path: '/crews', chunks: [CrewsPage], namespaces: ['crews', 'crewTools', 'import', 'refusals'] },
    { path: '/subcontract-certificates', chunks: [SubcontractCertificatesPage], namespaces: ['subcontractCertificates'], dataCode: () => import('@/src/lib/repositories/subcontractCertificates') },
    { path: '/subcontract-certificates/:certificateId', chunks: [SubcontractCertificateDetailPage], namespaces: ['subcontractCertificates'] },
    { path: '/leave', chunks: [LeaveRequestsPage], namespaces: ['crews', 'approvalInbox'] },
    ...['/people/:personId', '/equipment/people/:personId'].map((path): PreloadRule => ({ path, chunks: [PersonDetailPage], namespaces: ['equipment', 'administration', 'dailyProfit'], dataCode: () => import('@/src/lib/repositories/documentExpiry') })),
    { path: '/reports', chunks: [ManagementPackPage], namespaces: ['finance', 'financeHub', 'dashboard'] },
    { path: '/clearance/:personId', chunks: [PersonClearancePage], namespaces: ['administration', 'equipment'] },
    // The Clearance page of one person, drawn inside Administration.
    { path: '/administration/clearance/:personId', chunks: [PersonClearancePage], namespaces: ['administration', 'equipment', 'emailNotifications', 'plans', 'costAttribution'] },
    { path: '/administration/all-settings', chunks: [AllSettingsPage], namespaces: ['administration', 'commonPages', 'siteReport', 'workInHand', 'billingSteps', 'emailNotifications', 'plans', 'costAttribution', 'paymentRequests'] },
    { path: '/administration/scheduled-reports', chunks: [AdministrationPage], namespaces: ['administration', 'emailNotifications', 'commonPages', 'plans', 'costAttribution'] },
    { path: '/administration/:section', chunks: [AdministrationPage], namespaces: ['administration', 'costAttribution', 'plans', 'procurement', 'safety', 'commonPages', 'tasks', 'emailNotifications'] },
    { path: '/administration', chunks: [AdministrationPage], namespaces: ['administration', 'costAttribution', 'plans', 'procurement', 'safety', 'commonPages'] },
    // The figures read starts as soon as its own file is loaded, so that file starts here too.
    { path: '/finance', chunks: [FinanceHubPage], namespaces: ['finance', 'financeHub', 'dashboard'], dataCode: together(revenueCode, () => import('@/src/lib/db/financeHub')) },
    { path: '/finance/receivables', chunks: [ReceivablesPage], namespaces: ['finance', 'financeHub', 'status', 'commonPages', 'dashboard'] },
    { path: '/finance/receivables/invoices', chunks: [ReceivablesPage], namespaces: ['finance', 'financeHub', 'status', 'commonPages', 'dashboard'] },
    { path: '/finance/receivables/payments', chunks: [ReceivablesPage], namespaces: ['finance', 'financeHub', 'status', 'commonPages', 'dashboard'] },
    { path: '/finance/billing-board', chunks: [BillingBoardPage], namespaces: ['finance', 'financeHub', 'billingSteps'], dataCode: billingBoardCode },
    { path: '/finance/billing-plan', chunks: [BillingPlanPage], namespaces: ['finance', 'financeHub'], dataCode: billingPlanCode },
    { path: '/finance/payment-lists/:id', chunks: [PaymentListRecordPage], namespaces: ['paymentRequests', 'paymentLists'] },
    { path: '/finance/payment-lists', chunks: [PaymentListsPage], namespaces: ['paymentRequests', 'paymentLists'] },
    { path: '/finance/payables', chunks: [PayablesPage], namespaces: ['finance', 'financeHub', 'dashboard', 'procurement'] },
    { path: '/finance/reports', chunks: [ManagementPackPage], namespaces: ['finance', 'financeHub', 'dashboard'], dataCode: () => import('@/src/lib/repositories/reporting') },
    { path: '/finance/work-in-hand', chunks: [WorkInHandPage], namespaces: ['workInHand', 'financeHub', 'dashboard'], dataCode: workInHandCode },
    { path: '/finance/opening-balances', chunks: [OpeningBalancesPage], namespaces: ['financeHub', 'dashboard'] },
    { path: '/finance/statements', chunks: [FinancialStatementsPage], namespaces: ['finance', 'financeHub'], dataCode: () => Promise.all([import('@/src/lib/repositories/financialStatements'), import('@/src/lib/repositories/integrations')]) },
    { path: '/journals', chunks: [JournalsPage], namespaces: ['journals'], dataCode: () => import('@/src/lib/repositories/journals') },
    { path: '/sales-invoices/:invoiceId', chunks: [SalesInvoicesPage], namespaces: ['finance', 'status', 'commonPages', 'financeHub'], dataCode: revenueCode },
    { path: '/sales-invoices', chunks: [ReceivablesPage], namespaces: ['finance', 'financeHub', 'status', 'commonPages', 'dashboard'] },
    { path: '/incoming-payments/:receiptId', chunks: [IncomingPaymentsPage], namespaces: ['finance', 'status', 'financeHub'], dataCode: revenueCode },
    { path: '/incoming-payments', chunks: [ReceivablesPage], namespaces: ['finance', 'financeHub', 'status', 'commonPages', 'dashboard'] },
    { path: '/revenue-by-project', chunks: [ManagementPackPage], namespaces: ['finance', 'financeHub', 'dashboard'] },
    // The old address only forwards to Purchases, so it starts that page's code too.
    { path: '/erp-purchases', chunks: [ErpPurchasesPage, ProcurementPage], namespaces: ['finance', 'procurement', 'procurementList', 'paymentRequests', 'commonPages', 'ui', 'dashboard', 'home', 'status'] },
    { path: '/financial-statements', chunks: [FinancialStatementsPage], namespaces: ['finance', 'financeHub'] },
    { path: '/integrations', chunks: [IntegrationsPage], namespaces: ['administration'] },
    // A view is user-composed from arbitrary panels: there is no fixed catalogue set to preload, and
    // each panel's own hook/deep key fetches its catalogue on mount.
    { path: '/views', chunks: [MyViewsPage], namespaces: ['viewBuilder', 'projects'], dataCode: viewCode },
    { path: '/views/new', chunks: [ViewBuilderPage], namespaces: ['viewBuilder'], dataCode: viewCode },
    { path: '/views/:viewId/edit', chunks: [ViewBuilderPage], namespaces: ['viewBuilder'], dataCode: viewCode },
    { path: '/views/:viewId', chunks: [UserViewRenderer], namespaces: ['viewBuilder'] },
    { path: '/settings/profile', chunks: [ProfileSettingsPage], namespaces: ['profilePreferences', 'emailNotifications'] },
    { path: '/stock/setup', chunks: [StockSetupPage], namespaces: ['stock', 'import', 'refusals'], dataCode: stockCode },
    { path: '/stock/documents/:documentId/edit', chunks: [StockCountPage], namespaces: ['stock'], dataCode: stockCode },
    { path: '/stock/documents/:documentId', chunks: [StockDocumentDetailPage], namespaces: ['stock', 'refusals'], dataCode: stockCode },
    { path: '/stock/documents', chunks: [StockDocumentsPage], namespaces: ['stock'], dataCode: () => import('@/src/lib/repositories/stockWorkOrderTransfer') },
    { path: '/stock/ledger', chunks: [StockLedgerPage], namespaces: ['stock'] },
    { path: '/stock/reorder', chunks: [StockReorderPage], namespaces: ['stock', 'refusals'], dataCode: stockCode },
    { path: '/stock/transfers/new', chunks: [StockTransferSendPage], namespaces: ['stock'] },
    { path: '/stock/transfers/:transferId/print', chunks: [StockTransferPrintPage], namespaces: ['stock'] },
    { path: '/stock/transfers/:transferId', chunks: [StockTransferDetailPage], namespaces: ['stock'] },
    { path: '/stock/transfers', chunks: [StockTransfersPage], namespaces: ['stock'] },
    { path: '/stock/work-order-transfer/:transferId', chunks: [StockWorkOrderTransferDetailPage], namespaces: ['stock', 'workOrders'] },
    { path: '/stock/work-order-transfer', chunks: [StockWorkOrderTransferPage], namespaces: ['stock', 'commonPages', 'dashboard'] },
    { path: '/stock/usage-standards', chunks: [UsageStandardsPage], namespaces: ['stock', 'usageStandards', 'dashboard'], dataCode: () => Promise.all([stockCode(), import('@/src/lib/repositories/usageStandards')]) },
    { path: '/stock/at-risk', chunks: [StockAtRiskPage], namespaces: ['stock'], dataCode: stockCode },
    { path: '/stock/opening', chunks: [StockOpeningHistoryPage], namespaces: ['stock', 'import'] },
    { path: '/stock/new/:kind', chunks: [StockMovementFormPage], namespaces: ['stock'], dataCode: stockCode },
    { path: '/stock', chunks: [StockOnHandPage], namespaces: ['stock'] },
    { path: '*', chunks: [NotFoundPage] },
];

/** Every address pattern that has a row (unit-test seam). */
export const PRELOAD_PATHS = PRELOAD_RULES.map((rule) => rule.path).filter((path) => path !== '*');

/** Same semantics the router applies: `:param` matches one segment, `*` matches
 * the rest, literals compare exactly; the pattern must consume the whole path. */
function routePatternMatches(pattern: string, pathname: string): boolean {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = pathname.split('/').filter(Boolean);
  let index = 0;
  for (; index < patternParts.length; index++) {
    if (patternParts[index] === '*') return true;
    const segment = pathParts[index];
    if (segment === undefined) return false;
    if (patternParts[index].startsWith(':')) continue;
    if (patternParts[index] !== segment) return false;
  }
  return index === pathParts.length;
}

/** The chunks `preloadForPath` will fire for this pathname (unit-test seam). */
export function preloadsForPath(pathname: string): PreloadableRouteChunk[] {
  return preloadRuleForPath(pathname)?.chunks ?? [];
}

export function normalizePath(pathname: string): string {
  return pathname.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
}

export function preloadRuleForPath(pathname: string): PreloadRule | undefined {
  return PRELOAD_RULES.find((rule) => routePatternMatches(rule.path, normalizePath(pathname)));
}

/**
 * The wording of the shared parts (status labels, pickers, project names, table rows). Four files of 1 to 3 KB, used by
 * almost every page. A file that arrives after the page's code draws the whole page again just before its content.
 */
export const SHARED_NAMESPACES = ['ui', 'status', 'projects', 'recordFolders'] as const;

/**
 * The translation namespaces this destination's first paint renders (#2097). i18next boots with
 * `common` only, so these are what keep a route from painting English source strings while its
 * catalogue is still in flight.
 */
export function namespacesForPath(pathname: string): readonly string[] {
  const rule = preloadRuleForPath(pathname);
  if (!rule || rule.path === '/login' || rule.path === '*') return rule?.namespaces ?? [];
  return [...new Set([...(rule.namespaces ?? []), ...SHARED_NAMESPACES])];
}

/** Start the destination's code, translation namespaces and available data together. */
export function preloadForPath(pathname: string): void {
  const rule = preloadRuleForPath(pathname);
  if (!rule) return;
  // A failed preload is retried by the first real call, which imports the same module.
  rule.dataCode?.().catch(() => undefined);
  void preloadNamespaces(namespacesForPath(pathname));
  for (const chunk of preloadsForPath(pathname)) void chunk.preload();
  if (rule.path === '/administration/scheduled-reports') preloadAdministrationSection('scheduled-reports');
  if (rule.path === '/administration/:section') preloadAdministrationSection(normalizePath(pathname).split('/')[2]);
}

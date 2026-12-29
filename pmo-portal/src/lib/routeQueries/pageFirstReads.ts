import type { QueryClient, QueryKey } from '@tanstack/react-query';
import type { Role } from '@/src/auth/AuthContext';
import { can } from '@/src/auth/policy';
import { orgDayDate, orgDayNow } from '@/src/hooks/useOrgToday';
import { readProjectView } from '@/src/hooks/useProjectView';
import { projectKeys } from '@/src/hooks/projectQueryKeys';
import { USER_DIRECTORY_PAGE_SIZE } from '@/src/lib/db/adminUsers';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { FEATURE_ENV_DEFAULT, type ResolvedFeatureSet } from '@/src/lib/features';
import { orderProjectList, type ProjectListHealth } from '@/src/lib/projects/projectListOrder';
import { repositories } from '@/src/lib/repositories';
import { preloadRepository } from '@/src/lib/repositories/lazyRepository';
import type { IntegrationBinding } from '@/src/lib/repositories/types';
import { projectListHealthQuery } from './projectListHealth';
import { PROJECT_LIST_PAGE_SIZE, projectsDeliverySummaryQuery, projectsMoneyCollectionQuery } from './projectListRows';
import { orgSwitchQuery } from './useOrgSwitch';
import { certificateViewQuery, incidentQuery, incomingPaymentQuery, meetingQuery, procurementDetailQuery, quantityChangeQuery, salesInvoiceQuery, siteReportQuery, subjectDocumentsQuery } from './recordDetails';
import { companyOptionsQuery } from './useDirectories';
import { calendarTasksQuery, orgProfilesQuery, taskQuery } from './useTasks';
import { erpPurchasesQuery, incomingPaymentsQuery, projectConsumptionQuery, salesInvoicesQuery } from './projectArea';
import { projectMilestoneDatesQuery, projectPickerQuery, projectsQuery } from './useProjects';
import { salesPipelineQuery } from './useDashboard';
import { timesheetReviewQuery } from './useTimesheets';
import { companyActivitiesQuery, companyQuery, contactActivitiesQuery, contactMeetingsQuery, contactQuery, contactsByCompanyQuery, expenseClaimLinesQuery, expenseClaimQuery, expiringDocumentsQuery, userViewQuery } from './recordDetails';
import { STOCK_DOCUMENTS_PAGE_SIZE, STOCK_LEDGER_PAGE_SIZE, readStockItemTags, stockAtRiskQuery, stockBelowReorderQuery, stockDocumentQuery, stockDocumentsQuery, stockItemQuantitiesQuery, stockItemsAllQuery, stockItemsPageQuery, stockLedgerQuery, stockMaterialCategoriesQuery, stockUnitsQuery, stockWarehousesQuery } from './stockReads';
import { billingBoardQuery, billingPlanCandidatesQuery, billingPlanSettingsQuery, journalLedgerSetupQuery, journalsQuery, managementPackQuery, vendorInvoicedProcurementsQuery, workInHandQuery } from './financeReads';
import { equipmentAllocationsQuery, equipmentAssetPagesQuery, equipmentAssetQuery, equipmentCostingQuery, equipmentUsageTotalsQuery, rentalTermHistoryQuery } from './equipmentReads';
import { activeAdminCountsQuery, erpSetupQuery, integrationBindingsQuery, integrationHealthQuery, issueClosingReportQuery, issueClosingSettingsQuery, peopleListQuery, userViewsQuery, usersPageQuery } from './adminReads';
import { attendanceTargetQuery, checkInRequestsQuery, crewsQuery, imprestCountsQuery, imprestFloatChangesQuery, imprestFloatClaimsQuery, imprestFloatQuery, imprestFloatsPageQuery, imprestPlansQuery, imprestPositionQuery, imprestPostingStatesQuery, imprestReplenishmentsQuery, materialRequestCountQuery, materialRequestHeadersQuery, materialRequestPagesQuery, materialRequestQuery, materialRequestWaitingQuery, proofStatusQuery, quantityChangesListQuery, safetySummaryQuery, safetyTargetsQuery, stockTransferQuery, stockTransfersQuery, transferSettingsQuery, usageStandardMatchCountsQuery, usageStandardsListQuery } from './siteReads';
import { defaultMonthRange, monthRangeDates } from '@/src/lib/stockFormat';
import { EXPIRY_WINDOW_DAYS } from '@/src/lib/db/documentExpiry';
import { isPriceVisibilityResolved } from '@/src/lib/priceReadPath';
import { addDays, addMonths } from '@/src/lib/reports/months';
import { monthOf } from '@/src/lib/journals/journalRange';

/**
 * What a page reads first, started while the page's code still downloads. Every key is the page hook's own, so the page
 * finds the read already running. Only the page as it opens without address filters starts here.
 */
export interface FirstReadIdentity { userId: string; orgId: string; role: Role | null; profileRole: Role; builtInRoleKey?: string | null; isCurrent: () => boolean }
interface FirstRead { queryKey: QueryKey; queryFn: (context: { signal: AbortSignal; client: QueryClient }) => Promise<unknown>; staleTime?: number; gcTime?: number; initialPageParam?: unknown }
type Start = (query: FirstRead) => Promise<void>;

export { readStockItemTags, STOCK_DOCUMENTS_PAGE_SIZE, STOCK_LEDGER_PAGE_SIZE };

/** The first page of an infinite list. `initialPageParam` makes it start as a paged read, like its hook. */
const firstPage = <P>({ queryKey, queryFn, initialPageParam }: { queryKey: QueryKey; queryFn: (context: { pageParam: P }) => Promise<unknown>; initialPageParam: P }): FirstRead => ({ queryKey, queryFn: () => queryFn({ pageParam: initialPageParam }), initialPageParam });

type PageReads = (context: { params: URLSearchParams; client: QueryClient; identity: FirstReadIdentity; start: Start; may: (action: Parameters<typeof can>[0], entity: Parameters<typeof can>[1]) => boolean }) => void | Promise<void>;

// These rows carry prices, so they start only once the price answer is known.
const receivables: Page = {
  feature: 'revenue',
  reads: ({ identity: { orgId }, start, may }) => {
    if (!may('view', 'finance') || !isPriceVisibilityResolved()) return;
    void start(salesInvoicesQuery(orgId));
    void start(incomingPaymentsQuery(orgId));
  },
};
// The invoice list names each row's project and manager. These two arrived last, and each one drew the whole table again (#3757).
const receivableInvoices: Page = {
  ...receivables,
  reads: (context) => {
    const { identity: { orgId }, start, may } = context;
    void receivables.reads(context);
    if (!may('view', 'finance') || !isPriceVisibilityResolved()) return;
    void start(projectsQuery(orgId));
    void start(orgProfilesQuery(orgId));
  },
};
const workInHandReads: PageReads = ({ identity: { orgId }, start, may }) => {
  if (may('view', 'workInHand') && isPriceVisibilityResolved()) void start(workInHandQuery(orgId));
};
const expiringDocuments: Page = {
  reads: ({ identity: { orgId }, start }) => void start(expiringDocumentsQuery(orgId, EXPIRY_WINDOW_DAYS)),
};

const equipmentAssets: PageReads = ({ identity: { orgId }, start }) => void start(firstPage(equipmentAssetPagesQuery(orgId)));

interface Page { feature?: keyof typeof FEATURE_ENV_DEFAULT; reads: PageReads }
export const PAGES: Record<string, Page> = {
  '/calendar': {
    reads: async ({ params, client, identity, start }) => {
      const { orgId } = identity;
      const pickerKey = projectPickerQuery(orgId).queryKey;
      // The phases follow the project list. Their code loads now, so they start before the page draws (#3785).
      preloadRepository(repositories.milestone);
      const picker = client.getQueryData(projectKeys.all(orgId)) ? undefined : start(projectPickerQuery(orgId));
      const [{ loadWindowFor, localeWeekStart, parseWorkDate }, { getDateFnsLocale }] = await Promise.all([import('@/src/lib/calendar/workCalendar'), import('@/src/lib/locale/dateFnsLocale')]);
      if (!identity.isCurrent()) return;
      // Every view and filter of the page loads the month grid of its day.
      const range = loadWindowFor(parseWorkDate(params.get('date')) ?? orgDayDate(), localeWeekStart(getDateFnsLocale()));
      void start(calendarTasksQuery(orgId, range));
      await picker;
      const ids = client.getQueryData<{ id: string }[]>(pickerKey)?.map((row) => row.id);
      if (ids?.length && identity.isCurrent()) void start(projectMilestoneDatesQuery(orgId, ids, range));
    },
  },
  '/finance/reports': {
    feature: 'management_pack',
    reads: ({ identity: { orgId }, start, may }) => {
      if (may('view', 'finance')) void start(managementPackQuery(orgId, {}));
    },
  },
  '/finance/payables': {
    feature: 'procurement',
    reads: ({ identity: { orgId }, start, may }) => {
      if (!may('view', 'finance') || !isPriceVisibilityResolved()) return;
      void start(vendorInvoicedProcurementsQuery(orgId));
      void start(erpPurchasesQuery(orgId));
    },
  },
  '/finance/receivables': receivableInvoices,
  '/finance/receivables/invoices': receivableInvoices,
  '/finance/receivables/payments': receivables,
  // The purchase form shows its project and supplier lists at once. A person who may also record documents first chooses what they have.
  '/procurement/new': {
    feature: 'procurement',
    reads: ({ identity: { orgId }, start, may }) => {
      if (may('create', 'procDoc')) return;
      void start(projectsQuery(orgId));
      void start(companyOptionsQuery(orgId));
    },
  },
  '/projects/work-in-hand': { reads: workInHandReads },
  '/finance/work-in-hand': { feature: 'revenue', reads: workInHandReads },
  '/sales': {
    feature: 'sales_pipeline',
    reads: ({ identity: { orgId }, start, may }) => {
      if (may('transition', 'project') && isPriceVisibilityResolved()) void start(salesPipelineQuery(orgId));
    },
  },
  '/expiring-documents': expiringDocuments,
  '/equipment/expiring': expiringDocuments,
  '/administration/integrations': {
    reads: async ({ client, identity, start, may }) => {
      if (!may('manage', 'integration')) return;
      const { orgId } = identity;
      const bindings = integrationBindingsQuery(orgId);
      const key = bindings.queryKey;
      await start(bindings);
      if (!identity.isCurrent()) return;
      // The page checks each connection that is on, and the accounting setup, only after the connections are known.
      const on = (client.getQueryData<IntegrationBinding[]>(key) ?? []).filter((binding) => binding.status === 'active').map((binding) => binding.external_tier);
      const more: Record<string, () => void> = { clickup: () => undefined, erpnext: () => void start(erpSetupQuery(orgId)) };
      for (const tier of on) if (more[tier]) {
        void start(integrationHealthQuery(orgId, tier));
        more[tier]();
      }
    },
  },
  '/incidents/closing-time': {
    feature: 'incidents',
    // The report opens on the last 30 days by type, and only where the organisation has it on.
    reads: async ({ client, identity, start, may }) => {
      if (!may('view', 'incident')) return;
      const settings = issueClosingSettingsQuery();
      const settingsKey = settings.queryKey;
      await start(settings);
      if (!client.getQueryData<{ enabled?: boolean }>(settingsKey)?.enabled || !identity.isCurrent()) return;
      const today = orgDayNow();
      const filter = { dateFrom: addDays(today, -30), dateTo: today, groupingMode: 'type' as const };
      void start(issueClosingReportQuery(filter));
    },
  },
  '/administration/stock-transfers': {
    reads: async ({ client, identity, start, may }) => {
      if (!may('manage', 'warehouse')) return;
      const { orgId } = identity;
      const settings = transferSettingsQuery(orgId);
      const settingsKey = settings.queryKey;
      void start(stockWarehousesQuery(orgId));
      await start(settings);
      // Only two-step transfers show the quality list and the transfers on their way.
      if (client.getQueryData<{ mode?: string }>(settingsKey)?.mode !== 'two_step' || !identity.isCurrent()) return;
      void start(stockItemsAllQuery(orgId));
      void start(stockTransfersQuery(orgId, 'Sent'));
    },
  },
  '/administration/users': {
    reads: ({ identity: { orgId }, start, may }) => {
      if (!may('view', 'user')) return;
      void start(usersPageQuery(orgId, { page: 1, pageSize: USER_DIRECTORY_PAGE_SIZE, search: '' }));
      void start(activeAdminCountsQuery(orgId, [orgId]));
      void start(orgSwitchQuery(orgId, 'builtInRoles'));
    },
  },
  '/material-requests': {
    reads: async ({ client, identity, start }) => {
      const { orgId } = identity;
      if (!client.getQueryData(projectKeys.all(orgId))) void start(projectPickerQuery(orgId));
      const waitingKey = materialRequestWaitingQuery(orgId).queryKey;
      await start(materialRequestWaitingQuery(orgId));
      const waiting = client.getQueryData<{ requestId: string }[]>(waitingKey);
      if (!waiting || !identity.isCurrent()) return;
      // The page opens on "Waiting for me" only when something waits, and otherwise on every request.
      if (waiting.length === 0) {
        void start(materialRequestPagesQuery(orgId, {}, 1));
        void start(materialRequestCountQuery(orgId, {}));
      } else {
        const ids = [...new Set(waiting.map((row) => row.requestId))];
        void start(materialRequestHeadersQuery(orgId, ids));
      }
    },
  },
  '/crews': {
    reads: ({ identity: { orgId, userId }, start, may }) => {
      if (!may('view', 'crew')) return;
      void start(crewsQuery(orgId));
      void start(checkInRequestsQuery(userId));
      void start(orgProfilesQuery(orgId));
      void start(orgSwitchQuery(orgId, 'crewLoans'));
      if (may('view', 'attendanceRate')) void start(attendanceTargetQuery(orgId));
    },
  },
  '/stock/ledger': {
    feature: 'stock',
    reads: ({ client, identity: { orgId, userId }, start }) => {
      void start(stockWarehousesQuery(orgId));
      void start(firstPage(stockLedgerQuery(orgId, {}, readStockItemTags(client, orgId, userId))));
    },
  },
  '/stock/documents': {
    feature: 'stock',
    reads: ({ identity: { orgId }, start }) => {
      void start(stockWarehousesQuery(orgId));
      void start(firstPage(stockDocumentsQuery(orgId, {})));
      void start(orgSwitchQuery(orgId, 'stockWoTransfers'));
    },
  },
  '/equipment': { reads: equipmentAssets },
  '/equipment/assets': { reads: equipmentAssets },
  '/quantity-changes': { reads: ({ identity: { orgId }, start }) => void start(quantityChangesListQuery(orgId, {}, 0)) },
  '/people': { reads: ({ identity: { orgId }, start }) => void start(peopleListQuery(orgId, 'active')) },
  '/finance/billing-board': {
    feature: 'revenue',
    reads: ({ identity: { orgId }, start, may }) => {
      if (may('view', 'billingWork') && isPriceVisibilityResolved()) void start(billingBoardQuery(orgId, null));
    },
  },
  '/finance/billing-plan': {
    feature: 'revenue',
    reads: ({ identity: { orgId }, start, may }) => {
      if (!may('view', 'billingPlan') || !isPriceVisibilityResolved()) return;
      void start(billingPlanCandidatesQuery(orgId, null));
      void start(billingPlanSettingsQuery(orgId));
    },
  },
  '/journals': {
    reads: ({ identity: { orgId }, start, may }) => {
      if (!may('view', 'finance')) return;
      const { from, to } = monthOf(orgDayNow());
      void start(journalsQuery(orgId, from, to));
      void start(journalLedgerSetupQuery(orgId));
    },
  },
  '/safety': {
    reads: ({ identity: { orgId }, start }) => {
      void start(safetySummaryQuery(orgId, null, null));
      void start(safetyTargetsQuery(orgId));
    },
  },
  '/stock/materials': {
    feature: 'stock',
    reads: ({ identity: { orgId }, start }) => {
      void start(stockItemsPageQuery(orgId, { search: '', needsQualityCheck: false, needsHeatNumber: false, includeArchived: false, page: 1, pageSize: 50 }));
      void start(stockUnitsQuery(orgId));
      void start(stockMaterialCategoriesQuery(orgId));
      void start(stockItemQuantitiesQuery(orgId));
    },
  },
  '/stock/setup': { feature: 'stock', reads: ({ identity: { orgId }, start }) => void start(stockUnitsQuery(orgId)) },
  '/stock/reorder': {
    feature: 'stock',
    reads: ({ client, identity: { orgId, userId }, start }) => {
      void start(stockBelowReorderQuery(orgId, readStockItemTags(client, orgId, userId)));
      void start(stockUnitsQuery(orgId));
    },
  },
  '/stock/at-risk': {
    feature: 'stock',
    reads: ({ identity: { orgId }, start }) => { if (isPriceVisibilityResolved()) void start(stockAtRiskQuery(orgId)); },
  },
  '/stock/transfers': {
    feature: 'stock',
    reads: async ({ client, identity, start }) => {
      const { orgId } = identity;
      const settingsKey = transferSettingsQuery(orgId).queryKey;
      await start(transferSettingsQuery(orgId));
      // The page lists transfers only where the organisation sends and receives in two steps.
      if (client.getQueryData<{ mode?: string }>(settingsKey)?.mode !== 'two_step' || !identity.isCurrent()) return;
      void start(stockTransfersQuery(orgId));
      void start(proofStatusQuery(orgId, 'outstanding'));
    },
  },
  '/stock/usage-standards': {
    feature: 'stock',
    reads: ({ identity: { orgId }, start }) => {
      void start(usageStandardsListQuery(orgId, { includeArchived: false, page: 0 }));
      void start(usageStandardMatchCountsQuery(orgId));
    },
  },
  '/timesheets/review': {
    feature: 'timesheets',
    reads: ({ identity: { orgId, userId }, start, may }) => {
      if (!may('review', 'timesheet')) return;
      const input = { from: '', to: '', projectId: '', personId: '', search: '', page: 1, pageSize: 25 };
      void start(timesheetReviewQuery(orgId, userId, input));
    },
  },
  '/views': { feature: 'user_views', reads: ({ identity: { orgId }, start }) => void start(userViewsQuery(orgId)) },
  '/imprest': {
    feature: 'imprest',
    reads: ({ identity: { orgId }, start, may }) => {
      if (may('view', 'imprestFloat')) void start(imprestFloatsPageQuery(orgId, 1));
    },
  },
  '/projects': {
    reads: ({ client, identity, start, may }) => {
      if (!['table', 'cards'].includes(readProjectView())) return;
      const { orgId, userId, profileRole, builtInRoleKey } = identity;
      // The caller waits for the list and the flags first: both set the order, so both set which rows are on the first page.
      const rows = client.getQueryData<ProjectWithRefs[]>(projectKeys.all(orgId));
      const flags = client.getQueryData<ProjectListHealth>(projectListHealthQuery(orgId, userId, profileRole, builtInRoleKey).queryKey);
      if (!rows?.length || !flags || !identity.isCurrent()) return;
      const ids = orderProjectList(rows, flags, orgDayNow()).slice(0, PROJECT_LIST_PAGE_SIZE).map((row) => row.id);
      const viewer = { orgId, userId, role: profileRole, builtInRole: builtInRoleKey };
      void start(projectsDeliverySummaryQuery(viewer, ids));
      if (may('edit', 'budgetLine')) void start(projectsMoneyCollectionQuery(viewer, ids));
    },
  },
};

/** A record page's first reads, by the start of its address. The reads carry the record's id from the address. */
export const RECORDS: Record<string, { feature?: keyof typeof FEATURE_ENV_DEFAULT; reads: (id: string, context: Parameters<PageReads>[0], tab?: string) => void }> = {
  '/equipment/assets/': {
    reads: (assetId, { client, identity, start, may }) => {
      const { orgId } = identity;
      const today = orgDayNow();
      const usage = { assetId, from: addMonths(today, -11), to: today };
      void start(equipmentAssetQuery(orgId, assetId));
      if (!client.getQueryData(projectKeys.all(orgId))) void start(projectPickerQuery(orgId));
      void start(equipmentUsageTotalsQuery(orgId, usage));
      void start(subjectDocumentsQuery(orgId, 'equipment', assetId));
      // The page hides the rental terms while someone views as another role. An equipment officer's right depends on who owns the machine.
      if (identity.role === identity.profileRole && can('manage', 'equipmentAvailability', { realRole: identity.profileRole, builtInRoleKey: identity.builtInRoleKey ?? null, record: { ownership: 'owned' } })) void start(rentalTermHistoryQuery(orgId, assetId));
      if (!may('view', 'equipmentCosting')) return;
      void start(equipmentCostingQuery(orgId, false, assetId));
      void start(equipmentAllocationsQuery(orgId, usage));
    },
  },
  // The project page asks for this only on its Materials tab.
  '/projects/': {
    feature: 'stock',
    reads: (id, { identity: { orgId }, start }) => {
      const { fromMonth, toMonth } = defaultMonthRange(orgDayNow());
      const { from, to } = monthRangeDates(fromMonth, toMonth);
      void start(projectConsumptionQuery(orgId, id, from, to));
    },
  },
  // The record itself, under the page's own key, so it loads beside the page's code (#3757). Records with amounts wait for the price answer.
  '/procurement/': { feature: 'procurement', reads: (id, { identity: { orgId, userId, profileRole }, start }) => { if (isPriceVisibilityResolved()) void start(procurementDetailQuery(orgId, id, userId, profileRole)); } },
  '/sales-invoices/': { feature: 'sales_invoices', reads: (id, { identity: { orgId }, start, may }) => { if (may('view', 'salesInvoice') && isPriceVisibilityResolved()) void start(salesInvoiceQuery(orgId, id)); } },
  '/incoming-payments/': { reads: (id, { identity: { orgId }, start, may }) => { if (may('view', 'salesInvoice') && isPriceVisibilityResolved()) void start(incomingPaymentQuery(orgId, id)); } },
  '/quantity-changes/': { reads: (id, { identity: { orgId }, start }) => { if (isPriceVisibilityResolved()) void start(quantityChangeQuery(orgId, id)); } },
  '/subcontract-certificates/': { feature: 'procurement', reads: (id, { identity: { orgId }, start }) => { if (isPriceVisibilityResolved()) void start(certificateViewQuery(orgId, id)); } },
  '/meetings/': { reads: (id, { identity: { orgId }, start }) => void start(meetingQuery(orgId, id)) },
  '/incidents/': { feature: 'incidents', reads: (id, { identity: { orgId }, start }) => void start(incidentQuery(orgId, id)) },
  '/site-reports/': { reads: (id, { identity: { orgId }, start }) => void start(siteReportQuery(orgId, id)) },
  '/tasks/': { reads: (id, { identity: { orgId }, start }) => { const { queryKey, queryFn } = taskQuery(orgId, id); void start({ queryKey, queryFn }); } },
  '/material-requests/': { reads: (id, { identity: { orgId }, start }) => void start(materialRequestQuery(orgId, id)) },
  '/stock/documents/': { feature: 'stock', reads: (id, { identity: { orgId }, start }) => void start(stockDocumentQuery(orgId, id)) },
  '/stock/transfers/': { feature: 'stock', reads: (id, { identity: { orgId }, start }) => void start(stockTransferQuery(orgId, id)) },
  '/companies/': {
    feature: 'crm',
    // The company's projects and purchases carry prices, so the page starts those itself.
    reads: (id, { identity: { orgId }, start, may }, tab = 'overview') => {
      if (!may('view', 'company')) return;
      void start(companyQuery(orgId, id));
      void start(contactsByCompanyQuery(orgId, id));
      // Only the overview shows the activity.
      if (tab === 'overview') void start(firstPage(companyActivitiesQuery(orgId, id)));
    },
  },
  '/contacts/': {
    feature: 'crm',
    reads: (id, { identity: { orgId }, start, may }) => {
      if (!may('view', 'contact')) return;
      void start(contactQuery(orgId, id));
      void start(firstPage(contactMeetingsQuery(orgId, id)));
      void start(firstPage(contactActivitiesQuery(orgId, id)));
    },
  },
  '/views/': {
    feature: 'user_views',
    reads: (id, { identity: { orgId }, start }) => {
      void start(userViewQuery(orgId, id));
    },
  },
  '/expenses/': {
    reads: (id, { identity: { orgId }, start }) => {
      void start(expenseClaimQuery(orgId, id));
      void start(expenseClaimLinesQuery(orgId, id));
    },
  },
  '/imprest/': {
    feature: 'imprest',
    reads: (id, { identity: { orgId }, start, may }) => {
      if (!may('view', 'imprestFloat')) return;
      void start(imprestFloatQuery(orgId, id));
      void start(imprestFloatChangesQuery(orgId, id));
      void start(imprestPlansQuery(orgId, id));
      void start(imprestPositionQuery(orgId, id));
      void start(imprestReplenishmentsQuery(orgId, id));
      void start(imprestCountsQuery(orgId, id));
      void start(imprestFloatClaimsQuery(orgId, id));
      void start(imprestPostingStatesQuery(orgId, id));
    },
  },
};

function recordPage(path: string): Page | undefined {
  const base = Object.keys(RECORDS).find((start) => path.startsWith(start));
  if (!base) return undefined;
  const [segment, tab] = path.slice(base.length).split('/');
  let id: string;
  try { id = decodeURIComponent(segment); } catch { return undefined; }
  return { feature: RECORDS[base].feature, reads: (context) => RECORDS[base].reads(id, context, tab || undefined) };
}

export async function startPageFirstReads(client: QueryClient, identity: FirstReadIdentity, path: string, start: Start, params = new URLSearchParams()): Promise<void> {
  const page = PAGES[path] ?? recordPage(path);
  if (!page || !identity.isCurrent()) return;
  if (page.feature) {
    const features = client.getQueryData<ResolvedFeatureSet>(['orgFeatures', 'own', identity.orgId]);
    if (!features || !(features.display[page.feature] ?? FEATURE_ENV_DEFAULT[page.feature])) return;
  }
  const may = (action: Parameters<typeof can>[0], entity: Parameters<typeof can>[1]) => can(action, entity, { realRole: identity.profileRole, builtInRoleKey: identity.builtInRoleKey ?? null });
  // Only a page's first read starts here; its own hook owns every later one.
  await page.reads({ params, client, identity, may, start: (query) => client.getQueryState(query.queryKey)?.data === undefined ? start(query) : Promise.resolve() });
}

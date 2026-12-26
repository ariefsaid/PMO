import type { QueryClient, QueryKey } from '@tanstack/react-query';
import type { Role } from '@/src/auth/AuthContext';
import { can } from '@/src/auth/policy';
import { orgDayDate, orgDayNow } from '@/src/hooks/useOrgToday';
import { projectKeys } from '@/src/hooks/projectQueryKeys';
import { USER_DIRECTORY_PAGE_SIZE } from '@/src/lib/db/adminUsers';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { FEATURE_ENV_DEFAULT, type ResolvedFeatureSet } from '@/src/lib/features';
import { orderProjectList, type ProjectListHealth } from '@/src/lib/projects/projectListOrder';
import { LIST_STALE_TIME, SESSION_QUERY_OPTIONS } from '@/src/lib/queryPolicies';
import { repositories } from '@/src/lib/repositories';
import type { IntegrationBinding } from '@/src/lib/repositories/types';
import { projectListHealthQuery } from './projectListHealth';
import { PROJECT_LIST_PAGE_SIZE, projectsDeliverySummaryQuery, projectsMoneyCollectionQuery } from './projectListRows';
import { crewsKey } from './listFirstReads';
import { orgSwitchQuery } from './useOrgSwitch';
import { certificateViewQuery, incidentQuery, incomingPaymentQuery, meetingQuery, procurementDetailQuery, quantityChangeQuery, salesInvoiceQuery, siteReportQuery, subjectDocumentsQuery } from './recordDetails';
import { taskQuery } from './useTasks';
import { erpPurchasesQuery, projectConsumptionQuery, salesInvoicesQuery } from './projectArea';
import { defaultMonthRange, monthRangeDates } from '@/src/lib/stockFormat';
import { procurementsKey } from '@/src/hooks/approvalsQueryKeys';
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

/** Tag names of the tagged items. The item list's rows carry their tag's name, so a running or finished list answers. */
export const readStockItemTags = (client: QueryClient, orgId: string | undefined, userId: string | undefined) => () => {
  const itemsKey = ['stock-items', orgId, 'all'];
  const listed = client.getQueryState(itemsKey);
  if (listed && (listed.data !== undefined || listed.fetchStatus === 'fetching')) {
    return client.fetchQuery({ queryKey: itemsKey, queryFn: () => repositories.stock.master.listItems(true), staleTime: LIST_STALE_TIME, retry: false })
      .then((rows) => rows.flatMap((r) => (r.tag?.name ? [{ itemId: r.id, tagName: r.tag.name }] : [])));
  }
  return client.fetchQuery({
    queryKey: ['stock-tags', orgId, 'item-names', userId],
    queryFn: () => repositories.stock.master.listItemTagNames(),
    staleTime: 5 * 60_000,
    retry: false,
  });
};

export const STOCK_LEDGER_PAGE_SIZE = 100;
export const STOCK_DOCUMENTS_PAGE_SIZE = 50;

/** The first page of an infinite list. `initialPageParam` makes it start as a paged read, like its hook. */
const firstPage = (queryKey: QueryKey, read: () => Promise<unknown>, initialPageParam?: unknown): FirstRead => ({ queryKey, queryFn: read, initialPageParam });

type PageReads = (context: { params: URLSearchParams; client: QueryClient; identity: FirstReadIdentity; start: Start; may: (action: Parameters<typeof can>[0], entity: Parameters<typeof can>[1]) => boolean }) => void | Promise<void>;

const stockWarehouses = (orgId: string): FirstRead => ({ queryKey: ['stock-warehouses', orgId, 'all'], queryFn: () => repositories.stock.master.listWarehouses(true) });

// These rows carry prices, so they start only once the price answer is known.
const receivables: Page = {
  feature: 'revenue',
  reads: ({ identity: { orgId }, start, may }) => {
    if (!may('view', 'finance') || !isPriceVisibilityResolved()) return;
    void start(salesInvoicesQuery(orgId));
    void start({ queryKey: ['incomingPayments', orgId, 'all', 'all-invoices'], queryFn: () => repositories.revenue.listPayments({}) });
  },
};
// The invoice list names each row's project and manager. These two arrived last, and each one drew the whole table again (#3757).
const receivableInvoices: Page = {
  ...receivables,
  reads: (context) => {
    const { identity: { orgId }, start, may } = context;
    void receivables.reads(context);
    if (!may('view', 'finance') || !isPriceVisibilityResolved()) return;
    void start({ queryKey: projectKeys.all(orgId), queryFn: () => repositories.project.list() });
    void start({ queryKey: ['org-profiles', orgId], queryFn: () => repositories.profile.listOrgProfiles(), staleTime: 5 * 60_000 });
  },
};
const workInHandReads: PageReads = ({ identity: { orgId }, start, may }) => {
  if (may('view', 'workInHand') && isPriceVisibilityResolved()) void start({ queryKey: ['work-in-hand', orgId], queryFn: ({ signal }) => repositories.workInHand.get(undefined, signal), staleTime: 60_000 });
};
const expiringDocuments: Page = {
  reads: ({ identity: { orgId }, start }) => void start({ queryKey: ['document-expiry', orgId, EXPIRY_WINDOW_DAYS], queryFn: () => repositories.documentExpiry.listExpiring(EXPIRY_WINDOW_DAYS) }),
};

const stockUnits = (orgId: string): FirstRead => ({ queryKey: ['stock-units', orgId, 'all'], queryFn: () => repositories.stock.master.listUnits(true) });
const equipmentAssets: PageReads = ({ identity: { orgId }, start }) => void start(firstPage(['equipment-assets', orgId, 'pages'], () => repositories.equipment.listAssets(0), 0));

interface Page { feature?: keyof typeof FEATURE_ENV_DEFAULT; reads: PageReads }
const PAGES: Record<string, Page> = {
  '/calendar': {
    reads: async ({ params, client, identity, start }) => {
      const { orgId } = identity;
      const pickerKey = [...projectKeys.all(orgId), 'picker'];
      const picker = client.getQueryData(projectKeys.all(orgId)) ? undefined : start({ queryKey: pickerKey, queryFn: () => repositories.project.listPickerOptions() });
      const [{ loadWindowFor, localeWeekStart, parseWorkDate }, { getDateFnsLocale }] = await Promise.all([import('@/src/lib/calendar/workCalendar'), import('@/src/lib/locale/dateFnsLocale')]);
      if (!identity.isCurrent()) return;
      // Every view and filter of the page loads the month grid of its day.
      const range = loadWindowFor(parseWorkDate(params.get('date')) ?? orgDayDate(), localeWeekStart(getDateFnsLocale()));
      void start({ queryKey: ['calendar-tasks', orgId, 'all', range.from, range.to], queryFn: () => repositories.task.listCalendar({ ...range, projectId: undefined }) });
      await picker;
      const ids = client.getQueryData<{ id: string }[]>(pickerKey)?.map((row) => row.id);
      if (ids?.length && identity.isCurrent()) void start({ queryKey: projectKeys.milestoneDates(orgId, ids, range), queryFn: () => repositories.milestone.milestoneDatesForProjects(ids, range) });
    },
  },
  '/finance/reports': {
    feature: 'management_pack',
    reads: ({ identity: { orgId }, start, may }) => {
      if (may('view', 'finance')) void start({ queryKey: ['managementPack', orgId, 'default', 'default'], queryFn: () => repositories.reports.managementPack({}) });
    },
  },
  '/finance/payables': {
    feature: 'procurement',
    reads: ({ identity: { orgId }, start, may }) => {
      if (!may('view', 'finance') || !isPriceVisibilityResolved()) return;
      void start({ queryKey: [...procurementsKey(orgId, false, false, true), 'Vendor Invoiced'], queryFn: ({ signal }) => repositories.procurement.list({ signal, lean: true, status: 'Vendor Invoiced' }) });
      void start(erpPurchasesQuery(orgId));
    },
  },
  '/finance/receivables': receivableInvoices,
  '/finance/receivables/invoices': receivableInvoices,
  '/finance/receivables/payments': receivables,
  '/projects/work-in-hand': { reads: workInHandReads },
  '/finance/work-in-hand': { feature: 'revenue', reads: workInHandReads },
  '/sales': {
    feature: 'sales_pipeline',
    reads: ({ identity: { orgId }, start, may }) => {
      if (may('transition', 'project') && isPriceVisibilityResolved()) void start({ queryKey: ['sales-pipeline', orgId], queryFn: () => repositories.dashboard.salesPipeline() });
    },
  },
  '/expiring-documents': expiringDocuments,
  '/equipment/expiring': expiringDocuments,
  '/administration/integrations': {
    reads: async ({ client, identity, start, may }) => {
      if (!may('manage', 'integration')) return;
      const { orgId } = identity;
      const key = ['integrations', 'bindings', orgId];
      await start({ queryKey: key, queryFn: () => repositories.integrations.listBindings(orgId) });
      if (!identity.isCurrent()) return;
      // The page checks each connection that is on, and the accounting setup, only after the connections are known.
      const on = (client.getQueryData<IntegrationBinding[]>(key) ?? []).filter((binding) => binding.status === 'active').map((binding) => binding.external_tier);
      const more: Record<string, () => void> = { clickup: () => undefined, erpnext: () => void start({ queryKey: ['integrations', 'setup', orgId], queryFn: () => repositories.integrations.getErpSetup() }) };
      for (const tier of on) if (more[tier]) {
        void start({ queryKey: ['integrations', 'health', orgId, tier], queryFn: () => repositories.integrations.getIntegrationHealth(orgId, tier) });
        more[tier]();
      }
    },
  },
  '/incidents/closing-time': {
    feature: 'incidents',
    // The report opens on the last 30 days by type, and only where the organisation has it on.
    reads: async ({ client, identity, start, may }) => {
      if (!may('view', 'incident')) return;
      const settingsKey = ['issue-closing-report-settings'];
      await start({ queryKey: settingsKey, queryFn: () => repositories.issueClosingReport.getSettings() });
      if (!client.getQueryData<{ enabled?: boolean }>(settingsKey)?.enabled || !identity.isCurrent()) return;
      const today = orgDayNow();
      const filter = { dateFrom: addDays(today, -30), dateTo: today, groupingMode: 'type' as const };
      void start({ queryKey: ['issue-closing-time-report', filter.dateFrom, filter.dateTo, filter.groupingMode], queryFn: () => repositories.issueClosingReport.getReport(filter) });
    },
  },
  '/administration/users': {
    reads: ({ identity: { orgId }, start, may }) => {
      if (!may('view', 'user')) return;
      void start({ queryKey: ['users', orgId, 'page', 1, USER_DIRECTORY_PAGE_SIZE, ''], queryFn: () => repositories.profile.listUsersPage({ page: 1, pageSize: USER_DIRECTORY_PAGE_SIZE, search: '' }) });
      void start({ queryKey: ['users', orgId, 'active-admin-counts', [orgId]], queryFn: () => repositories.profile.countActiveAdminsByOrg([orgId]) });
      void start(orgSwitchQuery(orgId, 'builtInRoles'));
    },
  },
  '/material-requests': {
    reads: async ({ client, identity, start }) => {
      const { orgId } = identity;
      if (!client.getQueryData(projectKeys.all(orgId))) void start({ queryKey: [...projectKeys.all(orgId), 'picker'], queryFn: () => repositories.project.listPickerOptions() });
      const { materialRequestRepository } = await import('@/src/lib/repositories/materialRequests');
      const waitingKey = ['material-requests', orgId, 'waiting'];
      await start({ queryKey: waitingKey, queryFn: () => materialRequestRepository.waitingForMe() });
      const waiting = client.getQueryData<{ requestId: string }[]>(waitingKey);
      if (!waiting || !identity.isCurrent()) return;
      // The page opens on "Waiting for me" only when something waits, and otherwise on every request.
      if (waiting.length === 0) {
        void start({ queryKey: ['material-requests', orgId, 'pages', {}, 1], queryFn: () => materialRequestRepository.page({}, 1) });
        void start({ queryKey: ['material-requests', orgId, 'count', {}], queryFn: () => materialRequestRepository.count({}) });
      } else {
        const ids = [...new Set(waiting.map((row) => row.requestId))];
        void start({ queryKey: ['material-requests', orgId, 'headers', ids], queryFn: () => materialRequestRepository.headers(ids) });
      }
    },
  },
  '/crews': {
    reads: ({ identity: { orgId, userId }, start, may }) => {
      if (!may('view', 'crew')) return;
      const crews = import('@/src/lib/repositories/crews');
      void start({ queryKey: crewsKey(orgId), queryFn: () => crews.then(({ crewRepository }) => crewRepository.list()) });
      void start({ queryKey: ['phone-check-in-requests', userId], queryFn: () => import('@/src/lib/repositories/phoneCheckIn').then(({ phoneCheckInRepository }) => phoneCheckInRepository.requests()) });
      void start({ queryKey: ['org-profiles', orgId], queryFn: () => repositories.profile.listOrgProfiles(), staleTime: 5 * 60_000 });
      void start(orgSwitchQuery(orgId, 'crewLoans'));
      if (may('view', 'attendanceRate')) void start({ queryKey: ['attendance-target', orgId], queryFn: () => crews.then(({ attendanceRateRepository }) => attendanceRateRepository.target()), ...SESSION_QUERY_OPTIONS });
    },
  },
  '/stock/ledger': {
    feature: 'stock',
    reads: ({ client, identity: { orgId, userId }, start }) => {
      void start(stockWarehouses(orgId));
      void start(firstPage(['stock-ledger', orgId, {}], () => repositories.stock.reports.ledgerPage({ limit: STOCK_LEDGER_PAGE_SIZE }, readStockItemTags(client, orgId, userId))));
    },
  },
  '/stock/documents': {
    feature: 'stock',
    reads: ({ identity: { orgId }, start }) => {
      void start(stockWarehouses(orgId));
      void start(firstPage(['stock-documents', orgId, {}], () => repositories.stock.documents.list({ limit: STOCK_DOCUMENTS_PAGE_SIZE })));
      void start(orgSwitchQuery(orgId, 'stockWoTransfers'));
    },
  },
  '/equipment': { reads: equipmentAssets },
  '/equipment/assets': { reads: equipmentAssets },
  '/quantity-changes': { reads: ({ identity: { orgId }, start }) => void start({ queryKey: ['quantity-changes', orgId, 'list', {}, 0], queryFn: () => repositories.quantityChange.list({}, 0) }) },
  '/people': { reads: ({ identity: { orgId }, start }) => void start({ queryKey: ['people', orgId, 'list', 'active'], queryFn: () => repositories.people.list('active') }) },
  '/finance/billing-board': {
    feature: 'revenue',
    reads: ({ identity: { orgId }, start, may }) => {
      if (may('view', 'billingWork') && isPriceVisibilityResolved()) void start({ queryKey: ['billing-board', orgId, null], queryFn: () => repositories.billingStages.readBoard(null) });
    },
  },
  '/finance/billing-plan': {
    feature: 'revenue',
    reads: ({ identity: { orgId }, start, may }) => {
      if (!may('view', 'billingPlan') || !isPriceVisibilityResolved()) return;
      void start({ queryKey: ['billing-plan-candidates', orgId, null, null], queryFn: () => repositories.billingStages.readPlanCandidates(null) });
      void start({ queryKey: ['billing-plan-settings', orgId], queryFn: () => repositories.billingStages.getPlanSettings() });
    },
  },
  '/journals': {
    reads: ({ identity: { orgId }, start, may }) => {
      if (!may('view', 'finance')) return;
      const { from, to } = monthOf(orgDayNow());
      void start({ queryKey: ['journals', orgId, from, to], queryFn: () => repositories.journal.list(from, to) });
      void start({ queryKey: ['journal-ledger-setup', orgId], queryFn: () => repositories.journal.ledgerSetup() });
    },
  },
  '/safety': {
    reads: ({ identity: { orgId }, start }) => {
      void start({ queryKey: ['safety-days', orgId, 'summary', null, null], queryFn: () => repositories.safetyDay.getSummary(null, null) });
      void start({ queryKey: ['safety-targets', orgId], queryFn: () => repositories.safetyDay.getTargets(), ...SESSION_QUERY_OPTIONS });
    },
  },
  '/stock/materials': {
    feature: 'stock',
    reads: ({ identity: { orgId }, start }) => {
      void start({ queryKey: ['stock-items', orgId, 'page', false, '', '', false, false, null, null, null, 'code', 'asc', 1, 50], queryFn: () => repositories.stock.master.listItemsPage({ search: '', needsQualityCheck: false, needsHeatNumber: false, includeArchived: false, page: 1, pageSize: 50 }) });
      void start(stockUnits(orgId));
      void start({ queryKey: ['stock-material-categories', orgId], queryFn: () => repositories.stock.master.listMaterialCategories() });
      void start({ queryKey: ['stock-on-hand', orgId, 'per-item'], queryFn: () => repositories.stock.reports.itemQuantities() });
    },
  },
  '/stock/setup': { feature: 'stock', reads: ({ identity: { orgId }, start }) => void start(stockUnits(orgId)) },
  '/stock/reorder': {
    feature: 'stock',
    reads: ({ client, identity: { orgId, userId }, start }) => {
      void start({ queryKey: ['stock-below-reorder', orgId], queryFn: () => repositories.stock.reorder.worklist(readStockItemTags(client, orgId, userId)) });
      void start(stockUnits(orgId));
    },
  },
  '/stock/at-risk': {
    feature: 'stock',
    reads: ({ identity: { orgId }, start }) => { if (isPriceVisibilityResolved()) void start({ queryKey: ['stock-at-risk', orgId], queryFn: () => repositories.stock.reports.atRisk() }); },
  },
  '/stock/transfers': {
    feature: 'stock',
    reads: async ({ client, identity, start }) => {
      const { orgId } = identity;
      const { stockTransfersRepository: transfers } = await import('@/src/lib/repositories/stockTransfers');
      const settingsKey = ['stock-transfer-settings', orgId];
      await start({ queryKey: settingsKey, queryFn: () => transfers.settings.get(), staleTime: 60_000 });
      // The page lists transfers only where the organisation sends and receives in two steps.
      if (client.getQueryData<{ mode?: string }>(settingsKey)?.mode !== 'two_step' || !identity.isCurrent()) return;
      void start({ queryKey: ['stock-transfers', orgId, 'all'], queryFn: () => transfers.list(undefined) });
      void start({ queryKey: ['stock-proof-status', orgId, 'outstanding'], queryFn: () => transfers.proofStatus({ status: 'outstanding' }) });
    },
  },
  '/stock/usage-standards': {
    feature: 'stock',
    reads: ({ identity: { orgId }, start }) => {
      const standards = import('@/src/lib/repositories/usageStandards');
      const filter = { includeArchived: false, page: 0 };
      void start({ queryKey: ['usage-standards', orgId, 'list', filter], queryFn: () => standards.then(({ usageStandardRepository }) => usageStandardRepository.list(filter)) });
      void start({ queryKey: ['usage-standards', orgId, 'match-counts'], queryFn: () => standards.then(({ usageStandardRepository }) => usageStandardRepository.matchCounts()) });
    },
  },
  '/timesheets/review': {
    feature: 'timesheets',
    reads: ({ identity: { orgId, userId }, start, may }) => {
      if (!may('review', 'timesheet')) return;
      const input = { from: '', to: '', projectId: '', personId: '', search: '', page: 1, pageSize: 25 };
      void start({ queryKey: ['timesheets', 'review', orgId, userId, input], queryFn: () => repositories.timesheet.listReviewPage(input) });
    },
  },
  '/views': { feature: 'user_views', reads: ({ identity: { orgId }, start }) => void start({ queryKey: ['user_views', orgId], queryFn: () => repositories.userView.list(), ...SESSION_QUERY_OPTIONS }) },
  '/imprest': {
    feature: 'imprest',
    reads: ({ identity: { orgId }, start, may }) => {
      if (may('view', 'imprestFloat')) void start({ queryKey: ['imprest-floats', orgId, 'pages', {}, 1], queryFn: () => repositories.imprest.listFloats(1) });
    },
  },
  '/projects': {
    reads: async ({ client, identity, start, may }) => {
      const { readProjectView } = await import('@/src/hooks/useProjectView');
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
      if (may('view', 'workInHand')) void start({ queryKey: ['work-in-hand', orgId], queryFn: ({ signal }) => repositories.workInHand.get(undefined, signal), staleTime: 60_000 });
    },
  },
};

/** A record page's first reads, by the start of its address. The reads carry the record's id from the address. */
const RECORDS: Record<string, { feature?: keyof typeof FEATURE_ENV_DEFAULT; reads: (id: string, context: Parameters<PageReads>[0]) => void }> = {
  '/equipment/assets/': {
    reads: (assetId, { client, identity, start, may }) => {
      const { orgId } = identity;
      const today = orgDayNow();
      const usage = { assetId, from: addMonths(today, -11), to: today };
      void start({ queryKey: ['equipment-assets', orgId, 'one', assetId], queryFn: () => repositories.equipment.getAsset(assetId) });
      if (!client.getQueryData(projectKeys.all(orgId))) void start({ queryKey: [...projectKeys.all(orgId), 'picker'], queryFn: () => repositories.project.listPickerOptions() });
      void start({ queryKey: ['equipment-usage-totals', orgId, usage], queryFn: () => repositories.equipment.listUsageTotals(usage) });
      void start(subjectDocumentsQuery(orgId, 'equipment', assetId));
      // The page hides the rental terms while someone views as another role. An equipment officer's right depends on who owns the machine.
      if (identity.role === identity.profileRole && can('manage', 'equipmentAvailability', { realRole: identity.profileRole, builtInRoleKey: identity.builtInRoleKey ?? null, record: { ownership: 'owned' } })) void start({ queryKey: ['equipment-availability', orgId, 'terms', assetId], queryFn: () => repositories.equipmentAvailability.listRentalTerms(assetId) });
      if (!may('view', 'equipmentCosting')) return;
      void start({ queryKey: ['equipment-costing', orgId, false, assetId], queryFn: () => repositories.equipment.listCosting(false, assetId) });
      void start({ queryKey: ['equipment-allocations', orgId, usage], queryFn: () => repositories.equipment.listAllocations(usage) });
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
  '/material-requests/': { reads: (id, { identity: { orgId }, start }) => void start({ queryKey: ['material-requests', orgId, 'one', id], queryFn: () => import('@/src/lib/repositories/materialRequests').then(({ materialRequestRepository }) => materialRequestRepository.get(id)) }) },
  '/stock/documents/': { feature: 'stock', reads: (id, { identity: { orgId }, start }) => void start({ queryKey: ['stock-document', orgId, id], queryFn: () => repositories.stock.documents.get(id) }) },
  '/stock/transfers/': { feature: 'stock', reads: (id, { identity: { orgId }, start }) => void start({ queryKey: ['stock-transfer', orgId, id], queryFn: () => import('@/src/lib/repositories/stockTransfers').then(({ stockTransfersRepository }) => stockTransfersRepository.get(id)) }) },
  '/companies/': {
    feature: 'crm',
    // The company's projects and purchases carry prices, so the page starts those itself.
    reads: (id, { identity: { orgId }, start, may }) => {
      if (!may('view', 'company')) return;
      void start({ queryKey: ['company', orgId, id], queryFn: () => repositories.company.get(id) });
      void start({ queryKey: ['contacts', 'by-company', orgId, id], queryFn: () => repositories.contact.listByCompany(id) });
    },
  },
  '/contacts/': {
    feature: 'crm',
    reads: (id, { identity: { orgId }, start, may }) => {
      if (!may('view', 'contact')) return;
      void start({ queryKey: ['contact', orgId, id], queryFn: () => repositories.contact.get(id) });
      void start(firstPage(['contact-meetings', orgId, id], () => repositories.meeting.listForContact(id, 0), 0));
    },
  },
  '/views/': {
    feature: 'user_views',
    reads: (id, { identity: { orgId }, start }) => {
      void start({ queryKey: ['user_view', orgId, id], queryFn: () => repositories.userView.get(id) });
    },
  },
  '/expenses/': {
    reads: (id, { identity: { orgId }, start }) => {
      void start({ queryKey: ['expense-claim', orgId, id], queryFn: () => repositories.expenseClaim.get(id) });
      void start({ queryKey: ['expense-claim-lines', orgId, id], queryFn: () => repositories.expenseClaim.lines(id) });
    },
  },
  '/imprest/': {
    feature: 'imprest',
    reads: (id, { identity: { orgId }, start, may }) => {
      if (!may('view', 'imprestFloat')) return;
      const imprest = repositories.imprest;
      void start({ queryKey: ['imprest-float', orgId, id], queryFn: () => imprest.getFloat(id) });
      void start({ queryKey: ['imprest-float-changes', orgId, id], queryFn: () => imprest.listFloatChanges(id) });
      void start({ queryKey: ['imprest-plans', orgId, id], queryFn: () => imprest.listPlans(id) });
      void start({ queryKey: ['imprest-position', orgId, id], queryFn: () => imprest.getPosition(id) });
      void start({ queryKey: ['imprest-replenishments', orgId, id], queryFn: () => imprest.listReplenishments(id) });
      void start({ queryKey: ['imprest-counts', orgId, id], queryFn: () => imprest.listCounts(id) });
      void start({ queryKey: ['imprest-float-claims', orgId, id], queryFn: () => imprest.listFloatClaims(id) });
      void start({ queryKey: ['imprest-posting-states', orgId, id], queryFn: () => imprest.listPostingStates(id) });
    },
  },
};

function recordPage(path: string): Page | undefined {
  const base = Object.keys(RECORDS).find((start) => path.startsWith(start));
  if (!base) return undefined;
  let id: string;
  try { id = decodeURIComponent(path.slice(base.length).split('/')[0]); } catch { return undefined; }
  return { feature: RECORDS[base].feature, reads: (context) => RECORDS[base].reads(id, context) };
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

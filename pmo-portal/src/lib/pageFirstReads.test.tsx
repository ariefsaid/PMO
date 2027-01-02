import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const r = vi.hoisted(() => ({
  purchase: vi.fn(), invoice: vi.fn(), payment: vi.fn(), quantityChange: vi.fn(), certificate: vi.fn(), meeting: vi.fn(), incident: vi.fn(), siteReport: vi.fn(), oneTask: vi.fn(), request: vi.fn(), stockDocument: vi.fn(), transfer: vi.fn(),
  users: vi.fn(), admins: vi.fn(), profiles: vi.fn(), switchRead: vi.fn(), waiting: vi.fn(), page: vi.fn(), count: vi.fn(), headers: vi.fn(), picker: vi.fn(),
  crews: vi.fn(), target: vi.fn(), requests: vi.fn(), items: vi.fn(), tags: vi.fn(), warehouses: vi.fn(), ledger: vi.fn(), documents: vi.fn(), assets: vi.fn(), asset: vi.fn(),
  projects: vi.fn(), health: vi.fn(), delivery: vi.fn(), money: vi.fn(), wip: vi.fn(),
  totals: vi.fn(), usage: vi.fn(), costing: vi.fn(), allocations: vi.fn(), papers: vi.fn(), company: vi.fn(), companyNames: vi.fn(), contact: vi.fn(), companyContacts: vi.fn(), contactMeetings: vi.fn(), contactActivities: vi.fn(), companyActivities: vi.fn(),
  calendar: vi.fn(), phases: vi.fn(), expense: vi.fn(), expenseLines: vi.fn(), float: vi.fn(), floatPart: vi.fn(), pack: vi.fn(), terms: vi.fn(), view: vi.fn(), closingSettings: vi.fn(), closing: vi.fn(), register: vi.fn(),
  purchases: vi.fn(), erpPurchases: vi.fn(), invoices: vi.fn(), payments: vi.fn(), pipeline: vi.fn(), expiring: vi.fn(), bindings: vi.fn(), connectionHealth: vi.fn(), accountingSetup: vi.fn(), consumption: vi.fn(), taxDefault: vi.fn(), channelsOn: vi.fn(), channels: vi.fn(),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-1', org_id: 'org-1', role: 'Admin', built_in_role: null } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  profile: { listUsersPage: r.users, countActiveAdminsByOrg: r.admins, listOrgProfiles: r.profiles },
  project: { listPickerOptions: r.picker, list: r.projects, getWithRefs: vi.fn().mockResolvedValue(null) },
  stock: { master: { listItems: r.items, listItemTagNames: r.tags, listWarehouses: r.warehouses }, reports: { ledgerPage: r.ledger }, documents: { list: r.documents, get: r.stockDocument, count: vi.fn() }, consumption: { report: r.consumption } },
  procurement: { list: r.purchases, get: r.purchase }, quantityChange: { get: r.quantityChange }, subcontractCertificates: { view: r.certificate }, incident: { get: r.incident }, dailySiteReport: { get: r.siteReport }, erpPurchases: { list: r.erpPurchases }, revenue: { getInvoice: r.invoice, getPayment: r.payment, listInvoices: r.invoices, listPayments: r.payments }, dashboard: { salesPipeline: r.pipeline }, integrations: { listBindings: r.bindings, getIntegrationHealth: r.connectionHealth, getErpSetup: r.accountingSetup },
  equipment: { listAssets: r.assets, getAsset: r.asset, countAssets: vi.fn(), listUsageTotals: r.totals, listUsage: r.usage, listCosting: r.costing, listAllocations: r.allocations },
  equipmentAvailability: { listRentalTerms: r.terms }, userView: { get: r.view }, issueClosingReport: { getSettings: r.closingSettings, getReport: r.closing }, document: { listRegisterPage: r.register },
  documentExpiry: { listForSubject: r.papers, listExpiring: r.expiring }, company: { get: r.company, listOptions: r.companyNames }, contact: { get: r.contact, listByCompany: r.companyContacts, listActivitiesPage: r.contactActivities, listActivitiesForCompanyPage: r.companyActivities }, meeting: { get: r.meeting, listForContact: r.contactMeetings },
  expenseClaim: { get: r.expense, lines: r.expenseLines }, reports: { managementPack: r.pack },
  imprest: { getFloat: r.float, listFloatChanges: r.floatPart, listPlans: r.floatPart, getPosition: r.floatPart, listReplenishments: r.floatPart, listCounts: r.floatPart, listFloatClaims: r.floatPart, listPostingStates: r.floatPart },
  orgSettings: { getTaxDefault: r.taxDefault },
  milestone: { deliverySummaryForProjects: r.delivery, listCalendarPhases: r.phases }, task: { get: r.oneTask, listCalendar: r.calendar },
  projectMoney: { collection: r.money }, workInHand: { get: r.wip },
} }));
vi.mock('@/src/lib/repositories/materialRequests', () => ({ materialRequestRepository: { get: r.request, waitingForMe: r.waiting, page: r.page, count: r.count, headers: r.headers } }));
vi.mock('@/src/lib/repositories/crews', () => ({ crewRepository: { list: r.crews }, attendanceRateRepository: { target: r.target }, attendanceRepository: {} }));
vi.mock('@/src/lib/repositories/phoneCheckIn', () => ({ phoneCheckInRepository: { requests: r.requests } }));
vi.mock('@/src/lib/repositories/stockTransfers', () => ({ stockTransfersRepository: { get: r.transfer } }));
vi.mock('@/src/lib/repositories/paymentChannels', () => ({ paymentChannelRepository: { enabled: r.channelsOn, list: r.channels } }));
vi.mock('@/src/lib/repositories/orgSwitches', () => ({ orgSwitchRepository: { read: r.switchRead } }));
vi.mock('@/src/lib/repositories/projectMoney', () => ({ listProjectHealth: r.health }));
vi.mock('@/src/lib/repositories/projects', () => ({ sessionProjectReads: { list: () => r.projects() } }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: {}, createSessionReadClient: () => ({}) }));

import { prefetchPrimaryRoute } from './earlyPrimaryRead';
import { defaultMonthRange, monthRangeDates } from './stockFormat';
import { setHidePricesActive, setPricesHidden } from './priceReadPath';
import { useProcurements } from '@/src/hooks/useProcurements';
import { useErpPurchases } from '@/src/hooks/useErpPurchases';
import { useIncomingPayments, useSalesInvoices } from '@/src/hooks/useRevenue';
import { useSalesPipeline } from '@/src/hooks/useDashboard';
import { useIntegrations } from '@/src/hooks/useIntegrations';
import { useOrgTaxDefaultQuery } from '@/src/hooks/useOrgTaxDefault';
import { useIntegrationsHealth } from '@/src/components/integrations/useIntegrationsHealth';
import { useActiveAdminCounts, useUsersPage } from '@/src/hooks/useUsers';
import { useMaterialRequestHeaders, useMaterialRequestPages, useWaitingForMe } from '@/src/hooks/useMaterialRequests';
import { useProjectPickerOptions, useProjects } from '@/src/hooks/useProjects';
import { useCalendarPhases, useCalendarTasks } from '@/src/hooks/useWorkCalendar';
import { loadWindowFor, localeWeekStart } from '@/src/lib/calendar/workCalendar';
import { getDateFnsLocale } from '@/src/lib/locale/dateFnsLocale';
import { orgDayDate } from '@/src/hooks/useOrgToday';
import { useCrews } from '@/src/hooks/useCrews';
import { useAttendanceTarget } from '@/src/hooks/useAttendanceRate';
import { useCheckInRequests } from '@/src/hooks/usePhoneCheckIn';
import { useAssignableProfiles } from '@/src/hooks/useTasks';
import { useProjectConsumption, useStockDocuments, useStockLedger, useStockWarehouses } from '@/src/hooks/useStock';
import { useEquipmentAllocations, useEquipmentAsset, useEquipmentAssetPages, useEquipmentCosting, useEquipmentUsageTotals } from '@/src/hooks/useEquipment';
import { useRentalTermHistory } from '@/src/hooks/useEquipmentAvailability';
import { useUserView } from '@/src/hooks/useUserViews';
import { useIssueClosingReport, useIssueClosingReportSettings } from '@/src/hooks/useIssueClosingReport';
import { addDays } from '@/src/lib/reports/months';
import { useExpiringDocuments, useSubjectDocuments } from '@/src/hooks/useDocumentExpiry';
import { useCompany } from '@/src/hooks/useCompanies';
import { useCompanyActivities, useContact, useContactActivities, useContactMeetings, useContactsByCompany } from '@/src/hooks/useContacts';
import { useExpenseClaim, useExpenseClaimLines } from '@/src/hooks/useExpenseClaims';
import { useImprestCounts, useImprestFloat, useImprestFloatChanges, useImprestFloatClaims, useImprestPlans, useImprestPosition, useImprestPostingStates, useImprestReplenishments } from '@/src/hooks/useImprest';
import { useManagementPack } from '@/src/hooks/useManagementPack';
import { orgDayNow } from '@/src/hooks/useOrgToday';
import { monthStart } from '@/pages/equipment/equipmentWeek';
import { useProjectsDeliverySummary } from '@/src/hooks/useProjectsDelivery';
import { useProjectsMoneyCollection } from '@/src/hooks/useProjectsMoneyCollection';
import { useStoredOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useWorkInHand } from '@/src/hooks/useWorkInHand';
import { orgSwitchKey } from './routeQueries/useOrgSwitch';

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: 'user-1' }))}.x`;
const identity = { userId: 'user-1', orgId: 'org-1', role: 'Admin' as const, profileRole: 'Admin' as const, builtInRoleKey: null, token, invitePending: false, isCurrent: () => true };
const fresh = (stock = true) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45_000 } } });
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { stock, crm: true, procurement: true, revenue: true, sales_pipeline: true, incidents: true }, states: {} });
  return client;
};
/** Opens the address, waits for the early reads, then mounts the page's own hooks. Returns the keys only the hooks asked for. */
async function lateKeys(path: string, count: number, hooks: () => void, client = fresh()) {
  const mine = () => client.getQueryCache().getAll().filter((q) => q.queryKey[0] !== 'orgFeatures');
  prefetchPrimaryRoute(client, path, identity);
  await waitFor(() => { expect(mine()).toHaveLength(count); expect(mine().every((q) => q.state.status === 'success')).toBe(true); });
  const early = new Set(mine().map((q) => q.queryHash));
  const calls = Object.values(r).reduce((n, fn) => n + fn.mock.calls.length, 0);
  const view = renderHook(hooks, { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await waitFor(() => expect(client.isFetching()).toBe(0));
  view.unmount();
  expect(Object.values(r).reduce((n, fn) => n + fn.mock.calls.length, 0)).toBe(calls);
  // A hook may name a read it keeps off (the count of a list that fits on one page), so only fetched keys count.
  return mine().filter((q) => !early.has(q.queryHash) && q.state.dataUpdateCount > 0).map((q) => q.queryKey);
}

beforeEach(() => {
  setHidePricesActive(false); setPricesHidden(false);
  for (const fn of Object.values(r)) fn.mockReset();
  for (const one of [r.purchase, r.invoice, r.payment, r.quantityChange, r.certificate, r.meeting, r.incident, r.siteReport, r.oneTask, r.request, r.stockDocument, r.transfer]) one.mockResolvedValue({ id: 'x' });
  r.users.mockResolvedValue({ rows: [], total: 0 }); r.admins.mockResolvedValue({ 'org-1': 1 }); r.switchRead.mockResolvedValue(false);
  r.waiting.mockResolvedValue([]); r.page.mockResolvedValue([]); r.count.mockResolvedValue(0); r.headers.mockResolvedValue([]); r.picker.mockResolvedValue([]);
  r.crews.mockResolvedValue([]); r.target.mockResolvedValue(null); r.requests.mockResolvedValue([]); r.profiles.mockResolvedValue([]);
  r.items.mockResolvedValue([]); r.warehouses.mockResolvedValue([]); r.ledger.mockResolvedValue({ rows: [], nextBeforeSeq: null }); r.documents.mockResolvedValue([]);
  r.assets.mockResolvedValue({ rows: [], truncated: false }); r.asset.mockResolvedValue({ id: 'm1' }); r.health.mockResolvedValue({}); r.delivery.mockResolvedValue({}); r.money.mockResolvedValue({}); r.wip.mockResolvedValue({ rows: [], asOf: '2026-12-24' });
  for (const list of [r.totals, r.usage, r.allocations, r.contactMeetings]) list.mockResolvedValue({ rows: [], truncated: false, hasMore: false });
  for (const list of [r.contactActivities, r.companyActivities]) list.mockResolvedValue({ rows: [], nextCursor: null });
  for (const list of [r.calendar, r.phases, r.costing, r.papers, r.companyNames, r.companyContacts, r.expenseLines, r.floatPart]) list.mockResolvedValue([]);
  for (const one of [r.company, r.contact, r.expense, r.float]) one.mockResolvedValue({ id: 'x' });
  for (const list of [r.purchases, r.erpPurchases, r.invoices, r.payments, r.expiring, r.bindings, r.consumption]) list.mockResolvedValue([]);
  r.pipeline.mockResolvedValue({ stages: [], projects: [] });
  r.pack.mockResolvedValue({}); r.terms.mockResolvedValue([]); r.view.mockResolvedValue({ id: 'v1' }); r.closing.mockResolvedValue([]); r.closingSettings.mockResolvedValue({ enabled: true }); r.register.mockResolvedValue({ rows: [] });
});

it('users: the page finds its people, admin count and role switch already read', async () => {
  const client = fresh();
  expect(await lateKeys('/administration/users', 3, () => { useUsersPage({ page: 1, pageSize: 50, search: '' }); useActiveAdminCounts(['org-1']); }, client)).toEqual([]);
  expect(client.getQueryState(orgSwitchKey('org-1', 'builtInRoles'))?.status).toBe('success');
});

it('users: a role that may not see the directory starts nothing', async () => {
  prefetchPrimaryRoute(fresh(), '/administration/users', { ...identity, role: 'Engineer', profileRole: 'Engineer' });
  await new Promise((done) => setTimeout(done, 50));
  expect(r.users).not.toHaveBeenCalled();
});

it('material requests: with nothing waiting, the whole list and its count start', async () => {
  expect(await lateKeys('/material-requests', 4, () => { useWaitingForMe(); useMaterialRequestPages({}, 1); useProjectPickerOptions(); })).toEqual([]);
  expect(r.headers).not.toHaveBeenCalled();
});

it('material requests: with steps waiting, their headers start and the whole list does not', async () => {
  r.waiting.mockResolvedValue([{ requestId: 'b' }, { requestId: 'a' }, { requestId: 'b' }]);
  expect(await lateKeys('/material-requests', 3, () => { useWaitingForMe(); useMaterialRequestHeaders(['b', 'a']); useProjectPickerOptions(); })).toEqual([]);
  expect(r.page).not.toHaveBeenCalled();
});

it('crews: the page finds the crews, requests, people and target already read', async () => {
  expect(await lateKeys('/crews', 5, () => { useCrews(); useCheckInRequests(); useAssignableProfiles(); useAttendanceTarget(); useStoredOrgSwitch('crewLoans'); })).toEqual([]);
});

it('stock ledger: the page finds its movements and locations already read, and the catalogue is not read for a closed filter (#3757)', async () => {
  expect(await lateKeys('/stock/ledger', 2, () => { useStockWarehouses(true); useStockLedger({}); })).toEqual([]);
  expect(r.ledger).toHaveBeenCalledTimes(1);
  expect(r.items).not.toHaveBeenCalled();
});

it('stock documents: the page finds its first page and locations already read', async () => {
  expect(await lateKeys('/stock/documents', 3, () => { useStockWarehouses(false); useStockDocuments({}); useStoredOrgSwitch('stockWoTransfers'); })).toEqual([]);
});

it('equipment: the page finds its machines already read', async () => {
  expect(await lateKeys('/equipment', 1, () => { useEquipmentAssetPages({ withTotal: true }); })).toEqual([]);
});

it('a filtered address or a feature that is off starts nothing', async () => {
  prefetchPrimaryRoute(fresh(), '/stock/ledger?item=x', identity);
  prefetchPrimaryRoute(fresh(false), '/stock/ledger', identity);
  prefetchPrimaryRoute(fresh(), '/material-requests?status=draft', identity);
  await new Promise((done) => setTimeout(done, 50));
  expect(r.ledger).not.toHaveBeenCalled();
  expect(r.waiting).not.toHaveBeenCalled();
});

it('projects: the first page is known from the list and the flags, worst first, and the rows find their figures', async () => {
  const rows = Array.from({ length: 52 }, (_, i) => ({ id: `p${String(i).padStart(2, '0')}`, currency: 'IDR', status: 'Ongoing Project', end_date: null }));
  r.projects.mockResolvedValue(rows);
  r.health.mockResolvedValue({ p51: { currency: 'IDR', budgetCurrency: 'IDR', atRisk: true, overBudget: false } });
  r.delivery.mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, {}])));
  r.money.mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, {}])));
  const first = ['p51', ...rows.slice(0, 49).map((row) => row.id)];
  const client = fresh();
  prefetchPrimaryRoute(client, '/projects', identity);
  await waitFor(() => { expect(r.money).toHaveBeenCalledTimes(1); expect(r.delivery).toHaveBeenCalledTimes(1); expect(client.isFetching()).toBe(0); });
  expect(r.money.mock.calls[0][0]).toEqual([...first].sort());
  renderHook(() => { useProjectsDeliverySummary(first); useProjectsMoneyCollection(first); useWorkInHand(); }, { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  expect(client.isFetching()).toBe(0);
});

it('projects: a role without the money figures reads only the schedule', async () => {
  r.projects.mockResolvedValue([{ id: 'p1', currency: 'IDR', status: 'Ongoing Project', end_date: null }]);
  prefetchPrimaryRoute(fresh(), '/projects', { ...identity, role: 'Finance', profileRole: 'Finance' });
  await waitFor(() => expect(r.delivery).toHaveBeenCalledTimes(1));
  const { can } = await import('@/src/auth/policy');
  expect(r.money.mock.calls.length > 0).toBe(can('edit', 'budgetLine', { realRole: 'Finance' }));
});

it('projects: an Engineer opens on their own projects, so no row figures start', async () => {
  r.projects.mockResolvedValue([{ id: 'p1', currency: 'IDR', status: 'Ongoing Project', end_date: null }]);
  prefetchPrimaryRoute(fresh(), '/projects', { ...identity, role: 'Engineer', profileRole: 'Engineer' });
  await waitFor(() => expect(r.health).toHaveBeenCalledTimes(1));
  await new Promise((done) => setTimeout(done, 50));
  expect(r.delivery).not.toHaveBeenCalled();
});

it('a machine: the page finds the machine, its usage, costs and documents already read', async () => {
  const range = { from: monthStart(orgDayNow(), -11), to: orgDayNow() };
  expect(await lateKeys('/equipment/assets/m1', 7, () => {
    useEquipmentAsset('m1'); useProjectPickerOptions(); useEquipmentUsageTotals({ assetId: 'm1', ...range });
    useEquipmentCosting(false, 'm1'); useEquipmentAllocations({ assetId: 'm1', ...range }); useSubjectDocuments('equipment', 'm1'); useRentalTermHistory('m1', true);
  })).toEqual([]);
});

it('a machine: the page starts the one machine and its costing by id, not the register or the whole costing', async () => {
  prefetchPrimaryRoute(fresh(), '/equipment/assets/m1', identity);
  await waitFor(() => expect(r.asset).toHaveBeenCalledWith('m1'));
  await waitFor(() => expect(r.costing).toHaveBeenCalledWith(false, 'm1'));
  // The usage records fill a closed breakdown: the page reads them when it opens.
  expect(r.usage).not.toHaveBeenCalled();
  expect(r.assets).not.toHaveBeenCalled();
});

it('a machine: a role that may not see costs starts no cost read', async () => {
  prefetchPrimaryRoute(fresh(), '/equipment/assets/m1', { ...identity, role: 'Engineer', profileRole: 'Engineer' });
  await waitFor(() => expect(r.totals).toHaveBeenCalledTimes(1));
  expect(r.costing).not.toHaveBeenCalled();
  expect(r.allocations).not.toHaveBeenCalled();
  expect(r.terms).not.toHaveBeenCalled();
});

it('a machine: the rental terms do not start for a person who views as another role, because the page hides them', async () => {
  prefetchPrimaryRoute(fresh(), '/equipment/assets/m1', { ...identity, role: 'Engineer', profileRole: 'Admin' });
  await waitFor(() => expect(r.totals).toHaveBeenCalledTimes(1));
  expect(r.terms).not.toHaveBeenCalled();
});

it('a saved view: the page finds its view already read', async () => {
  expect(await lateKeys('/views/v1', 1, () => { useUserView('v1'); })).toEqual([]);
});

it('issue closing time: the page finds its settings and its first report already read', async () => {
  const client = fresh();
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { incidents: true }, states: {} });
  const to = orgDayNow();
  expect(await lateKeys('/incidents/closing-time', 2, () => { useIssueClosingReportSettings(); useIssueClosingReport({ dateFrom: addDays(to, -30), dateTo: to, groupingMode: 'type' }); }, client)).toEqual([]);
});

it('issue closing time: a report the organisation has off is not read', async () => {
  r.closingSettings.mockResolvedValue({ enabled: false });
  const client = fresh();
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { incidents: true }, states: {} });
  prefetchPrimaryRoute(client, '/incidents/closing-time', identity);
  await waitFor(() => expect(client.getQueryState(['issue-closing-report-settings'])?.status).toBe('success'));
  await new Promise((done) => setTimeout(done, 20));
  expect(r.closing).not.toHaveBeenCalled();
});

it('project documents: the register starts with the options the tab opens with, and not for a filtered address', async () => {
  const client = fresh();
  prefetchPrimaryRoute(client, '/projects/p1/documents?page=2', identity);
  prefetchPrimaryRoute(client, '/projects/p1/documents', identity);
  await waitFor(() => expect(r.register).toHaveBeenCalledTimes(1));
  expect(r.register.mock.calls[0][1]).toMatchObject({ page: 1, pageSize: 50, sortKey: 'title', drawerId: null });
});

it('a company: the page finds the company and its contacts already read, on every tab, and the activity on the overview', async () => {
  for (const path of ['/companies/c1', '/companies/c1/overview']) expect(await lateKeys(path, 3, () => { useCompany('c1'); useContactsByCompany('c1'); useCompanyActivities('c1'); })).toEqual([]);
  expect(await lateKeys('/companies/c2/contacts', 2, () => { useCompany('c2'); useContactsByCompany('c2'); })).toEqual([]);
  expect(r.companyActivities.mock.calls.some(([id]) => id === 'c2')).toBe(false);
});

it('a company: the activity starts while the company is still loading (#3019)', async () => {
  r.company.mockReturnValue(new Promise(() => undefined));
  prefetchPrimaryRoute(fresh(), '/companies/c1', identity);
  await waitFor(() => expect(r.companyActivities).toHaveBeenCalledWith('c1', null));
  expect(r.company).toHaveBeenCalledTimes(1);
});

it('a contact: the page finds the contact, its meetings and its activity already read', async () => {
  expect(await lateKeys('/contacts/k1', 3, () => { useContact('k1'); useContactMeetings('k1'); useContactActivities('k1'); })).toEqual([]);
});

it('a contact: the activity starts while the contact is still loading (#3019)', async () => {
  r.contact.mockReturnValue(new Promise(() => undefined));
  prefetchPrimaryRoute(fresh(), '/contacts/k1', identity);
  await waitFor(() => expect(r.contactActivities).toHaveBeenCalledWith('k1', null));
  expect(r.contact).toHaveBeenCalledTimes(1);
});

it('an expense: the page finds the record and its lines already read', async () => {
  expect(await lateKeys('/expenses/e1', 2, () => { useExpenseClaim('e1'); useExpenseClaimLines('e1'); })).toEqual([]);
});

it('a site cash float: the page finds the float and its sections already read', async () => {
  expect(await lateKeys('/imprest/f1', 8, () => {
    useImprestFloat('f1'); useImprestFloatChanges('f1'); useImprestPlans('f1'); useImprestPosition('f1'); useImprestReplenishments('f1'); useImprestCounts('f1');
    useImprestFloatClaims('f1'); useImprestPostingStates('f1');
  })).toEqual([]);
});

it('the finance reports: the page finds its default window already read', async () => {
  expect(await lateKeys('/finance/reports', 1, () => { useManagementPack({ from: undefined, to: undefined }); })).toEqual([]);
});

it.each([
  ['/procurement/p1', 'purchase', ['procurement', 'org-1', 'p1', 'user-1', 'Admin']],
  ['/procurement/p1/documents', 'purchase', ['procurement', 'org-1', 'p1', 'user-1', 'Admin']],
  ['/sales-invoices/i1', 'invoice', ['salesInvoice', 'org-1', 'i1']],
  ['/incoming-payments/r1', 'payment', ['incomingPayment', 'org-1', 'r1']],
  ['/quantity-changes/q1', 'quantityChange', ['quantity-changes', 'org-1', 'detail', 'q1']],
  ['/subcontract-certificates/s1', 'certificate', ['subcontract-certificates', 'org-1', 'view', 's1']],
  ['/meetings/m1/tasks', 'meeting', ['meeting', 'org-1', 'm1']],
  ['/incidents/n1', 'incident', ['incident', 'org-1', 'n1']],
  ['/site-reports/d1', 'siteReport', ['daily-site-reports', 'org-1', 'detail', 'd1']],
  ['/tasks/t1', 'oneTask', ['tasks', 'org-1', 'one', 't1']],
  ['/material-requests/a1', 'request', ['material-requests', 'org-1', 'one', 'a1']],
  ['/stock/documents/g1', 'stockDocument', ['stock-document', 'org-1', 'g1']],
  ['/stock/transfers/f1', 'transfer', ['stock-transfer', 'org-1', 'f1']],
] as const)('%s: the record starts to load before the page does (#3757)', async (path, read, key) => {
  const client = fresh();
  prefetchPrimaryRoute(client, path, identity);
  await waitFor(() => expect(client.getQueryState(key)?.status).toBe('success'));
  expect(r[read]).toHaveBeenCalledTimes(1);
});

it('a form or report beside the records starts no record read', async () => {
  for (const path of ['/procurement/new', '/meetings/new', '/incidents/closing-time', '/site-reports/crews', '/material-requests/new', '/material-requests/settings', '/stock/transfers/new']) prefetchPrimaryRoute(fresh(), path, identity);
  await new Promise((done) => setTimeout(done, 50));
  for (const read of [r.purchase, r.meeting, r.incident, r.siteReport, r.request, r.transfer]) expect(read).not.toHaveBeenCalled();
});

it('a money record waits for the price answer', async () => {
  setHidePricesActive(null);
  for (const path of ['/procurement/p1', '/sales-invoices/i1', '/incoming-payments/r1', '/quantity-changes/q1', '/subcontract-certificates/s1']) prefetchPrimaryRoute(fresh(), path, identity);
  await new Promise((done) => setTimeout(done, 50));
  for (const read of [r.purchase, r.invoice, r.payment, r.quantityChange, r.certificate]) expect(read).not.toHaveBeenCalled();
});

it('a record page starts nothing for a role without it, for a feature that is off, or for a create form', async () => {
  const engineer = { ...identity, role: 'Engineer' as const, profileRole: 'Engineer' as const };
  for (const path of ['/companies/c1', '/contacts/k1', '/imprest/f1', '/finance/reports']) prefetchPrimaryRoute(fresh(), path, engineer);
  const off = fresh();
  off.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { crm: false, imprest: false, management_pack: false }, states: {} });
  for (const path of ['/companies/c1', '/contacts/k1', '/imprest/f1', '/finance/reports']) prefetchPrimaryRoute(off, path, identity);
  prefetchPrimaryRoute(fresh(), '/expenses/new', identity);
  await new Promise((done) => setTimeout(done, 50));
  for (const read of [r.company, r.companyActivities, r.contact, r.contactActivities, r.float, r.pack, r.expense]) expect(read).not.toHaveBeenCalled();
});

it.each([
  ['/calendar', undefined],
  ['/calendar?date=2027-02-15&view=week&scope=mine&project=p1', new Date(2027, 1, 15)],
  ['/calendar?date=2027-02-31', undefined],
])('the calendar at %s: the page finds its tasks, projects and phases already read', async (path, day) => {
  r.picker.mockResolvedValue([{ id: 'p1' }, { id: 'p2' }]);
  const range = loadWindowFor(day ?? orgDayDate(), localeWeekStart(getDateFnsLocale()));
  expect(await lateKeys(path, 3, () => { useCalendarTasks(range); useProjectPickerOptions(); useCalendarPhases(range); })).toEqual([]);
  expect(r.phases).toHaveBeenCalledExactlyOnceWith(range);
});

it('the calendar: the phase read starts while the project list is still on its way (#2995)', async () => {
  r.picker.mockReturnValue(new Promise(() => {}));
  prefetchPrimaryRoute(fresh(), '/calendar', identity);
  await waitFor(() => expect(r.phases).toHaveBeenCalledTimes(1));
});

it('payables: the page finds the purchases that wait for payment and the accounting purchases already read', async () => {
  expect(await lateKeys('/finance/payables', 2, () => { useProcurements({ lean: true, payable: true }); useErpPurchases(); })).toEqual([]);
});

it('receivables: the payments view finds the invoices and payments already read', async () => {
  expect(await lateKeys('/finance/receivables/payments', 2, () => { useSalesInvoices(); useIncomingPayments(); })).toEqual([]);
});

it.each(['/finance/receivables', '/finance/receivables/invoices'])('receivables: %s also finds the names its invoice rows show', async (path) => {
  r.projects.mockResolvedValue([]);
  expect(await lateKeys(path, 4, () => { useSalesInvoices(); useIncomingPayments(); useProjects(); useAssignableProfiles(); })).toEqual([]);
});

it('sales: the page finds the pipeline already read', async () => {
  expect(await lateKeys('/sales', 1, () => { useSalesPipeline(); })).toEqual([]);
});

it.each(['/projects/work-in-hand', '/finance/work-in-hand'])('work in hand: %s finds its figures already read', async (path) => {
  expect(await lateKeys(path, 1, () => { useWorkInHand(); })).toEqual([]);
});

it.each(['/expiring-documents', '/equipment/expiring'])('expiring documents: %s finds its list already read', async (path) => {
  expect(await lateKeys(path, 1, () => { useExpiringDocuments(); })).toEqual([]);
});

it('integrations: the page finds the connections, and the checks of the ones that are on, already read', async () => {
  r.bindings.mockResolvedValue([{ external_tier: 'erpnext', status: 'active' }, { external_tier: 'clickup', status: 'disconnected' }]);
  r.connectionHealth.mockResolvedValue({}); r.accountingSetup.mockResolvedValue({});
  const client = fresh();
  expect(await lateKeys('/administration/integrations', 3, () => { const page = useIntegrations({ loadCompanies: false }); useIntegrationsHealth('org-1', ['erpnext'], page.getHealth); }, client)).toEqual([]);
  expect(r.connectionHealth).toHaveBeenCalledExactlyOnceWith('org-1', 'erpnext');
  expect(client.getQueryState(['integrations', 'setup', 'org-1'])?.status).toBe('success');
});

it.each([
  ['/administration/integrations', ['integrations', 'bindings', 'org-1']],
  ['/administration/accounting', ['org-tax-default', 'org-1']],
])('%s: the first read starts with the route, before the page draws (#3392)', async (path, key) => {
  r.taxDefault.mockResolvedValue('exclusive');
  const client = fresh();
  prefetchPrimaryRoute(client, path, identity);
  await waitFor(() => expect(client.getQueryState(key)).toBeDefined());
});

it('integrations: with no connection on, no check starts', async () => {
  expect(await lateKeys('/administration/integrations', 1, () => { useIntegrations({ loadCompanies: false }); })).toEqual([]);
  expect(r.connectionHealth).not.toHaveBeenCalled();
  expect(r.accountingSetup).not.toHaveBeenCalled();
});

it('accounting setup: the page finds its tax default already read, and the payment channels only where their part is open (#3392)', async () => {
  r.taxDefault.mockResolvedValue('exclusive'); r.channelsOn.mockResolvedValue(true); r.channels.mockResolvedValue([]);
  expect(await lateKeys('/administration/accounting', 1, () => { useOrgTaxDefaultQuery(); })).toEqual([]);
  expect(r.channels).not.toHaveBeenCalled();
  const client = fresh();
  expect(await lateKeys('/administration/accounting#payment-channels-heading', 3, () => { useOrgTaxDefaultQuery(); }, client)).toEqual([]);
  expect(client.getQueryData(['payment-channels', 'enabled', 'org-1'])).toBe(true);
  expect(client.getQueryData(['payment-channels', 'list', 'org-1'])).toEqual([]);
});

it('accounting setup: payment channels do not start where the purchasing extras are off', async () => {
  r.taxDefault.mockResolvedValue('exclusive');
  const client = fresh();
  client.setQueryData(orgSwitchKey('org-1', 'modulePurchasingExtras'), false);
  prefetchPrimaryRoute(client, '/administration/accounting#payment-channels-heading', identity);
  await waitFor(() => expect(r.taxDefault).toHaveBeenCalled());
  expect(r.channelsOn).not.toHaveBeenCalled(); expect(r.channels).not.toHaveBeenCalled();
});

it('accounting setup: a role that may not open it starts nothing', async () => {
  for (const role of ['Finance', 'Engineer', 'Project Manager'] as const) prefetchPrimaryRoute(fresh(), '/administration/accounting#payment-channels-heading', { ...identity, role, profileRole: role });
  await new Promise((done) => setTimeout(done, 50));
  for (const read of [r.taxDefault, r.channelsOn, r.channels]) expect(read).not.toHaveBeenCalled();
});

it('the money pages start nothing for a role without them, for a feature that is off, or before the price answer is known', async () => {
  const pages = ['/finance/payables', '/finance/receivables', '/sales', '/finance/work-in-hand', '/administration/integrations'];
  const reads = [r.purchases, r.erpPurchases, r.invoices, r.payments, r.pipeline, r.wip, r.bindings];
  for (const path of pages) prefetchPrimaryRoute(fresh(), path, { ...identity, role: 'Engineer', profileRole: 'Engineer' });
  const off = fresh();
  off.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { procurement: false, revenue: false, sales_pipeline: false }, states: {} });
  for (const path of pages.slice(0, 4)) prefetchPrimaryRoute(off, path, identity);
  setHidePricesActive(null);
  for (const path of pages.slice(0, 4)) prefetchPrimaryRoute(fresh(), path, identity);
  await new Promise((done) => setTimeout(done, 60));
  for (const read of reads) expect(read).not.toHaveBeenCalled();
});

it('project materials: the tab finds the last months already read, and nothing starts where stock is off', async () => {
  const { fromMonth, toMonth } = defaultMonthRange(orgDayNow());
  const { from, to } = monthRangeDates(fromMonth, toMonth);
  const client = fresh();
  prefetchPrimaryRoute(client, '/projects/p1/materials', identity);
  await waitFor(() => expect(client.getQueryState(['stock-consumption', 'org-1', 'p1', from, to])?.status).toBe('success'));
  renderHook(() => useProjectConsumption('p1', from, to), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  await waitFor(() => expect(client.isFetching()).toBe(0));
  prefetchPrimaryRoute(fresh(false), '/projects/p1/materials', identity);
  await new Promise((done) => setTimeout(done, 40));
  expect(r.consumption).toHaveBeenCalledTimes(1);
});

it('a Billing Officer may not open Payables or Receivables, so neither starts a read', async () => {
  for (const path of ['/finance/payables', '/finance/receivables']) prefetchPrimaryRoute(fresh(), path, { ...identity, role: 'Finance', profileRole: 'Finance', builtInRoleKey: 'billing_officer' });
  await new Promise((done) => setTimeout(done, 60));
  for (const read of [r.purchases, r.erpPurchases, r.invoices, r.payments]) expect(read).not.toHaveBeenCalled();
  // The same person without that built-in role may, so the test would see a read.
  prefetchPrimaryRoute(fresh(), '/finance/receivables', { ...identity, role: 'Finance', profileRole: 'Finance' });
  await waitFor(() => expect(r.invoices).toHaveBeenCalledTimes(1));
});

it('a Project Manager opens Work in hand for their own projects, so its read starts', async () => {
  prefetchPrimaryRoute(fresh(), '/finance/work-in-hand', { ...identity, role: 'Project Manager', profileRole: 'Project Manager' });
  await waitFor(() => expect(r.wip).toHaveBeenCalledTimes(1));
});

import { createElement, Fragment, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { useAuth } from '@/src/auth/useAuth';
import { isLightAccount } from '@/src/auth/lightAccount';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { can } from '@/src/auth/policy';
import { useSupplierPayablesTotals } from '@/src/hooks/useProcurements';
import { useOverdueInvoiceFacts } from '@/src/hooks/useRevenue';
import { useUnbilledWorkOrders } from '@/src/hooks/useWorkOrderBilling';
import { useWaitingForYou } from '@/src/hooks/useWaitingForYou';
import { useMyTasks } from '@/src/hooks/useMyTasks';
import { useTimesheets } from '@/src/hooks/useTimesheets';
import { useFxOrgDay } from '@/src/hooks/useFxOrgDay';
import { usePMDashboardProjects } from '@/src/hooks/useDashboard';
import type { ApprovalPopulationEntry } from '@/src/lib/selectors/approvals';
import { clientInvoiceDueNowCents, clientInvoiceOverdueDays } from '@/src/lib/repositories/revenueDisplay';
import { getExecutiveDashboard, getFinanceBudgetReview, getPMDashboardProjects } from '@/src/lib/db/dashboard';
import { formatTileMoney } from '@/src/lib/format';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { tileMoneyLines } from './currencyOrder';
import { atRiskCount, projectRiskBasisKnown } from '../hub/pm/metrics';
import { useProjectBudgetPositions } from '@/src/hooks/useProjectBudgetPositions';
import { ON_HAND_STATUSES, INTERNAL_STATUSES } from '@/src/lib/db/projectTransitions';
import { repositories } from '@/src/lib/repositories';
import type { OverdueInvoiceFact } from '@/src/lib/db/revenue';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import { supplierUnpaid } from '@/src/lib/procurement/procurementMoney';
import type { SupplierPayablesTotal } from '@/src/lib/db/procurements';
import { selectOverdueTaskCount } from './overdueTasks';
import { useWaitingSteps, useWaitingWorkOrderSteps } from '@/src/hooks/useBillingSteps';
import { useWaitingCloseoutItems } from '@/src/hooks/useCloseoutChecklist';
import { useWaitingMaterialAlerts } from '@/src/hooks/useWorkOrderMaterialAlerts';
import { summariseWaitingMaterialAlerts } from '@/src/lib/materialAlertSteps';
import type { WaitingMaterialAlertsFact } from '@/src/lib/materialAlertSteps';
import { summariseWaitingSteps } from '@/src/lib/waitingSteps';
import { summariseWaitingCloseoutItems } from '@/src/lib/closeoutWaiting';
import type { WaitingCloseoutItemsFact } from '@/src/lib/closeoutWaiting';
import { summariseWaitingWorkOrderSteps } from '@/src/lib/workOrderBillingSteps';
import type { WaitingWorkOrderStepsFact } from '@/src/lib/workOrderBillingSteps';
import { orgDayNow } from '@/src/hooks/useOrgToday';
import type { WaitingStepsFact } from '@/src/lib/waitingSteps';
import { useManpowerToFill } from '@/src/hooks/useManpowerNeeds';
import { summariseManpowerToFill } from '@/src/lib/waitingManpower';
import type { WaitingManpowerFact } from '@/src/lib/waitingManpower';
import { formatDay } from '@/src/lib/format';

export type NeedsTone = 'warn' | 'neutral' | 'lost';

export interface NeedsItem {
  id: string;
  count: number;
  countLabel?: string;
  label: string;
  amount?: ReactNode;
  /** One short fact after the label ("oldest 118 days overdue"). */
  detail?: string;
  href: string;
  tone: NeedsTone;
}

export interface CurrencyTotal {
  currency: string;
  amount: number;
}

export interface OverdueInvoiceNeeds {
  count: number;
  knownTotals: CurrencyTotal[];
  unknownBalances: number;
  oldestDays: number | null;
}

export interface SupplierInvoiceNeeds {
  count: number;
  knownTotals: CurrencyTotal[];
  unknownBalances: number;
}

export interface NeedsYouFacts {
  approvals?: number;
  atRiskProjects?: number;
  /** Active projects with no active budget: their risk cannot be judged, so a zero at-risk count is not "all clear". */
  riskUncheckedProjects?: number;
  procurementsAwaitingApproval?: number;
  overdueInvoices?: OverdueInvoiceNeeds;
  supplierInvoices?: SupplierInvoiceNeeds;
  readyToBill?: number;
  budgetsOver?: number;
  projectsOverBudget?: number;
  projectsOverBudgetPartial?: boolean;
  projectsOverBudgetUnknown?: number;
  overdueProjectTasks?: number;
  timesheetsToApprove?: number;
  timesheetStatus?: string | null;
  engineerTasks?: number;
  returnedExpenses?: number;
  /** Billing steps waiting on the viewer's role (#2680): a pointer derived on read, absent when none, unread or the read failed. */
  waitingBillingSteps?: WaitingStepsFact;
  /** Manpower needs with places still to fill, for whoever the database lets fill them: derived on read, absent when none, unread or the read failed. */
  waitingManpower?: WaitingManpowerFact;
  /** Work-order billing steps waiting for the viewer (named person, else their built-in role): derived on read, cleared when the step is done. */
  waitingWorkOrderSteps?: WaitingWorkOrderStepsFact;
  /** Close-out items waiting on the viewer's job role (#2907): derived on read, absent when none, unread or the read failed. */
  waitingCloseoutItems?: WaitingCloseoutItemsFact;
  /** Work orders whose material issued is ahead of progress, for the people who control them (material-vs-progress): absent when none, unread or the read failed. */
  waitingMaterialAlerts?: WaitingMaterialAlertsFact;
  /** Phone check-ins waiting for this person's decision (#2705): the database lists only the ones they may decide, so most people read zero. */
  checkInsWaiting?: number;
}

type Translate = (key: string, defaultValue: string, options?: Record<string, unknown>) => string;

const counted = (t: Translate, key: string, singular: string, plural: string, count: number) =>
  t(key, count === 1 ? singular : plural, { count });

/** One amount line per known currency: the organisation's first, another currency on its own second line (never "A · B"). */
const amountsText = (totals: CurrencyTotal[], _t: Translate, orgCurrency: string): ReactNode | undefined => {
  if (totals.length === 0) return undefined;
  const lines = tileMoneyLines(totals, orgCurrency, formatTileMoney);
  return lines.length === 1 ? lines[0] : createElement(Fragment, null, ...lines.map((line) => createElement('span', { key: line, className: 'block' }, line)));
};

/** Pure role adapter for the shared needs list; every zero count is intentionally omitted. */
export function buildNeedsItems(role: Role | null, facts: NeedsYouFacts, t: Translate, orgCurrency: string, viewerId?: string | null): NeedsItem[] {
  const items: NeedsItem[] = [];
  const add = (item: NeedsItem | null) => { if (item && item.count > 0) items.push(item); };
  const approvalItem = (count: number | undefined): NeedsItem | null => count === undefined ? null : ({
    id: 'approvals', count, href: '/approvals', tone: 'warn',
    label: counted(t, 'needs.approvals', 'approval waiting for you', 'approvals waiting for you', count),
  });

  if (role === 'Executive' || role === 'Admin') {
    add(approvalItem(facts.approvals));
    if (facts.atRiskProjects !== undefined) add({
      id: 'at-risk', count: facts.atRiskProjects,
      label: counted(t, 'needs.atRisk', 'project at risk', 'projects at risk', facts.atRiskProjects),
      href: '/projects?filter=at-risk', tone: 'warn',
    });
    if (facts.riskUncheckedProjects !== undefined) add({
      id: 'risk-unchecked', count: facts.riskUncheckedProjects,
      label: counted(t, 'needs.riskUnchecked', "project can't be checked against its budget", "projects can't be checked against their budget", facts.riskUncheckedProjects),
      href: '/projects', tone: 'neutral',
    });
    if (facts.procurementsAwaitingApproval !== undefined) add({
      id: 'procurement-approvals', count: facts.procurementsAwaitingApproval,
      label: counted(t, 'needs.procurementApproval', 'procurement awaiting approval', 'procurements awaiting approval', facts.procurementsAwaitingApproval),
      href: '/procurement?status=Requested', tone: 'warn',
    });
  }

  if (role === 'Finance') {
    const overdue = facts.overdueInvoices;
    if (overdue) {
      const base = counted(t, 'needs.overdueInvoice', 'client invoice overdue', 'client invoices overdue', overdue.count);
      const detail = [
        overdue.oldestDays !== null ? t('needs.oldestOverdue', 'Oldest {{days}} days', { days: overdue.oldestDays }) : null,
        overdue.unknownBalances > 0 ? t('needs.balancesNotSynced', '{{count}} unsynced balance', { count: overdue.unknownBalances }) : null,
      ].filter(Boolean).join(' · ');
      add({ id: 'overdue-invoices', count: overdue.count, label: base, detail: detail || undefined, amount: overdue.unknownBalances > 0 ? undefined : amountsText(overdue.knownTotals, t, orgCurrency), href: '/finance/receivables?overdue=true', tone: 'lost' });
    }
    if (facts.supplierInvoices) add({
      id: 'supplier-invoices', count: facts.supplierInvoices.count,
      label: counted(t, 'needs.supplierInvoice', 'Payables', 'Payables', facts.supplierInvoices.count),
      detail: facts.supplierInvoices.unknownBalances > 0 ? t('needs.amountsMissing', '{{count}} amount missing', { count: facts.supplierInvoices.unknownBalances }) : undefined,
      amount: facts.supplierInvoices.unknownBalances > 0 ? undefined : amountsText(facts.supplierInvoices.knownTotals, t, orgCurrency), href: '/procurement?status=Vendor+Invoiced', tone: 'warn',
    });
    if (facts.readyToBill !== undefined) add({
      id: 'ready-to-bill', count: facts.readyToBill,
      label: counted(t, 'needs.readyToBill', 'work order still to invoice', 'work orders still to invoice', facts.readyToBill),
      href: '/projects', tone: 'neutral',
    });
    if (facts.budgetsOver !== undefined) add({
      id: 'budgets-over', count: facts.budgetsOver,
      label: counted(t, 'needs.budgetsOver', 'budget running over', 'budgets running over', facts.budgetsOver),
      href: '/projects', tone: 'lost',
    });
    add(approvalItem(facts.approvals));
  }

  if (role === 'Project Manager') {
    add(approvalItem(facts.approvals));
    if (facts.projectsOverBudget !== undefined && facts.projectsOverBudget > 0) add({
      id: 'projects-over-budget', count: facts.projectsOverBudget,
      countLabel: facts.projectsOverBudgetPartial
        ? t('needs.pmAtLeast', 'At least {{count}}', { count: facts.projectsOverBudget })
        : undefined,
      label: counted(t, 'needs.pmOverBudget', 'project over 90% of budget', 'projects over 90% of budget', facts.projectsOverBudget),
      // #1461: the count is MY projects at risk, so the drill scopes the at-risk filter to me.
      href: viewerId ? `/projects?filter=at-risk&pm=${encodeURIComponent(viewerId)}` : '/projects?filter=at-risk', tone: 'warn',
    });
    if (facts.projectsOverBudget === 0 && facts.projectsOverBudgetUnknown !== undefined) add({
      id: 'projects-risk-unchecked', count: facts.projectsOverBudgetUnknown,
      label: counted(t, 'needs.pmRiskUnchecked', 'project without a checkable budget', 'projects without a checkable budget', facts.projectsOverBudgetUnknown),
      href: '/projects?filter=My+Projects', tone: 'neutral',
    });
    if (facts.overdueProjectTasks !== undefined) add({
      id: 'overdue-project-tasks', count: facts.overdueProjectTasks,
      label: counted(t, 'needs.pmTasks', 'overdue task on your projects', 'overdue tasks on your projects', facts.overdueProjectTasks),
      href: '/projects?filter=My+Projects', tone: 'lost',
    });
    if (facts.timesheetsToApprove !== undefined) add({
      id: 'team-timesheets', count: facts.timesheetsToApprove,
      label: counted(t, 'needs.pmTimesheets', 'team timesheet to approve', 'team timesheets to approve', facts.timesheetsToApprove),
      href: '/approvals?scope=timesheets', tone: 'warn',
    });
  }

  if (role === 'Engineer') {
    // A material-request approver, a delegate or a requester with a delivery to confirm is an Engineer too (fix-waiting item 1).
    add(approvalItem(facts.approvals));
    if (facts.timesheetStatus === 'Draft') add({
      id: 'timesheet-not-submitted', count: 1,
      label: t('needs.engineerTimesheetMissing', "This week's timesheet is not submitted"), href: '/timesheets', tone: 'warn',
    });
    if (facts.timesheetStatus === 'Rejected') add({
      id: 'timesheet-returned', count: 1,
      label: t('needs.engineerTimesheetReturned', "This week's timesheet was returned"), href: '/timesheets', tone: 'lost',
    });
    if (facts.engineerTasks !== undefined) add({
      id: 'engineer-tasks', count: facts.engineerTasks,
      label: counted(t, 'needs.engineerTasks', 'task overdue or due this week', 'tasks overdue or due this week', facts.engineerTasks),
      href: '/my-tasks?due=week', tone: 'warn',
    });
    if (facts.returnedExpenses !== undefined) add({
      id: 'returned-expenses', count: facts.returnedExpenses,
      label: counted(t, 'needs.returnedExpense', 'expense claim returned', 'expense claims returned', facts.returnedExpenses),
      href: '/expenses?status=Rejected', tone: 'lost',
    });
  }

  if (role !== 'Engineer' && facts.waitingBillingSteps) {
    const w = facts.waitingBillingSteps;
    add({
      id: 'billing-steps-waiting', count: w.count,
      label: counted(t, 'needs.billingSteps', 'billing step waiting on your role', 'billing steps waiting on your role', w.count),
      detail: w.oldestOverdueDays !== null ? t('needs.billingStepsOverdue', 'oldest {{count}} days overdue', { count: w.oldestOverdueDays }) : undefined,
      href: w.href, tone: w.overdue > 0 ? 'lost' : 'warn',
    });
  }

  // Any role: the database returns rows only to those who may write needs (the crew authority or the HR capability).
  if (facts.waitingManpower) {
    const w = facts.waitingManpower;
    add({
      id: 'manpower-to-fill', count: w.count,
      label: counted(t, 'needs.manpowerToFill', 'manpower need with places to fill', 'manpower needs with places to fill', w.count),
      detail: t('needs.manpowerToFillDetail', w.openPlaces === 1 ? '{{count}} place open, earliest needed {{date}}' : '{{count}} places open, earliest needed {{date}}', { count: w.openPlaces, date: formatDay(w.earliestNeededBy) }),
      href: w.href, tone: 'warn',
    });
  }
  if (facts.waitingWorkOrderSteps) {
    const w = facts.waitingWorkOrderSteps;
    add({
      id: 'work-order-steps-waiting', count: w.count,
      label: counted(t, 'needs.workOrderSteps', 'work-order billing step waiting for you', 'work-order billing steps waiting for you', w.count),
      detail: w.overdue > 0 ? t('needs.workOrderStepsOverdue', '{{count}} past target', { count: w.overdue }) : undefined,
      href: w.href, tone: w.overdue > 0 ? 'lost' : 'warn',
    });
  }
  // A close-out item whose owner job role the viewer holds waits on them too (#2907); the database answers only for holders.
  if (facts.waitingCloseoutItems) {
    const c = facts.waitingCloseoutItems;
    add({
      id: 'closeout-items-waiting', count: c.count,
      label: counted(t, 'needs.closeoutItems', 'close-out item waiting on your role', 'close-out items waiting on your role', c.count),
      detail: c.overdue > 0 ? t('needs.closeoutItemsOverdue', '{{count}} past target', { count: c.overdue }) : undefined,
      href: c.href, tone: c.overdue > 0 ? 'lost' : 'warn',
    });
  }
  if (facts.waitingMaterialAlerts) {
    const m = facts.waitingMaterialAlerts;
    add({
      id: 'material-ahead-of-progress', count: m.count,
      label: counted(t, 'needs.materialAhead', 'work order with material ahead of progress', 'work orders with material ahead of progress', m.count),
      href: m.href, tone: 'warn',
    });
  }
  if (facts.checkInsWaiting) add({
    id: 'check-ins-waiting', count: facts.checkInsWaiting, href: '/crews', tone: 'warn',
    label: counted(t, 'needs.checkIns', 'check-in waiting for your decision', 'check-ins waiting for your decision', facts.checkInsWaiting),
  });

  return items;
}

function currentWeekStart(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const local = new Date(year, month - 1, date);
  const weekday = local.getDay();
  local.setDate(local.getDate() - weekday + (weekday === 0 ? -6 : 1));
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
}

function activeTask(status: string): boolean {
  return !['Done', 'Complete', 'Completed', 'Cancelled'].includes(status);
}

export function selectOverdueInvoices(rows: OverdueInvoiceFact[] | undefined, organizationToday: string | null): OverdueInvoiceNeeds | undefined {
  if (!rows || !organizationToday) return undefined;
  // #1457: the overdue decision (and the age) is the one shared rule.
  const overdueRows = rows
    .map((invoice) => ({ invoice, days: clientInvoiceOverdueDays(invoice, organizationToday) }))
    .filter((row): row is { invoice: OverdueInvoiceFact; days: number } => row.days !== null);
  const totals = new Map<string, number>();
  let unknownBalances = 0;
  let oldestDays: number | null = null;
  for (const { invoice, days } of overdueRows) {
    oldestDays = Math.max(oldestDays ?? 0, days);
    // #2625: what is overdue is the due-now part; the retention still held is not.
    const dueNow = clientInvoiceDueNowCents(invoice);
    if (dueNow === null) unknownBalances += 1;
    else totals.set(invoice.currency, (totals.get(invoice.currency) ?? 0) + dueNow / 100);
  }
  return { count: overdueRows.length, knownTotals: [...totals].map(([currency, amount]) => ({ currency, amount })), unknownBalances, oldestDays };
}

export function selectSupplierInvoices(rows: ProcurementWithRefs[] | undefined): SupplierInvoiceNeeds | undefined {
  if (!rows) return undefined;
  const invoiced = rows.filter((row) => row.status === 'Vendor Invoiced');
  const totals = new Map<string, number>();
  let unknownBalances = 0;
  for (const row of invoiced) {
    // Same unpaid basis as the Procurement list and Finance payables.
    const unpaid = supplierUnpaid(row);
    if (!unpaid.unknown && unpaid.amount !== null) totals.set(row.currency, (totals.get(row.currency) ?? 0) + unpaid.amount);
    else unknownBalances += 1;
  }
  return { count: invoiced.length, knownTotals: [...totals].map(([currency, amount]) => ({ currency, amount })), unknownBalances };
}

/** `selectSupplierInvoices` from the server totals (2814): the same figures, summed by the database from the same rows. */
export function supplierInvoicesFromTotals(rows: SupplierPayablesTotal[] | undefined): SupplierInvoiceNeeds | undefined {
  if (!rows) return undefined;
  return {
    count: rows.reduce((sum, row) => sum + row.invoiceCount, 0),
    knownTotals: rows.filter((row) => row.knownCount > 0).map((row) => ({ currency: row.currency, amount: row.knownTotal })),
    unknownBalances: rows.reduce((sum, row) => sum + row.unknownCount, 0),
  };
}

const isCompanyRole = (role: Role | null): boolean => role === 'Executive' || role === 'Admin' || role === 'Finance';

export interface NeedsYouResult {
  items: NeedsItem[];
  /** Role queues reused by layout C to place each exception beside its owning area. */
  areaItems: NeedsItem[];
  /** The approvals themselves (oldest first); undefined while unknown. */
  approvals: ApprovalPopulationEntry[] | undefined;
  availableApprovals?: ApprovalPopulationEntry[];
  approvalsPendingKinds?: import('@/src/lib/approvals/waitingKinds').WaitingKind[];
  /** Overdue client invoices for company roles; undefined while unknown or for other roles. */
  overdueInvoices: OverdueInvoiceNeeds | undefined;
  /** The approval sources alone (A14): the approval rows draw as soon as these land, whatever else is still loading. */
  approvalsPending: boolean;
  approvalsError: boolean;
  isPending: boolean;
  isError: boolean;
  refetch: () => void;
  /** Data reused by the role-specific project and time sections. */
  pmProjects: ReturnType<typeof usePMDashboardProjects>['data'];
  pmProjectsPending: boolean;
  pmProjectsError: boolean;
  pmProjectsRefetch: () => void;
  pmOverdueTasksByProject: Record<string, number>;
  engineerTimesheet: ReturnType<typeof useTimesheets>['data'] extends Array<infer T> | undefined ? T | null : null;
  engineerTimesheets: ReturnType<typeof useTimesheets>['data'];
  engineerTimesheetsPending: boolean;
  engineerTimesheetsError: boolean;
  engineerTimesheetsRefetch: () => void;
}

export function useNeedsYou(role: Role | null): NeedsYouResult {
  const orgCurrency = useOrgCurrency();
  const { t } = useTranslation('dashboard');
  const { currentUser } = useAuth();
  const { realRole } = useEffectiveRole();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  const companyRole = isCompanyRole(role);
  const procurementApprovalRole = can('transition', 'procurement', { realRole });
  const organizationDay = useFxOrgDay(true);

  const dashboardQuery = useQuery({
    queryKey: ['dashboard', orgId],
    queryFn: getExecutiveDashboard,
    enabled: Boolean(orgId && companyRole),
  });
  const salesInvoiceQuery = useOverdueInvoiceFacts(Boolean(orgId && companyRole));
  const supplierTotalsQuery = useSupplierPayablesTotals(organizationDay.day, Boolean(orgId && companyRole));
  const workOrdersQuery = useUnbilledWorkOrders(Boolean(orgId && companyRole));
  const budgetReviewQuery = useQuery({
    queryKey: ['finance-budget-review', orgId],
    queryFn: getFinanceBudgetReview,
    enabled: Boolean(orgId && companyRole),
  });
  const pmProjectsQuery = useQuery({
    queryKey: ['pm-dashboard-projects', orgId, userId],
    queryFn: getPMDashboardProjects,
    enabled: Boolean(orgId && userId && role === 'Project Manager'),
  });
  const pmProjectIds = (pmProjectsQuery.data ?? []).map((project) => project.id);
  const pmRiskProjectIds = (pmProjectsQuery.data ?? []).filter((project) =>
    ON_HAND_STATUSES.includes(project.status) || INTERNAL_STATUSES.includes(project.status as never),
  ).map((project) => project.id);
  const pmBudgetPositionsQuery = useProjectBudgetPositions(role === 'Project Manager' ? pmRiskProjectIds : []);
  // A disabled, empty-ID query remains pending by TanStack Query convention; it is not a pending read.
  const pmBudgetPositionsPending = pmBudgetPositionsQuery.isPending && pmBudgetPositionsQuery.fetchStatus !== 'idle';
  // One batched read for every project's tasks (was one list per project).
  const projectTasks = useQuery({
    queryKey: ['pm-overdue-tasks', orgId, pmProjectIds],
    queryFn: () => repositories.task.listDueRows(pmProjectIds),
    enabled: Boolean(orgId && role === 'Project Manager' && pmProjectsQuery.data),
  });
  // Disabled until the projects read lands (never, when it fails): a read that cannot start is not pending.
  const projectTasksPending = projectTasks.isPending && projectTasks.fetchStatus !== 'idle';
  // PERF-DASH-1: own timesheets and tasks feed the Engineer view only.
  const timesheetsQuery = useTimesheets(role === 'Engineer');
  const myTasksQuery = useMyTasks(role === 'Engineer');
  const expenseClaimsQuery = useQuery({
    queryKey: ['expense-claims', orgId, { status: 'Rejected' }],
    queryFn: () => repositories.expenseClaim.list({ status: 'Rejected' }),
    enabled: Boolean(orgId && userId && role === 'Engineer'),
  });
  // fix-waiting item 1: the approvals the viewer can decide come from the ONE shared list the badge and the inbox read.
  const waiting = useWaitingForYou();
  // #2680: steps waiting on the viewer's role. Additive: a failed or unread query adds no item and never blocks the list.
  const waitingStepsQuery = useWaitingSteps(Boolean(orgId && role && role !== 'Engineer'));
  // Manpower needs to fill: additive like the billing steps; the database answers only for those who may fill, so no role test here.
  const manpowerToFillQuery = useManpowerToFill(Boolean(orgId && role));
  // Work-order billing steps waiting for the viewer (any role: the database returns only what they may see and act on).
  const waitingWoStepsQuery = useWaitingWorkOrderSteps(Boolean(orgId && role));
  // Close-out items waiting on the viewer's job role (#2907): additive like the billing steps; a light (field) account
  // cannot open the item, so none is asked (the database skips them too).
  const waitingCloseoutQuery = useWaitingCloseoutItems(Boolean(orgId && role) && !isLightAccount(currentUser));
  // material-vs-progress: open alerts on work orders the viewer controls. The responsible person can hold any role; the database returns none to everyone else and refuses a light account, so none is asked.
  const waitingAlertsQuery = useWaitingMaterialAlerts(Boolean(orgId && role) && !isLightAccount(currentUser));

  const approvalSourcesPending = waiting.isPending;
  const approvalSourcesError = waiting.isError;
  const approvalsCount = waiting.count;
  const approvalPopulation = waiting.entries;

  const invoiceNeeds = useMemo(
    () => selectOverdueInvoices(salesInvoiceQuery.data, organizationDay.day),
    [organizationDay.day, salesInvoiceQuery.data],
  );
  // L12: the same supplier unpaid amount as Payables and the record; the server sums it with the linked accounting documents (#3045).
  const supplierNeeds = useMemo(() => supplierInvoicesFromTotals(supplierTotalsQuery.data), [supplierTotalsQuery.data]);

  const pmDeliveryProjects = useMemo(() => (pmProjectsQuery.data ?? []).filter((project) =>
    ON_HAND_STATUSES.includes(project.status) || INTERNAL_STATUSES.includes(project.status as never),
  ), [pmProjectsQuery.data]);
  const pmBudgetPositions = useMemo(() => pmBudgetPositionsQuery.data ?? {}, [pmBudgetPositionsQuery.data]);
  const pmAtRisk = useMemo(() => atRiskCount(pmDeliveryProjects, pmBudgetPositions), [pmBudgetPositions, pmDeliveryProjects]);
  const pmUnknownRiskCount = pmAtRisk === null
    ? pmDeliveryProjects.filter((project) => !projectRiskBasisKnown(pmBudgetPositions[project.id], project.currency)).length
    : undefined;
  const pmOverdueTaskCount = useMemo(() => selectOverdueTaskCount(projectTasks.data ?? [], organizationDay.day), [organizationDay.day, projectTasks.data]);

  const currentWeek = organizationDay.day ? currentWeekStart(organizationDay.day) : null;
  const currentTimesheet = (timesheetsQuery.data ?? []).find((sheet) => sheet.week_start_date === currentWeek) ?? null;
  const weekEnd = currentWeek ? (() => {
    const date = new Date(`${currentWeek}T00:00:00`);
    date.setDate(date.getDate() + 6);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  })() : null;
  const engineerTasksCount = useMemo(() => (myTasksQuery.data ?? []).filter((task) =>
    activeTask(task.status) && task.end_date !== null && weekEnd !== null && task.end_date <= weekEnd,
  ).length, [myTasksQuery.data, weekEnd]);
  const currentReturnedExpenses = useMemo(() => (expenseClaimsQuery.data?.rows ?? []).filter((row) =>
    row.claimant_id === userId && row.status === 'Rejected',
  ), [expenseClaimsQuery.data?.rows, userId]);
  const facts: NeedsYouFacts = {
    approvals: approvalsCount,
    atRiskProjects: companyRole ? dashboardQuery.data?.projects_at_risk : undefined,
    riskUncheckedProjects: companyRole ? dashboardQuery.data?.risk_unchecked_projects : undefined,
    procurementsAwaitingApproval: procurementApprovalRole && !waiting.pendingKinds.includes('procurement') && !waiting.failedKinds.includes('procurement') ? waiting.countFor('procurement') : undefined,
    overdueInvoices: companyRole ? invoiceNeeds : undefined,
    supplierInvoices: companyRole ? supplierNeeds : undefined,
    readyToBill: companyRole ? workOrdersQuery.data && workOrdersQuery.data.totals.reduce((sum, row) => sum + row.count, 0) + workOrdersQuery.data.incompleteCount : undefined,
    budgetsOver: companyRole ? budgetReviewQuery.data?.filter((row) => row.variance !== null && row.variance > 0).length : undefined,
    projectsOverBudget: role === 'Project Manager' && pmProjectsQuery.data ? pmAtRisk?.count ?? 0 : undefined,
    projectsOverBudgetPartial: role === 'Project Manager' ? pmAtRisk?.partial : undefined,
    projectsOverBudgetUnknown: role === 'Project Manager' && pmProjectsQuery.data ? pmUnknownRiskCount : undefined,
    overdueProjectTasks: role === 'Project Manager' && organizationDay.day !== null && !projectTasks.isPending && !projectTasks.isError ? pmOverdueTaskCount ?? undefined : undefined,
    timesheetsToApprove: role === 'Project Manager' && !waiting.pendingKinds.includes('timesheets') && !waiting.failedKinds.includes('timesheets') ? waiting.countFor('timesheets') : undefined,
    timesheetStatus: currentTimesheet?.status ?? (currentWeek && !timesheetsQuery.isPending && !timesheetsQuery.isError ? 'Draft' : null),
    engineerTasks: role === 'Engineer' && !myTasksQuery.isPending && !myTasksQuery.isError && currentWeek ? engineerTasksCount : undefined,
    waitingManpower: manpowerToFillQuery.isSuccess ? summariseManpowerToFill(manpowerToFillQuery.data ?? []) ?? undefined : undefined,
    checkInsWaiting: waiting.pendingKinds.includes('check_in') || waiting.failedKinds.includes('check_in') ? undefined : waiting.countFor('check_in'),
    waitingBillingSteps: waitingStepsQuery.isSuccess ? summariseWaitingSteps(waitingStepsQuery.data ?? []) ?? undefined : undefined,
    waitingWorkOrderSteps: waitingWoStepsQuery.isSuccess ? summariseWaitingWorkOrderSteps(waitingWoStepsQuery.data ?? [], organizationDay.day ?? orgDayNow()) ?? undefined : undefined,
    waitingCloseoutItems: waitingCloseoutQuery.isSuccess ? summariseWaitingCloseoutItems(waitingCloseoutQuery.data ?? [], organizationDay.day ?? orgDayNow()) ?? undefined : undefined,
    waitingMaterialAlerts: waitingAlertsQuery.isSuccess ? summariseWaitingMaterialAlerts(waitingAlertsQuery.data ?? []) ?? undefined : undefined,
    returnedExpenses: role === 'Engineer' && !expenseClaimsQuery.isPending && !expenseClaimsQuery.isError ? currentReturnedExpenses.length : undefined,
  };

  const needsPending = companyRole
    ? dashboardQuery.isPending || salesInvoiceQuery.isPending || (procurementApprovalRole && supplierTotalsQuery.isPending && supplierTotalsQuery.fetchStatus !== 'idle') || workOrdersQuery.isPending || organizationDay.isPending || budgetReviewQuery.isPending || approvalSourcesPending || !invoiceNeeds && !salesInvoiceQuery.isError && !organizationDay.isError
    : role === 'Project Manager'
      ? pmProjectsQuery.isPending || pmBudgetPositionsPending || projectTasksPending || organizationDay.isPending || approvalSourcesPending
      : role === 'Engineer'
        ? timesheetsQuery.isPending || myTasksQuery.isPending || expenseClaimsQuery.isPending || organizationDay.isPending || approvalSourcesPending
        : false;
  const needsError = companyRole
    ? dashboardQuery.isError || salesInvoiceQuery.isError || (procurementApprovalRole && supplierTotalsQuery.isError) || workOrdersQuery.isError || organizationDay.isError || budgetReviewQuery.isError || approvalSourcesError
    : role === 'Project Manager'
      ? pmProjectsQuery.isError || pmBudgetPositionsQuery.isError || projectTasks.isError || organizationDay.isError || approvalSourcesError
      : role === 'Engineer'
        ? timesheetsQuery.isError || myTasksQuery.isError || expenseClaimsQuery.isError || organizationDay.isError || approvalSourcesError
        : false;
  const engineerSourcesPending = timesheetsQuery.isPending;
  const engineerSourcesError = timesheetsQuery.isError;
  const translate = (key: string, fallback: string, options?: Record<string, unknown>) => t(key, { defaultValue: fallback, ...(options ?? {}) });
  const items = buildNeedsItems(role, facts, translate, orgCurrency, userId);
  const companyAreaItems = companyRole
    ? [...buildNeedsItems('Executive', facts, translate, orgCurrency, userId), ...buildNeedsItems('Finance', facts, translate, orgCurrency, userId)]
      .filter((item) => ['at-risk', 'procurement-approvals', 'overdue-invoices', 'supplier-invoices', 'budgets-over', 'ready-to-bill'].includes(item.id))
    : [];
  const areaItems = [...items, ...companyAreaItems.filter((item) => !items.some((existing) => existing.id === item.id))];
  const pmOverdueTasksByProject = Object.fromEntries((pmProjectsQuery.data ?? []).map((project) => [
    project.id,
    selectOverdueTaskCount(projectTasks.data ?? [], organizationDay.day, project.id) ?? 0,
  ]));
  const refetch = () => {
    void dashboardQuery.refetch();
    void salesInvoiceQuery.refetch();
    void supplierTotalsQuery.refetch();
    void workOrdersQuery.refetch();
    void budgetReviewQuery.refetch();
    void pmProjectsQuery.refetch();
    void pmBudgetPositionsQuery.refetch();
    void projectTasks.refetch();
    void timesheetsQuery.refetch();
    void myTasksQuery.refetch();
    void expenseClaimsQuery.refetch();
    waiting.refetch();
    void waitingCloseoutQuery.refetch();
    organizationDay.retry();
  };

  return {
    items,
    areaItems,
    availableApprovals: approvalPopulation,
    approvalsPendingKinds: waiting.pendingKinds,
    approvals: approvalsCount === undefined ? undefined : approvalPopulation,
    overdueInvoices: companyRole ? invoiceNeeds : undefined,
    approvalsPending: approvalSourcesPending,
    approvalsError: approvalSourcesError,
    // A failed read ends the wait: a dependent read that never starts must not keep the skeleton up.
    isPending: needsPending && !needsError,
    isError: needsError,
    refetch,
    pmProjects: pmProjectsQuery.data,
    pmProjectsPending: pmProjectsQuery.isPending,
    pmProjectsError: pmProjectsQuery.isError,
    pmProjectsRefetch: () => { void pmProjectsQuery.refetch(); },
    pmOverdueTasksByProject,
    engineerTimesheet: currentTimesheet,
    engineerTimesheets: timesheetsQuery.data,
    engineerTimesheetsPending: engineerSourcesPending,
    engineerTimesheetsError: engineerSourcesError,
    engineerTimesheetsRefetch: () => { void timesheetsQuery.refetch(); },
  };
}

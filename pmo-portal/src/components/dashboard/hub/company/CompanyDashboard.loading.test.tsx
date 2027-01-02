/**
 * Loading gates (A1–A15): every region of the company home is drawn from its own read. One slow read never holds
 * the other regions' figures, and one failed read is said where it failed (never blank, never 0) while the others
 * still show theirs.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi, beforeAll } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';
import { useWaitingForYou } from '@/src/hooks/useWaitingForYouDetails';
import { loadingCopy } from '@/src/lib/i18n/loading';

const dash = {
  active_projects: 2, active_delivery_projects: 2, risk_unchecked_projects: 0,
  on_hand_value: 8_000_000, on_hand_contract_remaining: 6_000_000, on_hand_realized_margin: null,
  on_hand_realized_margin_by_currency: [],
  on_hand_value_by_currency: [{ currency: 'USD', contract_value: 8_000_000, actual_known: 2_000_000, contract_remaining: 6_000_000, actual_coverage_count: 2, actual_coverage_total: 2, realized_margin_known: null, unknown_projects: 0 }],
  on_hand_actual_coverage_count: 2, on_hand_actual_coverage_total: 2,
  pipeline_projected_margin: null, projects_at_risk: 0,
  projects_by_status: [{ status: 'Ongoing Project', count: 2 }], procurements_by_status: [], top_projects: [],
  attention_projects: [{ id: 'p1', name: 'River project', short_name: null, client_name: null, contract_value: 100, currency: 'USD', budget: 1_000, spent: 500, actual_complete: true, actual_currency: 'USD', budget_currency: 'USD', status: 'Ongoing Project', attention_signals: 0, overdue_items: 0, overdue_tasks: 0, overdue_milestones: 0, overdue_invoices: 0, waiting_approvals: 0, over_budget: false, budget_used_ratio: 0.5 }],
};
// January of the year of the mocked organisation day (2026-10-27): it sits inside the year to date.
const month = '2026-01';
const pack = { from: `${month}-01`, to: `${month}-01`, timezone: 'UTC', undatedInvoiceCount: 0, months: [`${month}-01`], rows: [], totals: [{ currency: 'USD', months: [{ month: `${month}-01`, invoiced: 120_000_000 }] }] };
const invoice = { id: 'i1', customer_name: 'Client One', si_number: 'INV-1', status: 'Unpaid', currency: 'USD', invoice_date: '2026-01-01', erp_due_date: '2026-01-31', received_date: null, erp_outstanding_amount: 40_000, erp_payment_terms_days: 30 };

type Read = { data: unknown; isPending: boolean; isError: boolean };
const ok = (data: unknown): Read => ({ data, isPending: false, isError: false });
const pending: Read = { data: undefined, isPending: true, isError: false };
const failed: Read = { data: undefined, isPending: false, isError: true };
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}
const h = vi.hoisted(() => ({
  reads: {} as Record<string, { data: unknown; isPending: boolean; isError: boolean }>,
  role: 'Executive' as 'Executive' | 'Admin' | 'Finance',
  managementViews: false,
  portfolioIds: [] as string[][],
  projectListEnabled: false,
  projectListPending: false,
  deliveryIds: [] as string[],
  checkInRequests: vi.fn(async () => []),
  checkIns: { status: 'success', count: 0 },
  snapshotPending: false,
  snapshotEnabled: false,
  taskReadsEnabled: [] as Array<boolean | undefined>,
  invoiceReadsEnabled: [] as Array<boolean | undefined>,
  unbilledReadsEnabled: [] as Array<boolean | undefined>,
  dashboardRefetch: vi.fn(() => Promise.resolve(undefined)),
}));
const read = (name: string) => {
  const result = h.reads[name] ?? ok({});
  return { ...result, isLoading: result.isPending, fetchStatus: result.isPending ? 'fetching' : 'idle', refetch: name === 'dashboard' ? h.dashboardRefetch : vi.fn() };
};

vi.mock("@/src/hooks/useHomeNeedsSnapshot", async () => {
  const { homeNeedsSnapshot, homeNeedsHookFixture } = await import("@/src/test/homeNeedsSnapshot");
  const { useSupplierPayablesTotals } = await import("@/src/hooks/useProcurements");
  return { useHomeNeedsSnapshot: (_role: unknown, _waitsOnly: boolean, enabled: boolean) => {
    h.snapshotEnabled = enabled;
    const fixture = homeNeedsHookFixture(homeNeedsSnapshot());
    const states: Record<string, unknown> = { dashboard: read("dashboard"), salesInvoices: read("invoices"), supplierTotals: useSupplierPayablesTotals("2026-10-27") };
    const waiting = useWaitingForYou();
    if (h.snapshotPending) return {
      ...fixture,
      read: () => ({ ...pending, data: undefined, isSuccess: false, fetchStatus: 'fetching', refetch: vi.fn() }),
      waiting: { ...fixture.waiting, count: undefined, pendingKinds: ['procurement'], isPending: true },
    };
    return { ...fixture, read: (key: string) => states[key] ?? fixture.read(key), waiting };
  } };
});

vi.mock('@/src/lib/repositories/phoneCheckIn', () => ({
  phoneCheckInRepository: {
    requests: () => h.checkInRequests(),
  },
}));

vi.mock('@/src/hooks/useWaitingForYouDetails', () => ({
  useWaitingForYou: () => ({
    entries: [],
    count: 0,
    countFor: (kind: string) => kind === 'check_in' ? h.checkIns.count : 0,
    pendingKinds: h.checkIns.status === 'pending' ? ['check_in'] : [],
    failedKinds: h.checkIns.status === 'error' ? ['check_in'] : [],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useMyTasks', async () => { const { mockHomeTasks } = await import('@/src/test/homeTasks'); return { useHomeTasks: (enabled?: boolean) => { h.taskReadsEnabled.push(enabled); return mockHomeTasks({ data: [], isPending: false, isError: false, refetch: vi.fn() }, '2026-10-27'); } }; });

vi.mock('@/src/hooks/useErpPurchases', () => ({ useErpPurchases: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({ useUnbilledWorkOrders: (enabled?: boolean) => { h.unbilledReadsEnabled.push(enabled); return { data: { totals: [], incompleteCount: 0 }, isPending: false, isError: false, refetch: vi.fn() }; } }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD', useOrgCurrencyState: () => ({ currency: 'USD', isResolved: true, isError: false }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => read('salesInvoices'),
  useIncomingPayments: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useOverdueInvoiceFacts: (enabled?: boolean) => { h.invoiceReadsEnabled.push(enabled); return read('invoices'); },
  usePaidPaymentFacts: () => read('payments'),
  useHasAnySalesInvoice: () => ({ data: true, isPending: false, isLoading: false, isError: false, refetch: vi.fn() }),
  useHasAnyIncomingPayment: () => ({ data: true, isPending: false, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useInvoicesAwaitingViewer', () => ({ useInvoicesAwaitingViewer: () => ({ rows: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useManagementPack', () => ({ useManagementPack: () => read('pack') }));
vi.mock('@/src/lib/db/dashboard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/lib/db/dashboard')>()),
  getExecutiveDashboard: async () => dash,
  getFinanceBudgetReview: () => Promise.resolve([]),
}));
vi.mock('@/src/hooks/useDashboard', () => ({
  useDashboard: () => read('dashboard'),
  usePMDashboardProjects: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useFinanceBudgetReview: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useSalesPipeline: () => ({ data: { stages: [], projects: [] }, isPending: false, isError: false, refetch: vi.fn() }),
  useWinRate: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
  useLossBreakdown: () => ({ data: undefined, isPending: true, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectsDelivery', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/hooks/useProjectsDelivery')>()),
  useProjectsDelivery: (ids: string[]) => { h.deliveryIds = ids; return { data: {}, isPending: false, isError: false, refetch: vi.fn() }; },
  useProjectManagementOverview: (ids: string[]) => { h.portfolioIds.push(ids); return read('portfolioMilestones'); },
  useProjectsDeliverySummary: (ids: string[]) => { h.portfolioIds.push(ids); return read('portfolioDelivery'); },
}));
vi.mock('@/src/hooks/useProcurements', async () => (await import('@/src/test/supplierTotalsFromRows')).withSupplierTotals({ useProcurements: () => read('procurements') }));
vi.mock('@/src/hooks/useErpSnapshots', () => ({
  useActualsSnapshot: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useApAgingSnapshot: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useArAgingSnapshot: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectIdentity: () => ({ data: [] }),
  useProjects: (opts?: { enabled?: boolean }) => {
    h.projectListEnabled = opts?.enabled !== false;
    return { data: [], isPending: h.projectListEnabled ? h.projectListPending : true, isError: false, refetch: vi.fn() };
  },
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: h.role }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: h.role, realRole: h.role }) }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => ({ data: h.managementViews }) }));

import { CompanyDashboard } from './CompanyDashboard';

// The dashboard loads its tables and chart cards on use; load them once so the first render settles in a tick.
beforeAll(async () => {
  await Promise.all([import('./ProjectHealthTable'), import('./ProjectPortfolioTable'), import('./FinanceBlocks'), import('./OverdueClientsTable'), import('./OverviewCards'), import('./FinancesCard')]);
}, 60_000);

const renderRole = (role: 'Executive' | 'Admin' | 'Finance', includeProbe = true) => {
  h.role = role;
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><LocationProbe />{includeProbe && <CheckInProbe />}<ToastProvider><CompanyDashboard role={role} /></ToastProvider></MemoryRouter>
    </QueryClientProvider>,
  );
};
const renderExec = () => renderRole('Executive');
const renderAdmin = () => renderRole('Admin');
const renderFinance = () => renderRole('Finance');

/** #3490: the shell's after-first-data gate, set by hand; the layout chooses which deferred block the page draws. */
const renderGated = (ready: boolean, layout: 'overview' | 'focused') => {
  h.role = 'Executive';
  localStorage.setItem('home-layout', layout);
  return render(
    <AfterFirstDataContext.Provider value={ready}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><ToastProvider><CompanyDashboard role="Executive" /></ToastProvider></MemoryRouter>
      </QueryClientProvider>
    </AfterFirstDataContext.Provider>,
  );
};
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="dashboard-location">{location.pathname}{location.search}</output>;
}
function CheckInProbe() {
  const waiting = useWaitingForYou();
  const status = waiting.pendingKinds.includes('check_in') ? 'pending' : waiting.failedKinds.includes('check_in') ? 'error' : 'success';
  return <output data-testid="check-in-probe" data-status={status} data-count={waiting.countFor('check_in')}>{status}</output>;
}
const band = () => screen.getByRole('region', { name: 'Company figures' });
const tile = (label: string) => within(band()).getByText(label, { exact: true }).closest('div[class*="flex-col"]') as HTMLElement;

it('defers home project health delivery until first content', () => {
  localStorage.setItem('home-layout', 'overview');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (ready: boolean) => <AfterFirstDataContext.Provider value={ready}><QueryClientProvider client={client}><MemoryRouter><ToastProvider><CompanyDashboard role="Executive" /></ToastProvider></MemoryRouter></QueryClientProvider></AfterFirstDataContext.Provider>;
  const view = render(wrap(false));
  expect(h.deliveryIds).toEqual([]);
  view.rerender(wrap(true));
  expect(h.deliveryIds).toEqual(['p1']);
});

beforeEach(() => {
  localStorage.removeItem('home-layout');
  h.role = 'Executive';
  h.managementViews = false;
  h.portfolioIds = [];
  h.projectListEnabled = false;
  h.projectListPending = false;
  h.checkIns = { status: 'success', count: 0 };
  h.snapshotPending = false;
  h.snapshotEnabled = false;
  h.taskReadsEnabled = [];
  h.invoiceReadsEnabled = [];
  h.unbilledReadsEnabled = [];
  h.dashboardRefetch = vi.fn(() => Promise.resolve(undefined));
  h.reads = { dashboard: ok(dash), pack: ok(pack), invoices: ok([invoice]), salesInvoices: ok([]), payments: ok([]), procurements: ok([]) };
});

it('keeps authorised content, focus, and quiet feedback until the dashboard read settles', async ({ onTestFinished }) => {
  vi.useFakeTimers();
  onTestFinished(() => { vi.useRealTimers(); });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  localStorage.setItem('home-layout', 'overview');
  h.role = 'Admin';
  const refreshRequest = deferred<undefined>();
  h.dashboardRefetch = vi.fn(() => refreshRequest.promise);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => <QueryClientProvider client={client}><MemoryRouter><ToastProvider><CompanyDashboard role="Admin" /></ToastProvider></MemoryRouter></QueryClientProvider>;
  const view = render(tree());

  const dashboard = document.querySelector('[data-company-role="Admin"]') as HTMLElement;
  const refresh = within(dashboard).getByRole('button', { name: 'Refresh dashboard' });
  const updating = () => within(dashboard).queryByText(loadingCopy().updating, { exact: true });
  refresh.focus();
  // Flush the zero-delay task that Testing Library schedules after a keyboard action.
  const pressed = user.keyboard('{Enter}');
  await vi.advanceTimersByTimeAsync(1);
  await pressed;

  expect(updating()).toHaveAttribute('role', 'status');
  expect(refresh.querySelector('svg')).toHaveClass('animate-spin');
  expect(within(dashboard).getByRole('region', { name: 'Company figures' })).toHaveTextContent('$8M');
  expect(within(dashboard).getByTestId('project-health')).toHaveTextContent('River project');
  expect(within(dashboard).getByRole('button', { name: 'Refresh dashboard' })).toBe(refresh);
  expect(refresh).toHaveFocus();

  await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
  expect(updating()).toBeVisible();

  await act(async () => {
    refreshRequest.resolve(undefined);
    await refreshRequest.promise;
  });
  expect(updating()).not.toBeInTheDocument();
  expect(refresh.querySelector('svg')).not.toHaveClass('animate-spin');
  expect(within(dashboard).getByRole('region', { name: 'Company figures' })).toHaveTextContent('$8M');
  expect(refresh).toHaveFocus();
  expect(h.dashboardRefetch).toHaveBeenCalled();
  view.unmount();
});

it('clears the refresh status promptly when the dashboard read rejects', async () => {
  h.role = 'Admin';
  const refreshRequest = deferred<undefined>();
  h.dashboardRefetch = vi.fn(() => refreshRequest.promise);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => <QueryClientProvider client={client}><MemoryRouter><ToastProvider><CompanyDashboard role="Admin" /></ToastProvider></MemoryRouter></QueryClientProvider>;
  const view = render(tree());

  const dashboard = document.querySelector('[data-company-role="Admin"]') as HTMLElement;
  const refresh = within(dashboard).getByRole('button', { name: 'Refresh dashboard' });
  const updating = () => within(dashboard).queryByText(loadingCopy().updating, { exact: true });
  refresh.focus();
  await userEvent.keyboard('{Enter}');
  expect(updating()).toHaveAttribute('role', 'status');

  await act(async () => {
    refreshRequest.reject(new Error('dashboard refresh failed'));
    await refreshRequest.promise.catch(() => undefined);
  });
  await waitFor(() => expect(updating()).not.toBeInTheDocument(), { timeout: 500 });
  expect(refresh).toHaveFocus();
  view.unmount();
});

it('reuses the waiting snapshot for company invoice and unbilled facts while keeping the dashboard first', async () => {
  renderAdmin();
  expect(tile('Contract on hand')).toHaveTextContent('$8M');
  expect((await screen.findByTestId('owed-to-us'))).toHaveTextContent('$40K');
  expect(h.invoiceReadsEnabled.at(-1)).toBe(false);
  expect(h.unbilledReadsEnabled.at(-1)).toBe(false);
});

it('defers the company waiting panel task read until this dashboard has its first content', () => {
  h.reads.dashboard = pending;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => <AfterFirstDataContext.Provider value={true}><QueryClientProvider client={client}><MemoryRouter><ToastProvider><CompanyDashboard role="Admin" /></ToastProvider></MemoryRouter></QueryClientProvider></AfterFirstDataContext.Provider>;
  const view = render(tree());
  expect(h.taskReadsEnabled.at(-1)).toBe(false);
  h.reads.dashboard = ok(dash);
  view.rerender(tree());
  expect(h.taskReadsEnabled.at(-1)).toBe(true);
});

it('does not start the waiting snapshot before the first dashboard read settles, even if the shell gate is open', () => {
  h.reads.dashboard = pending;
  renderAdmin();
  expect(h.snapshotEnabled).toBe(false);
});

it('keeps the company waits placeholder quiet while the shell gate disables its read', () => {
  h.snapshotPending = true;
  renderGated(false, 'overview');
  const waits = screen.getByTestId('waits-on-you');
  expect(within(waits).getByTestId('liststate-loading')).toHaveAttribute('aria-busy', 'false');
  expect(within(waits).queryByRole('status')).not.toBeInTheDocument();
});

it('marks a failed first dashboard read as an error, not as ready content', () => {
  h.reads.dashboard = failed;
  renderAdmin();
  // #3630: no marker at all, as on every other screen, so the sections beside the failure still load.
  expect(document.querySelector('[data-company-role]')).toBeInTheDocument();
  expect(document.querySelector('[data-first-content]')).toBeNull();
});

it('shows the admin company figures while the waiting snapshot is pending, then fills the waiting panel', () => {
  h.snapshotPending = true;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><MemoryRouter><ToastProvider><CompanyDashboard role="Admin" /></ToastProvider></MemoryRouter></QueryClientProvider>);
  // The tax basis moved out of the label into the figure's caption.
  expect(tile('Contract on hand')).toHaveTextContent('$8M');
  expect(tile('Contract on hand')).toHaveTextContent(/excl\. tax/i);
  expect(screen.getByLabelText('Waits on you')).toHaveTextContent('Loading');
  h.snapshotPending = false;
  h.checkIns = { status: 'success', count: 1 };
  view.rerender(<QueryClientProvider client={client}><MemoryRouter><ToastProvider><CompanyDashboard role="Admin" /></ToastProvider></MemoryRouter></QueryClientProvider>);
  expect(screen.getByLabelText('Waits on you')).toHaveTextContent(/check.in/i);
});

it('AC-MV-007 keeps the portfolio hidden and its dedicated reads disabled until the organisation opts in', async () => {
  renderExec();
  expect(screen.queryByTestId('project-portfolio-table')).toBeNull();
  // #3180: only the portfolio table reads the project list on the overview, so without it nothing downloads the list.
  expect(h.projectListEnabled).toBe(false);
  expect(h.portfolioIds.length).toBeGreaterThan(0);
  expect(h.portfolioIds.every((ids) => ids.length === 0)).toBe(true);
  expect(tile('Contract on hand')).toHaveTextContent('$8M');
  expect(within((await screen.findByTestId('project-health'))).getByRole('link', { name: /River project/ })).toBeInTheDocument();
});

it('AC-MV-001 shows the cold empty portfolio instead of a skeleton when disabled empty-ID queries are pending', async () => {
  h.managementViews = true;
  h.reads.portfolioMilestones = pending;
  h.reads.portfolioDelivery = pending;
  renderExec();
  expect(h.projectListEnabled).toBe(true);
  const portfolio = (await screen.findByTestId('project-portfolio-table'));
  expect(within(portfolio).getByText('No active delivery projects')).toBeInTheDocument();
  expect(within(portfolio).queryByTestId('liststate-loading')).toBeNull();
});

it('AC-MV-001 keeps the portfolio loading while its enabled project list is still pending', async () => {
  h.managementViews = true;
  h.projectListPending = true;
  renderExec();
  expect(within((await screen.findByTestId('project-portfolio-table'))).getByTestId('liststate-loading')).toBeInTheDocument();
});

it('AC-2077 finance company-home overdue rows keep the existing list destination as real links', async () => {
  h.reads.salesInvoices = ok([invoice]);
  renderFinance();

  const link = await screen.findByRole('link', { name: 'Open overdue invoice for Client One' });
  expect(link).toHaveAttribute('href', '/finance/receivables?overdue=true');
  await userEvent.click(link);
  expect(screen.getByTestId('dashboard-location')).toHaveTextContent('/finance/receivables?overdue=true');
});

describe('company home loading gates: one read pending', () => {
  it('the management pack still loading holds only Invoiced and Left to bill; Contract on hand, Project health and Owed to us show', async () => {
    h.reads.pack = pending;
    renderExec();
    expect(tile('Contract on hand')).toHaveTextContent('$8M');
    expect(within(tile('Invoiced')).getByTestId('kpi-skeleton')).toBeInTheDocument();
    expect(within((await screen.findByTestId('project-health'))).getByRole('link', { name: /River project/ })).toBeInTheDocument();
    expect((await screen.findByTestId('owed-to-us'))).toHaveTextContent('$40K');
  });

  it('client invoices still loading hold only Owed to us; the figures band and the supplier side show', async () => {
    h.reads.invoices = pending;
    renderExec();
    expect(tile('Contract on hand')).toHaveTextContent('$8M');
    expect(tile('Invoiced')).toHaveTextContent('$1.2M');
    expect(within((await screen.findByTestId('owed-to-us'))).getAllByTestId('liststate-loading').length).toBeGreaterThan(0);
    expect(screen.getByTestId('owed-to-suppliers')).toHaveTextContent('No supplier invoice to pay');
  });

  it('the dashboard read still loading holds Contract on hand and Project health; Invoiced shows', () => {
    h.reads.dashboard = pending;
    renderExec();
    expect(within(tile('Contract on hand')).getByTestId('kpi-skeleton')).toBeInTheDocument();
    expect(tile('Invoiced')).toHaveTextContent('$1.2M');
  });
});

describe('company home loading gates: one read failed', () => {
  it('a failed management pack says so on Invoiced (never blank, never $0); the other figures show', async () => {
    h.reads.pack = failed;
    renderExec();
    expect(tile('Invoiced')).toHaveTextContent('Could not be loaded');
    expect(tile('Invoiced')).not.toHaveTextContent('$0');
    expect(tile('Contract on hand')).toHaveTextContent('$8M');
    expect((await screen.findByTestId('owed-to-us'))).toHaveTextContent('$40K');
  });

  it('a failed dashboard read says so on Contract on hand and in Project health; Invoiced and Owed to us show', async () => {
    h.reads.dashboard = failed;
    renderExec();
    expect(tile('Contract on hand')).toHaveTextContent('Could not be loaded');
    expect(within((await screen.findByTestId('project-health'))).getByText('Project health could not be loaded.')).toBeInTheDocument();
    expect(tile('Invoiced')).toHaveTextContent('$1.2M');
    expect((await screen.findByTestId('owed-to-us'))).toHaveTextContent('$40K');
  });

  it('#2431 a first dashboard read that failed shows the failure in Project health, not endless loading rows, while the page gate is shut', async () => {
    h.reads.dashboard = failed;
    renderGated(false, 'overview');
    const health = await screen.findByTestId('project-health');
    const failure = within(health).getByRole('alert');
    expect(failure).toHaveTextContent('Project health could not be loaded.');
    expect(within(failure).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(within(health).queryByTestId('liststate-loading')).toBeNull();
  });

  it('failed client invoices say so in Owed to us; the figures band and the supplier side show', async () => {
    h.reads.invoices = failed;
    renderExec();
    expect((await screen.findByTestId('owed-to-us'))).toHaveTextContent('Invoices could not be loaded.');
    expect(tile('Contract on hand')).toHaveTextContent('$8M');
    expect(screen.getByTestId('owed-to-suppliers')).toHaveTextContent('No supplier invoice to pay');
  });
});

describe('company home states keep the filled structure', () => {
  it('a failed dashboard read keeps Known margin as a figure with Retry in the Project health header', () => {
    h.reads.dashboard = failed;
    renderExec();
    const margin = screen.getByTestId('health-known-margin');
    expect(margin).toHaveTextContent('Known margin on billed work');
    expect(within(margin).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(within(band()).queryByText('Known margin')).not.toBeInTheDocument();
    expect(within(band()).getAllByText('Could not be loaded')).toHaveLength(1);
  });

  it('the failed tile is one line: its message and Retry sit together', () => {
    h.reads.dashboard = failed;
    renderExec();
    const failedTile = screen.getByTestId('figure-error-contract-on-hand');
    expect(within(failedTile).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(failedTile).toHaveTextContent(/Could not be loaded.*Retry/);
  });

  it('Project health loads as rows, not four short lines, so the column keeps its height', async () => {
    h.reads.dashboard = pending;
    renderExec();
    const health = (await screen.findByTestId('project-health'));
    expect(health.querySelector('[data-skeleton-shape="rows"]')).not.toBeNull();
  });
});

describe('#3490 the plan chart and the project health table wait for the first data', () => {
  // The focused layout keeps the plan card inside Analysis, which draws its body only when opened.
  const openAnalysis = async () => {
    await userEvent.click(screen.getByText('Analysis'));
    expect(screen.getByText('Plan vs actual')).toBeInTheDocument();
  };

  it('before the gate opens, the plan card holds its loading shape and the chart is not rendered', async () => {
    renderGated(false, 'focused');
    await openAnalysis();
    const plan = screen.getByRole('heading', { name: 'Plan vs actual' }).closest('[data-card-surface="framed"]') as HTMLElement;
    expect(within(plan).getByTestId('liststate-loading')).toHaveAttribute('aria-busy', 'false');
    // The same chart-shaped placeholder the card already uses while its read is pending.
    expect(plan.querySelector('[data-skeleton-shape="chart"]')).not.toBeNull();
    expect(screen.queryByText('No projects to compare yet')).toBeNull();
  });

  it('after the gate opens, the same card draws the plan chart', async () => {
    renderGated(true, 'focused');
    await openAnalysis();
    expect(await screen.findByText('No projects to compare yet')).toBeInTheDocument();
    const plan = screen.getByRole('heading', { name: 'Plan vs actual' }).closest('[data-card-surface="framed"]') as HTMLElement;
    expect(within(plan).queryByTestId('liststate-loading')).toBeNull();
  });

  it('before the gate opens, project health holds its row placeholder and its table is not rendered', async () => {
    renderGated(false, 'overview');
    const health = (await screen.findByTestId('project-health'));
    expect(health.querySelector('[data-skeleton-shape="rows"]')).not.toBeNull();
    expect(within(health).getByTestId('liststate-loading')).toHaveAttribute('aria-busy', 'false');
    expect(within(health).queryByRole('link', { name: /River project/ })).toBeNull();
  });

  it('after the gate opens, project health draws its table', async () => {
    renderGated(true, 'overview');
    expect(within((await screen.findByTestId('project-health'))).getByRole('link', { name: /River project/ })).toBeInTheDocument();
  });
});

describe('AC-PCI-E2E / AC-WCI-060 phone check-ins waiting entry on CompanyDashboard', () => {
  it('AC-2818-003 reuses the waiting list without a separate check-in request', async () => {
    h.checkInRequests.mockClear();
    renderRole('Finance', false);
    await waitFor(() => expect(screen.getByRole('region', { name: 'Company figures' })).toBeInTheDocument());
    expect(h.checkInRequests).not.toHaveBeenCalled();
  });

  it('eligible role Admin renders positive count linking to /crews and navigates to the exact existing destination', async () => {
    h.checkIns = { status: 'success', count: 1 };
    renderAdmin();

    const link = await screen.findByRole('link', { name: /1 check-in waiting for your decision/i });
    expect(link).toHaveAttribute('href', '/crews');
    await userEvent.click(link);
    expect(screen.getByTestId('dashboard-location')).toHaveTextContent('/crews');
  });

  it('eligible role Executive renders plural count when multiple requests wait', async () => {
    h.checkIns = { status: 'success', count: 2 };
    renderExec();

    const link = await screen.findByRole('link', { name: /2 check-ins waiting for your decision/i });
    expect(link).toHaveAttribute('href', '/crews');
  });

  it('mounts check-ins waiting row across both overview and focused layouts for eligible role', async () => {
    h.checkIns = { status: 'success', count: 1 };

    localStorage.setItem('home-layout', 'focused');
    const { unmount } = renderAdmin();
    expect(await screen.findByRole('link', { name: /check-in.*waiting for your decision/i })).toBeInTheDocument();
    unmount();

    localStorage.setItem('home-layout', 'overview');
    renderAdmin();
    expect(await screen.findByRole('link', { name: /check-in.*waiting for your decision/i })).toBeInTheDocument();
  });

  it('zero count safely omits check-ins waiting row and displays no dummy count', async () => {
    h.checkIns = { status: 'success', count: 0 };
    renderAdmin();

    await waitFor(() => expect(screen.getByTestId('check-in-probe')).toHaveTextContent('success'));
    expect(screen.getByTestId('check-in-probe')).toHaveAttribute('data-count', '0');

    expect(screen.queryByText(/check-in.*waiting for your decision/i)).not.toBeInTheDocument();
  });

  it('unknown / pending check-in read safely omits the row without breaking dashboard', () => {
    h.checkIns = { status: 'pending', count: 0 };
    renderAdmin();

    expect(screen.getByTestId('check-in-probe')).toHaveTextContent('pending');
    expect(screen.queryByText(/check-in.*waiting for your decision/i)).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Company figures' })).toBeInTheDocument();
  });

  it('error on check-in read is safely handled without displaying dummy counts or throwing', async () => {
    h.checkIns = { status: 'error', count: 0 };
    renderAdmin();

    await waitFor(() => expect(screen.getByTestId('check-in-probe')).toHaveTextContent('error'));

    expect(screen.queryByText(/check-in.*waiting for your decision/i)).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Company figures' })).toBeInTheDocument();
  });

  it('Finance sees a check-in pointer when the caller-scoped read authorizes a decision', async () => {
    h.checkIns = { status: 'success', count: 1 };
    renderFinance();
    expect(await screen.findByRole('link', { name: /1 check-in waiting for your decision/i })).toHaveAttribute('href', '/crews');
  });

  it('Finance sees no check-in pointer when the caller-scoped read returns no decisions for them', async () => {
    h.checkIns = { status: 'success', count: 0 };
    renderFinance();

    await waitFor(() => expect(screen.getByTestId('check-in-probe')).toHaveTextContent('success'));
    expect(screen.getByTestId('check-in-probe')).toHaveAttribute('data-count', '0');

    expect(screen.queryByText(/check-in.*waiting for your decision/i)).not.toBeInTheDocument();
  });
});

/**
 * Story 11.1 (epic-ux-hub-order): the director dashboard shows what waits, then what is off
 * track, then the figures. Order asserted on both home layouts; the calm empty line; the
 * lower-bound "4+" waiting count when a source is missing (E11-REQ-01..04, E11-REQ-17).
 */
import React from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { WorkOrderRow } from '@/src/lib/db/workOrders';
import type { ApprovalPopulationEntry } from '@/src/lib/selectors/approvals';
import { CompanyDashboard } from './CompanyDashboard';

type WorkOrderFixture = Pick<WorkOrderRow, 'id' | 'wo_number' | 'title' | 'status'> & {
  project_id?: WorkOrderRow['project_id'];
  project_name?: string | null;
};

const h = vi.hoisted(() => ({
  workOrders: {
    data: [] as WorkOrderFixture[] | undefined,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  needs: {} as Record<string, unknown>,
  role: 'Executive' as 'Executive' | 'Admin' | 'Finance',
  managementViews: false,
}));

vi.mock('@/src/hooks/useWorkInHand', () => ({
  useWorkInHand: () => ({ rows: [], facts: { orgCurrency: 'USD', monthlyCapacity: null }, isLoading: false, isError: false, isSuccess: true, error: null, refetch: () => Promise.resolve() }),
  useWorkInHandCapacity: () => ({ data: undefined, isLoading: false, isError: false, isSuccess: true, refetch: () => Promise.resolve() }),
}));

vi.mock('@/src/hooks/useWorkOrders', () => ({
  useOpenWorkOrdersForHome: () => h.workOrders,
}));

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: h.role, realRole: h.role }),
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: h.role }),
}));

vi.mock('@/src/hooks/useOrgSwitch', async (original) => ({ ...(await original<typeof import('@/src/hooks/useOrgSwitch')>()), useOrgSwitch: () => ({ data: h.managementViews }) }));

vi.mock('@/src/components/dashboard/restructure/useCompanyFigures', () => ({
  useCompanyFigures: () => ({
    dashboard: {
      active_projects: 2,
      active_delivery_projects: 2,
      risk_unchecked_projects: 0,
      projects_by_status: [{ status: 'Ongoing Project', count: 2 }],
      procurements_by_status: [],
      top_projects: [],
      attention_projects: [
        { id: 'p1', name: 'River project', short_name: null, client_name: null, contract_value: 100, currency: 'USD', budget: null, spent: null, actual_complete: true, actual_currency: 'USD', budget_currency: 'USD', status: 'Ongoing Project', attention_signals: 1, overdue_items: 2, overdue_tasks: 2, overdue_milestones: 1, overdue_invoices: 0, waiting_approvals: 0, over_budget: false, budget_used_ratio: null },
      ],
    },
    today: [{ id: 'contract-on-hand', label: 'Contract on hand', value: '$1,000', amounts: [{ currency: 'USD', amount: 1_000 }], href: '/projects' }],
    period: [],
    invoicedTrend: [],
    collectedByMonth: [],
    trendInvoicedByMonth: [],
    figureStatus: () => ({ pending: false, error: false, retry: vi.fn() }),
    dashboardPending: false,
    dashboardError: false,
    periodPending: false,
    periodError: false,
    todayPending: false,
    todayError: false,
    pipelinePending: false,
    pipelineError: false,
    trendPending: false,
    trendError: false,
    isEmpty: false,
    organizationToday: '2026-11-22',
    winRateRange: { from: '2026-01-01', to: '2026-12-31' },
    receivables: undefined,
    payables: undefined,
    receivablesPending: false,
    receivablesError: false,
    payablesPending: false,
    payablesError: false,
    leftToBillByProject: [],
    collectedPending: false,
    todayRetry: vi.fn(),
    periodRetry: vi.fn(),
    dashboardRetry: vi.fn(),
    pipelineRetry: vi.fn(),
    trendRetry: vi.fn(),
  }),
}));

vi.mock('@/src/components/dashboard/restructure/useNeedsYou', () => ({
  useNeedsYou: () => ({ items: [], approvals: [], overdueInvoices: 0, approvalsPending: false, approvalsError: false, isPending: false, isError: false, refetch: vi.fn(), ...h.needs }),
}));
vi.mock('@/src/hooks/useMyTasks', async () => { const { mockHomeTasks } = await import('@/src/test/homeTasks'); return { useHomeTasks: () => mockHomeTasks({ data: [], isPending: false, isError: false, fetchStatus: 'idle', refetch: vi.fn() }, '2026-10-27') }; });
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-22' }));

vi.mock('@/src/components/dashboard/restructure/usePeriod', () => ({
  usePeriod: () => ({
    period: { key: 'month' },
    selectPeriod: vi.fn(),
    setCustomMonth: vi.fn(),
  }),
}));

vi.mock('@/src/hooks/useDashboard', () => ({
  useDashboard: () => ({ data: undefined, isPending: false, isError: false, refetch: vi.fn() }),
  useSalesPipeline: () => ({ data: { stages: [], projects: [] }, isPending: false, isError: false, refetch: vi.fn() }),
  useFinanceBudgetReview: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useWinRate: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
  useLossBreakdown: () => ({ data: undefined, isPending: true, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/src/hooks/useProjectsDelivery', () => ({ useProjectManagementOverview: () => ({ data: [], isPending: false, isError: false }), useProjectsDeliverySummary: () => ({ data: {}, isPending: false, isError: false }),
  useProjectsDelivery: () => ({ data: {}, isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/src/hooks/useFinancePosition', () => ({
  useFinancePosition: () => ({
    position: {
      receivablesAgeing: {},
      payablesAgeing: {},
      overdue: [],
      receivablesUnknownCount: 0,
      receivablesNoDueDateCounts: {},
    },
    isPending: false,
    isError: false,
    retry: vi.fn(),
  }),
}));

vi.mock('@/src/hooks/useErpPurchases', () => ({
  useErpPurchases: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrency: () => 'USD',
  useOrgCurrencyState: () => ({ currency: 'USD', isResolved: true }),
}));

vi.mock('@/src/components/dashboard/hub/company/financeData', () => ({
  useSupplierUnpaid: () => () => null,
  budgetSpendKnown: () => false,
}));

// The dashboard loads its tables and chart cards on use; load them once so the first render settles in a tick.
beforeAll(async () => {
  await Promise.all([import('./ProjectHealthTable'), import('./ProjectPortfolioTable'), import('./FinanceBlocks'), import('./OverviewCards'), import('./FinancesCard')]);
}, 60_000);

function renderDashboard(role: 'Executive' | 'Admin' | 'Finance') {
  h.role = role;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ToastProvider>
          <CompanyDashboard role={role} />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const approval = (n: number) => ({ key: `procurement:p${n}`, kind: 'procurement', createdAt: '2026-11-02T12:00:00Z', row: { id: `p${n}`, title: `Order ${n}`, requested_by: { full_name: 'Dana Ruiz' }, total_value: 3400, currency: 'USD' } } as unknown as ApprovalPopulationEntry);
const followUp = { id: 'overdue-invoices', label: 'client invoices overdue', href: '/finance/receivables?overdue=true', count: 7, tone: 'lost' as const };

/** The element for a locator, so tests can compare document order. */
const el = (locator: () => HTMLElement) => locator();
const precedes = (a: HTMLElement, b: HTMLElement) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
const inOrder = (...locs: Array<() => HTMLElement>) => {
  const els = locs.map(el);
  for (let i = 1; i < els.length; i++) {
    expect(precedes(els[i - 1], els[i])).toBe(true);
  }
};

beforeEach(() => {
  localStorage.removeItem('home-layout');
  h.workOrders = { data: [], isPending: false, isError: false, refetch: vi.fn() };
  h.needs = {};
  h.managementViews = false;
});

describe('director dashboard order (E11-REQ-01, overview layout)', () => {
  it('shows the figures, project health beside Menunggu Anda, then the cards, then the list links', async () => {
    h.managementViews = true;
    h.needs = { items: [followUp], approvals: [approval(1)], availableApprovals: [approval(1)] };
    // The table is a lazy chunk: load it first so the default wait only covers the render.
    await Promise.all([import('./ProjectHealthTable'), import('./ProjectPortfolioTable')]);
    renderDashboard('Executive');
    // The health table and the portfolio load as their own chunks: let them settle before comparing order.
    const health = await screen.findByTestId('project-health');
    const portfolio = await screen.findByTestId('project-portfolio-table');

    inOrder(
      () => screen.getByRole('region', { name: 'Company figures' }),
      () => health,
      () => screen.getByTestId('waits-on-you'),
      () => screen.getByTestId('billing'),
      () => screen.getByTestId('finances'),
      () => screen.getByRole('heading', { level: 2, name: 'Purchasing by stage' }),
      () => screen.getByTestId('sales-overview'),
      () => screen.getByTestId('work-orders-tile'),
      () => screen.getByTestId('dashboard-work-in-hand'),
      () => portfolio,
    );
    // E11-REQ-02: a waiting row keeps its link to the fix (the follow-up rows sit under their tab).
    const queue = screen.getByTestId('waits-on-you');
    await userEvent.click(within(queue).getByRole('tab', { name: /Follow-up work/ }));
    expect(within(queue).getByRole('link', { name: /7 client invoices overdue/ })).toHaveAttribute('href', '/finance/receivables?overdue=true');
  });

  it('holds the same order for the Admin role', async () => {
    h.needs = { items: [followUp], approvals: [approval(1)], availableApprovals: [approval(1)] };
    renderDashboard('Admin');
    inOrder(
      () => screen.getByRole('region', { name: 'Company figures' }),
      () => screen.getByTestId('project-health'),
      () => screen.getByTestId('waits-on-you'),
      () => screen.getByTestId('billing'),
    );
  });
});

describe('director dashboard order (E11-REQ-01, focused layout)', () => {
  it('shows the waiting block, the off-track list, then the figures and cards', async () => {
    h.managementViews = true;
    h.needs = { items: [followUp], approvals: [approval(1)], availableApprovals: [approval(1)] };
    localStorage.setItem('home-layout', 'focused');
    renderDashboard('Executive');
    const portfolio = await screen.findByTestId('project-portfolio-table');
    inOrder(
      () => screen.getByTestId('waits-on-you'),
      () => screen.getByTestId('project-rows'),
      () => screen.getByRole('region', { name: 'Company figures' }),
      () => portfolio,
      () => screen.getByTestId('work-orders-tile'),
      () => screen.getByTestId('dashboard-work-in-hand'),
    );
  });
});

describe('empty waiting (E11-REQ-03)', () => {
  it('nothing waits: one calm line, not a frame', () => {
    renderDashboard('Executive');
    const waits = screen.getByTestId('waits-on-you');
    expect(waits.tagName).toBe('P');
    expect(waits.closest('[data-card-surface]')).toBeNull();
    expect(waits).toHaveTextContent('Nothing waits on you.');
  });
});

describe('partial waiting count (E11-REQ-04)', () => {
  it('a missing waiting source marks each column count as a lower bound, not a final figure', () => {
    h.needs = { items: [{ ...followUp, count: 1 }], approvals: [approval(1), approval(2), approval(3)], availableApprovals: [approval(1), approval(2), approval(3)], isPending: true };
    renderDashboard('Executive');
    expect(screen.queryByTestId('waits-count')).toBeNull();
    expect(screen.getByRole('tab', { name: /To decide.*at least 3/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Follow-up work.*at least 1/ })).toBeInTheDocument();
  });

  it('every source finished shows exact column counts', () => {
    h.needs = { items: [{ ...followUp, count: 1 }], approvals: [approval(1), approval(2), approval(3)], availableApprovals: [approval(1), approval(2), approval(3)] };
    renderDashboard('Executive');
    expect(screen.getByRole('tab', { name: /To decide\s*3$/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Follow-up work\s*1$/ })).toBeInTheDocument();
  });
});

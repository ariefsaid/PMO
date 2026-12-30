import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

vi.mock('@/src/components/dashboard/restructure/useCompanyFigures', () => ({
  useCompanyFigures: () => ({
    dashboard: {
      active_projects: 2,
      active_delivery_projects: 2,
      risk_unchecked_projects: 0,
      projects_by_status: [{ status: 'Ongoing Project', count: 2 }],
      procurements_by_status: [],
      top_projects: [],
      attention_projects: [],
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


const approval = { key: 'procurement:p1', kind: 'procurement', createdAt: '2026-11-02T12:00:00Z', row: { id: 'p1', title: 'Site lighting', requested_by: { full_name: 'Dana Ruiz' }, total_value: 3400, currency: 'USD' } } as unknown as ApprovalPopulationEntry;
const followUp = { id: 'overdue-invoices', label: 'client invoices overdue', href: '/finance/receivables?overdue=true', count: 7, tone: 'lost' };

/** #3568: the Home queue splits decisions from follow-up work and states a total only when every contributing read has finished. */
describe('CompanyDashboard queue groups', () => {
  beforeEach(() => { localStorage.removeItem('home-layout'); h.workOrders = { data: [], isPending: false, isError: false, refetch: vi.fn() }; h.needs = {}; });

  it('a procurement approval names its project beside who asked, so two similar titles read apart', async () => {
    const named = { ...approval, row: { ...(approval as unknown as { row: object }).row, project: { name: 'Harbour Upgrade', short_name: 'Harbour', code: 'HU' } } } as unknown as ApprovalPopulationEntry;
    h.needs = { items: [followUp], approvals: [named], availableApprovals: [named] };
    renderDashboard('Executive');
    const queue = await screen.findByTestId('waits-on-you');
    expect(within(queue).getByRole('link', { name: /Site lighting/ })).toHaveTextContent('Harbour · Dana Ruiz');
  });

  it('six decisions with four shown say so and open the whole list', async () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ ...approval, key: `procurement:p${i}`, row: { ...(approval as unknown as { row: object }).row, id: `p${i}`, title: `Order ${i}` } })) as unknown as ApprovalPopulationEntry[];
    h.needs = { items: [followUp], approvals: six, availableApprovals: six };
    renderDashboard('Executive');
    const queue = await screen.findByTestId('waits-on-you');
    expect(within(queue).getAllByTestId('approval-item')).toHaveLength(4);
    const more = within(queue).getByTestId('approval-items-more');
    expect(more).toHaveTextContent('Showing 4 of 6');
    expect(within(more).getByRole('link')).toHaveAttribute('href', '/approvals');
    expect(more).toHaveTextContent('2 more in Approvals');
  });

  it('a mixed queue shows the entry total, the split line and two tabs; every approval and follow-up destination stays reachable', async () => {
    h.needs = { items: [followUp], approvals: [approval], availableApprovals: [approval] };
    renderDashboard('Executive');
    const queue = await screen.findByTestId('waits-on-you');
    expect(within(queue).getByTestId('waits-total')).toHaveTextContent('8 entries in total');
    expect(within(queue).getByTestId('waits-strip')).toHaveTextContent('1 to decide · 7 follow-up');
    expect(within(queue).getByTestId('waits-strip')).not.toHaveTextContent('your own');
    expect(within(queue).getByText('How this is counted')).toBeInTheDocument();
    expect(within(queue).getByRole('tab', { name: /To decide\s*1/ })).toBeInTheDocument();
    expect(within(queue).getByRole('tab', { name: /Follow-up work\s*7/ })).toBeInTheDocument();
    expect(within(queue).queryByText(/Longest waiting/)).toBeNull();
    expect(within(queue).getByRole('link', { name: /Site lighting/ })).toHaveAttribute('href', '/procurement/p1');
    expect(within(queue).getByRole('link', { name: 'All 1 approvals' })).toHaveAttribute('href', '/approvals');
    await userEvent.click(within(queue).getByRole('tab', { name: /Follow-up work/ }));
    expect(within(queue).getByRole('link', { name: /7 client invoices overdue/ })).toHaveAttribute('href', '/finance/receivables?overdue=true');
  });

  it('a follow-up source still loading keeps the known total as a lower bound and marks the group counts as at least', async () => {
    h.needs = { items: [followUp], approvals: [approval], availableApprovals: [approval], isPending: true };
    renderDashboard('Executive');
    const queue = await screen.findByTestId('waits-on-you');
    // E11-REQ-04: a missing waiting source shows the known count as a lower bound ("8+"), never a final-looking total.
    expect(within(queue).getByTestId('waits-breakdown')).toHaveTextContent('may rise');
    expect(within(queue).getByRole('tab', { name: /Follow-up work.*at least 7/ })).toBeInTheDocument();
  });

  it('a failed follow-up source marks the counts as a lower bound too', async () => {
    h.needs = { items: [followUp], approvals: [approval], availableApprovals: [approval], isError: true };
    renderDashboard('Executive');
    const queue = await screen.findByTestId('waits-on-you');
    expect(within(queue).getByRole('tab', { name: /To decide.*at least 1/ })).toBeInTheDocument();
  });

  it('a lone approval with no follow-up work is one compact list with no tabs', async () => {
    h.needs = { approvals: [approval], availableApprovals: [approval] };
    renderDashboard('Executive');
    const queue = await screen.findByTestId('waits-on-you');
    expect(within(queue).queryByRole('tab')).toBeNull();
    expect(within(queue).getByRole('link', { name: /Site lighting/ })).toBeInTheDocument();
  });
  it('E11-REQ-04: a missing source is named in the helper line, not a generic sentence', async () => {
    h.needs = { items: [followUp], approvals: [approval], availableApprovals: [approval], approvalsPendingKinds: ['expense'] };
    renderDashboard('Executive');
    const queue = await screen.findByTestId('waits-on-you');
    const line = within(queue).getByTestId('waits-breakdown');
    expect(line).toHaveTextContent('Expense claims not loaded yet, so the count may rise.');
    expect(line).not.toHaveTextContent('Some sources');
  });

  it('E11-REQ-04: a failed follow-up read is named too', async () => {
    h.needs = { items: [followUp], approvals: [approval], availableApprovals: [approval], isError: true };
    renderDashboard('Executive');
    const queue = await screen.findByTestId('waits-on-you');
    expect(within(queue).getByTestId('waits-breakdown')).toHaveTextContent('Follow-up work not loaded yet, so the count may rise.');
  });

  it('E11-REQ-03: nothing waiting is one calm line with a check icon and the link to all approvals, no card', async () => {
    h.needs = { items: [], approvals: [], availableApprovals: [] };
    renderDashboard('Executive');
    const line = await screen.findByTestId('waits-on-you');
    expect(line.tagName).toBe('P');
    expect(line).toHaveTextContent('Nothing waits on you.');
    expect(line.querySelector('svg')).not.toBeNull();
    expect(within(line).getByRole('link', { name: 'All approvals' })).toHaveAttribute('href', '/approvals');
    expect(line.className).not.toMatch(/bg-waiting-surface/);
  });
});

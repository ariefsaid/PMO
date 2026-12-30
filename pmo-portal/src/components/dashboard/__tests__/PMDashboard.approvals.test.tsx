/**
 * Ported from the pre-restructure PMDashboard.test.tsx "N15: combined approvals tile = approvable PRs (1)
 * + timesheets (2) = 3, links to /approvals" (baseline fa511c382). The recomposed PM hub splits the
 * same queue into an all-approvals doorway and a team-timesheets doorway, with 3 total approvals
 * (1 request and 2 timesheets) and 2 timesheets. The REAL
 * useNeedsYou runs here; only the network seams are stubbed, so the count is the hook's own arithmetic.
 */
import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { expenseClaimsAwaitingKey } from '@/src/hooks/approvalsQueryKeys';
import { acceptancesAwaitingConfirmationKey } from '@/src/hooks/useWorkOrderAcceptances';
import { waitingDecisionsKey, decisionStandingKey } from '@/src/hooks/useWaitingDecisions';
import { orgSwitchKey } from '@/src/hooks/useOrgSwitch';

const h = vi.hoisted(() => ({
  procurements: [] as unknown[],
  timesheetsAwaiting: [] as Array<{ id: string; entries: Array<{ hours: number }> }>,
  steps: [] as unknown[],
  /** The database functions the PM home must NOT ask a second time: the home snapshot already carries their answers. */
  secondReads: { pmProjects: 0, budgetPositions: 0 },
}));

const project = {
  id: 'p1', name: 'Project One', short_name: null, status: 'Ongoing Project', client_name: 'Acme Works',
  contract_value: 100_000, currency: 'USD', budget: 100_000, spent: 10_000, actual_currency: 'USD',
  actual_complete: true, budget_currency: 'USD', actual_coverage_count: 1, actual_coverage_total: 1,
  realized_margin: 5_000, realized_margin_pct: 0.05, contract_remaining: 90_000,
};

vi.mock('@/src/hooks/useMedicalRelease', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/hooks/useMedicalRelease')>()), useMedicalReleases: () => ({ data: [], isPending: false, isError: false, refetch: () => undefined }) }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'pm-1', org_id: 'org-1' }, role: 'Project Manager' }),
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: 'Project Manager', realRole: 'Project Manager' }),
}));
vi.mock('@/src/hooks/useMaterialRequests', () => ({ useWaitingForMe: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useProcurements', async () => (await import('@/src/test/supplierTotalsFromRows')).withSupplierTotals({
  useProcurements: () => ({ data: h.procurements, isPending: false, isError: false, refetch: () => Promise.resolve() }),
}));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useTimesheetsAwaitingApproval: () => ({ data: h.timesheetsAwaiting, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/lib/db/timesheetTransition', () => ({
  listTimesheetsAwaitingApproval: () => Promise.resolve(h.timesheetsAwaiting),
}));
vi.mock('@/src/lib/db/dashboard', () => ({
  getExecutiveDashboard: () => Promise.resolve({ projects_at_risk: 0 }),
  getFinanceBudgetReview: () => Promise.resolve([]),
  getPMDashboardProjects: () => { h.secondReads.pmProjects += 1; return Promise.resolve([project]); },
}));
vi.mock('@/src/hooks/useWorkOrderBilling', () => ({
  useUnbilledWorkOrders: () => ({ data: { totals: [], incompleteCount: 0 }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useInvoicesAwaitingViewer', () => ({
  useInvoicesAwaitingViewer: () => ({ rows: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useMyTasks', async () => { const { mockHomeTasks } = await import('@/src/test/homeTasks'); return { useHomeTasks: () => mockHomeTasks({ data: [], isPending: false, isError: false, refetch: vi.fn() }, '2026-10-27') }; });
vi.mock('@/src/hooks/useTimesheets', () => ({ useTimesheets: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({
  useProjectsDelivery: () => ({ data: {}, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProject: () => ({ data: { pmo_project_number: 'PRJ-26-0001' }, isPending: false, isError: false }),
  // #1890: the project area reads its number from ONE batched request for the visible cards.
  useProjectNumbers: () => ({ data: { p1: 'PRJ-26-0001' }, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/lib/db/waitingDecisions', () => ({
  listWaitingDecisions: () => Promise.resolve([]),
  hasDecisionStanding: () => Promise.resolve(false),
}));
// test/setup.ts holds the two database reads behind the shared waiting list idle, but its partial mock
// omits the real cache-key factories — and this file seeds the canonical cache with them. Keep the real
// exports and re-hold only the two reads idle, so the aggregator still runs against a still shared list.
vi.mock('@/src/hooks/useWaitingDecisions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/hooks/useWaitingDecisions')>()),
  useDatabaseWaiting: () => ({ data: [], isPending: false, isError: false, refetch: () => undefined }),
  useDecisionStanding: () => ({ data: false, isPending: false, isError: false }),
}));
vi.mock('@/src/lib/repositories/leave', () => ({
  leaveRepository: {
    settings: () => Promise.resolve({ enabled: false, approver_role: null }),
    visible: () => Promise.resolve([]),
  },
}));
vi.mock('@/src/lib/repositories/phoneCheckIn', () => ({
  phoneCheckInRepository: {
    requests: () => Promise.resolve([]),
  },
}));
vi.mock('@/src/lib/repositories', async () => {
  const dash = await import('@/src/lib/db/dashboard');
  return {
  repositories: {
    // The dashboard repository delegates to the mocked DAL above.
    dashboard: {
      executive: () => dash.getExecutiveDashboard(),
      financeBudgetReview: () => dash.getFinanceBudgetReview(),
      pmProjects: () => dash.getPMDashboardProjects(),
    },
    revenue: { listInvoices: () => Promise.resolve([]), listOverdueInvoiceFacts: () => Promise.resolve([]) },
    expenseClaim: { list: () => Promise.resolve({ rows: [] }), routes: () => Promise.resolve([]) },
    task: { list: () => Promise.resolve([]), listDueRows: () => Promise.resolve([]) },
    projectMoney: {
      budgetPositions: () => { h.secondReads.budgetPositions += 1; return Promise.resolve({
        p1: {
          projectId: 'p1', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '100000.00',
          spent: '10000.00', openCommitment: '0.00', consumption: '10000.00', complete: true, usedRatio: '0.1', usedPercent: '10',
          consumptionVariance: '-90000.00', riskEligible: true, atRisk: false,
        },
      }); },
    },
    imprest: { listAwaitingImprest: () => Promise.resolve({ plans: [], replenishments: [] }) },
    billingStages: { waitingSteps: () => Promise.resolve(h.steps) },
    workOrderAcceptance: { listAwaitingConfirmation: () => Promise.resolve([]) },
  },
};
});

import { PMDashboard } from '../PMDashboard';

vi.mock("@/src/lib/db/homeNeeds", async () => {
  const { homeNeedsSnapshot } = await import("@/src/test/homeNeedsSnapshot");
  return { readHomeNeeds: () => Promise.resolve(homeNeedsSnapshot({
    pmProjects: [project], billingSteps: h.steps,
    approvals: [
      ...h.procurements.map((row) => ({ key: `procurement:${(row as { id: string }).id}`, kind: "procurement", createdAt: "2026-10-20", row })),
      ...h.timesheetsAwaiting.map((row) => ({ key: `timesheets:${row.id}`, kind: "timesheets", createdAt: "2026-10-20", row })),
    ],
  }, [], { procurement: h.procurements.length, timesheets: h.timesheetsAwaiting.length })) };
});

const renderDashboard = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(waitingDecisionsKey('org-1', 'pm-1'), []);
  client.setQueryData(decisionStandingKey('org-1', 'pm-1'), false);
  client.setQueryData(['leave-settings', 'org-1'], { enabled: false, approver_role: null });
  client.setQueryData(orgSwitchKey('org-1', 'modulePeopleCrews'), true);
  client.setQueryData(acceptancesAwaitingConfirmationKey('org-1', 'pm-1'), []);
  client.setQueryData(['imprest-awaiting', 'org-1'], { plans: [], replenishments: [] });
  client.setQueryData(expenseClaimsAwaitingKey('org-1'), []);

  return render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{
        currentUser: { id: 'pm-1', org_id: 'org-1' },
        role: 'Project Manager',
      } as AuthContextValue}>
        <MemoryRouter><PMDashboard /></MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  h.secondReads.pmProjects = 0;
  h.secondReads.budgetPositions = 0;
  h.steps = [];
  h.procurements = [
    // Approvable: requested by someone else on the PM's project.
    { id: 'pr1', project_id: 'p1', status: 'Requested', requested_by_id: 'someone-else', approvalRoute: null, title: 'Inverter spares' },

  ];
  h.timesheetsAwaiting = [
    { id: 't1', entries: [{ hours: 8 }] },
    { id: 't2', entries: [{ hours: 4 }] },
  ];
});

describe('PMDashboard approvals queue (ported N15)', () => {
  it('N15: approvable requests (1) and team timesheets (2) — 3 waiting — each link to their approvals queue', async () => {
    renderDashboard();

    // The real hook resolves its queries asynchronously; allow for a loaded shared machine.
    const requests = await screen.findByRole('link', { name: /^3\s*approvals waiting for you$/i }, { timeout: 5000 });
    expect(requests).toHaveAttribute('href', '/approvals');
    const timesheets = screen.getByRole('link', { name: /^2\s*team timesheets to approve/i });
    expect(timesheets).toHaveAttribute('href', '/approvals?scope=timesheets');

    // Only eligible server rows count; pgTAP owns requester self-exclusion.
    expect(screen.queryByRole('link', { name: /^2\s*approvals waiting for you$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^4\s*approvals waiting for you$/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Procurement approvals — coming soon/i)).not.toBeInTheDocument();
  });

  it('#2886: a billing step waiting on the PM role shows under Waits on you and opens the waiting claim', async () => {
    h.steps = [{ projectId: 'p1', claimId: 'claim-1', daysOver: 0 }];
    renderDashboard();
    const link = await screen.findByRole('link', { name: /billing step waiting on your role/i }, { timeout: 5000 });
    expect(link).toHaveAttribute('href', '/projects/p1/billing?open=claim-1&openType=billingClaim');
  });

  it('AC-SL-A-001: nothing waiting → no approvals doorway', async () => {
    h.procurements = [];
    h.timesheetsAwaiting = [];
    renderDashboard();

    expect(await screen.findByRole('link', { name: /Project One/ }, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^\d+ approvals? waiting for you$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^\d+ team timesheets? to approve$/i })).not.toBeInTheDocument();
  });

  it('the PM home takes its projects and budget positions from the home snapshot, not a second call of the same database functions', async () => {
    renderDashboard();
    expect(await screen.findByRole('link', { name: /Project One/ }, { timeout: 5000 })).toBeInTheDocument();
    expect(h.secondReads).toEqual({ pmProjects: 0, budgetPositions: 0 });
  });

  it('CLS: holds the approvals line open while the queue loads, so the cards below do not jump', () => {
    renderDashboard();
    const waits = within(screen.getByTestId('waits-on-you')).getAllByTestId('liststate-loading')[0];
    expect(waits.querySelectorAll('[data-skeleton-shape="items"] > *').length).toBeGreaterThan(0);
  });
});

/**
 * AC-IXD-DASH-W5-C2A — Projects page at-risk filter + URL param read-on-mount
 *
 * Tests:
 * 1. ?filter=at-risk on mount sets the at-risk filter (shows spent/budget >= 0.9 actives only)
 * 2. Honest empty state when no projects are at risk
 * 3. Backward-compatible: no param => default behavior unchanged
 * 4. ?filter=Ongoing sets Ongoing tab
 * 5. ?filter=My+Projects sets My Projects tab
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { Role } from '@/src/auth/AuthContext';
import type { CanonicalBudgetReading } from '@/src/lib/db/projectMoney';

const { projectsState, myTasksState, deliverySummaryState, projectMoneyState } = vi.hoisted(() => ({
  projectsState: {
    data: null as Array<Record<string, unknown>> | null,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  myTasksState: { data: [] as Array<Record<string, unknown>> },
  deliverySummaryState: {
    data: {} as Record<string, { deliveryPct: number | null; committedSpend: number; budget: number }>,
    isPending: false,
  },
  projectMoneyState: { data: {} as Record<string, unknown>, isPending: false, isError: false, refetch: vi.fn() },
}));

// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useProjectListHealth', async () => {
  const { healthFromMoney } = await import('@/src/test/projectListHealthFromMoney');
  return { useProjectListHealth: () => ({ data: healthFromMoney(projectMoneyState.data, deliverySummaryState.data as never), isPending: false, isError: false, fetchStatus: 'idle', refetch: () => Promise.resolve() }) };
});
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('../../components/ProjectStatusControl', () => ({
  default: () => null,
}));

vi.mock('@/src/hooks/useCompanies', () => ({
  useCompanyOptions: () => ({ data: [], isError: false }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => projectsState,
  useClientCompanies: () => ({ data: [] }),
  useProjectManagers: () => ({ data: [] }),
  useProjectsMilestoneDates: () => ({ data: [], isPending: false }),
  useProjectMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

vi.mock('@/src/hooks/useMyTasks', () => ({
  useMyTasks: () => myTasksState,
}));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({
  useProjectsDelivery: () => ({ data: {} }),
  useProjectsDeliverySummary: () => deliverySummaryState,
}));
vi.mock('@/src/hooks/useProjectsMoneyCollection', () => ({ useProjectsMoneyCollection: () => projectMoneyState }));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'pm-1', org_id: 'org-1' }, role: 'Project Manager' }),
}));

import Projects from '../Projects';

// Projects that test the at-risk threshold (0.9 of budget)
const fixtures = [
  {
    id: 'p1',
    name: 'Safe Project',
    code: 'P-001',
    status: 'Ongoing Project',
    project_manager_id: 'pm-1',
    client_id: 'c1',
    contract_value: 100_000, currency: 'USD',
    budget: 80_000,
    spent: 40_000,   // 50% of budget — NOT at risk
    customer_contract_ref: null,
    client: { id: 'c1', name: 'Acme' },
    pm: { id: 'pm-1', full_name: 'Alice PM' },
  },
  {
    id: 'p2',
    name: 'At Risk Project',
    code: 'P-002',
    status: 'Ongoing Project',
    project_manager_id: 'pm-1',
    client_id: 'c1',
    contract_value: 200_000, currency: 'USD',
    budget: 100_000,
    spent: 95_000,   // 95% of budget — AT RISK
    customer_contract_ref: null,
    client: { id: 'c1', name: 'Acme' },
    pm: { id: 'pm-1', full_name: 'Alice PM' },
  },
  {
    id: 'p3',
    name: 'Exactly At Threshold',
    code: 'P-003',
    status: 'Ongoing Project',
    project_manager_id: 'pm-1',
    client_id: 'c1',
    contract_value: 150_000, currency: 'USD',
    budget: 100_000,
    spent: 90_000,   // exactly 90% of budget — AT RISK (>= 0.9)
    customer_contract_ref: null,
    client: { id: 'c1', name: 'Acme' },
    pm: { id: 'pm-1', full_name: 'Alice PM' },
  },
  {
    id: 'p4',
    name: 'Completed Not At Risk',
    code: 'P-004',
    status: 'Close Out',  // completed — NOT shown in at-risk (active only)
    project_manager_id: 'pm-1',
    client_id: 'c1',
    contract_value: 100_000, currency: 'USD',
    budget: 50_000,
    spent: 49_000,   // 98% but not active
    customer_contract_ref: null,
    client: { id: 'c1', name: 'Acme' },
    pm: { id: 'pm-1', full_name: 'Alice PM' },
  },
  {
    id: 'p5', name: 'Rounded To 90 But Safe', code: 'P-005', status: 'Ongoing Project',
    project_manager_id: 'pm-1', client_id: 'c1', contract_value: 100_000, currency: 'USD',
    customer_contract_ref: null, client: { id: 'c1', name: 'Acme' }, pm: { id: 'pm-1', full_name: 'Alice PM' },
  },
];

const renderWithUrl = (url: string, role: Role = 'Project Manager') =>
  render(
    <ImpersonationProvider realRole={role}>
      <MemoryRouter initialEntries={[url]}>
        <ToastProvider>
          <Projects />
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider>,
  );

const canonicalBudgetPosition = (projectId: string, budget: string, spent: string, usedPercent: string, atRisk: boolean, riskEligible = true): CanonicalBudgetReading => {
  const consumption = Number(budget) * Number(usedPercent) / 100;
  return {
    projectId, ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: budget, spent,
    openCommitment: String(consumption - Number(spent)), consumption: String(consumption), complete: true,
    usedRatio: String(Number(usedPercent) / 100), usedPercent, consumptionVariance: String(consumption - Number(budget)), riskEligible, atRisk,
  };
};

beforeEach(() => {
  // list-working-set-return (#682): the page now reads/writes the Projects view via
  // sessionStorage-backed readProjectView/writeProjectView; clear it so no test leaks a view.
  sessionStorage.clear();
  projectsState.data = fixtures;
  projectsState.isPending = false;
  projectsState.isError = false;
  myTasksState.data = [];
  // Canonical mapped Actual + Active-budget reads for the collection view.
  // p1: 40K/80K = 50% → safe; p2: 95K/100K = 95%; p3: 90K/100K = 90%.
  // p4 is completed and excluded regardless of its money values.
  deliverySummaryState.data = {
    p1: { deliveryPct: null, committedSpend: 40_000, budget: 80_000 },
    p2: { deliveryPct: null, committedSpend: 95_000, budget: 100_000 },
    p3: { deliveryPct: null, committedSpend: 90_000, budget: 100_000 },
    p4: { deliveryPct: null, committedSpend: 49_000, budget: 50_000 },
  };
  deliverySummaryState.isPending = false;
  projectMoneyState.isPending = false;
  projectMoneyState.isError = false;
  projectMoneyState.data = Object.fromEntries([
    ['p1', '40000.00', '80000.00', '50', false, true], ['p2', '95000.00', '100000.00', '95', true, true],
    ['p3', '90000.00', '100000.00', '90', true, true], ['p4', '49000.00', '50000.00', '98', false, false], ['p5', '89500.00', '100000.00', '90', false, true],
  ].map(([id, spent, budget, used, atRisk, eligible]) => [id, {
    actuals: { currency: 'USD', total: spent, asOf: '2026-10-01T00:00:00Z', excludesRestrictedRows: false, categories: [{ category: 'Labor', mapped: true, amount: spent }] },
    activeBudgetAmount: budget, activeBudgetCurrency: 'USD', hasActiveBudget: true,
    budgetPosition: canonicalBudgetPosition(String(id), String(budget), String(spent), String(used), Boolean(atRisk), Boolean(eligible)),
  }]));
});

describe('Projects page — at-risk URL param (AC-IXD-DASH-W5-C2A)', () => {
  it('AC-IXD-DASH-W5-C2A-PROJ-1: ?filter=at-risk selects the at-risk tab on mount', () => {
    renderWithUrl('/projects?filter=at-risk');
    const tab = screen.getByRole('tab', { name: /at.?risk/i });
    expect(tab).toHaveAttribute('aria-selected', 'true');
  });

  it('at-risk labels use the exact canonical predicate, not rounded percentages or status-blind values', () => {
    renderWithUrl('/projects');
    const roundedSafeRow = screen.getByText('Rounded To 90 But Safe').closest('tr');
    const closeOutRow = screen.getByText('Completed Not At Risk').closest('tr');
    expect(roundedSafeRow).not.toHaveTextContent('At risk');
    expect(closeOutRow).not.toHaveTextContent('At risk');
  });

  it('A2: categoryless committed-PO Actual still qualifies for the projects-list at-risk filter', () => {
    projectMoneyState.data = {
      ...projectMoneyState.data,
      p2: { ledgerBasis: 'pmo', actuals: { currency: 'USD', total: '95000.00', asOf: null,
        excludesRestrictedRows: false, complete: true, categories: [] },
        activeBudgetAmount: '100000.00', activeBudgetCurrency: 'USD', hasActiveBudget: true,
        budgetPosition: canonicalBudgetPosition('p2', '100000.00', '95000.00', '95', true) },
    };
    renderWithUrl('/projects?filter=at-risk');
    expect(screen.getByText('At Risk Project')).toBeInTheDocument();
  });

  it('AC-IXD-DASH-W5-C2A-PROJ-2: at-risk filter uses canonical Actual, not stale p.spent', () => {
    renderWithUrl('/projects?filter=at-risk');
    // At risk: p2 (committedSpend/budget = 95%) and p3 (90%) — both active
    expect(screen.getByText('At Risk Project')).toBeInTheDocument();
    expect(screen.getByText('Exactly At Threshold')).toBeInTheDocument();
    // Not at risk: p1 (committedSpend/budget = 50%) — excluded
    expect(screen.queryByText('Safe Project')).not.toBeInTheDocument();
    // Completed even though high committed-spend: p4 excluded (not active)
    expect(screen.queryByText('Completed Not At Risk')).not.toBeInTheDocument();
    // 89.5% rounds to 90 for display but remains below the exact canonical threshold.
    expect(screen.queryByText('Rounded To 90 But Safe')).not.toBeInTheDocument();
  });

  it('renders the empty state for an empty portfolio even when the disabled money query is pending', () => {
    projectsState.data = [];
    projectMoneyState.isPending = true;
    renderWithUrl('/projects?filter=at-risk');
    expect(screen.getByText(/Nothing at risk/i)).toBeInTheDocument();
    expect(screen.queryByTestId('projects-loading')).not.toBeInTheDocument();
  });

  it('AC-IXD-DASH-W5-C2A-PROJ-3: honest empty state when no projects are at risk', () => {
    // All projects safe
    projectsState.data = [fixtures[0]]; // only safe project
    renderWithUrl('/projects?filter=at-risk');
    expect(screen.getByText(/Nothing at risk/i)).toBeInTheDocument();
    expect(screen.getByText(/no confirmed budget-risk signal is showing/i)).toBeInTheDocument();
    expect(screen.getByText(/missing spending or active budget data can't be assessed/i)).toBeInTheDocument();
  });

  it('AC-IXD-DASH-W5-C2A-PROJ-4: backward-compatible — no param keeps default (All for PM)', () => {
    renderWithUrl('/projects');
    const allTab = screen.getByRole('tab', { name: /^all( \d+)?$/i });
    expect(allTab).toHaveAttribute('aria-selected', 'true');
  });

  it('AC-IXD-DASH-W5-C2A-PROJ-5: ?filter=Ongoing sets Ongoing tab on mount', () => {
    renderWithUrl('/projects?filter=Ongoing');
    const tab = screen.getByRole('tab', { name: /^ongoing$/i });
    expect(tab).toHaveAttribute('aria-selected', 'true');
  });

  it('AC-IXD-DASH-W5-C2A-PROJ-6: ?filter=My+Projects sets My Projects tab on mount', () => {
    renderWithUrl('/projects?filter=My+Projects');
    const tab = screen.getByRole('tab', { name: /^my projects$/i });
    expect(tab).toHaveAttribute('aria-selected', 'true');
  });
});

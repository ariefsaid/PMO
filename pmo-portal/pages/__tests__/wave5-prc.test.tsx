/**
 * AC-IXD-DASH-W5-C2C — Wave-5 PR-C: PM risk-sort, Projects list risk-sort + at-risk pill,
 * I3 budget-basis reason, Engineer log-hours link availability.
 *
 * RED phase: all tests will fail until the implementation is shipped.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import React from 'react';

// ─── Shared mocks (hoisted so vi.mock factories can reference them) ─────────

const { projState, tsState, deliverySummaryState, projectMoneyState, budgetPositionsState } = vi.hoisted(() => ({
  projState: {
    data: null as Array<Record<string, unknown>> | null,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  tsState: {
    data: [] as Array<Record<string, unknown>>,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  deliverySummaryState: {
    pl1: { deliveryPct: 25, committedSpend: 100_000, budget: 400_000 },
    pl2: { deliveryPct: 95, committedSpend: 475_000, budget: 500_000 },
    pl3: { deliveryPct: 50, committedSpend: 150_000, budget: 300_000 },
    pl4: { deliveryPct: 92, committedSpend: 555_000, budget: 600_000 },
  },
  projectMoneyState: { data: {} as Record<string, unknown>, isPending: false, isError: false, refetch: vi.fn() },
  budgetPositionsState: { data: {} as Record<string, unknown>, isPending: false, isError: false, fetchStatus: 'idle' as 'idle' | 'fetching', refetch: vi.fn() },
}));

// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useProjectListHealth', async () => {
  const { healthFromMoney } = await import('@/src/test/projectListHealthFromMoney');
  return { useProjectListHealth: () => ({ data: healthFromMoney(projectMoneyState.data, deliverySummaryState as never), isPending: false, isError: false, fetchStatus: 'idle', refetch: () => Promise.resolve() }) };
});
vi.mock('@/src/hooks/useWaitingForYou', () => ({ useWaitingForYou: () => ({ entries: [], count: 0, countFor: () => 0, pendingKinds: [], failedKinds: [], isPending: false, isError: false, refetch: () => undefined }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/hooks/useCompanies', () => ({
  useCompanyOptions: () => ({ data: [], isError: false }),
}));
vi.mock('@/src/hooks/useDashboard', () => ({
  usePMDashboardProjects: () => ({
    ...projState,
    data: (projState.data ?? []).filter((p) => p.project_manager_id === 'pm-1'),
    refetch: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => projState,
  useProject: () => ({ data: { pmo_project_number: 'PRJ-26-0001' }, isPending: false, isError: false }),
  // #1890: the PM project area reads numbers for the visible cards in ONE batched request.
  useProjectNumbers: () => ({ data: { p1: 'PRJ-26-0001', p2: 'PRJ-26-0002', p3: 'PRJ-26-0003', p4: 'PRJ-26-0004' }, isPending: false, isError: false }),
  useClientCompanies: () => ({ data: [] }),
  useProjectManagers: () => ({ data: [] }),
  useProjectMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
  }),
  useProjectsMilestoneDates: () => ({ data: [], isPending: false }),
}));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useReopenableApprovedTimesheets: () => ({ data: [], isPending: false, isError: false }),
  useTimesheetsAwaitingApproval: () => ({
    data: [], isPending: false, isError: false, refetch: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ data: [], isPending: false }),
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }),
  ImpersonationProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    currentUser: { id: 'pm-1', org_id: 'org-1' },
    role: 'Project Manager',
  }),
}));
vi.mock('@/src/hooks/useMyTasks', async () => {
  const { mockHomeTasks } = await import('@/src/test/homeTasks');
  const query = () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() });
  return { useMyTasks: query, useHomeTasks: () => mockHomeTasks(query(), '2026-06-03') };
});
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: '2026-06-03', isPending: false, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useExpenseClaims', () => ({
  useExpenseClaims: () => ({ data: { rows: [] }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({
  useProjectsDelivery: () => ({ data: {} }),
  useProjectsDeliverySummary: () => ({ data: deliverySummaryState }),
}));
vi.mock('@/src/hooks/useProjectStatusLabel', () => ({ useProjectStatusLabel: () => (status: string) => status }));
vi.mock('@/src/components/dashboard/restructure/useNeedsYou', () => ({
  useNeedsYou: () => ({ items: [], pmOverdueTasksByProject: {}, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useProjectsMoneyCollection', () => ({ useProjectsMoneyCollection: () => projectMoneyState }));
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({ useProjectBudgetPositions: () => budgetPositionsState }));
vi.mock('../../components/ProjectStatusControl', () => ({ default: () => null }));
vi.mock('@/src/hooks/useTimesheets', () => ({
  useTimesheets: () => tsState,
}));

// ─── Imports (after mocks) ──────────────────────────────────────────────────

import { PMDashboard } from '@/src/components/dashboard/PMDashboard';
import { EngineerDashboard } from '@/src/components/dashboard/EngineerDashboard';
import Projects from '../Projects';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';

const renderPMDashboard = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><PMDashboard /></MemoryRouter>
  </QueryClientProvider>,
);

const renderEngineerDashboard = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><EngineerDashboard /></MemoryRouter>
  </QueryClientProvider>,
);

// ─── PM fixture data ─────────────────────────────────────────────────────────

/**
 * PM fixture — designed to test risk-sort ordering:
 *  p1 SAFE:      spent=100k, budget=1000k → 10%  — comes AFTER at-risk
 *  p2 AT-RISK:   spent=950k, budget=1000k → 95% — comes BEFORE safe
 *  p3 AT-RISK:   spent=900k, budget=1000k → 90% — comes BEFORE safe (exactly at threshold)
 *  p4 NOT-ACTIVE: Close Out with high burn — never flagged
 */
const pmFixtures = [
  {
    id: 'p1', name: 'Safe Project', contract_value: 2_000_000, currency: 'USD',
    budget: 1_000_000, spent: 100_000, status: 'Ongoing Project',
    project_manager_id: 'pm-1', client: { name: 'Alpha' }, pm: null, actual_complete: true, actual_currency: 'USD', budget_currency: 'USD',
  },
  {
    id: 'p2', name: 'High Burn Project', contract_value: 1_500_000, currency: 'USD',
    budget: 1_000_000, spent: 950_000, status: 'Ongoing Project',
    project_manager_id: 'pm-1', client: { name: 'Beta' }, pm: null, actual_complete: true, actual_currency: 'USD', budget_currency: 'USD',
  },
  {
    id: 'p3', name: 'At Threshold Project', contract_value: 1_200_000, currency: 'USD',
    budget: 1_000_000, spent: 900_000, status: 'Ongoing Project',
    project_manager_id: 'pm-1', client: { name: 'Gamma' }, pm: null, actual_complete: true, actual_currency: 'USD', budget_currency: 'USD',
  },
  {
    id: 'p4', name: 'Completed High Burn', contract_value: 800_000, currency: 'USD',
    budget: 500_000, spent: 490_000, status: 'Close Out',
    project_manager_id: 'pm-1', client: null, pm: null, actual_complete: true, actual_currency: 'USD', budget_currency: 'USD',
  },
];
const otherUser = {
  id: 'p9', name: 'Other PM Project', contract_value: 500_000, currency: 'USD',
  budget: 300_000, spent: 0, status: 'Ongoing Project',
  project_manager_id: 'pm-other', client: null, pm: null,
};

const canonicalPosition = (projectId: string, budget: number, spent: number, riskEligible = true) => {
  const usedPercent = String(Math.round(spent / budget * 100));
  return {
    projectId, ledgerBasis: 'erp', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: `${budget}.00`,
    spent: `${spent}.00`, openCommitment: '0.00', consumption: `${spent}.00`, complete: true,
    usedRatio: String(spent / budget), usedPercent, consumptionVariance: `${spent - budget}.00`, riskEligible,
    atRisk: riskEligible && Number(usedPercent) >= 90,
  };
};

// ─── PMDashboard: risk-sort tests ───────────────────────────────────────────

describe('AC-IXD-DASH-W5-C2C — PMDashboard: attention areas are risk-sorted', () => {
  beforeEach(() => {
    projState.data = [...pmFixtures, otherUser];
    projState.isPending = false;
    projState.isError = false;
    budgetPositionsState.data = Object.fromEntries([
      canonicalPosition('p1', 1_000_000, 100_000),
      canonicalPosition('p2', 1_000_000, 950_000),
      canonicalPosition('p3', 1_000_000, 900_000),
      canonicalPosition('p4', 500_000, 490_000, false),
    ].map((position) => [position.projectId, position]));
  });

  const rowHrefs = () => within(screen.getByTestId('pm-projects')).getAllByRole('link').map((link) => link.getAttribute('href')).filter((href) => href?.startsWith('/projects/'));
  const atRiskRows = () => within(screen.getByTestId('pm-projects')).getAllByRole('link').filter((link) => /budget at risk/.test(link.textContent ?? ''));

  it('C2C-PM-1: at-risk projects appear before safe ones', () => {
    renderPMDashboard();
    const hrefs = rowHrefs();
    expect(hrefs.indexOf('/projects/p2')).toBeGreaterThanOrEqual(0);
    expect(hrefs.indexOf('/projects/p2')).toBeLessThan(hrefs.indexOf('/projects/p1'));
    expect(hrefs.indexOf('/projects/p3')).toBeLessThan(hrefs.indexOf('/projects/p1'));
  });

  it('C2C-PM-2: each at-risk project is a row that says why (budget at risk) and links to its page', () => {
    renderPMDashboard();
    const rows = atRiskRows();
    expect(rows.map((row) => row.getAttribute('href'))).toEqual(['/projects/p2', '/projects/p3']);
  });

  it('C2C-PM-3: a safe project is not flagged', () => {
    renderPMDashboard();
    expect(atRiskRows().some((row) => row.getAttribute('href') === '/projects/p1')).toBe(false);
  });

  it('C2C-PM-4: a completed project is NOT flagged at-risk even when utilization is high', () => {
    renderPMDashboard();
    expect(rowHrefs()).toContain('/projects/p4');
    expect(atRiskRows().some((row) => row.getAttribute('href') === '/projects/p4')).toBe(false);
  });
});

// ─── Projects list page fixtures ────────────────────────────────────────────

const projectListFixtures = [
  {
    id: 'pl1', name: 'Steady Alpha', code: 'A-001', status: 'Ongoing Project',
    project_manager_id: 'pm-1', client_id: 'c1',
    contract_value: 500_000, currency: 'USD', budget: 400_000, spent: 100_000, // 25% budget — SAFE
    customer_contract_ref: null,
    client: { id: 'c1', name: 'Acme' }, pm: { id: 'pm-1', full_name: 'Alice PM' },
  },
  {
    id: 'pl2', name: 'Burning Beta', code: 'B-002', status: 'Ongoing Project',
    project_manager_id: 'pm-1', client_id: 'c1',
    contract_value: 800_000, currency: 'USD', budget: 500_000, spent: 475_000, // 95% budget — AT RISK
    customer_contract_ref: null,
    client: { id: 'c1', name: 'Acme' }, pm: { id: 'pm-1', full_name: 'Alice PM' },
  },
  {
    id: 'pl3', name: 'Gamma Gate', code: 'G-003', status: 'Ongoing Project',
    project_manager_id: 'pm-1', client_id: 'c1',
    contract_value: 600_000, currency: 'USD', budget: 300_000, spent: 150_000, // 50% budget — SAFE
    customer_contract_ref: null,
    client: { id: 'c1', name: 'Acme' }, pm: { id: 'pm-1', full_name: 'Alice PM' },
  },
  {
    id: 'pl4', name: 'Delta Deep', code: 'D-004', status: 'Ongoing Project',
    project_manager_id: 'pm-1', client_id: 'c1',
    contract_value: 700_000, currency: 'USD', budget: 600_000, spent: 555_000, // ~92.5% budget — AT RISK
    customer_contract_ref: null,
    client: { id: 'c1', name: 'Acme' }, pm: { id: 'pm-1', full_name: 'Alice PM' },
  },
];

const setProjectMoney = (projects: Array<{ id: string; spent: number; budget: number }>) => {
  projectMoneyState.data = Object.fromEntries(projects.map((project) => [project.id, {
    actuals: { currency: 'USD', total: `${project.spent}.00`, asOf: '2026-10-01T00:00:00Z', excludesRestrictedRows: false, categories: [{ category: 'Labor', mapped: true, amount: `${project.spent}.00` }] },
    activeBudgetAmount: `${project.budget}.00`, activeBudgetCurrency: 'USD', hasActiveBudget: true,
    ledgerBasis: 'erp', budgetPosition: canonicalPosition(project.id, project.budget, project.spent),
  }]));
};

const renderProjectsPage = (url = '/projects') =>
  render(
    <ImpersonationProvider realRole="Project Manager">
      <MemoryRouter initialEntries={[url]}>
        <ToastProvider>
          <Projects />
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider>,
  );

// ─── Projects list: risk-sort tests ─────────────────────────────────────────

describe('AC-IXD-DASH-W5-C2C — Projects list: at-risk rows sort to top in All view', () => {
  beforeEach(() => {
    projState.data = projectListFixtures;
    projState.isPending = false;
    projState.isError = false;
    setProjectMoney(projectListFixtures);
  });

  it('C2C-LIST-1: at-risk rows appear before safe rows in the "All" view', () => {
    renderProjectsPage('/projects');
    const rows = screen.getAllByRole('row');
    const rowTexts = rows.map((r) => r.textContent ?? '');
    const burningBetaIdx = rowTexts.findIndex((t) => t.includes('Burning Beta'));
    const deltaDeepIdx = rowTexts.findIndex((t) => t.includes('Delta Deep'));
    const steadyAlphaIdx = rowTexts.findIndex((t) => t.includes('Steady Alpha'));
    const gammaGateIdx = rowTexts.findIndex((t) => t.includes('Gamma Gate'));

    // Row index 0 is the header row, so data rows start from 1
    expect(burningBetaIdx).toBeGreaterThan(0);
    expect(deltaDeepIdx).toBeGreaterThan(0);
    expect(steadyAlphaIdx).toBeGreaterThan(0);
    expect(gammaGateIdx).toBeGreaterThan(0);
    // Both at-risk projects come before both safe projects
    expect(burningBetaIdx).toBeLessThan(steadyAlphaIdx);
    expect(deltaDeepIdx).toBeLessThan(steadyAlphaIdx);
    expect(burningBetaIdx).toBeLessThan(gammaGateIdx);
    expect(deltaDeepIdx).toBeLessThan(gammaGateIdx);
  });

  it('C2C-LIST-2: at-risk rows name the risk in their Status pill', () => {
    renderProjectsPage('/projects');
    const atRiskPills = screen.getAllByText(/^at risk$/i);
    // Burning Beta (95%) + Delta Deep (92.5%) → 2 pills
    expect(atRiskPills.length).toBeGreaterThanOrEqual(2);
  });

  it('C2C-LIST-3: safe rows do NOT show the "At risk" pill', () => {
    renderProjectsPage('/projects');
    const rows = screen.getAllByRole('row');
    const steadyRow = rows.find((r) => r.textContent?.includes('Steady Alpha'));
    expect(steadyRow).toBeDefined();
    expect(steadyRow?.textContent?.toLowerCase()).not.toContain('at risk');
  });
});

// ─── I3: budget-basis reason visible on at-risk rows ───────────────────────

describe('AC-IXD-DASH-W5-C2C — I3: at-risk rows convey budget utilization reason', () => {
  beforeEach(() => {
    projState.data = projectListFixtures;
    projState.isPending = false;
    projState.isError = false;
    setProjectMoney(projectListFixtures);
  });

  it('C2C-I3-1: at-risk row shows budget utilization % in the Budget used column', () => {
    renderProjectsPage('/projects');
    const rows = screen.getAllByRole('row');
    const atRiskRow = rows.find((r) => r.textContent?.includes('Burning Beta'));
    expect(atRiskRow).toBeDefined();
    // Locate the Budget-used cell via its progressbar (robust to the rowMenu
    // column PJ added, which shifts positional cell indices).
    const budgetUsedCell = within(atRiskRow!)
      .getByRole('progressbar', { name: /of Active budget/i })
      .closest('td,[role="cell"]') as HTMLElement;
    expect(budgetUsedCell).toHaveTextContent('95%');
    expect(budgetUsedCell).not.toHaveTextContent('of $500,000');
    expect(budgetUsedCell.querySelector('[title]')).toHaveAttribute('title', expect.stringContaining('$475,000 of $500,000 Active budget before tax'));
  });

  it('C2C-I3-2: the at-risk pill in the project cell is a labelled StatusPill (not color-only) — a11y', () => {
    renderProjectsPage('/projects');
    // Find the at-risk row and verify its status pill carries visible text — the
    // label (not a colour-only cue, and since 2026-10-29 no dot either) conveys it.
    const rows = screen.getAllByRole('row');
    const atRiskRow = rows.find((r) => r.textContent?.includes('Burning Beta'));
    expect(atRiskRow).toBeDefined();
    const pill = [...(atRiskRow?.querySelectorAll('[data-slot="badge"]') ?? [])]
      .find((s) => (s.textContent ?? '').trim().length > 0);
    expect(pill).toBeDefined();
    expect(pill!.textContent!.trim().length).toBeGreaterThan(0);
  });
});

// ─── Engineer CTA tests ─────────────────────────────────────────────────────

describe('AC-IXD-DASH-W5-C2C — D4: Engineer dashboard log-hours link', () => {
  beforeEach(() => {
    tsState.data = [];
    tsState.isPending = false;
    tsState.isError = false;
  });

  const expectLogHoursLinkWithoutPrimaryButton = () => {
    const logHoursLinks = screen.getAllByRole('link', { name: /log time/i });
    expect(logHoursLinks.some((link) => link.getAttribute('href') === '/timesheets')).toBe(true);
    const filledPrimaryButtons = screen.getAllByRole('button')
      .filter((button) => button.className.split(/\s+/).includes('bg-primary'));
    expect(filledPrimaryButtons).toHaveLength(0);
  };

  it('AC-IXD-DASH-W5-C2C-D4-1: keeps the Log hours link to Timesheets while data is loading', () => {
    tsState.isPending = true;
    renderEngineerDashboard();
    expectLogHoursLinkWithoutPrimaryButton();
  });

  it('AC-IXD-DASH-W5-C2C-D4-2: keeps the Log hours link to Timesheets in the error state', () => {
    tsState.isError = true;
    renderEngineerDashboard();
    expectLogHoursLinkWithoutPrimaryButton();
  });

  it('AC-IXD-DASH-W5-C2C-D4-3: shows the Log hours link to Timesheets when data is loaded', () => {
    renderEngineerDashboard();
    expectLogHoursLinkWithoutPrimaryButton();
  });
});

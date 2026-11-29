import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/ui';
import Projects from '../Projects';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const projectsState = {
  data: null as ProjectWithRefs[] | null,
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};

const deliverySummaryState = {
  data: null as Record<string, { deliveryPct: number | null; committedSpend: number; budget: number }> | null,
  isPending: false,
};
const projectMoneyState = { data: {} as Record<string, unknown>, isPending: false, isError: false, refetch: vi.fn() };

// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useProjectListHealth', () => ({ useProjectListHealth: () => ({ data: undefined, isPending: false, isError: false, fetchStatus: 'idle', refetch: () => Promise.resolve() }) }));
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
  useProjectMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
  }),
  useProjectsMilestoneDates: () => ({ data: [], isPending: false }),
}));

vi.mock('@/src/hooks/useMyTasks', () => ({ useMyTasks: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({
  useProjectsDelivery: () => ({ data: {} }),
  useProjectsDeliverySummary: () => deliverySummaryState,
}));
vi.mock('@/src/hooks/useProjectsMoneyCollection', () => ({ useProjectsMoneyCollection: () => projectMoneyState }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'pm-1', org_id: 'org-1' }, role: 'Project Manager' }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: 'Project Manager' }) }));
vi.mock('react-router', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useNavigate: () => vi.fn() };
});

const fixtures: ProjectWithRefs[] = [
  {
    id: 'p1',
    name: 'Seabridge Upgrade',
    code: 'PRJ-001',
    status: 'Ongoing Project',
    client_id: 'c1',
    project_manager_id: 'pm-1',
    contract_value: 5_000_000, currency: 'USD',
    budget: 3_800_000,
    spent: 1_200_000,
    end_date: '2026-12-18',
    client: { name: 'Acme' },
    pm: { full_name: 'Alice Manager' },
    customer_contract_ref: null,
    contract_date: null,
    decided_at: null,
  } as ProjectWithRefs,
  {
    id: 'p2',
    name: 'No Milestones Yet',
    code: 'PRJ-002',
    status: 'On Hold',
    client_id: 'c1',
    project_manager_id: 'pm-1',
    contract_value: 1_000_000, currency: 'USD',
    budget: 900_000,
    spent: 200_000,
    end_date: '2026-12-18',
    client: { name: 'Acme' },
    pm: { full_name: 'Alice Manager' },
    customer_contract_ref: null,
    contract_date: null,
    decided_at: null,
  } as ProjectWithRefs,
];

function renderPage() {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <Projects />
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('Projects delivery progress + budget used', () => {
  beforeEach(() => {
    projectsState.data = fixtures;
    projectsState.isPending = false;
    projectsState.isError = false;
    deliverySummaryState.isPending = false;
    deliverySummaryState.data = {
      p1: { deliveryPct: 50, committedSpend: 2_000_000, budget: 3_800_000 },
      p2: { deliveryPct: null, committedSpend: 0, budget: 900_000 },
    };
    projectMoneyState.data = {
      p1: {
        actuals: { currency: 'USD', total: '2000000.00', asOf: '2026-10-01T00:00:00Z', excludesRestrictedRows: false, categories: [{ category: 'Labor', mapped: true, amount: '2000000.00' }] },
        activeBudgetAmount: '3800000.00', activeBudgetCurrency: 'USD', hasActiveBudget: true,
        ledgerBasis: 'erp',
        budgetPosition: {
          projectId: 'p1', ledgerBasis: 'erp', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '3800000.00',
          spent: '2000000.00', openCommitment: '0.00', consumption: '2000000.00', complete: true,
          usedRatio: '0.5263157895', usedPercent: '53', consumptionVariance: '-1800000.00', riskEligible: true, atRisk: false,
        },
      },
      p2: {
        actuals: { currency: 'USD', total: null, asOf: null, excludesRestrictedRows: false, categories: [{ category: 'Labor', mapped: false, amount: null }] },
        activeBudgetAmount: '900000.00', activeBudgetCurrency: 'USD', hasActiveBudget: true,
        ledgerBasis: 'erp',
        budgetPosition: {
          projectId: 'p2', ledgerBasis: 'erp', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '900000.00',
          spent: null, openCommitment: '0.00', consumption: null, complete: false,
          usedRatio: null, usedPercent: null, consumptionVariance: null, riskEligible: true, atRisk: null,
        },
      },
    };
  });

  it('AC-RD-TBL-PROJ-001: 25 project rows render one coverage caveat and full money amounts', () => {
    projectsState.data = Array.from({ length: 25 }, (_, index) => ({
      ...fixtures[0], id: `synthetic-${index}`, name: `Synthetic project ${index}`,
    }));
    projectMoneyState.data = Object.fromEntries(projectsState.data.map((project, index) => [project.id, {
      actuals: { currency: 'USD', total: `${1_234_567 + index}.00`, asOf: null, complete: index !== 0, excludesRestrictedRows: false, categories: [{ category: 'Labor', mapped: index !== 0, amount: index === 0 ? null : `${1_234_567 + index}.00` }] },
      activeBudgetAmount: '7654321.00', activeBudgetCurrency: 'USD', hasActiveBudget: true,
      ledgerBasis: 'erp',
      budgetPosition: {
        projectId: project.id, ledgerBasis: 'erp', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '7654321.00',
        spent: index === 0 ? null : `${1_234_567 + index}.00`, openCommitment: '0.00', consumption: index === 0 ? null : `${1_234_567 + index}.00`,
        complete: index !== 0, usedRatio: index === 0 ? null : '0.16', usedPercent: index === 0 ? null : '16',
        consumptionVariance: index === 0 ? null : '-6419754.00', riskEligible: true, atRisk: false,
      },
    }]));

    renderPage();

    expect(screen.queryByText(/Actual is partial on/)).not.toBeInTheDocument();
    expect(screen.queryByText('Incomplete source coverage')).not.toBeInTheDocument();
    expect(screen.getByText('$1,234,568')).toBeInTheDocument();
    expect(document.querySelectorAll('tbody tr')[1].querySelector('[title*="$7,654,321"]')).not.toBeNull();
    expect(screen.queryByText(/\$1\.2M of \$7\.7M/)).not.toBeInTheDocument();
  });

  it('AC-DEL-013 AC-DEL-017: renders delivery progress and budget used from the delivery summary', () => {
    renderPage();

    expect(screen.getAllByLabelText('Delivery 50%')).toHaveLength(1);
    // #design-1115: the header names its denominator.
    expect(screen.getByText('% of budget used')).toBeInTheDocument();
    expect(screen.getByLabelText('53% of Active budget before tax').closest('[title]')).toHaveAttribute('title', expect.stringContaining('$2,000,000 of $3,800,000 Active budget before tax'));
    expect(screen.getByText('53%')).toBeInTheDocument();
    // PL-A: a project without phases shows a dash (its reason is the title), not prose.
    expect(screen.queryByText('No phases yet')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'No phases yet' })).toHaveTextContent('—');

    // Freed-Blue Status Rule (CW-2) + S1 (ADR-0068) as amended 2026-10-29 (decorative
    // dot ban): on-hand "Ongoing Project" is the neutral grey `progress` treatment —
    // a muted label on the pale neutral surface, NO tint slab and NOT the action-blue
    // (the LABEL carries identity).
    const ongoingStatus = within(document.querySelector('tbody')!).getByText('Ongoing').closest('[class*="rounded-full"]');
    expect(ongoingStatus?.className).not.toContain('bg-primary');
    expect(ongoingStatus?.className).toContain('text-count-foreground');
    expect(ongoingStatus?.className).toContain('bg-status-neutral-surface');

    const deliveryCell = screen.getByLabelText('Delivery 50%').closest('td')!;
    expect(within(deliveryCell).getByText('50%')).toBeInTheDocument();
  });

  it('I7: while delivery summary is loading, shows placeholder — no flash of false empty state', () => {
    deliverySummaryState.isPending = true;
    deliverySummaryState.data = null;
    renderPage();

    // Progress and budget-used cells should NOT show 'No phases yet' or '$0 of $0 budget'
    // while loading — they show a placeholder.
    expect(screen.queryByText('No phases yet')).not.toBeInTheDocument();
    expect(screen.queryByText(/\$0 of/i)).not.toBeInTheDocument();
  });

  it('AC-DEL-017: when budget summary is unavailable, does not render a false $0 of $0 budget', () => {
    deliverySummaryState.data = {
      p1: { deliveryPct: 50, committedSpend: 2_000_000, budget: 3_800_000 },
    };

    renderPage();

    const noMilestonesRow = screen.getByText('No Milestones Yet').closest('tr')!;
    const budgetColumn = screen.getAllByRole('columnheader').findIndex((header) => header.textContent === '% of budget used');
    const budgetCell = within(noMilestonesRow).getAllByRole('cell')[budgetColumn];
    // Absent reads as the one dash every column uses, never a figure.
    expect(budgetCell).toHaveTextContent(/^—$/);
    expect(within(budgetCell).queryByText(/\$0 of \$0/i)).not.toBeInTheDocument();
  });
});

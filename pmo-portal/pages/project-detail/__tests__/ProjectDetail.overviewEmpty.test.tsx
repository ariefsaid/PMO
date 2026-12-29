import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import ProjectDetail from '../ProjectDetail';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { OverviewContent, ProjectSCurve } from '../lazyProjectChunks';

// The record's lazily loaded parts: load them first so the first render is not cold (#3524).
await Promise.all([import('../ProjectDetailRail'), OverviewContent.preload(), ProjectSCurve.preload()]);

// PD-B (owner 2026-10-20 subtraction): a delivery project with no budget, phases, work orders,
// purchase requests or statements shows only what exists — not a wall of "nothing here" cards.
const project = {
  id: 'p1', name: 'Harbour Pipeline Works', code: 'PRJ-001', status: 'Ongoing Project', client_id: 'c2',
  project_manager_id: 'u-pm', contract_value: 5000000, currency: 'USD', tax_treatment: 'exclusive',
  start_date: '2026-01-01', end_date: '2026-12-18', contract_date: '2026-01-10',
  client: { name: 'Synthetic Client' }, pm: { full_name: 'Synthetic PM' },
} as unknown as ProjectWithRefs;

const h = vi.hoisted(() => ({ role: 'Admin', overviewLoading: false, attention: { isPending: false, error: null as null | { what: string; retry: () => void } } }));
vi.mock('@/src/hooks/useProjectOverviewRead', () => ({ useProjectOverviewRead: () => ({ isLoading: h.overviewLoading }) }));
vi.mock('../BillingMilestonesBlock', () => ({ BillingMilestonesBlock: () => null }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => ({ data: [project], isPending: false, isError: false, refetch: vi.fn() }),
  useProject: () => ({ data: project, isPending: false, isError: false, refetch: vi.fn() }),
  useProjectMutations: () => ({ updateHeader: { mutateAsync: vi.fn(), isPending: false }, archive: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false }, setContractValue: { mutateAsync: vi.fn(), isPending: false } }),
  useClientCompanies: () => ({ data: [], isError: false }),
  useProjectManagers: () => ({ data: [], isError: false }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-admin', org_id: 'org-1' }, role: h.role }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: h.role, realRole: h.role }) }));
vi.mock('@/src/hooks/useBudget', () => ({
  useProjectBudget: () => ({ data: 0, isPending: false, isError: false, refetch: vi.fn() }),
  useBudgetVersions: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectFinances', () => ({
  useProjectFinances: () => ({ data: { project_id: 'p1', contract_invoiced: '0.00', remaining_to_invoice: '5000000.00', invoices: [], budget: null,
    actuals: { currency: 'USD', total: '1200.00', as_of: '2026-10-14T00:00:00Z', excludes_restricted_rows: false,
      categories: [{ category: 'Labor', mapped: true, amount: '1200.00' }, { category: 'Materials', mapped: false, amount: null }] } },
  isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProgressBilling', () => ({
  useBoqItems: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectBilling: () => ({ data: { contractLines: [] }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-27', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectCommittedSpend: () => ({ data: undefined, isPending: false, isError: false, commitmentSource: 'not-tracked', ledgerBasis: 'erp', refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({
  useProjectDrawdown: () => ({ data: { committed: 0, draft: 0, ceiling: 5000000, currency: 'USD', basis: 'net' }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useFinancialStatements', () => ({
  useFinancialStatementCatalogue: () => ({ data: { state: 'unavailable', periods: [], scopes: [] }, isPending: false, isError: false, eligible: true, refetch: vi.fn() }),
  useFinancialStatement: () => ({ data: undefined, isPending: false, isError: false, isFetching: false, eligible: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useMilestoneMutations: () => ({ create: { mutateAsync: vi.fn() }, update: { mutateAsync: vi.fn() }, remove: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useAssignableProfiles: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectPosition', () => ({
  useOverdueReceivables: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
  useProjectAttention: () => ({ items: [], pendingSources: [], ...h.attention, myVisibleTaskKeys: new Set() }),
  useBudgetPosition: () => ({ isPending: false, isError: false, refetch: vi.fn(), hasBudget: false, canSeeActual: true, rows: [], unknown: 0 }),
}));
vi.mock('@/src/lib/db/opportunity', () => ({ useOpportunity: () => ({ data: undefined, isPending: false, isError: false }) }));
vi.mock('@/src/components/comments/CommentsSection', () => ({
  CommentsSection: () => <section aria-labelledby="comments-h"><h2 id="comments-h">Comments</h2></section>,
}));

const renderOverview = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/projects/p1/overview']}>
        <ToastProvider>
          <Routes><Route path="/projects/:projectId/:tab" element={<ProjectDetail />} /></Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  // #1344: bind the wait to the boundary ProjectSections actually renders (see #1198) — the
  // retired project-detail-panel-loading id asserted nothing, so the findBy below could run
  // while the panel still showed its loading skeleton. The Overview content is static, so
  // the fallback clears with the record commit.
  const panel = screen.getByRole('tabpanel');
  await waitFor(() => expect(within(panel).queryByTestId('project-detail-panel-loading')).not.toBeInTheDocument());
  await within(panel).findByRole('heading', { level: 2, name: 'Phase timeline' });
  return panel;
};

describe('PD-B active Overview renders the approved money and delivery composition', () => {
  it('PD-B: with no budget, phases, work orders, requests or statements, Overview renders the live money position, budget comparison and phase line', async () => {
    const panel = await renderOverview();
    expect(within(panel).getAllByRole('heading', { level: 2 }).map((el) => el.textContent)).toEqual(['Needs attention', 'Money position', 'Phase timeline', 'Budget']);
    const phases = within(panel).getByRole('region', { name: 'Phase timeline' });
    expect(phases).toHaveTextContent('No phases yet. Add phases to track delivery progress.');
    expect(within(phases).getByRole('button', { name: 'Update phases' })).toBeInTheDocument();
    for (const gone of ['Budget utilization', 'Budget snapshot', 'Procurement summary', 'Contract drawdown', 'Progress curve',
      'Statements are not available yet', 'No procurement cases for this project yet', 'No dated phases yet', 'No budget categories in this version']) {
      expect(within(panel).queryByText(gone)).toBeNull();
    }
    const budget = within(panel).getByRole('region', { name: 'Budget' });
    expect(budget).toHaveTextContent('No active budget yet, so spending can’t be compared.');
    expect(budget).not.toHaveTextContent(/\$0(?:\.00)?|0%/);
  });
});

describe('#3541 first content of the project Overview', () => {
  it.each([
    ['slow summary', true, { isPending: false, error: null }, 'pending'],
    ['slow first section', false, { isPending: true, error: null }, 'pending'],
    ['empty', false, { isPending: false, error: null }, 'ready'],
    ['failed', false, { isPending: false, error: { what: 'phases', retry: vi.fn() } }, undefined],
  ])('%s', async (_name, overviewLoading, attention, expected) => {
    Object.assign(h, { overviewLoading, attention });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/projects/p1/overview']}><ToastProvider>
        <Routes><Route path="/projects/:projectId/:tab" element={<ProjectDetail />} /></Routes>
      </ToastProvider></MemoryRouter>
    </QueryClientProvider>);
    await waitFor(() => expect(document.querySelector('[data-first-content]')?.getAttribute('data-first-content')).toBe(expected));
    expect(screen.getByRole('tabpanel')).toBeInTheDocument();
    Object.assign(h, { overviewLoading: false, attention: { isPending: false, error: null } });
  });
});

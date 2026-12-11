import { mockDocumentRegisterPage } from '@/pages/project-detail/tabs/__tests__/mockDocumentRegisterPage';
import type { DocumentRegisterPageOptions } from '@/src/lib/db/documents';
/**
 * AC-IFW-RECORD-02 — S-curve scope: the Progress curve renders ONLY when the Overview
 * tab is active (it is an Overview-panel widget, not a shell-level widget). It must NOT
 * appear below Budget / Tasks / other tabs. It remains hidden for pre-win/isPipeline records.
 *
 * Deliberate UX change (BDD rule): the prior test asserted document-order (tablist before
 * S-curve); now that the S-curve is moved INSIDE the Overview tabpanel the ordering test
 * is superseded — the scope test (Overview-only) is the correct oracle.
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import ProjectDetail from '../ProjectDetail';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { MilestoneWithProgress } from '@/src/lib/db/milestones';

// ── shared mutable state ─────────────────────────────────────────────────────
const projectsState = {
  data: [] as ProjectWithRefs[],
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};

const milestonesState = {
  data: [] as MilestoneWithProgress[],
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};

// ── module mocks ─────────────────────────────────────────────────────────────
vi.mock('@/src/hooks/useProjectOverviewRead', () => ({ useProjectOverviewRead: () => ({ isLoading: false }) }));
vi.mock('../BillingMilestonesBlock', () => ({ BillingMilestonesBlock: () => null }));
vi.mock('@/src/hooks/useErpPurchases', () => import('@/pages/__tests__/helpers/erpPurchasesMock'));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => projectsState,
  // #840: the detail route reads ONE project by id (any stage), never the whole list.
  useProject: (id: string) => {
    const l = (projectsState) as { data?: { id: string }[] | null; isPending?: boolean; isError?: boolean; refetch?: () => void };
    return { isPending: false, isError: false, refetch: vi.fn(), ...l, data: (l.data ?? []).find((p) => p.id === id) ?? null };
  },
  useProjectMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    updateHeader: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    setContractValue: { mutateAsync: vi.fn(), isPending: false },
  }),
  useClientCompanies: () => ({ data: [], isError: false }),
  useProjectManagers: () => ({ data: [], isError: false }),
}));

vi.mock('@/src/lib/db/opportunity', () => ({
  useOpportunity: () => ({ data: undefined, isPending: false }),
}));

vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => milestonesState,
  useMilestoneMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    setTaskMilestone: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectCommittedSpend: () => ({ data: 0, isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/src/hooks/useProjectFinances', () => ({
  useProjectFinances: () => ({
    data: { project_id: 'del1', contract_invoiced: '0', remaining_to_invoice: '3000000', invoices: [], budget: null,
      cash_received: { state: 'known', buckets: [], receipt_count: 0 },
      actuals: { currency: 'USD', as_of: null, total: '0.00', excludes_restricted_rows: false, categories: [] } },
    isPending: false, isError: false, refetch: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useProgressBilling', () => ({
  useBoqItems: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectBilling: () => ({ data: { contractLines: [] }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useRevenue', async (orig) => ({
  ...(await orig<typeof import('@/src/hooks/useRevenue')>()),
  useSalesInvoices: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('../ProjectProfitLossSection', () => ({ default: () => null }));

vi.mock('@/src/hooks/useBudget', () => ({
  useProjectBudget: () => ({ data: 0, isPending: false, isError: false, refetch: vi.fn() }),
  useBudgetVersions: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  // The deep-link Budget case now actually renders the real BudgetTab › ProjectBudget (the
  // #1344 helper waits for the chunk), so the mock must cover every hook ProjectBudget calls
  // at render — same shape as the ProjectDetail.test.tsx fixture.
  useBudgetDistribution: () => ({ data: null, isSuccess: true, isPending: false, isError: false, refetch: vi.fn() }),
  useBudgetActivationPrecheck: () => ({ data: undefined, isPending: false, isError: false }),
  useBudgetArchiveTargets: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useBudgetActivationMode: () => ({ data: undefined, isPending: false, isError: false }),
  useBudgetMutations: () => ({
    createVersion: { mutateAsync: vi.fn() }, activate: { mutateAsync: vi.fn() },
    archive: { mutateAsync: vi.fn() }, cloneVersion: { mutateAsync: vi.fn() },
    returnVersion: { mutateAsync: vi.fn(), isPending: false },
    resubmitVersion: { mutateAsync: vi.fn(), isPending: false },
    deleteDraft: { mutateAsync: vi.fn() }, createLineItem: { mutateAsync: vi.fn() },
    deleteLineItem: { mutateAsync: vi.fn() }, switchDraftMode: { mutateAsync: vi.fn() },
    saveDistribution: { mutateAsync: vi.fn() },
  }),
}));

vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useAssignableProfiles: () => ({ data: [], isPending: false, isError: false }),
  useTaskMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    updateStatus: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    addDependency: { mutateAsync: vi.fn(), isPending: false },
    removeDependency: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

vi.mock('@/src/hooks/useDocuments', () => ({
  useDocumentRegisterPage: (_projectId: string, options: DocumentRegisterPageOptions) => mockDocumentRegisterPage(({ data: [], isPending: false, isError: false, refetch: vi.fn() }), options),
  useDocuments: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useDocumentMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    transition: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-pm', org_id: 'org-1' }, role: 'Project Manager' }),
}));

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: 'Project Manager', realRole: 'Project Manager' }),
}));

const navigate = vi.fn();
vi.mock('react-router', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useNavigate: () => navigate };
});

// ── delivery project fixture ─────────────────────────────────────────────────
const deliveryRow: ProjectWithRefs = {
  id: 'del1',
  name: 'Meridian Office Build',
  code: 'PRJ-101',
  status: 'Ongoing Project',
  client_id: 'c1',
  project_manager_id: 'u-pm',
  contract_value: 3000000,
  currency: 'USD',
  budget: 2800000,
  spent: 1000000,
  start_date: '2026-01-01',
  end_date: '2026-12-31',
  contract_date: '2026-01-05',
  customer_contract_ref: 'REF-101',
  archived_at: null,
  created_at: '2026-01-01T00:00:00Z',
  last_update: '2026-01-01T00:00:00Z',
  org_id: 'org-1',
  client: { name: 'Meridian Corp' },
  pm: { full_name: 'PM Name' },
} as unknown as ProjectWithRefs;

const milestonePhases: MilestoneWithProgress[] = [
  {
    id: 'm1',
    name: 'Foundation',
    project_id: 'del1',
    target_date: '2026-06-30',
    weight: 50,
    input_pct: 60,
    effective_pct: 60,
    task_count: 2,
    org_id: 'org-1',
    created_at: '2026-01-01T00:00:00Z',
  } as unknown as MilestoneWithProgress,
];

// ── render helper ────────────────────────────────────────────────────────────
const freshClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const renderAt = async (path: string) => {
  const view = render(
    <QueryClientProvider client={freshClient()}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId" element={<ProjectDetail />} />
            <Route path="/projects/:projectId/:tab" element={<ProjectDetail />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  // #1344: the old wait named project-detail-panel-loading, an id the demand-loading change
  // (#1469) retired — it asserted nothing and returned before the panel's Suspense fallback
  // cleared, racing the skeleton on a loaded machine (#1198 fixed the defaultTab fixture;
  // same binding here). Every path this helper renders has a tabpanel whose data hooks are
  // mocked settled, so the fallback clears with the record commit — the wait refuses to
  // return before it has.
  const panel = screen.getByRole('tabpanel');
  // The default 1s window races the primed chunk's first COMMIT (a full TasksTab mount) on a loaded
  // box — the 2026-12-02 round measured >1s for the tasks deep-link while Budget cleared in 0.5s.
  // This wait is the gate that refuses to return before the tab's real content landed, so widening
  // it only makes every not-rendered oracle below stricter (they run after the commit), never weaker.
  await waitFor(() => expect(within(panel).queryByTestId('project-detail-panel-loading')).not.toBeInTheDocument(), { timeout: 5000 });
  return view;
};

// ── tests ─────────────────────────────────────────────────────────────────────
describe('AC-IFW-RECORD-02: S-curve is Overview-tab-only for delivery projects', () => {
  // #1905: the lazy tab chunks (ProjectSCurve on Overview; TasksTab/BudgetTab on the deep-link
  // cases) are React.lazy-loaded by ProjectSections, so on a cold module graph a chunk's first
  // on-demand transform/import takes seconds (machine-speed-dependent — red on a loaded local
  // Mac, green on CI) and races the helper's fixed 1s window. Priming the imports here
  // resolves every lazy chunk BEFORE the first render, so the render helper's boundary wait
  // (#1344) observes settled output instead of machine speed. The goal-oracles are untouched,
  // and no clock/TZ pin is needed: the heading is gated on data only (dated, weighted phases)
  // — never on today's date or the org timezone — so it cannot turn red on a later date.
  beforeAll(async () => {
    await Promise.all([import('../ProjectSCurve'), import('../tabs/TasksTab'), import('../tabs/BudgetTab')]);
  // The chunks' first transform on a loaded box can exceed the 15s default hookTimeout (the
  // 2026-12-02 round died right here with all four tests skipped). A local module import cannot
  // hang (it resolves or throws), so the larger cap only delays failure reporting.
  }, 120_000);

  beforeEach(() => {
    projectsState.data = [deliveryRow];
    projectsState.isPending = false;
    projectsState.isError = false;
    milestonesState.data = milestonePhases;
    navigate.mockClear();
  });

  it('AC-IFW-RECORD-02 (a): the Progress curve IS rendered when the Overview tab is active', async () => {
    // Default route → Overview tab is active.
    await renderAt('/projects/del1');
    expect(await screen.findByText('Progress curve')).toBeInTheDocument();
  });

  it('AC-IFW-RECORD-02 (b): the Progress curve is NOT rendered when the Tasks tab is active', async () => {
    await renderAt('/projects/del1/tasks');
    expect(screen.queryByText('Progress curve')).not.toBeInTheDocument();
  });

  it('AC-IFW-RECORD-02 (b): the Progress curve is NOT rendered when the Budget tab is active', async () => {
    await renderAt('/projects/del1/budget');
    expect(screen.queryByText('Progress curve')).not.toBeInTheDocument();
  });

  it('AC-IFW-RECORD-02: the DealBand deal banner is NOT rendered for a delivery project', async () => {
    await renderAt('/projects/del1');
    expect(screen.queryByLabelText('Project stage journey')).toBeNull();
    expect(screen.queryByRole('button', { name: /Advance to/i })).toBeNull();
  });
});

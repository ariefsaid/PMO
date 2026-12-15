import { mockDocumentRegisterPage } from '@/pages/project-detail/tabs/__tests__/mockDocumentRegisterPage';
import type { DocumentRegisterPageOptions } from '@/src/lib/db/documents';
/**
 * AC-IFW-RECORD-01 — Pre-win detail: sales levers (DealBand) render ABOVE the delivery
 * planner (MilestoneStrip) and ABOVE the S-curve; and the S-curve is hidden for pre-win records.
 *
 * Lens-D regression invariant: a pre-win record renders the Opportunity-journey stepper and
 * Next-actions (sales levers) BEFORE the delivery phases section AND before the "Progress curve"
 * heading. The empty S-curve is not rendered at all for pre-win records.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import ProjectDetail from '../ProjectDetail';
import { OverviewContent } from '../lazyProjectChunks';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { ProjectFinances } from '@/src/lib/projectFinances';
import { repositories } from '@/src/lib/repositories';

import { OverviewContent, ProjectSCurve } from '../lazyProjectChunks';

// The record's lazily loaded parts: load them before the tests so the first render is not cold (#3524).
await Promise.all([import('../../sales/DealBand'), import('../StageHistory'), import('../ProjectDetailRail'), import('../ProjectActivity'), OverviewContent.preload(), ProjectSCurve.preload()]);


// ── shared mutable state ─────────────────────────────────────────────────────
const projectsState = {
  data: [] as ProjectWithRefs[],
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};

const milestonesState = {
  data: [] as import('@/src/lib/db/milestones').MilestoneWithProgress[],
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};

// The pre-win record the by-id read resolves (#840) — a 'Tender Submitted' deal so legal targets
// include 'Won, Pending KoM' (enabling the Mark won button).
// The signed-in role (real JWT role); PM by default, switched per test.
const session = vi.hoisted(() => ({ role: 'Project Manager' }));

const oppRecord = vi.hoisted(() => ({
    id: 'opp1',
    name: 'Alpha Solar Bid',
    code: 'OPP-0001',
    service_line: 'Engineering',
    status: 'Tender Submitted',
    client_id: 'c1',
    project_manager_id: 'u-pm',
    contract_value: 500000,
    currency: 'USD',
    start_date: null,
    end_date: null,
    contract_date: null,
    customer_contract_ref: null,
    client: { name: 'Alpha Corp' },
    pm: { full_name: 'PM Name' },
  }));

// ── module mocks ─────────────────────────────────────────────────────────────
vi.mock('@/src/hooks/useProjectOverviewRead', () => ({ useProjectOverviewRead: () => ({ isLoading: false }) }));
vi.mock('../BillingMilestonesBlock', () => ({ BillingMilestonesBlock: () => null }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => projectsState,
  // #840: the detail route reads ONE project by id (any stage), never the whole list.
  // #840: the detail route reads ONE project by id; the pre-win deal is not in the active list.
  useProject: () => ({ data: oppRecord, isPending: false, isError: false, refetch: vi.fn() }),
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

vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => milestonesState,
  useMilestoneMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    setTaskMilestone: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

vi.mock('@/src/hooks/useDashboard', () => ({
  useSalesPipeline: () => ({
    data: {
      stages: [],
      projects: [{ id: 'opp1', name: 'Alpha Solar Bid', status: 'Tender Submitted', contract_value: 500000, win_probability: 0.6 }],
    },
    isPending: false,
    isError: false,
  }),
}));

vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectCommittedSpend: () => ({ data: 0, isPending: false, isError: false, refetch: vi.fn() }),
}));

vi.mock('@/src/hooks/useBudget', () => ({
  useProjectBudget: () => ({ data: 0, isPending: false, isError: false, refetch: vi.fn() }),
  useBudgetVersions: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useBudgetActivationMode: () => ({ data: undefined, isPending: false, isError: false }),
  useBudgetMutations: () => ({
    createVersion: { mutateAsync: vi.fn() }, activate: { mutateAsync: vi.fn() },
    archive: { mutateAsync: vi.fn() }, cloneVersion: { mutateAsync: vi.fn() },
    returnVersion: { mutateAsync: vi.fn(), isPending: false },
    resubmitVersion: { mutateAsync: vi.fn(), isPending: false },
    deleteDraft: { mutateAsync: vi.fn() }, createLineItem: { mutateAsync: vi.fn() },
    deleteLineItem: { mutateAsync: vi.fn() },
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
  useAuth: () => ({ currentUser: { id: 'u-pm', org_id: 'org-1' }, role: session.role }),
}));

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: session.role, realRole: session.role }),
}));

vi.mock('@/src/lib/db/projectTransitions', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, transitionProject: vi.fn().mockResolvedValue(undefined) };
});

vi.mock('@tanstack/react-query', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useQueryClient: () => ({ invalidateQueries: vi.fn(), getQueryData: vi.fn() }) };
});

const navigate = vi.fn();
vi.mock('react-router', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useNavigate: () => navigate };
});

// ── render helper ────────────────────────────────────────────────────────────
// These layout checks need the real Overview and its independently loaded deal header. Route tests cover the cold import separately.
await Promise.all([import('../../sales/DealBand'), OverviewContent.preload()]);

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
  // same binding here). Every path renders the pre-win Overview, whose data hooks are mocked
  // settled, so the fallback clears with the record commit — the wait refuses to return
  // before it has.
  const panel = screen.getByRole('tabpanel');
  await waitFor(() => expect(within(panel).queryByTestId('project-detail-panel-loading')).not.toBeInTheDocument());
  return view;
};

// ── tests ────────────────────────────────────────────────────────────────────
describe('AC-IFW-RECORD-01: pre-win detail layout — sales levers above delivery planner and S-curve', () => {
  beforeEach(() => {
    projectsState.data = [];
    projectsState.isPending = false;
    projectsState.isError = false;
    milestonesState.data = [];
    navigate.mockClear();
    session.role = 'Project Manager';
    // The lens composes the server's win-eligibility preflight (3700397d9) before offering
    // Mark won; this suite runs the real hooks, so the repository seam answers 'allowed'.
    vi.spyOn(repositories.project, 'winEligibility').mockResolvedValue('allowed');
  });

  it('AC-IFW-RECORD-01: pre-win record renders DealBand (Project journey / Next actions) BEFORE the Delivery phases section', async () => {
    await renderAt('/projects/opp1');

    // The DealBand "Project stage journey" stepper must be in the DOM (CW-1: "Deal" → "Project")
    const projectJourney = await screen.findByLabelText('Project stage journey');
    // The "Project journey" heading in DealBand card (CW-1: "Opportunity journey" → "Project journey")
    const projectJourneyHeading = screen.getByText('Project journey');

    expect(projectJourney).toBeInTheDocument();
    expect(projectJourneyHeading).toBeInTheDocument();

    // The pre-win phase line (Overview › Phase timeline) is always present for an empty planner and
    // renders AFTER the sales lens in document order.
    const compactPlanner = await screen.findByTestId('prewin-compact-planner');
    expect(projectJourneyHeading.compareDocumentPosition(compactPlanner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('AC-IFW-RECORD-01 (M2): pre-win + empty planner renders a compact one-line affordance, NOT the full "Plan this project\'s delivery phases" band', async () => {
    // milestonesState.data = [] (from beforeEach) — empty planner, pre-win record
    await renderAt('/projects/opp1');

    expect(await screen.findByTestId('prewin-compact-planner')).toHaveTextContent('Delivery planning starts once this is won');
    expect(screen.queryByText(/Plan this project's delivery phases/i)).not.toBeInTheDocument();
  });

  it('AC-IFW-RECORD-01: pre-win record does NOT render the "Progress curve" (S-curve hidden for pre-win)', async () => {
    await renderAt('/projects/opp1');

    // The S-curve heading must not be present for a pre-win record
    expect(screen.queryByText('Progress curve')).toBeNull();
  });

  it('2057: a deal Overview carries its notes and activity and its documents, so the record fills the screen', async () => {
    await renderAt('/projects/opp1');
    const panel = screen.getByRole('tabpanel');
    expect(await screen.findByRole('region', { name: 'Notes and activity' }, { timeout: 15000 })).toBeInTheDocument();
    expect(await within(panel).findByText('Document register', undefined, { timeout: 15000 })).toBeInTheDocument();
    // The footer doorway would repeat the same activity on a deal.
    expect(screen.queryByRole('region', { name: 'Project activity' })).toBeNull();
  });

  it('SUB-I: pre-win classification opens from the header Project details action — no standalone Classification block', async () => {
    await renderAt('/projects/opp1');
    expect(screen.queryByText('Classification')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Project details' }));
    const rail = await screen.findByTestId('project-detail-rail');
    expect(within(rail).getByText('Engineering')).toBeInTheDocument();
    // a deal has no delivery status action: lifecycle changes belong to the pipeline lens
    expect(screen.queryByRole('button', { name: /change status/i })).not.toBeInTheDocument();
  });

  it('AC-IFW-RECORD-01: pre-win record renders the Advance / Mark won / Mark lost sales levers', async () => {
    await renderAt('/projects/opp1');

    // The sales action buttons from DealBand must be visible. Mark won arrives with the
    // server's eligibility answer (an async query), so it is awaited like any read.
    expect(screen.getByRole('button', { name: /Advance to/i })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Mark won/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mark lost/i })).toBeInTheDocument();
  });

  it('SUB-A: a pipeline deal has Overview, Budget, Tasks and Documents, with no Procurement or Contract tab', async () => {
    await renderAt('/projects/opp1');
    const tabs = within(screen.getByRole('tablist', { name: /Project sections/i })).getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs).toEqual(['Overview', 'Budget', 'Tasks', 'Documents']);
  });

  it.each(['/work-orders', '/procurement'])('SUB-A: a pipeline deal deep-link to %s falls back to Overview', async (area) => {
    await renderAt(`/projects/opp1${area}`);
    expect(screen.getByRole('tab', { name: 'Overview', selected: true })).toBeInTheDocument();
    expect(screen.getByLabelText('Project stage journey')).toBeInTheDocument();
    expect(await screen.findByTestId('prewin-compact-planner')).toBeInTheDocument();
  });
});

// AC-PMP-006: invoices and spending already recorded against a deal stay visible before it is won.
describe('AC-PMP-006: pipeline Overview keeps Project finances for finance readers', () => {
  const pipelineFinances = (projectId: string): ProjectFinances => ({
    project_id: projectId,
    cash_received: { state: 'known', buckets: [{ currency: 'USD', amount: '0.00' }], receipt_count: 0 },
    contract_invoiced: '0.00',
    remaining_to_invoice: '500000.00',
    invoices: [],
    budget: null,
    actuals: { currency: 'USD', as_of: '2026-10-17T00:00:00Z', total: '1200.00', excludes_restricted_rows: false,
      categories: [{ category: 'Labor', mapped: true, amount: '1200.00' }] },
  } as unknown as ProjectFinances);

  beforeEach(() => {
    projectsState.data = [];
    milestonesState.data = [];
    navigate.mockClear();
    vi.restoreAllMocks();
  });

  it('AC-PMP-006: a Finance reader sees Project finances on a Tender deal, fetched once for it, without the contract money strip', async () => {
    session.role = 'Finance';
    const getProjectFinances = vi.spyOn(repositories.revenue, 'getProjectFinances')
      .mockImplementation(async (projectId: string) => pipelineFinances(projectId));
    await renderAt('/projects/opp1');

    const finances = await screen.findByTestId('project-finances');
    await waitFor(() => expect(getProjectFinances).toHaveBeenCalledExactlyOnceWith('opp1'));
    await waitFor(() => expect(within(finances).getByText('Recorded spending')).toBeInTheDocument());
    // The won-project contract strip is not shown on a deal: no "% invoiced" lead and the contract-remaining
    // figure appears only inside Project finances, never as a header/money-block tile.
    expect(screen.queryByText(/% invoiced/i)).not.toBeInTheDocument();
    const remaining = screen.getAllByText('Contract remaining after cost');
    expect(remaining.every((node) => finances.contains(node))).toBe(true);
  });

  it('AC-PMP-006: an Engineer sees no Project finances on the deal and nothing is fetched', async () => {
    session.role = 'Engineer';
    const getProjectFinances = vi.spyOn(repositories.revenue, 'getProjectFinances')
      .mockImplementation(async (projectId: string) => pipelineFinances(projectId));
    await renderAt('/projects/opp1');

    expect(screen.getByLabelText('Project stage journey')).toBeInTheDocument();
    expect(screen.queryByTestId('project-finances')).not.toBeInTheDocument();
    expect(getProjectFinances).not.toHaveBeenCalled();
  });
});

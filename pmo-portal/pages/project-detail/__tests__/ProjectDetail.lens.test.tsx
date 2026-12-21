import { mockDocumentRegisterPage } from '@/pages/project-detail/tabs/__tests__/mockDocumentRegisterPage';
import type { DocumentRegisterPageOptions } from '@/src/lib/db/documents';
import { beforeAll, describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import { MemoryRouter, Routes, Route } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import ProjectDetail from '../ProjectDetail';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { formatCurrency } from '@/src/lib/format';
import { OverviewContent, ProjectSCurve } from '../lazyProjectChunks';

// The record's lazily loaded parts: load them first so the first render is not cold (#3524).
await Promise.all([import('../ProjectDetailRail'), import('../../sales/DealBand'), OverviewContent.preload(), ProjectSCurve.preload()]);

vi.mock('@/src/hooks/useProjectOverviewRead', () => ({ useProjectOverviewRead: () => ({ isLoading: false }) }));
vi.mock('../BillingMilestonesBlock', () => ({ BillingMilestonesBlock: () => null }));
vi.mock('@/src/hooks/useProjectFinances', () => ({ useProjectFinances: () => ({ data: { project_id: 'p1', contract_invoiced: null, remaining_to_invoice: null, invoices: [], budget: null, actuals: { currency: null, as_of: null, total: null, excludes_restricted_rows: false, categories: [] } }, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectVatEditability', () => ({ useProjectVatEditability: () => ({ data: { eligible: true, reason: null, hasInvoices: false }, isPending: false, isFetching: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD', useOrgCurrencyState: () => ({ currency: 'USD', isResolved: true, isError: false }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-12', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/hooks/useFxRates', () => ({ useFxRate: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }) }));

vi.mock('@/src/components/comments/CommentsSection', () => ({ CommentsSection: () => null }));
// ProjectErpLink reads the org's ERP binding through react-query; it has its own test (AC-SETUP-001).
vi.mock('@/pages/project-detail/ProjectErpLink', () => ({ ProjectErpLink: () => <div data-testid="project-erp-link">ERP link</div> }));

/**
 * AC-IXD-PROJ-004 (Model B canonical route, ADR-0020) + AC-IXD-PROJ-008 (UNIFIED page, ADR-0021,
 * supersedes ADR-0020 §1): `/projects/:id` is the ONE canonical detail route and renders the FULL
 * project detail layout (header + the five delivery tabs) at EVERY stage.
 *
 *  - pipeline (pre-win) → the delivery tabs (Overview/Budget/Procurement/Tasks/Documents) ARE
 *    rendered AND the DealBand deal banner (stepper + Advance/Mark won/Mark lost) renders
 *    ABOVE them, so a PM can plan budget/tasks/procurement while pursuing the deal. The delivery
 *    stat tiles + contract-value SoD editor stay delivery-only (the deal figures live in the banner).
 *  - onHand → the delivery tabs + SoD editor ARE rendered; the deal banner is NOT.
 */

const projectsState = {
  data: [] as ProjectWithRefs[],
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};

const pipelineState = {
  data: { stages: [], projects: [] as Array<Record<string, unknown>> },
  isPending: false,
  isError: false,
};
const tasksState = { data: [] as Array<Record<string, unknown>> };
const milestonesState = { data: [] as Array<Record<string, unknown>>, isPending: false, isError: false, refetch: vi.fn() };

// #566: the Overview tab renders <ProjectDrawdown>, whose data states are covered separately.
// Keep it in its loading state here so it contributes no text of its own to lens assertions.
vi.mock('@/src/hooks/useRevenue', async (orig) => ({
  ...(await orig<typeof import('@/src/hooks/useRevenue')>()),
  useSalesInvoices: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProgressBilling', () => ({
  useBoqItems: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectBilling: () => ({ data: { contractLines: [] }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('../ProjectProfitLossSection', () => ({ default: ({ projectId }: { projectId: string }) => <div data-testid="project-profit-loss">Project totals {projectId}</div> }));
vi.mock('@/src/hooks/useWorkOrders', () => ({
  useProjectDrawdown: () => ({ data: null, isPending: true, isError: false, refetch: vi.fn() }),
  useProjectWorkOrders: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));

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
vi.mock('@/src/hooks/useDashboard', () => ({ useSalesPipeline: () => pipelineState }));
// DealBand calls useQueryClient to invalidate after a transition.
vi.mock('@tanstack/react-query', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useQueryClient: () => ({ invalidateQueries: vi.fn(), getQueryData: vi.fn() }) };
});
vi.mock('@/src/lib/db/opportunity', () => ({
  useOpportunity: () => ({ data: undefined, isPending: false }),
}));
vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectWinEligibility: () => ({ data: 'allowed' }),
  useProjectTransition: () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isError: false,
    error: null,
    isPending: false,
  }),
}));
vi.mock('@/src/lib/db/projectTransitions', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, transitionProject: vi.fn().mockResolvedValue(undefined) };
});
const roleBox = vi.hoisted(() => ({ value: 'Project Manager' }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-alice', org_id: 'org-1' }, role: roleBox.value }),
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: roleBox.value, realRole: roleBox.value }),
}));
vi.mock('@/src/hooks/useBudget', () => ({
  useProjectBudget: () => ({ data: 0, isPending: false, isError: false, refetch: vi.fn() }),
  useBudgetVersions: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useBudgetMutations: () => ({
    createVersion: { mutateAsync: vi.fn() }, activate: { mutateAsync: vi.fn() },
    archive: { mutateAsync: vi.fn() }, cloneVersion: { mutateAsync: vi.fn() },
    returnVersion: { mutateAsync: vi.fn(), isPending: false },
    resubmitVersion: { mutateAsync: vi.fn(), isPending: false },
    deleteDraft: { mutateAsync: vi.fn() }, createLineItem: { mutateAsync: vi.fn() },
    deleteLineItem: { mutateAsync: vi.fn() },
  }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectCommittedSpend: () => ({ data: 0, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => ({ data: tasksState.data, isPending: false, isError: false, refetch: vi.fn() }),
  useAssignableProfiles: () => ({ data: [], isPending: false, isError: false }),
  useTaskMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false }, update: { mutateAsync: vi.fn(), isPending: false },
    updateStatus: { mutateAsync: vi.fn(), isPending: false }, remove: { mutateAsync: vi.fn(), isPending: false },
    addDependency: { mutateAsync: vi.fn(), isPending: false }, removeDependency: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
vi.mock('@/src/hooks/useDocuments', () => ({
  useDocumentRegisterPage: (_projectId: string, options: DocumentRegisterPageOptions) => mockDocumentRegisterPage(({ data: [], isPending: false, isError: false, refetch: vi.fn() }), options),
  useDocuments: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useDocumentMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false }, update: { mutateAsync: vi.fn(), isPending: false },
    transition: { mutateAsync: vi.fn(), isPending: false }, remove: { mutateAsync: vi.fn(), isPending: false },
  }),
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
const navigate = vi.fn();
vi.mock('react-router', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useNavigate: () => navigate };
});

const onHandRow = {
  id: 'p1', name: 'Innovate Corp HQ Fit-Out', code: 'PRJ-001', status: 'Ongoing Project',
  client_id: 'c2', project_manager_id: 'u-alice', contract_value: 5000000, currency: 'USD', budget: 4700000,
  spent: 2100000, start_date: '2026-01-01', end_date: '2026-12-18', contract_date: '2026-01-10',
  customer_contract_ref: 'CPO-2026-001', client: { name: 'Innovate Corp' }, pm: { full_name: 'Alice Manager' },
} as unknown as ProjectWithRefs;

const pipelineRow = {
  id: 'd1', name: 'Acme Tender Bid', code: 'OPP-0042', status: 'Tender Submitted',
  client_id: 'c1', project_manager_id: 'u-alice', contract_value: 1200000, currency: 'USD', budget: 0,
  spent: 0, start_date: null, end_date: null, contract_date: null,
  customer_contract_ref: null, client: { name: 'Acme' }, pm: { full_name: 'Alice Manager' },
} as unknown as ProjectWithRefs;

// A manager (PM real role) viewing a deal sees the pipeline lens's lifecycle controls
// (A-1 gate = Admin·Exec·PM). The role reaches usePermission via the mocked useEffectiveRole
// (above) → 'Project Manager', so the journey (lifecycle controls shown) is preserved.
const renderAt = async (path: string | { pathname: string; state?: unknown }) => {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <Routes>
          <Route path="/projects/:projectId/:tab?" element={<ProjectDetail />} />
          <Route path="/projects/:projectId" element={<ProjectDetail />} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
  // #1344: the old wait named project-detail-panel-loading, an id the demand-loading change
  // (#1469) retired — it asserted nothing and returned before the panel's Suspense fallback
  // cleared, racing the skeleton on a loaded machine (#1198 fixed the defaultTab fixture;
  // same binding here). When a tabpanel is up, its demand-loaded chunk must have landed
  // before any panel assertion; the not-found path has no tabpanel, and its settled
  // not-found view renders straight from the mocked record, so the wait is satisfied there.
  await waitFor(() => {
    const panel = screen.queryByRole('tabpanel');
    if (panel) expect(within(panel).queryAllByTestId('project-detail-panel-loading')).toHaveLength(0);
  });
  return view;
};

// #1905 pattern (as in ProjectDetail.scurve-demote): the /projects/p1/tasks case renders the
// real, lazy TasksTab chunk. Priming the import here keeps the helper's boundary wait off
// the cold transform window, so the wait binds the fallback, not machine speed.
beforeAll(async () => {
  await import('../tabs/TasksTab');
});

beforeEach(() => {
  roleBox.value = 'Project Manager';
  navigate.mockClear();
  projectsState.data = [];
  projectsState.isPending = false;
  pipelineState.data = { stages: [], projects: [] };
  tasksState.data = [];
  milestonesState.data = [];
  milestonesState.isPending = false;
  milestonesState.isError = false;
});

describe('ProjectDetail — stage-adaptive lens (AC-IXD-PROJ-004)', () => {
  it('keeps the non-billable meaning with the project progress figure', async () => {
    projectsState.data = [onHandRow];
    milestonesState.data = [{ id: 'phase-1', weight: 1, effective_pct: 50 }];
    const user = userEvent.setup();
    const view = await renderAt('/projects/p1');

    await user.hover(screen.getByRole('progressbar', { name: 'Project progress 50%' }));

    expect(await screen.findByRole('tooltip')).toHaveTextContent('Phase progress is not billable quantity.');
    view.unmount();
  });

  it.each(['Admin', 'Executive', 'Finance', 'Project Manager'])('%s sees the financial Overview blocks and contract value', async (role) => {
    roleBox.value = role;
    projectsState.data = [onHandRow];
    const view = await renderAt('/projects/p1');
    expect(screen.getByRole('heading', { name: 'Money position' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Budget' })).toBeInTheDocument();
    // L6: the contract value is shown once on the screen — in Money position, not again in the header facts.
    expect(within(screen.getByRole('region', { name: /Money position/ })).getByText(formatCurrency(5_000_000, 'USD'))).toBeInTheDocument();
    expect(within(screen.getByLabelText('Project facts')).queryByText(/5,000,000/)).not.toBeInTheDocument();
    view.unmount();
  });

  it('keeps Engineer financial-free while showing assigned task attention and phases', async () => {
    projectsState.data = [onHandRow];
    roleBox.value = 'Engineer';
    tasksState.data = [{ id: 'task-17', name: 'Review drawings', status: 'Blocked', assignee_id: 'u-alice', end_date: '2000-01-01' }];
    const engineer = await renderAt('/projects/p1');
    const myTasks = screen.getByRole('region', { name: /My open tasks/ });
    expect(within(myTasks).getByRole('link', { name: '1 open tasks' })).toHaveAttribute('href', '/projects/p1/tasks?scope=mine&status=open');
    expect(screen.queryByRole('heading', { name: /Needs attention/ })).not.toBeInTheDocument();
    expect(screen.queryAllByText('Review drawings is blocked')).toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'Phase timeline' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Money position' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Budget' })).not.toBeInTheDocument();
    expect(screen.queryByText(/5,000,000/)).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Budget' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Contract' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Project details' }));
    expect(await screen.findByTestId('project-detail-rail')).toBeInTheDocument();
    expect(screen.getByTestId('project-erp-link')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change status' })).not.toBeInTheDocument();
    // AC-IXD-PROJ-W5-C3-09: an Engineer is never offered the contract-value editor or its read-only lock.
    expect(screen.queryByRole('button', { name: /contract value/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /contract value/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('contract-value-read-explanation')).not.toBeInTheDocument();
    expect(screen.queryByTestId('contract-value-sod')).not.toBeInTheDocument();
    engineer.unmount();
  });

  it('keeps pipeline Engineers on the task lens without exposing estimated budget', async () => {
    roleBox.value = 'Engineer';
    projectsState.data = [{ ...pipelineRow, status: 'Leads' } as ProjectWithRefs];
    tasksState.data = [{ id: 'task-pipeline', name: 'Review scope', status: 'Blocked', assignee_id: 'u-alice', end_date: '2000-01-01' }];
    await renderAt('/projects/d1');

    const myTasks = screen.getByRole('region', { name: /My open tasks/ });
    expect(within(myTasks).getByRole('link', { name: '1 open tasks' })).toHaveAttribute('href', '/projects/d1/tasks?scope=mine&status=open');
    expect(screen.queryByRole('heading', { name: /Needs attention/ })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Phase timeline' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Budget' })).not.toBeInTheDocument();
    expect(screen.queryByText(/1,200,000/)).not.toBeInTheDocument();
  });

  it('AC-009 support: Overview mounts project totals once, inside Money position, before the phase timeline and Activity', async () => {
    projectsState.data = [onHandRow];
    await renderAt('/projects/p1');
    const totals = screen.getAllByTestId('project-profit-loss');
    expect(totals).toHaveLength(1);
    expect(totals[0]).toHaveTextContent('Project totals p1');
    expect(within(screen.getByRole('region', { name: /Money position/ })).getByTestId('project-profit-loss')).toBe(totals[0]);
    const phases = screen.getByRole('heading', { name: 'Phase timeline' });
    const activity = screen.getByRole('button', { name: /Activity · \d+ comments/ });
    expect(totals[0].compareDocumentPosition(phases) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(phases.compareDocumentPosition(activity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('AC-009 support: other tabs and an unavailable project do not mount project totals', async () => {
    projectsState.data = [onHandRow];
    const tasks = await renderAt('/projects/p1/tasks');
    expect(await screen.findByRole('tab', { name: 'Tasks 0', selected: true })).toBeInTheDocument();
    expect(screen.queryByTestId('project-profit-loss')).not.toBeInTheDocument();
    tasks.unmount();
    projectsState.data = [];
    await renderAt('/projects/missing');
    expect(screen.queryByTestId('project-profit-loss')).not.toBeInTheDocument();
  });

  it('AC-IXD-PROJ-004: Finance opens Change contract value from the compact header More menu', async () => {
    roleBox.value = 'Finance';
    projectsState.data = [onHandRow];
    await renderAt('/projects/p1');

    // header is shared across lenses
    expect(screen.getByRole('heading', { name: 'Innovate Corp HQ Fit-Out' })).toBeInTheDocument();
    // Finance can open project areas, but the SoD editor stays behind its explicit action.
    expect(screen.getByRole('tablist', { name: /project sections/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Budget' })).toBeInTheDocument();
    expect(screen.queryByTestId('contract-value-sod')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Change contract value' }));
    expect(screen.getByTestId('contract-value-sod')).toBeInTheDocument();
    expect(screen.getByLabelText('Contract value')).toBeInTheDocument();
    // the pipeline lens is NOT mounted
    expect(screen.queryByLabelText('Project stage journey')).toBeNull();
    expect(screen.queryByRole('button', { name: /Advance to/i })).toBeNull();
  });

  it('AC-IXD-PROJ-008 (ADR-0021): a pipeline record shows DealBand with Overview, Budget, Tasks and Documents', async () => {
    projectsState.data = [pipelineRow];
    // the live status/value also flows through the pipeline cache
    pipelineState.data = {
      stages: [],
      projects: [{ id: 'd1', name: 'Acme Tender Bid', client_name: 'Acme', status: 'Tender Submitted', contract_value: 1200000, win_probability: 0.5 }],
    };
    await renderAt('/projects/d1');

    // shared header
    expect(screen.getByRole('heading', { name: 'Acme Tender Bid' })).toBeInTheDocument();
    // project journey banner: project stage stepper + the Advance/Mark won/Mark lost affordances
    expect(screen.getByLabelText('Project stage journey')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Advance to/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mark won/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Mark lost/i })).toBeInTheDocument();
    // A deal can be planned in Budget and Tasks before it is won; Procurement and Contract are
    // not available until it reaches delivery.
    expect(screen.getByRole('tablist', { name: /project sections/i })).toBeInTheDocument();
    const tabs = Array.from(screen.getByRole('tablist', { name: /project sections/i }).querySelectorAll('[role="tab"]')).map((tab) => tab.textContent);
    expect(tabs).toEqual(['Overview', 'Budget', 'Tasks', 'Documents']);
    // the contract-value SoD editor stays delivery-only (the deal's value lives in the banner).
    expect(screen.queryByTestId('contract-value-sod')).toBeNull();
  });

  // list-working-set-return (#682, AC-LRC-004): ProjectDetail forwards its OWN router
  // location.state down to DealBand, so a project opened from a narrowed Sales Pipeline
  // resolves its quiet Sales link to that captured URL end-to-end (not just at DealBand's
  // own isolated-render level, proven separately in wave5-c3-pr2.test.tsx).
  it('AC-LRC-004: ProjectDetail forwards the captured Sales list-return context to the DealBand Sales link', async () => {
    projectsState.data = [pipelineRow];
    pipelineState.data = {
      stages: [],
      projects: [{ id: 'd1', name: 'Acme Tender Bid', client_name: 'Acme', status: 'Tender Submitted', contract_value: 1200000, win_probability: 0.5 }],
    };
    await renderAt({
      pathname: '/projects/d1',
      state: { pmoListReturn: { list: 'sales', path: '/sales?status=Tender+Submitted' } },
    });
    const link = screen.getByRole('link', { name: /back to sales pipeline/i });
    expect(link).toHaveAttribute('href', '/sales?status=Tender+Submitted');
  });
});

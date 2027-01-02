import { mockDocumentRegisterPage } from '@/pages/project-detail/tabs/__tests__/mockDocumentRegisterPage';
import type { DocumentRegisterPageOptions } from '@/src/lib/db/documents';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { getPageAnnouncement } from '@/src/components/ui/__tests__/announcementTestQueries';
import { setTaskOwnership, setProjectBindings } from '@/src/lib/adapterSeam/ownershipCache';
import ProjectDetail from '../ProjectDetail';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const seed = [
  { id: 'p1', name: 'Innovate Corp HQ Fit-Out', code: 'PRJ-001', status: 'Ongoing Project',
    client_id: 'c2', project_manager_id: 'u-alice', contract_value: 5000000, currency: 'USD', budget: 4700000,
    spent: 2100000, start_date: '2026-01-01', end_date: '2026-12-18', contract_date: '2026-01-10',
    customer_contract_ref: 'CPO-2026-001', client: { name: 'Innovate Corp' }, pm: { full_name: 'Alice Manager' } },
] as unknown as ProjectWithRefs[];

const projectsState = { data: seed, isPending: false, isError: false, refetch: vi.fn() };
const committedSpendState = { data: 2_350_000 };
const projectProcurementsState = { data: [] as unknown[] };
// The by-id opportunity read (the fallback for a record outside the active cache) — mutable so a test
// can fail it independently of the list read.
const oppState = { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() };
// CW-7: the role drives RBAC-gated affordances; it is mutable so a test can render the page as a
// different role (e.g. Engineer) and assert the role-INVARIANT default tab.
const { roleBox, desktopBox, projectMutations, projectTransition, budgetVersionsBox, budgetPositionsBox, committedSpendHook, milestoneBox } = vi.hoisted(() => ({
  // Records the arguments so a test can prove which project-wide reads a role triggers.
  committedSpendHook: vi.fn(),
  budgetVersionsBox: { value: [] as unknown[] },
  milestoneBox: { value: [] as Array<{ id: string; weight: number; effective_pct: number }> },
  budgetPositionsBox: { value: {} as Record<string, unknown> },
  roleBox: { value: 'Project Manager' as string },
  desktopBox: { value: true },
  projectMutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    updateHeader: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    setContractValue: { mutateAsync: vi.fn(), isPending: false },
  },
  projectTransition: {
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isError: false,
    error: null,
    isPending: false,
  },
}));
const statementStartup = vi.hoisted(() => ({ overview: { isLoading: false }, catalogue: vi.fn(() => ({ data: undefined, isPending: true, eligible: true })) }));
vi.mock('@/src/hooks/useFinancialStatements', () => ({ useFinancialStatementCatalogue: statementStartup.catalogue, useFinancialStatement: () => ({ data: undefined, isPending: true }) }));
vi.mock('@/src/hooks/useOdooLedger', async (original) => ({ ...await original<object>(), useOdooLedgerMode: () => ({ odoo: false, pending: false, error: false, retry: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectOverviewRead', () => ({ useProjectOverviewRead: () => statementStartup.overview }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => projectsState,
  // #840: the detail route reads ONE project by id (any stage), never the whole list. `oppState`
  // stands in for a record outside `projectsState` (a pre-win / lost deal) — both are the one read.
  useProject: (id: string) => ({
    data: (projectsState.data ?? []).find((p) => p.id === id) ?? oppState.data ?? null,
    isPending: projectsState.isPending || oppState.isPending,
    isError: projectsState.isError || oppState.isError,
    refetch: projectsState.refetch,
  }),
  // The detail header consumes these (Edit/Archive/contract_value SoD + the FK pickers).
  useProjectMutations: () => projectMutations,
  useClientCompanies: () => ({ data: [], isError: false }),
  useProjectManagers: () => ({ data: [], isError: false }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-alice', org_id: 'org-1' }, role: roleBox.value }),
}));
// ADR-0016: the Budget tab (ProjectBudget) + ProjectStatusControl gate write on the REAL
// role via usePermission, so the mock supplies realRole (equal to effectiveRole here).
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: roleBox.value, realRole: roleBox.value }) }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => desktopBox.value }));
// Budget tab mounts the real ProjectBudget — stub its data hooks to avoid network.
vi.mock('@/src/hooks/useBudget', () => ({
  // AC-W2-1-FE-01: budget utilization reads from useProjectBudget (derived from Active version
  // line-items). Return 4,700,000 to match the seed project so the 50% util assertion holds.
  useProjectBudget: () => ({ data: 4_700_000, isPending: false, isError: false, refetch: vi.fn() }),
  useBudgetVersions: () => ({ data: budgetVersionsBox.value, isPending: false, isError: false, refetch: vi.fn() }),
  useBudgetDistribution: () => ({ data: null, isPending: false, isFetching: false, isError: false, refetch: vi.fn() }),
  useBudgetActivationPrecheck: () => ({ data: undefined, isPending: false, isError: false }),
  useBudgetArchiveTargets: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useBudgetActivationMode: () => ({ data: undefined, isPending: false, isError: false }),
  useBudgetMutations: () => ({
    createVersion: { mutateAsync: vi.fn() }, activate: { mutateAsync: vi.fn() },
    archive: { mutateAsync: vi.fn() }, cloneVersion: { mutateAsync: vi.fn() },
    returnVersion: { mutateAsync: vi.fn(), isPending: false },
    resubmitVersion: { mutateAsync: vi.fn(), isPending: false },
    deleteDraft: { mutateAsync: vi.fn() }, createLineItem: { mutateAsync: vi.fn() },
    deleteLineItem: { mutateAsync: vi.fn() },
    switchDraftMode: { mutateAsync: vi.fn() },
    saveDistribution: { mutateAsync: vi.fn() },
  }),
}));
vi.mock('@/src/hooks/useProjectFinances', () => ({
  useProjectFinances: () => ({ data: { project_id: 'p1', contract_invoiced: null, remaining_to_invoice: null, invoices: [], budget: null, actuals: { currency: 'USD', total: '2350000.00', as_of: null, excludes_restricted_rows: false, categories: [{ category: 'Labor', mapped: true, amount: '2350000.00' }] } }, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({
  useProjectBudgetPositions: (projectIds: string[]) => ({
    data: projectIds.length ? budgetPositionsBox.value : {},
    isPending: false,
    isError: false,
    fetchStatus: 'idle',
    refetch: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useProgressBilling', () => ({
  useBoqItems: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectBilling: () => ({ data: { contractLines: [] }, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useErpPurchases', () => ({
  useErpPurchases: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useErpOrphans: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectProcurements: () => ({ data: projectProcurementsState.data, isPending: false, isError: false, refetch: vi.fn() }),
  useProjectCommittedSpend: (...args: unknown[]) => committedSpendHook(...args),
}));
vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectTransition: () => projectTransition,
  // ProjectStatusControl composes the win-eligibility preflight (3700397d9); the shell tests here
  // assert layout/journeys, so the preflight answers 'allowed' without a QueryClient.
  useProjectWinEligibility: () => ({ data: 'allowed' }),
}));
// Model B: ProjectDetail falls back to a by-id opportunity fetch for records not in the active
// projects cache. The seed here is on-hand (in the cache), so this is disabled — stub it to
// avoid needing a QueryClient.
vi.mock('@/src/lib/db/opportunity', () => ({
  useOpportunity: () => oppState,
}));
// MilestoneStrip now mounts in the header area — stub its hooks to avoid network.
vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => ({ data: milestoneBox.value, isPending: false, isError: false, refetch: vi.fn() }),
  useMilestoneMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    setTaskMilestone: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
// Tasks tab mounts the real TasksTab — stub its data hooks (empty register) to avoid network.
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
vi.mock('../ProjectSCurve', () => ({ default: () => null }));
vi.mock('@/pages/project-detail/ProjectErpLink', () => ({ ProjectErpLink: () => <div data-testid="project-erp-link">ERP link</div> }));
// The Documents tab is now a real register (no longer a deferred placeholder); stub its
// data hooks so the shell test stays a pure shell test (no network / no QueryClient needed).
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
// Tabs are gone — back-nav is a plain react-router navigate (AC-NAV-007).
const navigate = vi.fn();
vi.mock('react-router', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useNavigate: () => navigate };
});

// The Budget tab mounts ProjectBudget, which uses useToast — needs a provider.
// B-9 (AC-W2-IA-004): all tabs are now deep-linkable via /projects/:projectId/:tab.
// Both the `:tab` route and the bare `:projectId` route are registered so navigation
// after a tab click (which goes to /projects/:projectId/:tab) keeps rendering ProjectDetail.
// Tab bodies are React.lazy chunks; under a parallel test run their first import can exceed findBy's 1s default.
const LAZY_TAB_TIMEOUT = 5000;
const freshClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

const preloadTab = async (path: string | { pathname: string }) => {
  const pathname = typeof path === 'string' ? path : path.pathname;
  const tab = pathname.split('/')[3] ?? 'overview';
  // The header loads its status control, ERP link and approval pins on demand, on every tab.
  await Promise.all([import('../../../components/ProjectStatusControl'), import('../ProjectErpLink'), import('../ProjectApprovalPins')]);
  switch (tab) {
    case 'budget': await import('../tabs/BudgetTab'); break;
    case 'procurement': await import('../tabs/ProcurementTab'); break;
    case 'tasks': await import('../tabs/TasksTab'); break;
    case 'documents': await import('../tabs/DocumentsTab'); break;
    case 'work-orders': await import('../tabs/WorkOrdersTab'); break;
    case 'billing': await import('../tabs/BillingTab'); break;
    // The overview is not a lazy tab module, but it loads the activity footer, the side rail, the form and the
    // performance prefetch on demand. Load them first so the wait below measures the shell, not a cold module transform.
    default:
      await Promise.all([import('../ProjectActivity'), import('../ProjectDetailRail'), import('../../../components/ProjectFormModal'), import('../ProjectPerformance'), import('../lazyProjectChunks'), import('../StageHistory'), import('../../sales/DealBand')]);
      break;
  }
};

// list-working-set-return (#682, AC-LRC-003): a plain string entry is the direct-link case (no
// captured list context); an { pathname, state } entry lets a test seed a validated
// `pmoListReturn` context as though the record were opened from a narrowed Projects list.
const renderAt = async (path: string | { pathname: string; state?: unknown }) => {
  // These tests cover the settled shell; route-chunk loading has separate coverage.
  await preloadTab(path);
  const view = render(
    <QueryClientProvider client={freshClient()}>
      <MemoryRouter initialEntries={[path]}>
        <ToastProvider>
          <Routes>
            <Route path="/projects/:projectId/:tab" element={<ProjectDetail />} />
            <Route path="/projects/:projectId" element={<ProjectDetail />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  // #1344: the old wait named project-detail-panel-loading, an id the demand-loading change
  // (#1469) retired — it asserted nothing and returned before the panel's Suspense fallback
  // cleared, racing the skeleton on a loaded machine (#1198 fixed the defaultTab fixture;
  // same binding here). When a tabpanel is up, its demand-loaded chunk (primed by preloadTab
  // above) must have landed before any panel assertion. The pending-skeleton, not-found and
  // load-error paths have no tabpanel — their settled views render straight from the mocked
  // record and several tests assert exactly those — so the wait is satisfied there.
  await waitFor(() => {
    // The Procurement tab embeds a list with its own tabpanel, so the section's panel is the outermost one.
    const panel = screen.queryAllByRole('tabpanel').find((candidate) => candidate.id.startsWith('project-detail-tabpanel-'));
    if (panel) expect(within(panel).queryAllByTestId('project-detail-panel-loading')).toHaveLength(0);
  }, { timeout: LAZY_TAB_TIMEOUT });
  return view;
};

describe('ProjectDetail shell (decomposition)', () => {
  // Prime the lazy tab chunks before the first test so cold imports never eat into a test's timeout (#1905).
  // The four chunks' first transform on a loaded box (contabo) can exceed the 15s default hookTimeout —
  // the box run of 2026-12-02 died right here with all 35 tests skipped. A local module import cannot
  // hang (it resolves or throws), so the larger cap only delays failure reporting; it never masks a hang.
  beforeAll(async () => {
    await Promise.all([
      import('../tabs/BudgetTab'),
      import('../tabs/ProcurementTab'),
      import('../tabs/TasksTab'),
      import('../tabs/DocumentsTab'),
    ]);
  }, 120_000);

  beforeEach(() => {
    statementStartup.overview.isLoading = false;
    statementStartup.catalogue.mockClear();
    // TasksTab gates its write affordances on the synced per-project route (ADR-0056); seed the
    // module cache so a PM's structure permissions are evaluated against a known route.
    setTaskOwnership([]);
    setProjectBindings([]);
    projectsState.data = seed;
    milestoneBox.value = [];
    projectsState.isPending = false;
    projectsState.isError = false;
    projectsState.refetch.mockReset();
    oppState.data = undefined;
    oppState.isPending = false;
    oppState.isError = false;
    oppState.refetch.mockReset();
    committedSpendState.data = 2_350_000;
    projectProcurementsState.data = [];
    committedSpendHook.mockReset();
    committedSpendHook.mockImplementation(() => ({ data: committedSpendState.data, isPending: false, isError: false, commitmentSource: 'pmo', ledgerBasis: 'erp', refetch: vi.fn() }));
    budgetVersionsBox.value = [];
    budgetPositionsBox.value = {
      p1: {
        projectId: 'p1', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '100.00',
        spent: '50.00', openCommitment: '40.00', consumption: '90.00', complete: true, usedRatio: '0.9', usedPercent: '90',
      },
    };
    roleBox.value = 'Project Manager';
    desktopBox.value = true;
    navigate.mockClear();
    Object.values(projectMutations).forEach((m) => {
      m.mutateAsync.mockReset();
      m.mutateAsync.mockResolvedValue(undefined);
      m.isPending = false;
    });
  });

  it('renders the cached identity and opens project details and actions from the header menu', async () => {
    await renderAt('/projects/p1');
    expect(screen.getByRole('heading', { name: 'Innovate Corp HQ Fit-Out' })).toBeInTheDocument();
    const tabs = screen.getByRole('tablist', { name: /project sections/i });
    expect(within(tabs).getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');

    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Project details' }));
    expect(await screen.findByRole('button', { name: 'Change status' })).toBeInTheDocument();
    expect(await screen.findByTestId('project-erp-link')).toBeInTheDocument();
    const details = await screen.findByTestId('project-detail-rail');
    expect(within(details).getByText('Customer')).toBeInTheDocument();
    expect(within(details).getByText('Innovate Corp')).toBeInTheDocument();
    expect(within(details).getByText('Project manager')).toBeInTheDocument();
    expect(within(details).getByText('Alice Manager')).toBeInTheDocument();
    expect(within(details).getByText('Customer PO ref')).toBeInTheDocument();
    expect(within(details).getByText('CPO-2026-001')).toBeInTheDocument();
    expect(within(details).getByText('Contract date')).toBeInTheDocument();
    // PD-A: the header status is the one status display; project details carry no Status row or help paragraph.
    expect(within(details).queryByText('Status')).not.toBeInTheDocument();
    expect(within(details).queryByText(/Move the project through its delivery stages/)).not.toBeInTheDocument();

    expect(screen.queryByText('Project information')).not.toBeInTheDocument();
  });

  it('F4: the tax setup link opens the contract-value editor that holds the tax fields', async () => {
    await renderAt('/projects/p1?edit=contract-value');
    expect(await screen.findByTestId('contract-tax-treatment')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('S04: puts progress in the project facts row and canonical before-tax budget use in the Budget total row', async () => {
    projectsState.data = [{ ...seed[0], last_update: '2026-11-01T00:00:00Z' } as ProjectWithRefs];
    budgetVersionsBox.value = [{ id: 'bv1', status: 'Active', total: 100, line_items: [{ id: 'li1', category: 'Labor', budgeted_amount: 100 }] }];
    milestoneBox.value = [{ id: 'phase-1', weight: 1, effective_pct: 50 }];
    const consoleError = vi.spyOn(console, 'error');
    await renderAt('/projects/p1');
    // The phase rows are keyed by the phase's own id, as the database always returns it.
    expect(consoleError.mock.calls.filter(([message]) => String(message).includes('unique "key" prop'))).toEqual([]);
    consoleError.mockRestore();
    const facts = screen.getByRole('region', { name: 'Project facts' });
    const budget = screen.getByRole('region', { name: 'Budget' });

    // Spending is 50 of 100; the open orders (40) are named apart and never raise it to 90.
    const total = within(budget).getByTestId('budget-total-row');
    expect(total).toHaveTextContent('$50 of $100');
    expect(total).toHaveTextContent('50%');
    expect(budget).toHaveTextContent('Committed $40');
    expect(total).not.toHaveTextContent(/90%|\$90/u);
    expect(facts).toHaveTextContent(/Progress.*50%/u);
    expect(facts).not.toHaveTextContent('Budget used');
    // "Updated" sits at the end of the section tab row, not in a row of its own under the facts.
    expect(within(screen.getByTestId('project-section-tabs')).getByText(/^Updated /u)).toBeInTheDocument();
  });

  it('the header reads name, identity line (customer, number), then the labelled facts, with Updated at the end of the tab row, and keeps the customer named for assistive tech', async () => {
    projectsState.data = [{ ...seed[0], last_update: '2026-11-01T00:00:00Z' } as ProjectWithRefs];
    await renderAt('/projects/p1');
    const header = screen.getByTestId('record-header');
    const identity = within(header).getByTestId('project-identity-line');
    const facts = within(header).getByRole('region', { name: 'Project facts' });
    // Customer then project number, read apart (the visual dot is a separator drawn by CSS).
    expect(identity).toHaveTextContent(/Innovate Corp$/u);
    expect(screen.getByText('PRJ-001')).toBeInTheDocument();
    expect(identity.querySelector('.sr-only')).toHaveTextContent('Customer');
    expect(within(header).getByTestId('record-holder-line')).toHaveTextContent('Alice Manager');
    expect(facts).not.toHaveTextContent('Alice Manager');
    expect(facts).not.toHaveTextContent(/Updated/u);
    expect(within(screen.getByTestId('project-section-tabs')).getByText(/^Updated /u)).toBeInTheDocument();
    // Document order is the reading order: name, identity, facts.
    const order = [screen.getByRole('heading', { level: 1 }), identity, facts];
    order.slice(1).forEach((el, i) => expect(order[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
  });

  it('phone: the header carries the project name visibly, with the status tags right under it before the identity line', async () => {
    desktopBox.value = false;
    await renderAt('/projects/p1');
    const header = screen.getByTestId('record-header');
    const name = within(header).getByRole('heading', { level: 1, name: 'Innovate Corp HQ Fit-Out' });
    // No top bar carries the name on a phone, so the heading must not be screen-reader-only there.
    expect(name.className).not.toMatch(/sr-only/);
    const status = within(header).getByText('Ongoing');
    const identity = within(header).getByTestId('project-identity-line');
    expect(name.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(status.compareDocumentPosition(identity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('names the project manager as the holder in the header, from the manager the page already reads, with History', async () => {
    await renderAt('/projects/p1');
    const header = screen.getByTestId('record-header');
    const line = within(header).getByTestId('record-holder-line');
    expect(line).toHaveTextContent('Held by Alice Manager (project manager).');
    expect(line).not.toHaveTextContent('Next:');
    expect(within(line).getByRole('button', { name: 'History' })).toBeInTheDocument();
  });

  it('on a phone the last update sits in Project details, not in the header or the tab row', async () => {
    projectsState.data = [{ ...seed[0], last_update: '2026-11-01T00:00:00Z' } as ProjectWithRefs];
    desktopBox.value = false;
    await renderAt('/projects/p1');
    expect(within(screen.getByTestId('record-header')).queryByText(/^Updated /u)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Project details' }));
    await waitFor(() => expect(screen.getAllByText(/^Updated /u).some((node) => !node.closest('.max-sm\\:hidden'))).toBe(true));
  });

  it('keeps the project incidents link in the header menu, with no row of links under the facts', async () => {
    await renderAt('/projects/p1');
    expect(screen.queryByRole('link', { name: 'Project incidents' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Project incidents' })).toBeInTheDocument();
  });

  it('opens the daily profit of the project from the header menu, for a person who reads its money', async () => {
    await renderAt('/projects/p1');
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Daily profit' }));
    expect(navigate).toHaveBeenCalledWith('/daily-profit?project=p1');
  });

  it('has no daily profit in the header menu for a person who reads no money', async () => {
    roleBox.value = 'Engineer';
    await renderAt('/projects/p1');
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await screen.findByRole('menuitem', { name: 'Copy link' });
    expect(screen.queryByRole('menuitem', { name: 'Daily profit' })).not.toBeInTheDocument();
  });

  it('2057: Copy link lives in the More actions menu', async () => {
    await renderAt('/projects/p1');
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Copy link' })).toBeInTheDocument();
  });

  it('UIP-005: Overview owns the phase planner below the tab navigation', async () => {
    await renderAt('/projects/p1');
    const panel = screen.getByRole('tabpanel');
    expect(screen.getByRole('tablist', { name: /Project sections/i }).compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(panel).getByRole('heading', { name: 'Phase timeline' })).toBeInTheDocument();
    // L10: the Overview shows the phases; a PM opens the planner from the phase block itself.
    await userEvent.click(within(panel).getByRole('button', { name: 'Update phases' }));
    expect(within(panel).getByTestId('milestone-strip-empty')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Plan delivery phases' })).toBeInTheDocument();
  });

  it('#3592: Done in the phase form returns the focus to the header\'s Update phases', async () => {
    await renderAt('/projects/p1');
    const opener = () => within(screen.getByTestId('record-header-actions')).getByRole('button', { name: 'Update phases' });
    await userEvent.click(opener());
    await userEvent.click(within(screen.getByRole('tabpanel')).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(opener()).toHaveFocus());
  });

  it('UIP-005 / PD-A: Tasks with no phases shows no phase line at all and not the full planner', async () => {
    await renderAt('/projects/p1/tasks');
    expect(await screen.findByText(/no tasks yet/i, undefined, { timeout: LAZY_TAB_TIMEOUT })).toBeInTheDocument();
    expect(screen.queryByTestId('milestone-strip-empty')).not.toBeInTheDocument();
    expect(screen.queryByTestId('milestone-summary')).not.toBeInTheDocument();
    expect(screen.queryByText('No delivery phases yet')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Phase timeline' })).not.toBeInTheDocument();
  });

  it('phone: a tab other than Overview shows the name, status and tabs only, so its work starts on the first screen', async () => {
    desktopBox.value = false;
    await renderAt('/projects/p1/documents');
    const header = screen.getByTestId('record-header');
    expect(within(header).getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(within(header).queryByText(/^PO /)).not.toBeInTheDocument();
    expect(screen.queryByTestId('project-facts-line')).not.toBeInTheDocument();
    expect(within(header).queryByRole('button', { name: 'History' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('record-mobile-primary')).not.toBeInTheDocument();
  });

  it('phone: Overview keeps every fact and names the project manager once', async () => {
    desktopBox.value = false;
    await renderAt('/projects/p1');
    const header = screen.getByTestId('record-header');
    expect(within(header).getByRole('button', { name: 'History' })).toBeInTheDocument();
    expect(within(header).getByText('Dates')).toBeInTheDocument();
    expect(within(header).queryByText('Project manager')).not.toBeInTheDocument();
  });

  it('UX-002: mobile keeps Edit and record-wide transitions discoverable in the menu', async () => {
    desktopBox.value = false;
    await renderAt('/projects/p1/documents');

    expect(await within(screen.getByRole('tabpanel')).findByText('Document register', undefined, { timeout: LAZY_TAB_TIMEOUT })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Project details' }));
    expect(await screen.findByRole('button', { name: /change status/i })).toBeInTheDocument();
  });

  it('CW-7: /projects/:id defaults to Overview for EVERY role — the URL is role-invariant (Engineer)', async () => {
    // Wayfinding bug fix: the same URL must resolve to the same default tab for every role.
    // Previously delivery-forward roles (Engineer) landed on Tasks → a role-variant URL.
    roleBox.value = 'Engineer';
    await renderAt('/projects/p1');
    const tabs = screen.getByRole('tablist', { name: /project sections/i });
    expect(within(tabs).getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
    expect(within(tabs).getByRole('tab', { name: 'Tasks' })).toHaveAttribute('aria-selected', 'false');
  });

  it('opens the project edit form from the header menu, beside the filled Update phases action', async () => {
    await renderAt('/projects/p1');
    expect(within(screen.getByTestId('record-header-actions')).getByRole('button', { name: 'Update phases' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByDisplayValue('Innovate Corp HQ Fit-Out')).toBeInTheDocument();
  });

  it('keeps complete Actual separate from PMO purchase commitments in Budget vs actual', async () => {
    committedSpendState.data = 2_350_000;
    // L12: the committed figure is the Budget tab's category-row total (Ordered…Paid procurements, Uncategorized included).
    projectProcurementsState.data = [
      { status: 'Ordered', budget_category: 'Labor', approved_total_value: 2_000_000, total_value: 2_000_000, currency: 'USD' },
      { status: 'Paid', budget_category: null, approved_total_value: null, total_value: 350_000, currency: 'USD' },
    ];
    budgetVersionsBox.value = [{ id: 'bv1', status: 'Active', total: 4_700_000,
      line_items: [{ id: 'li1', category: 'Labor', budgeted_amount: 4_700_000 }] }];
    budgetPositionsBox.value = { p1: {
      projectId: 'p1', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '4700000.00',
      spent: '2350000.00', openCommitment: '2350000.00', consumption: '4700000.00', complete: true, usedRatio: '1.0', usedPercent: '100',
    } };
    await renderAt('/projects/p1');

    expect(screen.queryByText('PMO purchase orders')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Budget' })).toBeInTheDocument();
    expect(screen.getByTestId('budget-total-row')).toHaveTextContent('$2,350,000 of $4,700,000');
    expect(screen.getByText(/Committed \$2,350,000/)).toBeInTheDocument();
  });

  it.each(['Project Manager', 'Finance'])('UIP-006: %s contract and committed values remain visible', async (role) => {
    roleBox.value = role;
    projectsState.data = [{ ...seed[0], tax_treatment: 'exclusive' } as unknown as ProjectWithRefs];
    committedSpendState.data = 2_360_000;
    projectProcurementsState.data = [
      { status: 'Paid', budget_category: 'Labor', approved_total_value: 1_680_000, total_value: 1_680_000, currency: 'USD' },
      { status: 'Ordered', budget_category: 'Labor', approved_total_value: 680_000, total_value: 680_000, currency: 'USD' },
    ];
    budgetVersionsBox.value = [{ id: 'bv1', status: 'Active', total: 4_700_000,
      line_items: [{ id: 'li1', category: 'Labor', budgeted_amount: 4_700_000 }] }];
    budgetPositionsBox.value = { p1: {
      projectId: 'p1', ledgerBasis: 'pmo', currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '4700000.00',
      spent: '2350000.00', openCommitment: '2360000.00', consumption: '4710000.00', complete: true, usedRatio: '1.0021', usedPercent: '100',
    } };
    await renderAt('/projects/p1');

    const contractAmount = within(screen.getByRole('region', { name: 'Project facts' })).getByTestId('contract-value-amount');
    expect(contractAmount).toBeVisible();
    const budgetActual = screen.getByRole('region', { name: 'Budget' });
    expect(screen.getByRole('region', { name: 'Money position' })).toHaveTextContent('USD · excl. tax');
    expect(within(budgetActual).getByText(/Committed \$2,360,000/)).toBeVisible();
    projectsState.data = seed;
  });

  it('AC-SEC-229: an Engineer sees no project-wide purchase-order or spend figure — their purchasing read covers only their own requests', async () => {
    roleBox.value = 'Engineer';
    committedSpendState.data = 2_350_000;
    budgetVersionsBox.value = [{ id: 'bv1', status: 'Active', total: 4_700_000, line_items: [] }];
    await renderAt('/projects/p1');

    // Engineer's limited purchasing read must not produce a project-wide spend figure.
    expect(screen.queryByText('PMO purchase orders')).not.toBeInTheDocument();
    expect(screen.queryByText('$2,350,000.00')).not.toBeInTheDocument();
    expect(screen.queryByText(/committed in purchase orders/)).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Money position' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Budget' })).not.toBeInTheDocument();
    expect(committedSpendHook).not.toHaveBeenCalled();
  });

  it('switches to the Procurement tab and shows its real (empty) state', async () => {
    const view = await renderAt('/projects/p1');
    // `navigate` is mocked here, so the click proves the route change and the Procurement route
    // proves the panel. (PD-B: Overview no longer carries an empty procurement card that used to
    // satisfy this assertion without the tab ever changing.)
    await userEvent.click(screen.getByRole('tab', { name: 'Procurement' }));
    expect(navigate).toHaveBeenCalledWith('/projects/p1/procurement', expect.anything());
    view.unmount();
    await renderAt('/projects/p1/procurement');
    expect(await within(document.getElementById('project-detail-tabpanel-procurement')!).findByText(/No procurements yet/i, undefined, { timeout: LAZY_TAB_TIMEOUT })).toBeInTheDocument();
  });

  it('AC-LRC-003: a tab switch forwards the current location.state so return context survives it', async () => {
    const capturedState = { pmoListReturn: { list: 'projects' as const, path: '/projects?filter=Ongoing' } };
    await renderAt({ pathname: '/projects/p1', state: capturedState });
    await userEvent.click(screen.getByRole('tab', { name: 'Procurement' }));
    expect(navigate).toHaveBeenCalledWith('/projects/p1/procurement', {
      replace: true,
      // #879: the tab-switch marker rides alongside — pmoListReturn (the goal: return
      // context survives the tab switch) is still forwarded intact.
      state: { ...capturedState, pmoTabSwitch: true },
    });
  });

  it('switches to the real Tasks tab and shows its empty register (AC-TASK-001)', async () => {
    // B-9 (AC-W2-IA-004): tab is now URL-driven — navigate directly to the :tab deep-link.
    // (The mocked `useNavigate` is a vi.fn() no-op, so clicking the tab does not change the
    // MemoryRouter URL; direct URL navigation is the correct way to test URL-driven tab content.)
    await renderAt('/projects/p1/tasks');
    // Tasks is now a real CRUD surface (no longer a "coming soon" placeholder).
    expect(await screen.findByText(/no tasks yet/i, undefined, { timeout: LAZY_TAB_TIMEOUT })).toBeInTheDocument();
    // PM (a structure write-role) sees the gated New task affordance.
    expect((await screen.findAllByRole('button', { name: /new task/i }, { timeout: LAZY_TAB_TIMEOUT })).length).toBeGreaterThan(0);
  });

  it('AC-DOC-001: the Documents tab mounts the real document register (empty state, gated Add for the PM)', async () => {
    // B-9 (AC-W2-IA-004): tab is URL-driven — navigate directly to the :tab deep-link.
    await renderAt('/projects/p1/documents');
    // The deferred "coming soon" placeholder is gone — this is now a real register.
    expect(screen.queryByText(/Document management is coming soon/i)).not.toBeInTheDocument();
    expect(await screen.findByText(/No documents yet/i, undefined, { timeout: LAZY_TAB_TIMEOUT })).toBeInTheDocument();
    // PM is a master-data write-role → the gated Add document affordance is present (header CTA only).
    expect(await screen.findAllByRole('button', { name: /Add document/i }, { timeout: LAZY_TAB_TIMEOUT })).toHaveLength(1);
  });

  it('does NOT render a Timesheets tab (removed placeholder, tracked in backlog)', async () => {
    await renderAt('/projects/p1');
    const tablist = screen.getByRole('tablist', { name: /project sections/i });
    const tabs = Array.from(tablist.querySelectorAll('[role="tab"]')).map((t) => t.textContent);
    expect(tabs).not.toContain('Timesheets');
  });

  it('pre-selects the Budget tab on the /budget deep-link route and keeps project details available', async () => {
    await renderAt('/projects/p1/budget');
    const tabs = screen.getByRole('tablist', { name: /project sections/i });
    expect(within(tabs).getByRole('tab', { name: 'Budget' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    expect(await screen.findByRole('menuitem', { name: 'Project details' })).toBeVisible();
    // AC-W6-IXD-BUDHEAD (deliberate UX change): the redundant "Project Budget" <h2>
    // was dropped — the selected "Budget" tab is the section label and the "Active
    // budget" line is the section lead. Oracle updated per the BDD authoring rule:
    // the goal (the Budget section is shown on the deep-link) stays honest; we no
    // longer assert the duplicate heading the change removed.
    expect(screen.queryByText('Project Budget')).not.toBeInTheDocument();
    // SUB-D: with no versions at all the tab says nothing extra — "+ New version" and the empty state remain,
    // and "$0" is never presented as a budget.
    expect(await screen.findByText('No budget versions yet', undefined, { timeout: LAZY_TAB_TIMEOUT })).toBeInTheDocument();
  });

  it('shows a loading state on a cold deep-link before the cache resolves', async () => {
    projectsState.data = undefined as unknown as ProjectWithRefs[];
    projectsState.isPending = true;
    await renderAt('/projects/p1');
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
  });

  it('I7: the success render uses the shared record shell with navigation in the top bar and no second heading', async () => {
    await renderAt('/projects/p1');
    expect(screen.getByRole('heading', { name: 'Innovate Corp HQ Fit-Out' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Record trail' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Innovate Corp HQ Fit-Out' })).toHaveLength(1);
  });

  it('I7: the not-found render keeps the "Back to Projects" escape route', async () => {
    projectsState.data = [];
    await renderAt('/projects/does-not-exist');
    expect(screen.getByText(/Project not found/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Back to Projects/i })).toBeInTheDocument();
  });

  it('#695: when the project read fails it shows a load error with Retry, never "Project not found"', async () => {
    projectsState.data = undefined as unknown as ProjectWithRefs[];
    projectsState.isError = true;
    await renderAt('/projects/p1');
    expect(screen.queryByText(/Project not found/i)).toBeNull();
    const alert = getPageAnnouncement('alert', /This project could not be loaded/i);
    expect(within(alert).getByText(/This project could not be loaded/i)).toBeInTheDocument();
    // The escape route stays; and Retry re-runs the by-id read.
    expect(screen.getByRole('button', { name: /Back to Projects/i })).toBeInTheDocument();
    // #707: like the loading / not-found states, the error state's Back bar is phone-only.
    const bar = screen.getByRole('button', { name: /Back to Projects/i }).parentElement!;
    expect(bar.className).toContain('hidden');
    expect(bar.className).toContain('max-[1100px]:flex');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(projectsState.refetch).toHaveBeenCalledTimes(1);
  });

  it('#695: a failed by-id read is a load error too — absence cannot be claimed from a failed read', async () => {
    projectsState.data = [];
    projectsState.isError = true;
    await renderAt('/projects/p1');
    expect(screen.queryByText(/Project not found/i)).toBeNull();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it.each([
    ['loading', { data: undefined as unknown as ProjectWithRefs[], isPending: true }],
    ['not-found', { data: [] as ProjectWithRefs[], isPending: false }],
  ])('#707: the %s state shows the Back bar only at phone width (hidden on desktop)', async (_n, s) => {
    Object.assign(projectsState, s);
    await renderAt('/projects/does-not-exist');
    const bar = screen.getByRole('button', { name: /Back to Projects/i }).parentElement!;
    expect(bar.className).toContain('hidden');
    expect(bar.className).toContain('max-[1100px]:flex');
  });

  it('AC-NAV-007: "Back to Projects" navigates to the Projects module index (no tab)', async () => {
    // Director ruling (2026-09-29): the destination stays canonical `/projects` while a direct
    // link with no captured list context now additionally carries validated clean return state.
    projectsState.data = [];
    await renderAt('/projects/does-not-exist');
    await userEvent.click(screen.getByRole('button', { name: /Back to Projects/i }));
    expect(navigate).toHaveBeenCalledWith('/projects', { state: {} });
  });

  it('AC-LRC-003: "Back to Projects" returns to the captured Projects list URL when opened from a narrowed list', async () => {
    // Mobile BackBar only — the desktop parent breadcrumb reads the same context in App.tsx.
    desktopBox.value = false;
    await renderAt({
      pathname: '/projects/p1',
      state: { pmoListReturn: { list: 'projects', path: '/projects?filter=Ongoing' } },
    });
    await userEvent.click(screen.getByRole('button', { name: /Back to Projects/i, hidden: true }));
    expect(navigate).toHaveBeenCalledWith(
      '/projects?filter=Ongoing',
      expect.objectContaining({
        state: expect.not.objectContaining({ pmoListReturn: expect.anything() }),
      }),
    );
  });

  it('C-IMP-1 / #735: the loaded record keeps the Back bar mounted but hidden when the top bar owns the parent', async () => {
    desktopBox.value = true;
    await renderAt('/projects/p1');
    const back = screen.getByRole('button', { name: /Back to Projects/i, hidden: true });
    expect(back).toBeInTheDocument();
    expect(back.parentElement!.className).toContain('hidden');
    expect(back.parentElement!.className).toContain('max-[1100px]:flex');
  });

  it('C-IMP-1 / #735: the loaded record also keeps the phone-only Back bar mounted below 768px', async () => {
    desktopBox.value = false;
    await renderAt('/projects/p1');
    const back = screen.getByRole('button', { name: /Back to Projects/i, hidden: true });
    expect(back.parentElement!.className).toContain('max-[1100px]:flex');
  });

  it('AC-PSH-013: the won-page "Sales history" disclosure contains only its summary heading without duplicate Stage history h2', async () => {
    await renderAt('/projects/p1');
    // Sales history lives in the Project details panel (#design-1115), one tap from the header.
    await userEvent.click(screen.getByRole('button', { name: 'Project actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Project details' }));
    const summary = await screen.findByText('Sales history');
    expect(summary).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: /stage history/i })).not.toBeInTheDocument();
  });

  it.each(['Project Manager', 'Executive', 'Finance'])('screen rules: the %s overview states the project tax basis once', async (role) => {
    roleBox.value = role;
    projectsState.data = [{ ...seed[0], tax_treatment: 'exclusive' } as unknown as ProjectWithRefs];
    await renderAt('/projects/p1');

    expect(screen.getAllByText(/excl\. tax/)).toHaveLength(1);
  });

});

it('keeps the header facts as waiting blocks and names the waiting sections while the overview read runs', async () => {
 statementStartup.overview.isLoading = true;
 (statementStartup.overview as { isPending?: boolean }).isPending = true;
 roleBox.value = 'Finance';
 render(<QueryClientProvider client={freshClient()}><MemoryRouter initialEntries={['/projects/p1']}><ToastProvider><Routes><Route path='/projects/:projectId' element={<ProjectDetail />} /></Routes></ToastProvider></MemoryRouter></QueryClientProvider>);
 const panel = await screen.findByTestId('project-detail-panel-loading');
 expect(within(panel).getByRole('heading', { name: 'Money position' })).toBeInTheDocument();
 expect(within(panel).getByRole('heading', { name: 'Budget' })).toBeInTheDocument();
 expect(screen.getByTestId('project-facts-pending').querySelectorAll('[data-slot="skeleton"]')).toHaveLength(3);
 delete (statementStartup.overview as { isPending?: boolean }).isPending;
});

it('starts the guarded statement catalogue while the independent overview snapshot is pending', async () => {
 statementStartup.overview.isLoading = true;
 roleBox.value = 'Finance';
 render(<QueryClientProvider client={freshClient()}><MemoryRouter initialEntries={['/projects/p1']}><ToastProvider><Routes><Route path='/projects/:projectId' element={<ProjectDetail />} /></Routes></ToastProvider></MemoryRouter></QueryClientProvider>);
 expect(await screen.findByTestId('project-detail-panel-loading')).toBeVisible();
 expect(statementStartup.catalogue).toHaveBeenCalledWith({ kind: 'project', projectId: 'p1' }, true);
});

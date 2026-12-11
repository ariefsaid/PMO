import { describe, it, expect, vi, afterEach } from 'vitest';
import { act } from '@testing-library/react';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router';
import React, { useEffect } from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import ProjectDetail from '../pages/project-detail/ProjectDetail';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

vi.mock('@/src/hooks/useProjectFinances', () => ({ useProjectFinances: () => ({ data: undefined, isPending: true, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useProjectVatEditability', () => ({ useProjectVatEditability: () => ({ data: { eligible: true, reason: null, hasInvoices: false }, isPending: false, isFetching: false, isError: false, refetch: vi.fn() }) }));

vi.mock('@/src/components/comments/CommentsSection', () => ({ CommentsSection: () => null }));

// F-1 (baseline §9): the legacy ProjectDetails ran useState AFTER an early
// `return <Navigate/>`, making a hook conditional — React surfaces this as a
// "Rendered more/fewer hooks" console.error. The decomposed ProjectDetail
// hoists every hook above the not-found guard, so navigating invalid→valid
// (fewer-hooks path → more-hooks path) on the SAME fiber must not error. AC-005.
afterEach(() => vi.restoreAllMocks());

const VALID_ID = 'p1';
const project = {
  id: VALID_ID, name: 'Innovate Corp HQ Fit-Out', code: 'PRJ-001', status: 'Ongoing Project',
  client_id: 'c2', project_manager_id: 'u-alice', contract_value: 5000000, currency: 'USD', budget: 4700000,
  spent: 2100000, start_date: '2026-01-01', end_date: '2026-12-18', contract_date: null,
  customer_contract_ref: null, client: { name: 'Innovate Corp' }, pm: { full_name: 'Alice Manager' },
} as unknown as ProjectWithRefs;

// FR-L10N-020: this tree reads useOrgCurrency (org-denominated aggregates). Pinned here rather
// than left to a real query. ⚑ At LINE-START — inside a neighbouring vi.mock it parses as a
// syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useOrgCurrency', () => ({
  useOrgCurrency: () => 'USD',
  useOrgCurrencyState: () => ({ currency: 'USD', isResolved: true, isError: false }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-10-12', isPending: false, isError: false, retry: vi.fn() }) }));
vi.mock('@/src/hooks/useFxRates', () => ({ useFxRate: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@tanstack/react-query', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useQueryClient: () => ({ invalidateQueries: vi.fn() }) };
});
// #566: the Overview tab renders <ProjectDrawdown>, whose data states are covered separately.
// Keep it in its loading state here so it contributes no text of its own to hooks-order assertions.
vi.mock('@/pages/project-detail/ProjectErpLink', () => ({ ProjectErpLink: () => null, default: () => null }));
vi.mock('@/src/hooks/useRevenue', async (orig) => ({
  ...(await orig<typeof import('@/src/hooks/useRevenue')>()),
  useSalesInvoices: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({
  useProjectDrawdown: () => ({ data: null, isPending: true, isError: false, refetch: vi.fn() }),
  useProjectWorkOrders: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjects: () => ({ data: [project], isPending: false, isError: false, refetch: vi.fn() }),
  // #840: the detail route reads ONE project by id (null when absent).
  useProject: (id: string) => ({
    data: id === project.id ? project : null,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
  // The detail header consumes these (Edit/Archive/contract_value SoD + the FK pickers).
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
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-alice', org_id: 'org-1' }, role: 'Project Manager' }),
}));
// ADR-0016: ProjectBudget now gates write on the REAL role, so the mock supplies realRole.
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: 'Project Manager', realRole: 'Project Manager' }) }));
vi.mock('@/src/hooks/useBudget', () => ({
  useProjectBudget: () => ({ data: 0, isPending: false, isError: false, refetch: vi.fn() }),
  useBudgetVersions: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useBudgetMutations: () => ({
    createVersion: { mutateAsync: vi.fn() }, returnVersion: { mutateAsync: vi.fn(), isPending: false }, resubmitVersion: { mutateAsync: vi.fn(), isPending: false }, activate: { mutateAsync: vi.fn() },
    archive: { mutateAsync: vi.fn() }, cloneVersion: { mutateAsync: vi.fn() },
    deleteDraft: { mutateAsync: vi.fn() }, createLineItem: { mutateAsync: vi.fn() },
    deleteLineItem: { mutateAsync: vi.fn() },
  }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectProcurements: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useProjectCommittedSpend: () => ({ data: 0, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectTransition: () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isError: false,
    error: null,
    isPending: false,
  }),
  // ProjectStatusControl composes the win-eligibility preflight (3700397d9); this hooks-order test
  // stubs it so the render needs no QueryClient.
  useProjectWinEligibility: () => ({ data: 'allowed' }),
}));
// Model B: ProjectDetail falls back to a by-id opportunity fetch for records not in the active
// projects cache. The seed here is on-hand (cached), so it is disabled — stub it so the test
// needs no QueryClient (this test asserts hooks-order, not data fetching).
vi.mock('@/src/lib/db/opportunity', () => ({
  useOpportunity: () => ({ data: undefined, isPending: false }),
}));
// ProjectSCurve reads useTasks (ADR-0032) → stub it so the real hook's useAuth call
// doesn't fire in this hooks-order test.
vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => ({ data: [], isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => ({ data: [], isPending: false, isError: false }),
  useMilestoneMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    updateTaskMilestone: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
// ProjectDetail + ProcurementTab no longer use the workspace tab API — they
// navigate via the real react-router (this test needs the real useNavigate for
// its NavDriver), so no shell mock is required.

function NavDriver({ to }: { to: string }) {
  const navigate = useNavigate();
  useEffect(() => {
    navigate(`/projects/${to}`, { replace: true });
  }, [navigate, to]);
  return null;
}

function renderAt(projectId: string) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[`/projects/${projectId}`]}>
        <Routes>
          <Route path="/projects/:projectId" element={<ProjectDetail />} />
          <Route path="/projects" element={<div>projects-list</div>} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

describe('ProjectDetail hooks order (F-1, AC-005)', () => {
  it('renders a valid project without a React hooks-order error', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderAt(VALID_ID)).not.toThrow();
    const hooksOrderError = errorSpy.mock.calls.some((args) =>
      String(args[0]).match(/hook|order of Hooks|Rendered more|Rendered fewer/i),
    );
    expect(hooksOrderError).toBe(false);
  });

  it('does not trigger a hooks-order error when navigating from invalid to valid project id', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    act(() => {
      render(
        <ToastProvider>
          <MemoryRouter initialEntries={['/projects/INVALID']}>
            <NavDriver to={VALID_ID} />
            <Routes>
              <Route path="/projects/:projectId" element={<ProjectDetail />} />
              <Route path="/projects" element={<div>projects-list</div>} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>,
      );
    });
    const hooksOrderError = errorSpy.mock.calls.some((args) =>
      String(args[0]).match(/hook|order of Hooks|Rendered more|Rendered fewer/i),
    );
    expect(hooksOrderError).toBe(false);
  });
});

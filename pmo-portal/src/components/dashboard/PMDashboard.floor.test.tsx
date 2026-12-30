import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import type { PMDashboardProject } from '@/src/lib/db/dashboard';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import { openHiddenReasons } from '@/test/homeLayout';
import { PMDashboard } from './PMDashboard';

const chartModule = vi.hoisted(() => ({ loads: 0 }));
vi.mock('./hub/company/PlanVsActualChart', () => {
  chartModule.loads++;
  return { PlanVsActualChart: () => <div>Plan chart loaded</div> };
});

const state = vi.hoisted(() => ({
  projects: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  delivery: { data: {} as Record<string, number>, isPending: false, isError: false, refetch: vi.fn() },
  timesheets: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  procurements: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  projectTasks: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  orgDay: { day: '2026-11-08' as string | null, isPending: false, isError: false, retry: vi.fn() },
  myTasks: { data: [] as unknown[] | undefined, isPending: false, isError: false, refetch: vi.fn() },
  needs: {
    items: [] as unknown[],
    pmOverdueTasksByProject: {} as Record<string, number>,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
}));

vi.mock('@/src/hooks/useDashboard', () => ({
  usePMDashboardProjects: () => state.projects,
}));
vi.mock('@/src/hooks/useProjectsDelivery', () => ({
  useProjectsDelivery: () => state.delivery,
}));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useTimesheetsAwaitingApproval: () => state.timesheets,
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProcurements: () => state.procurements,
}));
vi.mock('@/src/hooks/useMyTasks', async () => { const { mockHomeTasks } = await import('@/src/test/homeTasks'); return { useHomeTasks: () => mockHomeTasks(state.myTasks, '2026-11-08', state.projectTasks.data) }; });
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-08' }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => state.orgDay }));
vi.mock('@/src/components/dashboard/restructure/useNeedsYou', () => ({
  useNeedsYou: () => state.needs,
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProject: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
  useProjectNumbers: (ids: string[]) => ({ data: Object.fromEntries(ids.map((id) => [id, null])) }),
}));
vi.mock('@/src/hooks/useProjectFinances', () => ({
  useProjectFinances: () => ({ data: undefined, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: 'Project Manager' }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'pm-1', org_id: 'org-1' }, role: 'Project Manager' }),
}));

const makeProject = (overrides: Partial<PMDashboardProject> & Pick<PMDashboardProject, 'id' | 'name' | 'status'>): PMDashboardProject => {
  const { id, name, status, ...rest } = overrides;
  return {
    id, name, status, short_name: null, client_name: 'Sample client', contract_value: 100_000, currency: 'USD',
    budget: 100_000, spent: 95_000, actual_currency: 'USD', actual_complete: true, budget_currency: 'USD',
    actual_coverage_count: 1, actual_coverage_total: 1, realized_margin: 12_500, realized_margin_pct: 0.125,
    contract_remaining: 5_000, ...rest,
  };
};

const approvalItems = [
  { id: 'approvals', count: 3, label: 'approvals waiting for you', href: '/approvals', tone: 'warn' },
  { id: 'team-timesheets', count: 2, label: 'team timesheets to approve', href: '/approvals?scope=timesheets', tone: 'warn' },
];

const LocationProbe = () => {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}</output>;
};

const overviewLayout = () => localStorage.setItem('home-layout', 'overview');

const renderDashboard = () => {
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter><LocationProbe /><PMDashboard /></MemoryRouter>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  cleanup();
  localStorage.setItem('home-layout', 'focused');
  state.projects.data = [
    makeProject({ id: 'p1', name: 'Project One', status: 'Ongoing Project' }),
    makeProject({ id: 'p2', name: 'Project Two', status: 'On Hold' }),
  ];
  state.projects.isPending = false;
  state.projects.isError = false;
  state.delivery.data = { p1: 45 };
  state.delivery.isPending = false;
  state.delivery.isError = false;
  state.timesheets.data = [{ id: 'ts1', entries: [{ hours: 2.5 }, { hours: 3.25 }] }];
  state.timesheets.isPending = false;
  state.timesheets.isError = false;
  state.procurements.data = [];
  state.procurements.isPending = false;
  state.procurements.isError = false;
  state.projectTasks.data = [];
  state.projectTasks.isPending = false;
  state.projectTasks.isError = false;
  state.orgDay = { day: '2026-11-08', isPending: false, isError: false, retry: vi.fn() };
  state.myTasks.data = [];
  state.myTasks.isPending = false;
  state.myTasks.isError = false;
  state.myTasks.refetch.mockReset();
  state.projects.refetch.mockReset();
  state.needs.refetch.mockReset();
  state.procurements.refetch.mockReset();
  state.timesheets.refetch.mockReset();
  state.needs.items = approvalItems;
  state.needs.pmOverdueTasksByProject = {};
  state.needs.isPending = false;
  state.needs.isError = false;
  state.needs.refetch.mockReset();
});

describe('PM home — floor (floor-tests/home-pm.md)', () => {
  it('loads the plan chart only when overview needs it', async () => {
    const { unmount } = renderDashboard();
    expect(chartModule.loads).toBe(0);
    unmount();
    overviewLayout();
    renderDashboard();
    expect(await screen.findByText('Plan chart loaded')).toBeInTheDocument();
    expect(chartModule.loads).toBe(1);
  });
  it('keeps the overview chart below the viewport until its section approaches', async () => {
    const callbacks: IntersectionObserverCallback[] = [];
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: IntersectionObserverCallback) { callbacks.push(callback); }
      observe() {}
      disconnect() {}
      unobserve() {}
    });
    try {
      overviewLayout();
      renderDashboard();
      expect(screen.queryByText('Plan chart loaded')).not.toBeInTheDocument();
      act(() => callbacks.forEach((callback) => callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)));
      expect(await screen.findByText('Plan chart loaded')).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('floor: a hidden contract figure says why', async () => {
    state.projects.data = [makeProject({ id: 'p1', name: 'Project One', status: 'Ongoing Project', contract_value: null })];
    renderDashboard();
    expect(screen.getByTestId('figures-hidden')).toHaveTextContent('1 figure hidden');
    await openHiddenReasons();
    expect(await screen.findByText(/a project contract value is missing/i)).toBeInTheDocument();
  });

  it('floor: the approvals waits row opens /approvals', async () => {
    const user = userEvent.setup();
    renderDashboard();
    const waits = within(screen.getByTestId('waits-on-you'));
    await user.click(waits.getByRole('link', { name: /approvals waiting for you/ }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/approvals$/);
  });

  it('floor: the team-timesheets waits row opens the timesheet approvals queue', async () => {
    const user = userEvent.setup();
    renderDashboard();
    const waits = within(screen.getByTestId('waits-on-you'));
    await user.click(waits.getByRole('link', { name: /team timesheets to approve/ }));
    expect(screen.getByTestId('location')).toHaveTextContent('/approvals?scope=timesheets');
  });

  it('floor: an overdue own-task row opens My Tasks', async () => {
    state.myTasks.data = [{ id: 'late', status: 'In Progress', end_date: '2026-11-07' }];
    const user = userEvent.setup();
    renderDashboard();
    const waits = within(screen.getByTestId('waits-on-you'));
    await user.click(waits.getByRole('link', { name: /task overdue/ }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/my-tasks$/);
  });

  it('floor: each section\'s Retry re-reads only its own read, and no other section shows "Trying again…" (E02-REQ-14)', async () => {
    state.needs.isError = true;
    state.projects.isError = true;
    renderDashboard();
    // The failed projects section retries the projects read alone.
    const projects = within(screen.getByTestId('pm-projects'));
    await userEvent.click(projects.getByRole('button', { name: 'Retry' }));
    expect(state.projects.refetch).toHaveBeenCalledOnce();
    expect(state.needs.refetch).not.toHaveBeenCalled();
    expect(state.timesheets.refetch).not.toHaveBeenCalled();
    expect(state.procurements.refetch).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Trying again…' })).toBeNull();
    // The failed queue retries the queue read alone.
    state.projects.refetch.mockReset();
    const waits = within(screen.getByTestId('waits-on-you'));
    await userEvent.click(waits.getAllByRole('button', { name: 'Retry' })[0]);
    expect(state.needs.refetch).toHaveBeenCalledOnce();
    expect(state.projects.refetch).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Trying again…' })).toBeNull();
  });

  it('floor: the waits card Retry reruns the waits read only', async () => {
    state.needs.isError = true;
    renderDashboard();
    const waits = within(screen.getByTestId('waits-on-you'));
    const alert = waits.getByText('Waits on you could not be loaded.').closest('[role="alert"]') as HTMLElement;
    await userEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(state.needs.refetch).toHaveBeenCalledOnce();
    expect(state.projects.refetch).not.toHaveBeenCalled();
    expect(state.timesheets.refetch).not.toHaveBeenCalled();
    expect(state.procurements.refetch).not.toHaveBeenCalled();
  });

  it('floor: All N projects opens the PM-scoped delivery list', async () => {
    const user = userEvent.setup();
    renderDashboard();
    await user.click(screen.getByRole('link', { name: 'All 2 projects' }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/projects\?filter=delivery&pm=pm-1$/);
  });

  it('floor: a project row opens that project record', async () => {
    const user = userEvent.setup();
    renderDashboard();
    await user.click(screen.getByRole('link', { name: /Project One/ }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/projects\/p1$/);
  });

  it('floor: the My contract value tile opens my delivery projects', async () => {
    const user = userEvent.setup();
    renderDashboard();
    await user.click(within(screen.getByTestId('kpi-my-contract-value')).getByRole('link'));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/projects\?filter=delivery&pm=pm-1$/);
  });

  it('floor: an overdue project row opens the project with the overdue task', async () => {
    overviewLayout();
    state.needs.pmOverdueTasksByProject = { p1: 4 };
    const user = userEvent.setup();
    renderDashboard();
    expect(screen.getByText('4 tasks overdue')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: /Project One/ }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/projects\/p1$/);
  });

  it('floor: the plan chart Retry refetches the projects read', async () => {
    overviewLayout();
    state.projects.isError = true;
    renderDashboard();
    const plan = screen.getByRole('heading', { name: 'Plan vs actual' }).closest('[data-card-surface="framed"]') as HTMLElement;
    const alert = within(plan).getByText('Plan vs actual could not be loaded.').closest('[role="alert"]') as HTMLElement;
    await userEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(state.projects.refetch).toHaveBeenCalledOnce();
  });

});

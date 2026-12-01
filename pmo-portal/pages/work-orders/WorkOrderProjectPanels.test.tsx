import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ProjectMoneyScopeContext } from '@/src/hooks/useProjectMoneyScope';
import { setPricesHidden } from '@/src/lib/priceReadPath';
import { WorkOrderProjectPanels } from './WorkOrderProjectPanels';

const h = vi.hoisted(() => ({
  reads: vi.fn(),
  rpc: vi.fn<(...args: unknown[]) => Promise<{ data: unknown; error: { message: string; code: string } | null }>>(),
}));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, from: vi.fn() } }));
vi.mock('../project-detail/WorkOrderPlanVsActual', () => ({ default: () => { h.reads('plan'); return <div>Plan</div>; } }));
vi.mock('../project-detail/DisciplineProfit', () => ({ default: () => null }));
vi.mock('../project-detail/RevenuePlanRollup', () => ({ default: () => null }));
vi.mock('../project-detail/EarnedBilledProfit', () => ({ default: () => null }));
vi.mock('../project-detail/DailyTargetRollup', () => ({ default: () => null }));
vi.mock('./CandidateRecords', () => ({ CandidateRecords: () => null }));

const ME = '00000000-0000-0000-0000-0000000000a3';
const OTHER = '00000000-0000-0000-0000-0000000000a2';

const empty = {
  workOrders: [], billing: [], costAmounts: [], planLines: [], sharedSplit: [], finances: null, disciplines: [],
  disciplineRevenue: [], earnedBilled: [], disciplineProfitEnabled: false, revenueSettings: null, revenuePlan: null,
  dailyTarget: null,
};

beforeEach(() => {
  h.reads.mockClear();
  h.rpc.mockReset();
  h.rpc.mockResolvedValue({ data: empty, error: null });
  setPricesHidden(false);
});
afterEach(() => { vi.unstubAllGlobals(); setPricesHidden(true); });

function renderPanels(role: 'Finance' | 'Engineer' | 'Project Manager', opts: { moneyInScope?: boolean; projectManagerId?: string | null; orgId?: string } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={{ currentUser: { id: ME, org_id: opts.orgId ?? 'org-1' } } as unknown as AuthContextValue}>
        <ImpersonationProvider realRole={role}>
          <ProjectMoneyScopeContext.Provider value={opts.moneyInScope ?? true}>
            <WorkOrderProjectPanels projectId="p1" projectManagerId={opts.projectManagerId} />
          </ProjectMoneyScopeContext.Provider>
        </ImpersonationProvider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

it('AC-PERF-3249-E: a money reader sees the skeleton while the one read runs, then the panels once it settles', async () => {
  let settle: (value: { data: unknown; error: null }) => void = () => {};
  h.rpc.mockReturnValue(new Promise((resolve) => { settle = resolve; }));
  renderPanels('Finance');
  // The section is below the fold; approach it so the read starts.
  expect(await screen.findByTestId('work-order-project-panels-loading')).toBeInTheDocument();
  expect(screen.queryByText('Plan')).not.toBeInTheDocument();
  expect(h.rpc).toHaveBeenCalledExactlyOnceWith('project_work_order_panels', {
    p_project_id: 'p1', p_include_cost: true, p_include_discipline: true, p_include_revenue: true,
  });
  act(() => settle({ data: empty, error: null }));
  expect(await screen.findByText('Plan')).toBeInTheDocument();
  expect(screen.queryByTestId('work-order-project-panels-loading')).not.toBeInTheDocument();
});

it('AC-PERF-3249-F: a refused bundle leaves the panels to their own reads instead of hiding them', async () => {
  h.rpc.mockResolvedValue({ data: null, error: { message: 'not authorized', code: '42501' } });
  renderPanels('Finance');
  expect(await screen.findByText('Plan')).toBeInTheDocument();
  expect(h.reads).toHaveBeenCalledWith('plan');
});

it('AC-PERF-3249-E: an engineer holding the plan right keeps its own reads — the bundle never runs for it', async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={{ currentUser: { id: ME, org_id: 'org-1', built_in_role: 'engineer' } } as unknown as AuthContextValue}>
        <ImpersonationProvider realRole="Engineer"><WorkOrderProjectPanels projectId="p1" /></ImpersonationProvider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText('Plan')).toBeInTheDocument();
  expect(h.rpc).not.toHaveBeenCalled();
});

it('AC-PERF-3249-E: a Project Manager who does not manage the project keeps its own reads — no refused request', async () => {
  renderPanels('Project Manager', { projectManagerId: OTHER });
  expect(await screen.findByText('Plan')).toBeInTheDocument();
  expect(h.rpc).not.toHaveBeenCalled();
});

it('AC-PERF-3249-E: the project\'s own Project Manager does run the one read', async () => {
  renderPanels('Project Manager', { projectManagerId: ME });
  await waitFor(() => expect(h.rpc).toHaveBeenCalledTimes(1));
});

it('AC-PERF-3249-D: an engineer reading the plan with prices hidden never starts the read its panel would not read', async () => {
  setPricesHidden(true);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={{ currentUser: { id: ME, org_id: 'org-1', built_in_role: 'engineer' } } as unknown as AuthContextValue}>
        <ImpersonationProvider realRole="Engineer"><WorkOrderProjectPanels projectId="p1" /></ImpersonationProvider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(h.rpc).not.toHaveBeenCalled());
  expect(h.rpc).not.toHaveBeenCalled();
});

it('AC-PERF-3249-E: the section starts its read when it approaches the viewport', async () => {
  let onIntersection: IntersectionObserverCallback | undefined;
  class Observer {
    constructor(callback: IntersectionObserverCallback) { onIntersection = callback; }
    observe() {} disconnect() {} unobserve() {} takeRecords() { return []; }
  }
  vi.stubGlobal('IntersectionObserver', Observer);
  renderPanels('Finance');
  expect(h.reads).not.toHaveBeenCalled();
  expect(h.rpc).not.toHaveBeenCalled();
  act(() => onIntersection?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
  expect(await screen.findByText('Plan')).toBeVisible();
  expect(h.reads).toHaveBeenCalledWith('plan');
});

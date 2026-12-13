import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/** #2805: the dashboard reads billing and cost only for a role the work-order page shows them to; never a read per row. */
const h = vi.hoisted(() => ({
  allowed: new Set<string>(),
  projectIds: ['p1'],
  listPending: false,
  batch: vi.fn(async (_ids: readonly string[]) => [{ workOrderId: 'w1', currency: 'USD', direct: '3.00', plan: '5.00' }]),
  billing: vi.fn(async () => [{ workOrderId: 'w1', projectId: 'p1', status: 'Issued', currency: 'USD', orderNet: 10, invoiced: 4, pending: 0, paid: 0, remaining: 6, figuresComplete: true, lineCount: 1, unpaidCount: 0 }]),
  plan: vi.fn(),
  progress: vi.fn(async () => ({ lines: [], items: [], acceptances: [] })),
  project: vi.fn(async () => ({ rows: [{ id: 'scoped-order' }], disciplines: [], costError: false, lists: { areas: [], groups: [], liveAreas: [], liveGroups: [], hasLists: false } })),
  stepsEnabled: [] as boolean[], closeoutEnabled: [] as boolean[], disciplinesEnabled: [] as boolean[],
  idle: () => ({ data: undefined, isPending: false, isError: false, refetch: () => undefined }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role: 'Engineer' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, entity: string) => h.allowed.has(`${action}:${entity}`) }));
vi.mock('@/src/lib/repositories/workOrderDashboard', () => ({ workOrderDashboardRepository: { progress: h.progress, billing: h.billing, project: h.project } }));
vi.mock('@/src/lib/repositories/workOrderFinance', () => ({ workOrderFinanceRepository: { projectPlanVsActual: h.plan, dashboardCosts: h.batch } }));
vi.mock('./useWorkOrders', () => ({
  useAllWorkOrders: () => ({ data: h.projectIds.map((id, i) => ({ id: `w${i + 1}`, wo_number: `WO-${i + 1}`, title: 'Order', status: 'Issued', project_id: id, project_name: 'Project', start_date: null, end_date: null })), isPending: h.listPending, isError: false, refetch: vi.fn() }),
  useProjectWorkOrders: () => ({ data: undefined, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('./useProgressBilling', () => ({ useBoqItems: h.idle }));
vi.mock('./useWorkOrderAcceptances', () => ({ useProjectWorkOrderLines: h.idle, useWorkOrderAcceptances: h.idle }));
vi.mock('./useWorkOrderBilling', () => ({ useWorkOrderBilling: h.idle }));
vi.mock('./useBillingSteps', () => ({ useDashboardOpenSteps: (_id: unknown, enabled: boolean) => (h.stepsEnabled.push(enabled), { data: enabled ? [] : undefined, isPending: !enabled, isError: false, refetch: vi.fn() }) }));
vi.mock('./useCloseoutChecklist', () => ({ useOpenCloseoutDue: (enabled: boolean) => (h.closeoutEnabled.push(enabled), { data: enabled ? [] : undefined, isPending: !enabled, isError: false, refetch: vi.fn() }) }));
vi.mock('./useWorkOrderCosts', () => ({ useCostDisciplines: (enabled: boolean) => (h.disciplinesEnabled.push(enabled), { data: [] }) }));

import { useWorkOrderDashboard } from './useWorkOrderDashboard';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

beforeEach(() => { h.allowed = new Set(); h.projectIds = ['p1']; h.listPending = false; h.stepsEnabled = []; h.closeoutEnabled = []; h.disciplinesEnabled = []; vi.clearAllMocks(); });

describe('useWorkOrderDashboard', () => {
  it('uses the shared project table read and preserves its rows', async () => {
    h.allowed = new Set(['view:salesInvoice', 'view:workOrderPlan']);
    const { result } = renderHook(() => useWorkOrderDashboard('p1'), { wrapper });
    await waitFor(() => expect(result.current.rows.map((row) => row.id)).toEqual(['scoped-order']));
    expect(h.project).toHaveBeenCalledExactlyOnceWith('p1', true, true);
  });
  it('shows the work order rows while deferred figures wait for first content', async () => {
    h.allowed = new Set(['view:salesInvoice', 'view:workOrderPlan']);
    const { result, rerender } = renderHook(({ ready }) => useWorkOrderDashboard(undefined, undefined, ready), { wrapper, initialProps: { ready: false } });
    expect(result.current.rows.map((row) => row.id)).toEqual(['w1']);
    expect(result.current.figuresPending).toBe(true);
    expect(result.current.exceptionPending).toBe(true);
    expect(h.progress).not.toHaveBeenCalled();
    expect(h.billing).not.toHaveBeenCalled();
    expect(h.batch).not.toHaveBeenCalled();
    expect(h.stepsEnabled.at(-1)).toBe(false);
    expect(h.closeoutEnabled.at(-1)).toBe(false);
    expect(h.disciplinesEnabled.at(-1)).toBe(false);
    rerender({ ready: true });
    await waitFor(() => expect(h.batch).toHaveBeenCalledOnce());
    expect(h.progress).toHaveBeenCalledOnce();
    expect(h.billing).toHaveBeenCalledOnce();
    expect(h.stepsEnabled.at(-1)).toBe(true);
    expect(h.closeoutEnabled.at(-1)).toBe(true);
    expect(h.disciplinesEnabled.at(-1)).toBe(true);
  });
  it('AC-WOD-006 a role without the invoice and plan rights gets no billed or cost figure and no billing or cost read', async () => {
    const { result } = renderHook(() => useWorkOrderDashboard(), { wrapper });
    await waitFor(() => expect(h.progress).toHaveBeenCalledTimes(1));
    expect(h.billing).not.toHaveBeenCalled();
    expect(h.plan).not.toHaveBeenCalled();
    expect(h.batch).not.toHaveBeenCalled();
    expect(result.current.canBilling).toBe(false);
    expect(result.current.costState).toBe('hidden');
    expect(result.current.rows[0].billing).toBeNull();
    expect(result.current.rows[0].cost).toBeNull();
  });

  it('AC-2826-001 reads direct cost against budget in one request above six projects, without waiting for the list to name them', async () => {
    h.allowed.add('view:workOrderPlan');
    h.projectIds = Array.from({ length: 7 }, (_, i) => `p${i + 1}`);
    const { result } = renderHook(() => useWorkOrderDashboard(), { wrapper });
    await waitFor(() => expect(result.current.rows[0].cost).toMatchObject({ direct: '3.00', plan: '5.00' }));
    expect(h.batch).toHaveBeenCalledExactlyOnceWith(null);
    expect(h.plan).not.toHaveBeenCalled();
  });

  it('reads the three progress sets in one request', async () => {
    renderHook(() => useWorkOrderDashboard(), { wrapper });
    await waitFor(() => expect(h.progress).toHaveBeenCalledTimes(1));
  });

  it('asks for the cost read while the list is still loading', async () => {
    h.allowed.add('view:workOrderPlan');
    h.listPending = true;
    renderHook(() => useWorkOrderDashboard(), { wrapper });
    await waitFor(() => expect(h.batch).toHaveBeenCalledExactlyOnceWith(null));
  });

  it('a project filter names its project up front', async () => {
    h.allowed.add('view:workOrderPlan');
    renderHook(() => useWorkOrderDashboard(undefined, ['p9', 'p9']), { wrapper });
    await waitFor(() => expect(h.batch).toHaveBeenCalledExactlyOnceWith(['p9']));
  });

  it('AC-WOD-007 with both rights, billing and cost are one read each, whatever the row count', async () => {
    h.allowed = new Set(['view:salesInvoice', 'view:workOrderPlan']);
    const { result } = renderHook(() => useWorkOrderDashboard(), { wrapper });
    await waitFor(() => expect(result.current.rows[0].cost).not.toBeNull());
    expect(result.current.rows[0].billing).toMatchObject({ invoiced: 4, orderNet: 10 });
    expect(result.current.rows[0].cost).toMatchObject({ direct: '3.00', plan: '5.00' });
    expect(h.billing).toHaveBeenCalledTimes(1);
    expect(h.batch).toHaveBeenCalledExactlyOnceWith(null);
  });
});

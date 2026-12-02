import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  rpc: vi.fn<(...args: unknown[]) => Promise<{ data: unknown; error: { message: string; code: string } | null }>>(),
  from: vi.fn(),
}));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, from: h.from } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-1', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/moduleGate', () => ({
  useEnabledOffWhenModuleOff: (_key: string, q: unknown) => q,
}));

import { LIST_STALE_TIME } from '@/src/lib/queryPolicies';
import { useProjectWorkOrderPanels } from './useProjectWorkOrderPanels';
import { useProjectPlanVsActual } from './useWorkOrderPlanVsActual';
import { useCostDisciplines } from './useWorkOrderCosts';
import { useDisciplineRevenue } from './useDisciplineProfit';
import { useWorkOrderEarnedBilled } from './useEarnedBilled';
import { useProjectRevenuePlan, useRevenuePlanSettings } from './useWorkOrderRevenuePlan';
import { useProjectDailyTarget } from './useWorkOrderDailyTarget';

const PROJECT = '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e5f';
const WO = '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e60';

const payload = {
  workOrders: [{ id: WO, wo_number: 'WO-1', title: 'Order', status: 'Issued', currency: 'USD' }],
  billing: [{
    work_order_id: WO, project_id: PROJECT, status: 'Issued', currency: 'USD', order_net: '100.00', invoiced: '10.00',
    pending: '0.00', paid: '0.00', remaining: '90.00', figures_complete: true, line_count: 1, unpaid_count: 0,
  }],
  costAmounts: [], planLines: [], sharedSplit: [], finances: null,
  disciplines: [{ id: 'd-1', code: 'CIV', name: 'Civil' }],
  disciplineRevenue: [], earnedBilled: [], disciplineProfitEnabled: true,
  revenueSettings: { enabled: true, working_weekdays: [1, 2, 3, 4, 5] },
  revenuePlan: null, dailyTarget: null,
};

beforeEach(() => {
  h.rpc.mockReset();
  h.from.mockReset();
  h.rpc.mockResolvedValue({ data: payload, error: null });
});

describe('useProjectWorkOrderPanels', () => {
  it('AC-PERF-3249-E: mounted panel hooks read the seeded cache under LIST_STALE_TIME and issue no second request', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: LIST_STALE_TIME } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

    const bundle = renderHook(
      () => useProjectWorkOrderPanels(PROJECT, { cost: true, discipline: true, revenue: true }),
      { wrapper },
    );
    await waitFor(() => expect(bundle.result.current.isSuccess).toBe(true));
    expect(h.rpc).toHaveBeenCalledTimes(1);

    const leaves = renderHook(() => ({
      plan: useProjectPlanVsActual(PROJECT, true),
      disciplines: useCostDisciplines(true),
      disciplineRevenue: useDisciplineRevenue(PROJECT, true),
      earnedBilled: useWorkOrderEarnedBilled(PROJECT, true),
      revenueSettings: useRevenuePlanSettings(true),
      revenuePlan: useProjectRevenuePlan(PROJECT, true),
      dailyTarget: useProjectDailyTarget(PROJECT, true),
    }), { wrapper });

    await waitFor(() => expect(leaves.result.current.plan.data?.workOrders).toHaveLength(1));
    expect(leaves.result.current.disciplines.data).toEqual([{ id: 'd-1', code: 'CIV', name: 'Civil' }]);
    expect(leaves.result.current.disciplineRevenue.data).toEqual([]);
    expect(leaves.result.current.earnedBilled.data).toEqual([]);
    expect(leaves.result.current.revenueSettings.data).toEqual({ enabled: true, workingWeekdays: [1, 2, 3, 4, 5] });
    expect(leaves.result.current.revenuePlan.data).toBeNull();
    expect(leaves.result.current.dailyTarget.data).toBeNull();

    // Still only the single bundle RPC; none of the leaf hooks refetched from supabase.
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.from).not.toHaveBeenCalled();
  });
});

import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({
  project: vi.fn(async () => ({ rows: [], disciplines: [], costError: false, lists: { areas: [], groups: [], liveAreas: [], liveGroups: [], hasLists: false } })),
  legacy: vi.fn(async () => []),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u', org_id: 'o', role: 'Finance' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  workOrder: { list: h.legacy, listAll: h.legacy, billing: h.legacy },
  workOrderAcceptance: { listByProject: h.legacy, listProjectLines: h.legacy },
  progressBilling: { listBoq: h.legacy },
  billingStages: { dashboardOpenSteps: h.legacy },
  closeoutChecklist: { listOpenDue: h.legacy },
} }));
vi.mock('@/src/lib/repositories/workOrderDashboard', () => ({ workOrderDashboardRepository: { project: h.project, progress: h.legacy, billing: h.legacy } }));
vi.mock('@/src/lib/repositories/workOrderFinance', () => ({ workOrderFinanceRepository: { dashboardCosts: h.legacy } }));
vi.mock('@/src/lib/repositories/workOrderCosts', () => ({ workOrderCostRepository: { disciplines: h.legacy } }));
import { useWorkOrderDashboard } from './useWorkOrderDashboard';
function Wrapper({ children }: { children: React.ReactNode }) {
  const [client] = React.useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
it('starts only one table read on a project Orders tab', async () => {
  const { result } = renderHook(() => useWorkOrderDashboard('p'), { wrapper: Wrapper });
  await waitFor(() => expect(result.current.isPending).toBe(false));
  expect(h.project).toHaveBeenCalledExactlyOnceWith('p', true, true);
  expect(h.legacy).not.toHaveBeenCalled();
});

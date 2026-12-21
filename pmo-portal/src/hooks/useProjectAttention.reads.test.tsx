import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const state = vi.hoisted(() => ({
  orgPending: false,
  milestones: [] as unknown[],
  milestonesPending: false,
  milestonesError: false,
  versionsError: false,
  versionsPending: false,
  invoices: [] as unknown[],
  invoicesPending: false,
  procurementsPending: false,
}));

vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'viewer-1', org_id: 'org-1' }, role: 'Project Manager' }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: 'Project Manager', realRole: 'Project Manager' }) }));
vi.mock('@/src/hooks/useBudget', () => ({
  useBudgetVersions: () => ({ data: state.versionsError ? undefined : [], isPending: state.versionsPending, isError: state.versionsError, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectFinances', () => ({
  useProjectFinances: () => ({ data: null, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjectBudgetPositions', () => ({
  useProjectBudgetPositions: () => ({ data: {}, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useRevenue', () => ({
  useSalesInvoices: () => ({ data: state.invoices, isPending: state.invoicesPending, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useFxOrgDay', () => ({
  useFxOrgDay: () => ({ day: state.orgPending ? null : '2026-10-27', isPending: state.orgPending, isError: false, retry: vi.fn() }),
}));
vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => ({ data: state.milestonesPending || state.milestonesError ? undefined : state.milestones, isPending: state.milestonesPending, isError: state.milestonesError, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProcurements', () => ({
  useProjectProcurements: () => ({ data: state.procurementsPending ? undefined : [], isPending: state.procurementsPending, isError: false, refetch: vi.fn() }),
}));
const reads = vi.hoisted(() => ({ tasks: vi.fn(async () => []) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { task: { list: reads.tasks } } }));

import { useProjectAttention } from '@/src/hooks/useProjectPosition';

const project = { id: 'p1', status: 'Ongoing Project', currency: 'USD', contract_value: 1_000 } as ProjectWithRefs;


function Wrapper({ children }: { children: React.ReactNode }) {
  const [client] = React.useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
beforeEach(() => reads.tasks.mockClear());
describe("project attention task reads", () => {
  it.each(["money", "pm"] as const)("starts zero task reads for %s attention", async (lens) => {
    const { result } = renderHook(() => useProjectAttention(project, lens), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(reads.tasks).toHaveBeenCalledTimes(0);
  });
  it("starts one shared task read for delivery attention", async () => {
    renderHook(() => useProjectAttention(project, "delivery"), { wrapper: Wrapper });
    await waitFor(() => expect(reads.tasks).toHaveBeenCalledTimes(1));
    expect(reads.tasks).toHaveBeenCalledWith(project.id, { signal: expect.any(AbortSignal) });
  });
});

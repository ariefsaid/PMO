import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';

/** A save returns when the screen's own reads are fresh. A long read that is open elsewhere must not hold the save button. */
const h = vi.hoisted(() => ({
  mr: { cancel: vi.fn(async () => undefined), list: vi.fn(), get: vi.fn(async () => ({ id: 'r1' })) },
  labour: { addClass: vi.fn(async () => undefined) },
  finance: { setPlan: vi.fn(async () => undefined) },
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1', role: 'Finance' } }) }));
vi.mock('@/src/lib/repositories/materialRequests', () => ({ materialRequestRepository: h.mr }));
vi.mock('@/src/lib/repositories/labourCost', () => ({ labourCostRepository: h.labour }));
vi.mock('@/src/lib/repositories/workOrderFinance', () => ({ workOrderFinanceRepository: h.finance }));
vi.mock('@/src/lib/analytics', async (orig) => ({ ...(await orig<typeof import('@/src/lib/analytics')>()), trackJobDone: vi.fn() }));

import { useMaterialRequestMutations, MATERIAL_REQUEST_QUERY_ROOT } from './useMaterialRequests';
import { useLabourCostMutations } from './useLabourCost';
import { useSaveWorkOrderPlan } from './useWorkOrderPlanVsActual';

const never = () => new Promise<never>(() => {});
const wrapperFor = (qc: QueryClient) => ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
/** Resolves true when the promise settles within 300 ms. */
const settles = (p: Promise<unknown>) => Promise.race([p.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 300))]);

describe('a material request save does not wait for the open request list', () => {
  it('returns while the list read is still running', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let calls = 0;
    const { result } = renderHook(() => {
      useQuery({ queryKey: [MATERIAL_REQUEST_QUERY_ROOT, 'org1', 'list', {}], queryFn: () => (++calls === 1 ? Promise.resolve([]) : never()) });
      useQuery({ queryKey: [MATERIAL_REQUEST_QUERY_ROOT, 'org1', 'one', 'r1'], queryFn: () => h.mr.get() });
      return useMaterialRequestMutations();
    }, { wrapper: wrapperFor(qc) });
    await waitFor(() => expect(calls).toBe(1));
    expect(await settles(result.current.cancel.mutateAsync({ id: 'r1' }))).toBe(true);
    expect(calls).toBe(2); // the list did start its refresh
  });
});

describe('a labour cost save does not wait for plan versus actual', () => {
  it('returns while the plan-versus-actual read is still running', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let calls = 0;
    const { result } = renderHook(() => {
      useQuery({ queryKey: ['work-order-plan-vs-actual', 'org1', 'dashboard'], queryFn: () => (++calls === 1 ? Promise.resolve([]) : never()) });
      return useLabourCostMutations();
    }, { wrapper: wrapperFor(qc) });
    await waitFor(() => expect(calls).toBe(1));
    expect(await settles(result.current.addClass.mutateAsync({ code: 'C1', name: 'Mason' }))).toBe(true);
    expect(calls).toBe(2);
  });
});

describe('a work order plan save waits for the order table only', () => {
  it('returns while the dashboard figures are still running', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let dash = 0;
    const { result } = renderHook(() => {
      useQuery({ queryKey: ['work-order-plan-vs-actual', 'org1', 'dashboard', 'all'], queryFn: () => (++dash === 1 ? Promise.resolve([]) : never()) });
      useQuery({ queryKey: ['work-order-plan-vs-actual', 'org1', 'project-table', 'p1'], queryFn: () => Promise.resolve([]) });
      return useSaveWorkOrderPlan('p1');
    }, { wrapper: wrapperFor(qc) });
    await waitFor(() => expect(dash).toBe(1));
    expect(await settles(result.current.mutateAsync({ workOrderId: 'w1', changes: [] }))).toBe(true);
    expect(dash).toBe(2);
  });
});

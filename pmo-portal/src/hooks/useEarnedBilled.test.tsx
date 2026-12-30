import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor, act } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  workOrders: vi.fn(), projectPlanVsActual: vi.fn(), packEarnedBilled: vi.fn(), setPlan: vi.fn(),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));
vi.mock('@/src/lib/repositories/earnedBilled', () => ({ earnedBilledRepository: { workOrders: h.workOrders } }));
vi.mock('@/src/lib/repositories/workOrderFinance', () => ({ workOrderFinanceRepository: { projectPlanVsActual: h.projectPlanVsActual, packEarnedBilled: h.packEarnedBilled, setPlan: h.setPlan } }));
import { useSaveWorkOrderPlan } from './useWorkOrderPlanVsActual';
import { usePackEarnedBilled, useWorkOrderEarnedBilled } from './useEarnedBilled';

const wrapper = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

beforeEach(() => { for (const m of Object.values(h)) m.mockReset().mockResolvedValue([]); });

it('the work order earned/billed read waits for the feature flag and the project', async () => {
  const off = renderHook(() => useWorkOrderEarnedBilled('p1', false), { wrapper: wrapper() });
  expect(off.result.current.fetchStatus).toBe('idle');
  expect(h.workOrders).not.toHaveBeenCalled();
  h.workOrders.mockResolvedValue([{ work_order_id: 'wo1', earned: 100 }]);
  const { result } = renderHook(() => useWorkOrderEarnedBilled('p1', true), { wrapper: wrapper() });
  await waitFor(() => expect(result.current.data).toEqual([{ work_order_id: 'wo1', earned: 100 }]));
  expect(h.workOrders).toHaveBeenCalledWith('p1');
});

it('the pack earned read is org-scoped and gated on the flag', async () => {
  const off = renderHook(() => usePackEarnedBilled(false), { wrapper: wrapper() });
  expect(off.result.current.fetchStatus).toBe('idle');
  expect(h.packEarnedBilled).not.toHaveBeenCalled();
  const fixture = { rows: [{ projectId: 'p1' }], names: { p1: 'Harbour' }, rollups: { p1: { earned: 5 } } };
  h.packEarnedBilled.mockResolvedValue(fixture);
  const { result } = renderHook(() => usePackEarnedBilled(true), { wrapper: wrapper() });
  await waitFor(() => expect(result.current.data).toEqual(fixture));
  expect(h.packEarnedBilled).toHaveBeenCalledOnce();
});

it.each([2, 200])('AC-Q9-001: reads %i project margins with one repository request', async (count) => {
  const ids = Array.from({ length: count }, (_, i) => `p${i}`);
  const fixture = Object.fromEntries(ids.map((id) => [id, { earned: 1 }]));
  h.packEarnedBilled.mockResolvedValue({ rows: [], names: {}, rollups: fixture });
  const { result } = renderHook(() => usePackEarnedBilled(true), { wrapper: wrapper() });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(h.projectPlanVsActual).not.toHaveBeenCalled();
  expect(h.packEarnedBilled).toHaveBeenCalledOnce();
  expect(ids.map((id) => result.current.data?.rollups[id])).toEqual(ids.map((id) => fixture[id]));
});

it('shares the pack read between two consumers', async () => {
  h.packEarnedBilled.mockResolvedValue({ rows: [], names: {}, rollups: { p1: { earned: 1 }, p2: { earned: 2 } } });
  const { result } = renderHook(() => [usePackEarnedBilled(true), usePackEarnedBilled(true)], { wrapper: wrapper() });
  await waitFor(() => expect(result.current.every((read) => read.isSuccess)).toBe(true));
  expect(h.packEarnedBilled).toHaveBeenCalledOnce();
  expect(h.projectPlanVsActual).not.toHaveBeenCalled();
});

it('AC-Q9-012: one shared request error retries all projects together', async () => {
  h.packEarnedBilled.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ rows: [], names: {}, rollups: { p1: { earned: 1 }, p2: { earned: 2 } } });
  const { result } = renderHook(() => usePackEarnedBilled(true), { wrapper: wrapper() });
  await waitFor(() => expect(result.current.isError).toBe(true));
  await result.current.refetch();
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(Object.keys(result.current.data?.rollups ?? {})).toEqual(['p1', 'p2']);
  expect(h.packEarnedBilled).toHaveBeenCalledTimes(2);
});

it('AC-Q9-019: saving a project plan refreshes the batched pack', async () => {
  h.packEarnedBilled.mockResolvedValue({ rows: [], names: {}, rollups: { p1: { earned: 1 } } });
  const { result } = renderHook(() => ({ pack: usePackEarnedBilled(true), save: useSaveWorkOrderPlan('p1') }), { wrapper: wrapper() });
  await waitFor(() => expect(result.current.pack.isSuccess).toBe(true));
  await act(async () => { await result.current.save.mutateAsync({ workOrderId: 'wo1', changes: [] }); });
  expect(h.packEarnedBilled).toHaveBeenCalledTimes(2);
});

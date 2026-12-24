import { expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role: 'Admin' } }) }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'o1' }));
const never = () => new Promise<never>(() => undefined);
const h = vi.hoisted(() => ({ latest: vi.fn(), metrics: vi.fn(), month: vi.fn(), categories: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { equipmentAvailability: {
  setStatusBulk: vi.fn(async () => undefined), listLatestStatusDays: h.latest, getMetrics: h.metrics,
} } }));
vi.mock('@/src/lib/repositories/equipmentPlans', () => ({ equipmentPlanRepository: {
  submit: vi.fn(async () => undefined), plansForMonth: h.month, categories: h.categories,
} }));

import { useEquipmentMetrics, useLatestStatusDays, useSetStatusBulk } from './useEquipmentAvailability';
import { usePlanMutations, usePlansForMonth, usePlanCategories } from './useEquipmentPlans';

const wrap = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

it('a status save finishes when the status read does, not when the machine metrics do', async () => {
  h.latest.mockReset().mockResolvedValue([]); h.metrics.mockReset().mockResolvedValueOnce([]).mockImplementation(never);
  const { result } = renderHook(() => ({ save: useSetStatusBulk(), latest: useLatestStatusDays(['a1'], '2026-12-24'), metrics: useEquipmentMetrics(['a1'], '2026-12-01', '2026-12-31', 'day', true) }), { wrapper: wrap() });
  await waitFor(() => expect(result.current.latest.isSuccess && result.current.metrics.isSuccess).toBe(true));
  h.latest.mockClear();
  await act(async () => { await result.current.save.mutateAsync({ date: '2026-12-24', items: [] }); });
  await waitFor(() => expect(result.current.save.isSuccess).toBe(true));
  expect(h.latest).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(h.metrics.mock.calls.length).toBeGreaterThan(1));
});

it('a plan save finishes when the month plans do, not when the other plan reads do', async () => {
  h.month.mockReset().mockResolvedValue([]); h.categories.mockReset().mockResolvedValueOnce([]).mockImplementation(never);
  const { result } = renderHook(() => ({ save: usePlanMutations(), month: usePlansForMonth('2026-12', true), categories: usePlanCategories() }), { wrapper: wrap() });
  await waitFor(() => expect(result.current.month.isSuccess && result.current.categories.isSuccess).toBe(true));
  await act(async () => { await result.current.save.submit.mutateAsync('plan1'); });
  await waitFor(() => expect(result.current.save.submit.isSuccess).toBe(true));
  expect(h.categories).toHaveBeenCalledTimes(2);
});

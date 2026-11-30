import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { useBudgetUsed } from './useBudgetUsed';

const state = vi.hoisted(() => ({
  position: undefined as Record<string, unknown> | undefined,
  rate: vi.fn(async () => ({ rate: 18500 })),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org' } }) }));
vi.mock('./useProjectBudgetPositions', () => ({ useProjectBudgetPositions: () => ({ data: { p: state.position } }) }));
vi.mock('./useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));
vi.mock('./useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-30', isPending: false, isError: false }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { fxRates: { onDate: state.rate } } }));

function Wrapper({ children }: { children: React.ReactNode }) {
  const [client] = React.useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
const project = { id: 'p', currency: 'USD' } as ProjectWithRefs;
beforeEach(() => {
  state.rate.mockClear();
  state.position = { currency: 'USD', budgetCurrency: 'USD', activeBudgetAmount: '100', spent: '50' };
});
it('reads no exchange rate for an exact budget percentage', async () => {
  const { result } = renderHook(() => useBudgetUsed(project), { wrapper: Wrapper });
  await waitFor(() => expect(result.current.value).toBe('50%'));
  expect(state.rate).toHaveBeenCalledTimes(0);
});
it('reads no exchange rate while the position is unknown', () => {
  state.position = undefined;
  const { result } = renderHook(() => useBudgetUsed(project), { wrapper: Wrapper });
  expect(result.current.value).toBeNull();
  expect(state.rate).toHaveBeenCalledTimes(0);
});
it('reads one exchange rate when spending requires conversion', async () => {
  state.position = { currency: 'IDR', budgetCurrency: 'USD', activeBudgetAmount: '6000', spent: '55500000' };
  const { result } = renderHook(() => useBudgetUsed(project), { wrapper: Wrapper });
  await waitFor(() => expect(result.current.value).toBe('≈ 50%'));
  expect(state.rate).toHaveBeenCalledTimes(1);
});

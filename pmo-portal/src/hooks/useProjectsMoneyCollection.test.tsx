import { describe, expect, it, vi } from 'vitest';
vi.unmock('@/src/hooks/useProjectsMoneyCollection');
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const { repo, auth } = vi.hoisted(() => ({
  repo: { collection: vi.fn() },
  auth: { orgId: 'org-1' as string | null, role: 'Finance' as string, id: 'u1' },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { projectMoney: repo } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: auth.orgId ? { id: auth.id, org_id: auth.orgId, role: auth.role } : null }) }));

import { useProjectsMoneyCollection } from './useProjectsMoneyCollection';

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrapper = (queryClient: QueryClient) => ({ children }: { children: React.ReactNode }) =>
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;

describe('useProjectsMoneyCollection', () => {
  it('fetches only new visible IDs when the page changes', async () => {
    repo.collection.mockReset();
    repo.collection.mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map(id => [id, { id }])));
    const { result, rerender } = renderHook(({ ids }) => useProjectsMoneyCollection(ids), {
      initialProps: { ids: ['p1', 'p2'] }, wrapper: wrapper(client()),
    });
    await waitFor(() => expect(result.current.data).toHaveProperty('p2'));
    expect(repo.collection).toHaveBeenCalledTimes(1);
    expect(result.current.data).toEqual({ p1: { id: 'p1' }, p2: { id: 'p2' } });
    rerender({ ids: ['p2', 'p3'] });
    await waitFor(() => expect(result.current.data).toHaveProperty('p3'));
    expect(repo.collection.mock.calls.map(([ids]) => ids)).toEqual([['p1', 'p2'], ['p3']]);
    expect(result.current.data).toEqual({ p2: { id: 'p2' }, p3: { id: 'p3' } });
  });

  it('a refetch of the same page reads again and a failed read is not answered from fresh cached rows', async () => {
    repo.collection.mockReset();
    repo.collection.mockResolvedValueOnce({ p1: { id: 'p1' } }).mockRejectedValueOnce(new Error('refresh failed'));
    const { result } = renderHook(() => useProjectsMoneyCollection(['p1']), { wrapper: wrapper(client()) });
    await waitFor(() => expect(result.current.data).toHaveProperty('p1'));
    let outcome: { status: string; error: unknown } | undefined;
    await act(async () => { const r = await result.current.refetch(); outcome = { status: r.status, error: r.error }; });
    expect(outcome?.status).toBe('error');
    expect(repo.collection).toHaveBeenCalledTimes(2);
  });

  it('does not reuse invalidated row data', async () => {
    repo.collection.mockReset();
    repo.collection.mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map(id => [id, { id }])));
    const queryClient = client();
    const { result } = renderHook(() => useProjectsMoneyCollection(['p1']), { wrapper: wrapper(queryClient) });
    await waitFor(() => expect(result.current.data).toHaveProperty('p1'));
    await queryClient.invalidateQueries({ queryKey: ['projects-money'] });
    expect(repo.collection).toHaveBeenCalledTimes(2);
  });

  it('does not share cached money rows between users of the same organisation', async () => {
    repo.collection.mockReset();
    repo.collection.mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map(id => [id, { viewer: auth.id }])));
    const { result, rerender } = renderHook(() => useProjectsMoneyCollection(['p1']), { wrapper: wrapper(client()) });
    await waitFor(() => expect(result.current.data?.p1).toEqual({ viewer: 'u1' }));
    auth.id = 'u2';
    try {
      rerender();
      await waitFor(() => expect(result.current.data?.p1).toEqual({ viewer: 'u2' }));
      expect(repo.collection).toHaveBeenCalledTimes(2);
    } finally { auth.id = 'u1'; }
  });

  it('does not reuse money rows after the viewer access level changes', async () => {
    repo.collection.mockReset();
    repo.collection.mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map(id => [id, { role: auth.role }])));
    const { result, rerender } = renderHook(() => useProjectsMoneyCollection(['p1']), { wrapper: wrapper(client()) });
    await waitFor(() => expect(result.current.data?.p1).toEqual({ role: 'Finance' }));
    auth.role = 'Executive';
    try {
      rerender();
      await waitFor(() => expect(result.current.data?.p1).toEqual({ role: 'Executive' }));
      expect(repo.collection).toHaveBeenCalledTimes(2);
    } finally { auth.role = 'Finance'; }
  });
  it('AC-S02-007: fetches the visible ID set once and returns the per-project read model', async () => {
    const data = { p1: { actuals: { currency: 'USD', total: '10', asOf: null, excludesRestrictedRows: false, complete: true, categories: [] }, activeBudgetAmount: '100', activeBudgetCurrency: 'USD', hasActiveBudget: true } };
    repo.collection.mockResolvedValue(data);
    const { result } = renderHook(() => useProjectsMoneyCollection(['p2', 'p1']), { wrapper: wrapper(client()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(repo.collection).toHaveBeenCalledTimes(1);
    expect(repo.collection).toHaveBeenCalledWith(['p1', 'p2'], expect.any(AbortSignal)); // AC-S20: the query's abort signal rides along
    expect(result.current.data).toEqual(data);
  });

  it('chunks large collections into calls of at most 500 IDs and merges the read models', async () => {
    const ids = Array.from({ length: 1001 }, (_, index) => `p${String(index).padStart(4, '0')}`);
    repo.collection.mockImplementation(async (chunk: string[]) => Object.fromEntries(chunk.map((id) => [id, { id }])));
    const { result } = renderHook(() => useProjectsMoneyCollection(ids), { wrapper: wrapper(client()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(repo.collection).toHaveBeenCalledTimes(3);
    expect(repo.collection.mock.calls.map(([chunk]) => chunk.length)).toEqual([500, 500, 1]);
    expect(result.current.data).toHaveProperty('p0000');
    expect(result.current.data).toHaveProperty('p1000');
    expect(Object.keys(result.current.data ?? {})).toHaveLength(1001);
  });

  it('C5: Engineer role disables the money collection request', () => {
    auth.role = 'Engineer';
    repo.collection.mockClear();
    const { result } = renderHook(() => useProjectsMoneyCollection(['p1']), { wrapper: wrapper(client()) });
    expect(result.current.fetchStatus).toBe('idle');
    expect(repo.collection).not.toHaveBeenCalled();
    auth.role = 'Finance';
  });

  it('AC-S02-007: empty projects do not trigger an RPC', () => {
    repo.collection.mockClear();
    const { result } = renderHook(() => useProjectsMoneyCollection([]), { wrapper: wrapper(client()) });
    expect(result.current.fetchStatus).toBe('idle');
    expect(repo.collection).not.toHaveBeenCalled();
  });

  it('AC-S20: a collection read that completes after the query was cancelled writes no row cache', async () => {
    repo.collection.mockReset();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    repo.collection.mockImplementation(async (ids: string[]) => { await gate; return Object.fromEntries(ids.map(id => [id, { id }])); });
    const queryClient = client();
    renderHook(() => useProjectsMoneyCollection(['p1']), { wrapper: wrapper(queryClient) });
    await waitFor(() => expect(repo.collection).toHaveBeenCalledTimes(1));
    await queryClient.cancelQueries();
    release();
    await act(async () => { await gate; });
    expect(queryClient.getQueryCache().findAll({ queryKey: ['projects-money', 'org-1', 'row-cache'] })).toHaveLength(0);
  });
});

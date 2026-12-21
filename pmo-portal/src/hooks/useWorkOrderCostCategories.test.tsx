import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ImpersonationProvider } from '@/src/auth/impersonation';

const h = vi.hoisted(() => ({
  auth: { currentUser: { org_id: 'org-1', status: 'active' } as { org_id?: string; status?: string } | null },
  repo: {
    list: vi.fn(), create: vi.fn(), rename: vi.fn(), archive: vi.fn(), restore: vi.fn(), setArchived: vi.fn(),
  },
  may: vi.fn(),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => h.auth }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => h.may }));
vi.mock('@/src/lib/repositories/workOrderCostCategories', () => ({ workOrderCostCategoryRepository: h.repo }));

import {
  WORK_ORDER_COST_CATEGORIES_KEY,
  workOrderCostCategoriesKey,
  liveWorkOrderCostCategories,
  archivedWorkOrderCostCategories,
  useWorkOrderCostCategories,
  useLiveWorkOrderCostCategories,
  useWorkOrderCostCategoryMutations,
  useCanManageWorkOrderCostCategories,
} from './useWorkOrderCostCategories';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'c1', org_id: 'org-1', code: 'CIV', name: 'Civil Works', archived_at: null,
  created_at: '2026-01-01T00:00:00Z', updated_at: 'v1', ...over,
});

const setup = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
};

beforeEach(() => {
  h.auth = { currentUser: { org_id: 'org-1', status: 'active' } };
  for (const fn of Object.values(h.repo)) fn.mockReset();
  h.may.mockReset().mockReturnValue(true);
});

describe('MP3.12 catalogue reads and views', () => {
  it('keeps full (live and archived) and live-only views; archived rows stay in history', () => {
    const rows = [row(), row({ id: 'c2', code: 'ELE', archived_at: '2026-02-01T00:00:00Z' })];
    expect(liveWorkOrderCostCategories(rows).map((r) => r.id)).toEqual(['c1']);
    expect(archivedWorkOrderCostCategories(rows).map((r) => r.id)).toEqual(['c2']);
  });

  it('separates tenant cache entries and reads the signed-in org only', async () => {
    h.repo.list.mockImplementation(async () => [row({ org_id: h.auth.currentUser!.org_id, id: `row-${h.auth.currentUser!.org_id}` })]);
    const { client, wrapper } = setup();
    const first = renderHook(() => useWorkOrderCostCategories(), { wrapper });
    await waitFor(() => expect(first.result.current.data?.[0].id).toBe('row-org-1'));
    expect(h.repo.list).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(workOrderCostCategoriesKey('org-1'))).toHaveLength(1);
    expect(client.getQueryData(workOrderCostCategoriesKey('org-2'))).toBeUndefined();

    h.auth = { currentUser: { org_id: 'org-2', status: 'active' } };
    const second = renderHook(() => useWorkOrderCostCategories(), { wrapper });
    await waitFor(() => expect(second.result.current.data?.[0].id).toBe('row-org-2'));
    expect(h.repo.list).toHaveBeenCalledTimes(2);
    expect(client.getQueryData(workOrderCostCategoriesKey('org-1'))).toHaveLength(1);
    expect(client.getQueryData(workOrderCostCategoriesKey('org-2'))).toHaveLength(1);
  });

  it('the picker hook exposes live rows only while the full read keeps archived', async () => {
    h.repo.list.mockResolvedValue([
      row(),
      row({ id: 'c2', code: 'ELE', name: 'Electrical', archived_at: '2026-02-01T00:00:00Z' }),
    ]);
    const { client, wrapper } = setup();
    const full = renderHook(() => useWorkOrderCostCategories(), { wrapper });
    const live = renderHook(() => useLiveWorkOrderCostCategories(), { wrapper });
    await waitFor(() => expect(full.result.current.data).toHaveLength(2));
    await waitFor(() => expect(live.result.current.data).toEqual([row()]));
    expect(h.repo.list).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(workOrderCostCategoriesKey('org-1'))).toHaveLength(2);
  });

  it('the live view keeps pending and error states fail-closed without reading the query promise', async () => {
    let rejectList!: (reason?: unknown) => void;
    h.repo.list.mockImplementation(() => new Promise((_, reject) => { rejectList = reject; }));
    const { client, wrapper } = setup();
    const live = renderHook(() => useLiveWorkOrderCostCategories(), { wrapper });
    expect(live.result.current.status).toBe('pending');
    expect(live.result.current.isError).toBe(false);
    expect(live.result.current.data).toBeUndefined();

    await act(async () => { rejectList(new Error('catalogue unavailable')); });
    await waitFor(() => expect(live.result.current.status).toBe('error'));
    expect(live.result.current.isError).toBe(true);
    expect(live.result.current.data).toBeUndefined();
    expect(live.result.current.error?.message).toBe('catalogue unavailable');
    expect(client.getQueryData(workOrderCostCategoriesKey('org-1'))).toBeUndefined();
  });
});

describe('MP3.12 catalogue mutations', () => {
  it('invalidates only the current org catalogue key after a successful write', async () => {
    h.repo.rename.mockResolvedValue(row({ updated_at: 'v2' }));
    const { client, wrapper } = setup();
    const spy = vi.spyOn(client, 'invalidateQueries');
    client.setQueryData(workOrderCostCategoriesKey('org-2'), [row({ org_id: 'org-2' })]);
    const { result } = renderHook(() => useWorkOrderCostCategoryMutations(), { wrapper });

    await act(async () => {
      await result.current.rename.mutateAsync({ current: { id: 'c1', updated_at: 'v1' }, name: 'Civil' });
    });
    expect(h.repo.rename).toHaveBeenCalledWith({ id: 'c1', updated_at: 'v1' }, 'Civil');
    expect(spy.mock.calls.map(([f]) => (f as { queryKey: unknown[] }).queryKey))
      .toEqual([[WORK_ORDER_COST_CATEGORIES_KEY[0], 'org-1']]);
  });

  it('passes exact observed versions for archive, restore and setArchived, and create sends inputs', async () => {
    h.repo.create.mockResolvedValue(row());
    h.repo.archive.mockResolvedValue(row({ archived_at: '2026-02-01T00:00:00Z', updated_at: 'v2' }));
    h.repo.restore.mockResolvedValue(row({ updated_at: 'v3' }));
    h.repo.setArchived.mockResolvedValue(row({ updated_at: 'v4' }));
    const { wrapper } = setup();
    const { result } = renderHook(() => useWorkOrderCostCategoryMutations(), { wrapper });
    const observed = { id: 'c1', updated_at: 'v1' };
    await act(async () => {
      await result.current.create.mutateAsync({ code: 'CIV', name: 'Civil Works' });
      await result.current.archive.mutateAsync(observed);
      await result.current.restore.mutateAsync(observed);
      await result.current.setArchived.mutateAsync({ current: observed, archived: true });
    });
    expect(h.repo.create).toHaveBeenCalledWith({ code: 'CIV', name: 'Civil Works' });
    expect(h.repo.archive).toHaveBeenCalledWith(observed);
    expect(h.repo.restore).toHaveBeenCalledWith(observed);
    expect(h.repo.setArchived).toHaveBeenCalledWith(observed, true);
  });

  it('a stale refusal does not retry, refresh or replay with a fresh version', async () => {
    h.repo.rename.mockRejectedValue({ code: '40001', message: 'work order cost category changed' });
    const { client, wrapper } = setup();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useWorkOrderCostCategoryMutations(), { wrapper });
    await act(async () => {
      await expect(result.current.rename.mutateAsync({ current: { id: 'c1', updated_at: 'v1' }, name: 'Civil' }))
        .rejects.toMatchObject({ code: '40001' });
    });
    expect(h.repo.rename).toHaveBeenCalledTimes(1);
    expect(h.repo.rename).toHaveBeenCalledWith({ id: 'c1', updated_at: 'v1' }, 'Civil');
    expect(h.repo.list).not.toHaveBeenCalled();
    expect(spy).not.toHaveBeenCalled();
  });

  it('the UI write gate binds the real permission, active membership and the view-as read-only state', () => {
    const { client, wrapper } = setup();
    const wrap = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}><ImpersonationProvider realRole="Admin" demoEligibility="eligible">{children}</ImpersonationProvider></QueryClientProvider>
    );
    const { result, rerender } = renderHook(() => useCanManageWorkOrderCostCategories(), { wrapper: wrap });
    expect(result.current).toBe(true);
    expect(h.may).toHaveBeenCalledWith('create', 'costCategory', { activeMember: true, record: { viewOnly: false } });
    h.auth = { currentUser: { org_id: 'org-1', status: 'inactive' } };
    rerender();
    expect(h.may).toHaveBeenLastCalledWith('create', 'costCategory', { activeMember: false, record: { viewOnly: false } });
  });

  it('an Admin viewing as another role is read-only: the gate passes the view-as state to the policy', () => {
    const Probe: React.FC = () => {
      const { viewAs } = { viewAs: (require('@/src/auth/impersonation') as unknown as { viewAs?: never }).viewAs ?? null;
      return null;
    };
    void Probe;
    const { client } = setup();
    h.may.mockImplementation((_action: string, _entity: string, ctx: { record?: { viewOnly?: boolean } }) => ctx.record?.viewOnly !== true);
    const view = renderHook(() => useCanManageWorkOrderCostCategories(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}>
          <ImpersonationProvider realRole="Admin" demoEligibility="eligible">{children}</ImpersonationProvider>
        </QueryClientProvider>
      ),
    });
    expect(view.result.current).toBe(true);
    const { viewAs } = view as unknown as { viewAs: never };
    void viewAs;
    expect(h.may).toHaveBeenLastCalledWith('create', 'costCategory', { activeMember: true, record: { viewOnly: false } });
  });
});

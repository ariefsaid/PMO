import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

// The hooks consume the repository seam (ADR-0017), not the DAL directly.
const { savedListView } = vi.hoisted(() => ({
  savedListView: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { savedListView } }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Admin' }),
}));

import { useSavedListViews, useSavedListViewMutations } from './useSavedListViews';

const wrap = (client: QueryClient) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };

const freshClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

const seed = [
  { id: 'v1', list_key: 'projects', name: 'My view', config: {}, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
];

beforeEach(() => {
  savedListView.list.mockResolvedValue(seed);
  savedListView.create.mockResolvedValue({ ...seed[0], id: 'v2', name: 'New view' });
  savedListView.update.mockResolvedValue(undefined);
  savedListView.delete.mockResolvedValue(undefined);
});

describe('useSavedListViews', () => {
  it("AC-SLV-008: keys by ['saved_list_views', orgId, listKey] and returns the list's views", async () => {
    const client = freshClient();
    const { result } = renderHook(() => useSavedListViews('projects'), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0].name).toBe('My view');
    expect(savedListView.list).toHaveBeenCalledWith('projects');
    // the list query is cached under the org- and list-scoped key
    expect(client.getQueryData(['saved_list_views', 'org-1', 'projects'])).toEqual(seed);
  });

  it('AC-SLV-008: stays disabled (no fetch) until a list key is present', () => {
    savedListView.list.mockClear();
    const { result } = renderHook(() => useSavedListViews(undefined), { wrapper: wrap(freshClient()) });
    expect(result.current.fetchStatus).toBe('idle');
    expect(savedListView.list).not.toHaveBeenCalled();
  });

  it('AC-SLV-008: a different list key reads its own cache entry, not another list\'s', async () => {
    const client = freshClient();
    const first = renderHook(() => useSavedListViews('projects'), { wrapper: wrap(client) });
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    const second = renderHook(() => useSavedListViews('tasks'), { wrapper: wrap(client) });
    await waitFor(() => expect(second.result.current.isSuccess).toBe(true));
    expect(savedListView.list).toHaveBeenCalledWith('tasks');
    expect(client.getQueryData(['saved_list_views', 'org-1', 'tasks'])).toEqual(seed);
  });
});

describe('useSavedListViewMutations', () => {
  it('AC-SLV-008: save invokes the repository create and invalidates the views query family', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useSavedListViewMutations(), { wrapper: wrap(client) });
    await act(async () => {
      await result.current.save.mutateAsync({ listKey: 'projects', name: 'New view', config: { layout: 'table' } });
    });
    expect(savedListView.create).toHaveBeenCalledWith({ listKey: 'projects', name: 'New view', config: { layout: 'table' } });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['saved_list_views'] });
  });

  it('AC-SLV-008: update (rename / re-save) invokes the repository with id + patch and invalidates', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useSavedListViewMutations(), { wrapper: wrap(client) });
    await act(async () => {
      await result.current.update.mutateAsync({ id: 'v1', patch: { name: 'Renamed' } });
    });
    expect(savedListView.update).toHaveBeenCalledWith('v1', { name: 'Renamed' });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['saved_list_views'] });
  });

  it('AC-SLV-008: delete invokes the repository with the id and invalidates', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useSavedListViewMutations(), { wrapper: wrap(client) });
    await act(async () => {
      await result.current.remove.mutateAsync('v1');
    });
    expect(savedListView.delete).toHaveBeenCalledWith('v1');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['saved_list_views'] });
  });

  it('UI-freeze hardening: a hung repository call rejects with a timeout instead of hanging forever', async () => {
    vi.useFakeTimers();
    try {
      savedListView.delete.mockReturnValue(new Promise(() => {})); // never resolves
      const { result } = renderHook(() => useSavedListViewMutations(), { wrapper: wrap(freshClient()) });

      let caught: unknown;
      const pending = act(async () => {
        try {
          await result.current.remove.mutateAsync('v1');
        } catch (err) {
          caught = err;
        }
      });

      await vi.advanceTimersByTimeAsync(15_000);
      await pending;

      expect(caught).toMatchObject({ name: 'AppError', code: 'REQUEST_TIMEOUT' });
    } finally {
      vi.useRealTimers();
    }
  });
});

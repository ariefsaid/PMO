import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

// #3490: the shell's cache-only breadcrumb must not re-hash every watched key on every render or cache
// event. The snapshot reads `cache.get(hash)?.state` from hashes computed once per key set.
const actor = { org_id: 'org-1', id: 'user-1', role: 'Finance' };
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: actor }) }));

import { useCachedRecordLists } from '../useCachedRecordLists';

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { qc, wrapper };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('useCachedRecordLists hashes its keys once per key set (#3490)', () => {
  it('returns the cached data for a watched key after the cache fills', async () => {
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useCachedRecordLists('/projects'), { wrapper });
    expect(result.current.lists.projects).toBeUndefined();

    act(() => { qc.setQueryData(['projects', 'org-1'], [{ id: 'p1', name: 'Harbour' }]); });

    await waitFor(() => expect(result.current.lists.projects).toEqual([{ id: 'p1', name: 'Harbour' }]));
  });

  it('picks up the new data when the key set changes', async () => {
    const { qc, wrapper } = setup();
    const { result, rerender } = renderHook(({ path }) => useCachedRecordLists(path), {
      wrapper,
      initialProps: { path: '/projects' },
    });
    expect(result.current.lists.companies).toBeUndefined();

    // The next route's list is already cached when the shell renders the new path.
    act(() => { qc.setQueryData(['companies', 'org-1', 'all'], [{ id: 'c1', name: 'Acme' }]); });

    rerender({ path: '/companies' });

    await waitFor(() => expect(result.current.lists.companies).toEqual([{ id: 'c1', name: 'Acme' }]));
  });

  it('reads the snapshot without calling getQueryState', async () => {
    const getQueryState = vi.spyOn(QueryClient.prototype, 'getQueryState');
    const { qc, wrapper } = setup();
    const { result, rerender } = renderHook(({ path }) => useCachedRecordLists(path), {
      wrapper,
      initialProps: { path: '/projects' },
    });

    act(() => { qc.setQueryData(['projects', 'org-1'], [{ id: 'p1', name: 'Harbour' }]); });
    await waitFor(() => expect(result.current.lists.projects).toBeTruthy());
    rerender({ path: '/companies' });
    await act(async () => { await Promise.resolve(); });

    expect(getQueryState).not.toHaveBeenCalled();
  });
});

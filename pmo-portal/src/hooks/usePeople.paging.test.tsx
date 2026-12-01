import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * #3257 — the register's query keys are the isolation seam. The staff view, page, page size and
 * search are all part of the key (plus org), so a response for an old page or search can never be
 * served as the new one, and a tenant switch cannot reuse another org's page.
 */
const h = vi.hoisted(() => ({
  listPeoplePage: vi.fn(),
  orgId: 'org-1' as string | undefined,
}));

vi.mock('@/src/lib/repositories', () => ({
  repositories: { people: { listPage: (...args: unknown[]) => h.listPeoplePage(...args) } },
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: h.orgId ? { id: 'u-me', org_id: h.orgId } : null }),
}));

import { usePeoplePage } from './usePeople';
import type { PeopleListStatus } from '@/src/lib/db/people';

const wrapper = (client: QueryClient) => ({ children }: { children: React.ReactNode }) =>
  React.createElement(QueryClientProvider, { client }, children);

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => {
  h.listPeoplePage.mockReset();
  h.orgId = 'org-1';
});

describe('usePeoplePage cache isolation', () => {
  it('a page change is a DIFFERENT cache entry — the old page can never be served as the new one', async () => {
    h.listPeoplePage.mockImplementation(({ page }: { page: number }) => Promise.resolve({ rows: [{ id: `p-${page}` }], total: 3220 }));
    const qc = client();
    const { result, rerender } = renderHook(
      ({ page }: { page: number }) => usePeoplePage({ status: 'active', page, pageSize: 50, search: '' }),
      { wrapper: wrapper(qc), initialProps: { page: 1 } },
    );
    await waitFor(() => expect(result.current.data?.rows[0]?.id).toBe('p-1'));

    rerender({ page: 2 });
    await waitFor(() => expect(result.current.data?.rows[0]?.id).toBe('p-2'));

    const keys = qc.getQueryCache().getAll().map((q) => q.queryKey);
    expect(keys).toContainEqual(['people', 'org-1', 'page', 'active', 1, 50, '']);
    expect(keys).toContainEqual(['people', 'org-1', 'page', 'active', 2, 50, '']);
    expect(h.listPeoplePage).toHaveBeenCalledWith({ status: 'active', page: 1, pageSize: 50, search: '' });
    expect(h.listPeoplePage).toHaveBeenCalledWith({ status: 'active', page: 2, pageSize: 50, search: '' });
  });

  it('a search or staff-view change is its own entry', async () => {
    h.listPeoplePage.mockResolvedValue({ rows: [], total: 0 });
    const qc = client();
    const { rerender } = renderHook(
      ({ search, status }: { search: string; status: PeopleListStatus }) =>
        usePeoplePage({ status, page: 1, pageSize: 50, search }),
      { wrapper: wrapper(qc), initialProps: { search: '', status: 'active' as PeopleListStatus } },
    );
    await waitFor(() => expect(h.listPeoplePage).toHaveBeenCalledTimes(1));
    rerender({ search: 'budi', status: 'active' });
    await waitFor(() => expect(h.listPeoplePage).toHaveBeenCalledWith({ status: 'active', page: 1, pageSize: 50, search: 'budi' }));
    rerender({ search: 'budi', status: 'former' });
    await waitFor(() => expect(h.listPeoplePage).toHaveBeenCalledWith({ status: 'former', page: 1, pageSize: 50, search: 'budi' }));
    expect(qc.getQueryCache().getAll().map((q) => q.queryKey)).toContainEqual(['people', 'org-1', 'page', 'former', 1, 50, 'budi']);
  });

  it('is disabled without an org (no unscoped register read)', () => {
    h.orgId = undefined;
    const qc = client();
    renderHook(() => usePeoplePage({ status: 'active', page: 1, pageSize: 50 }), { wrapper: wrapper(qc) });
    expect(h.listPeoplePage).not.toHaveBeenCalled();
  });
});

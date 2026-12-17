import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const h = vi.hoisted(() => ({ calls: [] as Array<{ search?: string; page?: number; pageSize?: number; tagIds?: string[]; excludeIds?: string[] }>, release: {} as Record<string, () => void> }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: { stock: { master: { listItemsPage: (f: { search?: string; page?: number; pageSize?: number; tagIds?: string[]; excludeIds?: string[] }) => {
    h.calls.push(f);
    return new Promise((resolve) => { h.release[f.search ?? ''] = () => resolve({ rows: [{ id: `row-${f.search}` }], total: 1 }); });
  } } } },
}));

import { useStockItemSearch, MATERIAL_SEARCH_PAGE } from './useStock';

const wrap = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

describe('#3557 the material search source', () => {
  it('reads one small page, and a late answer to an earlier search never replaces the current one', async () => {
    const { result, rerender } = renderHook(({ search }) => useStockItemSearch({ search, tagIds: ['t1'] }, true), { wrapper: wrap, initialProps: { search: 'old' } });
    await waitFor(() => expect(h.calls).toHaveLength(1));
    expect(h.calls[0]).toMatchObject({ search: 'old', page: 1, pageSize: MATERIAL_SEARCH_PAGE, tagIds: ['t1'] });
    rerender({ search: 'new' });
    await waitFor(() => expect(h.calls).toHaveLength(2));
    await act(async () => { h.release.new(); });
    await waitFor(() => expect(result.current.data?.pages[0].rows[0]).toEqual({ id: 'row-new' }));
    await act(async () => { h.release.old(); }); // the slow earlier answer arrives last
    expect(result.current.data?.pages[0].rows[0]).toEqual({ id: 'row-new' });
  });

  it('an empty eligible tag set makes no read at all', () => {
    h.calls.length = 0;
    renderHook(() => useStockItemSearch({ search: '', tagIds: [] }, true), { wrapper: wrap });
    expect(h.calls).toHaveLength(0);
  });
});

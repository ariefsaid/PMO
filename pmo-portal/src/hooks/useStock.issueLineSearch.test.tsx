import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const h = vi.hoisted(() => ({ calls: [] as Array<{ projectId: string; search?: string; afterId?: string | null; pageSize?: number }>, release: {} as Record<string, () => void> }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: { stock: { documents: { issueLinesPage: (f: { projectId: string; search?: string; afterId?: string | null; pageSize?: number }) => {
    h.calls.push(f);
    return new Promise((resolve) => { h.release[`${f.projectId}|${f.search ?? ''}`] = () => resolve({ rows: [{ id: `row-${f.projectId}-${f.search}` }], hasMore: false, nextCursor: null }); });
  } } } },
}));

import { useProjectIssueLineSearch, ISSUE_LINE_PAGE } from './useStock';

const wrap = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

describe('#3558 the return source search', () => {
  it('reads one small page for one project, and a late answer to an earlier search or project never replaces the current one', async () => {
    const { result, rerender } = renderHook(({ projectId, search }) => useProjectIssueLineSearch({ projectId, search }, true), { wrapper: wrap, initialProps: { projectId: 'p-old', search: 'old' } });
    await waitFor(() => expect(h.calls).toHaveLength(1));
    expect(h.calls[0]).toMatchObject({ projectId: 'p-old', search: 'old', afterId: null, pageSize: ISSUE_LINE_PAGE });
    rerender({ projectId: 'p-new', search: 'new' });
    await waitFor(() => expect(h.calls).toHaveLength(2));
    await act(async () => { h.release['p-new|new'](); });
    await waitFor(() => expect(result.current.data?.pages[0].rows[0]).toEqual({ id: 'row-p-new-new' }));
    await act(async () => { h.release['p-old|old'](); }); // the slow earlier answer arrives last
    expect(result.current.data?.pages[0].rows[0]).toEqual({ id: 'row-p-new-new' });
  });

  it('makes no read until the list is opened or without a project', () => {
    h.calls.length = 0;
    renderHook(() => useProjectIssueLineSearch({ projectId: 'p1', search: '' }, false), { wrapper: wrap });
    renderHook(() => useProjectIssueLineSearch({ projectId: undefined, search: '' }, true), { wrapper: wrap });
    expect(h.calls).toHaveLength(0);
  });
});

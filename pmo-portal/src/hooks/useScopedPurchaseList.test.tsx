import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ scopedPage: vi.fn(), scopedRemainder: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user', org_id: 'org' } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { procurement: h } }));
import { useScopedPurchaseList } from './useScopedPurchaseList';
const rows = (start: number, end: number) => Array.from({ length: end - start }, (_, i) => ({ id: `id-${start + i}`, created_at: '2026-01-01T00:00:00Z' }));
const first = { rows: rows(0, 50), total: 52, filteredTotal: 52, needsYouTotal: 0, mayOrder: false, mayReadAllCases: false, totals: [], filteredTotals: [], needsYouTotals: [] };
const wrapper = ({ children }: React.PropsWithChildren) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
beforeEach(() => { h.scopedPage.mockReset(); h.scopedRemainder.mockReset(); });

describe('scoped purchase list', () => {
  it('exposes the first page before the rest and publishes the full set only when complete', async () => {
    let finish!: (value: ReturnType<typeof rows>) => void;
    h.scopedPage.mockResolvedValue(first);
    h.scopedRemainder.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => useScopedPurchaseList(true), { wrapper });
    await waitFor(() => expect(result.current.first?.rows).toHaveLength(50));
    expect(result.current.isPending).toBe(true);
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(h.scopedRemainder).toHaveBeenCalledOnce());
    finish(rows(50, 52));
    await waitFor(() => expect(result.current.data).toHaveLength(52));
    expect(result.current.isPending).toBe(false);
  });
  it('surfaces a remainder failure instead of publishing a partial list', async () => {
    h.scopedPage.mockResolvedValue(first);
    h.scopedRemainder.mockRejectedValue(new Error('failed'));
    const { result } = renderHook(() => useScopedPurchaseList(true), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

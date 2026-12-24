import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const h = vi.hoisted(() => ({ calls: [] as Array<{ ids?: string[]; pageSize?: number; includeArchived?: boolean }> }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: { stock: { master: { listItemsPage: async (f: { ids?: string[]; pageSize?: number; includeArchived?: boolean }) => {
    h.calls.push(f);
    return { rows: (f.ids ?? []).map((id) => ({ id })), total: f.ids?.length ?? 0 };
  } } } },
}));

import { useStockItemsByIds } from './useStock';

const wrap = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

describe('useStockItemsByIds', () => {
  it('names above 200 items still all come back: the ids are split into groups of 200', async () => {
    h.calls.length = 0;
    const ids = Array.from({ length: 450 }, (_, i) => `i${String(i).padStart(3, '0')}`);
    const { result } = renderHook(() => useStockItemsByIds(ids), { wrapper: wrap });
    await waitFor(() => expect(result.current.data).toHaveLength(450));
    expect(h.calls.map((c) => c.ids?.length).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([50, 200, 200]);
    expect(h.calls.every((c) => c.includeArchived === true)).toBe(true);
    expect(new Set(result.current.data?.map((r) => r.id)).size).toBe(450);
  });
});

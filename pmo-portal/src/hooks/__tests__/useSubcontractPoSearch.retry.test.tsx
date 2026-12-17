import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { makeTestQueryClient } from '@/test/testQueryClient';

const h = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { subcontractCertificates: { searchSubcontractPos: h.search } } }));

import { useSubcontractPoSearch } from '../useSubcontractPoSearch';

const client = makeTestQueryClient();
const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

describe('useSubcontractPoSearch retry', () => {
  beforeEach(() => { h.search.mockReset(); client.clear(); });

  it('a retry in flight reads as loading, and two clicks while it is pending make one more read', async () => {
    const row = (n: number) => ({ po_id: `p${n}`, po_number: `PO-${n}`, title: `T${n}`, project_id: null });
    // The first read fails; Retry is clicked twice while the second read is still pending.
    h.search.mockResolvedValueOnce({ rows: [row(1)], hasMore: true }).mockRejectedValueOnce(new Error('down'));
    const { result } = renderHook(() => useSubcontractPoSearch(), { wrapper });
    act(() => result.current.onOpenChange(true));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    act(() => result.current.onLoadMore());
    await waitFor(() => expect(result.current.status).toBe('error'));
    const calls = h.search.mock.calls.length;
    let release: (v: { rows: unknown[]; hasMore: boolean }) => void = () => undefined;
    h.search.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    act(() => { result.current.onRetry(); result.current.onRetry(); });
    await waitFor(() => expect(result.current.status).toBe('loading'), { timeout: 1000 });
    const inFlight = h.search.mock.calls.length;
    act(() => result.current.onRetry());
    expect(h.search.mock.calls.length).toBe(inFlight);
    expect(inFlight).toBeLessThanOrEqual(calls + 2);
    await act(async () => { release({ rows: [row(1), row(2)], hasMore: false }); });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.rows).toHaveLength(2);
  });
});

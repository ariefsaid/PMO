/**
 * #3043: the badge's ONE count read. One request serves every badge mount (rail + phone bar dedupe to
 * one key), a gated call requests nothing, a failed read is an error (never a fabricated 0), and the
 * count moves exactly when the waiting facts move: an invalidation of any counted query refetches it,
 * an invalidation of an unrelated query does not.
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ calls: 0, value: 7 as number, fail: false }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' }, role: 'Admin' }) }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1' }));
vi.mock('@/src/lib/db/waitingDecisions', () => ({
  readWaitingForYouCount: async () => {
    h.calls += 1;
    if (h.fail) throw new Error('boom');
    return h.value;
  },
}));

import { useWaitingForYouCount } from './useWaitingForYouCount';

const makeWrapper = (client: QueryClient) => ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

afterEach(() => { cleanup(); sessionStorage.clear(); vi.useRealTimers(); h.calls = 0; h.value = 7; h.fail = false; });

describe('useWaitingForYouCount', () => {
  it('reads the count once for the signed-in viewer', async () => {
    const client = new QueryClient();
    const { result } = renderHook(() => useWaitingForYouCount(), { wrapper: makeWrapper(client) });
    await waitFor(() => expect(result.current.data).toBe(7));
    expect(h.calls).toBe(1);
  });

  it('a gated call requests nothing (the badge mounts it after the first screen settles)', async () => {
    const client = new QueryClient();
    renderHook(() => useWaitingForYouCount(false), { wrapper: makeWrapper(client) });
    await act(async () => {});
    expect(h.calls).toBe(0);
  });

  it('a bare render (no provider) is inert: no request, no throw', () => {
    const { result } = renderHook(() => useWaitingForYouCount());
    expect(result.current.data).toBeUndefined();
    expect(result.current.isPending).toBe(false);
    expect(h.calls).toBe(0);
  });

  it('a failed read is an error, never a number', async () => {
    h.fail = true;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useWaitingForYouCount(), { wrapper: makeWrapper(client) });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });

  it('invalidating a counted query refetches the count; an unrelated invalidation does not', async () => {
    const client = new QueryClient();
    const { result } = renderHook(() => useWaitingForYouCount(), { wrapper: makeWrapper(client) });
    await waitFor(() => expect(result.current.data).toBe(7));
    expect(h.calls).toBe(1);

    // An unrelated fact: the badge must not move.
    client.setQueryData(['projects', 'org-1'], []);
    await act(async () => { await client.invalidateQueries({ queryKey: ['projects'] }); });
    expect(h.calls).toBe(1);

    // A counted fact (a decision taken, a list invalidated): the badge follows.
    client.setQueryData(['procurements', 'org-1', 'requested'], []);
    await act(async () => { await client.invalidateQueries({ queryKey: ['procurements', 'org-1'] }); });
    await waitFor(() => expect(h.calls).toBe(2));
    client.setQueryData(['waiting-decisions', 'org-1', 'me'], []);
    await act(async () => { await client.invalidateQueries({ queryKey: ['waiting-decisions', 'org-1', 'me'] }); });
    await waitFor(() => expect(h.calls).toBe(3));
  });

  it('two page changes within 3 minutes read the count once; after 3 minutes it reads again (#3617)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const client = new QueryClient();
      const first = renderHook(() => useWaitingForYouCount(), { wrapper: makeWrapper(client) });
      await waitFor(() => expect(first.result.current.data).toBe(7));
      first.unmount();
      for (const minutes of [1, 1.5]) {
        vi.advanceTimersByTime(minutes * 60_000);
        const page = renderHook(() => useWaitingForYouCount(), { wrapper: makeWrapper(client) });
        await act(async () => {});
        expect(page.result.current.data).toBe(7);
        page.unmount();
      }
      expect(h.calls).toBe(1);
      vi.advanceTimersByTime(60_000);
      renderHook(() => useWaitingForYouCount(), { wrapper: makeWrapper(client) });
      await waitFor(() => expect(h.calls).toBe(2));
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps one cache listener across 20 renders of the frame (#3617)', async () => {
    const client = new QueryClient();
    const subscribe = vi.spyOn(client.getQueryCache(), 'subscribe');
    const { rerender, result } = renderHook(() => useWaitingForYouCount(), { wrapper: makeWrapper(client) });
    await waitFor(() => expect(result.current.data).toBe(7));
    const before = subscribe.mock.calls.length;
    for (let i = 0; i < 20; i += 1) rerender();
    expect(subscribe.mock.calls.length).toBe(before);
  });

  describe('a page reload (#3757)', () => {
    /** A reload is a new query client in the same tab. */
    const load = () => renderHook(() => useWaitingForYouCount(), { wrapper: makeWrapper(new QueryClient({ defaultOptions: { queries: { retry: false } } })) });

    it('within 3 minutes shows the kept count and asks nothing; after 3 minutes asks again', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const first = load();
      await waitFor(() => expect(first.result.current.data).toBe(7));
      first.unmount();
      vi.advanceTimersByTime(2.5 * 60_000);
      const second = load();
      expect(second.result.current.data).toBe(7);
      await act(async () => {});
      expect(h.calls).toBe(1);
      second.unmount();
      vi.advanceTimersByTime(60_000);
      load();
      await waitFor(() => expect(h.calls).toBe(2));
    });

    it('asks again when a decision was made and its new count never arrived', async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const first = renderHook(() => useWaitingForYouCount(), { wrapper: makeWrapper(client) });
      await waitFor(() => expect(first.result.current.data).toBe(7));
      h.fail = true;
      client.setQueryData(['procurements', 'org-1', 'requested'], []);
      await act(async () => { await client.invalidateQueries({ queryKey: ['procurements'] }); });
      await waitFor(() => expect(h.calls).toBe(2));
      first.unmount();
      h.fail = false;
      h.value = 6;
      const second = load();
      await waitFor(() => expect(second.result.current.data).toBe(6));
    });

    it("never shows another person's count", async () => {
      sessionStorage.setItem('waiting-for-you-count', JSON.stringify({ key: JSON.stringify(['waiting-for-you-count', 'org-1', 'someone-else']), data: 99, at: Date.now() }));
      const { result } = load();
      expect(result.current.data).toBeUndefined();
      await waitFor(() => expect(result.current.data).toBe(7));
    });
  });
});

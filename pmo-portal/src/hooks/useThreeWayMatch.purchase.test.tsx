import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/** #3065: one read for a purchase's bill matches, and the bill's own drawer starting from that answer. */
const h = vi.hoisted(() => ({ billMatch: vi.fn(), purchaseBillMatches: vi.fn(), approveException: vi.fn() }));
vi.mock('@/src/lib/repositories/threeWayMatch', () => ({ threeWayMatchRepository: h }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user', org_id: 'org' } }) }));
vi.unmock('@/src/hooks/useThreeWayMatch'); // test/setup.ts stubs it for the procurement page suites
import { useApproveBillMatchException, useBillMatches } from './useThreeWayMatch';

const m = (status: string) => ({ status, reasons: [], lines: [], exception: null });
let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const purchase = (ids: string[], enabled = true) =>
  renderHook((p: { ids: string[]; enabled: boolean }) => useBillMatches(p.ids, p.enabled, 'p1'), { wrapper, initialProps: { ids, enabled } });
const statuses = (r: { current: ReturnType<typeof useBillMatches> }) => r.current.map((q) => q.data?.status);

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: false }, mutations: { retry: false } } });
  h.billMatch.mockReset(); h.purchaseBillMatches.mockReset(); h.approveException.mockReset();
  h.purchaseBillMatches.mockResolvedValue(new Map([['b', m('matched')], ['a', m('held')]]));
});

describe('useBillMatches for a whole purchase (#3065)', () => {
  it('sends one read and answers in the order of the bills asked for; a bill without an answer stays unread', async () => {
    const { result } = purchase(['a', 'b', 'c']);
    await waitFor(() => expect(statuses(result)).toEqual(['held', 'matched', undefined]));
    expect(h.purchaseBillMatches.mock.calls).toEqual([['p1']]);
    expect(h.billMatch).not.toHaveBeenCalled();
  });

  it('reads nothing while the match is off, or when the purchase has no bill', async () => {
    purchase(['a'], false);
    purchase([]);
    await act(async () => { await Promise.resolve(); });
    expect(h.purchaseBillMatches).not.toHaveBeenCalled();
  });

  it('a new bill is read with one more request, and the known answers stay on the screen', async () => {
    const { result, rerender } = purchase(['a']);
    await waitFor(() => expect(statuses(result)).toEqual(['held']));
    h.purchaseBillMatches.mockResolvedValue(new Map([['a', m('held')], ['new', m('held')]]));
    rerender({ ids: ['a', 'new'], enabled: true });
    expect(statuses(result)).toEqual(['held', undefined]);
    await waitFor(() => expect(statuses(result)).toEqual(['held', 'held']));
    expect(h.purchaseBillMatches).toHaveBeenCalledTimes(2);
  });

  it("a bill's own drawer shows the purchase's answer at once, without a request", async () => {
    const list = purchase(['a', 'b']);
    await waitFor(() => expect(statuses(list.result)).toEqual(['held', 'matched']));
    const drawer = renderHook(() => useBillMatches(['a'], true), { wrapper });
    expect(statuses(drawer.result)).toEqual(['held']);
    expect(h.billMatch).not.toHaveBeenCalled();
  });

  it('a drawer opened again after a save starts from the new answer', async () => {
    const list = purchase(['a']);
    await waitFor(() => expect(statuses(list.result)).toEqual(['held']));
    const first = renderHook(() => useBillMatches(['a'], true), { wrapper });
    first.unmount();
    h.purchaseBillMatches.mockResolvedValue(new Map([['a', m('matched')]]));
    await act(async () => { await client.invalidateQueries({ queryKey: ['bill-match', 'org'] }); });
    await waitFor(() => expect(statuses(list.result)).toEqual(['matched']));
    const again = renderHook(() => useBillMatches(['a'], true), { wrapper });
    expect(statuses(again.result)).toEqual(['matched']);
  });

  it('an approved exception shows in the purchase at once, and the purchase is read again', async () => {
    const list = purchase(['a', 'b']);
    await waitFor(() => expect(statuses(list.result)).toEqual(['held', 'matched']));
    h.approveException.mockResolvedValue(m('exception_approved'));
    h.purchaseBillMatches.mockReturnValue(new Promise(() => {})); // the re-read has not answered yet
    const approve = renderHook(() => useApproveBillMatchException(), { wrapper });
    await act(async () => { await approve.result.current.mutateAsync({ invoiceId: 'a', reason: 'ok' }); });
    await waitFor(() => expect(statuses(list.result)).toEqual(['exception_approved', 'matched']));
    expect(h.purchaseBillMatches).toHaveBeenCalledTimes(2);
  });

  it('a failed read leaves every bill unread', async () => {
    h.purchaseBillMatches.mockRejectedValue(new Error('refused'));
    const { result } = purchase(['a', 'b']);
    await waitFor(() => expect(result.current.every((q) => q.isError)).toBe(true));
    expect(statuses(result)).toEqual([undefined, undefined]);
  });
});

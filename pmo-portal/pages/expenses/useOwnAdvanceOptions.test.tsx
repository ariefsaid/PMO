import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  own: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() },
  search: vi.fn(), ownArgs: [] as unknown[],
}));
vi.mock('@/src/hooks/useExpenseClaims', () => ({ useOwnExpenseAdvances: (opts: unknown) => { h.ownArgs.push(opts); return h.own; } }));
vi.mock('@/src/lib/repositories/expenseClaims', () => ({ ownAdvanceReads: { search: h.search } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));

import { useOwnAdvanceOptions } from './useOwnAdvanceOptions';
import { useOwnAdvanceSearch } from './ExpenseClaimFormWithChoices';

const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;

const row = (o: Record<string, unknown>) => ({ advanceId: 'a1', claimNumber: 'ADV-1', currency: 'IDR', outstanding: 100, ...o });

beforeEach(() => { h.ownArgs.length = 0; h.search.mockReset(); h.own.data = undefined; h.own.isPending = false; h.own.isError = false; h.own.refetch = vi.fn(); });

describe('AC-EXP-062 useOwnAdvanceOptions', () => {
  it('AC-EXP-062 lists the own outstanding advances and reports a settled read', () => {
    h.own.data = { rows: [row({}), row({ advanceId: 'a2', claimNumber: 'ADV-2' })], truncated: false };
    const { result } = renderHook(() => useOwnAdvanceOptions(), { wrapper });
    expect(result.current.options.map((o) => o.value)).toEqual(['a1', 'a2']);
    expect(result.current).toMatchObject({ isPending: false, isError: false });
  });
  it('AC-EXP-062 a pending read is reported as pending, not as "no advances"', () => {
    h.own.isPending = true;
    const { result } = renderHook(() => useOwnAdvanceOptions(), { wrapper });
    expect(result.current).toMatchObject({ options: [], isPending: true, isError: false });
  });
  it('AC-EXP-062 a failed read is reported as an error and can be retried', () => {
    h.own.isError = true;
    const { result } = renderHook(() => useOwnAdvanceOptions(), { wrapper });
    expect(result.current).toMatchObject({ options: [], isError: true });
    result.current.refetch();
    expect(h.own.refetch).toHaveBeenCalledTimes(1);
  });
  it('AC-EXP-062 an already-linked advance stays selectable even when the read failed', () => {
    h.own.isError = true;
    const { result } = renderHook(() => useOwnAdvanceOptions('linked-1'), { wrapper });
    expect(result.current.options).toEqual([{ value: 'linked-1', label: 'The advance already linked' }]);
  });
});

describe('useOwnAdvanceOptions with each advance\'s float', () => {
  const rows = { rows: [row({ floatId: 'f1' }), row({ advanceId: 'a2', claimNumber: 'ADV-2', floatId: null }), row({ advanceId: 'a3', claimNumber: 'ADV-3' })], truncated: false };
  it('asks for floats only when told to', () => {
    h.own.data = rows;
    renderHook(() => useOwnAdvanceOptions(), { wrapper });
    renderHook(() => useOwnAdvanceOptions(null, { withFloat: true }), { wrapper });
    expect(h.ownArgs).toEqual([{ withFloat: false }, { withFloat: true }]);
  });
  it('carries each advance\'s float: an id for a float, null for off-float, and nothing (unknown) when not returned', () => {
    h.own.data = rows;
    const { result } = renderHook(() => useOwnAdvanceOptions(null, { withFloat: true }), { wrapper });
    expect(result.current.options.map((o) => [o.value, o.floatId])).toEqual([['a1', 'f1'], ['a2', null], ['a3', undefined]]);
    expect('floatId' in result.current.options[2]).toBe(false);
  });
  it('carries no float without the option, even if the read has one', () => {
    h.own.data = rows;
    const { result } = renderHook(() => useOwnAdvanceOptions(), { wrapper });
    expect(result.current.options.every((o) => !('floatId' in o))).toBe(true);
  });
  it('reports a truncated list so the form can switch to search', () => {
    h.own.data = { rows: [row({})], truncated: true };
    expect(renderHook(() => useOwnAdvanceOptions(), { wrapper }).result.current.truncated).toBe(true);
  });
});

describe('useOwnAdvanceSearch', () => {
  const found = (id: string, floatId: string | null) => ({ advanceId: id, claimNumber: id.toUpperCase(), currency: 'IDR', outstanding: 100, floatId });
  it('searches only for the signed-in claimant, keeps the advances on the chosen float, and treats \'\' as off-float', async () => {
    h.search.mockResolvedValue({ rows: [found('a1', 'f1'), found('a2', null), found('a3', 'f2')], hasMore: false });
    const onFloat = renderHook(() => useOwnAdvanceSearch('f1'), { wrapper });
    act(() => onFloat.result.current.onOpenChange(true));
    await waitFor(() => expect(onFloat.result.current.status).toBe('ready'));
    expect(h.search).toHaveBeenCalledWith({ claimantId: 'u1', query: '', offset: 0 });
    expect(onFloat.result.current.options.map((o) => o.value)).toEqual(['a1']);
    const off = renderHook(() => useOwnAdvanceSearch(''), { wrapper });
    act(() => off.result.current.onOpenChange(true));
    await waitFor(() => expect(off.result.current.options.map((o) => o.value)).toEqual(['a2']));
  });
  it('a failed page shows an error with Retry, not an empty list', async () => {
    h.search.mockRejectedValueOnce(new Error('down'));
    const { result } = renderHook(() => useOwnAdvanceSearch(undefined), { wrapper });
    act(() => result.current.onOpenChange(true));
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.options).toEqual([]);
  });
  it('does nothing while not enabled', async () => {
    renderHook(() => useOwnAdvanceSearch(undefined, false), { wrapper });
    await act(async () => undefined);
    expect(h.search).not.toHaveBeenCalled();
  });
});

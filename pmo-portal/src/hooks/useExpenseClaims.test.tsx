import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { jobTap, resetJobTap } from '@/src/test/jobTap';

const { expenseClaim } = vi.hoisted(() => ({
  expenseClaim: {
    list: vi.fn(), get: vi.fn(), lines: vi.fn(), create: vi.fn(), update: vi.fn(), addLine: vi.fn(),
    updateLine: vi.fn(), removeLine: vi.fn(), transition: vi.fn(), recordReturn: vi.fn(), outstanding: vi.fn(),
    routes: vi.fn(), aging: vi.fn(), agingTotals: vi.fn(), count: vi.fn(), page: vi.fn(), listEvery: vi.fn(),
  },
}));
const ownReads = vi.hoisted(() => ({ floats: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { expenseClaim } }));
vi.mock('@/src/lib/repositories/expenseClaims', () => ({ ownAdvanceReads: ownReads }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));

import { expenseClaimsAwaitingKey, useExpenseClaims, useExpenseClaimPages, useExpenseClaimMutations, useExpenseClaimsAwaitingDecision, useOwnExpenseAdvances, useExpenseAdvanceAgingTotals, EXPENSE_QUERY_ROOTS } from './useExpenseClaims';

const wrap = (client: QueryClient) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
const fresh = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => {
  for (const fn of Object.values(expenseClaim)) fn.mockReset();
  expenseClaim.list.mockResolvedValue({ rows: [{ id: 'c1', status: 'Submitted' }], truncated: false });
  expenseClaim.page.mockResolvedValue({ rows: [{ id: 'c1', status: 'Submitted' }], truncated: false });
  expenseClaim.routes.mockResolvedValue([{ claimId: 'c1', route: 'flat', reason: 'no_project', approvers: [] }]);
  expenseClaim.transition.mockResolvedValue(undefined);
});

describe('AC-PAGE-024 useExpenseClaimPages', () => {
  it('AC-PAGE-024 reads the numbered page asked for and carries the server total', async () => {
    expenseClaim.page.mockResolvedValue({ rows: [{ id: 'c3' }], truncated: false });
    expenseClaim.count.mockResolvedValue(103);
    const { result, rerender } = renderHook(({ page }) => useExpenseClaimPages({ status: 'Approved' }, page), { wrapper: wrap(fresh()), initialProps: { page: 1 } });
    await waitFor(() => expect(result.current.total).toBe(103));
    expect(expenseClaim.page).toHaveBeenLastCalledWith({ status: 'Approved' }, 1);
    expect(expenseClaim.count).toHaveBeenCalledWith({ status: 'Approved' });
    rerender({ page: 3 });
    await waitFor(() => expect(expenseClaim.page).toHaveBeenLastCalledWith({ status: 'Approved' }, 3));
    expect(expenseClaim.count).toHaveBeenCalledTimes(1);
  });

  it('AC-PAGE-024 a failed count leaves the total unknown instead of claiming the loaded rows are all', async () => {
    expenseClaim.count.mockRejectedValue(new Error('timeout'));
    const { result } = renderHook(() => useExpenseClaimPages(), { wrapper: wrap(fresh()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    await waitFor(() => expect(expenseClaim.count).toHaveBeenCalled());
    expect(result.current.total).toBeUndefined();
  });
});

describe('AC-EXP-053 useExpenseClaims', () => {
  it('AC-EXP-053 the list is keyed by org and filters', async () => {
    const client = fresh();
    const { result } = renderHook(() => useExpenseClaims({ kind: 'claim' }), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(expenseClaim.list).toHaveBeenCalledWith({ kind: 'claim' });
    expect(client.getQueryData(['expense-claims', 'org-1', { kind: 'claim' }])).toBeTruthy();
  });

  it('every: reads all claims of the filter, not only the newest 200, under its own key', async () => {
    expenseClaim.listEvery.mockResolvedValue(Array.from({ length: 301 }, (_, k) => ({ id: `c${k}` })));
    const client = fresh();
    const { result } = renderHook(() => useExpenseClaims({ claimantId: 'u1' }, { every: true }), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(expenseClaim.listEvery).toHaveBeenCalledWith({ claimantId: 'u1' });
    expect(expenseClaim.list).not.toHaveBeenCalled();
    expect(result.current.data?.rows).toHaveLength(301);
    expect(result.current.data?.truncated).toBe(false);
    expect(client.getQueryData(['expense-claims', 'org-1', { claimantId: 'u1' }, 'every'])).toBeTruthy();
  });

  it('PERF-3182 awaiting reads nothing while it is switched off (a role that cannot decide claims)', async () => {
    const { result } = renderHook(() => useExpenseClaimsAwaitingDecision(false), { wrapper: wrap(fresh()) });
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.fetchStatus).toBe('idle');
    expect(expenseClaim.list).not.toHaveBeenCalled();
    expect(expenseClaim.routes).not.toHaveBeenCalled();
  });

  it('AC-EXP-053 awaiting = Submitted rows plus ONE routes call', async () => {
    const client = fresh();
    const { result } = renderHook(() => useExpenseClaimsAwaitingDecision(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(expenseClaim.list).toHaveBeenCalledWith({ status: 'Submitted' });
    expect(expenseClaim.routes).toHaveBeenCalledTimes(1);
    expect(expenseClaim.routes).toHaveBeenCalledWith(['c1']);
    expect(result.current.data?.[0].route?.route).toBe('flat');
    expect(client.getQueryData(expenseClaimsAwaitingKey('org-1'))).toBe(result.current.data);
  });

  it('REQ-21 with 201 submitted claims the oldest one is reached: a cut list is read again in full', async () => {
    expenseClaim.list.mockResolvedValue({ rows: Array.from({ length: 200 }, (_, k) => ({ id: `n${k}`, status: 'Submitted' })), truncated: true });
    expenseClaim.listEvery.mockResolvedValue([...Array.from({ length: 200 }, (_, k) => ({ id: `n${k}`, status: 'Submitted' })), { id: 'oldest', status: 'Submitted' }]);
    const { result } = renderHook(() => useExpenseClaimsAwaitingDecision(), { wrapper: wrap(fresh()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(expenseClaim.listEvery).toHaveBeenCalledWith({ status: 'Submitted' });
    expect(result.current.data).toHaveLength(201);
    expect(result.current.data?.some((a) => a.claim.id === 'oldest')).toBe(true);
    // still ONE routes call for the whole list, never one per row
    expect(expenseClaim.routes).toHaveBeenCalledTimes(1);
  });

  it('a list that is not cut is not read twice', async () => {
    const { result } = renderHook(() => useExpenseClaimsAwaitingDecision(), { wrapper: wrap(fresh()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(expenseClaim.listEvery).not.toHaveBeenCalled();
  });

  it('AC-EXP-053 a failed routes read leaves rows unrouted (the server still enforces)', async () => {
    expenseClaim.routes.mockRejectedValue(new Error('boom'));
    const client = fresh();
    const { result } = renderHook(() => useExpenseClaimsAwaitingDecision(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.[0].route).toBeNull();
  });

  it('AC-EXP-053 a write invalidates every expense read', async () => {
    const client = fresh();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useExpenseClaimMutations(), { wrapper: wrap(client) });
    await act(async () => { await result.current.transition.mutateAsync({ id: 'c1', to: 'Submitted' }); });
    expect(expenseClaim.transition).toHaveBeenCalledWith('c1', 'Submitted', { notes: null, paymentReference: null });
    const keys = spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    for (const root of EXPENSE_QUERY_ROOTS) expect(keys).toContain(JSON.stringify([root]));
  });
});

describe('AC-EXP-062 advance aging reads', () => {
  it('AC-EXP-062 the own-advance read asks the server for the signed-in claimant only', async () => {
    expenseClaim.aging.mockResolvedValue({ rows: [], truncated: false });
    const client = fresh();
    const { result } = renderHook(() => useOwnExpenseAdvances(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(expenseClaim.aging).toHaveBeenCalledWith({ claimantId: 'u1' });
  });
  it('with floats the own-advance read adds each advance\'s own float (null = off-float, absent = unknown), as one query', async () => {
    const row = (advanceId: string) => ({ advanceId, claimNumber: advanceId, currency: 'IDR', outstanding: 1 });
    expenseClaim.aging.mockResolvedValue({ rows: [row('a1'), row('a2'), row('a3')], truncated: false });
    ownReads.floats.mockResolvedValue(new Map<string, string | null>([['a1', 'f1'], ['a2', null]]));
    const client = fresh();
    const { result } = renderHook(() => useOwnExpenseAdvances({ withFloat: true }), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(ownReads.floats).toHaveBeenCalledWith('u1', ['a1', 'a2', 'a3']);
    expect(result.current.data?.rows.map((r) => [r.advanceId, (r as { floatId?: string | null }).floatId])).toEqual([['a1', 'f1'], ['a2', null], ['a3', undefined]]);
    expect(client.getQueryCache().getAll().map((q) => q.queryKey[0])).toEqual(['expense-advance-aging']);
  });
  it('a failed float read fails the whole own-advance read, so the form cannot save past it', async () => {
    expenseClaim.aging.mockResolvedValue({ rows: [{ advanceId: 'a1' }], truncated: false });
    ownReads.floats.mockRejectedValue(new Error('down'));
    const { result } = renderHook(() => useOwnExpenseAdvances({ withFloat: true }), { wrapper: wrap(fresh()) });
    await waitFor(() => expect(result.current.isError).toBe(true));
  });
  it('without floats the own-advance read never asks for them', async () => {
    ownReads.floats.mockClear();
    expenseClaim.aging.mockResolvedValue({ rows: [{ advanceId: 'a1' }], truncated: false });
    const { result } = renderHook(() => useOwnExpenseAdvances(), { wrapper: wrap(fresh()) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(ownReads.floats).not.toHaveBeenCalled();
  });
  it('AC-EXP-062 the bucket totals come from the aggregate read, keyed under the aging root', async () => {
    expenseClaim.agingTotals.mockResolvedValue({ IDR: { '0-30': 5, '31-60': 0, '61-90': 0, '90+': 0 } });
    const client = fresh();
    const { result } = renderHook(() => useExpenseAdvanceAgingTotals(), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.IDR['0-30']).toBe(5);
    expect(client.getQueryData(['expense-advance-aging', 'org-1', 'totals'])).toBe(result.current.data);
  });
});

describe('E13 ENG-8 done at the claim submit', () => {
  beforeEach(async () => {
    resetJobTap();
    const { trackJobStarted } = await import('@/src/lib/analytics');
    trackJobStarted('ENG-8');
  });

  it('E13-REQ-02 a submit that saves sends one ENG-8 done', async () => {
    const { result } = renderHook(() => useExpenseClaimMutations(), { wrapper: wrap(fresh()) });
    await act(async () => { await result.current.transition.mutateAsync({ id: 'c1', to: 'Submitted' }); });
    expect(jobTap()).toEqual(['started:ENG-8', 'done:ENG-8']);
  });

  it('E13-REQ-03 a submit that fails sends no done', async () => {
    expenseClaim.transition.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useExpenseClaimMutations(), { wrapper: wrap(fresh()) });
    await act(async () => { await result.current.transition.mutateAsync({ id: 'c1', to: 'Submitted' }).catch(() => undefined); });
    expect(jobTap()).toEqual(['started:ENG-8']);
  });

  it('another transition sends no ENG-8 done', async () => {
    const { result } = renderHook(() => useExpenseClaimMutations(), { wrapper: wrap(fresh()) });
    await act(async () => { await result.current.transition.mutateAsync({ id: 'c1', to: 'Approved' }); });
    expect(jobTap()).toEqual(['started:ENG-8']);
  });
});

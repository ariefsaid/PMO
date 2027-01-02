import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ repo: { state: vi.fn(), effect: vi.fn(), doubleCheck: vi.fn(), apply: vi.fn() } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1', role: 'Finance' } }) }));
vi.mock('@/src/lib/repositories/labourInProjectCost', () => ({ labourInProjectCostRepository: h.repo }));

import { countLabourAddress, countLabourMoneyOffAddress, readCountLabourView, useApplyLabourCount, useLabourCountReview, useLabourCountState } from './useLabourInProjectCost';

const change = { mode: 'on', from: '2026-10-01', moneyOff: false } as const;
const setup = <T,>(hook: () => T) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(hook, { wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> }).result;
};

beforeEach(() => {
  Object.values(h.repo).forEach((f) => f.mockReset());
  h.repo.state.mockResolvedValue({ state: 'off', from: null, changedAt: null, changedBy: null });
  h.repo.effect.mockResolvedValue({ currency: 'IDR', fingerprint: 'f1', projects: [] });
  h.repo.doubleCheck.mockResolvedValue({ count: 0, total: '0.00', rows: [] });
  h.repo.apply.mockResolvedValue(undefined);
});

describe('the address of the effect page', () => {
  it('reads back what it wrote and keeps the other parameters', () => {
    const address = countLabourAddress({ kind: 'change', from: '2026-10-01' }, new URLSearchParams('tab=settings'));
    expect(address).toBe('/administration/labour-cost?tab=settings&count=change&count-from=2026-10-01');
    expect(readCountLabourView(new URLSearchParams(address.split('?')[1]))).toEqual({ kind: 'change', from: '2026-10-01', moneyOff: false });
  });
  it('closes the page without its own parameters, the page numbers of its tables included', () => {
    expect(countLabourAddress(null, new URLSearchParams('tab=settings&count=stop&count-projects=2'))).toBe('/administration/labour-cost?tab=settings');
    expect(countLabourAddress(null, new URLSearchParams('count=stop'))).toBe('/administration/labour-cost');
    expect(readCountLabourView(new URLSearchParams('tab=settings'))).toBeNull();
  });
  it('gives the address for turning cost in money off', () => {
    const address = countLabourMoneyOffAddress(new URLSearchParams('tab=settings'));
    expect(readCountLabourView(new URLSearchParams(address.split('?')[1]))).toEqual({ kind: 'stop', from: '', moneyOff: true });
  });
  it('reads a date that does not exist as no date', () => {
    expect(readCountLabourView(new URLSearchParams('count=change&count-from=2026-02-31'))?.from).toBe('');
  });
});

describe('the figures', () => {
  it('reads the effect and the records to check together', async () => {
    const result = setup(() => useLabourCountReview(change, true));
    await waitFor(() => expect(result.current.data).toEqual({ currency: 'IDR', fingerprint: 'f1', projects: [], records: { count: 0, total: '0.00', rows: [] } }));
  });
  it('does not read records to check when somebody stops counting', async () => {
    const result = setup(() => useLabourCountReview({ ...change, mode: 'off' }, true));
    await waitFor(() => expect(result.current.data?.records).toBeNull());
    expect(h.repo.doubleCheck).not.toHaveBeenCalled();
  });
});

describe('the save', () => {
  it('refreshes every cached read that shows project cost, and waits for the setting only', async () => {
    const reads: string[] = [];
    const never = () => new Promise<never>(() => {});
    const result = setup(() => {
      for (const root of ['project-finances', 'project-budget-positions', 'work-order-plan-vs-actual', 'approvals', 'companies']) {
        // eslint-disable-next-line react-hooks/rules-of-hooks -- a fixed list
        useQuery({ queryKey: [root, 'org1'], staleTime: Infinity, queryFn: () => { reads.push(root); return reads.filter((r) => r === root).length === 1 ? Promise.resolve(1) : never(); } });
      }
      return { state: useLabourCountState(), save: useApplyLabourCount() };
    });
    await waitFor(() => expect(reads).toHaveLength(5));
    await waitFor(() => expect(result.current.state.isSuccess).toBe(true));
    h.repo.state.mockResolvedValue({ state: 'counted', from: '2026-10-01', changedAt: null, changedBy: null });
    await act(() => result.current.save.mutateAsync({ ...change, fingerprint: 'f1' }));
    expect(reads.slice(5).sort()).toEqual(['approvals', 'project-budget-positions', 'project-finances', 'work-order-plan-vs-actual']);
    await waitFor(() => expect(result.current.state.data?.state).toBe('counted'));
  });

  it('after a lost reply it first looks whether the save arrived, and does not save twice', async () => {
    const result = setup(() => useApplyLabourCount());
    h.repo.state.mockResolvedValue({ state: 'counted', from: '2026-10-01', changedAt: null, changedBy: null });
    await act(() => result.current.mutateAsync({ ...change, fingerprint: 'f1', afterLostReply: true }));
    expect(h.repo.apply).not.toHaveBeenCalled();

    h.repo.state.mockResolvedValue({ state: 'off', from: null, changedAt: null, changedBy: null });
    await act(() => result.current.mutateAsync({ ...change, fingerprint: 'f1', afterLostReply: true }));
    expect(h.repo.apply).toHaveBeenCalledWith({ ...change, fingerprint: 'f1' });
  });

  it('reads the state again when the database says that counting is not possible', async () => {
    const result = setup(() => ({ state: useLabourCountState(), save: useApplyLabourCount() }));
    await waitFor(() => expect(result.current.state.data?.state).toBe('off'));
    h.repo.state.mockResolvedValue({ state: 'ledger', from: null, changedAt: null, changedBy: null });
    h.repo.apply.mockRejectedValue({ code: '23514', message: 'LCM_COUNT_BLOCKED: no', details: '{"reason":"ledger"}' });
    await act(async () => { await result.current.save.mutateAsync({ ...change, fingerprint: 'f1' }).catch(() => undefined); });
    await waitFor(() => expect(result.current.state.data?.state).toBe('ledger'));
  });
});

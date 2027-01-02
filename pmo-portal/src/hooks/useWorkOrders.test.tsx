import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

/**
 * useWorkOrders (#566). Two things are worth pinning at this layer:
 *
 *   1. EVERY write refreshes BOTH reads. The list and the drawdown are one view of one fact and sit
 *      on the same screen; a write that refreshes only the list leaves a stale committed total
 *      beside a fresh row — a wrong number on screen, which is the failure mode this whole feature
 *      is a control against.
 *   2. The acknowledgement is OMITTED, not defaulted, when the caller has none to make. The RPC
 *      refuses an acknowledgement attached to a non-issue transition and refuses one when nothing
 *      is over the ceiling (DD-WO-10), so passing `{ overCommitAck: false }` unconditionally would
 *      turn every cancel into a P0001.
 */
const { workOrder } = vi.hoisted(() => ({
  workOrder: {
    list: vi.fn(),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    setValue: vi.fn(),
    setTypeShortName: vi.fn(),
    transition: vi.fn(),
    cancel: vi.fn(),
    reopen: vi.fn(),
    drawdown: vi.fn(),
  },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { workOrder } }));
const actor = vi.hoisted(() => ({ id: 'u1', role: 'Finance', manager_id: 'manager-1' }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: actor.id, org_id: 'org-1', role: actor.role, manager_id: actor.manager_id }, role: actor.role }),
}));

import { useProjectWorkOrders, useProjectDrawdown, useWorkOrderMutations } from './useWorkOrders';
import { useWorkOrder } from './useWorkOrderRecord';

const wrap = (client: QueryClient) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
const freshClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => {
  actor.id = 'u1';
  actor.role = 'Finance';
  actor.manager_id = 'manager-1';
  workOrder.list.mockReset();
  workOrder.list.mockResolvedValue([{ id: 'wo-1' }]);
  workOrder.drawdown.mockResolvedValue({
    committed: 1,
    draft: 0,
    ceiling: 10,
    currency: 'USD',
    basis: 'net',
  });
  workOrder.create.mockResolvedValue({ id: 'wo-2' });
  workOrder.update.mockResolvedValue(undefined);
  workOrder.setValue.mockResolvedValue(undefined);
  workOrder.setTypeShortName.mockReset().mockResolvedValue(undefined);
  workOrder.transition.mockResolvedValue(undefined);
  workOrder.cancel.mockResolvedValue(undefined);
  workOrder.reopen.mockResolvedValue(undefined);
});

describe('reads', () => {
  it('lists a project’s work orders, org-scoped by the query key', async () => {
    const client = freshClient();
    const { result } = renderHook(() => useProjectWorkOrders('p1'), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(workOrder.list).toHaveBeenCalledWith('p1');
    expect(client.getQueryData(['work-orders', 'org-1', 'p1', 'u1', 'Finance', 'manager-1'])).toEqual([{ id: 'wo-1' }]);
  });

  it('refreshes the actor-specific decision when the role changes', async () => {
    const client = freshClient();
    workOrder.list.mockResolvedValueOnce([{ id: 'wo-1', issue_eligibility: 'allowed' }])
      .mockResolvedValueOnce([{ id: 'wo-1', issue_eligibility: 'self' }]);
    const { result, rerender } = renderHook(() => useProjectWorkOrders('p1'), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.data?.[0]?.issue_eligibility).toBe('allowed'));
    actor.role = 'Project Manager';
    rerender();
    await waitFor(() => expect(result.current.data?.[0]?.issue_eligibility).toBe('self'));
    expect(workOrder.list).toHaveBeenCalledTimes(2);
  });

  it('does not reuse another actor’s issue decision', async () => {
    const client = freshClient();
    workOrder.list.mockResolvedValueOnce([{ id: 'wo-1', issue_eligibility: 'allowed' }])
      .mockResolvedValueOnce([{ id: 'wo-1', issue_eligibility: 'self' }]);
    const { result, rerender } = renderHook(() => useProjectWorkOrders('p1'), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.data?.[0]?.issue_eligibility).toBe('allowed'));
    actor.id = 'u2';
    rerender();
    await waitFor(() => expect(result.current.data?.[0]?.issue_eligibility).toBe('self'));
  });

  it('refreshes the issue decision when the actor manager changes', async () => {
    const client = freshClient();
    workOrder.list.mockResolvedValueOnce([{ id: 'wo-1', issue_eligibility: 'allowed' }])
      .mockResolvedValueOnce([{ id: 'wo-1', issue_eligibility: 'reviewer_required' }]);
    const { result, rerender } = renderHook(() => useProjectWorkOrders('p1'), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.data?.[0]?.issue_eligibility).toBe('allowed'));
    actor.manager_id = 'manager-2';
    rerender();
    await waitFor(() => expect(result.current.data?.[0]?.issue_eligibility).toBe('reviewer_required'));
  });

  it('reads the drawdown under its own org-scoped key', async () => {
    const client = freshClient();
    const { result } = renderHook(() => useProjectDrawdown('p1'), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(workOrder.drawdown).toHaveBeenCalledWith('p1');
    expect(client.getQueryData(['project-drawdown', 'org-1', 'p1'])).toMatchObject({ basis: 'net' });
  });
});

describe('every write refreshes the list AND the drawdown', () => {
  const cases: Array<[string, (m: ReturnType<typeof useWorkOrderMutations>) => Promise<unknown>]> = [
    ['create', (m) => m.create.mutateAsync({ input: { title: 'x' } as never })],
    ['update', (m) => m.update.mutateAsync({ id: 'wo-1', patch: { title: 'x' } as never })],
    [
      'setValue',
      (m) => m.setValue.mutateAsync({ id: 'wo-1', value: 1, taxTreatment: 'exclusive', taxAmount: 0 }),
    ],
    ['transition', (m) => m.transition.mutateAsync({ id: 'wo-1', to: 'Cancelled' })],
    ['reopen', (m) => m.reopen.mutateAsync({ id: 'wo-1', reason: 'Closed prematurely' })],
  ];

  for (const [name, run] of cases) {
    it(`${name} invalidates both reads`, async () => {
      const client = freshClient();
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      const { result } = renderHook(() => useWorkOrderMutations('p1'), { wrapper: wrap(client) });
      await act(async () => {
        await run(result.current);
      });
      const keys = invalidate.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
      expect(keys).toContain(JSON.stringify(['work-orders', 'org-1', 'p1']));
      expect(keys).toContain(JSON.stringify(['project-drawdown', 'org-1', 'p1']));
    });
  }
});

describe('the over-commit acknowledgement is omitted, never defaulted', () => {
  it('sends NO options object when the caller made no acknowledgement', async () => {
    const client = freshClient();
    const { result } = renderHook(() => useWorkOrderMutations('p1'), { wrapper: wrap(client) });
    await act(async () => {
      await result.current.transition.mutateAsync({ id: 'wo-1', to: 'Cancelled' });
    });
    expect(workOrder.transition).toHaveBeenCalledWith('wo-1', 'Cancelled', undefined);
  });

  it('passes the acknowledgement through when there IS one', async () => {
    const client = freshClient();
    const { result } = renderHook(() => useWorkOrderMutations('p1'), { wrapper: wrap(client) });
    await act(async () => {
      await result.current.transition.mutateAsync({
        id: 'wo-1',
        to: 'Issued',
        overCommitAck: true,
      });
    });
    expect(workOrder.transition).toHaveBeenCalledWith('wo-1', 'Issued', { overCommitAck: true });
  });
});

describe('#3952 the short name and the type after issue', () => {
  it('sends the changed value only and refreshes the record, the lists and the history', async () => {
    const client = freshClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useWorkOrderMutations('p1'), { wrapper: wrap(client) });
    await act(async () => { await result.current.setNameType.mutateAsync({ id: 'wo-1', shortName: 'Jetty' }); });
    expect(workOrder.setTypeShortName.mock.calls).toEqual([['wo-1', { shortName: 'Jetty' }]]);
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toEqual(expect.arrayContaining([['work-order', 'org-1'], ['work-orders', 'org-1'], ['record-history', 'org-1']]));
  });

  it('is done only when the open record shows the saved values', async () => {
    const client = freshClient();
    workOrder.get.mockReset().mockResolvedValueOnce({ id: 'wo-1', short_name: null }).mockResolvedValue({ id: 'wo-1', short_name: 'Jetty' });
    const { result } = renderHook(() => ({ record: useWorkOrder('wo-1'), write: useWorkOrderMutations('p1') }), { wrapper: wrap(client) });
    await waitFor(() => expect(result.current.record.data).toBeTruthy());
    await act(async () => { await result.current.write.setNameType.mutateAsync({ id: 'wo-1', shortName: 'Jetty' }); });
    expect(client.getQueryData(['work-order', 'org-1', 'wo-1'])).toMatchObject({ short_name: 'Jetty' });
  });

  it('fails at once without a connection instead of waiting for one', async () => {
    const client = freshClient();
    onlineManager.setOnline(false);
    try {
      workOrder.setTypeShortName.mockRejectedValue(new TypeError('Failed to fetch'));
      const { result } = renderHook(() => useWorkOrderMutations('p1'), { wrapper: wrap(client) });
      await act(async () => { await expect(result.current.setNameType.mutateAsync({ id: 'wo-1', shortName: 'Jetty' })).rejects.toThrow('Failed to fetch'); });
    } finally { onlineManager.setOnline(true); }
  });
});

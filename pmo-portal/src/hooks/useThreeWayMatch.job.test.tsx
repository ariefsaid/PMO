import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ approveException: vi.fn(), done: vi.fn() }));
vi.mock('@/src/lib/repositories/threeWayMatch', () => ({ threeWayMatchRepository: { approveException: h.approveException } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user', org_id: 'org' } }) }));
vi.mock('@/src/lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/lib/analytics')>()),
  trackJobDone: h.done,
}));
vi.unmock('@/src/hooks/useThreeWayMatch'); // test/setup.ts stubs it for the procurement page suites
import { useApproveBillMatchException } from './useThreeWayMatch';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>{children}</QueryClientProvider>
);

describe('E13 CF-AP-3 done on the bill match exception', () => {
  beforeEach(() => { h.approveException.mockReset(); h.done.mockReset(); });

  it('a saved exception approval sends one CF-AP-3 done', async () => {
    h.approveException.mockResolvedValueOnce({ status: 'approved' });
    const { result } = renderHook(() => useApproveBillMatchException(), { wrapper });
    await act(async () => { await result.current.mutateAsync({ invoiceId: 'i1', reason: 'ok' }); });
    expect(h.done.mock.calls).toEqual([['CF-AP-3'], ['CF-FIN-4']]);
  });

  it('E13-REQ-03 a refused approval sends no done', async () => {
    h.approveException.mockRejectedValueOnce(new Error('refused'));
    const { result } = renderHook(() => useApproveBillMatchException(), { wrapper });
    await act(async () => { await result.current.mutateAsync({ invoiceId: 'i1', reason: 'ok' }).catch(() => {}); });
    expect(h.done).not.toHaveBeenCalled();
  });
});

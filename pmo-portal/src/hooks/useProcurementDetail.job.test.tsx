import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ transition: vi.fn(), done: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { procurement: { transition: h.transition } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user', org_id: 'org', role: 'Finance' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useOptionalRealRole: () => 'Finance' }));
vi.mock('@/src/hooks/useStartRecordFolder', () => ({ useStartRecordFolder: () => vi.fn() }));
vi.mock('@/src/lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/lib/analytics')>()),
  trackJobDone: h.done,
}));
import { useProcurementBulkTransition, useProcurementMutations } from './useProcurementDetail';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

describe('E13 PM-2 done on the purchase decision hooks', () => {
  beforeEach(() => { h.transition.mockReset(); h.done.mockReset(); });

  it.each(['Approved', 'Rejected'] as const)('a saved transition to %s sends PM-2 done (detail hook)', async (to) => {
    h.transition.mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useProcurementMutations('p'), { wrapper });
    await act(async () => { await result.current.transition.mutateAsync({ to }); });
    expect(h.done).toHaveBeenCalledWith('PM-2');
  });

  it.each(['Approved', 'Rejected'] as const)('a saved transition to %s sends PM-2 done (bulk hook)', async (to) => {
    h.transition.mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useProcurementBulkTransition(), { wrapper });
    await act(async () => { await result.current.mutateAsync({ id: 'p', to }); });
    expect(h.done).toHaveBeenCalledWith('PM-2');
  });

  it('another status, or a refused decision, sends nothing', async () => {
    h.transition.mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useProcurementMutations('p'), { wrapper });
    await act(async () => { await result.current.transition.mutateAsync({ to: 'Cancelled' }); });
    h.transition.mockRejectedValueOnce(new Error('refused'));
    await act(async () => { await result.current.transition.mutateAsync({ to: 'Approved' }).catch(() => {}); });
    expect(h.done).not.toHaveBeenCalled();
  });
});

describe('E13 PUR-3 and PM-3 done on the purchase transition', () => {
  beforeEach(() => { h.transition.mockReset(); h.done.mockReset(); });
  const sent = () => h.done.mock.calls.map((c) => c[0]);

  it('a saved transition to Ordered sends PUR-3 done', async () => {
    h.transition.mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useProcurementMutations('p'), { wrapper });
    await act(async () => { await result.current.transition.mutateAsync({ to: 'Ordered' }); });
    expect(sent()).toEqual(['PUR-3']);
  });

  it('a saved rejection sends PM-2, CF-AP-6 and PM-3 done', async () => {
    h.transition.mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useProcurementMutations('p'), { wrapper });
    await act(async () => { await result.current.transition.mutateAsync({ to: 'Rejected' }); });
    expect(sent()).toEqual(['PM-2', 'CF-AP-6', 'PM-3']);
  });

  it('E13-REQ-03 a rejected save to Ordered sends no done', async () => {
    h.transition.mockRejectedValueOnce(new Error('refused'));
    const { result } = renderHook(() => useProcurementMutations('p'), { wrapper });
    await act(async () => { await result.current.transition.mutateAsync({ to: 'Ordered' }).catch(() => {}); });
    expect(h.done).not.toHaveBeenCalled();
  });
});

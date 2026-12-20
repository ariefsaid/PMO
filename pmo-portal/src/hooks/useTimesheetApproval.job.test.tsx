import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ approve: vi.fn(), reject: vi.fn(), done: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: 'Project Manager' }) }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: { timesheet: { approve: h.approve, reject: h.reject, pushApproved: vi.fn().mockResolvedValue(undefined) } },
}));
vi.mock('@/src/lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/lib/analytics')>()),
  trackJobDone: h.done,
}));
import { useTimesheetMutations } from './useTimesheetApproval';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

describe('E13 PM-2 done on the timesheet decision hooks', () => {
  beforeEach(() => { h.approve.mockReset(); h.reject.mockReset(); h.done.mockReset(); });

  it('a saved approval sends PM-2 done, batch included', async () => {
    h.approve.mockResolvedValue(undefined);
    const { result } = renderHook(() => useTimesheetMutations(), { wrapper });
    await act(async () => { await result.current.approve.mutateAsync({ id: 'a', batch: true }); });
    expect(h.done).toHaveBeenCalledWith('PM-2');
  });

  it('a saved rejection sends PM-2 done', async () => {
    h.reject.mockResolvedValue(undefined);
    const { result } = renderHook(() => useTimesheetMutations(), { wrapper });
    await act(async () => { await result.current.reject.mutateAsync({ id: 'a', notes: 'why' }); });
    expect(h.done).toHaveBeenCalledWith('PM-2');
  });

  it('a failed approval or rejection sends no done', async () => {
    h.approve.mockRejectedValue(new Error('refused'));
    h.reject.mockRejectedValue(new Error('refused'));
    const { result } = renderHook(() => useTimesheetMutations(), { wrapper });
    await act(async () => { await result.current.approve.mutateAsync({ id: 'a' }).catch(() => {}); });
    await act(async () => { await result.current.reject.mutateAsync({ id: 'a' }).catch(() => {}); });
    expect(h.done).not.toHaveBeenCalled();
  });
});

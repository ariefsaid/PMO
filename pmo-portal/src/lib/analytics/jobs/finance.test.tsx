// @vitest-environment jsdom
import React from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ createPayment: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { revenue: { createPayment: h.createPayment } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user', org_id: 'org', role: 'Finance' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useOptionalRealRole: () => 'Finance' }));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ routeDomainWrite: vi.fn(() => 'pmo') }));
import { analyticsClient } from '../client';
import { __resetJobsForTests, trackJobStarted } from './index';
import { useRevenueMutations } from '@/src/hooks/useRevenue';

const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
const payment = { customerId: 'private-customer', paidAmount: 123, receivedAmount: 123, date: '2026-10-31' };

beforeEach(() => { __resetJobsForTests(); h.createPayment.mockReset(); });
afterEach(() => vi.restoreAllMocks());

describe('AR-4 payment outcome', () => {
  it.each([true, false])('emits a private done only after a successful save: %s', async (succeeds) => {
    const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
    if (succeeds) h.createPayment.mockResolvedValueOnce(undefined);
    else h.createPayment.mockRejectedValueOnce(new Error('refused'));
    const { result } = renderHook(() => useRevenueMutations(), { wrapper });
    trackJobStarted('AR-4');
    await act(async () => { await result.current.createPayment.mutateAsync(payment).catch(() => {}); });
    const events = capture.mock.calls.filter(([name]) => name === 'user_job_started' || name === 'user_job_done');
    expect(events[0]).toEqual(['user_job_started', { job_id: 'AR-4' }]);
    if (succeeds) {
      expect(events).toHaveLength(2);
      expect(events[1]).toEqual(['user_job_done', { job_id: 'AR-4', duration_ms: expect.any(Number) }]);
    } else expect(events).toHaveLength(1);
  });
});

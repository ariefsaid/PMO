import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';

vi.mock('@/src/lib/repositories/phoneCheckIn', () => ({
  phoneCheckInRepository: { checkIn: vi.fn(async () => ({ status: 'recorded' })), decide: vi.fn(async () => undefined) },
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1' } }) }));
import { ATTENDANCE_QUERY_ROOTS } from './useCrews';
import { ATTENDANCE_RATE_KEY } from './useAttendanceRate';
import { useDecideCheckIn, usePhoneCheckIn } from './usePhoneCheckIn';

const VIEWS = [...ATTENDANCE_QUERY_ROOTS, ATTENDANCE_RATE_KEY];

/** Every open view that shows attendance reads again, because a check-in (or its approval) writes an attendance day. */
describe('a phone check-in refreshes the open attendance views', () => {
  it.each([
    ['a check-in', () => { const m = usePhoneCheckIn(); return () => m.mutateAsync({ workOrderId: 'w1' } as never); }],
    ['a decision on a check-in', () => { const m = useDecideCheckIn(); return () => m.mutateAsync({ id: 'r1', approve: true, reason: null }); }],
  ] as Array<[string, () => () => Promise<unknown>]>)('%s', async (_name, useSave) => {
    const reads = Object.fromEntries(VIEWS.map((root) => [root, vi.fn(async () => [])]));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => {
      // eslint-disable-next-line react-hooks/rules-of-hooks -- the list is fixed for the life of the test
      for (const root of VIEWS) useQuery({ queryKey: [root, 'org1'], queryFn: reads[root] });
      return useSave();
    }, { wrapper });
    await waitFor(() => { for (const root of VIEWS) expect(reads[root]).toHaveBeenCalledTimes(1); });
    await act(async () => { await result.current(); });
    await waitFor(() => expect(Object.fromEntries(VIEWS.map((root) => [root, reads[root].mock.calls.length])))
      .toEqual(Object.fromEntries(VIEWS.map((root) => [root, 2]))));
  });
});

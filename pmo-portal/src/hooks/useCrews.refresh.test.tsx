import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/src/lib/repositories/crews', () => ({
  attendanceRepository: { generateWeek: vi.fn(async () => ({})) }, crewRepository: {},
}));
import { useAttendanceMutations } from './useCrews';

describe('attendance saves', () => {
  it('a week sent for several people refreshes the reads once, and a save does not wait for it', async () => {
    const qc = new QueryClient();
    const inv = vi.spyOn(qc, 'invalidateQueries').mockImplementation(() => new Promise(() => {}));
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useAttendanceMutations(), { wrapper });
    await act(async () => {
      await result.current.batch(() => Promise.all(['a', 'b', 'c'].map((workerId) => result.current.generateWeek.mutateAsync({ workerId, weekStart: '2026-11-16' }))));
    });
    const perRefresh = inv.mock.calls.length;
    await act(async () => { await result.current.generateWeek.mutateAsync({ workerId: 'a', weekStart: '2026-11-16' }); });
    expect(inv.mock.calls.length - perRefresh).toBe(perRefresh); // one save outside a batch refreshes the same reads once, as a whole batch does
  });
});

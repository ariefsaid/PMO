import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const repo = vi.hoisted(() => ({ getDay: vi.fn(), saveFitness: vi.fn(async () => undefined), answerChecklist: vi.fn(async () => undefined) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { safetyDay: repo } }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org1' }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1' } }) }));
import { useSafetyDay, useSafetyMutations } from './useSafetyDays';

const refreshed: string[] = [];
const setup = () => {
  refreshed.length = 0;
  const qc = new QueryClient();
  const inv = vi.spyOn(qc, 'invalidateQueries').mockImplementation(async () => { refreshed.push('rows'); });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { inv, ...renderHook(() => useSafetyMutations(), { wrapper }) };
};

describe('safety saves and their refresh', () => {
  it('a single save resolves after the new rows arrive, because the next edit compares against them', async () => {
    const { result, inv } = setup();
    await act(async () => { await result.current.saveFitness.mutateAsync({ dayId: 'd', workerId: 'w', result: 'fit' }); });
    expect(inv).toHaveBeenCalledTimes(1);
    expect(refreshed).toEqual(['rows']);
  });
  it('a batch of saves refreshes once', async () => {
    const { result, inv } = setup();
    await act(async () => {
      await result.current.batch(() => Promise.all([1, 2, 3].map((i) => result.current.answerChecklist.mutateAsync({ id: `c${i}`, answer: 'yes', note: null }))));
    });
    expect(inv).toHaveBeenCalledTimes(1);
  });
});

describe('the first entry of a day that has just started (#3858)', () => {
  it('reads the day again when its first read began before the entry was saved', async () => {
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    repo.saveFitness.mockClear();
    let answerFirstRead = (_: unknown) => {};
    repo.getDay
      .mockImplementationOnce(() => new Promise((resolve) => { answerFirstRead = resolve; }))
      .mockImplementation(async () => ({ fitness: ['saved'] }));
    const { result } = renderHook(() => ({ day: useSafetyDay('d'), m: useSafetyMutations() }), { wrapper });
    await waitFor(() => expect(repo.getDay).toHaveBeenCalledTimes(1));
    const saving = act(async () => { await result.current.m.saveFitness.mutateAsync({ dayId: 'd', workerId: 'w', result: 'fit' }); });
    // The save and its refresh go first; only then does the first read answer with what it saw before the save.
    await vi.waitFor(() => expect(repo.saveFitness).toHaveBeenCalled());
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    answerFirstRead({ fitness: [] });
    await saving;
    await waitFor(() => expect(result.current.day.data).toEqual({ fitness: ['saved'] }));
  });
});

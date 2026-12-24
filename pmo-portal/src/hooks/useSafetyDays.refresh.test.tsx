import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const repo = vi.hoisted(() => ({ saveFitness: vi.fn(async () => undefined), answerChecklist: vi.fn(async () => undefined) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { safetyDay: repo } }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org1' }));
import { useSafetyMutations } from './useSafetyDays';

const setup = () => {
  const qc = new QueryClient();
  const inv = vi.spyOn(qc, 'invalidateQueries').mockImplementation(() => new Promise(() => {}));
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { inv, ...renderHook(() => useSafetyMutations(), { wrapper }) };
};

describe('safety saves do not wait for the refresh', () => {
  it('a save resolves while the refresh of the open reads is still running', async () => {
    const { result, inv } = setup();
    await act(async () => { await result.current.saveFitness.mutateAsync({ dayId: 'd', workerId: 'w', result: 'fit' }); });
    expect(inv).toHaveBeenCalledTimes(1);
  });
  it('a batch of saves refreshes once', async () => {
    const { result, inv } = setup();
    await act(async () => {
      await result.current.batch(() => Promise.all([1, 2, 3].map((i) => result.current.answerChecklist.mutateAsync({ id: `c${i}`, answer: 'yes', note: null }))));
    });
    expect(inv).toHaveBeenCalledTimes(1);
  });
});

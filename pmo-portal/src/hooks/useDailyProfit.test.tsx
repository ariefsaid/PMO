import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SAMPLE_LEFT_OUT, SAMPLE_PROFIT_DAY, SAMPLE_PROFIT_PAGE, SAMPLE_PROFIT_PROJECTS, SAMPLE_PROFIT_SETUP } from '@/src/lib/dailyProfit/sampleAnswers';

const h = vi.hoisted(() => ({
  repo: { page: vi.fn(), projects: vi.fn(), day: vi.fn(), leftOut: vi.fn() },
  setup: { setup: vi.fn(), saveSettings: vi.fn(), saveGroup: vi.fn(), saveFuelPrice: vi.fn(), archiveFuelPrice: vi.fn() },
}));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'o1' }));
vi.mock('@/src/lib/repositories/dailyProfit', () => ({ dailyProfitRepository: h.repo }));
vi.mock('@/src/lib/repositories/dailyProfitSetup', () => ({ dailyProfitSetupRepository: h.setup }));
import { useDailyProfitDay, useDailyProfitPage, useDailyProfitProjects, useLeftOut } from './useDailyProfit';
import { useDailyProfitSetup, useDailyProfitSetupMutations, useInvalidateDailyProfit } from './useDailyProfitSetup';

const PERIOD = { from: '2026-10-01', to: '2026-10-31' };
const FILTER = { projectId: 'p-a', ...PERIOD };
const wrapper = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};
beforeEach(() => {
  vi.clearAllMocks();
  h.repo.page.mockResolvedValue(SAMPLE_PROFIT_PAGE);
  h.repo.projects.mockResolvedValue(SAMPLE_PROFIT_PROJECTS);
  h.repo.day.mockResolvedValue(SAMPLE_PROFIT_DAY);
  h.repo.leftOut.mockResolvedValue(SAMPLE_LEFT_OUT);
  h.setup.setup.mockResolvedValue(SAMPLE_PROFIT_SETUP);
  h.setup.saveGroup.mockResolvedValue(undefined);
});

describe('daily profit hooks', () => {
  it('read the page and the list, and nothing behind a closed panel', async () => {
    const { result } = renderHook(() => ({
      page: useDailyProfitPage(FILTER), list: useDailyProfitProjects(PERIOD), day: useDailyProfitDay('p-a', '2026-10-14', false),
      leftOut: useLeftOut(PERIOD.from, PERIOD.to, false),
    }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.page.data && result.current.list.data).toBeTruthy());
    expect(h.repo.page).toHaveBeenCalledWith(FILTER);
    for (const closed of [h.repo.day, h.repo.leftOut]) expect(closed).not.toHaveBeenCalled();
  });

  it('read a panel when it opens', async () => {
    const { result } = renderHook(() => ({ day: useDailyProfitDay('p-a', '2026-10-14', true), leftOut: useLeftOut(PERIOD.from, PERIOD.to, true) }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.day.data && result.current.leftOut.data).toBeTruthy());
    expect(h.repo.day).toHaveBeenCalledWith('p-a', '2026-10-14');
    expect(h.repo.leftOut).toHaveBeenCalledWith(PERIOD.from, PERIOD.to);
  });

  it('ask for no page before a project is chosen', () => {
    renderHook(() => useDailyProfitPage({ ...FILTER, projectId: '' }), { wrapper: wrapper() });
    expect(h.repo.page).not.toHaveBeenCalled();
  });

  it('keep the earlier period on screen while the next one loads, and never the figures of another project', async () => {
    const { result, rerender } = renderHook((filter: typeof FILTER) => useDailyProfitPage(filter), { wrapper: wrapper(), initialProps: FILTER });
    await waitFor(() => expect(result.current.data).toBeTruthy());
    h.repo.page.mockReturnValue(new Promise(() => {}));
    rerender({ ...FILTER, from: '2026-09-01', to: '2026-09-30' });
    expect(result.current.data).toEqual(SAMPLE_PROFIT_PAGE);
    rerender({ ...FILTER, projectId: 'p-b' });
    expect(result.current.data).toBeUndefined();
  });

  it('read every daily profit figure again after a setting is saved', async () => {
    const { result } = renderHook(() => ({ page: useDailyProfitPage(FILTER), setup: useDailyProfitSetup(), save: useDailyProfitSetupMutations() }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.page.data && result.current.setup.data).toBeTruthy());
    await act(() => result.current.save.saveGroup.mutateAsync({ key: 'fuel', name: null, mark: 'fixed' }));
    await waitFor(() => expect([h.repo.page.mock.calls.length, h.setup.setup.mock.calls.length]).toEqual([2, 2]));
  });

  it('waits for one refresh when deferInvalidate is on', async () => {
    const { result } = renderHook(() => ({
      page: useDailyProfitPage(FILTER), setup: useDailyProfitSetup(),
      save: useDailyProfitSetupMutations({ deferInvalidate: true }), invalidate: useInvalidateDailyProfit(),
    }), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.page.data && result.current.setup.data).toBeTruthy());
    await act(() => result.current.save.saveGroup.mutateAsync({ key: 'fuel', name: null, mark: 'fixed' }));
    await act(() => result.current.save.saveGroup.mutateAsync({ key: 'expenses', name: 'Camp', mark: 'variable' }));
    expect([h.repo.page.mock.calls.length, h.setup.setup.mock.calls.length]).toEqual([1, 1]);
    await act(() => result.current.invalidate());
    await waitFor(() => expect([h.repo.page.mock.calls.length, h.setup.setup.mock.calls.length]).toEqual([2, 2]));
  });
});

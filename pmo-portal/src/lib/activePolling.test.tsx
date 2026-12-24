// 3069: polling runs only while the tab is visible and the user has used it recently, and restarts on the next touch.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ELIGIBILITY_REFRESH_MS, IDLE_AFTER_MS, POLLED_META, pollEligibility, pollWhileActive, resetActivityForTests } from './activePolling';
import { queryClient } from './queryClient';

const flush = () => vi.dynamicImportSettled();

const setVisibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-29T10:00:00Z')); resetActivityForTests(Date.now()); setVisibility('visible'); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('pollWhileActive', () => {
  it('ticks at the given interval while the tab is visible and in use', () => {
    const interval = pollWhileActive(60_000);
    expect(interval()).toBe(60_000);
    vi.advanceTimersByTime(IDLE_AFTER_MS - 1_000);
    expect(interval()).toBe(60_000);
  });

  it('stops after the tab has been idle for the idle window', () => {
    const interval = pollWhileActive(30_000);
    vi.advanceTimersByTime(IDLE_AFTER_MS + 1);
    expect(interval()).toBe(false);
  });

  it('a touch keeps polling alive', () => {
    const interval = pollWhileActive(30_000);
    vi.advanceTimersByTime(IDLE_AFTER_MS - 1_000);
    document.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(IDLE_AFTER_MS - 1_000);
    expect(interval()).toBe(30_000);
  });

  it('stops while the tab is hidden', () => {
    const interval = pollWhileActive(60_000);
    setVisibility('hidden');
    expect(interval()).toBe(false);
  });

  it('after it parked, coming back refreshes the polled queries that are on screen and nothing else', async () => {
    const refetch = vi.spyOn(queryClient, 'refetchQueries').mockResolvedValue();
    const interval = pollWhileActive(60_000);
    vi.advanceTimersByTime(IDLE_AFTER_MS + 1);
    expect(interval()).toBe(false);
    expect(refetch).not.toHaveBeenCalled();
    document.dispatchEvent(new Event('keydown'));
    await flush();
    expect(refetch).toHaveBeenCalledTimes(1);
    const arg = refetch.mock.calls[0][0]!;
    expect(arg.type).toBe('active');
    const polled = { meta: POLLED_META } as never;
    expect(arg.predicate!(polled)).toBe(true);
    expect(arg.predicate!({ meta: undefined } as never)).toBe(false);
    document.dispatchEvent(new Event('keydown'));
    await flush();
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('a tab that was never parked does no refresh on a touch', async () => {
    const refetch = vi.spyOn(queryClient, 'refetchQueries').mockResolvedValue();
    pollWhileActive(60_000);
    document.dispatchEvent(new Event('pointerdown'));
    await flush();
    expect(refetch).not.toHaveBeenCalled();
  });
});

describe('pollEligibility', () => {
  it('is the one 60 s poll the eligibility reads share, parked while hidden or idle', () => {
    expect(ELIGIBILITY_REFRESH_MS).toBe(60_000);
    const { refetchInterval, meta } = pollEligibility();
    expect(meta).toBe(POLLED_META);
    expect((refetchInterval as () => number | false)()).toBe(60_000);
    setVisibility('hidden');
    expect((refetchInterval as () => number | false)()).toBe(false);
  });
});

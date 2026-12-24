import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useBatchedRefresh } from './useBatchedRefresh';

describe('useBatchedRefresh', () => {
  it('returns the refresh, so a caller can wait for the new rows', async () => {
    const { result } = renderHook(() => useBatchedRefresh(async () => 'rows'));
    await expect(result.current.refresh()).resolves.toBe('rows');
  });
  it('a batch waits for its one refresh only when asked', async () => {
    let arrive = () => {};
    const inv = vi.fn(() => new Promise<void>((resolve) => { arrive = resolve; }));
    const free = renderHook(() => useBatchedRefresh(inv));
    await free.result.current.batch(async () => undefined);
    const waiting = renderHook(() => useBatchedRefresh(inv, true));
    let done = false;
    const run = waiting.result.current.batch(async () => undefined).then(() => { done = true; });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(done).toBe(false);
    arrive();
    await run;
    expect(done).toBe(true);
  });
  it('holds per-save refreshes in a batch and refreshes once, also after a failure', async () => {
    const inv = vi.fn();
    const { result } = renderHook(() => useBatchedRefresh(inv));
    await expect(result.current.batch(async () => { result.current.refresh(); result.current.refresh(); throw new Error('x'); })).rejects.toThrow('x');
    expect(inv).toHaveBeenCalledTimes(1);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useBatchedRefresh } from './useBatchedRefresh';

describe('useBatchedRefresh', () => {
  it('starts a refresh without waiting for it', () => {
    const inv = vi.fn(() => new Promise(() => {}));
    const { result } = renderHook(() => useBatchedRefresh(inv));
    expect(result.current.refresh()).toBeUndefined();
    expect(inv).toHaveBeenCalledTimes(1);
  });
  it('holds per-save refreshes in a batch and refreshes once, also after a failure', async () => {
    const inv = vi.fn();
    const { result } = renderHook(() => useBatchedRefresh(inv));
    await expect(result.current.batch(async () => { result.current.refresh(); result.current.refresh(); throw new Error('x'); })).rejects.toThrow('x');
    expect(inv).toHaveBeenCalledTimes(1);
  });
});

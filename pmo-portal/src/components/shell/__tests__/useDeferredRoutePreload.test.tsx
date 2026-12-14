import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const idle = vi.hoisted(() => ({ work: undefined as (() => void) | undefined, cancel: vi.fn() }));
vi.mock('@/src/lib/afterPaintIdle', () => ({
  afterPaintIdle: (work: () => void) => { idle.work = work; return idle.cancel; },
}));
import { useDeferredRoutePreload } from '../useDeferredRoutePreload';

describe('speculative route preloads', () => {
  it('waits for first content and an idle frame while retaining the latest intended route', () => {
    const preload = vi.fn();
    const { result, rerender, unmount } = renderHook(({ ready }) => useDeferredRoutePreload(preload, ready), { initialProps: { ready: false } });
    act(() => { result.current('/projects'); result.current('/procurement'); });
    expect(preload).not.toHaveBeenCalled();
    expect(idle.work).toBeUndefined();
    rerender({ ready: true });
    expect(preload).not.toHaveBeenCalled();
    act(() => idle.work?.());
    expect(preload).toHaveBeenCalledExactlyOnceWith('/procurement');
    unmount();
    expect(idle.cancel).toHaveBeenCalled();
  });

  it('replaces an already scheduled speculative route before the idle callback runs', () => {
    idle.work = undefined;
    idle.cancel.mockClear();
    const preload = vi.fn();
    const { result } = renderHook(() => useDeferredRoutePreload(preload, true));
    act(() => { result.current('/projects'); result.current('/procurement'); });
    expect(idle.cancel).toHaveBeenCalledOnce();
    expect(preload).not.toHaveBeenCalled();
    act(() => idle.work?.());
    expect(preload).toHaveBeenCalledExactlyOnceWith('/procurement');
  });
});

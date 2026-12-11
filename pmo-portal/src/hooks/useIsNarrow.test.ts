import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useIsNarrow } from './useIsNarrow';

/** A controllable matchMedia: `initialMatches` is read at first render, `fire` is a viewport change. */
function mockMatchMedia(initialMatches: boolean) {
  const listeners: ((e: MediaQueryListEvent) => void)[] = [];
  const mql = {
    matches: initialMatches,
    media: '(max-width: 639px)',
    onchange: null,
    addEventListener: (_: string, cb: (e: MediaQueryListEvent) => void) => listeners.push(cb),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  };
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue(mql));
  return { mql, fire: (matches: boolean) => listeners.forEach((cb) => cb({ matches } as MediaQueryListEvent)) };
}

afterEach(() => vi.unstubAllGlobals());

describe('useIsNarrow', () => {
  it('initializes synchronously to false at 640px and above (no flash)', () => {
    mockMatchMedia(false);
    const { result } = renderHook(() => useIsNarrow());
    expect(result.current).toBe(false);
  });

  it('initializes synchronously to true below 640px', () => {
    mockMatchMedia(true);
    const { result } = renderHook(() => useIsNarrow());
    expect(result.current).toBe(true);
  });

  it('re-renders when the viewport crosses the breakpoint', () => {
    const { fire } = mockMatchMedia(true);
    const { result } = renderHook(() => useIsNarrow());
    act(() => fire(false));
    expect(result.current).toBe(false);
    act(() => fire(true));
    expect(result.current).toBe(true);
  });

  it('removes its change listener on unmount', () => {
    const { mql } = mockMatchMedia(false);
    const { unmount } = renderHook(() => useIsNarrow());
    unmount();
    expect(mql.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
  });

  it('defaults to not narrow (false) when matchMedia is unavailable (SSR/guard)', () => {
    vi.stubGlobal('matchMedia', undefined);
    const { result } = renderHook(() => useIsNarrow());
    expect(result.current).toBe(false);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { parsePageParam, useClampPage } from './usePageParam';

describe('parsePageParam', () => {
  it('reads a 1-based page number', () => {
    expect(parsePageParam('3')).toBe(3);
    expect(parsePageParam(' 4 ')).toBe(4);
  });

  it('gives page 1 for a missing, zero, negative or non-numeric value', () => {
    for (const raw of ['', '0', '-2', 'abc']) expect(parsePageParam(raw)).toBe(1);
  });
});

describe('useClampPage', () => {
  it('corrects a page past the end in place, so Back does not return to the empty page', () => {
    const setPage = vi.fn();
    renderHook(() => useClampPage(6, 101, 50, setPage));
    expect(setPage).toHaveBeenCalledOnce();
    expect(setPage).toHaveBeenCalledWith(3, { replace: true });
  });

  it('leaves the page alone while the total is unknown or the page is in range', () => {
    const setPage = vi.fn();
    const { rerender } = renderHook(
      ({ total }: { total: number | undefined }) => useClampPage(2, total, 50, setPage),
      { initialProps: { total: undefined as number | undefined } },
    );
    rerender({ total: 101 });
    expect(setPage).not.toHaveBeenCalled();
  });

  it('falls back to page 1 when the list is empty', () => {
    const setPage = vi.fn();
    renderHook(() => useClampPage(2, 0, 50, setPage));
    expect(setPage).toHaveBeenCalledWith(1, { replace: true });
  });
});

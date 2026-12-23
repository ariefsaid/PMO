import React from 'react';
import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { PAGE_SIZE_CHOICES, parsePageSize, usePageSize } from './usePageSize';

describe('parsePageSize', () => {
  it('accepts 25, 50 and 100 and offers exactly those', () => {
    expect(PAGE_SIZE_CHOICES).toEqual([25, 50, 100]);
    for (const n of PAGE_SIZE_CHOICES) expect(parsePageSize(String(n), 50)).toBe(n);
  });
  it('falls back for a missing or unsupported value', () => {
    for (const raw of ['', '7', 'abc', '-25']) expect(parsePageSize(raw, 50)).toBe(50);
  });
});

describe('usePageSize', () => {
  const wrap = (initial: string) => ({ children }: { children: React.ReactNode }) => <MemoryRouter initialEntries={[initial]}>{children}</MemoryRouter>;
  const useBoth = () => ({ size: usePageSize(25), location: useLocation() });

  it('reads the size from the address and keeps the list default otherwise', () => {
    expect(renderHook(() => usePageSize(50), { wrapper: wrap('/x') }).result.current[0]).toBe(50);
    expect(renderHook(() => usePageSize(50), { wrapper: wrap('/x?pageSize=100') }).result.current[0]).toBe(100);
  });

  it('writes the size, drops the page, and drops the size when it equals the default', () => {
    const { result } = renderHook(useBoth, { wrapper: wrap('/x?q=a&page=3') });
    act(() => result.current.size[1](100));
    expect(result.current.size[0]).toBe(100);
    expect(result.current.location.search).toBe('?q=a&pageSize=100');
    act(() => result.current.size[1](25));
    expect(result.current.location.search).toBe('?q=a');
  });

  it('drops every page key it is given, such as a cursor trail', () => {
    const { result } = renderHook(() => usePageSize(50, { pageKey: ['fxCursor', 'page'] }), { wrapper: wrap('/x?fxCursor=a&fxCursor=b&page=3') });
    act(() => result.current[1](25));
    expect(result.current[0]).toBe(25);
  });

  it('works without a router as local state', () => {
    const { result } = renderHook(() => usePageSize(25));
    act(() => result.current[1](50));
    expect(result.current[0]).toBe(50);
  });
});

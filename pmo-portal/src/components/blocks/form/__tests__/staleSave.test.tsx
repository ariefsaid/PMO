import { describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, fireEvent } from '@testing-library/react';
import { queryClient } from '@/src/lib/queryClient';
import { AppError } from '@/src/lib/appError';
import { isStaleRefusal } from '@/src/lib/staleRefusal';
import { useOpenedIds, useStaleSaveError, useStaleSaveLine } from '../staleSave';

// #3797 REQ-02: a refused older copy says the record changed, keeps the form open (the caller keeps its values), and offers Reload.

describe('isStaleRefusal', () => {
  it('reads the older-copy refusals and no other', () => {
    expect(isStaleRefusal(new AppError('SAV_CHANGED: x', 'SAV02'))).toBe(true);
    expect(isStaleRefusal(new AppError('PRG_STALE: the quantities of this month changed', '40001'))).toBe(true);
    expect(isStaleRefusal(new AppError('SAV_NOT_SAVED: nothing', 'SAV01'))).toBe(false);
    expect(isStaleRefusal(new AppError('permission denied', '42501'))).toBe(false);
    expect(isStaleRefusal(null)).toBe(false);
  });
});

describe('useStaleSaveError', () => {
  const fallback = { headline: 'Update failed', detail: 'x' };
  it('keeps the caller\'s own error for any other failure', () => {
    const { result } = renderHook(() => useStaleSaveError(vi.fn()));
    expect(result.current(new AppError('boom', '23505'), fallback)).toBe(fallback);
  });
  it('says the record changed and offers Reload, which refreshes the data and closes the form', () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
    const onReload = vi.fn();
    const { result } = renderHook(() => useStaleSaveError(onReload));
    const out = result.current(new AppError('SAV_CHANGED: x', 'SAV02'), fallback);
    expect(out.headline).toMatch(/changed since you opened it/i);
    render(<>{out.action}</>);
    fireEvent.click(screen.getByRole('button', { name: /reload/i }));
    expect(invalidate).toHaveBeenCalled();
    expect(onReload).toHaveBeenCalledTimes(1);
  });
});

describe('useStaleSaveLine', () => {
  it('keeps the caller\'s text for any other failure, and says the record changed and refreshes the data for an older copy', () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
    const { result } = renderHook(() => useStaleSaveLine());
    expect(result.current(new AppError('boom', '23505'), 'Update failed')).toBe('Update failed');
    expect(invalidate).not.toHaveBeenCalled();
    expect(result.current(new AppError('SAV_CHANGED: x', 'SAV02'), 'Update failed')).toMatch(/changed since you opened it/i);
    expect(invalidate).toHaveBeenCalled();
  });
});

describe('useOpenedIds', () => {
  it('fixes the saved list at the first edit, so a refresh behind the form does not move it', () => {
    const { result, rerender } = renderHook(({ saved }: { saved: string[] | undefined }) => useOpenedIds(saved), { initialProps: { saved: ['a', 'b'] as string[] | undefined } });
    expect(result.current.ids).toEqual(['a', 'b']);
    act(() => result.current.begin());
    rerender({ saved: ['c'] });
    act(() => result.current.begin());
    expect(result.current.ids).toEqual(['a', 'b']);
    act(() => result.current.clear());
    expect(result.current.ids).toEqual(['c']);
  });
  it('an opened list with no ids is an empty copy, not an unchecked one', () => {
    const { result } = renderHook(() => useOpenedIds([]));
    act(() => result.current.begin());
    expect(result.current.ids).toEqual([]);
  });
  it('a list not read yet is unchecked', () => {
    const { result } = renderHook(() => useOpenedIds(undefined));
    expect(result.current.ids).toBeUndefined();
  });
});

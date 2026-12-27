import { describe, expect, it, vi } from 'vitest';
import { render, renderHook, screen, fireEvent } from '@testing-library/react';
import { queryClient } from '@/src/lib/queryClient';
import { AppError } from '@/src/lib/appError';
import { isStaleRefusal, useStaleSaveError } from '../staleSave';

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

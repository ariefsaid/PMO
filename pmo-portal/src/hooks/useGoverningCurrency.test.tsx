/** The shared source for a new amount's currency: the record's own, then its document, then the organisation's once resolved. Never a placeholder. */
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const h = vi.hoisted(() => ({ ctx: vi.fn() }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: (enabled: boolean) => h.ctx(enabled) }));

import { useGoverningCurrency, isSupportedCurrency, effectiveCurrency } from './useGoverningCurrency';

const org = (currency: string) => ({ data: { currency, timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() });

describe('useGoverningCurrency', () => {
  it('a new amount takes the resolved organisation currency', () => {
    h.ctx.mockReturnValue(org('IDR'));
    expect(renderHook(() => useGoverningCurrency({})).result.current).toEqual({ status: 'ready', currency: 'IDR', source: 'org' });
  });
  it('an existing record keeps its own currency and never reads the organisation', () => {
    h.ctx.mockReturnValue(org('IDR'));
    const { result } = renderHook(() => useGoverningCurrency({ existing: 'KWD', document: 'USD' }));
    expect(result.current).toEqual({ status: 'ready', currency: 'KWD', source: 'existing' });
    expect(h.ctx).toHaveBeenLastCalledWith(false);
  });
  it('a governing document wins over the organisation', () => {
    h.ctx.mockReturnValue(org('IDR'));
    expect(renderHook(() => useGoverningCurrency({ document: 'USD' })).result.current).toEqual({ status: 'ready', currency: 'USD', source: 'document' });
  });
  it('while the organisation loads there is no currency, not a USD placeholder', () => {
    h.ctx.mockReturnValue({ data: undefined, isPlaceholderData: false, isError: false, refetch: vi.fn() });
    expect(renderHook(() => useGoverningCurrency({})).result.current).toEqual({ status: 'loading' });
    h.ctx.mockReturnValue({ data: { currency: 'USD', timezone: 'UTC' }, isPlaceholderData: true, isError: false, refetch: vi.fn() });
    expect(renderHook(() => useGoverningCurrency({})).result.current).toEqual({ status: 'loading' });
  });
  it('a failed read is an error with a retry, and a malformed stored currency is never replaced', () => {
    const refetch = vi.fn();
    h.ctx.mockReturnValue({ data: undefined, isPlaceholderData: false, isError: true, refetch });
    const { result } = renderHook(() => useGoverningCurrency({}));
    expect(result.current.status).toBe('error');
    if (result.current.status === 'error') result.current.retry();
    expect(refetch).toHaveBeenCalled();
    h.ctx.mockReturnValue(org('IDR'));
    expect(renderHook(() => useGoverningCurrency({ existing: 'rupiah' })).result.current.status).toBe('error');
  });
  it('only ISO currency codes are supported, and a save waits for a resolved or deliberately chosen one', () => {
    expect(isSupportedCurrency('KWD')).toBe(true);
    expect(isSupportedCurrency('XXZ')).toBe(false);
    expect(isSupportedCurrency('')).toBe(false);
    expect(effectiveCurrency({ status: 'loading' })).toBeNull();
    expect(effectiveCurrency({ status: 'ready', currency: 'IDR', source: 'org' })).toBe('IDR');
    expect(effectiveCurrency({ status: 'ready', currency: 'IDR', source: 'org' }, '')).toBeNull();
    expect(effectiveCurrency({ status: 'loading' }, 'USD')).toBe('USD');
  });
});

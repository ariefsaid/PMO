import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const { fx, state } = vi.hoisted(() => ({ fx: vi.fn(), state: { rank20: true, prices: true } }));
vi.mock('./useOrgFxContext', () => ({ useOrgFxContext: (enabled?: boolean) => { fx(enabled); return { data: enabled === false ? undefined : { currency: 'IDR' } }; } }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => state.rank20 }));
vi.mock('@/src/hooks/useHidePrices', () => ({ useMaySeePrices: () => state.prices }));

import { useStockCurrency } from './useStockCurrency';

describe('useStockCurrency (1201)', () => {
  beforeEach(() => { fx.mockClear(); state.rank20 = true; state.prices = true; });
  it('a reader who sees stock costs reads the currency', () => {
    const { result } = renderHook(() => useStockCurrency());
    expect(fx).toHaveBeenLastCalledWith(true);
    expect(result.current).toBe('IDR');
  });
  it('a reader below rank 20, or with prices hidden, has no money to label and starts no read', () => {
    state.rank20 = false;
    renderHook(() => useStockCurrency());
    expect(fx).toHaveBeenLastCalledWith(false);
    state.rank20 = true; state.prices = false;
    renderHook(() => useStockCurrency());
    expect(fx).toHaveBeenLastCalledWith(false);
  });
});

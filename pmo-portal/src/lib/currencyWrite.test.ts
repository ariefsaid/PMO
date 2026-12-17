import { describe, expect, it } from 'vitest';
import { assertAmountFitsColumn, assertWritableCurrency, isSupportedCurrency } from './currencyWrite';

describe('write boundary helpers', () => {
  it('accepts real ISO codes only', () => {
    for (const c of ['IDR', 'USD', 'KWD', 'JPY']) expect(isSupportedCurrency(c)).toBe(true);
    for (const c of ['', 'idr', 'IDRR', 'XXZ', '123']) expect(isSupportedCurrency(c)).toBe(false);
    expect(() => assertWritableCurrency(null)).toThrow();
  });
  it('accepts amounts the column holds exactly and refuses the rest', () => {
    for (const a of [0, 1, 1500000, 10.5, '250.50', '100.00', 1250.125 * 0 + 0.25]) expect(() => assertAmountFitsColumn(a)).not.toThrow();
    for (const a of [-1, 12.345, '1.001', NaN, 1e21, '']) expect(() => assertAmountFitsColumn(a)).toThrow();
  });
});

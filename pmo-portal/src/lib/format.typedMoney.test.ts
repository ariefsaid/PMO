import { describe, it, expect } from 'vitest';
import { normalizeTypedDecimal, parseTypedMoneyAtScale, parseMoneyInputAtScale } from './format';
import { parseUnitCost } from './stockFormat';

/** A person typing an amount never means "1e5" or "0x10": the typed-amount readers refuse any letter. */
describe('typed amount readers', () => {
  it.each(['1e5', '1E5', '0x10', '0b11', '0o7', '1e-2', 'abc', '5 000x'])('refuse "%s"', (typed) => {
    expect(parseTypedMoneyAtScale(typed, 2, 'en-US')).toBeNull();
    expect(parseTypedMoneyAtScale(typed, 2, 'id-ID')).toBeNull();
    expect(normalizeTypedDecimal(typed, 8, 'en-US')).toBeNull();
    expect(parseUnitCost(typed, 'en-US')).toBeNull();
  });
  it('still read ordinary amounts in each convention', () => {
    expect(parseTypedMoneyAtScale('85.000,50', 2, 'id-ID')).toBe(85000.5);
    expect(parseTypedMoneyAtScale('85,000.50', 2, 'en-US')).toBe(85000.5);
    expect(normalizeTypedDecimal('85.000,5', 8, 'id-ID')).toBe('85000.5');
  });
  it('leave the shared parser unchanged, which older screens and its own tests rely on', () => {
    expect(parseMoneyInputAtScale('1e5', 2, 'en-US')).toBe(100000);
    expect(parseMoneyInputAtScale('0x10', 2, 'en-US')).toBe(16);
  });
});

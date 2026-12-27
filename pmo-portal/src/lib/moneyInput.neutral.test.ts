import { describe, expect, it } from 'vitest';
import { neutralNumberProblem, parseNeutralMoneyInputAtScale } from './moneyInput';

/** The import reads a cell in the file's own convention. A number that has two readings is never saved on a guess. */
describe('the import number parser refuses what it would have to guess', () => {
  it.each(['0,250', '0,5', '2,500', '-2,500', '+999,000', ' 2,500 '])('refuses "%s"', (raw) => {
    expect(parseNeutralMoneyInputAtScale(raw, 3)).toBeNull();
    expect(neutralNumberProblem(raw)).not.toBeNull();
  });

  it.each(['0x10', '0b11', '0o7', '0X1F'])('refuses the machine form "%s"', (raw) => {
    expect(parseNeutralMoneyInputAtScale(raw, 2)).toBeNull();
    expect(neutralNumberProblem(raw)).toBe('machine');
  });

  it.each([['1,250,000', 1250000], ['1,250.50', 1250.5], ['2500', 2500], ['2.5', 2.5], ['0.250', 0.25], ['1e3', 1000], ['12,345,678.9', 12345678.9]])('still reads "%s"', (raw, value) => {
    expect(neutralNumberProblem(raw)).toBeNull();
    expect(parseNeutralMoneyInputAtScale(raw, 3)).toBe(value);
  });
});

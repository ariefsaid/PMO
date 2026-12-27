import { describe, expect, it } from 'vitest';
import { applyNumberReading, findAmbiguousNumbers, isAmbiguousNumberText, readingsOf } from '../numberReading';

const T = true;
const F = false;

describe('isAmbiguousNumberText', () => {
  it.each(['1.250', '-1.250', '+1.250', '999.000', '12.345', ' 1.250 '])('%s has two readings', (s) => expect(isAmbiguousNumberText(s)).toBe(true));
  it.each(['2,500', '-2,500', '530,200', ' 999,000 '])('%s (a comma) has two readings', (s) => expect(isAmbiguousNumberText(s)).toBe(true));
  it.each(['0,250', '0x10', '2,50', '1,250,000', '2,5000'])('%s with a comma has one reading or none', (s) => expect(isAmbiguousNumberText(s)).toBe(false));
  it.each(['0.250', '1.25', '1250', '1.250.000', '1,5', '1.2500', '1234.567', ''])('%s has one reading or none', (s) => expect(isAmbiguousNumberText(s)).toBe(false));
});

describe('findAmbiguousNumbers', () => {
  const rows = [['A', '1.250', '2.500'], ['B', '3', '0.250']];
  it('counts text cells in the named columns, with the first as the example', () => {
    const found = findAmbiguousNumbers(rows, [[T, T, T], [T, T, T]], [1, 2]);
    expect(found.count).toBe(2);
    expect(found.example).toBe('1.250');
    expect([...found.cells.keys()]).toEqual([0]);
  });
  it('ignores a number cell, an unnamed column and a missing mask', () => {
    expect(findAmbiguousNumbers(rows, [[T, F, T], [T, T, T]], [1]).count).toBe(0);
    expect(findAmbiguousNumbers(rows, [[T, T, T], [T, T, T]], [0]).count).toBe(0);
    expect(findAmbiguousNumbers(rows, undefined, [1, 2]).count).toBe(0);
  });
});

describe('applyNumberReading', () => {
  const rows = [['1.250', '1.250.000', '0.250', '1,5', '1250']];
  const mask = [[T, T, T, T, T]];
  const cols = [0, 1, 2, 3, 4];
  it('reads thousands: the ambiguous cell loses its dots', () => {
    expect(applyNumberReading(rows, mask, cols, 'thousands')).toEqual([['1250', '1250000', '0.250', '1,5', '1250']]);
  });
  it('reads decimal: the ambiguous cell stays, a multi-dot cell still has one reading', () => {
    expect(applyNumberReading(rows, mask, cols, 'decimal')).toEqual([['1.250', '1250000', '0.250', '1,5', '1250']]);
  });
  it('reads a plus sign the same way as a minus sign', () => {
    expect(applyNumberReading([['+1.250', '-1.250', '+1.250.000']], [[T, T, T]], [0, 1, 2], 'thousands')).toEqual([['+1250', '-1250', '+1250000']]);
  });
  it('with no choice leaves the ambiguous cell as written', () => {
    expect(applyNumberReading(rows, mask, cols, null)[0][0]).toBe('1.250');
  });
  it('never changes a number cell or a column that is not a number field', () => {
    expect(applyNumberReading(rows, [[F, F, T, T, T]], cols, 'thousands')[0].slice(0, 2)).toEqual(['1.250', '1.250.000']);
    expect(applyNumberReading(rows, mask, [4], 'thousands')).toEqual(rows);
  });
});

describe('readingsOf', () => {
  it('gives both numbers', () => expect(readingsOf('1.250')).toEqual({ thousands: 1250, decimal: 1.25 }));
});

describe('comma numbers share the one question', () => {
  const T2 = true;
  const rows = [['2,500', '1.250', '0,250', '0x10', '4,820,000']];
  const mask = [[T2, T2, T2, T2, T2]];
  const cols = [0, 1, 2, 3, 4];
  it('counts dot and comma cells together, with the first as the example', () => {
    const found = findAmbiguousNumbers(rows, mask, cols);
    expect(found.count).toBe(2);
    expect(found.example).toBe('2,500');
    expect(found.mixed).toBe(true);
  });
  it('is not mixed when only one kind is present', () => {
    expect(findAmbiguousNumbers([['2,500', '3,000']], [[T2, T2]], [0, 1]).mixed).toBe(false);
  });
  it('thousands: both kinds lose their separator, the refused forms stay as written', () => {
    expect(applyNumberReading(rows, mask, cols, 'thousands')).toEqual([['2500', '1250', '0,250', '0x10', '4,820,000']]);
  });
  it('decimal: one choice for both kinds, a comma becomes a point', () => {
    expect(applyNumberReading(rows, mask, cols, 'decimal')).toEqual([['2.500', '1.250', '0,250', '0x10', '4,820,000']]);
  });
  it('no choice leaves the comma cell as written', () => {
    expect(applyNumberReading(rows, mask, cols, null)[0][0]).toBe('2,500');
  });
  it('gives both readings of a comma example', () => expect(readingsOf('2,500')).toEqual({ thousands: 2500, decimal: 2.5 }));
});

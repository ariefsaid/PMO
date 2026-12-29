import { describe, it, expect } from 'vitest';
import { addDays, addMonths, daysInclusive, monthEnd, monthInputToIso, monthsBetween, monthStart } from './months';

describe('reports/months (UTC calendar arithmetic, no host-timezone drift)', () => {
  it('AC-MMP-006 support: steps months across a year end', () => {
    expect(addMonths('2025-12-01', 1)).toBe('2026-01-01');
    expect(addMonths('2026-01-01', -1)).toBe('2025-12-01');
  });
  it('AC-MMP-006 support: lists an inclusive window and an empty one when reversed', () => {
    expect(monthsBetween('2026-01-01', '2026-04-01')).toEqual(['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01']);
    expect(monthsBetween('2026-05-01', '2026-04-01')).toEqual([]);
  });
  it('AC-MMP-006 support: month ends and inclusive day counts respect leap years', () => {
    expect(monthEnd('2028-02-01')).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysInclusive('2026-01-01', '2026-04-30')).toBe(120);
  });
  it('AC-MMP-014 support: reads an <input type="month"> value', () => {
    expect(monthInputToIso('2026-09')).toBe('2026-09-01');
    expect(monthInputToIso('2026-13')).toBeNull();
    expect(monthInputToIso('')).toBeNull();
  });
  it.each([
    ['December to January', '2026-12-31', '2026-12-01', '2027-01-01', '2026-12-31'],
    ['January back to December', '2026-01-15', '2026-01-01', '2026-02-01', '2026-01-31'],
    ['February in a leap year', '2028-02-29', '2028-02-01', '2028-03-01', '2028-02-29'],
    ['February in a common year', '2026-02-28', '2026-02-01', '2026-03-01', '2026-02-28'],
  ])('#2989 finds the month of a day: %s', (_name, day, start, next, end) => {
    expect(monthStart(day)).toBe(start);
    expect(addMonths(monthStart(day), 1)).toBe(next);
    expect(addMonths(next, -1)).toBe(start);
    expect(monthEnd(start)).toBe(end);
    expect(monthInputToIso(day.slice(0, 7))).toBe(start);
  });
  it.each(['', 'not-a-date', '2026-00', '2026-13', '2026-1', '2026-02-01'])('#2989 a wrong month input %j gives null', (value) => {
    expect(monthInputToIso(value)).toBeNull();
  });
  it.each(['', 'not-a-date'])('#2989 addMonths throws on a wrong value %j', (value) => {
    expect(() => addMonths(value, 1)).toThrow(RangeError);
  });
});

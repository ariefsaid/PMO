import { describe, expect, it } from 'vitest';
import { fiscalYearDates } from '../e2e/support/fiscalYearSpan';
import { FISCAL_YEAR_LEAD_DAYS, addDays, containsDate, daysBetween, erpFullYearEnd, nextYearSpan } from '../src/lib/adapterSeam/fiscalYearEnsure';

describe('AC-ECX-040 fiscal years relative to the day of the run', () => {
  it('gives the dates that the test was written with, and new ones after them', () => {
    expect(fiscalYearDates(new Date('2026-11-20T09:00:00Z'))).toEqual({
      current: { start: '2025-12-16', end: '2026-12-15' }, next: { start: '2026-12-16', end: '2027-12-15' },
    });
    expect(fiscalYearDates(new Date('2026-12-29T23:59:59Z'))).toEqual({
      current: { start: '2026-01-16', end: '2027-01-15' }, next: { start: '2027-01-16', end: '2028-01-15' },
    });
  });

  it('makes the next year due, and no more, on each day of five years with a leap year', () => {
    for (let today = '2026-12-01'; today < '2031-12-01'; today = addDays(today, 1)) {
      const { current, next } = fiscalYearDates(new Date(`${today}T12:00:00Z`));
      expect(containsDate(current, today), today).toBe(true);
      const left = daysBetween(today, current.end);
      // A run that passes midnight still falls in the present year.
      expect(left, today).toBeGreaterThan(1);
      expect(left, today).toBeLessThanOrEqual(FISCAL_YEAR_LEAD_DAYS);
      // The app makes exactly this next year, and the ERP takes both as full years.
      expect(nextYearSpan(current.end), today).toEqual(next);
      expect(erpFullYearEnd(current.start), today).toBe(current.end);
      expect(erpFullYearEnd(next.start), today).toBe(next.end);
    }
  });
});

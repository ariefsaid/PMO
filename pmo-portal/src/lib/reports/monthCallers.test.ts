import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asOfForMonth } from '@/src/lib/dailyTarget';
import { monthEnd as planMonthEnd, monthStart as planMonthStart } from '@/src/lib/db/equipmentPlans';
import { issuedWithinMonthWindow, monthWindowExclusiveEnd, monthWindowFromParams } from '@/src/lib/finance/invoicePeriod';
import { monthRange, monthStart, shiftMonth } from '@/src/lib/reports/months';
import { defaultMonthRange, monthRangeDates } from '@/src/lib/stockFormat';
import { compileQuerySpec } from '@/src/lib/viewspec/compiler';

/** #2989: what each caller of the month boundary helpers gets, on month ends and in host time zones on both sides of UTC. */
const originalTimezone = process.env.TZ;
afterEach(() => {
  vi.useRealTimers();
  if (originalTimezone === undefined) delete process.env.TZ;
  else process.env.TZ = originalTimezone;
});

const tokenDays = () => compileQuerySpec({
  entity: 'projects', select: ['id'],
  filters: [{ column: 'start_date', op: 'gte', value: '$start_of_month' }, { column: 'end_date', op: 'lte', value: '$end_of_month' }],
}, { userId: 'u', orgId: 'o' }).resolvedFilters.map((f) => f.value);

describe.each(['UTC', 'Asia/Jakarta', 'Pacific/Kiritimati', 'America/Los_Angeles'])('month boundaries with the host in %s', (timezone) => {
  beforeEach(() => { process.env.TZ = timezone; });

  it('revenue plan: the month of a day and the options around it', () => {
    expect(monthStart('2026-12-31')).toBe('2026-12-01');
    expect(monthRange('2027-01-31', 2, 1)).toEqual(['2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01']);
    expect(monthRange('2026-06-15', 6, 18)).toHaveLength(25);
  });

  it('daily target: steps from the last day of a month and ends a past month', () => {
    expect(shiftMonth('2026-01-31', 1)).toBe('2026-02-01');
    expect(shiftMonth('2027-01-01', -1)).toBe('2026-12-01');
    expect(asOfForMonth('2028-02-15', '2028-12-01')).toBe('2028-02-29');
    expect(asOfForMonth('2026-12-01', '2027-01-01')).toBe('2026-12-31');
    expect(asOfForMonth('2026-02-01', '2026-12-01')).toBe('2026-02-28');
  });

  it('stock: the current month and the three before it, as whole months', () => {
    expect(defaultMonthRange('2027-01-31')).toEqual({ fromMonth: '2026-10', toMonth: '2027-01' });
    expect(defaultMonthRange('2026-05-31')).toEqual({ fromMonth: '2026-02', toMonth: '2026-05' });
    expect(monthRangeDates('2027-11', '2028-02')).toEqual({ from: '2027-11-01', to: '2028-02-29' });
    expect(monthRangeDates('2026-12', '2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('view tokens: the month is the UTC month, whatever the host zone', () => {
    vi.setSystemTime(new Date('2026-12-31T23:30:00Z'));
    expect(tokenDays()).toEqual(['2026-12-01', '2026-12-31']);
    vi.setSystemTime(new Date('2028-02-01T00:30:00Z'));
    expect(tokenDays()).toEqual(['2028-02-01', '2028-02-29']);
  });

  it('equipment plan: the month of a date is its month on the host clock', () => {
    expect(planMonthStart(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-01');
    expect(planMonthStart(new Date(2027, 0, 1, 0, 0))).toBe('2027-01-01');
    expect(planMonthEnd('2028-02-01')).toBe('2028-02-29');
    expect(planMonthEnd('2026-12-01')).toBe('2026-12-31');
  });

  it('invoice period: the window ends before the first day of the next month', () => {
    expect(monthWindowExclusiveEnd('2026-12')).toBe('2027-01-01');
    expect(monthWindowExclusiveEnd('2028-02')).toBe('2028-03-01');
    const february = { from: '2028-02', to: '2028-02' };
    const invoice = { status: 'Paid', erp_cancelled_at: null, erp_docstatus: 1 } as const;
    expect(issuedWithinMonthWindow({ ...invoice, invoice_date: '2028-02-29' }, february)).toBe(true);
    expect(issuedWithinMonthWindow({ ...invoice, invoice_date: '2028-03-01' }, february)).toBe(false);
  });
});

it('the equipment plan reads the host month where a view token reads the UTC month', () => {
  process.env.TZ = 'Asia/Jakarta';
  const newYearInJakarta = new Date('2026-12-31T18:00:00Z');
  vi.setSystemTime(newYearInJakarta);
  expect(planMonthStart(newYearInJakarta)).toBe('2027-01-01');
  expect(tokenDays()[0]).toBe('2026-12-01');
});

describe('a value that is not a month keeps each caller\'s own answer', () => {
  it('text stays text for the plan, daily target and stock helpers', () => {
    expect(shiftMonth('not-a-date', 1)).toBe('NaN-NaN-01');
    expect(monthRange('not-a-date', 0, 0)).toEqual(['NaN-NaN-01']);
    expect(planMonthEnd('')).toBe('NaN');
    expect(monthRangeDates('', '')).toEqual({ from: '-01', to: '-NaN' });
  });
  it('the daily target month end throws', () => {
    expect(() => asOfForMonth('a-wrong-date', 'b')).toThrow(RangeError);
  });
  it('an invoice window is refused before 1900 and for a wrong month', () => {
    for (const month of ['', '2026-00', '2026-13', '2026-1', '2026-01-01', '1899-12']) expect(monthWindowFromParams('2026-01', month)).toBeNull();
    expect(monthWindowFromParams('1900-01', '1900-01')).toEqual({ from: '1900-01', to: '1900-01' });
  });
});

/** The two fiscal years that AC-ECX-040 needs on the day of the run. All dates are UTC, as in the sweep. */
export interface FiscalYearDates {
  current: { start: string; end: string };
  next: { start: string; end: string };
}

/**
 * The present fiscal year ends on the first 15th that is at least 10 days away. That is 10 to 40 days ahead, so the next
 * year is due (45 days) on every day of the run. A year from the 16th to the 15th is never a calendar year, so it cannot
 * meet the years that the ERP already has, and it never starts or ends on 29 February.
 */
export function fiscalYearDates(now: Date): FiscalYearDates {
  const soonest = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 10));
  const month = soonest.getUTCMonth() + (soonest.getUTCDate() > 15 ? 1 : 0);
  // The UTC day that the sweep reads, never the organisation's day.
  const day = (years: number, date: number) => {
    const at = new Date(Date.UTC(soonest.getUTCFullYear() + years, month, date));
    return [at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate()].map((part) => String(part).padStart(2, '0')).join('-');
  };
  return { current: { start: day(-1, 16), end: day(0, 15) }, next: { start: day(0, 16), end: day(1, 15) } };
}

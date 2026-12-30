import { addDays, monthStart, shiftMonth } from '@/src/lib/reports/months';

/** The last day of the month that starts on `first`. */
export const monthEnd = (first: string) => addDays(shiftMonth(first, 1), -1);

/** The period is one whole calendar month. */
export const wholeMonthOf = (from: string, to: string) => from === monthStart(from) && to === monthEnd(from);

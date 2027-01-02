import { addDays, monthStart, shiftMonth } from '@/src/lib/reports/months';

/** A day of the address or of an answer as a local date, so no time zone moves it. */
export const localDate = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

/** The last day of the month that starts on `first`. */
export const monthEnd = (first: string) => addDays(shiftMonth(first, 1), -1);

/** The period is one whole calendar month. */
export const wholeMonthOf = (from: string, to: string) => from === monthStart(from) && to === monthEnd(from);

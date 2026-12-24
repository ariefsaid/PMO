/**
 * The calendar's day words, all in the app's date locale: one place builds them, so no view formats a
 * date itself (the date-format guard keeps formatting in `src/lib`).
 */
import { format } from 'date-fns/format';
import { getDateFnsLocale } from '@/src/lib/locale/dateFnsLocale';

const fmt = (day: Date, pattern: string) => format(day, pattern, { locale: getDateFnsLocale() });

/** "Kamis, 24 Des" */
export const weekdayLongDayMonth = (day: Date) => fmt(day, 'EEEE, d MMM');
/** "Kamis, 24 Desember" */
export const weekdayLongDayMonthLong = (day: Date) => fmt(day, 'EEEE, d MMMM');
/** "Kamis, 24 Desember 2026": a day's full spoken name */
export const dayFullName = (day: Date) => fmt(day, 'EEEE, d MMMM yyyy');
/** "Kam 24" (week column) or "Kamis 24 Des" (the single day column) */
export const columnHeading = (day: Date, wide: boolean) => fmt(day, wide ? 'EEEE d MMM' : 'EEE d');
/** "24 Des" */
export const dayMonthShort = (day: Date) => fmt(day, 'd MMM');
/** "Kam" */
export const weekdayShort = (day: Date) => fmt(day, 'EEE');
/** "24" */
export const dayNumber = (day: Date) => fmt(day, 'd');

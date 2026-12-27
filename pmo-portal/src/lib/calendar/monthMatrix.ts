/**
 * Pure date helpers for the read-only Project Calendar view. Atomic parse/format +
 * month math use date-fns (ADR-0030 §F — kills the hand-rolled TZ class); the 6×7 grid loop
 * stays native so the Sunday-first / 42-cell layout is byte-identical.
 *
 * All date math is done with the native `Date` in LOCAL time. `target_date` /
 * `start_date` / `end_date` arrive as `YYYY-MM-DD` calendar dates with no time
 * zone — they must be parsed locally (`parseLocalDate`) so a project dated the
 * 3rd never renders in the 2nd's cell after a UTC shift. The matrix is a fixed
 * 6×7 grid (always 42 cells) so the month container never reflows between months.
 */

import { addMonths as dfAddMonths } from 'date-fns/addMonths';
import { format as dfFormat } from 'date-fns/format';
import { parseISO as dfParseISO } from 'date-fns/parseISO';
import { formatMonthYear } from '../format';

/** A displayed-month pointer. `month` is 0-based (0 = January) to match `Date`. */
export interface MonthCursor {
  year: number;
  month: number;
}

/** One day cell in the month grid. `iso` is the local YYYY-MM-DD key. */
export interface DayCell {
  iso: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
}

/**
 * Parse a `YYYY-MM-DD` string as a LOCAL date (no UTC/TZ shift). date-fns `parseISO` parses a
 * date-only ISO string as LOCAL midnight — byte-identical to `new Date(y, m-1, d)` (convention B:
 * a `YYYY-MM-DD` must render on its own calendar day in the user's local tz, e.g. xlsx cells).
 */
const PLAIN_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseLocalDate(iso: string): Date {
  // A plain day needs no general parser: a calendar month can hold thousands of tasks (#3785).
  const [, y, m, d] = PLAIN_DAY.exec(iso) ?? [];
  if (d) {
    const day = new Date(Number(y), Number(m) - 1, Number(d));
    if (day.getMonth() === Number(m) - 1 && day.getFullYear() === Number(y)) return day;
  }
  return dfParseISO(iso);
}

/**
 * Format a Date as a local `YYYY-MM-DD` string (matches `parseLocalDate`). date-fns `format` reads
 * LOCAL components — byte-identical to the prior manual `getFullYear/Month/Date` build (convention B).
 */
export function toIso(d: Date): string {
  const year = d.getFullYear();
  if (!(year >= 1000 && year <= 9999)) return dfFormat(d, 'yyyy-MM-dd'); // also refuses an invalid date
  return `${year}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Human month label, e.g. `June 2026` (en-US, locale-stable for the header). */
export function monthLabel(year: number, month: number): string {
  return formatMonthYear(new Date(year, month, 1));
}

/**
 * Shift a cursor by whole months, rolling year boundaries. Wraps date-fns `addMonths` (keeping the
 * `MonthCursor` signature) — for a day-1 anchor it is byte-identical to the prior native roll-over.
 */
export function addMonths(c: MonthCursor, delta: number): MonthCursor {
  const d = dfAddMonths(new Date(c.year, c.month, 1), delta);
  return { year: d.getFullYear(), month: d.getMonth() };
}

/** The cursor for the month containing today. */
export function todayCursor(): MonthCursor {
  const n = new Date();
  return { year: n.getFullYear(), month: n.getMonth() };
}

/**
 * Build a fixed 6×7 month matrix (Sunday-first by default; `weekStartsOn: 1` = Monday-first, the
 * Bahasa Indonesia calendar). Leading/trailing days from the adjacent months are included with
 * `inMonth: false` so the grid never reflows. `today` ('YYYY-MM-DD', the org day — #1126) marks the
 * `isToday` cell; this helper stays clock-free so the caller decides whose "today" it is.
 */
export function buildMonthMatrix(year: number, month: number, weekStartsOn: 0 | 1, today: string): DayCell[][] {
  const todayIso = today;
  const first = new Date(year, month, 1);
  // Back up to the first day of the first week.
  const start = new Date(year, month, 1 - ((first.getDay() - weekStartsOn + 7) % 7));
  const weeks: DayCell[][] = [];
  for (let w = 0; w < 6; w++) {
    const row: DayCell[] = [];
    for (let i = 0; i < 7; i++) {
      const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i);
      const iso = toIso(cur);
      row.push({
        iso,
        day: cur.getDate(),
        inMonth: cur.getMonth() === month,
        isToday: iso === todayIso,
      });
    }
    weeks.push(row);
  }
  return weeks;
}

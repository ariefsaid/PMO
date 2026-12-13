import { format } from 'date-fns/format';
import { startOfWeek } from 'date-fns/startOfWeek';
import { addDays } from '@/src/lib/reports/months';

export const TIMESHEET_WINDOW_WEEKS = 12;
export const timesheetWeek = (date: Date) => format(startOfWeek(date, { weekStartsOn: 1 }), 'yyyy-MM-dd');
export const timesheetWindowFloor = (date: Date, weeks = TIMESHEET_WINDOW_WEEKS) => addDays(timesheetWeek(date), -7 * weeks);
export function timesheetWindowForWeek(floor: string, week: string | undefined, weeks = TIMESHEET_WINDOW_WEEKS): string {
  if (!week) return floor;
  const needed = addDays(week, -7);
  return needed < floor ? addDays(needed, -7 * weeks) : floor;
}
/** The visible week and the week before it (copy-from-previous needs it). */
export const timesheetVisibleRange = (week: string) => ({ fromWeek: addDays(week, -7), toWeek: week });
export const timesheetsKey = (orgId: string | undefined, userId: string | undefined, fromWeek?: string, toWeek?: string) =>
  fromWeek ? ['timesheets', orgId, userId, 'from', fromWeek, ...(toWeek ? ['to', toWeek] : [])] : ['timesheets', orgId, userId];

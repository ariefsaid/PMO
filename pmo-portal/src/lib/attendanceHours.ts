/**
 * "A clock-in with no hours yet" (#3237). A phone clock-in proves presence only: the day is stored present with 0 hours and no tick or
 * phone hours. The database names that state once (`attendance_hours_not_set`, migration 3090); this is the same test for the screens,
 * so no screen shows such a day as "0 hours, saved".
 */
export interface AttendanceHoursFields {
  source: string | null | undefined;
  hours: number | null | undefined;
  tick_hours: number | null | undefined;
  phone_hours: number | null | undefined;
}

export function attendanceHoursNotSet(row: AttendanceHoursFields): boolean {
  return row.source === 'phone_check_in' && row.tick_hours == null && row.phone_hours == null && Number(row.hours ?? 0) === 0;
}

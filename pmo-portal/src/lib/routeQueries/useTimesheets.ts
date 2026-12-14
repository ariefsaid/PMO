import { repositories } from '../repositories';
import { timesheetsKey } from '../timesheetWindow';
export { TIMESHEET_WINDOW_WEEKS, timesheetWeek, timesheetWindowFloor, timesheetVisibleRange } from '../timesheetWindow';

export const timesheetsQuery = (orgId: string | undefined, userId: string | undefined, fromWeek?: string, toWeek?: string) => ({
  queryKey: timesheetsKey(orgId, userId, fromWeek, toWeek),
  queryFn: () => fromWeek
    ? repositories.timesheet.list(userId as string, { fromWeek, ...(toWeek ? { toWeek } : {}) })
    : repositories.timesheet.list(userId as string),
});

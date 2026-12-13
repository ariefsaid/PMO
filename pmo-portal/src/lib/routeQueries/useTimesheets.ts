import { repositories } from '../repositories';
import { timesheetsKey } from '../timesheetWindow';
export { TIMESHEET_WINDOW_WEEKS, timesheetWeek, timesheetWindowFloor, timesheetWindowForWeek } from '../timesheetWindow';

export const timesheetsQuery = (orgId: string | undefined, userId: string | undefined, fromWeek?: string) => ({
  queryKey: timesheetsKey(orgId, userId, fromWeek),
  queryFn: () => fromWeek ? repositories.timesheet.list(userId as string, { fromWeek }) : repositories.timesheet.list(userId as string),
});

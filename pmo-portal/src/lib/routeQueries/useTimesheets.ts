import { repositories } from '../repositories';
import { timesheetsKey } from '../timesheetWindow';
import type { TimesheetReviewPageInput } from '../db/timesheets';
export { TIMESHEET_WINDOW_WEEKS, timesheetWeek, timesheetWindowFloor, timesheetVisibleRange } from '../timesheetWindow';

export const timesheetsQuery = (orgId: string | undefined, userId: string | undefined, fromWeek?: string, toWeek?: string) => ({
  queryKey: timesheetsKey(orgId, userId, fromWeek, toWeek),
  queryFn: () => fromWeek
    ? repositories.timesheet.list(userId as string, { fromWeek, ...(toWeek ? { toWeek } : {}) })
    : repositories.timesheet.list(userId as string),
});

export const timesheetReviewQuery = (orgId: string | undefined, userId: string | undefined, input: TimesheetReviewPageInput) => ({
  queryKey: ['timesheets', 'review', orgId, userId, input] as const,
  queryFn: () => repositories.timesheet.listReviewPage(input),
});

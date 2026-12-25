import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { TimesheetReviewPage, TimesheetReviewPageInput, TimesheetWithEntries } from '@/src/lib/db/timesheets';
import { repositories } from '@/src/lib/repositories';
import { TIMESHEET_WINDOW_WEEKS, timesheetVisibleRange, timesheetWindowFloor, timesheetsQuery } from '@/src/lib/routeQueries/useTimesheets';
import { useAuth } from '@/src/auth/useAuth';

/** Default history window for callers that choose an explicit window size. */
const WINDOW_WEEKS = TIMESHEET_WINDOW_WEEKS;

/** Own timesheets. A visible week needs only that week and the previous week for copy. */
export function useTimesheets(enabled = true, windowWeek?: string, windowWeeks: number = WINDOW_WEEKS) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  const visible = windowWeek ? timesheetVisibleRange(windowWeek) : undefined;
  const fromWeek = visible?.fromWeek ?? (windowWeeks !== WINDOW_WEEKS ? timesheetWindowFloor(new Date(), windowWeeks) : undefined);
  const toWeek = visible?.toWeek;
  return useQuery<TimesheetWithEntries[]>({
    ...timesheetsQuery(orgId, userId, fromWeek, toWeek),
    enabled: enabled && Boolean(orgId && userId),
  });
}

/** One page of the read-only organisation review list (RLS scopes it to the HR Officer and Admin). */
export function useTimesheetReviewPage(input: TimesheetReviewPageInput, enabled = true) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  return useQuery<TimesheetReviewPage>({
    queryKey: ['timesheets', 'review', orgId, userId, input],
    queryFn: () => repositories.timesheet.listReviewPage(input),
    enabled: enabled && Boolean(orgId && userId),
    // The last page stays on screen while the next one loads. One linked sheet never stands in for another.
    placeholderData: input.sheetId ? undefined : keepPreviousData,
  });
}

import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns/format';
import { startOfWeek } from 'date-fns/startOfWeek';
import type { TimesheetForReview, TimesheetReviewFilters, TimesheetWithEntries } from '@/src/lib/db/timesheets';
import { repositories } from '@/src/lib/repositories';
import { addDays } from '@/src/lib/reports/months';
import { useAuth } from '@/src/auth/useAuth';

/** Default history window for callers that choose an explicit window size. */
const WINDOW_WEEKS = 12;
const mondayISO = (d: Date) => format(startOfWeek(d, { weekStartsOn: 1 }), 'yyyy-MM-dd');

/** Own timesheets. A visible week needs only that week and the previous week for copy. */
export function useTimesheets(enabled = true, windowWeek?: string, windowWeeks: number = WINDOW_WEEKS) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  const fromWeek = windowWeek ? addDays(windowWeek, -7) : windowWeeks !== WINDOW_WEEKS ? addDays(mondayISO(new Date()), -7 * windowWeeks) : undefined;
  const toWeek = windowWeek;
  return useQuery<TimesheetWithEntries[]>({
    queryKey: fromWeek ? ['timesheets', orgId, userId, 'from', fromWeek, ...(toWeek ? ['to', toWeek] : [])] : ['timesheets', orgId, userId],
    queryFn: () => fromWeek
      ? repositories.timesheet.list(userId as string, { fromWeek, ...(toWeek ? { toWeek } : {}) })
      : repositories.timesheet.list(userId as string),
    enabled: enabled && Boolean(orgId && userId),
  });
}

/** 1124d-rolescreens: org-scoped read-only timesheet review query (RLS scopes to HR Officer / Admin). */
export function useTimesheetsForReview(filters?: TimesheetReviewFilters, enabled = true) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  return useQuery<TimesheetForReview[]>({
    queryKey: ['timesheets', 'review', orgId, userId, filters ?? null],
    queryFn: () => repositories.timesheet.listForReview(filters),
    enabled: enabled && Boolean(orgId && userId),
  });
}

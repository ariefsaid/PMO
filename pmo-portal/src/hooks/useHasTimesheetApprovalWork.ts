import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';
import { POLLED_META, pollWhileActive } from '@/src/lib/activePolling';

// Assignment changes can happen in another session while these observers remain mounted.
const ELIGIBILITY_REFRESH_MS = 60_000;

/**
 * Does the signed-in user have any timesheet to approve or re-open? One narrow row per half, for the
 * rail and phone bar; the approvals page reads the full lists in `useTimesheetApproval` (#2111).
 * Its own module so the rail does not load the approvals data code (#3534).
 */
export function useHasTimesheetApprovalWork(enabled = true) {
  const { currentUser, role } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;

  return useQuery<boolean>({
    queryKey: ['timesheet-approval-work', orgId, userId, role],
    queryFn: () => repositories.timesheet.hasApprovalWork(userId!, role),
    refetchInterval: pollWhileActive(ELIGIBILITY_REFRESH_MS),
    meta: POLLED_META,
    enabled: Boolean(orgId && userId) && enabled,
  });
}

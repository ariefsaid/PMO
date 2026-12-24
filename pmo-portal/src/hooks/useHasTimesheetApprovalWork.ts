import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';
import { pollEligibility } from '@/src/lib/activePolling';

// Assignment changes can happen in another session while these observers remain mounted.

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
    ...pollEligibility(),
    enabled: Boolean(orgId && userId) && enabled,
  });
}

import { useHasTimesheetApprovalWork } from '@/src/hooks/useHasTimesheetApprovalWork';
import { useDecisionStanding } from '@/src/hooks/useWaitingDecisions';

// This narrow shell entry keeps the full waiting-list feature on the Approvals route.
/**
 * Whether to offer the Approvals entry to a login whose role is not on the entry's role list: anyone who can decide anything
 * (`my_decision_standing`: a chain-step role, a pin, a stand-in, a line manager, a warehouse keeper). Standing is a fact about the
 * person, never "something is pending", so the entry does not come and go with the queue. Optimistic while the answer loads or fails.
 */
export function useApprovalsEntryOffered(enabled = true): boolean {
  const standing = useDecisionStanding(enabled);
  // A manager whose only week is approved still has the correction path to reach: the timesheet eligibility read keeps counting it.
  const timesheetWork = useHasTimesheetApprovalWork(enabled);
  return Boolean(standing.data || standing.isPending || standing.isError || timesheetWork.data || timesheetWork.isPending || timesheetWork.isError);
}

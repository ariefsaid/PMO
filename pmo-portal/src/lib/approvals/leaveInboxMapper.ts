import { inboxRows, type ApprovalsInboxRaw } from '@/src/lib/db/approvalsInbox';
import { toLeaveRequestRows } from '@/src/lib/db/leave';

/**
 * The leave arm of `approvals_inbox()` (N7). It sits apart from `inboxShellMappers`, which the rail loads, so the rail does not
 * load the leave request module on every screen (#3534). `inboxMappers` re-exports it.
 */
export const leaveOf = (i: ApprovalsInboxRaw) => toLeaveRequestRows(inboxRows(i, 'leave') as unknown as Parameters<typeof toLeaveRequestRows>[0]);

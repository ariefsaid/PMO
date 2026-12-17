import { inboxFlag, inboxRows, type ApprovalsInboxRaw } from '@/src/lib/db/approvalsInbox';
import { toWaitingDecisionRows } from '@/src/lib/db/waitingDecisions';

/**
 * The `approvals_inbox()` mappers the navigation rail's hooks use (#3534). They sit apart from
 * `inboxMappers` because that module imports every approval kind's data code (material requests,
 * expense claims, acceptances, invoices), and the rail is downloaded on every signed-in screen.
 */
export const waitingDecisionsOf = (i: ApprovalsInboxRaw) => toWaitingDecisionRows(inboxRows(i, 'decisions') as unknown as Parameters<typeof toWaitingDecisionRows>[0]);
export const decisionStandingOf = (i: ApprovalsInboxRaw) => inboxFlag(i, 'standing', 'standing');

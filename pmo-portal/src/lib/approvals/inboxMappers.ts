import { AppError } from '@/src/lib/appError';
import { INBOX_ROW_CAP } from './inboxKey';
import { inboxFlag, inboxRows, type ApprovalsInboxRaw } from '@/src/lib/db/approvalsInbox';
import { toWaitingSteps } from '@/src/lib/db/materialRequests';
import { sortAcceptancesAwaiting } from '@/src/lib/db/workOrderAcceptances';
import { toMedicalReleaseRows } from '@/src/lib/db/medicalRelease';
import { finishAwaitingApproval, finishReopenableApproved, type TimesheetApprovalViewerRole } from '@/src/lib/db/timesheetTransition';
import { attachRawApprovalRoutes } from '@/src/lib/db/approvalRoutes';
import { expenseClaimsAwaitingFromRaw } from '@/src/lib/db/expenseClaims';
import { toSalesInvoiceRow } from '@/src/lib/db/revenue';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import type { listAwaitingImprest } from '@/src/lib/db/imprest';
import type { PushNeedingAttention } from '@/src/lib/db/timesheetPush';

/**
 * N7: each kind's rows out of the one `approvals_inbox()` read, shaped exactly as that kind's own list read returned them.
 * The page's own filters (who may decide what) still run on the result; these only map.
 */
// The rail reads these two, so they live apart from the feature mappers below (#3534).
export { waitingDecisionsOf, decisionStandingOf } from './inboxShellMappers';
export const waitingStepsOf = (i: ApprovalsInboxRaw) => toWaitingSteps(inboxRows(i, 'material') as unknown as Parameters<typeof toWaitingSteps>[0]);
export const acceptancesOf = (i: ApprovalsInboxRaw) => sortAcceptancesAwaiting(inboxRows(i, 'acceptances') as unknown as Parameters<typeof sortAcceptancesAwaiting>[0]);
export const medicalOf = (i: ApprovalsInboxRaw) => toMedicalReleaseRows(inboxRows(i, 'medical') as unknown as Parameters<typeof toMedicalReleaseRows>[0]);
export const medicalCanEnterOf = (i: ApprovalsInboxRaw) => inboxFlag(i, 'medicalCanEnter', 'medical');

export const timesheetsAwaitingOf = (i: ApprovalsInboxRaw, selfId: string, role: TimesheetApprovalViewerRole | null) =>
  finishAwaitingApproval(inboxRows(i, 'timesheets') as unknown as Parameters<typeof finishAwaitingApproval>[0], selfId, role);
export const reopenableOf = (i: ApprovalsInboxRaw, selfId: string, role: TimesheetApprovalViewerRole | null) =>
  finishReopenableApproved(inboxRows(i, 'reopenable') as unknown as Parameters<typeof finishReopenableApproved>[0], selfId, role);

export const pushesNeedingAttentionOf = (i: ApprovalsInboxRaw) => inboxRows(i, 'pushes') as unknown as PushNeedingAttention[];

export const requestedProcurementsOf = (i: ApprovalsInboxRaw): ProcurementWithRefs[] =>
  attachRawApprovalRoutes(inboxRows(i, 'procurements') as { id: string }[], inboxRows(i, 'procurementRoutes', 'procurements')) as unknown as ProcurementWithRefs[];
/** A list that may be cut is refused here, and the page reads it for itself in full (`useInboxQueryFn`): the oldest record must be reachable. */
const wholeRows = (i: ApprovalsInboxRaw, kind: 'expenses' | 'imprestPlans' | 'imprestReplenishments', failedAs: string = kind) => {
  const rows = inboxRows(i, kind, failedAs);
  if (rows.length >= INBOX_ROW_CAP) throw new AppError(`Approvals inbox: ${kind} cut at ${INBOX_ROW_CAP}`, 'PGRST103');
  return rows;
};
export const expenseClaimsAwaitingOf = (i: ApprovalsInboxRaw) => {
  return expenseClaimsAwaitingFromRaw(wholeRows(i, 'expenses'), inboxRows(i, 'expenseRoutes', 'expenses'));
};
export const imprestAwaitingOf = (i: ApprovalsInboxRaw) => ({
  plans: wholeRows(i, 'imprestPlans', 'imprest'),
  replenishments: wholeRows(i, 'imprestReplenishments', 'imprest'),
}) as unknown as Awaited<ReturnType<typeof listAwaitingImprest>>;
/** Native mode lists the PMO-native drafts only; an Odoo-owned revenue tier lists every unpaired draft (the page narrows it further). */
export const draftInvoicesOf = (i: ApprovalsInboxRaw, nativeOnly: boolean) =>
  inboxRows(i, 'invoices').filter((row) => !nativeOnly || row.pmo_native === true).map(toSalesInvoiceRow);

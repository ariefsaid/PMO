/** Timesheet repository contract. */
import type { saveTimesheetWeek } from '@/src/lib/db/timesheets';
import type {
  reopenTimesheet,
  attestTimesheetNoErpDocument,
  listReopenableApprovedTimesheets,
  hasTimesheetApprovalWork,
} from '@/src/lib/db/timesheetTransition';
import type { listPushesNeedingAttention, confirmEmployeeLink, getPushState } from '@/src/lib/db/timesheetPush';
import type {
  TimesheetForReview,
  TimesheetReviewFilters,
  TimesheetReviewPage,
  TimesheetReviewPageInput,
  TimesheetRow,
  TimesheetWithEntries,
} from '@/src/lib/db/timesheets';
import type { getTimesheetApprovalRoute } from '@/src/lib/db/timesheetApprovalRoute';
import type { TimesheetApprovalViewerRole, TimesheetAwaitingApproval } from '@/src/lib/db/timesheetTransition';
import type { EntryUpsert } from '@/src/lib/timesheet-edit';

export interface TimesheetRepository {
  saveWeek: typeof saveTimesheetWeek;
  reopen: typeof reopenTimesheet;
  attestNoErpDocument: typeof attestTimesheetNoErpDocument;
  listReopenableApproved: typeof listReopenableApprovedTimesheets;
  /** Existence-only: is there a sheet this user could approve or re-open (rail badge)? */
  hasApprovalWork: typeof hasTimesheetApprovalWork;
  /** fix-waiting item 3: who ONE visible Submitted sheet waits for (server-computed route facts). */
  getApprovalRoute: typeof getTimesheetApprovalRoute;
  listPushesNeedingAttention: typeof listPushesNeedingAttention;
  confirmEmployeeLink: typeof confirmEmployeeLink;
  getPushState: typeof getPushState;

  /** Own timesheets; optional Monday ISO bounds are applied on the server. */
  list(userId: string, opts?: { fromWeek?: string; toWeek?: string }): Promise<TimesheetWithEntries[]>;
  /** 1124d-rolescreens: read-only org timesheet list for HR Officer / Admin review. */
  listForReview(filters?: TimesheetReviewFilters): Promise<TimesheetForReview[]>;
  /** One page of that list, filtered and counted by the database. `listForReview` stays for the export. */
  listReviewPage(input: TimesheetReviewPageInput): Promise<TimesheetReviewPage>;
  createDraft(weekStartDate: string, userId: string): Promise<TimesheetRow>;
  upsertEntries(entries: EntryUpsert[]): Promise<void>;
  deleteEntry(entry: string | import('@/src/lib/db/timesheets').TimesheetEntryDelete): Promise<void>;
  submit(id: string): Promise<void>;
  approve(id: string, notes?: string): Promise<void>;
  reject(id: string, notes?: string): Promise<void>;
  listAwaitingApproval(
    selfId: string,
    viewerRole: TimesheetApprovalViewerRole | null,
  ): Promise<TimesheetAwaitingApproval[]>;
  /** P3b (FR-TSP-005/041): push an already-APPROVED sheet to the org's external system. A no-op when
   *  the org does not employ one for `timesheets` — never a rejection (the approval already committed). */
  pushApproved(timesheetId: string): Promise<void>;
}

import type { TimesheetForReview } from '@/src/lib/db/timesheets';
import { textMatches } from './listSearch';

export const TIMESHEET_REVIEW_LIST_ID = 'timesheet-review';

export function timesheetReviewSearchMatches(sheet: TimesheetForReview, query: string): boolean {
  return textMatches([
    sheet.owner?.full_name,
    sheet.week_start_date,
    ...sheet.entries.map((entry) => entry.project?.name),
    ...sheet.entries.flatMap((entry) => [entry.work_order?.wo_number, entry.work_order?.title]),
    sheet.status,
  ], query);
}

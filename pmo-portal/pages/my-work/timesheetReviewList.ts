import type { TFunction } from 'i18next';
import type { TimesheetForReview } from '@/src/lib/db/timesheets';
import type { ListBaseline, ListFilterOption, ListSortSpec } from './listBaseline';
import { textMatches } from './listBaseline';

export const TIMESHEET_REVIEW_LIST_ID = 'timesheet-review';

export function timesheetHours(sheet: TimesheetForReview): number {
  return sheet.entries.reduce((sum, entry) => sum + Number(entry.hours || 0), 0);
}

export function timesheetProjectNames(sheet: TimesheetForReview): string[] {
  return [...new Set(sheet.entries.map((entry) => entry.project?.name).filter((name): name is string => Boolean(name)))];
}

export function timesheetReviewSearchMatches(sheet: TimesheetForReview, query: string): boolean {
  return textMatches([
    sheet.owner?.full_name,
    sheet.week_start_date,
    ...timesheetProjectNames(sheet),
    ...sheet.entries.flatMap((entry) => [entry.work_order?.wo_number, entry.work_order?.title]),
    sheet.status,
  ], query);
}

export function timesheetReviewSorts(t: TFunction): ListSortSpec<TimesheetForReview>[] {
  return [
    { key: 'week_start_date', label: t('timesheets:review.week', 'Week'), kind: 'date', value: (s) => s.week_start_date },
    { key: 'person', label: t('timesheets:review.person', 'Person'), kind: 'text', value: (s) => s.owner?.full_name },
    { key: 'hours', label: t('timesheets:review.hours', 'Hours'), kind: 'number', value: timesheetHours },
    { key: 'status', label: t('timesheets:review.status', 'Status'), kind: 'text', value: (s) => s.status },
  ];
}

export function timesheetReviewBaseline(input: {
  t: TFunction;
  people: readonly ListFilterOption[];
  projects: readonly ListFilterOption[];
}): ListBaseline<TimesheetForReview> {
  const { t, people, projects } = input;
  return {
    listId: TIMESHEET_REVIEW_LIST_ID,
    title: t('timesheets:review.title', 'Timesheet review'),
    search: {
      label: t('timesheets:review.search', 'Search timesheets'),
      fields: ['person', 'week', 'project', 'work order', 'status'],
      where: 'client',
      matches: timesheetReviewSearchMatches,
    },
    views: [{ key: 'all', label: t('timesheets:review.views.all', 'All timesheets') }],
    filters: [
      { key: 'period', label: t('timesheets:review.period', 'Period'), control: 'date-range', where: 'client' },
      { key: 'project', label: t('timesheets:review.project', 'Project'), control: 'select', where: 'client', options: projects },
      { key: 'person', label: t('timesheets:review.person', 'Person'), control: 'select', where: 'client', options: people },
    ],
    sorts: timesheetReviewSorts(t),
    defaultSort: { key: 'week_start_date', dir: 'desc' },
    groups: [
      { key: 'person', label: t('timesheets:review.person', 'Person'), of: (s) => s.owner?.full_name ?? s.user_id },
      { key: 'project', label: t('timesheets:review.project', 'Project'), of: (s) => timesheetProjectNames(s).join(', ') || t('timesheets:review.noProject', 'No project') },
      { key: 'status', label: t('timesheets:review.status', 'Status'), of: (s) => s.status },
    ],
    defaultGroup: null,
    layouts: [{ layout: 'table', label: t('projects.view.table', 'Table') }],
    newAction: null,
    export: { entity: t('timesheets:review.title', 'Timesheet review'), fields: ['person', 'week_start_date', 'projects', 'hours', 'status'] },
    import: { entity: null, reason: 'Review rows are authoritative timesheet submissions, not input rows.' },
    columns: {
      fields: ['person', 'week_start_date', 'projects', 'hours', 'status'],
      hideable: ['person', 'projects', 'hours', 'status'],
    },
    exceptions: [
      { control: 'new', reason: 'HR review is read-only; timesheets are created on My time.' },
      { control: 'layout', reason: 'This role-gated review has one table; each row opens the authoritative week detail.' },
    ],
  };
}


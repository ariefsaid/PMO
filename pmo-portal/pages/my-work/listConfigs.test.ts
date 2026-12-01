import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import type { MyTask } from '@/src/lib/db/tasks';
import type { TimesheetForReview } from '@/src/lib/db/timesheets';
import type { UserViewListRow } from '@/src/lib/db/userViews';
import { baselineGaps, type ListFilterOption } from './listBaseline';
import { myTasksBaseline, myTaskSearchMatches } from './myTasksList';
import { expenseClaimSearchMatches, expenseClaimsBaseline } from './expenseClaimsList';
import { imprestFloatsBaseline, imprestSearchMatches } from './imprestFloatsList';
import { materialRequestSearchMatches, materialRequestsBaseline } from './materialRequestsList';
import { timesheetReviewBaseline, timesheetReviewSearchMatches } from './timesheetReviewList';
import { myViewSearchMatches, myViewsBaseline } from './myViewsList';

const t = ((key: string, fallback?: string) => fallback ?? key) as TFunction;
const emptyOptions: ListFilterOption[] = [];

describe('the page-owned baseline describes all collection controls', () => {
  it('gives every collection a search, a useful view, filter, sort, group, columns, export, and an import reason', () => {
    const baselines = [
      myTasksBaseline({ t, today: '2026-12-01', tasks: [] }),
      expenseClaimsBaseline(t),
      imprestFloatsBaseline({ t, projects: emptyOptions, custodians: emptyOptions }),
      materialRequestsBaseline({ t, statuses: emptyOptions, workOrders: emptyOptions }),
      timesheetReviewBaseline({ t, people: emptyOptions, projects: emptyOptions }),
      myViewsBaseline({ t, currentUserId: 'user-1' }),
    ];

    for (const baseline of baselines) {
      expect(baseline.search?.fields.length, `${baseline.listId} search fields`).toBeGreaterThan(0);
      expect(baseline.views.length, `${baseline.listId} preset views`).toBeGreaterThan(0);
      expect(baseline.filters.length, `${baseline.listId} filters`).toBeGreaterThan(0);
      expect(baseline.sorts.length, `${baseline.listId} sorts`).toBeGreaterThan(0);
      expect(baseline.groups.length, `${baseline.listId} group choices`).toBeGreaterThan(0);
      expect(baseline.columns?.fields.length, `${baseline.listId} columns`).toBeGreaterThan(0);
      expect(baseline.export.fields?.length, `${baseline.listId} export fields`).toBeGreaterThan(0);
      expect(baseline.import.reason, `${baseline.listId} import exception`).toBeTruthy();
      expect(baselineGaps(baseline), `${baseline.listId} unexplained baseline gaps`).toEqual([]);
    }
  });

  it('keeps the due-this-week drill semantics: Done tasks pass; open tasks need a due date by Sunday', () => {
    const baseline = myTasksBaseline({ t, today: '2026-12-01', tasks: [] });
    const dueThisWeek = baseline.filters.find((filter) => filter.key === 'dueThisWeek');
    const passes = dueThisWeek?.passes;
    expect(passes).toBeDefined();
    expect(passes?.({ status: 'Done', end_date: null } as MyTask, 'on')).toBe(true);
    expect(passes?.({ status: 'In Progress', end_date: '2026-12-06' } as MyTask, 'on')).toBe(true);
    expect(passes?.({ status: 'In Progress', end_date: '2026-12-07' } as MyTask, 'on')).toBe(false);
    expect(passes?.({ status: 'In Progress', end_date: null } as MyTask, 'on')).toBe(false);
  });

  it('orders task project groups by worst overdue task, then soonest dated task, with undated last', () => {
    const tasks = [
      { project_id: 'p-a', project_name: 'Site A', end_date: '2026-11-30', status: 'In Progress' },
      { project_id: 'p-b', project_name: 'Site B', end_date: '2026-11-29', status: 'To Do' },
      { project_id: 'p-c', project_name: 'Site C', end_date: '2026-12-02', status: 'To Do' },
      { project_id: 'p-d', project_name: 'Site D', end_date: null, status: 'To Do' },
    ] as MyTask[];
    const project = myTasksBaseline({ t, today: '2026-12-01', tasks }).groups.find((group) => group.key === 'project');
    expect(project?.order).toEqual(['Site B', 'Site A', 'Site C', 'Site D']);
  });
});

describe('page search matches the named fields', () => {
  it('finds a task by its contractual project name', () => {
    expect(myTaskSearchMatches({ name: 'Pour slab', project_name: 'Site A', project_contractual_name: 'North River', work_order_name: null } as MyTask, 'river')).toBe(true);
  });

  it('finds an expense by its number or title, not unrelated row data', () => {
    const row = { claim_number: 'CL-3287', title: 'Pump hire', claimant: { full_name: 'Rin' } } as never;
    expect(expenseClaimSearchMatches(row, 'cl-3287')).toBe(true);
    expect(expenseClaimSearchMatches(row, 'pump')).toBe(true);
    expect(expenseClaimSearchMatches(row, 'Rin')).toBe(false);
  });

  it('finds Site cash by its joined project or custodian', () => {
    const row = { project: { name: 'River bridge' }, custodian: { full_name: 'Kai' } } as never;
    expect(imprestSearchMatches(row, 'bridge')).toBe(true);
    expect(imprestSearchMatches(row, 'kai')).toBe(true);
  });

  it('finds a material request by its work order number or title', () => {
    const row = { number: 'MR-3287', workOrder: { wo_number: 'WO-41', title: 'East slab' } } as never;
    expect(materialRequestSearchMatches(row, 'WO-41')).toBe(true);
    expect(materialRequestSearchMatches(row, 'east')).toBe(true);
  });

  it('finds a reviewed timesheet by owner or joined work order', () => {
    const sheet = {
      owner: { full_name: 'Kai' }, week_start_date: '2031-01-06', status: 'Approved',
      entries: [{ hours: 5, project: { name: 'East site' }, work_order: { wo_number: 'WO-41', title: 'Concrete' } }],
    } as unknown as TimesheetForReview;
    expect(timesheetReviewSearchMatches(sheet, 'kai')).toBe(true);
    expect(timesheetReviewSearchMatches(sheet, 'concrete')).toBe(true);
  });

  it('finds a saved view by name, description, owner, or shared scope label', () => {
    const view = { name: 'Late tasks', description: 'Due this month', user_id: 'other', scope: 'shared_org' } as UserViewListRow;
    expect(myViewSearchMatches(view, 'late', 'self', t)).toBe(true);
    expect(myViewSearchMatches(view, 'month', 'self', t)).toBe(true);
    expect(myViewSearchMatches(view, 'teammate', 'self', t)).toBe(true);
    expect(myViewSearchMatches(view, 'organisation', 'self', t)).toBe(true);
  });
});

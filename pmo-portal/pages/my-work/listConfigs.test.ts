import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import type { MyTask } from '@/src/lib/db/tasks';
import type { TimesheetForReview } from '@/src/lib/db/timesheets';
import type { UserViewListRow } from '@/src/lib/db/userViews';
import { normalizeListSearch, textMatches } from './listSearch';
import { myTaskSearchMatches } from './myTasksList';
import { expenseClaimSearchMatches } from './expenseClaimsList';
import { imprestSearchMatches } from './imprestFloatsList';
import { materialRequestSearchMatches, waitingMaterialRequestSearchMatches } from './materialRequestsList';
import { timesheetReviewSearchMatches } from './timesheetReviewList';
import { myViewSearchMatches } from './myViewsList';

const t = ((key: string, fallback?: string) => fallback ?? key) as TFunction;

describe('list search text', () => {
  it('trims and case-folds a query before matching', () => {
    expect(normalizeListSearch('  River  ')).toBe('river');
    expect(textMatches(['North River'], ' RIVER ')).toBe(true);
    expect(textMatches(['North River'], 'coast')).toBe(false);
  });

  it('matches all rows for a blank query and ignores missing fields', () => {
    expect(textMatches([null, undefined], ' ')).toBe(true);
    expect(textMatches([null, undefined], 'river')).toBe(false);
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

  it('finds a material request by its work order number or title in both views', () => {
    const row = { number: 'MR-3287', workOrder: { wo_number: 'WO-41', title: 'East slab' } } as never;
    expect(materialRequestSearchMatches(row, 'WO-41')).toBe(true);
    expect(waitingMaterialRequestSearchMatches(row, 'east')).toBe(true);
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

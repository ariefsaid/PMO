import { describe, expect, it } from 'vitest';
import { validateTimesheetSpk } from '../timesheetSpkRequirement';

describe('timesheet work-order requirement', () => {
  const rows = [
    { rowId: 'one', projectId: 'p1', attribution: { workOrderId: null, disciplineId: null } },
    { rowId: 'two', projectId: 'p1', attribution: { workOrderId: 'w1', disciplineId: null } },
    { rowId: 'internal', projectId: 'p2', attribution: { workOrderId: null, disciplineId: null } },
  ];
  it('marks only the missing work order on a project with any linked orders', () => {
    expect(validateTimesheetSpk(rows, { p1: 'required', p2: 'optional' })).toEqual({ missing: ['one'], unavailable: false });
  });
  it('fails closed while requirements are loading or failed', () => {
    expect(validateTimesheetSpk(rows, { p1: 'unknown', p2: 'optional' })).toEqual({ missing: [], unavailable: true });
    expect(validateTimesheetSpk(rows, {})).toEqual({ missing: [], unavailable: true });
  });
  it('allows internal project rows without work orders', () => {
    expect(validateTimesheetSpk([rows[2]], { p2: 'optional' })).toEqual({ missing: [], unavailable: false });
  });
});

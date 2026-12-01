import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import { groupListBlockRows, queryListBlockRows } from '@/src/lib/listBlock/listBlockConfig';
import { billingBoardListBlockConfig } from './billingBoardListConfig';
import type { BoardRow } from '@/src/lib/billingBoard';

const t = ((key: string, fallback?: string) => fallback ?? key) as unknown as TFunction;

const claim = (over: Partial<BoardRow> & { claimId: string }): BoardRow => ({
  projectId: 'p-1', projectName: 'Northwind ERP', workOrderId: null, woNumber: null,
  claimCreatedAt: '2026-11-01', claimValue: '1000.00', currency: 'IDR', stepCount: 2, stepsDone: 1,
  currentPosition: 1, currentName: 'Senior review', ownerRole: 'finance_manager', startedOn: '2026-11-02',
  lastCompletedOn: null, dueOn: null, allDone: false, today: '2026-12-01', ...over,
});

const rows = [
  claim({ claimId: 'c1', projectName: 'Northwind ERP', woNumber: 'WO-12' }),
  claim({ claimId: 'c2', projectName: 'Garuda depot', woNumber: null, currentName: 'Invoiced', allDone: true }),
];

const config = (over: Partial<Parameters<typeof billingBoardListBlockConfig>[0]> = {}) => billingBoardListBlockConfig({
  t,
  rows,
  projectId: '',
  projectOptions: [{ value: 'p-1', label: 'Northwind ERP' }],
  steps: ['Senior review', 'Invoiced', ''],
  search: '',
  truncated: false,
  ...over,
});

describe('billing board list config (floor)', () => {
  it('keeps the project picker with an all-projects option', () => {
    const project = config().filters[0];
    expect(project.key).toBe('project');
    expect(project.kind).toBe('reference');
    expect(project.options?.map((option) => option.value)).toEqual(['All', 'p-1']);
    expect(config({ projectId: 'p-1' }).filters[0].value).toBe('p-1');
  });

  it('finds a claim by its project name or work-order number', () => {
    expect(queryListBlockRows(rows, config().search, 'wo-12').map((row) => row.claimId)).toEqual(['c1']);
    expect(queryListBlockRows(rows, config().search, 'garuda').map((row) => row.claimId)).toEqual(['c2']);
  });

  it('groups by the claim’s current step, in the board’s own step order, empty steps included', () => {
    const grouped = groupListBlockRows(rows, config().groups, 'step');
    // A step with nothing in it still gets a heading (the board's own "nothing waiting here").
    expect(grouped.map((group) => group.key)).toEqual(['Senior review', 'Invoiced', '']);
    expect(grouped[1].rows).toEqual([]);
    expect(grouped[2].rows.map((row) => row.claimId)).toEqual(['c2']);
  });

  it('states the baseline controls a board does without, each with its reason', () => {
    const exceptions = config().exceptions ?? [];
    expect(exceptions.map((exception) => exception.control)).toEqual(['sort', 'columns', 'export', 'import']);
    for (const exception of exceptions) expect(exception.reason.length).toBeGreaterThan(20);
  });

  it('offers no table layout: a board is the layout', () => {
    expect(config().layouts?.map((layout) => layout.value)).toEqual(['board']);
    expect(config().columns).toEqual([]);
  });
});

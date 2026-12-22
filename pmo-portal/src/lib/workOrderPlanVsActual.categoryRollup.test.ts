import { describe, it, expect } from 'vitest';
import { categoryBreakdownFromRollup, costLineKey, UNALLOCATED_CATEGORY_ID, UNCLASSIFIED_CATEGORY_ID, type CostAmountLine } from './workOrderPlanVsActual';

const line = (extra: Partial<CostAmountLine>): CostAmountLine => ({
  source: 'expense_claim', recordId: 'r1', projectId: 'p1', workOrderId: 'w1', disciplineId: null, occurredOn: '2026-12-01',
  reference: null, currency: 'IDR', amount: '10.00', reason: 'counted', quantity: null, quantityUnit: null, personId: null, ...extra,
});

describe('MP3.12 categoryBreakdownFromRollup', () => {
  const rollup = {
    categories: [{ id: 'mat', name: 'Materials', archived: false, plan: '200.00', actual: '150.00' },
                 { id: 'arc', name: 'Archived', archived: true, plan: null, actual: '5.00' }],
    uncategorised: { actual: null },
    unallocated: { plan: '300.00' },
    lines: [{ source: 'expense_claim', recordId: 'r1', categoryId: 'mat' }],
  };

  it('takes each category as the database classified it, then Uncategorised, then Unallocated', () => {
    const b = categoryBreakdownFromRollup(rollup, []);
    expect(b.rows).toEqual([
      { id: 'mat', name: 'Materials', plan: '200.00', actual: '150.00', kind: 'category' },
      { id: 'arc', name: 'Archived', plan: null, actual: '5.00', kind: 'category', archived: true },
      { id: UNCLASSIFIED_CATEGORY_ID, name: null, plan: null, actual: null, kind: 'unclassified' },
      { id: UNALLOCATED_CATEGORY_ID, name: null, plan: '300.00', actual: null, kind: 'unallocated' },
    ]);
  });

  it('gives a line the category the database names for its record, and none otherwise', () => {
    const named = line({ recordId: 'r1' });
    const other = line({ recordId: 'r2' });
    const aggregated = line({ source: 'timesheet_entry', recordId: null });
    const b = categoryBreakdownFromRollup(rollup, [named, other, aggregated]);
    expect(b.lineCategoryIds[costLineKey(named)]).toBe('mat');
    expect(b.lineCategoryIds[costLineKey(other)]).toBeNull();
    expect(b.lineCategoryIds[costLineKey(aggregated)]).toBeNull();
  });

  it('adds no Uncategorised or Unallocated row the database did not return', () => {
    const b = categoryBreakdownFromRollup({ ...rollup, uncategorised: null, unallocated: null }, []);
    expect(b.rows.map((r) => r.id)).toEqual(['mat', 'arc']);
  });
});

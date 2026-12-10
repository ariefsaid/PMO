import { describe, expect, it } from 'vitest';
import { buildWorkOrderProgressCurve } from './workOrderProgressCurve';

describe('buildWorkOrderProgressCurve', () => {
  it('builds a date-sorted plan and cumulative confirmed progress series', () => {
    const curve = buildWorkOrderProgressCurve({
      start_date: '2026-01-01',
      end_date: '2026-01-31',
      as_of: '2026-01-25',
      allocations: [{ boq_item_id: 'pipe', quantity: 100 }],
      items: [{ id: 'pipe', rate: 10 }],
      acceptances: [
        { acceptance_date: '2026-01-20', status: 'Confirmed', lines: [{ boq_item_id: 'pipe', quantity: 20 }] },
        { acceptance_date: '2026-01-05', status: 'Draft', lines: [{ boq_item_id: 'pipe', quantity: 90 }] },
        { acceptance_date: '2026-01-10', status: 'Confirmed', lines: [{ boq_item_id: 'pipe', quantity: 10 }] },
      ],
    });

    expect(curve.points.map(({ date, planned, actual }) => ({ date, planned, actual }))).toEqual([
      { date: '2026-01-01', planned: 0, actual: 0 },
      { date: '2026-01-10', planned: 30, actual: 10 },
      { date: '2026-01-20', planned: 63.33, actual: 30 },
      { date: '2026-01-25', planned: 80, actual: 30 },
      { date: '2026-01-31', planned: 100, actual: null },
    ]);
  });

  it('returns an empty series without a dated plan', () => {
    expect(buildWorkOrderProgressCurve({
      start_date: null,
      end_date: null,
      as_of: '2026-01-25',
      allocations: [{ boq_item_id: 'pipe', quantity: 100 }],
      items: [{ id: 'pipe', rate: 10 }],
      acceptances: [],
    }).points).toEqual([]);
  });
});

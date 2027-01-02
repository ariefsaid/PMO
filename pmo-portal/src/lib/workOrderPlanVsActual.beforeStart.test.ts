import { describe, expect, it } from 'vitest';
import { categoryBreakdownFromRollup, earlierLabour, isEarlierLabour, rollupProject, type CostAmountLine, type PvaWorkOrder } from './workOrderPlanVsActual';

/** Labour in project cost: labour from the start date is cost, labour before it is named on one line and adds to no total. */
const wo = (id: string): PvaWorkOrder => ({ id, woNumber: id, title: id, status: 'Issued', currency: 'IDR', revenue: '0.00', revenueComplete: true });
let seq = 0;
const line = (extra: Partial<CostAmountLine>): CostAmountLine => ({
  source: 'vendor_bill', recordId: `r${++seq}`, projectId: 'p1', workOrderId: null, disciplineId: null, occurredOn: '2026-11-03',
  reference: null, currency: 'IDR', amount: '0.00', reason: 'counted', quantity: null, quantityUnit: null, personId: null, ...extra,
});
const hours = (workOrderId: string | null, amount: string | null, quantity: number, extra: Partial<CostAmountLine> = {}) => line({
  source: 'timesheet_entry', workOrderId, amount, quantity, quantityUnit: 'hours', personId: 'u1', labourClassId: amount === null ? null : 'direct',
  currency: amount === null ? null : 'IDR', reason: amount === null ? 'no-rate' : 'counted', ...extra,
});
const run = (workOrders: PvaWorkOrder[], lines: CostAmountLine[]) => rollupProject({ workOrders, lines, plans: [], split: null, restricted: false, projectRevenue: null });
const cents = (v: string | null) => Math.round(Number(v) * 100);

describe('project cost with labour from the start date', () => {
  // By hand. Work order A: bill 1,000.00 and labour 400.00 = 1,400.00. B: labour 600.00. C: bill 500.00.
  // Shared: a bill 200.00 and hours without a work order 50.00 = 250.00. Not assigned: a purchase 75.00.
  // Labour before the start date: A 300.00 (6 h), B 90.00 (2 h), no work order 10.00 (1 h) = 400.00 and 9 h.
  const lines = [
    line({ workOrderId: 'A', amount: '1000.00' }), hours('A', '400.00', 8), hours('A', '300.00', 6, { beforeStart: true }),
    hours('B', '600.00', 12), hours('B', '90.00', 2, { beforeStart: true }),
    line({ workOrderId: 'C', amount: '500.00' }),
    line({ amount: '200.00' }), hours(null, '50.00', 1), hours(null, '10.00', 1, { beforeStart: true }),
    line({ source: 'purchase_balance', amount: '75.00', reason: 'unassigned' }),
  ];
  const r = run([wo('A'), wo('B'), wo('C')], lines);

  it('leaves the earlier labour out of every cost figure, and the work orders add up to the project cost', () => {
    expect(r.workOrders.map((f) => f.direct)).toEqual(['1400.00', '600.00', '500.00']);
    expect(r.workOrders.map((f) => f.allocated)).toEqual(['140.00', '60.00', '50.00']);
    const [total] = r.totals;
    expect(total).toMatchObject({ currency: 'IDR', direct: '2500.00', notAssigned: '75.00', total: '2825.00' });
    // non-labour 1,775.00 + labour from the start date 1,050.00
    expect(cents(total.total)).toBe(177500 + 105000);
    expect(r.workOrders.reduce((sum, f) => sum + cents(f.direct) + cents(f.allocated), 0) + cents(total.notAssigned)).toBe(282500);
    expect(r.workOrders[0].directBySource.timesheet_entry).toBe('400.00');
    expect(r.workOrders[0].directByCategory.labour).toBe('400.00');
    expect(r.disciplines.reduce((sum, d) => sum + cents(d.direct), 0)).toBe(250000);
  });

  it('keeps the earlier hours in the crew hours and in the hours by class of a work order', () => {
    expect(r.workOrders.map((f) => f.crewHours)).toEqual([14, 14, 0]);
    expect(r.hours?.crewHours).toBe(30);
    expect(r.workOrders[0].labour).toEqual([{ classId: 'direct', hours: 14, amount: '700.00' }]);
  });

  it('gives the earlier labour of the project and of one work order', () => {
    expect(earlierLabour(lines)).toEqual({ hours: 9, unpricedHours: 0, amount: '400.00', currency: 'IDR' });
    expect(earlierLabour(r.workOrders[0].lines)).toEqual({ hours: 6, unpricedHours: 0, amount: '300.00', currency: 'IDR' });
    expect(earlierLabour(r.workOrders[2].lines)).toBeNull();
  });
});

describe('earlierLabour', () => {
  it('is null when nothing is before the start date', () => {
    expect(earlierLabour([hours('A', '400.00', 8), line({ amount: '5.00' })])).toBeNull();
  });

  it('has no amount when any earlier hour has no rate, and still names the hours', () => {
    expect(earlierLabour([hours('A', '300.00', 270, { beforeStart: true }), hours(null, null, 40, { beforeStart: true }), hours('A', null, 5)]))
      .toEqual({ hours: 310, unpricedHours: 40, amount: null, currency: 'IDR' });
  });

  it('reads a Project Manager\'s grouped money and hours-only rows once each', () => {
    expect(earlierLabour([
      hours('A', '300.00', 0, { recordId: null, quantity: null, labourClassId: null, beforeStart: true }),
      hours('A', null, 6, { recordId: null, reason: 'hours-only', beforeStart: true }),
      line({ source: 'headcount_day', workOrderId: 'A', recordId: null, amount: '20.00', beforeStart: true }),
    ])).toEqual({ hours: 6, unpricedHours: 0, amount: '320.00', currency: 'IDR' });
  });

  it('leaves out hours on a timesheet that nobody has approved', () => {
    const draft = hours('A', null, 8, { reason: 'not-posted', beforeStart: true });
    expect(isEarlierLabour(draft)).toBe(false);
    expect(earlierLabour([draft])).toBeNull();
  });
});

describe('labour groups without a class', () => {
  it('shows a Project Manager\'s timesheet money without a class on the one line for all classes', () => {
    const r = run([wo('A')], [hours('A', '400.00', 0, { recordId: null, quantity: null, labourClassId: null }), hours('A', null, 8, { recordId: null, reason: 'hours-only' })]);
    expect(r.workOrders[0].direct).toBe('400.00');
    expect(r.workOrders[0].crewHours).toBe(8);
    expect(r.workOrders[0].labour).toEqual([{ classId: null, hours: null, amount: '400.00', withTimesheets: true }]);
  });

  it('names one key per side of the start date', () => {
    const now = hours('A', '400.00', 0, { recordId: null, occurredOn: null, labourClassId: null });
    const breakdown = categoryBreakdownFromRollup({ categories: [], lines: [] } as never, [now, { ...now, beforeStart: true }]);
    expect(Object.keys(breakdown.lineCategoryIds)).toHaveLength(2);
  });
});

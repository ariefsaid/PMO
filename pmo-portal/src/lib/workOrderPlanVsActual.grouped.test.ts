import { describe, expect, it, vi } from 'vitest';
import { parseCostAmountRows, type CostAmountRow } from './db/workOrderFinance';
import { projectEarnedBilled, type EarnedAggregate } from './earnedBilledProfit';
import { moneyText, moneyUnits } from './projectFinances';
import { rollupProject, type CostReason, type ProjectRollup, type PvaWorkOrder, type SplitPercent } from './workOrderPlanVsActual';

/**
 * The Finance report reads cost sums, not cost rows (migration 3300). The sums go through the parser and the roll-up of the
 * project page, so every figure of the report must be the figure of the rows. Made-up data.
 */
vi.mock('@/src/lib/supabase/client', () => ({ supabase: {} }));

type KeyPart = 'source' | 'project_id' | 'work_order_id' | 'discipline_id' | 'currency' | 'reason' | 'quantity_unit' | 'labour_class_id' | 'before_start' | 'no amount';
/** The grouping of `project_plan_actual_sources` in 3300. */
const KEY: readonly KeyPart[] = ['source', 'project_id', 'work_order_id', 'discipline_id', 'currency', 'reason', 'quantity_unit', 'labour_class_id', 'before_start', 'no amount'];
const part = (row: CostAmountRow, key: KeyPart) => (key === 'no amount' ? row.amount === null : row[key] ?? null);

/** The rows as the database groups them: one record id of the group, no date, reference or person. `without` leaves one part out of the key. */
function grouped(rows: readonly CostAmountRow[], without?: KeyPart): CostAmountRow[] {
  const groups = new Map<string, CostAmountRow[]>();
  for (const row of rows) {
    const key = JSON.stringify(KEY.filter((k) => k !== without).map((k) => part(row, k)));
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()].map((own) => {
    const amounts = own.flatMap((r) => (r.amount === null ? [] : [moneyUnits(r.amount)!]));
    const quantities = own.flatMap((r) => (r.quantity === null ? [] : [Number(r.quantity)]));
    return {
      ...own[0], record_id: own.map((r) => r.record_id).filter((id) => id !== null).sort()[0] ?? null, occurred_on: null, reference: null, person_id: null,
      amount: amounts.length ? moneyText(amounts.reduce((a, b) => a + b, 0n)) : null,
      quantity: quantities.length ? quantities.reduce((a, b) => a + b, 0) : null,
    };
  });
}

let seq = 0;
const row = (extra: Partial<CostAmountRow>): CostAmountRow => ({
  source: 'vendor_bill', record_id: `r${String(++seq).padStart(3, '0')}`, project_id: 'p1', work_order_id: null, discipline_id: null, occurred_on: `2026-11-${10 + (seq % 9)}`,
  reference: `REF-${seq}`, currency: 'IDR', amount: '0.00', reason: 'counted', quantity: null, quantity_unit: null, person_id: null, labour_class_id: null, before_start: false, ...extra,
});
const two = (a: string, b: string, extra: Partial<CostAmountRow>) => [row({ ...extra, amount: a }), row({ ...extra, amount: b })];
const labour = { source: 'timesheet_entry', quantity: 4, quantity_unit: 'hours', person_id: 'u1', labour_class_id: 'direct' } as const;
const noMoney = { amount: null, currency: null } as const;

/** Every reason has two rows or more with the same key. By hand, IDR: direct A 1,000.01 + 400.10, direct B 300.30; shared 200.11; unassigned 75.05; conditional 60.02. */
const ROWS: CostAmountRow[] = [
  ...two('600.00', '400.01', { work_order_id: 'A', discipline_id: 'civil' }),
  ...two('150.05', '250.05', { ...labour, work_order_id: 'A' }),
  ...two('500.00', '90.00', { ...labour, work_order_id: 'A', before_start: true }),
  ...two('100.10', '200.20', { source: 'equipment_usage', work_order_id: 'B', quantity: 3, quantity_unit: 'hours' }),
  ...two('120.00', '80.11', {}),
  ...two('70.00', '5.05', { source: 'purchase_balance', reason: 'unassigned' }),
  ...two('40.01', '20.01', { source: 'project_actuals', reason: 'split-when-custom' }),
  ...two('8.00', '9.00', { source: 'other_revenue', reason: 'other-revenue' }),
  ...(['commitment', 'stocked', 'transfer', 'outside-basis', 'not-posted', 'counted-with-purchase'] as const).flatMap((reason) => [1, 2].map(() => row({ ...noMoney, source: 'stock_document', work_order_id: 'A', reason }))),
  ...[1, 2].map(() => row({ ...noMoney, source: 'equipment_usage', work_order_id: 'B', reason: 'no-rate', quantity: 2, quantity_unit: 'hours' })),
  // the masked labour of a Project Manager is a group already, without a record
  row({ source: 'attendance_day', record_id: null, work_order_id: 'B', amount: '33.00', quantity_unit: 'hours', occurred_on: null, reference: null }),
  row({ ...noMoney, source: 'attendance_day', record_id: null, work_order_id: 'B', reason: 'hours-only', quantity: 9, quantity_unit: 'hours', occurred_on: null, reference: null }),
];
const OTHER_CURRENCY = two('11.00', '12.00', { work_order_id: 'B', currency: 'USD' });
const UNKNOWN = { work_order_id: 'A', discipline_id: 'civil', amount: null, reason: 'unresolved-direct' } as const;
const SPLIT: SplitPercent[] = [{ workOrderId: 'A', percent: '33.3333' }, { workOrderId: 'B', percent: '66.6667' }];

const wo = (id: string, currency = 'IDR'): PvaWorkOrder => ({ id, woNumber: id, title: id, status: 'Issued', currency, revenue: '900.00', revenueComplete: true });
const AGG: EarnedAggregate = { earned: '5000.00', unratedLines: 0, workOrders: 2, withoutProgress: 0 };
const roll = (rows: CostAmountRow[], split: SplitPercent[] | null = null, restricted = false, orders = [wo('A'), wo('B')]) => rollupProject({
  workOrders: orders, lines: parseCostAmountRows(rows), plans: [], split, restricted,
  projectRevenue: [{ currency: 'IDR', work_revenue: '4000.00', missing_work: 0 }, { currency: 'USD', work_revenue: '50.00', missing_work: 0 }],
});
const five = (r: ProjectRollup, currency: string) => {
  const { earned, billed, gap, marginEarned, marginBilled } = projectEarnedBilled(r, currency, AGG);
  return { earned, billed, gap, marginEarned, marginBilled };
};
/** What the report reads, and the other money of the roll-up. */
const money = (r: ProjectRollup) => ({
  restricted: r.restricted, totals: r.totals, allocation: r.allocation, disciplines: r.disciplines,
  workOrders: r.workOrders.map(({ workOrderId, direct, allocated, otherCurrency, directBySource, directByCategory, result }) => ({ workOrderId, direct, allocated, otherCurrency, directBySource, directByCategory, result })),
  report: ['IDR', 'USD'].map((c) => five(r, c)),
});

const CASES: Array<[string, CostAmountRow[], SplitPercent[] | null, boolean, PvaWorkOrder[]?]> = [
  ['the project without a split', ROWS, null, false],
  ['shared cost with a custom split', ROWS, SPLIT, false],
  ['a cost in another currency', [...ROWS, ...OTHER_CURRENCY], null, false],
  ['a cost in another currency and a custom split', [...ROWS, ...OTHER_CURRENCY], SPLIT, false],
  ['work orders in two currencies', [...ROWS, ...OTHER_CURRENCY], null, false, [wo('A'), wo('B', 'USD')]],
  ['a direct cost without an amount', [...ROWS, row(UNKNOWN), row(UNKNOWN)], null, false],
  ['a counted cost without an amount', [...ROWS, row({ amount: null, work_order_id: 'A', discipline_id: 'civil' })], SPLIT, false],
  ['an unassigned cost without an amount', [...ROWS, row({ source: 'purchase_balance', reason: 'unassigned', amount: null })], null, false],
  ['a reader without the cost', [], null, true],
];

describe('the roll-up of cost sums is the roll-up of the cost rows', () => {
  it('has every reason of a cost row in the data', () => {
    const reasons: Record<CostReason, true> = { counted: true, commitment: true, stocked: true, transfer: true, 'no-rate': true, 'not-posted': true, unassigned: true,
      'split-when-custom': true, 'outside-basis': true, 'unresolved-direct': true, 'other-revenue': true, 'hours-only': true, 'counted-with-purchase': true };
    expect([...new Set([...ROWS.map((r) => r.reason), UNKNOWN.reason])].sort()).toEqual(Object.keys(reasons).sort());
  });

  it.each(CASES)('%s: the same totals, other currencies, restricted state and report figures', (_name, rows, split, restricted, orders) => {
    const sums = grouped(rows);
    if (rows.length) expect(sums.length).toBeLessThan(rows.length);
    expect(money(roll(sums, split, restricted, orders))).toEqual(money(roll(rows, split, restricted, orders)));
  });

  it('gives the five figures that the data makes by hand', () => {
    // cost 1,400.11 + 333.30 + 200.11 + 75.05 + 60.02 = 2,068.59. Labour before the start date, 590.00, is in none of them.
    expect(five(roll(grouped(ROWS), SPLIT), 'IDR')).toEqual({
      earned: { amount: '5000.00', reason: null }, billed: { amount: '4000.00', reason: null }, gap: { amount: '1000.00', reason: null },
      marginEarned: { amount: '2931.41', reason: null }, marginBilled: { amount: '1931.41', reason: null },
    });
    expect(five(roll(grouped([...ROWS, row(UNKNOWN), ...OTHER_CURRENCY])), 'IDR').marginEarned.reason).toBe('not-comparable');
    expect(five(roll(grouped([...ROWS, row({ amount: null })])), 'IDR').marginEarned.reason).toBe('cost-unknown');
  });
});

describe('each part of the key that a figure needs', () => {
  // Two rows that differ in that part alone.
  const bill = { work_order_id: 'A', amount: '10.00' } as const;
  const pairs: Array<[KeyPart, CostAmountRow, CostAmountRow]> = [
    ['source', row(bill), row({ ...bill, source: 'stock_document' })],
    ['work_order_id', row(bill), row({ ...bill, work_order_id: 'B' })],
    ['discipline_id', row(bill), row({ ...bill, discipline_id: 'civil' })],
    ['currency', row(bill), row({ ...bill, currency: 'USD' })],
    ['reason', row({ amount: '10.00' }), row({ amount: '10.00', reason: 'unassigned' })],
    ['before_start', row({ ...labour, ...bill }), row({ ...labour, ...bill, before_start: true })],
    ['no amount', row(bill), row({ ...bill, amount: null })],
  ];
  it.each(pairs)('without "%s" a figure changes', (key, one, other) => {
    expect(money(roll(grouped([one, other]), SPLIT))).toEqual(money(roll([one, other], SPLIT)));
    expect(money(roll(grouped([one, other], key), SPLIT))).not.toEqual(money(roll([one, other], SPLIT)));
  });

  it('the parser refuses a group of records that names none of them, so a group carries one', () => {
    const [first] = grouped(two('1.00', '2.00', {}));
    expect(parseCostAmountRows([first])[0]).toMatchObject({ amount: '3.00', recordId: expect.any(String) });
    expect(() => parseCostAmountRows([{ ...first, record_id: null }])).toThrow(/record_id/);
  });
});

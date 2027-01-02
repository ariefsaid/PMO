import { describe, expect, it } from 'vitest';
import { labourSpending, spendingRecords, timeCostRecords, unexplainedSpending } from './spendingRecords';

const claim = (over: Record<string, unknown> = {}) => ({
  id: 'c1', claim_number: 'EC-1', kind: 'claim', title: 'Fender bolts', budget_category: 'Materials', amount: 1250, currency: 'EUR',
  status: 'Paid', created_at: '2026-01-01', claimant: { full_name: 'Sam Reed' }, project: null, ...over,
}) as never;
const purchase = (over: Record<string, unknown> = {}) => ({
  id: 'p1', title: 'Steel plate', budget_category: 'Materials', currency: 'EUR', vendor: { name: 'Plate Works' },
  procurement_invoices: [{ id: 'i1', amount: 500, currency: 'EUR', invoice_date: '2026-02-01', external_ref: null, voided_at: null }], ...over,
}) as never;
const cost = (over: Record<string, unknown> = {}) => ({
  source: 'vendor_bill', recordId: 'i1', workOrderId: null, occurredOn: '2026-02-01', reference: 'VI-7', currency: 'EUR', amount: '400.00', reason: 'unassigned', ...over,
}) as never;
const read = (over: Record<string, unknown> = {}) => spendingRecords({ category: 'Materials', pmoBasis: true, claims: [], purchases: [], costLines: [], ...over });

describe('spendingRecords', () => {
  it('lists paid claims, invoices, purchase balances and stock documents of the category, largest first', () => {
    const rows = read({
      claims: [claim(), claim({ id: 'c2', budget_category: 'Labor' }), claim({ id: 'c3', status: 'Approved' }), claim({ id: 'c4', kind: 'advance' })],
      purchases: [purchase()],
      costLines: [cost(), cost({ source: 'purchase_balance', recordId: 'p1', amount: '75' }), cost({ source: 'stock_document', recordId: 's1', reference: 'SI-3', amount: '20' })],
    });
    expect(rows.map((r) => [r.kind, r.name, r.amount, r.href])).toEqual([
      ['claim', 'Fender bolts', 1250, '/expenses/c1'],
      ['invoice', 'VI-7', 400, '/procurement/p1/timeline#cost-i1'],
      ['purchase', 'Steel plate', 75, '/procurement/p1'],
      ['stock', 'SI-3', 20, '/stock/documents/s1'],
    ]);
  });

  it('lists only the part of each paid claim counted in Spent', () => {
    const claims = [claim({ amount: 100 }), claim({ id: 'c2', amount: 20 }), claim({ id: 'c3', amount: 5 })];
    const carriedClaims = [{ claim_id: 'c1', amount: '40.00' }, { claim_id: 'c2', amount: '20.00' }];
    const rows = read({ claims, carriedClaims });
    expect(rows.map((row) => [row.key, row.amount])).toEqual([['claim:c1', 60], ['claim:c3', 5]]);
    expect(unexplainedSpending(65, 'EUR', rows)).toBe(0);
    expect(read({ claims, carriedClaims, pmoBasis: false }).map((row) => row.amount)).toEqual([100, 20, 5]);
  });

  it('keeps the whole amount of a claim that no counted purchase carries, and drops none by another claim\'s line', () => {
    const rows = read({ claims: [claim({ amount: 30 })], carriedClaims: [{ claim_id: 'other', amount: '30.00' }] });
    expect(rows.map((row) => row.amount)).toEqual([30]);
  });

  it('subtracts in exact money', () => {
    const rows = read({ claims: [claim({ amount: 0.3 })], carriedClaims: [{ claim_id: 'c1', amount: '0.10' }] });
    expect(rows.map((row) => row.amount)).toEqual([0.2]);
  });

  it('never lists an invoice or a purchase that is not in the person\'s own purchase list', () => {
    expect(read({ costLines: [cost(), cost({ source: 'purchase_balance', recordId: 'p1' })] })).toEqual([]);
  });

  it('leaves out a cost with no amount or no record', () => {
    expect(read({ purchases: [purchase()], costLines: [cost({ amount: null }), cost({ recordId: null })] })).toEqual([]);
  });

  it('puts spending with no category under Uncategorized', () => {
    expect(read({ category: 'Uncategorized', claims: [claim({ budget_category: null })] })).toHaveLength(1);
  });

  it('on an accounting ledger lists approved claims and the invoices as recorded, without voided ones', () => {
    const rows = read({
      pmoBasis: false, claims: [claim({ status: 'Approved' })],
      purchases: [purchase(), purchase({ id: 'p2', procurement_invoices: [{ id: 'i2', amount: 9, currency: 'EUR', invoice_date: null, external_ref: 'X', voided_at: '2026-03-01' }] })],
      costLines: [cost()],
    });
    expect(rows.map((r) => [r.key, r.amount])).toEqual([['claim:c1', 1250], ['invoice:i1', 500]]);
  });
});

describe('timeCostRecords', () => {
  const orders = [{ id: 'w1', wo_number: 'WO-1', title: 'Quay' }];
  it('adds the hours of a readable work order into one row', () => {
    const line = { source: 'timesheet_entry', workOrderId: 'w1' };
    expect(timeCostRecords([cost({ ...line, recordId: 't1', amount: '10.10' }), cost({ ...line, recordId: 't2', amount: '20.20' })], orders))
      .toMatchObject([{ name: 'WO-1 · Quay', amount: 30.3, href: '/work-orders/w1' }]);
  });
  it('shows nothing for grouped labour money or a work order the person cannot read', () => {
    expect(timeCostRecords([
      cost({ source: 'timesheet_entry', recordId: null, workOrderId: 'w1' }), cost({ source: 'timesheet_entry', recordId: 't1', workOrderId: 'hidden' }),
    ], orders)).toEqual([]);
  });
});

describe('unexplainedSpending', () => {
  const rows = read({ claims: [claim()] });
  it('states the rest of Spent, or that nothing is left', () => {
    expect(unexplainedSpending(1300.5, 'EUR', rows)).toBe(50.5);
    expect(unexplainedSpending(1250, 'EUR', rows)).toBe(0);
  });
  it('states nothing across currencies or without a known Spent', () => {
    expect(unexplainedSpending(1250, 'USD', rows)).toBeNull();
    expect(unexplainedSpending(null, 'EUR', rows)).toBeNull();
  });
});

describe('labourSpending', () => {
  const orders = [{ id: 'w1', wo_number: 'WO-1', title: 'Quay' }, { id: 'w2', wo_number: 'WO-2', title: 'Crane' }];
  const labour = (over: Record<string, unknown>) => cost({ source: 'timesheet_entry', recordId: 't', workOrderId: 'w1', reason: 'counted', amount: '0.10', quantity: 1, ...over });
  it('splits the counted labour by work order and "no work order", and the parts add up to the cent', () => {
    const r = labourSpending([
      labour({ amount: '10.10' }), labour({ source: 'attendance_day', amount: '20.20' }), labour({ source: 'headcount_day', recordId: null, amount: '5.00' }),
      labour({ workOrderId: 'w2', recordId: null, amount: '100.00' }), labour({ workOrderId: null, amount: '7.05' }),
      labour({ amount: '999.00', beforeStart: true }), labour({ amount: null, reason: 'no-rate', currency: null }), cost({ source: 'vendor_bill', amount: '3.00' }),
    ], orders);
    expect(r).toEqual({ amount: 142.35, currency: 'EUR', orders: [
      { id: 'w2', name: 'WO-2 · Crane', href: '/work-orders/w2', amount: 100 }, { id: 'w1', name: 'WO-1 · Quay', href: '/work-orders/w1', amount: 35.3 },
      { id: null, name: null, href: null, amount: 7.05 },
    ] });
    expect(Math.round(r.orders.reduce((sum, row) => sum + row.amount, 0) * 100)).toBe(14235);
  });
  it('keeps the amount of a work order this person cannot open, without a name or a link', () => {
    expect(labourSpending([labour({ workOrderId: 'gone', amount: '4.00' })], orders).orders).toEqual([{ id: 'gone', name: null, href: null, amount: 4 }]);
  });
  it('has nothing for no counted labour', () => {
    expect(labourSpending([cost()], orders)).toEqual({ amount: 0, currency: null, orders: [] });
  });
});

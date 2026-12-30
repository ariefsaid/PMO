import { describe, expect, it } from 'vitest';
import type { BillMatch } from '@/src/lib/db/threeWayMatch';
import { noOtherBillHasLines, payBlock } from './payBlock';

const match = (over: Partial<BillMatch>): BillMatch => ({
  status: 'matched', reasons: [], lines: [], quantityTolerancePct: null, amountTolerancePct: null, exception: null, ...over,
});
const bills = [{ id: 'b1' }, { id: 'b2' }];
const base = { status: 'Vendor Invoiced', matchOn: true, mayRead: true, bills };

describe('payBlock (#3864): when the pay buttons are off, and why', () => {
  it('is off when a live bill has the reason no lines', () => {
    const out = payBlock({ ...base, matches: [{ data: match({ status: 'matched' }) }, { data: match({ status: 'held', reasons: ['no_lines'] }) }] });
    expect(out.block).toEqual({ kind: 'noLines', billId: 'b2', reasons: ['no_lines'] });
    expect(out.readFailed).toBe(false);
  });
  it('a bill with no lines wins over another held bill', () => {
    const out = payBlock({ ...base, matches: [{ data: match({ status: 'held', reasons: ['amount_mismatch'] }) }, { data: match({ status: 'held', reasons: ['no_lines'] }) }] });
    expect(out.block).toMatchObject({ kind: 'noLines', billId: 'b2' });
  });
  it('a bill held for another reason names that reason, from the bill and from its lines', () => {
    const out = payBlock({ ...base, bills: [{ id: 'b1' }], matches: [{ data: match({
      status: 'held', reasons: ['amount_mismatch'],
      lines: [{ itemId: 'i1', itemName: 'Cement', ordered: '10', orderRate: '1', received: '5', billedToDate: '8', billQuantity: '8', billRate: '1', billAmount: '8', reasons: ['over_received', 'price_variance'] }],
    }) }] });
    expect(out.block).toEqual({ kind: 'held', billId: 'b1', reasons: ['amount_mismatch', 'over_received', 'price_variance'] });
  });
  it('leaves the buttons as they are for a matched bill and for an approved exception', () => {
    expect(payBlock({ ...base, matches: [{ data: match({ status: 'matched' }) }, { data: match({ status: 'exception_approved', reasons: ['no_lines'] }) }] }).block).toBeNull();
  });
  it('leaves the buttons as they are when the match is off, the person may not read it, or the purchase is not Vendor Invoiced', () => {
    const held = [{ data: match({ status: 'held', reasons: ['no_lines'] }) }, { data: match({ status: 'matched' }) }];
    expect(payBlock({ ...base, matchOn: false, matches: held }).block).toBeNull();
    expect(payBlock({ ...base, mayRead: false, matches: held }).block).toBeNull();
    expect(payBlock({ ...base, status: 'Ordered', matches: held }).block).toBeNull();
    expect(payBlock({ ...base, status: 'Paid', matches: held }).block).toBeNull();
  });
  it('leaves the buttons as they are while a read is pending, and asks for a retry line when one failed', () => {
    expect(payBlock({ ...base, matches: [{}, {}] })).toEqual({ block: null, readFailed: false });
    expect(payBlock({ ...base, matches: [{ data: match({ status: 'matched' }) }, { isError: true }] })).toEqual({ block: null, readFailed: true });
  });
  it('a read that failed on one bill does not hide a block found on another', () => {
    const out = payBlock({ ...base, matches: [{ isError: true }, { data: match({ status: 'held', reasons: ['no_lines'] }) }] });
    expect(out.block).toMatchObject({ kind: 'noLines', billId: 'b2' });
    expect(out.readFailed).toBe(false);
  });
  it('skips a voided bill', () => {
    const out = payBlock({ ...base, bills: [{ id: 'b1', voided_at: '2026-12-01T00:00:00Z' }, { id: 'b2' }], matches: [{ data: match({ status: 'held', reasons: ['no_lines'] }) }, { data: match({ status: 'matched' }) }] });
    expect(out.block).toBeNull();
  });
  it('is not blocked with no bills', () => {
    expect(payBlock({ ...base, bills: [], matches: [] })).toEqual({ block: null, readFailed: false });
  });
});

describe('noOtherBillHasLines (#3905): when the bill lines window starts with the quantities of the order', () => {
  const noLines = { data: match({ status: 'held', reasons: ['no_lines'] }) };
  it('is true for the only bill, and when every other live bill says it has no lines', () => {
    expect(noOtherBillHasLines('b1', { bills: [{ id: 'b1' }], matches: [noLines] })).toBe(true);
    expect(noOtherBillHasLines('b1', { bills, matches: [noLines, noLines] })).toBe(true);
  });
  it('does not count a voided bill', () => {
    expect(noOtherBillHasLines('b1', { bills: [{ id: 'b1' }, { id: 'b2', voided_at: '2026-12-01T00:00:00Z' }], matches: [noLines, {}] })).toBe(true);
  });
  it('is false when another live bill has lines, is outside the match, or could not be read', () => {
    for (const other of [{ data: match({ status: 'matched' }) }, { data: match({ status: 'not_applicable' }) }, {}, { isError: true }]) {
      expect(noOtherBillHasLines('b1', { bills, matches: [noLines, other] })).toBe(false);
    }
  });
});

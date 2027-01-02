import { describe, expect, it } from 'vitest';
import { checkMatch, type OrderedLine } from './matchRules';

const item = (over: Partial<OrderedLine> = {}): OrderedLine => ({ id: 'i1', name: 'Crane hour', ordered: 40, orderRate: 100, received: 40, billedBefore: 0, ...over });
const check = (over: Partial<OrderedLine>, quantity: number, rate = 100, tolerance = { quantityPct: 0, amountPct: 1 }) =>
  checkMatch({ items: [item(over)], entries: { i1: { quantity, rate } }, net: quantity * rate, tolerance }).lines.i1;

describe('checkMatch', () => {
  it('a line that stays inside the order and the receipt matches', () => expect(check({}, 40)).toEqual({ state: 'match' }));
  it('counts what was billed before', () => {
    expect(check({ billedBefore: 30 }, 11)).toEqual({ state: 'differs', reason: 'over_received' });
    expect(check({ billedBefore: 30 }, 10)).toEqual({ state: 'match' });
  });
  it('names the order when more was received than ordered', () => expect(check({ received: 60 }, 50)).toEqual({ state: 'differs', reason: 'over_ordered' }));
  it('a rate may exceed the order rate only within the tolerance for amounts', () => {
    expect(check({}, 40, 101)).toEqual({ state: 'match' });
    expect(check({}, 40, 101.01)).toEqual({ state: 'differs', reason: 'price_variance' });
  });
  it('the tolerance for quantities applies to the received quantity', () => {
    expect(check({ received: 10 }, 10.5, 100, { quantityPct: 5, amountPct: 0 })).toEqual({ state: 'match' });
    expect(check({ received: 10 }, 10.501, 100, { quantityPct: 5, amountPct: 0 })).toEqual({ state: 'differs', reason: 'over_received' });
  });
  it('does not claim a match when the received quantity is not known', () => {
    expect(check({ received: null }, 10)).toEqual({ state: 'unknown' });
    expect(check({ received: null }, 41)).toEqual({ state: 'differs', reason: 'over_ordered' });
  });
  it('an empty line has no result, and no lines at all means that the invoice is held', () => {
    const result = checkMatch({ items: [item()], entries: {}, net: 10, tolerance: { quantityPct: 0, amountPct: 0 } });
    expect(result).toEqual({ lines: { i1: { state: 'empty' } }, differing: 0, filled: 0, amountDiffers: false, held: true });
  });
  it('the lines must add up to the amount before tax', () => {
    const entries = { i1: { quantity: 10, rate: 100 } };
    expect(checkMatch({ items: [item()], entries, net: 1010, tolerance: { quantityPct: 0, amountPct: 1 } }).amountDiffers).toBe(false);
    const off = checkMatch({ items: [item()], entries, net: 1010.01, tolerance: { quantityPct: 0, amountPct: 1 } });
    expect(off).toMatchObject({ amountDiffers: true, held: true, differing: 0 });
  });
});

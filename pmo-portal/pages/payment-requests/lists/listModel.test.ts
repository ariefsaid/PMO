import { describe, expect, it } from 'vitest';
import { line } from './paymentLists.testkit';
import { decisionCalls, dropPosition, groupLines, heldSibling, lineStanding, movedToList, sumLines } from './listModel';

describe('payment list sums', () => {
  it('never adds two currencies, and puts the currency with the most lines first', () => {
    const lines = [line(1, { currency: 'USD', open_amount: 5300 }), line(2, { open_amount: 0.1 }), line(3, { open_amount: 0.2 })];
    expect(sumLines(lines)).toEqual([{ currency: 'IDR', amount: 0.3, count: 2 }, { currency: 'USD', amount: 5300, count: 1 }]);
  });

  it('counts what is open and what this list paid as the amount of a line', () => {
    expect(sumLines([line(1, { open_amount: 400, paid_amount: 600 })])[0].amount).toBe(1000);
  });

  it('keeps a project that has no Pay line yet, at zero, and draws each bar against the largest project', () => {
    const lines = [line(1, { open_amount: 100 }), line(2, { open_amount: 50, project_id: 'west', project_name: 'West shop' })];
    expect(groupLines(lines, 'project', [lines[0]])).toEqual([
      { key: 'east|IDR', name: 'East plant', currency: 'IDR', amount: 100, share: 100 },
      { key: 'west|IDR', name: 'West shop', currency: 'IDR', amount: 0, share: 0 },
    ]);
  });
});

describe('the calls of one decision', () => {
  const lines = [line(1), line(2), line(3), line(4, { decision: 'not_now', comment: 'Wait' })];

  it('sends each Not now and each comment alone, and the plain Pay lines in one last call', () => {
    expect(decisionCalls(lines, { l1: { decision: 'pay' }, l2: { decision: 'not_now', comment: 'Next week' }, l3: { decision: 'pay', comment: 'Today' } })).toEqual({
      rest: true, single: [{ lineId: 'l2', decision: 'not_now', comment: 'Next week' }, { lineId: 'l3', decision: 'pay', comment: 'Today' }],
    });
  });

  it('leaves out a line that the database already holds the same way', () => {
    expect(decisionCalls(lines, { l4: { decision: 'not_now', comment: 'Wait' } })).toEqual({ rest: false, single: [] });
  });

  it('sends a change of a line that the database already holds', () => {
    expect(decisionCalls(lines, { l4: { decision: 'pay', comment: '' } }).single).toEqual([{ lineId: 'l4', decision: 'pay', comment: null }]);
  });

  it('sends the changes of decided lines before the lines without a decision, because the last open line closes the list', () => {
    const calls = decisionCalls(lines, { l1: { decision: 'not_now' }, l2: { decision: 'not_now' }, l3: { decision: 'not_now' }, l4: { decision: 'pay', comment: '' } });
    expect(calls.single.map((call) => call.lineId)).toEqual(['l4', 'l1', 'l2', 'l3']);
    expect(calls.rest).toBe(false);
  });
});

describe('how a Pay line stands', () => {
  const pay = { decision: 'pay' } as const;
  it('is paid only with the day of its last payment', () => {
    expect(lineStanding(line(1, { ...pay, active: false, open_amount: 0, paid_amount: 1000, paid_at: '2026-11-12T03:00:00Z' }))).toBe('paid');
    expect(lineStanding(line(1, { ...pay, active: false, open_amount: 0, paid_amount: 600 }))).toBe('ended');
    expect(lineStanding(line(1, { ...pay, open_amount: 400, paid_amount: 600 }))).toBe('open');
  });

  it('finds the list that took the rest of a line, the last one when it moved again', () => {
    const event = (line_id: string, at: string, data: object) => ({ id: at, kind: 'line_removed', line_id, at, data }) as never;
    const events = [event('l1', '2026-11-13', { moved_to: 'b' }), event('l1', '2026-11-12', { moved_to: 'a' }), event('l2', '2026-11-14', { moved_to: 'c' }), event('l3', '2026-11-14', {})];
    expect(movedToList('l1', events)).toBe('b');
    expect(movedToList('l3', events)).toBeNull();
  });
});

it('gives a dropped row the place above or below the row under the pointer', () => {
  const order = ['a', 'b', 'c', 'd'];
  expect(dropPosition(order, 'a', 'c', 'after')).toBe(3);
  expect(dropPosition(order, 'a', 'c', 'before')).toBe(2);
  expect(dropPosition(order, 'd', 'a', 'before')).toBe(1);
});

it('finds the held bill of the same purchase', () => {
  const held = line(1, { procurement_id: 'p', hold: 'held' });
  const other = line(2, { procurement_id: 'p', hold: 'sibling_held' });
  expect(heldSibling(other, [held, other])).toBe(held);
  expect(heldSibling(line(3, { procurement_id: null, hold: 'sibling_held' }), [held])).toBeUndefined();
});

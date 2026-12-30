import { describe, expect, it } from 'vitest';
import { adoptStored, badCheckQuantities, blankNewLines, checkDiff, checkerNotice, linesWithoutItem, lostCause } from './siteReportCheck';
import type { FormLine } from './siteReportForm';
import type { DsrEvent, DsrLineChange } from '@/src/lib/db/dailySiteReports';

const line = (p: Partial<FormLine> = {}): FormLine => ({ id: 'l1', workOrderLineId: 'w1', subStage: '', quantity: '36', reportedQuantity: '36', ...p });

describe('the checker\'s diff (REQ-16)', () => {
  it('sends only the keys that changed, so a key left out keeps its stored value', () => {
    const d = checkDiff([line()], [line({ quantity: '34' })]);
    expect(d.lines).toEqual([{ id: 'l1', quantity: '34' }]);
    expect(d.changed.get(0)).toBe('changed');
  });
  it('sends nothing for lines the checker did not touch, and a quantity written the same is not a change', () => {
    expect(checkDiff([line()], [line({ quantity: '36.0' })]).lines).toEqual([]);
  });
  it('sends the item and the stage when they change', () => {
    const d = checkDiff([line({ workOrderLineId: '' , description: 'Pasang klem' })], [line({ workOrderLineId: 'w9', subStage: 'Las 60%', description: 'Pasang klem' })]);
    expect(d.lines).toEqual([{ id: 'l1', workOrderLineId: 'w9', subStage: 'Las 60%' }]);
  });
  it('removes a line, and sends nothing for a line that was already removed', () => {
    expect(checkDiff([line()], [line({ removed: true, quantity: '0' })]).lines).toEqual([{ id: 'l1', removed: true }]);
    expect(checkDiff([line({ removed: true, quantity: '0' })], [line({ removed: true, quantity: '0' })]).lines).toEqual([]);
  });
  it('restores a removed line with the quantity on the screen', () => {
    const d = checkDiff([line({ removed: true, quantity: '0' })], [line({ removed: false, quantity: '34' })]);
    expect(d.lines).toEqual([{ id: 'l1', removed: false, quantity: '34' }]);
    expect(d.changed.get(0)).toBe('restored');
  });
  it('adds a line with a contract item, and drops an added line that was removed again', () => {
    const added: FormLine = { workOrderLineId: 'w2', subStage: 'Las 20%', quantity: '4', origin: 'checker' };
    expect(checkDiff([line()], [line(), added]).lines).toEqual([{ workOrderLineId: 'w2', subStage: 'Las 20%', quantity: '4' }]);
    expect(checkDiff([line()], [line(), { ...added, removed: true }]).lines).toEqual([]);
  });
});

describe('work the checker writes without an item', () => {
  it('is sent as an activity line with its words only, and an empty new line is not sent', () => {
    const server = [{ id: 'a', workOrderLineId: 'l1', subStage: '', quantity: '10' }];
    const out = checkDiff(server, [...server, { workOrderLineId: '', subStage: '', quantity: '', description: ' Help unload ', origin: 'checker' as const }, { workOrderLineId: '', subStage: '', quantity: '', description: '  ', origin: 'checker' as const }]);
    expect(out.lines).toEqual([{ description: 'Help unload' }]);
    expect([...out.changed.keys()]).toEqual([1]);
  });
});

describe('what stops the check (REQ-43)', () => {
  it('names the lines with a quantity above 0 and no contract item', () => {
    const lines = [line(), line({ id: 'l2', workOrderLineId: '', description: 'Pasang klem', quantity: '12' }), line({ id: 'l3', workOrderLineId: '', description: 'Help', quantity: '' }), line({ id: 'l4', workOrderLineId: '', description: 'Gone', quantity: '0', removed: true })];
    expect(linesWithoutItem(lines)).toEqual([1]);
  });
  it('refuses a checked quantity of 0, text or more than 3 decimals on a line with an item', () => {
    expect(badCheckQuantities([line({ quantity: '0' }), line({ quantity: 'abc' }), line({ quantity: '1.2345' }), line({ quantity: '' }), line({ quantity: '34' }), line({ quantity: '0', removed: true })])).toEqual([0, 1, 2, 3]);
  });
});

const ev = (action: string, at: string, extra: Partial<DsrEvent> = {}): DsrEvent => ({ id: `${action}-${at}`, action, actor_id: 'sari', reason: null, at, ...extra });
const ch = (line_id: string, at: string, round: number, party: 'author' | 'checker' = 'checker'): DsrLineChange => ({ id: `${line_id}${at}`, line_id, field: 'quantity', party, round, old_value: 36, new_value: 34, changed_by: 'sari', changed_at: at });

describe('the notice of the checker\'s changes (REQ-17, REQ-18)', () => {
  it('names the checker, the time, the count of lines and the reason', () => {
    const events = [ev('submitted', '2026-11-02T16:30', { actor_id: 'wati' }), ev('checked', '2026-11-03T09:12', { reason: 'Measured on site', actor: { full_name: 'Sari Wulandari' } })];
    const n = checkerNotice(events, [ch('a', '2026-11-03T09:10', 1), ch('a', '2026-11-03T09:10', 1), ch('b', '2026-11-03T09:11', 1)], 5);
    expect(n).toEqual({ actorId: 'sari', actorName: 'Sari Wulandari', at: '2026-11-03T09:12', reason: 'Measured on site', changed: 2, total: 5 });
  });
  it('ignores the changes of an earlier send and the author\'s changes', () => {
    const events = [ev('submitted', '2026-11-02T16:30'), ev('checked', '2026-11-03T09:12'), ev('submitted', '2026-11-04T08:00', { actor_id: 'wati' }), ev('checked', '2026-11-04T09:00')];
    const n = checkerNotice(events, [ch('a', '2026-11-03T09:10', 1), ch('b', '2026-11-04T08:30', 3), ch('c', '2026-11-04T08:40', 3, 'author')], 3);
    expect(n?.changed).toBe(1);
  });
  it('after a checker\'s return there is no checked event: the notice has the changes and no reason', () => {
    const n = checkerNotice([ev('submitted', '2026-11-02T16:30'), ev('returned', '2026-11-03T09:40')], [ch('a', '2026-11-03T09:10', 1)], 4);
    expect(n).toMatchObject({ actorId: 'sari', reason: null, changed: 1, total: 4 });
  });
  it('is absent when nobody changed or checked anything', () => {
    expect(checkerNotice([ev('submitted', '2026-11-02T16:30')], [], 3)).toBeNull();
  });
  it('a check without changes still names the checker', () => {
    expect(checkerNotice([ev('submitted', '2026-11-02T16:30'), ev('checked', '2026-11-03T09:12')], [], 3)).toMatchObject({ changed: 0, total: 3 });
  });
});

describe('a line the server already holds is never added again (H1, H2, N3)', () => {
  const stored = line({ id: 'n1', workOrderLineId: 'w9', quantity: '5', origin: 'checker', reportedQuantity: undefined });
  const typedAdd: FormLine = { workOrderLineId: 'w9', subStage: '', quantity: '5', origin: 'checker' };
  // What this form sent when its save got no answer: the lines it sent and the ids the server held before.
  const sentBy = (lines: FormLine[], before: string[] = ['l1']) => ({ before: new Set(before), lines: new Set(lines) });
  it('a typed line this form sent takes the id of the stored line with the same item and quantity', () => {
    const adopted = adoptStored([line(), stored], [line(), typedAdd], sentBy([typedAdd]));
    expect(adopted[1].id).toBe('n1');
    expect(checkDiff([line(), stored], adopted).lines).toEqual([]);
  });
  it('N3 a second checker\'s own added line, equal to a line another checker stored, is still added', () => {
    // No save of this form went unanswered, so nothing is adopted.
    expect(adoptStored([line(), stored], [line(), typedAdd])[1].id).toBeUndefined();
    expect(checkDiff([line(), stored], [line(), typedAdd]).lines).toEqual([{ workOrderLineId: 'w9', subStage: null, quantity: '5' }]);
    // A save went unanswered but the stored line was already on the server when this form started: it is not this form's.
    expect(adoptStored([line(), stored], [line(), typedAdd], sentBy([typedAdd], ['l1', 'n1']))[1].id).toBeUndefined();
    // A line this form did not send is not adopted either.
    expect(adoptStored([line(), stored], [line(), typedAdd], sentBy([]))[1].id).toBeUndefined();
  });
  it('a line that is not stored stays an addition', () => {
    expect(checkDiff([line()], adoptStored([line()], [line(), typedAdd], sentBy([typedAdd]))).lines).toEqual([{ workOrderLineId: 'w9', subStage: null, quantity: '5' }]);
  });
  it('two identical typed additions and one stored line: one is adopted, one is still added', () => {
    const second = { ...typedAdd };
    const out = adoptStored([line(), stored], [line(), typedAdd, second], sentBy([typedAdd, second]));
    expect(out.map((l) => l.id)).toEqual(['l1', 'n1', undefined]);
  });
  it('a stored line of the author or with another quantity is not taken', () => {
    expect(adoptStored([line(), { ...stored, origin: 'author' }], [line(), typedAdd], sentBy([typedAdd]))[1].id).toBeUndefined();
    expect(adoptStored([line(), { ...stored, quantity: '6' }], [line(), typedAdd], sentBy([typedAdd]))[1].id).toBeUndefined();
  });
  it('work written without an item is matched by its words', () => {
    const storedFree = line({ id: 'f1', workOrderLineId: '', description: 'Help unload', quantity: '', origin: 'checker', reportedQuantity: undefined });
    const typed: FormLine = { workOrderLineId: '', subStage: '', quantity: '', description: 'Help unload', origin: 'checker' };
    expect(adoptStored([line(), storedFree], [line(), typed], sentBy([typed]))[1].id).toBe('f1');
  });
  it('a blank added line (no item, no words) is found and never sent', () => {
    const blank: FormLine = { workOrderLineId: '', subStage: '', quantity: '', origin: 'checker' };
    expect(blankNewLines([line(), blank])).toEqual([1]);
    expect(checkDiff([line()], [line(), blank]).lines).toEqual([]);
  });
});

describe('N4 the cause in the lost-check notice comes from the status and the checker only', () => {
  it('a report that is submitted with nobody marked as its checker was moved by the setting', () => {
    expect(lostCause('submitted', null)).toBe('stepOff');
  });
  it('a report that is submitted with a checker was marked by another person', () => {
    expect(lostCause('submitted', 'u2')).toBe('checked');
  });
  it('draft is a withdrawal, anything else is other', () => {
    expect(lostCause('draft', null)).toBe('withdrawn');
    expect(lostCause('returned', null)).toBe('other');
    expect(lostCause('validated', 'u2')).toBe('other');
  });
});

import { describe, expect, it } from 'vitest';
import { adoptStored, badCheckQuantities, blankNewLines, checkDiff, checkerNotice, linesWithoutItem, lostCause, unexplainedStored } from './siteReportCheck';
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

describe('a line the server already holds is never added again (H1, H2, N3, marker on the line)', () => {
  const stored = line({ id: 'n1', workOrderLineId: 'w9', quantity: '5', origin: 'checker', reportedQuantity: undefined });
  const mark = (l: FormLine, before: string[] = ['l1']): FormLine => ({ ...l, sent: { item: l.workOrderLineId, description: (l.description ?? '').trim(), quantity: l.quantity.trim(), before } });
  const typedAdd: FormLine = { workOrderLineId: 'w9', subStage: '', quantity: '5', origin: 'checker' };
  it('a sent line takes the id of the stored line with the same item and quantity as SENT', () => {
    const adopted = adoptStored([line(), stored], [line(), mark(typedAdd)]);
    expect(adopted[1].id).toBe('n1');
    expect(adopted[1].sent).toBeUndefined();
    expect(checkDiff([line(), stored], adopted).lines).toEqual([]);
  });
  it('a: the line was changed to 6 after it was sent as 5: it takes the id and keeps 6, so the next save changes the stored line and adds none', () => {
    const edited = { ...mark(typedAdd), quantity: '6' };
    const adopted = adoptStored([line(), stored], [line(), edited]);
    expect(adopted[1]).toMatchObject({ id: 'n1', quantity: '6' });
    expect(checkDiff([line(), stored], adopted).lines).toEqual([{ id: 'n1', quantity: '6' }]);
  });
  it('b: the marker survives edits made with a spread, as the form does', () => {
    const edited = { ...{ ...mark(typedAdd) }, quantity: '7', subStage: 'Fab' };
    expect(edited.sent).toEqual({ item: 'w9', description: '', quantity: '5', before: ['l1'] });
    expect(adoptStored([line(), stored], [line(), edited])[1].id).toBe('n1');
  });
  it('c: the marker is plain data, so a copy kept on the device and read back still finds the stored line', () => {
    const revived = JSON.parse(JSON.stringify([line(), mark(typedAdd)])) as FormLine[];
    expect(adoptStored([line(), stored], revived)[1].id).toBe('n1');
  });
  it('N3 a second checker\'s own added line, equal to a line another checker stored, is still added', () => {
    expect(adoptStored([line(), stored], [line(), typedAdd])[1].id).toBeUndefined();
    expect(checkDiff([line(), stored], [line(), typedAdd]).lines).toEqual([{ workOrderLineId: 'w9', subStage: null, quantity: '5' }]);
    // Marked, but the stored line was on the server before the save: not this form's.
    expect(adoptStored([line(), stored], [line(), mark(typedAdd, ['l1', 'n1'])])[1].id).toBeUndefined();
  });
  it('a refused save that stored nothing: the line is still added once, marker or not', () => {
    const marked = [line(), mark(typedAdd)];
    expect(checkDiff([line()], adoptStored([line()], marked)).lines).toEqual([{ workOrderLineId: 'w9', subStage: null, quantity: '5' }]);
  });
  it('the marker never counts as a difference', () => {
    expect(checkDiff([line(), stored], [line(), { ...stored, sent: { item: 'w9', description: '', quantity: '5', before: [] } }]).lines).toEqual([]);
  });
  it('two identical sent additions and one stored line: one is adopted, one is still added', () => {
    const out = adoptStored([line(), stored], [line(), mark(typedAdd), mark({ ...typedAdd })]);
    expect(out.map((l) => l.id)).toEqual(['l1', 'n1', undefined]);
  });
  it('a stored line of the author or with another quantity than was sent is not taken', () => {
    expect(adoptStored([line(), { ...stored, origin: 'author' }], [line(), mark(typedAdd)])[1].id).toBeUndefined();
    expect(adoptStored([line(), { ...stored, quantity: '6' }], [line(), mark(typedAdd)])[1].id).toBeUndefined();
  });
  it('work written without an item is matched by its words as sent', () => {
    const storedFree = line({ id: 'f1', workOrderLineId: '', description: 'Help unload', quantity: '', origin: 'checker', reportedQuantity: undefined });
    const typed: FormLine = { workOrderLineId: '', subStage: '', quantity: '', description: 'Help unload', origin: 'checker' };
    expect(adoptStored([line(), storedFree], [line(), { ...mark(typed), description: 'Help unload now' }])[1].id).toBe('f1');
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

describe('B a line removed after a lost reply is still removed on the server', () => {
  const stored = line({ id: 'n1', workOrderLineId: 'w9', quantity: '5', origin: 'checker', reportedQuantity: undefined });
  const removedTyped: FormLine = { workOrderLineId: 'w9', subStage: '', quantity: '0', origin: 'checker', removed: true, sent: { item: 'w9', description: '', quantity: '5', before: ['l1'] } };
  it('the stored line holds it: the removed line takes the id and the next save removes the stored line', () => {
    const adopted = adoptStored([line(), stored], [line(), removedTyped]);
    expect(adopted[1]).toMatchObject({ id: 'n1', removed: true });
    expect(checkDiff([line(), stored], adopted).lines).toEqual([{ id: 'n1', removed: true }]);
  });
  it('the stored lines do not hold it: it stays without an id and nothing is sent for it', () => {
    const adopted = adoptStored([line()], [line(), removedTyped]);
    expect(adopted[1].id).toBeUndefined();
    expect(checkDiff([line()], adopted).lines).toEqual([]);
  });
});

describe('C every stored line is explained before a re-read is trusted', () => {
  const a = line({ id: 'l1' });
  const b = line({ id: 'l2', workOrderLineId: 'w2', quantity: '12', reportedQuantity: '12' });
  const added = line({ id: 'n1', workOrderLineId: 'w9', quantity: '5', origin: 'checker', reportedQuantity: undefined });
  it('the lines the form started from, and the line this form added, are explained', () => {
    expect(unexplainedStored([a, b], [a, b, { ...added, quantity: '6' }], [a, b, added])).toEqual([]);
  });
  it('a line the form holds as typed now is explained', () => {
    const typed = { ...a, quantity: '34' };
    expect(unexplainedStored([a, b], [typed, b], [typed, b])).toEqual([]);
  });
  it('a second checker changed another line: that stored line is not explained', () => {
    const theirs = { ...b, quantity: '9' };
    expect(unexplainedStored([a, b], [a, b, added], [a, theirs, added]).map((l) => l.id)).toEqual(['l2']);
  });
  it('a line a second checker added is not explained', () => {
    const other = line({ id: 'z1', workOrderLineId: 'w7', quantity: '1', origin: 'checker', reportedQuantity: undefined });
    expect(unexplainedStored([a, b], [a, b], [a, b, other]).map((l) => l.id)).toEqual(['z1']);
  });
});

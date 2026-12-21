import { describe, expect, it } from 'vitest';
import { diffEntries, hasDuplicateRowKeys, rebaseSavedRows, type EditRow } from './timesheet-edit';
const days = ['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05', '2026-06-06', '2026-06-07'];
const server = [
  { id: 'a', project_id: 'p', entry_date: days[0], hours: 2, work_order_id: 'wo1', discipline_id: 'd1' },
  { id: 'b', project_id: 'p', entry_date: days[0], hours: 3, work_order_id: 'wo2', discipline_id: 'd1' },
  { id: 'c', project_id: 'p', entry_date: days[0], hours: 4, work_order_id: 'wo1', discipline_id: 'd2' },
];
const row = (workOrderId: string | null, disciplineId: string | null, hours: string): EditRow => ({
  project_id: 'p', project: 'Project', code: null, hours: [hours, '', '', '', '', '', ''], note: '',
  attribution: { workOrderId, disciplineId }, originalAttribution: { workOrderId, disciplineId },
});
describe('timesheet composite row diff', () => {
  it('updates only the intended sibling and carries its persisted id and original key', () => {
    const diff = diffEntries([row('wo1', 'd1', '6'), row('wo2', 'd1', '3'), row('wo1', 'd2', '4')], days, server, 'sheet');
    expect(diff.deletes).toEqual([]);
    expect(diff.upserts).toEqual([{ id: 'a', timesheet_id: 'sheet', project_id: 'p', entry_date: days[0], hours: 6, notes: null,
      work_order_id: 'wo1', discipline_id: 'd1', original_work_order_id: 'wo1', original_discipline_id: 'd1', original_hours: 2, original_notes: null }]);
  });
  it('includes the full original values on update and delete', () => {
    const update = diffEntries([row('wo1', 'd1', '7')], days, server, 'sheet');
    expect(update.upserts[0]).toMatchObject({ id: 'a', original_hours: 2, original_notes: null });
    const removal = diffEntries([row('wo2', 'd1', '')], days, server, 'sheet');
    expect(removal.deletePreconditions).toEqual([{ id: 'b', project_id: 'p', entry_date: days[0], original_work_order_id: 'wo2', original_discipline_id: 'd1', original_hours: 3, original_notes: null }]);
  });
  it('uses the same client-generated id for a new cell across retries', () => {
    const r = { ...row(null, null, '8'), originalEntries: [], newCellIds: { [days[0]]: 'new-id' } };
    const first = diffEntries([r], days, [], 'sheet');
    expect(first.upserts[0]).toMatchObject({ id: 'new-id', is_new: true });
    expect(diffEntries([r], days, [], 'sheet')).toEqual(first);
  });
  it('rebases a successful save without losing a later unsaved edit', () => {
    const saved = { ...row('wo1', 'd1', '6'), id: 'row-a', originalEntries: [{ ...server[0], notes: null }] };
    const current = { ...saved, hours: ['7', '', '', '', '', '', ''] };
    const first = diffEntries([saved], days, server, 'sheet');
    const rebased = rebaseSavedRows([current], [saved], first);
    expect(diffEntries(rebased, days, server, 'sheet').upserts[0]).toMatchObject({ id: 'a', hours: 7, original_hours: 6 });
  });
  it('gives a recreated cell a fresh id after its old id was deleted', () => {
    const saved = { ...row('wo1', 'd1', ''), id: 'row-a', originalEntries: [{ ...server[0], notes: null }], newCellIds: { [days[0]]: 'a' } };
    const current = { ...saved, hours: ['5', '', '', '', '', '', ''] };
    const rebased = rebaseSavedRows([current], [saved], diffEntries([saved], days, server, 'sheet'));
    const next = diffEntries(rebased, days, [], 'sheet').upserts[0];
    expect(next.is_new).toBe(true);
    expect(next.id).toBeTruthy();
    expect(next.id).not.toBe('a');
  });
  it('detects duplicate composite keys without treating sibling keys as duplicates', () => {
    expect(hasDuplicateRowKeys([row('wo1', 'd1', '2'), row('wo2', 'd1', '3')])).toBe(false);
    expect(hasDuplicateRowKeys([row('wo1', 'd1', '2'), row('wo1', 'd1', '3')])).toBe(true);
  });
  it('moves the exact original cell when attribution changes', () => {
    const r = { ...row('wo1', 'd1', '2'), attribution: { workOrderId: 'wo3', disciplineId: null } };
    expect(diffEntries([r], days, server, 'sheet').upserts).toEqual([{ id: 'a', timesheet_id: 'sheet', project_id: 'p', entry_date: days[0], hours: 2, notes: null,
      work_order_id: 'wo3', discipline_id: null, original_work_order_id: 'wo1', original_discipline_id: 'd1', original_hours: 2, original_notes: null }]);
  });
  it('retains the original id after a server refresh removes the old key', () => {
    const original = server[0];
    const r = { ...row('wo1', 'd1', '6'), originalEntries: [{ ...original, notes: null }] };
    expect(diffEntries([r], days, [], 'sheet').upserts[0]).toMatchObject({ id: 'a', original_work_order_id: 'wo1' });
  });
  it('deletes only the original sibling and inserts an explicit null key', () => {
    const cleared = row('wo2', 'd1', '');
    const added = { ...row(null, null, '8'), originalAttribution: undefined };
    const diff = diffEntries([cleared, added], days, server, 'sheet');
    expect(diff.deletes).toEqual(['b']);
    expect(diff.upserts).toEqual([{ timesheet_id: 'sheet', project_id: 'p', entry_date: days[0], hours: 8, notes: null, work_order_id: null, discipline_id: null }]);
  });
});

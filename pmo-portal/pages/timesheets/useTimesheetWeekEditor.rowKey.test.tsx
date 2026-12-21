import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { useTimesheetWeekEditor } from './useTimesheetWeekEditor';
import { datesInWeek, entriesToGridRows } from './timesheetWeekModel';

vi.mock('@/src/components/blocks/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
const dates = datesInWeek(new Date(2026, 5, 1));
const entries = [
  { id: 'cell-a', project_id: 'p1', work_order_id: 'w1', discipline_id: null, entry_date: '2026-06-01', hours: 2, notes: null, project: { name: 'Project', code: 'P' } },
  { id: 'cell-b', project_id: 'p1', work_order_id: 'w2', discipline_id: null, entry_date: '2026-06-01', hours: 3, notes: null, project: { name: 'Project', code: 'P' } },
];
const rows = entriesToGridRows(entries as never, dates, 'Unknown', { groupByAttribution: true });
const wrapper = ({ children }: { children: React.ReactNode }) => <MemoryRouter>{children}</MemoryRouter>;
function setup() {
  const save = vi.fn();
  const remove = vi.fn();
  const entryMutations = { saveWeek: { isPending: false, mutate: save }, deleteRow: { isPending: false, mutate: remove }, isReconciling: false, reconciledDelete: null };
  const hook = renderHook(() => useTimesheetWeekEditor({
    currentTimesheet: { id: 'sheet', status: 'Draft', user_id: 'me' } as never,
    currentWeekEntries: entries as never, gridRows: rows, weekDates: dates, weekStartDate: dates[0], weekStartString: '2026-06-01',
    allProjects: [{ id: 'p1', name: 'Project', code: 'P', status: 'Ongoing Project' }] as never, signedInUserId: 'me',
    currentDate: dates[0], setCurrentDate: vi.fn(), lastWeekEntries: [], entryMutations: entryMutations as never,
    submit: { isPending: false, mutate: vi.fn() } as never,
  }), { wrapper });
  return { ...hook, save, remove };
}
describe('week editor composite rows', () => {
  it('edits a single sibling and passes its complete original values', () => {
    const { result, save } = setup();
    expect(result.current.view.editGridRows).toHaveLength(2);
    act(() => result.current.actions.setCell(rows[0].id, 0, '6'));
    act(() => result.current.actions.commitSave());
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ diff: expect.objectContaining({ upserts: [expect.objectContaining({ id: 'cell-a', hours: 6, original_hours: 2, original_notes: null, original_work_order_id: 'w1' })] }) }), expect.anything());
  });
  it('deletes only the selected sibling with a preimage', () => {
    const { result, remove } = setup();
    act(() => result.current.actions.requestDelete(rows[1].id));
    act(() => result.current.actions.confirmDeleteRow());
    expect(remove).toHaveBeenCalledWith(expect.objectContaining({ entryIds: ['cell-b'], deletePreconditions: [expect.objectContaining({ id: 'cell-b', original_hours: 3, original_work_order_id: 'w2' })] }), expect.anything());
    expect(result.current.view.editGridRows).toHaveLength(1);
  });
  it('keeps the same preimage when a stale save is retried', () => {
    const { result, save } = setup();
    save.mockImplementationOnce((_input, callbacks) => callbacks.onError({ code: '40001', message: 'changed' }));
    act(() => result.current.actions.setCell(rows[0].id, 0, '6'));
    act(() => result.current.actions.commitSave());
    act(() => result.current.actions.commitSave());
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0]).toEqual(save.mock.calls[0][0]);
    expect(result.current.view.editRawHours[rows[0].id][0]).toBe('6');
    expect(result.current.view.staleWeek).toBe(true);
  });
  it('blocks a collision instead of saving over the sibling', () => {
    const { result, save } = setup();
    act(() => result.current.actions.setAttribution(rows[0].id, { workOrderId: 'w2', disciplineId: null }));
    expect(result.current.view.duplicateRows).toBe(true);
    act(() => result.current.actions.commitSave());
    expect(save).not.toHaveBeenCalled();
  });
});

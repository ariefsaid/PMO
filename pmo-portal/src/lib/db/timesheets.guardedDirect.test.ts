import { beforeEach, describe, expect, it, vi } from 'vitest';
const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc, from } }));
import { deleteTimesheetEntry, upsertTimesheetEntries } from './timesheets';

const cell = { id: 'cell', timesheet_id: 'sheet', project_id: 'project', entry_date: '2026-06-03', hours: 7, notes: null,
  work_order_id: 'wo', discipline_id: null, original_work_order_id: 'wo', original_discipline_id: null, original_hours: 6, original_notes: null };
const deletion = { id: 'cell', timesheet_id: 'sheet', week_start_date: '2026-06-02', project_id: 'project', entry_date: '2026-06-03',
  original_work_order_id: 'wo', original_discipline_id: null, original_hours: 6, original_notes: null };
beforeEach(() => { rpc.mockReset(); from.mockReset(); rpc.mockResolvedValue({ data: 1, error: null }); });
describe('guarded direct-entry helpers', () => {
  it('routes a multi-sheet batch through one atomic guarded RPC with observed preimages', async () => {
    rpc.mockResolvedValueOnce({ data: 2, error: null });
    await upsertTimesheetEntries([cell, { ...cell, id: 'cell2', timesheet_id: 'sheet2' }]);
    expect(from).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('save_timesheet_entries_batch', { p_groups: [
      expect.objectContaining({ timesheet_id: 'sheet', upserts: [expect.objectContaining({ id: 'cell', original_hours: 6 })] }),
      expect.objectContaining({ timesheet_id: 'sheet2', upserts: [expect.objectContaining({ id: 'cell2', original_hours: 6 })] }),
    ] });
  });
  it('refuses an edit missing even a nullable original value', async () => {
    const { original_notes: _omitted, ...withoutNote } = cell;
    await expect(upsertTimesheetEntries([withoutNote])).rejects.toMatchObject({ code: '40001' });
    expect(rpc).not.toHaveBeenCalled();
  });
  it('deletes only the observed cell through the guarded week RPC', async () => {
    await deleteTimesheetEntry(deletion);
    expect(from).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('save_timesheet_week', expect.objectContaining({ p_timesheet_id: 'sheet', p_week_start_date: '2026-06-02', p_delete_ids: ['cell'],
      p_upserts: [expect.objectContaining({ delete: true, original_hours: 6, original_work_order_id: 'wo' })] }));
  });
  it('refuses id-only legacy deletes rather than reading a new preimage silently', async () => {
    await expect(deleteTimesheetEntry('cell')).rejects.toMatchObject({ code: '40001' });
    expect(rpc).not.toHaveBeenCalled();
  });
  it('preserves a server stale refusal', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '40001', message: 'changed' } });
    await expect(deleteTimesheetEntry(deletion)).rejects.toMatchObject({ code: '40001' });
  });
});

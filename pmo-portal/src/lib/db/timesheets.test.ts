import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// vi.hoisted mock setup — a chainable Supabase query builder (mirrors
// procurementLifecycle.test.ts). Each terminal (.order / .single / awaiting
// the builder for upsert/delete) resolves to the configured { data, error }.
// ---------------------------------------------------------------------------

const { mockFrom, mockSelect, mockEq, mockGte, mockLte, mockOrder, mockRange, mockInsert, mockSingle, mockUpsert, mockDelete, mockRpc } =
  vi.hoisted(() => ({
    mockFrom: vi.fn(),
    mockSelect: vi.fn(),
    mockEq: vi.fn(),
    mockGte: vi.fn(),
    mockLte: vi.fn(),
    mockOrder: vi.fn(),
    mockRange: vi.fn(),
    mockInsert: vi.fn(),
    mockSingle: vi.fn(),
    mockUpsert: vi.fn(),
    mockDelete: vi.fn(),
    mockRpc: vi.fn(),
  }));

vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: mockFrom, rpc: mockRpc } }));

import {
  listTimesheets,
  createDraftTimesheet,
  upsertTimesheetEntries,
  deleteTimesheetEntry,
  saveTimesheetWeek,
  TimesheetWriteError,
} from './timesheets';
import type { EntryUpsert } from '@/src/lib/timesheet-edit';

/** Build a chainable builder whose terminal await/.single()/.range() resolves to `resolved`. */
function builderResolving(resolved: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  mockSelect.mockReturnValue(builder);
  mockEq.mockReturnValue(builder);
  mockGte.mockReturnValue(builder);
  mockLte.mockReturnValue(builder);
  mockOrder.mockReturnValue(builder);
  builder.gt = () => builder;
  builder.limit = () => builder;
  mockRange.mockResolvedValue(resolved);
  mockInsert.mockReturnValue(builder);
  mockSingle.mockResolvedValue(resolved);
  // #541: the DAL now chains `.select('id')` onto the upsert, so `.upsert()` must return the
  // (thenable) builder rather than resolving straight to the result.
  mockUpsert.mockReturnValue(builder);
  mockDelete.mockReturnValue(builder);
  builder.select = mockSelect;
  builder.eq = mockEq;
  builder.gte = mockGte;
  builder.lte = mockLte;
  builder.order = mockOrder;
  builder.range = mockRange;
  builder.insert = mockInsert;
  builder.single = mockSingle;
  builder.upsert = mockUpsert;
  builder.delete = mockDelete;
  // .delete().eq(...) is itself awaited (no terminal): make the builder thenable.
  builder.then = (resolve: (v: typeof resolved) => void, reject?: (e: unknown) => void) =>
    Promise.resolve(resolved).then(resolve, reject);
  mockFrom.mockReturnValue(builder);
  return builder;
}

beforeEach(() => {
  mockRpc.mockReset();
  mockFrom.mockReset();
  mockSelect.mockReset();
  mockEq.mockReset();
  mockGte.mockReset();
  mockLte.mockReset();
  mockOrder.mockReset();
  mockRange.mockReset();
  mockInsert.mockReset();
  mockSingle.mockReset();
  mockUpsert.mockReset();
  mockDelete.mockReset();
  builderResolving({ data: [], error: null });
});

// ---------------------------------------------------------------------------
// listTimesheets — read path (unchanged contract)
// ---------------------------------------------------------------------------

describe('listTimesheets', () => {
  it('selects timesheets with nested entries+project, filtered by user_id, scanned by id then ordered by week desc (AC-608, FR-DAL-TS-001)', async () => {
    const rows = [{
      id: '70000000-0000-0000-0000-000000000002',
      user_id: '00000000-0000-0000-0000-0000000000a2',
      week_start_date: '2026-06-01', status: 'Draft',
      submitted_at: null, approved_by: null, approved_at: null,
      org_id: '00000000-0000-0000-0000-000000000001',
      entries: [
        { id: 'e1', timesheet_id: '70000000-0000-0000-0000-000000000002',
          project_id: '40000000-0000-0000-0000-000000000001', entry_date: '2026-06-01',
          hours: 6, notes: 'Client workshop',
          project: { name: 'Innovate Corp HQ Fit-Out', code: 'P001' } },
      ],
    }];
    builderResolving({ data: rows, error: null });
    const result = await listTimesheets('00000000-0000-0000-0000-0000000000a2');
    expect(mockFrom).toHaveBeenCalledWith('timesheets');
    expect(mockSelect).toHaveBeenCalledWith('*, entries:timesheet_entries(*, project:projects(name,short_name,code), work_order:work_orders(wo_number,title), discipline:cost_disciplines(name)), rejecter:profiles!timesheets_rejected_by_fkey(full_name)');
    expect(mockEq).toHaveBeenCalledWith('user_id', '00000000-0000-0000-0000-0000000000a2');
    expect(mockOrder).toHaveBeenCalledWith('id', { ascending: true });
    expect(result[0].entries[0].project?.name).toBe('Innovate Corp HQ Fit-Out');
    expect(result[0].entries[0].entry_date).toBe('2026-06-01');
  });

  it('returns weeks newest first even though the scan serves them in id order (AC-608)', async () => {
    builderResolving({
      data: [
        { id: 'a', week_start_date: '2026-05-04', entries: [] },
        { id: 'b', week_start_date: '2026-06-01', entries: [] },
        { id: 'c', week_start_date: '2026-05-18', entries: [] },
      ],
      error: null,
    });
    const result = await listTimesheets('u1');
    expect(result.map(r => r.id)).toEqual(['b', 'c', 'a']);
  });

  it('sends no org_id (RLS scopes it) (FR-DAL-TS-001)', async () => {
    builderResolving({ data: [], error: null });
    await listTimesheets('u1');
    expect(JSON.stringify(mockSelect.mock.calls)).not.toContain('org_id');
    expect(JSON.stringify(mockEq.mock.calls)).not.toContain('org_id');
  });

  it('throws on PostgREST error (AC-608)', async () => {
    builderResolving({ data: null, error: { message: 'boom' } });
    await expect(listTimesheets('u1')).rejects.toThrow('boom');
  });

  it('perf q12: with fromWeek it filters week_start_date >= fromWeek server-side and still keyset-scans the window; without it sends no date filter', async () => {
    builderResolving({ data: [], error: null });
    await listTimesheets('u1');
    expect(mockGte).not.toHaveBeenCalled();
    await listTimesheets('u1', { fromWeek: '2026-03-02' });
    expect(mockGte).toHaveBeenCalledWith('week_start_date', '2026-03-02');
    expect(mockOrder).toHaveBeenCalledWith('id', { ascending: true });
  });

  it('bounds a visible two-week window on both sides in the request', async () => {
    await listTimesheets('u1', { fromWeek: '2026-05-25', toWeek: '2026-06-01' });
    expect(mockGte).toHaveBeenCalledWith('week_start_date', '2026-05-25');
    expect(mockLte).toHaveBeenCalledWith('week_start_date', '2026-06-01');
  });

  it('data-layer perf hardening #4: does NOT range-bound the query when called with no page params (opt-in pagination)', async () => {
    builderResolving({ data: [], error: null });
    await listTimesheets('u1');
    expect(mockRange).not.toHaveBeenCalled();
  });

});

// ---------------------------------------------------------------------------
// createDraftTimesheet — Task 5 (AC-TSE-019 part, FR-TSE-017)
// ---------------------------------------------------------------------------

describe('createDraftTimesheet', () => {
  it('preserves structured database refusal detail on a failed write', async () => {
    builderResolving({ data: null, error: { message: 'ATT_LOCKED: changed wording', code: 'P0001', details: '{"date":"2026-06-08"}' } });
    await expect(createDraftTimesheet('2026-06-08', 'u1')).rejects.toMatchObject({
      message: 'ATT_LOCKED: changed wording', code: 'P0001', details: '{"date":"2026-06-08"}',
    });
  });
  it('AC-TSE-019: createDraftTimesheet inserts (user_id, week_start_date, status=Draft), sends NO org_id, throws TimesheetWriteError preserving error.code', async () => {
    const newRow = {
      id: 'ts-new', org_id: 'org-1', user_id: 'u1',
      week_start_date: '2026-06-08', status: 'Draft',
    };
    builderResolving({ data: newRow, error: null });

    const result = await createDraftTimesheet('2026-06-08', 'u1');

    expect(mockFrom).toHaveBeenCalledWith('timesheets');
    const payload = mockInsert.mock.calls[0][0];
    expect(payload).toMatchObject({ user_id: 'u1', week_start_date: '2026-06-08', status: 'Draft' });
    expect(payload).not.toHaveProperty('org_id');
    expect(mockSelect).toHaveBeenCalled();
    expect(mockSingle).toHaveBeenCalled();
    expect(result.id).toBe('ts-new');
  });

  it('AC-TSE-019: createDraftTimesheet throws TimesheetWriteError carrying error.code on PostgREST error', async () => {
    builderResolving({ data: null, error: { message: 'duplicate key', code: '23505' } });
    await expect(createDraftTimesheet('2026-06-08', 'u1')).rejects.toMatchObject({
      name: 'TimesheetWriteError', code: '23505',
    });
    await expect(createDraftTimesheet('2026-06-08', 'u1')).rejects.toBeInstanceOf(TimesheetWriteError);
  });
});

// ---------------------------------------------------------------------------
// upsertTimesheetEntries — Task 6 (AC-TSE-019 part, FR-TSE-017)
// ---------------------------------------------------------------------------

describe('upsertTimesheetEntries', () => {
  const entries: EntryUpsert[] = [
    { timesheet_id: 'ts1', project_id: 'p1', entry_date: '2026-06-08', hours: 6, notes: 'work' },
    { timesheet_id: 'ts1', project_id: 'p1', entry_date: '2026-06-09', hours: 4, notes: 'work' },
  ];
  it('uses one atomic guarded batch and sends no org id', async () => {
    mockRpc.mockResolvedValue({ data: 2, error: null });
    await upsertTimesheetEntries(entries);
    expect(mockRpc).toHaveBeenCalledWith('save_timesheet_entries_batch', { p_groups: [expect.objectContaining({
      timesheet_id: 'ts1', upserts: [expect.objectContaining({ is_new: true }), expect.objectContaining({ is_new: true })],
    })] });
    expect(mockFrom).not.toHaveBeenCalled();
    expect(JSON.stringify(mockRpc.mock.calls)).not.toContain('org_id');
  });
  it('does nothing for an empty list', async () => {
    await upsertTimesheetEntries([]);
    expect(mockRpc).not.toHaveBeenCalled();
  });
  it('preserves authorization and stale errors', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'rls', code: '42501' } });
    await expect(upsertTimesheetEntries(entries)).rejects.toMatchObject({ name: 'TimesheetWriteError', code: '42501' });
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'stale', code: '40001' } });
    await expect(upsertTimesheetEntries(entries)).rejects.toMatchObject({ code: '40001' });
  });
  it('rejects an unexpected result count instead of claiming success', async () => {
    mockRpc.mockResolvedValue({ data: 1, error: null });
    await expect(upsertTimesheetEntries(entries)).rejects.toMatchObject({ code: '42501' });
  });
  it('rejects an invalid day before writing', async () => {
    await expect(upsertTimesheetEntries([{ ...entries[0], entry_date: '2026-02-30' }])).rejects.toMatchObject({ code: '22023' });
    expect(mockRpc).not.toHaveBeenCalled();
  });
});

describe('deleteTimesheetEntry', () => {
  const preimage = { id: 'entry-1', timesheet_id: 'ts1', week_start_date: '2026-06-08', project_id: 'p1', entry_date: '2026-06-08',
    original_work_order_id: null, original_discipline_id: null, original_hours: 4, original_notes: null };
  it('sends an observed preimage through the guarded week RPC', async () => {
    mockRpc.mockResolvedValue({ data: 'ts1', error: null });
    await deleteTimesheetEntry(preimage);
    expect(mockRpc).toHaveBeenCalledWith('save_timesheet_week', expect.objectContaining({ p_timesheet_id: 'ts1', p_delete_ids: ['entry-1'],
      p_upserts: [expect.objectContaining({ delete: true, id: 'entry-1', original_hours: 4 })] }));
    expect(mockFrom).not.toHaveBeenCalled();
  });
  it('refuses an id-only deletion and retains the observed entry', async () => {
    await expect(deleteTimesheetEntry('entry-1')).rejects.toMatchObject({ code: '40001' });
    expect(mockRpc).not.toHaveBeenCalled();
  });
  it('preserves database refusal codes', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'rls', code: '42501' } });
    await expect(deleteTimesheetEntry(preimage)).rejects.toMatchObject({ name: 'TimesheetWriteError', code: '42501' });
  });
});

it('AC-RSN-004 timesheet reads include the visible rejecting profile', async () => {
  builderResolving({ data: [{ id: 'x', week_start_date: '2026-01-01', entries: [], rejection_reason: 'reason', rejected_by: 'u1', rejected_at: '2026-01-01', rejecter: { full_name: 'Approver' } }], error: null });
  const result = await listTimesheets('u1');
  expect(result[0]).toMatchObject({ rejection_reason: 'reason', rejected_by: 'u1', rejected_at: '2026-01-01', rejecter: { full_name: 'Approver' } });
  expect(mockSelect.mock.calls[0][0]).toContain('timesheets_rejected_by_fkey');
});

it('AC-RSN-004 maps missing legacy timesheet decision fields to null', async () => {
  builderResolving({ data: [{ id: 'legacy', week_start_date: '2026-01-01', entries: [] }], error: null });
  expect((await listTimesheets('u1'))[0]).toMatchObject({ rejection_reason: null, rejected_by: null, rejected_at: null });
});


it('week save forwards persisted identity and both original nullable keys', async () => {
  mockRpc.mockResolvedValue({ data: 'sheet', error: null });
  await saveTimesheetWeek('sheet', '2026-06-08', [{ id: 'entry', timesheet_id: 'sheet', project_id: 'p', entry_date: '2026-06-08', hours: 7, notes: null, work_order_id: 'w', discipline_id: null, original_work_order_id: null, original_discipline_id: 'd', original_hours: 5, original_notes: null }], []);
  expect(mockRpc).toHaveBeenCalledWith('save_timesheet_week', expect.objectContaining({ p_upserts: [{ id: 'entry', project_id: 'p', entry_date: '2026-06-08', hours: 7, notes: null, work_order_id: 'w', discipline_id: null, original_work_order_id: null, original_discipline_id: 'd', original_hours: 5, original_notes: null }] }));
});


it('week save marks inserts and carries guarded delete preimages', async () => {
  mockRpc.mockResolvedValue({ data: 'sheet', error: null });
  const deletion = { id: 'old', project_id: 'p', entry_date: '2026-06-08', original_work_order_id: null, original_discipline_id: 'd', original_hours: 3, original_notes: 'old' };
  await saveTimesheetWeek('sheet', '2026-06-08', [{ id: 'new-id', is_new: true, timesheet_id: 'sheet', project_id: 'p', entry_date: '2026-06-08', hours: 4, notes: null, work_order_id: 'w', discipline_id: null }], ['old'], [deletion]);
  expect(mockRpc).toHaveBeenCalledWith('save_timesheet_week', expect.objectContaining({ p_upserts: [expect.objectContaining({ id: 'new-id', is_new: true, work_order_id: 'w', discipline_id: null }), { ...deletion, delete: true }], p_delete_ids: ['old'] }));
});

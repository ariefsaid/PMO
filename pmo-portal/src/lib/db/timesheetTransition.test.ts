import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// vi.hoisted mock setup — mirrors procurementLifecycle.test.ts builder pattern
// ---------------------------------------------------------------------------

const { mockRpc, mockFrom, mockSelect, mockEq, mockNeq, mockOrder, mockOr } = vi.hoisted(() => {
  const mockRpc = vi.fn();
  const mockFrom = vi.fn();
  const mockSelect = vi.fn();
  const mockEq = vi.fn();
  const mockNeq = vi.fn();
  const mockOrder = vi.fn();
  const mockOr = vi.fn();
  return { mockRpc, mockFrom, mockSelect, mockEq, mockNeq, mockOrder, mockOr };
});

vi.mock('@/src/lib/supabase/client', () => ({
  supabase: { from: mockFrom, rpc: mockRpc },
}));

import {
  timesheetActions,
  submitTimesheet,
  approveTimesheet,
  rejectTimesheet,
  reopenTimesheet,
  attestTimesheetNoErpDocument,
  listTimesheetsAwaitingApproval,
} from './timesheetTransition';

// ---------------------------------------------------------------------------
// Builder helpers (mirrors procurementLifecycle.test.ts)
// ---------------------------------------------------------------------------

function makeRpcBuilder(resolved: { data: unknown; error: unknown }) {
  const builder = {
    then: (resolve: (v: typeof resolved) => void, reject?: (e: unknown) => void) =>
      Promise.resolve(resolved).then(resolve, reject),
  };
  mockRpc.mockReturnValue(builder);
  return builder;
}

function makeFromBuilder(resolved: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  builder.select = mockSelect.mockReturnValue(builder);
  builder.eq = mockEq.mockReturnValue(builder);
  builder.neq = mockNeq.mockReturnValue(builder);
  builder.order = mockOrder.mockReturnValue(builder);
  builder.or = mockOr.mockReturnValue(builder);
  builder.gt = () => builder;
  builder.limit = () => builder;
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
  mockNeq.mockReset();
  mockOrder.mockReset();
  mockOr.mockReset();
});

// ---------------------------------------------------------------------------
// B1/B2 — Transition map (AC-900) lives at pgTAP now: the RPC transition_timesheet (0180) is the
// enforcement authority — supabase/tests/timesheet_transition_map.test.sql (#1710 re-home).
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// B3 — Action-gate helper (AC-901)
// ---------------------------------------------------------------------------

describe('timesheetActions', () => {
  it("AC-901: timesheetActions offers Submit to the owner of a Draft sheet, nothing on the owner's Submitted sheet (SoD), Approve/Reject to an approver of a Submitted sheet (FR-TS-004/005)", () => {
    // Owner sees Draft → Submit enabled
    expect(timesheetActions('Draft', true, false)).toEqual({
      submit: true,
      approve: false,
      reject: false,
      reopen: false,
    });

    // Owner viewing own Submitted sheet → SoD: no actions
    expect(timesheetActions('Submitted', true, false)).toEqual({
      submit: false,
      approve: false,
      reject: false,
      reopen: false,
    });

    // Approver (non-owner) viewing Submitted sheet → Approve + Reject enabled
    expect(timesheetActions('Submitted', false, true)).toEqual({
      submit: false,
      approve: true,
      reject: true,
      reopen: false,
    });
  });

  it('AC-TSC-020: timesheetActions offers Re-open to an approver (never the owner) of an Approved sheet (Slice A)', () => {
    // Approver (non-owner) viewing an Approved sheet → Re-open enabled (the owner is excluded — SoD).
    expect(timesheetActions('Approved', false, true)).toEqual({
      submit: false,
      approve: false,
      reject: false,
      reopen: true,
    });
    // The owner viewing their OWN Approved sheet → no re-open (SoD: an owner never re-opens their own
    // approved sheet, even if they are also an approver).
    expect(timesheetActions('Approved', true, true)).toEqual({
      submit: false,
      approve: false,
      reject: false,
      reopen: false,
    });
  });
});

// ---------------------------------------------------------------------------
// B4 — DAL RPC error surfacing + param/no-org-id (AC-902)
// ---------------------------------------------------------------------------

describe('submitTimesheet / approveTimesheet / rejectTimesheet', () => {
  it('AC-902: every transition and attest RPC refusal keeps its SQLSTATE and detail on the thrown error', async () => {
    const calls = [
      () => submitTimesheet('ts'),
      () => approveTimesheet('ts'),
      () => rejectTimesheet('ts'),
      () => reopenTimesheet('ts'),
      () => attestTimesheetNoErpDocument('ts', 'checked'),
    ];
    for (const call of calls) {
      makeRpcBuilder({ data: null, error: { message: 'refused', code: 'P0001', details: 'sheet-state' } });
      await expect(call()).rejects.toMatchObject({ message: 'refused', code: 'P0001', details: 'sheet-state' });
    }
  });

  it('AC-902: submitTimesheet/approveTimesheet/rejectTimesheet surface the RPC 42501/P0001 error and send {p_timesheet_id,p_to,p_notes} with no org_id (FR-TS-002/010)', async () => {
    // Error path: should throw
    makeRpcBuilder({ data: null, error: { message: 'not authorized', code: '42501' } });
    await expect(approveTimesheet('ts-id')).rejects.toThrow('not authorized');

    // Submit: success + correct args
    makeRpcBuilder({ data: null, error: null });
    await submitTimesheet('ts-id');
    expect(mockRpc).toHaveBeenCalledWith('transition_timesheet', {
      p_timesheet_id: 'ts-id',
      p_to: 'Submitted',
      // Regenerated RPC arg types encode optional args as omit-not-null (types regen, P2 assembly).
    });
    expect(JSON.stringify(mockRpc.mock.calls)).not.toContain('org_id');

    // Approve: with notes
    makeRpcBuilder({ data: null, error: null });
    await approveTimesheet('ts-id', 'looks good');
    expect(mockRpc).toHaveBeenCalledWith('transition_timesheet', {
      p_timesheet_id: 'ts-id',
      p_to: 'Approved',
      p_notes: 'looks good',
    });

    // Reject: no notes → omit (omit-when-undefined)
    makeRpcBuilder({ data: null, error: null });
    await rejectTimesheet('ts-id');
    expect(mockRpc).toHaveBeenCalledWith('transition_timesheet', {
      p_timesheet_id: 'ts-id',
      p_to: 'Rejected',
      // Regenerated RPC arg types encode optional args as omit-not-null (types regen, P2 assembly).
    });
  });

  it('AC-RSN-004 timesheet rejection forwards its reason', async () => {
    makeRpcBuilder({ data: null, error: null });
    await rejectTimesheet('ts-id', 'correct the hours');
    expect(mockRpc).toHaveBeenCalledWith('transition_timesheet', { p_timesheet_id: 'ts-id', p_to: 'Rejected', p_notes: 'correct the hours' });
  });

  it('does not send org_id to the RPC (FR-TS-009/010)', async () => {
    makeRpcBuilder({ data: null, error: null });
    await submitTimesheet('ts-id');
    expect(JSON.stringify(mockRpc.mock.calls)).not.toContain('org_id');
  });
});

// ---------------------------------------------------------------------------
// B5 — listTimesheetsAwaitingApproval shape + SoD filter (AC-903)
// ---------------------------------------------------------------------------

describe('listTimesheetsAwaitingApproval', () => {
  it("AC-903: listTimesheetsAwaitingApproval selects Submitted sheets, neq user_id (SoD), joins owner + entries, keyset-scans by id, sends no org_id (FR-TS-011)", async () => {
    const rows = [
      {
        id: 'ts-1',
        user_id: 'other-user',
        week_start_date: '2026-06-01',
        status: 'Submitted',
        entries: [
          {
            id: 'e1',
            hours: '8.00',
            project: { name: 'Project A', code: 'PA' },
          },
        ],
        owner: { full_name: 'Dave Engineer', manager_id: 'self-id' },
      },
    ];

    makeFromBuilder({ data: rows, error: null });

    const result = await listTimesheetsAwaitingApproval('self-id', 'Project Manager');

    expect(mockFrom).toHaveBeenCalledWith('timesheets');
    expect(mockSelect).toHaveBeenCalledWith(
      '*, owner:profiles!timesheets_user_id_fkey!inner(full_name,manager_id), entries:timesheet_entries(*, project:projects(name,short_name,code), work_order:work_orders(wo_number,title), discipline:cost_disciplines(name))',
    );
    expect(mockEq).toHaveBeenCalledWith('status', 'Submitted');
    expect(mockNeq).toHaveBeenCalledWith('user_id', 'self-id');
    expect(mockOrder).toHaveBeenCalledWith('id', { ascending: true });

    // No org_id sent
    expect(JSON.stringify(mockEq.mock.calls)).not.toContain('org_id');
    expect(JSON.stringify(mockNeq.mock.calls)).not.toContain('org_id');

    // hours normalised to number
    expect(result[0].entries[0].hours).toBe(8);
  });

  const approvalRows = [
    { id: 'assigned', user_id: 'worker-1', status: 'Submitted', week_start_date: '2026-06-03', owner: { full_name: 'Assigned', manager_id: 'manager-1' }, entries: [] },
    { id: 'other-manager', user_id: 'worker-2', status: 'Submitted', week_start_date: '2026-06-02', owner: { full_name: 'Other', manager_id: 'manager-2' }, entries: [] },
    { id: 'unassigned', user_id: 'worker-3', status: 'Submitted', week_start_date: '2026-06-01', owner: { full_name: 'Unassigned', manager_id: null }, entries: [] },
    { id: 'self', user_id: 'manager-1', status: 'Submitted', week_start_date: '2026-05-31', owner: { full_name: 'Manager', manager_id: 'manager-9' }, entries: [] },
    { id: 'missing-owner', user_id: 'worker-4', status: 'Submitted', week_start_date: '2026-05-30', owner: null, entries: [] },
  ];

  it('AC-903: the queue lists the newest week first even though the scan serves rows in id order', async () => {
    const mk = (id: string, week: string) => ({
      id, user_id: `w-${id}`, status: 'Submitted', week_start_date: week,
      owner: { full_name: id, manager_id: 'manager-1' }, entries: [],
    });
    makeFromBuilder({ data: [mk('a', '2026-05-04'), mk('b', '2026-06-01'), mk('c', '2026-05-18')], error: null });
    const result = await listTimesheetsAwaitingApproval('manager-1', 'Admin');
    expect(result.map(sheet => sheet.id)).toEqual(['b', 'c', 'a']);
  });

  it('AC-903: a manager receives only sheets assigned to that manager', async () => {
    makeFromBuilder({ data: approvalRows, error: null });
    const result = await listTimesheetsAwaitingApproval('manager-1', 'Project Manager');
    expect(result.map(sheet => sheet.id)).toEqual(['assigned']);
  });

  it('AC-903: an Executive receives only sheets whose owner has no manager', async () => {
    makeFromBuilder({ data: approvalRows, error: null });
    const result = await listTimesheetsAwaitingApproval('executive-1', 'Executive');
    expect(result.map(sheet => sheet.id)).toEqual(['unassigned']);
  });

  it('AC-903: an Admin receives every other submitted sheet, including assigned and unassigned owners', async () => {
    makeFromBuilder({ data: approvalRows, error: null });
    const result = await listTimesheetsAwaitingApproval('manager-1', 'Admin');
    expect(result.map(sheet => sheet.id)).toEqual(['assigned', 'other-manager', 'unassigned']);
  });

  it('AC-903: a non-assignee manager receives no sheets', async () => {
    makeFromBuilder({ data: approvalRows.filter(row => row.id !== 'self'), error: null });
    const result = await listTimesheetsAwaitingApproval('manager-9', 'Project Manager');
    expect(result).toEqual([]);
  });

  it.each(['Engineer', 'Finance'] as const)('AC-903: %s sees assigned records with a server-side manager filter', async role => {
    makeFromBuilder({ data: approvalRows, error: null });
    const rows = await listTimesheetsAwaitingApproval('manager-1', role);
    expect(rows.map(row => row.id)).toEqual(['assigned']);
    expect(mockEq).toHaveBeenCalledWith('owner.manager_id', 'manager-1');
  });

  it('AC-903: Executive server filtering includes assigned and unmanaged records', async () => {
    makeFromBuilder({ data: approvalRows, error: null });
    await listTimesheetsAwaitingApproval('manager-1', 'Executive');
    expect(mockOr).toHaveBeenCalledWith('manager_id.eq.manager-1,manager_id.is.null', { referencedTable: 'owner' });
  });

  it('AC-903: a missing joined owner is excluded rather than treated as unassigned', async () => {
    makeFromBuilder({ data: [approvalRows[4]], error: null });
    const result = await listTimesheetsAwaitingApproval('executive-1', 'Executive');
    expect(result).toEqual([]);
  });

  it('throws on PostgREST error (FR-TS-011)', async () => {
    makeFromBuilder({ data: null, error: { message: 'select failed' } });
    await expect(listTimesheetsAwaitingApproval('self-id', 'Project Manager')).rejects.toThrow('select failed');
  });
});

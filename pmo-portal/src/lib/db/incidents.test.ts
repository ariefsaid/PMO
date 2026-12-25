import { describe, it, expect, vi, beforeEach } from 'vitest';

// A flexible chainable mock of the supabase query builder. Each terminal call
// (the awaited one) resolves the queued result; we assert the recorded calls.
// Mirrors src/lib/db/companies.test.ts (the reference template).
const h = vi.hoisted(() => {
  const result = { value: { data: null as unknown, error: null as unknown, count: undefined as number | null | undefined } as { data: unknown; error: unknown; count?: number | null } };
  const calls = {
    from: [] as unknown[],
    select: [] as unknown[],
    eq: [] as unknown[],
    neq: [] as unknown[],
    is: [] as unknown[],
    order: [] as unknown[],
    or: [] as unknown[],
    range: [] as unknown[],
    insert: [] as unknown[],
    update: [] as unknown[],
    delete: 0,
    single: 0,
    maybeSingle: 0,
  };
  const builder: Record<string, unknown> = {};
  const chain = (name: keyof typeof calls) => (...args: unknown[]) => {
    if (name === 'delete' || name === 'single' || name === 'maybeSingle') {
      (calls[name] as number)++;
    } else {
      (calls[name] as unknown[]).push(args.length === 1 ? args[0] : args);
    }
    return builder;
  };
  builder.select = chain('select');
  builder.eq = chain('eq');
  builder.neq = chain('neq');
  builder.is = chain('is');
  builder.order = chain('order');
  builder.or = chain('or');
  builder.range = chain('range');
  builder.insert = chain('insert');
  builder.update = chain('update');
  builder.delete = chain('delete');
  builder.single = chain('single');
  builder.maybeSingle = chain('maybeSingle');
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result.value);
  const from = vi.fn((table: string) => {
    calls.from.push(table);
    return builder;
  });
  return { from, calls, result, upload: vi.fn(async () => ({ data: null, error: null })), remove: vi.fn(async () => ({ data: null, error: null })) };
});

vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, storage: { from: () => ({ upload: h.upload, remove: h.remove }) } } }));

import {
  listIncidents,
  listIncidentSearchRows,
  listIncidentsPage,
  countIncidents,
  getIncident,
  createIncident,
  updateIncident,
  transitionIncident,
  deleteIncident,
  uploadIncidentFile,
  INCIDENT_FILE_ACCEPT,
} from './incidents';
import { AppError } from '@/src/lib/appError';

beforeEach(() => {
  h.from.mockClear();
  for (const k of Object.keys(h.calls) as (keyof typeof h.calls)[]) {
    if (typeof h.calls[k] === 'number') (h.calls[k] as unknown) = 0;
    else (h.calls[k] as unknown[]).length = 0;
  }
  h.result.value = { data: null, error: null, count: undefined };
});

describe('AC-IN-001 listIncidents (org-scoped, newest first)', () => {
  it('AC-IN-001: selects all incidents in the org, never sends org_id, ordered by incident_date desc', async () => {
    h.result.value = {
      data: [{ id: 'i1', type: 'Near Miss', severity: 'Low', status: 'Open', incident_date: '2026-03-15' }],
      error: null,
    };
    const result = await listIncidents();
    expect(h.calls.from).toEqual(['incident_reports']);
    // org_id is never sent on a read (RLS scopes it)
    expect(JSON.stringify(h.calls)).not.toContain('org_id');
    // ordered by incident_date, newest first
    expect(h.calls.order).toContainEqual(['incident_date', { ascending: false }]);
    expect(result[0].type).toBe('Near Miss');
  });

  it('AC-IN-001: applies the optional status filter (Open/Investigating/Closed)', async () => {
    h.result.value = { data: [], error: null };
    await listIncidents({ status: 'Investigating' });
    expect(h.calls.eq).toContainEqual(['status', 'Investigating']);
  });

  it('FR-WORP-025: filters the issue read to the current work order', async () => {
    h.result.value = { data: [], error: null };
    await listIncidents({ workOrderId: 'wo-1' });
    expect(h.calls.eq).toContainEqual(['work_order_id', 'wo-1']);
  });

  it('AC-IN-001: returns [] when supabase returns null data', async () => {
    h.result.value = { data: null, error: null };
    await expect(listIncidents()).resolves.toEqual([]);
  });

  it('AC-IN-001: throws AppError preserving the PG code on a read error', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(listIncidents()).rejects.toMatchObject({ message: 'denied', code: '42501' });
    await expect(listIncidents()).rejects.toBeInstanceOf(AppError);
  });
});

describe('listIncidentSearchRows (the search palette reads only what it shows)', () => {
  it('selects id and type alone, not the whole incident row', async () => {
    h.result.value = { data: [{ id: 'i1', type: 'Near Miss' }], error: null };
    const result = await listIncidentSearchRows();
    expect(h.calls.from).toContain('incident_reports');
    expect(h.calls.select).toContain('id, type');
    expect(h.calls.select).not.toContain('*');
    expect(result).toEqual([{ id: 'i1', type: 'Near Miss' }]);
  });
});

describe('#1991 listIncidentsPage (server-side status filter, search, paging)', () => {
  it('requests one exact-counted page: range, newest first with a total order, no org_id', async () => {
    h.result.value = { data: [{ id: 'i1' }], error: null, count: 120 };
    const page = await listIncidentsPage({ page: 3, pageSize: 50 });
    expect(h.calls.select).toContainEqual(['*', { count: 'exact' }]);
    expect(h.calls.range).toContainEqual([100, 149]);
    expect(h.calls.order).toContainEqual(['incident_date', { ascending: false }]);
    expect(h.calls.order).toContainEqual(['id', { ascending: true }]);
    expect(JSON.stringify(h.calls)).not.toContain('org_id');
    expect(page).toEqual({ rows: [{ id: 'i1' }], total: 120 });
  });

  it('limits a project-scoped register to the selected project', async () => {
    h.result.value = { data: [], error: null, count: 0 };
    await listIncidentsPage({ page: 1, pageSize: 50, projectId: 'p1' });
    expect(h.calls.eq).toContainEqual(['project_id', 'p1']);
  });

  it('limits a work-order-scoped register to the selected SPK', async () => {
    h.result.value = { data: [], error: null, count: 0 };
    await listIncidentsPage({ page: 1, pageSize: 50, workOrderId: 'wo-1' });
    expect(h.calls.eq).toContainEqual(['work_order_id', 'wo-1']);
  });

  it('applies the status filter and the escaped type/location search on the server', async () => {
    h.result.value = { data: [], error: null, count: 0 };
    await listIncidentsPage({ page: 1, pageSize: 50, status: 'Closed', search: ' 100%_"x ' });
    expect(h.calls.eq).toContainEqual(['status', 'Closed']);
    expect(h.calls.or).toContainEqual('type.ilike."%100\\\\%\\\\_\\"x%",location.ilike."%100\\\\%\\\\_\\"x%"');
  });

  it('sends no status or search clause when unfiltered', async () => {
    h.result.value = { data: [], error: null, count: 0 };
    await listIncidentsPage({ page: 1, pageSize: 50 });
    expect(h.calls.eq).toEqual([]);
    expect(h.calls.or).toEqual([]);
  });

  it('throws AppError (code kept) on a read error and when the total is unresolved', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' }, count: null };
    await expect(listIncidentsPage({ page: 1, pageSize: 50 })).rejects.toMatchObject({ code: '42501' });
    h.result.value = { data: [], error: null, count: null };
    await expect(listIncidentsPage({ page: 1, pageSize: 50 })).rejects.toMatchObject({ code: 'COUNT_UNRESOLVED' });
  });
});

describe('#1991 listIncidents (full set for export, honours status + search)', () => {
  it('exports only incidents belonging to the selected project', async () => {
    h.result.value = { data: [], error: null };
    await listIncidents({ projectId: 'p1' });
    expect(h.calls.eq).toContainEqual(['project_id', 'p1']);
  });

  it('applies the status filter and the escaped search to the full read', async () => {
    h.result.value = { data: [{ id: 'i1' }], error: null };
    await listIncidents({ status: 'Closed', search: ' 100% ' });
    expect(h.calls.eq).toContainEqual(['status', 'Closed']);
    expect(h.calls.or).toContainEqual('type.ilike."%100\\\\%%",location.ilike."%100\\\\%%"');
  });
});

describe('#1991 countIncidents (unfiltered total, head count, no row bodies)', () => {
  it('counts all non-closed readable incidents without fetching a page', async () => {
    h.result.value = { data: null, error: null, count: 1234 };
    await expect(countIncidents({ open: true })).resolves.toBe(1234);
    expect(h.calls.select).toContainEqual(['id', { count: 'exact', head: true }]);
    expect(h.calls.neq).toContainEqual(['status', 'Closed']);
    expect(h.calls.range).toEqual([]);
    expect(JSON.stringify(h.calls)).not.toContain('org_id');
  });
  it('reads an exact head count', async () => {
    h.result.value = { data: null, error: null, count: 7 };
    await expect(countIncidents()).resolves.toBe(7);
    expect(h.calls.select).toContainEqual(['id', { count: 'exact', head: true }]);
  });

  it('counts only the selected project and SPK when embedded in a project record', async () => {
    h.result.value = { data: null, error: null, count: 4 };
    await expect(countIncidents({ projectId: 'p1', workOrderId: 'wo-1' })).resolves.toBe(4);
    expect(h.calls.eq).toContainEqual(['project_id', 'p1']);
    expect(h.calls.eq).toContainEqual(['work_order_id', 'wo-1']);
    expect(h.calls.select).toContainEqual(['id', { count: 'exact', head: true }]);
  });
});

describe('AC-IN-002 getIncident', () => {
  it('AC-IN-002: selects a single incident by id, no org_id', async () => {
    h.result.value = { data: { id: 'i1', type: 'Spill', severity: 'High', status: 'Open' }, error: null };
    const row = await getIncident('i1');
    expect(h.calls.from).toEqual(['incident_reports']);
    expect(h.calls.eq).toContainEqual(['id', 'i1']);
    expect(h.calls.maybeSingle).toBe(1);
    expect(JSON.stringify(h.calls)).not.toContain('org_id');
    expect(row?.type).toBe('Spill');
  });

  it('#3757: reads the assignee, project and work order names with the issue', async () => {
    h.result.value = { data: { id: 'i1' }, error: null };
    await getIncident('i1');
    const select = String(h.calls.select?.[0] ?? '');
    expect(select).toContain('assignee:profiles!assignee_id(full_name, email)');
    expect(select).toContain('project:projects!project_id(name, short_name)');
    expect(select).toContain('work_order:work_orders!work_order_id(wo_number, title)');
  });

  it('AC-IN-002: returns null when no row found', async () => {
    h.result.value = { data: null, error: null };
    await expect(getIncident('missing')).resolves.toBeNull();
  });

  it('AC-IN-002: throws AppError with code on error', async () => {
    h.result.value = { data: null, error: { message: 'kaboom', code: 'PGRST116x' } };
    await expect(getIncident('i1')).rejects.toMatchObject({ code: 'PGRST116x' });
  });
});

describe('AC-IN-003 createIncident (any member files; reporter + org_id server-stamped)', () => {
  it('AC-IN-003: inserts the form fields, NEVER org_id, NEVER status (defaults Open server-side), returns the new row', async () => {
    h.result.value = {
      data: { id: 'new', type: 'Near Miss', severity: 'Medium', status: 'Open', incident_date: '2026-06-08' },
      error: null,
    };
    const row = await createIncident({
      incident_date: '2026-06-08',
      type: 'Near Miss',
      severity: 'Medium',
      location: 'Site B',
      description: 'Trip hazard',
    });
    expect(h.calls.from).toEqual(['incident_reports']);
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert).toMatchObject({
      incident_date: '2026-06-08',
      type: 'Near Miss',
      severity: 'Medium',
      location: 'Site B',
      description: 'Trip hazard',
    });
    // org_id, status and reported_by are NEVER sent by the client (RLS / column
    // default / DB trigger stamp them); only org_id is forbidden-by-RLS, status
    // defaults Open, reporter is server-resolved.
    expect(JSON.stringify(h.calls.insert)).not.toContain('org_id');
    expect(insert).not.toHaveProperty('status');
    expect(insert).not.toHaveProperty('id');
    expect(h.calls.single).toBe(1);
    expect(row.id).toBe('new');
  });

  it('AC-IN-003: omits empty optional fields (location/description) so they persist as NULL', async () => {
    h.result.value = { data: { id: 'n2' }, error: null };
    await createIncident({ incident_date: '2026-06-08', type: 'Other', severity: 'Low' });
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert).not.toHaveProperty('location');
    expect(insert).not.toHaveProperty('description');
  });

  it('AC-IN-003: throws AppError preserving code 42501 when RLS denies the insert', async () => {
    h.result.value = { data: null, error: { message: 'new row violates RLS', code: '42501' } };
    await expect(
      createIncident({ incident_date: '2026-06-08', type: 'X', severity: 'Low' }),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

describe('AC-IN-004 updateIncident (managers edit incident detail)', () => {
  it('AC-IN-004: updates the editable fields by id, NEVER org_id/status', async () => {
    h.result.value = { data: [{ id: 'i1' }], error: null };
    await updateIncident('i1', {
      incident_date: '2026-06-09',
      type: 'Spill',
      severity: 'High',
      location: 'HQ',
      description: 'Updated',
    });
    expect(h.calls.from).toEqual(['incident_reports']);
    const patch = h.calls.update[0] as Record<string, unknown>;
    expect(patch).toMatchObject({ type: 'Spill', severity: 'High' });
    expect(h.calls.eq).toContainEqual(['id', 'i1']);
    expect(JSON.stringify(h.calls.update)).not.toContain('org_id');
    expect(patch).not.toHaveProperty('status');
  });

  it('AC-IN-004: throws AppError with code on a denied update', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(
      updateIncident('i1', { incident_date: '2026-06-09', type: 'Y', severity: 'Low' }),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('#534: a using-denied update (0 rows matched, no error) throws 42501 instead of resolving as success', async () => {
    h.result.value = { data: [], error: null };
    await expect(
      updateIncident('i1', { incident_date: '2026-06-09', type: 'Y', severity: 'Low' }),
    ).rejects.toBeInstanceOf(AppError);
    await expect(
      updateIncident('i1', { incident_date: '2026-06-09', type: 'Y', severity: 'Low' }),
    ).rejects.toMatchObject({ code: '42501' });
    expect(h.calls.update.length).toBeGreaterThan(0);
  });
});

describe('AC-IN-PROJ-009 project_id link (create/edit set it; read selects it)', () => {
  it('AC-IN-PROJ-009: createIncident sends project_id when a project is selected', async () => {
    h.result.value = { data: { id: 'np', project_id: 'p1' }, error: null };
    await createIncident({
      incident_date: '2026-06-21',
      type: 'Spill',
      severity: 'High',
      project_id: 'p1',
    });
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert).toMatchObject({ project_id: 'p1' });
    // org_id is still never sent (same-org guard + RLS are the authority)
    expect(JSON.stringify(h.calls.insert)).not.toContain('org_id');
  });

  it('AC-IN-PROJ-009: createIncident omits project_id when none is selected (persists NULL)', async () => {
    h.result.value = { data: { id: 'np2' }, error: null };
    await createIncident({ incident_date: '2026-06-21', type: 'Other', severity: 'Low' });
    const insert = h.calls.insert[0] as Record<string, unknown>;
    expect(insert).not.toHaveProperty('project_id');
  });

  it('AC-IN-PROJ-009: updateIncident writes project_id (null when cleared, so the link is removable)', async () => {
    h.result.value = { data: [{ id: 'i1' }], error: null };
    // Linking
    await updateIncident('i1', {
      incident_date: '2026-06-21',
      type: 'Spill',
      severity: 'High',
      project_id: 'p2',
    });
    expect(h.calls.update[0]).toMatchObject({ project_id: 'p2' });

    // Clearing the link writes NULL, not omitted (so an edit can unlink).
    h.calls.update.length = 0;
    await updateIncident('i1', { incident_date: '2026-06-21', type: 'Spill', severity: 'High' });
    expect((h.calls.update[0] as Record<string, unknown>).project_id).toBeNull();
  });
});

describe('AC-IN-004 transitionIncident (Open→Investigating→Closed status workflow, managers only)', () => {
  it('AC-IN-004: sets ONLY status by id, NEVER org_id', async () => {
    h.result.value = { data: [{ id: 'i1' }], error: null };
    await transitionIncident('i1', 'Investigating');
    expect(h.calls.from).toEqual(['incident_reports']);
    expect(h.calls.update).toEqual([{ status: 'Investigating' }]);
    expect(h.calls.eq).toContainEqual(['id', 'i1']);
    expect(JSON.stringify(h.calls.update)).not.toContain('org_id');
  });

  it('AC-IN-004: throws AppError preserving 42501 when a non-manager update is denied by RLS', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(transitionIncident('i1', 'Closed')).rejects.toMatchObject({ code: '42501' });
  });

  it('#534: a using-denied transition (0 rows matched, no error) throws 42501 instead of resolving as success', async () => {
    h.result.value = { data: [], error: null };
    await expect(transitionIncident('i1', 'Closed')).rejects.toBeInstanceOf(AppError);
    await expect(transitionIncident('i1', 'Closed')).rejects.toMatchObject({ code: '42501' });
    expect(h.calls.update.length).toBeGreaterThan(0);
  });
});

describe('AC-IN-005 deleteIncident (Admin only)', () => {
  it('AC-IN-005: deletes by id, NEVER org_id', async () => {
    h.result.value = { data: [{ id: 'i1' }], error: null };
    await deleteIncident('i1');
    expect(h.calls.from).toEqual(['incident_reports']);
    expect(h.calls.delete).toBe(1);
    expect(h.calls.eq).toContainEqual(['id', 'i1']);
    expect(JSON.stringify(h.calls.eq)).not.toContain('org_id');
  });

  it('AC-IN-005: throws AppError with code 42501 when RLS denies the delete', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(deleteIncident('i1')).rejects.toMatchObject({ code: '42501' });
  });

  it('#534: a using-denied delete (0 rows matched, no error) throws 42501 instead of resolving as success', async () => {
    h.result.value = { data: [], error: null };
    await expect(deleteIncident('i1')).rejects.toBeInstanceOf(AppError);
    await expect(deleteIncident('i1')).rejects.toMatchObject({ code: '42501' });
    expect(h.calls.delete).toBeGreaterThan(0);
  });
});

describe('#2677 issue tasks and root cause', () => {
  it('AC-ITR-005: getIncident embeds the issue tasks oldest first', async () => {
    h.result.value = { data: { id: 'i1', incident_tasks: [] }, error: null };
    await getIncident('i1');
    expect(String(h.calls.select.at(-1))).toContain('incident_tasks(');
  });
});

describe('#3235 uploadIncidentFile — video proof and the size rules', () => {
  const file = (name: string, type: string, size: number) => ({ name, type, size }) as File;
  const incident = { id: 'inc-1', org_id: 'org-1' } as never;

  it('refuses an oversize photo before anything is uploaded', async () => {
    await expect(uploadIncidentFile({ incident, kind: 'at_raise', file: file('shot.png', 'image/png', 15 * 1024 * 1024 + 1) })).rejects.toThrow('A file can be at most 15 MB.');
    expect(h.upload).not.toHaveBeenCalled();
  });

  it('refuses an oversize video and names the video cap', async () => {
    await expect(uploadIncidentFile({ incident, kind: 'at_raise', file: file('clip.mp4', 'video/mp4', 50 * 1024 * 1024 + 1) })).rejects.toThrow(/video can be at most 50 MB/);
    expect(h.upload).not.toHaveBeenCalled();
  });

  it('uploads a video clip within the video cap as proof', async () => {
    h.result.value = { data: { id: 'f1' }, error: null };
    await uploadIncidentFile({ incident, kind: 'at_raise', file: file('clip.mp4', 'video/mp4', 45 * 1024 * 1024) });
    expect(h.upload).toHaveBeenCalledTimes(1);
    const uploadCall = h.upload.mock.calls[0] as unknown as [string, File, { contentType: string }];
    expect(uploadCall[2].contentType).toBe('video/mp4');
    expect(uploadCall[0]).toContain('org-1/inc-1');
  });

  it('still uploads a photo within the photo cap', async () => {
    h.result.value = { data: { id: 'f2' }, error: null };
    await uploadIncidentFile({ incident, kind: 'at_raise', file: file('shot.png', 'image/png', 14 * 1024 * 1024) });
    expect(h.upload).toHaveBeenCalledTimes(1);
  });

  it('removes the uploaded object when the record insert is refused', async () => {
    h.result.value = { data: null, error: { message: 'row refused', code: '42501' } };
    await expect(uploadIncidentFile({ incident, kind: 'at_raise', file: file('shot.png', 'image/png', 1024) })).rejects.toThrow();
    const uploaded = (h.upload.mock.calls.at(-1) as unknown as [string])[0];
    expect(h.remove).toHaveBeenLastCalledWith([uploaded]);
  });

  it('the picker accepts video alongside photos', () => {
    expect(INCIDENT_FILE_ACCEPT).toContain('video/mp4');
    expect(INCIDENT_FILE_ACCEPT).toContain('video/quicktime');
    expect(INCIDENT_FILE_ACCEPT).toContain('video/webm');
    expect(INCIDENT_FILE_ACCEPT).toContain('image/*');
  });
});

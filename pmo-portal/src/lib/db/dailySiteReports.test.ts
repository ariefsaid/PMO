import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppError } from '@/src/lib/appError';
import * as attachments from '@/src/lib/attachments';

/** #1522 daily site report DAL: list filter/order/paging (AC-DSR-015), the write payloads (no org_id), refusals. */
const h = vi.hoisted(() => {
  const result = { value: {} as { data: unknown; error: unknown } };
  const directoryResult = { value: {} as { data: unknown; error: unknown } };
  let table = '';
  const calls: Array<[string, unknown[]]> = [];
  const rpcCalls: Array<[string, unknown]> = [];
  const builder: Record<string, unknown> = {};
  for (const k of ['select', 'eq', 'is', 'gte', 'lte', 'order', 'range', 'in', 'limit', 'insert', 'update', 'maybeSingle'] as const) {
    builder[k] = (...a: unknown[]) => { calls.push([k, a]); return builder; };
  }
  builder.then = (resolve: (v: unknown) => unknown) => resolve(table === 'people_directory' ? directoryResult.value : result.value);
  const from = vi.fn((t: string) => { table = t; calls.push(['from', [t]]); return builder; });
  const rpc = vi.fn((n: string, a?: unknown) => { rpcCalls.push([n, a]); return Promise.resolve(result.value); });
  const storage = { upload: vi.fn(() => Promise.resolve({ error: null })), remove: vi.fn(() => Promise.resolve({ error: null })), createSignedUrl: vi.fn() };
  return { from, rpc, calls, rpcCalls, result, directoryResult, storage };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc, storage: { from: () => h.storage } } }));

import * as dal from './dailySiteReports';

beforeEach(() => {
  h.calls.length = 0; h.rpcCalls.length = 0;
  h.storage.upload.mockClear(); h.storage.remove.mockClear();
  h.result.value = { data: [], error: null };
  h.directoryResult.value = { data: [], error: null };
});

describe('INV-3 the foreman on the report read', () => {
  it('INV-3 getReport returns the login of the named foreman only when the read shows it, and null otherwise', async () => {
    const row = { id: 'r1', org_id: 'o', foreman: { profile_id: 'u1' }, work_orders: null, project: null, progress: [], idle: [], consumables: [], photos: [], events: [] };
    h.result.value = { data: row, error: null };
    const named = await dal.getReport('r1');
    expect(named?.foremanProfileId).toBe('u1');
    expect(named?.report).not.toHaveProperty('foreman');
    expect(h.calls.find(([k]) => k === 'select')?.[1][0]).toContain('foreman:people!daily_site_reports_foreman_person_id_fkey(profile_id)');
    h.result.value = { data: { ...row, foreman: null }, error: null };
    expect((await dal.getReport('r1'))?.foremanProfileId).toBeNull();
  });
});

describe('AC-DSR-015 list', () => {
  it('AC-DSR-015 filters by project, work order, status and date range, newest first with a stable tie-break', async () => {
    await dal.listReports({ projectId: 'p1', workOrderId: 'w1', status: 'submitted', from: '2026-03-01', to: '2026-03-31' }, 1);
    const ops = h.calls.filter(([k]) => k !== 'select' && k !== 'from');
    expect(ops).toEqual([
      ['is', ['archived_at', null]],
      ['eq', ['project_id', 'p1']],
      ['eq', ['work_order_id', 'w1']],
      ['eq', ['status', 'submitted']],
      ['gte', ['work_date', '2026-03-01']],
      ['lte', ['work_date', '2026-03-31']],
      ['order', ['work_date', { ascending: false }]],
      ['order', ['id', { ascending: false }]],
      ['range', [dal.DSR_PAGE_SIZE, dal.DSR_PAGE_SIZE * 2]],
    ]);
  });

  it('AC-DSR-015 a page is bounded and the extra row only says there is more', async () => {
    h.result.value = { data: Array.from({ length: dal.DSR_PAGE_SIZE + 1 }, (_, i) => ({ id: String(i) })), error: null };
    const page = await dal.listReports({});
    expect(page.rows).toHaveLength(dal.DSR_PAGE_SIZE);
    expect(page.hasMore).toBe(true);
  });
});

describe('AC-SRC crew and person link', () => {
  it('AC-SRC-006 filters the list by crew and reads the crew name', async () => {
    h.result.value = { data: [{ id: 'r1', work_orders: null, author: null, crew: { name: 'Pipe crew' } }], error: null };
    const page = await dal.listReports({ crewId: 'c1' });
    expect(h.calls).toContainEqual(['eq', ['crew_id', 'c1']]);
    expect(page.rows[0].crew_name).toBe('Pipe crew');
  });

  it('AC-SRC-006 reads a named-person link through the safe directory view', async () => {
    h.result.value = { data: [{ id: 'r1', person_id: 'person1', work_orders: null, author: null, crew: null }], error: null };
    h.directoryResult.value = { data: [{ id: 'person1', name: 'Roster person' }], error: null };
    const page = await dal.listReports({});
    expect(h.calls).toContainEqual(['from', ['people_directory']]);
    expect(h.calls).toContainEqual(['in', ['id', ['person1']]]);
    expect(h.calls).toContainEqual(['limit', [1]]);
    expect(page.rows[0].person_name).toBe('Roster person');
  });

  it('reads every person and foreman id the page asks for: 50 reports, 50 persons and 50 foremen', async () => {
    const reports = Array.from({ length: 50 }, (_, i) => ({ id: `r${i}`, person_id: `p${i}`, foreman_person_id: `f${i}`, work_orders: null, author: null, crew: null }));
    h.result.value = { data: reports, error: null };
    h.directoryResult.value = { data: [...reports.map((r) => ({ id: r.person_id, name: `Person ${r.person_id}` })), ...reports.map((r) => ({ id: r.foreman_person_id, name: `Foreman ${r.foreman_person_id}` }))], error: null };
    const page = await dal.listReports({}, 0);
    expect(h.calls).toContainEqual(['limit', [100]]);
    expect(page.rows).toHaveLength(50);
    expect(page.rows.every((r) => r.person_name === `Person ${r.person_id}` && r.foreman_name === `Foreman ${r.foreman_person_id}`)).toBe(true);
  });

  it('AC-SRC-004 a save sends the link keys only when given: leaving them out keeps the stored link', async () => {
    h.result.value = { data: 'r1', error: null };
    await dal.saveDraft({ id: 'r1', workOrderId: 'w1', workDate: '2026-03-10', progress: [], idle: [], consumables: [] });
    const without = (h.rpcCalls[0] as [string, { p: Record<string, unknown> }])[1].p;
    expect(without).not.toHaveProperty('crew_id');
    expect(without).not.toHaveProperty('person_id');
    expect(without).not.toHaveProperty('area_id');
    await dal.saveDraft({ id: 'r1', workOrderId: 'w1', workDate: '2026-03-10', crewId: 'c1', personId: null, areaId: 'a1', progress: [], idle: [], consumables: [] });
    const withKeys = (h.rpcCalls[1] as [string, { p: Record<string, unknown> }])[1].p;
    expect(withKeys).toMatchObject({ crew_id: 'c1', person_id: null, area_id: 'a1' });
  });
});

describe('writes', () => {
  it('routes a refused photo record through the shared attachment cleanup', async () => {
    const upload = vi.spyOn(attachments, 'uploadThenRecord');
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(dal.uploadPhoto({ id: 'r1', org_id: 'o1' }, new File(['x'], 'photo.jpg'))).rejects.toMatchObject({ code: '42501' });
    expect(upload).toHaveBeenCalledOnce();
    const path = (h.storage.upload.mock.calls[0] as unknown as [string])[0];
    expect(h.storage.remove).toHaveBeenCalledWith([path]);
    upload.mockRestore();
  });
  it('saves a draft with a client request id and never sends org_id', async () => {
    h.result.value = { data: 'r1', error: null };
    await expect(dal.saveDraft({
      clientRequestId: 'c1', workOrderId: 'w1', workDate: '2026-03-10', startTime: '07:00', endTime: '',
      progress: [{ workOrderLineId: 'l1', subStage: '', quantity: '10', sectionId: 'section-a' }], idle: [{ minutes: 30, reasonId: 'i1' }], consumables: [],
    })).resolves.toBe('r1');
    const [name, args] = h.rpcCalls[0] as [string, { p: Record<string, unknown> }];
    expect(name).toBe('dsr_save_draft');
    expect(args.p).not.toHaveProperty('org_id');
    expect(args.p).toMatchObject({ client_request_id: 'c1', work_order_id: 'w1', start_time: '07:00', end_time: null,
      progress: [{ work_order_line_id: 'l1', sub_stage: null, quantity: '10', section_id: 'section-a' }], idle: [{ minutes: 30, reason_id: 'i1' }] });
  });

  it('L1 a save sends the id of each saved line and the words of a line without an item, and never a reported quantity', async () => {
    h.result.value = { data: 'r1', error: null };
    await dal.saveDraft({
      id: 'r1', expectedRevision: 'rev', workOrderId: 'w1', workDate: '2026-03-10',
      progress: [{ id: 'a', workOrderLineId: 'l1', quantity: '34' }, { id: 'b', description: 'Help unload material' }, { workOrderLineId: 'l2', quantity: '5', description: '' }],
      idle: [], consumables: [],
    });
    const progress = (h.rpcCalls[0] as [string, { p: { progress: Record<string, unknown>[] } }])[1].p.progress;
    expect(progress).toEqual([
      { id: 'a', work_order_line_id: 'l1', sub_stage: null, quantity: '34' },
      { id: 'b', work_order_line_id: null, sub_stage: null, quantity: null, description: 'Help unload material' },
      { work_order_line_id: 'l2', sub_stage: null, quantity: '5', description: null },
    ]);
    expect(JSON.stringify(progress)).not.toMatch(/reported|origin|removed/);
  });

  it('REQ-10 REQ-11 a save sends the standard fields and the column values only when given: a key left out keeps the stored value, null clears it', async () => {
    h.result.value = { data: 'r1', error: null };
    await dal.saveDraft({
      id: 'r1', expectedRevision: 'rev', workOrderId: 'w1', workDate: '2026-03-10', idle: [], consumables: [],
      progress: [
        { id: 'a', workOrderLineId: 'l1', quantity: '34', subArea: 'Bengkel B', scopeOfWork: null, remark: 'Hujan', extra: { c1: '6', c2: null } },
        { id: 'b', workOrderLineId: 'l2', quantity: '5' },
      ],
    });
    const progress = (h.rpcCalls[0] as [string, { p: { progress: Record<string, unknown>[] } }])[1].p.progress;
    expect(progress[0]).toMatchObject({ sub_area: 'Bengkel B', scope_of_work: null, remark: 'Hujan', extra: { c1: '6', c2: null } });
    for (const k of ['sub_area', 'scope_of_work', 'remark', 'extra']) expect(progress[1]).not.toHaveProperty(k);
  });

  it('REQ-17 the history of the lines is read for one report, oldest first', async () => {
    h.result.value = { data: [{ id: 'c1', line_id: 'a', field: 'quantity', party: 'checker', round: 1, old_value: 36, new_value: 34, changed_by: 'u2', changed_at: '2026-03-10T09:00:00Z' }], error: null };
    await expect(dal.getLineChanges('r1')).resolves.toEqual([expect.objectContaining({ line_id: 'a', party: 'checker', new_value: 34 })]);
  });

  it('AC-DSR-005 a refusal keeps its Postgres code so the screen can explain it', async () => {
    h.result.value = { data: null, error: { message: 'the author of a report cannot validate it', code: '42501' } };
    const err = await dal.validateReport('r1').catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('42501');
  });

  it('returns and corrections send the reason', async () => {
    h.result.value = { data: 'r2', error: null };
    await dal.returnReport('r1', 'too high');
    await expect(dal.correctReport('r1', 'fix')).resolves.toBe('r2');
    expect(h.rpcCalls).toEqual([['dsr_return', { p_report: 'r1', p_reason: 'too high' }], ['dsr_correct', { p_report: 'r1', p_reason: 'fix' }]]);
  });

  it('a photo goes to {org}/{report}/{photo}/{file} and a refused row removes the uploaded object', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    const file = new File(['x'], 'form one.jpg', { type: 'image/jpeg' });
    await expect(dal.uploadPhoto({ id: 'r1', org_id: 'o1' }, file)).rejects.toBeInstanceOf(AppError);
    const path = (h.storage.upload.mock.calls[0] as unknown as [string])[0];
    expect(path).toMatch(/^o1\/r1\/[0-9a-f-]{36}\/form/);
    expect(h.storage.remove).toHaveBeenCalledWith([path]);
  });
});

describe('#3297 paper-form photo removal', () => {
  it('removes the row through the RPC that writes the history, then the stored object', async () => {
    await dal.removePaperFormPhoto({ id: 'p1', file_path: 'o1/r1/x/form-1.jpg' });
    expect(h.rpcCalls).toEqual([['dsr_remove_paper_form_photo', { p_photo: 'p1' }]]);
    expect(h.storage.remove).toHaveBeenCalledWith(['o1/r1/x/form-1.jpg']);
  });

  it('a refused removal keeps its Postgres code and removes no object', async () => {
    h.result.value = { data: null, error: { message: 'a submitted report keeps one paper-form photo', code: '23514' } };
    const err = await dal.removePaperFormPhoto({ id: 'p1', file_path: 'o1/r1/x/form-1.jpg' }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('23514');
    expect(h.storage.remove).not.toHaveBeenCalled();
  });

  it('a failed object cleanup does not report the removal as failed, because the row and history are written', async () => {
    h.storage.remove.mockResolvedValueOnce({ error: { message: 'network unreachable' } } as never);
    await expect(dal.removePaperFormPhoto({ id: 'p1', file_path: 'o1/r1/x/form-1.jpg' })).resolves.toBeUndefined();
  });
});

describe('#2897 photo upload refusals', () => {
  it('preserves a rejected row request without attempting the returned-error cleanup', async () => {
    h.from.mockImplementationOnce(() => { throw new Error('request failed'); });
    await expect(dal.uploadPhoto({ id: 'r1', org_id: 'o1' }, new File(['x'], 'photo.jpg'))).rejects.toThrow('request failed');
    expect(h.storage.remove).not.toHaveBeenCalled();
  });

  it('keeps the cleanup failure when object removal rejects after a refused record', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    h.storage.remove.mockRejectedValueOnce(new Error('cleanup failed'));
    await expect(dal.uploadPhoto({ id: 'r1', org_id: 'o1' }, new File(['x'], 'photo.jpg'))).rejects.toThrow('cleanup failed');
  });

  it('preserves the photo link error and missing-link messages', async () => {
    h.storage.createSignedUrl.mockResolvedValueOnce({ data: null, error: { message: 'link failed' } });
    await expect(dal.photoUrl('path')).rejects.toThrow('link failed');
    h.storage.createSignedUrl.mockResolvedValueOnce({ data: null, error: null });
    await expect(dal.photoUrl('path')).rejects.toThrow('Could not open the photo');
  });
  it('a database-authored upload refusal carries 42501 so the screen can say the submitted rule', async () => {
    h.storage.upload.mockResolvedValueOnce({ error: { message: 'new row violates row-level security policy' } } as never);
    const file = new File(['x'], 'form.jpg', { type: 'image/jpeg' });
    const err = await dal.uploadPhoto({ id: 'r1', org_id: 'o1' }, file).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('42501');
    // Nothing was uploaded, so there is no orphan object to remove.
    expect(h.storage.remove).not.toHaveBeenCalled();
  });

  it('a non-database storage failure stays unclassified, keeping the generic recoverable handling', async () => {
    h.storage.upload.mockResolvedValueOnce({ error: { message: 'network unreachable' } } as never);
    const file = new File(['x'], 'form.jpg', { type: 'image/jpeg' });
    const err = await dal.uploadPhoto({ id: 'r1', org_id: 'o1' }, file).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBeUndefined();
  });
});

describe('#2619 report hours', () => {
  it('reads the work order\'s hours through one RPC keyed on the report, keeping people hours exact', async () => {
    h.result.value = { data: { people_hours: '12.50', equipment: [{ id: 'u1', asset_name: 'Excavator', quantity: '6.50', unit: 'hours', kind: 'work', status: 'Approved' }] }, error: null };
    const out = await dal.reportHours('r1');
    expect(h.rpcCalls).toEqual([['dsr_report_hours', { p_report: 'r1' }]]);
    expect(out).toEqual({ peopleHours: '12.50', equipment: [{ id: 'u1', asset_name: 'Excavator', quantity: 6.5, unit: 'hours', kind: 'work', status: 'Approved' }] });
  });
  it('an RPC refusal is raised, not shown as zero hours', async () => {
    h.result.value = { data: null, error: { message: 'report not found', code: 'P0002' } };
    await expect(dal.reportHours('r1')).rejects.toBeInstanceOf(AppError);
  });
});

describe('#3952 work order type list', () => {
  it('the work order type list reads and writes its own table with the same one-label shape', async () => {
    h.result.value = { data: [{ id: 't1' }], error: null };
    await dal.listListItems('work-order-type');
    await dal.addListItem('work-order-type', ' Fabrication ');
    await dal.setListItemArchived('work-order-type', 't1', true);
    expect(h.calls.filter(([k]) => k === 'from').map(([, a]) => a[0])).toEqual(['work_order_types', 'work_order_types', 'work_order_types']);
    expect(h.calls.find(([k]) => k === 'insert')?.[1]).toEqual([{ label: 'Fabrication' }]);
  });
});

describe('#2621 site report lists', () => {
  it('the report pickers read only live items; the Admin editor reads archived ones too', async () => {
    h.result.value = { data: [], error: null };
    await dal.listIdleReasons();
    expect(h.calls.some(([k, a]) => k === 'is' && (a as unknown[])[0] === 'archived_at')).toBe(true);
    h.calls.length = 0;
    await dal.listListItems('idle');
    expect(h.calls.some(([k]) => k === 'is')).toBe(false);
  });
  it('add, rename and archive write only the label / archive stamp (org_id is stamped by the database)', async () => {
    h.result.value = { data: [{ id: 'i1' }], error: null };
    await dal.addListItem('weather', '  Heavy wind ');
    await dal.renameListItem('idle', 'i1', ' Wind ');
    await dal.setListItemArchived('idle', 'i1', true);
    await dal.setListItemArchived('idle', 'i1', false);
    const ins = h.calls.find(([k]) => k === 'insert');
    expect(ins?.[1]).toEqual([{ label: 'Heavy wind' }]);
    const updates = h.calls.filter(([k]) => k === 'update').map(([, a]) => a[0]);
    expect(updates[0]).toEqual({ label: 'Wind' });
    expect(updates[1]).toMatchObject({ archived_at: expect.any(String) });
    expect(updates[2]).toEqual({ archived_at: null });
  });
});

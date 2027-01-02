import { beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ create: vi.fn(), updateFields: vi.fn(), createAsset: vi.fn(), createRented: vi.fn(), personRow: vi.fn(), machineRow: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  people: { create: h.create, updateFields: h.updateFields, saveImportRow: h.personRow }, equipment: { createAsset: h.createAsset, saveImportRow: h.machineRow }, equipmentAvailability: { createRentedAsset: h.createRented },
} }));
import { AppError } from '@/src/lib/appError';
import type { PersonListRow } from '@/src/lib/db/people';
import type { HomeProjectImportAnswer, HomeProjectImportRow } from '@/src/lib/dailyProfit/contract';
import { makePeopleImportDescriptor } from '../employeeDescriptor';
import { makeEquipmentImportDescriptor } from '../equipmentDescriptor';
import { checkTemplateMarker } from '../templateVersion';
import type { ServerRow } from '../types';

/** REQ-09: the home project columns of the people import and of the equipment import. */
const answer = (over: Partial<HomeProjectImportAnswer> = {}): HomeProjectImportAnswer => ({ index: 0, case: 'new', reason: null, earlier_project: null, ends_on: null, first_allowed: null, ...over });
const home = { check: vi.fn(), apply: vi.fn() };
/** The server answers every row it is sent with the same decision. */
const replies = (over: Partial<HomeProjectImportAnswer>) => async (rows: HomeProjectImportRow[]) => rows.map((r) => answer({ ...over, index: r.index }));
/** The one save of a row: the home project is answered as `home.apply` answers it, and a refusal saves nothing. */
const together = async (record: { id?: string; code: string }, row: HomeProjectImportRow) => {
  const [home1] = await home.apply([row]) as HomeProjectImportAnswer[];
  return { id: home1.case === 'refused' ? null : record.id ?? `made ${record.code}`, home: home1 };
};
const noWrite = () => { for (const write of [h.create, h.updateFields, h.createAsset, h.createRented, h.personRow, h.machineRow, home.apply]) expect(write).not.toHaveBeenCalled(); };
const noHalf = () => { for (const write of [h.create, h.updateFields, h.createAsset, h.createRented]) expect(write).not.toHaveBeenCalled(); };
const register: PersonListRow[] = [];
const ana: PersonListRow = { id: 'a', code: 'K-0001', name: 'Ana', job_title: 'Welder', profile_id: null, manager_id: null, archived_at: null };
const people = (withHome = true) => makePeopleImportDescriptor({ people: async () => [...register], managers: [], ...(withHome ? { homeProject: home } : {}) });
const machines = (withHome = true, codes: string[] = ['EX-01']) => makeEquipmentImportDescriptor([{ id: 'v1', name: 'Rent Co' }], async () => codes, undefined, undefined, withHome ? home : undefined);
const person = (over: Record<string, string> = {}, index = 0): ServerRow => ({ index, cells: { code: 'K-0001', name: 'Ana', job_title: '', manager_id: '', homeProject: 'PRJ-1', homeProjectFrom: '2026-11-01', ...over } });
const machine = (over: Record<string, string> = {}, index = 0): ServerRow => ({ index, cells: { code: 'EX-01', name: 'Digger', unit: 'hours', ownership: 'owned', homeProject: 'PRJ-1', homeProjectFrom: '2026-11-01', ...over } });

beforeEach(() => {
  vi.clearAllMocks();
  register.splice(0, register.length, ana);
  h.create.mockResolvedValue({}); h.updateFields.mockResolvedValue(undefined); h.createAsset.mockResolvedValue({}); h.createRented.mockResolvedValue({});
  home.check.mockImplementation(replies({})); home.apply.mockImplementation(replies({}));
  h.personRow.mockImplementation(together); h.machineRow.mockImplementation(together);
});

describe('the two columns', () => {
  it('are offered only to a caller who may set a home project, and the import of others stays as it is', () => {
    for (const d of [people(false), machines(false)]) {
      expect(d.fields.map((f) => f.key)).not.toContain('homeProject');
      expect(d.serverRows).toBeUndefined();
    }
    for (const d of [people(), machines()]) {
      expect(d.fields.slice(-2).map((f) => [f.key, f.label, f.required])).toEqual([['homeProject', 'Home project', false], ['homeProjectFrom', 'Home project start', false]]);
      expect(d.serverRows?.batchSize).toBe(200);
      expect(d.template?.example).toHaveProperty('homeProject');
    }
  });
  it.each([['people', people, 2], ['equipment', machines, 1]] as const)('the %s template before this one is still accepted', (_name, make, before) => {
    const d = make();
    expect(d.template?.version).toBe(before + 1);
    expect(checkTemplateMarker(d, `pmo-import-template:${d.entity}:v${before}`)).toBe('ok');
    // one version for every caller: a colleague's template is never out of date
    expect(make(false).template?.version).toBe(before + 1);
  });
  it('rows of one code stay together, in the order of their start', () => {
    const { groupOf, orderOf } = people().serverRows!;
    expect(groupOf({ code: ' K-0001 ' })).toBe(groupOf({ code: 'k-0001' }));
    expect(['2026-11-01', '', '2026-01-05'].map((homeProjectFrom) => orderOf!({ homeProjectFrom })).sort()).toEqual(['', '2026-01-05', '2026-11-01']);
  });
});

describe.each([['people', () => people().serverRows!, person, 'K-0099'], ['equipment', () => machines().serverRows!, machine, 'EX-99']] as const)('%s: what the check says', (_name, rows, row, newCode) => {
  it.each([
    ['unknown_person', 'No such person or machine'], ['vendor_worker', "A vendor's worker has no home project"], ['unknown_project', 'Project not found'],
    ['project_closed', 'Project is closed'], ['project_missing', 'Home project is missing'], ['start_missing', 'Home project start is missing'],
    ['bad_start', 'Start date is not valid'], ['not_after_current', 'Start must be 2 Jul 2025 or later'], ['no_right', 'Your role may not set a home project'],
  ] as const)('refuses %s in words, and the save writes nothing of that row', async (reason, text) => {
    home.check.mockImplementation(replies({ case: 'refused', reason, first_allowed: reason === 'not_after_current' ? '2025-07-02' : null }));
    const sent = [row({ code: newCode })];
    expect(await rows().check(sent)).toEqual([{ index: 0, case: 'refused', effect: text }]);
    expect(await rows().save(sent)).toEqual([{ index: 0, case: 'refused', effect: text }]);
    noWrite();
  });
  it('a change names the earlier project and the last day it carries', async () => {
    home.check.mockImplementation(replies({ case: 'changed', earlier_project: 'South Warehouse', ends_on: '2025-10-31' }));
    const [out] = await rows().check([row({ homeProjectFrom: '2025-11-01' })]);
    expect(out).toMatchObject({ case: 'changed', effect: 'PRJ-1 pays from 1 Nov 2025. South Warehouse pays until 31 Oct 2025.' });
  });
  it('tells the server which codes the file adds, and writes nothing', async () => {
    await rows().check([row(), row({ code: newCode }, 1)]);
    expect(home.check).toHaveBeenCalledWith([
      { index: 0, code: row().cells.code, project_code: 'PRJ-1', starts_on: '2026-11-01', new_person: false },
      { index: 1, code: newCode, project_code: 'PRJ-1', starts_on: '2026-11-01', new_person: true },
    ]);
    noWrite();
  });
  it('a row with both cells empty changes no home project and asks the server nothing', async () => {
    const [out] = await rows().check([row({ homeProject: ' ', homeProjectFrom: '' })]);
    expect(out.case).toBe('unchanged');
    expect(home.check).not.toHaveBeenCalled();
  });
  it('a row with one cell filled is the decision of the server', async () => {
    await rows().check([row({ homeProjectFrom: '' })]);
    expect(home.check).toHaveBeenCalledWith([expect.objectContaining({ project_code: 'PRJ-1', starts_on: null })]);
  });
  it('a row the server leaves out, or answers with an unknown case, is a failed call', async () => {
    home.check.mockResolvedValue([]);
    await expect(rows().check([row()])).rejects.toThrow();
    home.check.mockResolvedValue([answer({ case: 'moved' as never })]);
    await expect(rows().check([row()])).rejects.toThrow();
  });
});

describe('the worse of the two parts decides', () => {
  const caseOf = async (sent: ServerRow, decision: Partial<HomeProjectImportAnswer>) => {
    home.check.mockImplementation(replies(decision));
    return (await people().serverRows!.check([sent]))[0].case;
  };
  it.each([
    ['a new person with a first home project', person({ code: 'K-9' }), { case: 'new' }, 'new'],
    ['a changed person with a first home project', person({ name: 'Ana Putri' }), { case: 'new' }, 'changed'],
    ['a person without a change and a first home project', person(), { case: 'new' }, 'new'],
    ['a person without a change and a saved home project', person(), { case: 'unchanged' }, 'unchanged'],
    ['a changed person with a refused home project', person({ name: 'Ana Putri' }), { case: 'refused', reason: 'project_closed' }, 'refused'],
  ] as const)('%s is %s', async (_name, sent, decision, expected) => { expect(await caseOf(sent, decision)).toBe(expected); });
  it('a person change is named field by field', async () => {
    const [out] = await people().serverRows!.check([person({ name: 'Ana Putri', homeProject: '', homeProjectFrom: '' })]);
    expect(out).toEqual({ index: 0, case: 'changed', effect: 'Display name: Ana → Ana Putri' });
  });
  it('the manager rule of the people import still refuses', async () => {
    const d = makePeopleImportDescriptor({ people: async () => [ana], managers: [{ id: 'm1', email: 'lead@example.org' }], managerRule: { may: false, maySelf: false, self: null }, homeProject: home });
    const [out] = await d.serverRows!.check([person({ manager_id: 'lead@example.org' })]);
    expect(out).toMatchObject({ case: 'refused', effect: expect.stringContaining('Only an Admin or the people team') });
  });
});

describe('the save', () => {
  it('saves the new person and the home project in one call, one row at a time', async () => {
    const out = await people().serverRows!.save([person({ code: 'K-8', job_title: 'Welder' }), person({ code: 'K-9' }, 1)]);
    expect(out.map((o) => o.case)).toEqual(['new', 'new']);
    expect(h.personRow.mock.calls).toEqual([
      [{ code: 'K-8', name: 'Ana', job_title: 'Welder' }, { index: 0, code: 'K-8', project_code: 'PRJ-1', starts_on: '2026-11-01', new_person: false }],
      [{ code: 'K-9', name: 'Ana' }, { index: 1, code: 'K-9', project_code: 'PRJ-1', starts_on: '2026-11-01', new_person: false }],
    ]);
    noHalf();
  });
  it('saves the changed fields of a person and the home project in one call', async () => {
    await people().serverRows!.save([person({ name: 'Ana Putri' })]);
    expect(h.personRow.mock.calls).toEqual([[{ id: 'a', code: 'K-0001', name: 'Ana Putri' }, expect.objectContaining({ code: 'K-0001', project_code: 'PRJ-1' })]]);
    noHalf();
  });
  it('a person without a change gets only the home project', async () => {
    await people().serverRows!.save([person()]);
    expect(home.apply).toHaveBeenCalledTimes(1);
    expect(h.personRow).not.toHaveBeenCalled();
    noHalf();
  });
  it('a rented machine goes with its first terms in the same call', async () => {
    await machines().serverRows!.save([machine({ code: 'EX-02', ownership: 'rented', vendor: 'Rent Co', rate: '1500000', basis: 'month', currency: 'idr', rentedFrom: '2026-10-01' })]);
    expect(h.machineRow.mock.calls).toEqual([[
      { code: 'EX-02', name: 'Digger', default_unit: 'hours', rental: { vendor_id: 'v1', rate: '1500000', basis: 'month', currency: 'IDR', rented_from: '2026-10-01', rented_to: null } },
      expect.objectContaining({ code: 'EX-02', project_code: 'PRJ-1' }),
    ]]);
    noHalf();
  });
  it('a row without a home project keeps its own save', async () => {
    await people().serverRows!.save([person({ code: 'K-9', homeProject: '', homeProjectFrom: '' })]);
    await machines().serverRows!.save([machine({ code: 'EX-02', homeProject: '', homeProjectFrom: '' })]);
    expect(h.create).toHaveBeenCalledWith({ code: 'K-9', name: 'Ana' });
    expect(h.createAsset).toHaveBeenCalledWith({ code: 'EX-02', name: 'Digger', default_unit: 'hours' });
    for (const write of [h.personRow, h.machineRow, home.apply]) expect(write).not.toHaveBeenCalled();
  });
  it('updates a changed person and leaves an unchanged one alone', async () => {
    await people().serverRows!.save([person({ name: 'Ana Putri', homeProject: '', homeProjectFrom: '' })]);
    expect(h.updateFields).toHaveBeenCalledWith('a', { name: 'Ana Putri' });
    expect(home.apply).not.toHaveBeenCalled();
  });
  it('a machine that exists gets its home project and is not created again; a new one is created', async () => {
    await machines().serverRows!.save([machine(), machine({ code: 'EX-02' }, 1)]);
    expect(h.machineRow.mock.calls).toEqual([[{ code: 'EX-02', name: 'Digger', default_unit: 'hours', rental: null }, expect.objectContaining({ code: 'EX-02' })]]);
    noHalf();
    expect(home.apply).toHaveBeenCalledTimes(2);
  });
  it('a save sent again answers unchanged for what the first try saved', async () => {
    h.personRow.mockImplementation(async (i: { code: string; name: string }, row: HomeProjectImportRow) => { register.push({ ...ana, id: i.code, ...i }); return together(i, row); });
    const saved = new Set<string>();
    home.check.mockImplementation(async (rows: HomeProjectImportRow[]) => rows.map((r) => answer({ index: r.index, case: saved.has(r.code) ? 'unchanged' : 'new' })));
    home.apply.mockImplementation(async (rows: HomeProjectImportRow[]) => { rows.forEach((r) => saved.add(r.code)); return rows.map((r) => answer({ index: r.index })); });
    const sent = [person({ code: 'K-9', name: 'Budi' })];
    expect((await people().serverRows!.save(sent))[0].case).toBe('new');
    expect((await people().serverRows!.save(sent))[0]).toEqual({ index: 0, case: 'unchanged', effect: 'Nothing changes' });
    expect(h.personRow).toHaveBeenCalledTimes(1);
  });
  it('a row the database refuses is refused with its reason, and the rows after it are saved', async () => {
    h.personRow.mockRejectedValueOnce(new AppError('duplicate key value', '23505'));
    const out = await people().serverRows!.save([person({ code: 'K-8' }), person({ code: 'K-9' }, 1)]);
    expect(out.map((o) => o.case)).toEqual(['refused', 'new']);
    expect(out[0].effect).not.toBe('');
    expect(home.apply).toHaveBeenCalledTimes(1);
  });
  it('a lost connection stops the call, so the wizard can send it again', async () => {
    h.personRow.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(people().serverRows!.save([person({ code: 'K-8' })])).rejects.toThrow('Failed to fetch');
  });
  it.each([
    ['a new person', () => people(), person({ code: 'K-9' }), h.personRow], ['a changed person', () => people(), person({ name: 'Ana Putri' }), h.personRow],
    ['a new machine', () => machines(), machine({ code: 'EX-9' }), h.machineRow],
  ] as const)('a home project refused at the last moment leaves neither half changed: %s', async (_name, make, row, save) => {
    home.apply.mockImplementation(replies({ case: 'refused', reason: 'project_closed' }));
    expect(await make().serverRows!.save([row])).toEqual([{ index: 0, case: 'refused', effect: 'Project is closed' }]);
    expect(save).toHaveBeenCalledTimes(1);
    noHalf();
  });
});

describe('two starts of one person in one file', () => {
  const twice = (over: Record<string, string> = {}) => [person({ code: 'K-9', name: 'Budi', homeProjectFrom: '2026-08-01' }), person({ code: 'k-9 ', name: 'Budi', homeProject: 'PRJ-2', homeProjectFrom: '2026-12-01', ...over }, 1)];
  const sheetErrors = (d: ReturnType<typeof people>, rows: ServerRow[]) => d.validateSheet!(rows.map((r) => r.cells)).map((e) => Object.keys(e).length > 0);

  it('are both accepted, and the same start twice is refused', () => {
    expect(sheetErrors(people(), twice())).toEqual([false, false]);
    expect(sheetErrors(people(), twice({ homeProjectFrom: ' 2026-08-01' }))).toEqual([false, true]);
    expect(sheetErrors(people(false), twice())).toEqual([false, true]);
  });
  it('add the person once', async () => {
    home.check.mockImplementation(async (rows: HomeProjectImportRow[]) => rows.map((r, i) => answer({ index: r.index, case: i ? 'changed' : 'new', ...(i ? { earlier_project: 'South', ends_on: '2026-11-30' } : {}) })));
    const out = await people().serverRows!.check(twice());
    expect(out[0].effect).toContain('Adds this person');
    expect(out[1]).toMatchObject({ case: 'changed', effect: expect.not.stringContaining('Adds this person') });
    expect(home.check).toHaveBeenLastCalledWith([expect.objectContaining({ new_person: true }), expect.objectContaining({ new_person: true })]);
    await people().serverRows!.save(twice());
    expect(h.personRow).toHaveBeenCalledTimes(1);
    expect(home.apply).toHaveBeenCalledTimes(2);
  });
  it('a later row that changes a person the file added updates that person', async () => {
    await people().serverRows!.save(twice({ job_title: 'Foreman' }));
    expect(h.personRow).toHaveBeenLastCalledWith({ id: 'made K-9', code: 'K-9', job_title: 'Foreman' }, expect.objectContaining({ project_code: 'PRJ-2' }));
    noHalf();
  });
  it('a later row without a home project updates the person the file added', async () => {
    await people().serverRows!.save([person({ code: 'K-9', name: 'Budi' }), person({ code: 'K-9', name: 'Budi Santo', homeProject: '', homeProjectFrom: '' }, 1)]);
    expect(h.updateFields).toHaveBeenCalledWith('made K-9', { name: 'Budi Santo' });
  });
  it('a person whose first row is refused at the last moment is added by the next row', async () => {
    home.apply.mockImplementationOnce(replies({ case: 'refused', reason: 'project_closed' }));
    const out = await people().serverRows!.save(twice());
    expect(out.map((o) => [o.index, o.case])).toEqual([[0, 'refused'], [1, 'new']]);
    expect(out[1].effect).toContain('Adds this person');
    expect(h.personRow).toHaveBeenLastCalledWith({ code: 'k-9', name: 'Budi' }, expect.objectContaining({ project_code: 'PRJ-2' }));
  });
  it('a person whose first row is refused is added by the next row', async () => {
    home.check.mockImplementation(async (rows: HomeProjectImportRow[]) => rows.map((r, i) => answer({ index: r.index, ...(i ? {} : { case: 'refused', reason: 'unknown_project' }) })));
    const out = await people().serverRows!.check(twice());
    expect(out.map((o) => o.case)).toEqual(['refused', 'new']);
    expect(out[1].effect).toContain('Adds this person');
  });
  it('add the machine once', async () => {
    await machines().serverRows!.save([machine({ code: 'EX-9', homeProjectFrom: '2026-08-01' }), machine({ code: 'ex-9' }, 1)]);
    expect(h.machineRow).toHaveBeenCalledTimes(1);
    expect(home.apply).toHaveBeenCalledTimes(2);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@/src/lib/appError';

const h = vi.hoisted(() => ({ calls: [] as Array<[string, unknown]>, answer: { data: null as unknown, error: null as unknown } }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: (name: string, args: unknown) => { h.calls.push([name, args]); return Promise.resolve(h.answer); } } }));

import { applyPeopleHomeProjects, cancelPersonHomeProject, checkPeopleHomeProjects, listPersonHomeProjects, peopleLeftOut, savePersonHomeProject, savePersonImportRow } from './people';

beforeEach(() => { h.calls = []; h.answer = { data: null, error: null }; });

describe('home project of a person (REQ-07 to REQ-09)', () => {
  it('reads the home projects of one person', async () => {
    h.answer.data = [{ id: 'h1', projectId: 'p1', projectName: 'Alpha', startsOn: '2026-07-01', changedBy: 'Sinta', changedAt: '2026-06-28T00:00:00Z' }];
    expect(await listPersonHomeProjects('w1')).toHaveLength(1);
    expect(h.calls).toEqual([['get_people_home_projects', { p_worker: 'w1' }]]);
  });
  it('saves one move, saves no home project (null), cancels one, and never names the organisation', async () => {
    await savePersonHomeProject({ personId: 'w1', projectId: 'p2', startsOn: '2026-11-01' });
    await savePersonHomeProject({ personId: 'w1', projectId: null, startsOn: '2026-12-01' });
    await cancelPersonHomeProject('h2');
    expect(h.calls).toEqual([
      ['save_people_home_project', { p: { worker_id: 'w1', project_id: 'p2', starts_on: '2026-11-01' } }],
      ['save_people_home_project', { p: { worker_id: 'w1', project_id: null, starts_on: '2026-12-01' } }],
      ['cancel_people_home_project', { p_id: 'h2' }],
    ]);
  });
  it('sends the import rows to the check and to the save', async () => {
    const rows = [{ index: 0, code: 'K-1', project_code: 'PRJ-1', starts_on: '2026-11-01', new_person: false }];
    const answer = [{ index: 0, case: 'new', reason: null, earlier_project: null, ends_on: null, first_allowed: null }];
    h.answer.data = answer;
    expect(await checkPeopleHomeProjects(rows)).toEqual(answer);
    expect(await applyPeopleHomeProjects(rows)).toEqual(answer);
    expect(h.calls).toEqual([['people_home_project_check', { p_rows: rows }], ['people_home_project_apply', { p_rows: rows }]]);
  });
  it('an import answer that is no list is a failed call', async () => {
    await expect(checkPeopleHomeProjects([])).rejects.toBeInstanceOf(AppError);
  });
  it('saves a person and the home project of one import row in one call', async () => {
    const row = { index: 3, code: 'K-1', project_code: 'PRJ-1', starts_on: '2026-11-01', new_person: false };
    const home = { index: 3, case: 'new', reason: null, earlier_project: null, ends_on: null, first_allowed: null };
    h.answer.data = { id: 'w1', home };
    expect(await savePersonImportRow({ code: 'K-1', name: 'Budi' }, row)).toEqual({ id: 'w1', home });
    expect(h.calls).toEqual([['people_import_row_save', { p_person: { code: 'K-1', name: 'Budi' }, p_row: row }]]);
    h.answer.data = { id: 'w1', home: {} };
    await expect(savePersonImportRow({ code: 'K-1' }, row)).rejects.toBeInstanceOf(AppError);
  });
  it('counts the left-out people, and says whether the reader may open the rows', async () => {
    h.answer.data = { peopleCount: 7, machineCount: 2, people: [], machines: [], peopleListed: true, machinesListed: false };
    expect(await peopleLeftOut('2026-10-01', '2026-10-31')).toEqual({ count: 7, listed: true });
    expect(h.calls).toEqual([['daily_profit_left_out', { p: { from: '2026-10-01', to: '2026-10-31' } }]]);
  });
  it('a refusal keeps its code', async () => {
    h.answer.error = { message: 'DP_VENDOR_WORKER: a person of a vendor has no home project', code: '23514' };
    await expect(savePersonHomeProject({ personId: 'w1', projectId: 'p2', startsOn: '2026-11-01' })).rejects.toMatchObject({ code: '23514', message: expect.stringContaining('DP_VENDOR_WORKER') });
  });
});

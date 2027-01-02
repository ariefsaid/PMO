import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@/src/lib/appError';

const h = vi.hoisted(() => ({ calls: [] as Array<[string, unknown]>, answer: { data: null as unknown, error: null as unknown } }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: (name: string, args: unknown) => { h.calls.push([name, args]); return Promise.resolve(h.answer); } } }));
vi.mock('@/src/lib/adapterSeam/dispatchClient', () => ({ dispatchDomainCommand: vi.fn() }));

import { applyAssetHomeProjects, cancelAssetHomeProject, checkAssetHomeProjects, endAssetMonthlyCost, listAssetHomeProjects, listAssetMonthlyCosts, machinesLeftOut, saveAssetHomeProject, saveAssetImportRow, saveAssetMonthlyCost } from './equipment';

beforeEach(() => { h.calls = []; h.answer = { data: null, error: null }; });

describe('home project and monthly cost of a machine (REQ-05 to REQ-09)', () => {
  it('reads the home projects and the monthly costs of one machine', async () => {
    h.answer.data = [];
    expect(await listAssetHomeProjects('a1')).toEqual([]);
    expect(await listAssetMonthlyCosts('a1')).toEqual([]);
    expect(h.calls).toEqual([['get_equipment_home_projects', { p_asset: 'a1' }], ['get_equipment_monthly_costs', { p_asset: 'a1' }]]);
  });
  it('saves one move, saves no home project (null), and cancels one', async () => {
    await saveAssetHomeProject({ assetId: 'a1', projectId: 'p2', startsOn: '2026-11-01' });
    await saveAssetHomeProject({ assetId: 'a1', projectId: null, startsOn: '2026-12-01' });
    await cancelAssetHomeProject('h2');
    expect(h.calls).toEqual([
      ['save_equipment_home_project', { p: { asset_id: 'a1', project_id: 'p2', starts_on: '2026-11-01' } }],
      ['save_equipment_home_project', { p: { asset_id: 'a1', project_id: null, starts_on: '2026-12-01' } }],
      ['cancel_equipment_home_project', { p_id: 'h2' }],
    ]);
  });
  it('sends a monthly cost as a new row, as exact text with its currency', async () => {
    await saveAssetMonthlyCost({ assetId: 'a1', startsOn: '2026-11-01', amount: '23760000.50', currency: 'IDR' });
    expect(h.calls).toEqual([['save_equipment_monthly_cost', { p: { asset_id: 'a1', starts_on: '2026-11-01', amount: '23760000.50', currency: 'IDR', id: null } }]]);
  });
  it('ends a monthly cost on its last day', async () => {
    await endAssetMonthlyCost('c1', '2026-10-31');
    expect(h.calls).toEqual([['end_equipment_monthly_cost', { p_id: 'c1', p_ends_on: '2026-10-31' }]]);
  });
  it('sends the import rows to the check and to the save, and refuses an answer that is no list', async () => {
    const rows = [{ index: 0, code: 'EX-1', project_code: 'PRJ-1', starts_on: '2026-11-01', new_person: false }];
    await expect(checkAssetHomeProjects(rows)).rejects.toBeInstanceOf(AppError);
    h.answer.data = [];
    await applyAssetHomeProjects(rows);
    expect(h.calls.map(([name]) => name)).toEqual(['equipment_home_project_check', 'equipment_home_project_apply']);
  });
  it('saves a machine and the home project of one import row in one call, and refuses a currency that is not one', async () => {
    const row = { index: 3, code: 'EX-1', project_code: 'PRJ-1', starts_on: '2026-11-01', new_person: false };
    const home = { index: 3, case: 'new', reason: null, earlier_project: null, ends_on: null, first_allowed: null };
    const rental = { vendor_id: 'v1', rate: '1500000.50', basis: 'day' as const, currency: 'IDR', rented_from: '2026-10-01', rented_to: null };
    h.answer.data = { id: 'a1', home };
    expect(await saveAssetImportRow({ code: 'EX-1', name: 'Digger', default_unit: 'hours', rental }, row)).toEqual({ id: 'a1', home });
    expect(h.calls).toEqual([['equipment_import_row_save', { p_machine: { code: 'EX-1', name: 'Digger', default_unit: 'hours', rental }, p_row: row }]]);
    await expect(saveAssetImportRow({ code: 'EX-1', name: 'Digger', default_unit: 'hours', rental: { ...rental, currency: 'ZZZ' } }, row)).rejects.toThrow();
    expect(h.calls).toHaveLength(1);
  });
  it('counts the left-out machines, and says whether the reader may open the rows', async () => {
    h.answer.data = { peopleCount: 7, machineCount: 2, people: [], machines: [], peopleListed: false, machinesListed: true };
    expect(await machinesLeftOut('2026-10-01', '2026-10-31')).toEqual({ count: 2, listed: true });
  });
});

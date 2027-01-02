import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as sample from '@/src/lib/dailyProfit/sampleAnswers';

const h = vi.hoisted(() => ({ calls: [] as Array<[string, unknown]>, data: null as unknown, error: null as { message: string; code: string } | null }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: async (name: string, args: unknown) => { h.calls.push([name, args]); return { data: h.data, error: h.error }; } } }));
import { dailyProfitRepository } from '@/src/lib/repositories/dailyProfit';
import { dailyProfitSetupRepository } from '@/src/lib/repositories/dailyProfitSetup';

const PERIOD = { from: '2026-10-01', to: '2026-10-31' };
beforeEach(() => { h.calls = []; h.data = null; h.error = null; });

describe('daily profit reads', () => {
  it.each<[string, unknown, () => Promise<unknown>, string, unknown]>([
    ['the page', sample.SAMPLE_PROFIT_PAGE, () => dailyProfitRepository.page({ projectId: 'p-a', ...PERIOD }), 'daily_profit_page', { project_id: 'p-a', ...PERIOD }],
    ['the list', sample.SAMPLE_PROFIT_PROJECTS, () => dailyProfitRepository.projects(PERIOD), 'daily_profit_projects', PERIOD],
    ['the list of chosen projects', sample.SAMPLE_PROFIT_PROJECTS, () => dailyProfitRepository.projects({ ...PERIOD, projectIds: ['p-a'] }), 'daily_profit_projects', { ...PERIOD, project_ids: ['p-a'] }],
    ['a day', sample.SAMPLE_PROFIT_DAY, () => dailyProfitRepository.day('p-a', '2026-10-14'), 'daily_profit_day', { project_id: 'p-a', date: '2026-10-14' }],
    ['the changes', sample.SAMPLE_PROFIT_CHANGES, () => dailyProfitRepository.changes({ projectId: 'p-a', ...PERIOD }), 'daily_profit_changes', { project_id: 'p-a', ...PERIOD }],
    ['the left-out list', sample.SAMPLE_LEFT_OUT, () => dailyProfitRepository.leftOut(PERIOD.from, PERIOD.to), 'daily_profit_left_out', PERIOD],
  ])('asks for %s with the keys of the function, and no organisation', async (_what, answer, ask, name, p) => {
    h.data = answer;
    await expect(ask()).resolves.toEqual(answer);
    expect(h.calls).toEqual([[name, { p }]]);
  });

  it('keeps the code of a refusal, and never returns a malformed answer', async () => {
    h.error = { message: 'DP_ROLE: you have no right to read this', code: '42501' };
    await expect(dailyProfitRepository.page({ projectId: 'p-a', ...PERIOD })).rejects.toMatchObject({ code: '42501' });
    h.error = null;
    h.data = { days: [] };
    await expect(dailyProfitRepository.page({ projectId: 'p-a', ...PERIOD })).rejects.toThrow(/malformed/);
  });
});

describe('daily profit settings', () => {
  it('reads the settings, and refuses an unknown shape', async () => {
    h.data = sample.SAMPLE_PROFIT_SETUP;
    await expect(dailyProfitSetupRepository.setup()).resolves.toEqual(sample.SAMPLE_PROFIT_SETUP);
    h.data = { ...sample.SAMPLE_PROFIT_SETUP, settings: { ...sample.SAMPLE_PROFIT_SETUP.settings, fuelMethod: 'litre' } };
    await expect(dailyProfitSetupRepository.setup()).rejects.toThrow(/malformed/);
  });

  it.each<[string, () => Promise<void>, string, unknown]>([
    ['only the settings that are named', () => dailyProfitSetupRepository.saveSettings({ fuelMethod: 'price' }), 'save_daily_profit_settings', { p: { fuel_method: 'price' } }],
    ['an emptied list as a list', () => dailyProfitSetupRepository.saveSettings({ fuelItemIds: [], erpOnlyAccounts: ['5100'] }), 'save_daily_profit_settings', { p: { fuel_item_ids: [], erp_only_accounts: ['5100'] } }],
    ['a cost group with the name of the app', () => dailyProfitSetupRepository.saveGroup({ key: 'fuel', name: null, mark: 'fixed' }), 'save_daily_cost_group', { p: { group_key: 'fuel', name: null, mark: 'fixed' } }],
    ['a fuel price', () => dailyProfitSetupRepository.saveFuelPrice({ startsOn: '2026-11-01', pricePerLitre: 14_500.5, currency: 'IDR' }), 'save_fuel_price', { p: { starts_on: '2026-11-01', price_per_litre: 14_500.5, currency: 'IDR' } }],
    ['the end of a fuel price', () => dailyProfitSetupRepository.archiveFuelPrice('fp-1'), 'archive_fuel_price', { p_id: 'fp-1' }],
  ])('saves %s', async (_what, save, name, args) => {
    await save();
    expect(h.calls).toEqual([[name, args]]);
    h.error = { message: 'DP_ROLE: you have no right to change this', code: '42501' };
    await expect(save()).rejects.toMatchObject({ code: '42501' });
  });
});

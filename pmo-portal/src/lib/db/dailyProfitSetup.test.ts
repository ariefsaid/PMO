import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as Array<[string, unknown]> }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: (name: string, args: unknown) => { h.calls.push([name, args]); return Promise.resolve({ data: null, error: null }); } } }));

import { saveDailyCostGroup, saveDailyProfitSettings, saveFuelPrice } from './dailyProfitSetup';

beforeEach(() => { h.calls = []; });

it('a new fuel price is sent as a new row, so the price of another person from the same day is not replaced', async () => {
  await saveFuelPrice({ startsOn: '2026-11-01', pricePerLitre: 20000, currency: 'IDR' });
  expect(h.calls).toEqual([['save_fuel_price', { p: { starts_on: '2026-11-01', price_per_litre: 20000, currency: 'IDR', id: null } }]]);
});
it('a changed list goes with the list that the card showed, and a setting that is not named is not sent', async () => {
  await saveDailyProfitSettings({ fuelItemIds: ['i1', 'i2'], fuelItemIdsBefore: ['i1'] });
  await saveDailyProfitSettings({ erpOnlyAccounts: [], erpOnlyAccountsBefore: ['5100'] });
  await saveDailyProfitSettings({ fuelMethod: 'price' });
  expect(h.calls.map(([, args]) => args)).toEqual([
    { p: { fuel_item_ids: ['i1', 'i2'], fuel_item_ids_before: ['i1'] } }, { p: { erp_only_accounts: [], erp_only_accounts_before: ['5100'] } }, { p: { fuel_method: 'price' } },
  ]);
});
it('a cost group save sends only what changed', async () => {
  await saveDailyCostGroup({ key: 'fuel', mark: 'fixed' });
  await saveDailyCostGroup({ key: 'fuel', name: null });
  expect(h.calls.map(([, args]) => args)).toEqual([{ p: { group_key: 'fuel', mark: 'fixed' } }, { p: { group_key: 'fuel', name: null } }]);
});

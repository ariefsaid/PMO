import { toAppError } from '@/src/lib/appError';
import type { Json } from '@/src/lib/supabase/database.types';
import { supabase } from '@/src/lib/supabase/client';
import type { CostGroupKey, CostMark, DailyProfitSetup } from '@/src/lib/dailyProfit/contract';
import type { DailyProfitSettingsInput } from '@/src/lib/repositories/contracts/dailyProfit';

/**
 * The daily profit settings (migration 3271): fuel method and items, ledger accounts, cost groups, fuel prices. org_id is never
 * sent, and the server holds the right of every write. This module takes only types from `dailyProfit/contract`: a runtime
 * import would load with two pages and become one more script file (chunkCount.test.ts).
 */
type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value);
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');

function isSetup(data: unknown): data is DailyProfitSetup {
  if (!isRow(data) || !isRow(data.settings)) return false;
  const { settings, groups, fuelPrices, canEditGroups } = data as Row & { settings: Row };
  return (settings.fuelMethod === 'stock' || settings.fuelMethod === 'price') && isTextList(settings.fuelItemIds) && isTextList(settings.erpOnlyAccounts)
    && typeof settings.canEdit === 'boolean' && typeof settings.erpConnected === 'boolean' && typeof canEditGroups === 'boolean'
    && Array.isArray(groups)
    && groups.every((g) => isRow(g) && typeof g.key === 'string' && (g.name === null || typeof g.name === 'string') && (g.mark === 'fixed' || g.mark === 'variable'))
    && Array.isArray(fuelPrices)
    && fuelPrices.every((f) => isRow(f) && typeof f.id === 'string' && typeof f.startsOn === 'string' && typeof f.pricePerLitre === 'number' && typeof f.currency === 'string' && typeof f.daysUsed === 'number');
}

/** A malformed answer throws, so a card never shows or saves a guess. */
export function parseDailyProfitSetup(data: unknown): DailyProfitSetup {
  if (!isSetup(data)) throw new Error('The daily profit settings are malformed.');
  return data;
}

export async function getDailyProfitSetup(): Promise<DailyProfitSetup> {
  const { data, error } = await supabase.rpc('get_daily_profit_setup');
  if (error) throw toAppError(error);
  return parseDailyProfitSetup(data);
}

/** A setting that is not named keeps its value, so its key is not sent. */
export async function saveDailyProfitSettings(p: DailyProfitSettingsInput): Promise<void> {
  const body: { [key: string]: Json } = {
    ...(p.fuelMethod === undefined ? {} : { fuel_method: p.fuelMethod }),
    ...(p.fuelItemIds === undefined ? {} : { fuel_item_ids: p.fuelItemIds }),
    ...(p.erpOnlyAccounts === undefined ? {} : { erp_only_accounts: p.erpOnlyAccounts }),
    ...(p.fuelItemIdsBefore === undefined ? {} : { fuel_item_ids_before: p.fuelItemIdsBefore }),
    ...(p.erpOnlyAccountsBefore === undefined ? {} : { erp_only_accounts_before: p.erpOnlyAccountsBefore }),
  };
  const { error } = await supabase.rpc('save_daily_profit_settings', { p: body });
  if (error) throw toAppError(error);
}

export async function saveDailyCostGroup(p: { key: CostGroupKey; name?: string | null; mark?: CostMark }): Promise<void> {
  const body: { [key: string]: Json } = { group_key: p.key, ...(p.name === undefined ? {} : { name: p.name }), ...(p.mark === undefined ? {} : { mark: p.mark }) };
  const { error } = await supabase.rpc('save_daily_cost_group', { p: body });
  if (error) throw toAppError(error);
}

/** A new row: the server refuses a day that has a price already (`id` null). */
export async function saveFuelPrice(p: { startsOn: string; pricePerLitre: number; currency: string }): Promise<void> {
  const { error } = await supabase.rpc('save_fuel_price', { p: { starts_on: p.startsOn, price_per_litre: p.pricePerLitre, currency: p.currency, id: null } });
  if (error) throw toAppError(error);
}

export async function archiveFuelPrice(id: string): Promise<void> {
  const { error } = await supabase.rpc('archive_fuel_price', { p_id: id });
  if (error) throw toAppError(error);
}

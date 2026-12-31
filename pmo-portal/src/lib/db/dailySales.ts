import { toAppError } from '@/src/lib/appError';
import type { Json } from '@/src/lib/supabase/database.types';
import { supabase } from '@/src/lib/supabase/client';
import { parseDailySalesPage, parseDailySalesTotals } from '@/src/lib/dailySales/parse';
import type {
  DailySalesPageAnswer, DailySalesPageParams, DailySalesTotalsAnswer, DailySalesTotalsParams,
} from '@/src/lib/dailySales/contract';

/**
 * Daily sales reads (story #3953, design section 9). Two functions, each returning ONE jsonb value, so the API's
 * 1,000-row cut cannot truncate an answer. org_id is never sent. A person who may not read a project's revenue
 * receives no money for it: the server decides, this module only asks and checks the shape of the answer.
 */

/** A key with no value is not sent, so the server reads "no filter" and never a `null` it would have to guess about. */
const present = (params: object): { [key: string]: Json | undefined } => Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== false));

async function ask(name: 'daily_sales_page' | 'daily_sales_totals', params: object): Promise<unknown> {
  const p = present(params);
  const { data, error } = await (name === 'daily_sales_page' ? supabase.rpc('daily_sales_page', { p }) : supabase.rpc('daily_sales_totals', { p }));
  if (error) throw toAppError(error);
  return data;
}

export async function dailySalesPage(params: DailySalesPageParams): Promise<DailySalesPageAnswer> {
  return parseDailySalesPage(await ask('daily_sales_page', params));
}

export async function dailySalesTotals(params: DailySalesTotalsParams): Promise<DailySalesTotalsAnswer> {
  return parseDailySalesTotals(await ask('daily_sales_totals', params));
}

import { supabase } from '@/src/lib/supabase/client';
import { readOrgSettings } from '@/src/lib/db/orgs';
import type {
  FxCommitCounts,
  FxRateInput,
  FxRateMatch,
  FxRatePage,
  FxRateRow,
} from '@/src/lib/repositories/types';

const COUNT_KEYS = ['new', 'changed', 'unchanged'] as const;
/**
 * The save's answer: these three whole numbers and nothing else. Checked by hand because every project page loads this
 * file, and the checking library is 91 kB (#2972).
 */
function parseCommitCounts(data: unknown): FxCommitCounts {
  const counts = (data ?? {}) as Record<string, unknown>;
  const valid = Object.keys(counts).length === COUNT_KEYS.length
    && COUNT_KEYS.every((key) => Number.isSafeInteger(counts[key]) && (counts[key] as number) >= 0);
  if (!valid) throw new Error('The exchange rate save returned an unexpected answer.');
  return data as FxCommitCounts;
}

/** Rates per page; the reader takes one extra row as the "there is more" sentinel. */
export const FX_RATE_PAGE_SIZE = 50;

export async function listFxRates(before?: string, pageSize = FX_RATE_PAGE_SIZE): Promise<FxRatePage> {
  let query = supabase
    .from('fx_rates')
    .select('*')
    .order('rate_date', { ascending: false })
    .limit(pageSize + 1);
  if (before) query = query.lt('rate_date', before);
  const [page, total] = await Promise.all([query, countFxRates()]);
  const { data, error } = page;
  if (error) throw error;
  const rows = (data ?? []).slice(0, pageSize) as FxRateRow[];
  return {
    rows,
    nextCursor: data && data.length > pageSize ? (rows.at(-1)?.rate_date ?? null) : null,
    total,
  };
}

/**
 * Whole-history size for the pager's "1–50 of N" (C18): a keyset page carries only a cursor, so a
 * reader cannot tell where they are. The bound belongs to the page, never the history, so the count
 * is read WITHOUT the cursor predicate. A failed count is not a failed page — the list still renders
 * and the pager omits the total rather than inventing one.
 */
async function countFxRates(): Promise<number | null> {
  const { count, error } = await supabase
    .from('fx_rates')
    .select('rate_date', { count: 'exact', head: true });
  if (error) return null;
  return count ?? null;
}

export async function existingFxRates(
  dates: string[],
): Promise<Pick<FxRateRow, 'rate_date' | 'rate'>[]> {
  if (dates.length === 0) return [];
  const { data, error } = await supabase
    .from('fx_rates')
    .select('rate_date,rate')
    .in('rate_date', dates);
  if (error) throw error;
  return data ?? [];
}

export async function fxRateOn(
  base: string,
  quote: string,
  onDate: string,
): Promise<FxRateMatch | null> {
  const { data, error } = await supabase.rpc('fx_rate_on', { base, quote, on_date: onDate });
  if (error) throw error;
  return data?.[0] ?? null;
}

export async function upsertFxRates(rows: FxRateInput[]): Promise<FxCommitCounts> {
  const { data, error } = await supabase.rpc('upsert_fx_rates', {
    p_rows: rows.map(({ rate_date, rate }) => ({ rate_date, rate })),
  });
  if (error) throw error;
  return parseCommitCounts(data);
}

export async function fxContext(): Promise<{ currency: string; timezone: string }> {
  const row = (await readOrgSettings())[0];
  return toFxContext(row?.default_currency ?? null, row?.default_timezone ?? null);
}

/** Shared by the per-endpoint read and the Overview read-model. */
export function toFxContext(currency: string | null, timezone: string | null): { currency: string; timezone: string } {
  if (!currency) throw new Error('Organization currency could not be resolved.');
  return { currency, timezone: timezone ?? 'UTC' };
}

import { normalizeTypedDecimal } from '@/src/lib/format';



/** Parses the threshold field (#2674): empty = off (null), else 0 to 100 with at most two decimals, read in the viewer's number convention. */
export function parseThreshold(raw: string): { ok: true; value: number | null } | { ok: false } {
  if (raw.trim() === '') return { ok: true, value: null };
  const text = normalizeTypedDecimal(raw.trim(), 2) ?? '?';
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return { ok: false };
  const value = Number(text);
  return value >= 0 && value <= 100 ? { ok: true, value } : { ok: false };
}


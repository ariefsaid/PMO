import { divRound, formatDecimal, formatExactCents, parseDecimal } from '@/src/lib/exactDecimal';
import { formatCurrencyDecimal4, formatDecimalString, formatExactMoney, normalizeTypedDecimal, numberSymbols } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';

/** Exact decimal-string formatting: `Intl.NumberFormat` accepts a numeric string and keeps all digits (NFR-STK-007). */
export function formatQuantity(value: string, locale: string): string {
  return formatDecimalString(value, locale, 3);
}

/** Money for a stock value or average cost (up to 4 decimals for a cost); '' when the server omitted it (rank < 20). */
export function formatStockValue(value: string | null | undefined, currency: string, locale: string): string {
  if (value == null) return '';
  const exact = formatExactMoney(value.replace(/^(-?\d+\.\d{2})0+$/, '$1'), currency, locale);   // '5000.0000' -> the 2-decimal path
  if (exact !== null) return exact;
  // A true 4-decimal cost: same currency style, more digits (a string input keeps them exact).
  return formatCurrencyDecimal4(value, currency, locale);
}

export const isWholeQuantity = (value: string): boolean => /^-?\d+(\.0+)?$/.test(value);

/**
 * A typed unit cost as the plain dot decimal the RPC takes, read in the viewer's number convention:
 * Indonesian "85.000" is 85000 and "85,5" is 85.5, English "85,000" is 85000. '' for blank text.
 * null when the text is not a valid cost under that convention (wrong grouping, e.g. "85.5" in
 * Indonesian, a negative, or more than 4 decimals), so ambiguous text is refused, never guessed.
 */
export function parseUnitCost(raw: string, locale?: string): string | null {
  const text = raw.trim();
  if (text === '') return '';
  const value = normalizeTypedDecimal(text, 4, locale);
  return value !== null && /^\d+(\.\d{1,4})?$/.test(value) ? value : null;
}
/**
 * A typed quantity as the plain dot decimal the RPC takes, read in the viewer's number convention:
 * Indonesian "1.000" is 1000 and "1,5" is 1.5, English "1,000.5" is 1000.5. '' for blank text.
 * null when the text is not a valid quantity under that convention (wrong grouping such as "1.5" in
 * Indonesian, or more than 3 decimals), so ambiguous text is refused, never guessed.
 */
export function parseQuantity(raw: string, locale?: string): string | null {
  const text = raw.trim();
  if (text === '') return '';
  const value = normalizeTypedDecimal(text, 3, locale);
  return value !== null && /^-?\d+(\.\d{1,3})?$/.test(value) ? value : null;
}
/**
 * `parseQuantity` for validators that test a string: unreadable text comes back marked "?" so every
 * digit check refuses it. It is never a number the poster could send.
 */
export const readQuantity = (raw: string, locale?: string): string => parseQuantity(raw, locale) ?? `?${raw.trim()}`;
/** A typed quantity written back for the person in their own convention ("1,125" stays "1,125"); unreadable text is returned as typed. */
export const typedQuantityText = (raw: string, locale = getNumberLocale()): string => {
  const plain = parseQuantity(raw, locale);
  return plain ? formatQuantity(plain, locale) : raw.trim();
};
/** A stored quantity in a sentence or a table, in the viewer's convention: "92.000" reads "92", never ninety-two thousand. */
export const quantityText = (stored: string | number): string => formatQuantity(String(stored), getNumberLocale());
/** A stored cost or quantity ("70.0000", "70.000") placed in a field in the viewer's convention ("70,0000" in Indonesian, never "70.000" read back as seventy thousand). Every digit is kept, so the field reads back as the same number. */
export function unitCostFieldText(stored: string): string {
  const text = stored.trim();
  return /^\d+(\.\d+)?$/.test(text) ? text.replace('.', numberSymbols().decimal) : stored;
}
/** A typed count read in the viewer's convention ("1.000" is 1000 in Indonesian, 1 in English). Blank is 0 and unreadable text is NaN, as `Number()` gave, so each caller's own range check still refuses it. */
export function wholeCount(raw: string, locale?: string): number {
  const text = raw.trim();
  if (text === '') return 0;
  const plain = normalizeTypedDecimal(text, 0, locale);
  return plain === null ? Number.NaN : Number(plain);
}
export const isPositiveDecimal = (v: string): boolean => /^\d+(\.\d{1,3})?$/.test(v) && /[1-9]/.test(v);

/**
 * Stock text to integer units at `places`. Looser than the decimal module on purpose: outer blanks, a missing whole part and a
 * leading plus are read, and digits finer than `places` are cut, not refused. Other unreadable text throws.
 */
function scaled(v: string, places = 3): bigint {
  const [whole, fraction = ''] = v.trim().split('.');
  const digits = whole.replace('-', '') + fraction.slice(0, places).padEnd(places, '0');
  const units = parseDecimal(digits.trim().replace(/^\+(?=\d)/, '') || '0', 0);
  if (units === null) throw new SyntaxError(`Not a decimal: ${v}`);
  return whole.startsWith('-') ? -units : units;
}

/** a - b on decimal strings at the 3-decimal storage scale, exact (NFR-STK-007); trailing zeros dropped. */
export function subtractDecimal(a: string, b: string): string {
  return formatDecimal(scaled(a) - scaled(b), 3, { trim: true });
}

/** Sum of decimal strings at the 4-decimal scale of a stock value, exact (no float); trailing zeros dropped. */
export function sumDecimal(values: readonly string[]): string {
  return formatDecimal(values.reduce((sum, v) => sum + scaled(v, 4), 0n), 4, { trim: true });
}

/** What a line will post, to the cent, the way the server values it (0416): a stated unit cost, else the moving average. */
export function stockValuePreview(qty: string, basis: { unitCost: string } | { valueOnHand: string; qtyOnHand: string }): string | undefined {
  let cents: bigint;
  if ('unitCost' in basis) cents = divRound(scaled(qty) * scaled(basis.unitCost, 4), 100_000n);   // milli x 1e-4 -> cents
  else {
    const q = scaled(basis.qtyOnHand);
    if (q <= 0n) return undefined;
    cents = divRound(scaled(qty) * scaled(basis.valueOnHand, 2), q);
  }
  return formatExactCents(cents);
}

const pad = (n: number) => String(n).padStart(2, '0');
const ym = (y: number, m0: number) => `${y}-${pad(m0 + 1)}`;

/** The org's current month and the three before it, as `YYYY-MM` (the native month input's value). `orgDay` is the
 *  org-timezone today: stock dates are org dates (D9), so the browser's own date could pick the wrong month. */
export function defaultMonthRange(orgDay: string): { fromMonth: string; toMonth: string } {
  const [y, m] = orgDay.split('-').map(Number);
  const from = new Date(Date.UTC(y, m - 1 - 3, 1));
  return { fromMonth: ym(from.getUTCFullYear(), from.getUTCMonth()), toMonth: ym(y, m - 1) };
}
/** Whole months: first day of `fromMonth` .. last day of `toMonth`. */
export function monthRangeDates(fromMonth: string, toMonth: string): { from: string; to: string } {
  const [y, m] = toMonth.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${fromMonth}-01`, to: `${toMonth}-${pad(last)}` };
}

/** The one Intl formatter cache that `format.ts` and the small helpers split from it share. Bodies moved unchanged from `format.ts`. */
// ── The one formatter cache ────────────────────────────────────────────────────────────────
// ⛔ THE LOCALE IS PART OF THE KEY. Without it the FIRST locale rendered poisons every later
// render of the same shape+currency: a language switch then produces the old locale's output with
// no error and nothing thrown. `format.locale.test.ts` plants exactly that mutation.
export const formatterCache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat | Intl.ListFormat>();

export function numberFormatterFor(
  shape: string,
  locale: string,
  currency: string | undefined,
  opts: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  const key = `n|${locale}|${shape}|${currency ?? ''}`;
  let formatter = formatterCache.get(key) as Intl.NumberFormat | undefined;
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, opts);
    formatterCache.set(key, formatter);
  }
  return formatter;
}

export function dateFormatterFor(
  shape: string,
  locale: string,
  opts: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `d|${locale}|${shape}|${opts.timeZone ?? ''}`;
  let formatter = formatterCache.get(key) as Intl.DateTimeFormat | undefined;
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, opts);
    formatterCache.set(key, formatter);
  }
  return formatter;
}


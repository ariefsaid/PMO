/**
 * First-of-month ISO date arithmetic (`YYYY-MM-01`), done in UTC so no host timezone can move a day.
 * Month boundaries themselves are decided server-side in the ORG timezone (org_current_month); these
 * helpers only walk calendar dates the server already chose.
 */
const MS_PER_DAY = 86_400_000;

function parts(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y, m, d];
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = parts(iso);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The first of the month holding an ISO day. It cuts text and checks nothing; use `monthInputToIso` for typed input. */
export function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/**
 * The first of the month `by` months from the month holding an ISO day. Text that is no date gives `NaN-NaN-01`;
 * `addMonths` throws for it.
 */
export function shiftMonth(iso: string, by: number): string {
  const d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

/** First-of-month values from `before` months back to `after` months ahead of an ISO day. */
export function monthRange(iso: string, before: number, after: number): string[] {
  return Array.from({ length: before + after + 1 }, (_, i) => shiftMonth(iso, i - before));
}

export function addMonths(month: string, n: number): string {
  const [y, m] = parts(month);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
}

export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}

export function monthEnd(month: string): string {
  return addDays(addMonths(month, 1), -1);
}

/** The two-digit last day of a `YYYY-MM` or `YYYY-MM-DD` month. Text that is no date gives `NaN`; `monthEnd` throws for it. */
export function lastDayOfMonth(month: string): string {
  const [y, m] = parts(month);
  return String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0');
}

/** The first of the month a Date falls in on the HOST clock. An instant read as a UTC month is `monthStart(d.toISOString())`. */
export function monthStartOnHostClock(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

/** Inclusive day count, `b >= a`. */
export function daysInclusive(a: string, b: string): number {
  const [ay, am, ad] = parts(a);
  const [by, bm, bd] = parts(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / MS_PER_DAY) + 1;
}

/** `YYYY-MM` from an `<input type="month">` → `YYYY-MM-01`; null for anything else. */
export function monthInputToIso(value: string): string | null {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? `${value}-01` : null;
}

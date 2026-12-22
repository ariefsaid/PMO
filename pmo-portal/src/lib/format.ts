// Deep date-fns imports (see src/lib/locale/activeLocale.ts): format.ts is in
// nearly every test file's module graph, and the `date-fns` root barrel costs
// ~770 ms/file under Vitest per-file isolation (measured 2026-10-31, #1584).
import { parseISO } from 'date-fns/parseISO';
import { getActiveLocale, getDateLocale, getNumberLocale } from '@/src/lib/locale/activeLocale';

/**
 * The app's SINGLE display-formatting seam (#468/#477, FR-L10N-010/011). Every Intl formatter in
 * the app is constructed here and nowhere else — `eslint.config.js` enforces that.
 *
 * ⚑ Locale arrives OUT-OF-BAND, from `src/lib/locale/activeLocale.ts`, not as a parameter. The
 * formatter signatures below are unchanged by the locale slice on purpose: adding a `locale`
 * argument would rewrite ~460 call sites in the same diff that touches money formatting.
 * `currency` stays an argument because FR-L10N-021 makes the two independent — an id-ID user may
 * legitimately view a USD invoice, which is `('id-ID', 'USD')`, two inputs, not one.
 */

/** Platform AI billing is denominated in USD regardless of the org currency (FR-L10N-023).
 *  ⚑ This is a CURRENCY pin, NOT a locale pin — its digits still group per the viewer's number
 *  locale, so do not "stabilise" its call sites by pinning them to en-US. */
export const PLATFORM_CURRENCY = 'USD';

// ── The one formatter cache ────────────────────────────────────────────────────────────────
// ⛔ THE LOCALE IS PART OF THE KEY. Without it the FIRST locale rendered poisons every later
// render of the same shape+currency: a language switch then produces the old locale's output with
// no error and nothing thrown. `format.locale.test.ts` plants exactly that mutation.
const formatterCache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat | Intl.ListFormat>();

function numberFormatterFor(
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

function dateFormatterFor(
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

/** ISO calendar day for an instant in an explicitly supplied organization timezone. */
export function formatCalendarDayInTimeZone(instant: Date, timezone: string): string {
  const parts = dateFormatterFor('isoDay', 'en-US', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(instant);
  const value = (type: 'year' | 'month' | 'day') => parts.find(part => part.type === type)?.value;
  const year = value('year');
  const month = value('month');
  const day = value('day');
  if (!year || !month || !day) throw new RangeError('Organization calendar day is unavailable.');
  return `${year}-${month}-${day}`;
}

/** Money formatters: shape + record currency + the viewer's NUMBER locale (never the UI locale). */
function currencyFormatterFor(shape: string, currency: string, opts: Intl.NumberFormatOptions) {
  return numberFormatterFor(shape, getNumberLocale(), currency, {
    ...opts,
    style: 'currency',
    currency,
  });
}

export function formatCurrency(value: number, currency: string, opts: { precision?: 'whole' | 'minor' } = {}): string {
  if (opts.precision === 'minor') return currencyFormatterFor('minor', currency, {}).format(value);
  return currencyFormatterFor('whole', currency, { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(value);
}

/**
 * Format exact decimal money without converting its whole or fractional units through Number.
 *
 * `wholeUnits` (#1437, owner ruling 2026-10-27): read-only display surfaces print WHOLE currency
 * units — no `.00` and no cents — so `1467628320.47` renders `IDR 1,467,628,320`. Rounding is
 * half-up on magnitude, matching the Number path (`formatCurrency` / Intl's halfExpand), so a
 * figure and its exact twin never disagree by a unit; a magnitude that rounds to zero drops its
 * sign (`-0.49` → `$0`, never `−$0`). Exact decimals stay available to inputs, exports, tax
 * output and reconciliation surfaces — pass no option there.
 */
export function formatExactMoney(
  value: string | null,
  currency: string,
  locale: string,
  opts: { trimZeroFraction?: boolean; wholeUnits?: boolean; omitCurrency?: boolean; currencyDisplay?: 'code' } = {},
): string | null {
  if (value === null || !/^[A-Z]{3}$/.test(currency) || !/^-?[0-9]+(?:[.][0-9]{1,2})?$/.test(value)) return null;
  const negative = value.startsWith('-');
  const [wholeText, fraction = ''] = (negative ? value.slice(1) : value).split('.');
  const whole = BigInt(wholeText);
  const cents = BigInt(fraction.padEnd(2, '0'));
  try {
    if (opts.wholeUnits === true) {
      const rounded = cents >= 50n ? whole + 1n : whole;
      const parts = numberFormatterFor(
        opts.omitCurrency === true ? 'exact-number-whole' : opts.currencyDisplay === 'code' ? 'exact-currency-whole-code' : 'exact-currency-whole',
        locale,
        opts.omitCurrency === true ? undefined : currency,
        opts.omitCurrency === true
          ? { minimumFractionDigits: 0, maximumFractionDigits: 0 }
          : { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 0, ...(opts.currencyDisplay ? { currencyDisplay: opts.currencyDisplay } : {}) },
      ).formatToParts(rounded);
      const body = parts.map((part) => part.value).join('');
      return negative && rounded !== 0n ? `−${body}` : body;
    }
    const trim = opts.trimZeroFraction === true && cents === 0n;
    const shape = trim ? 'exact-currency-whole' : 'exact-currency';
    const parts = numberFormatterFor(opts.currencyDisplay === 'code' ? `${shape}-code` : shape, locale, currency, {
      style: 'currency', currency, ...(opts.currencyDisplay ? { currencyDisplay: opts.currencyDisplay } : {}),
      minimumFractionDigits: trim ? 0 : 2, maximumFractionDigits: trim ? 0 : 2,
    }).formatToParts(whole);
    const body = parts.map((part) => part.type === 'fraction' ? String(cents).padStart(2, '0') : part.value).join('');
    return negative ? `−${body}` : body;
  } catch {
    return null;
  }
}

/**
 * Parse a user-typed money / numeric-field string to a number, or `null` when it is not a valid
 * number. **The single parse used for BOTH validation and persistence** (Wave 3 input integrity):
 * if validation and the persisted value parse the same string differently, a value that "passes"
 * the form can still be silently saved wrong (e.g. a strip-then-parse path turning "1e5" into 15).
 * Routing both through this helper guarantees the value the user is told is valid is the value saved.
 *
 * - applies the viewer's decimal/group separators and validates group widths; blank → `null`;
 * - strict `Number()` (so "12x" / "1.2.3" → `null`, unlike `parseFloat` which would yield 12 / 1.2);
 * - does NOT apply a min/sign rule — callers add `>= 0` (optional value) or `> 0` (required qty/rate/total).
 */
/**
 * The decimal and grouping symbols of a number locale (`id-ID` → `,` and `.`; `en-US` → `.` and
 * `,`). The one place money entry learns a convention, so the parser, the draft mask, and the
 * input's caret mapping can never disagree about which character is which.
 */
export function numberSymbols(locale = getNumberLocale()): { decimal: string; group: string | undefined } {
  const parts = numberFormatterFor('symbols', locale, undefined, {}).formatToParts(12_345.6);
  return {
    decimal: parts.find((part) => part.type === 'decimal')?.value ?? '.',
    group: parts.find((part) => part.type === 'group')?.value,
  };
}

/**
 * A plain decimal string (`-1234.5`) shown with the viewer's grouping and decimal marks and exactly two decimals, no currency
 * symbol. Exact: nothing passes through a float. Anything that is not a plain decimal comes back as given.
 */
export function formatExactDecimal(value: string, locale = getNumberLocale()): string {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return value;
  const [, sign, whole, fraction = ''] = match;
  const cents = fraction.padEnd(2, '0');
  const grouped = numberFormatterFor('exact-decimal-whole', locale, undefined, { maximumFractionDigits: 0 }).format(BigInt(whole));
  const negative = sign === '-' && (BigInt(whole) !== 0n || cents !== '00');
  return `${negative ? '−' : ''}${grouped}${numberSymbols(locale).decimal}${cents}`;
}

interface ParsedMoneyDraft {
  value: number;
  normalized: string;
}

function parseMoneyDraft(raw: string, locale: string): ParsedMoneyDraft | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;

  // Keep Number()'s existing machine-number forms: the original money parser deliberately
  // accepted exponent notation and hexadecimal. These contain no locale separators.
  if (/^0[xX][0-9a-fA-F]+$/.test(trimmed) || /^0[bB][01]+$/.test(trimmed) || /^0[oO][0-7]+$/.test(trimmed)) {
    const value = Number(trimmed);
    // Normalize to decimal so the scale check sees an integer rather than an unparseable token.
    return Number.isFinite(value) ? { value, normalized: String(value) } : null;
  }

  const { decimal, group } = numberSymbols(locale);

  const exponentMatch = trimmed.match(/([eE][+-]?\d+)$/);
  const exponent = exponentMatch?.[0] ?? '';
  const base = exponent ? trimmed.slice(0, -exponent.length) : trimmed;
  if (/[eE]/.test(base) || (exponent && !/^[eE][+-]?\d+$/.test(exponent))) return null;

  const sign = /^[+-]/.test(base) ? base[0] : '';
  const unsigned = sign ? base.slice(1) : base;
  const decimalParts = unsigned.split(decimal);
  if (decimalParts.length > 2) return null;
  const integerPart = decimalParts[0];
  const fractionPart = decimalParts.length === 2 ? decimalParts[1] : undefined;
  if (fractionPart !== undefined && !/^\d*$/.test(fractionPart)) return null;

  let integerDigits: string;
  if (group && integerPart.includes(group)) {
    const groups = integerPart.split(group);
    if (
      groups.length < 2
      || !/^\d{1,3}$/.test(groups[0])
      || groups.slice(1).some((chunk) => !/^\d{3}$/.test(chunk))
    ) return null;
    integerDigits = groups.join('');
  } else {
    if (!/^\d*$/.test(integerPart)) return null;
    integerDigits = integerPart;
  }

  if (integerDigits === '' && (fractionPart === undefined || fractionPart === '')) return null;
  const normalized = `${sign}${integerDigits || '0'}${fractionPart === undefined ? '' : `.${fractionPart}`}${exponent}`;
  const value = Number(normalized);
  return Number.isFinite(value) ? { value, normalized } : null;
}

/**
 * Parse a user-typed amount using the viewer's number convention. The form boundary passes the
 * same result through validation and persistence, so a masked draft cannot be validated as one
 * value and written as another. Blank stays null; sign/minimum rules belong to each caller.
 */
export function parseMoneyInput(raw: string, locale = getNumberLocale()): number | null {
  return parseMoneyDraft(raw, locale)?.value ?? null;
}

/**
 * The shared parsers keep Number()'s machine forms on purpose ("1e5", "0x10"; pinned by their tests and
 * relied on by older screens). A person typing an amount never means those, so the typed-amount readers
 * below refuse any letter. The shared parsers are unchanged.
 */
const hasLetter = (raw: string): boolean => /[a-z]/i.test(raw);

/** `parseMoneyInputAtScale` for text a person typed: no exponent or hex/binary/octal forms. */
export function parseTypedMoneyAtScale(raw: string, scale = 2, locale = getNumberLocale()): number | null {
  return hasLetter(raw) ? null : parseMoneyInputAtScale(raw, scale, locale);
}

/** `normalizeLocalizedDecimal` for text a person typed: no exponent or hex/binary/octal forms. */
export function normalizeTypedDecimal(raw: string, scale: number, locale = getNumberLocale()): string | null {
  return hasLetter(raw) ? null : normalizeLocalizedDecimal(raw, scale, locale);
}

/**
 * Whether a normalized decimal can be represented at the requested fractional scale without
 * rounding. Trailing zeros do not consume scale (`1.2300` fits scale 2), and exponent notation is
 * interpreted exactly from its decimal digits (`1e-2` fits, `1e-3` does not).
 */
function fitsMoneyScale(normalized: string, scale: number): boolean {
  if (!Number.isInteger(scale) || scale < 0) return false;
  const match = normalized.match(/^[+-]?(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
  if (!match) return false;

  const fraction = match[2] ?? '';
  const exponent = BigInt(match[3] ?? '0');
  const coefficient = `${match[1]}${fraction}`;
  const trailingZeros = coefficient.match(/0+$/)?.[0].length ?? 0;
  const effectiveScale = BigInt(fraction.length - trailingZeros) - exponent;
  return effectiveScale <= BigInt(scale);
}

/**
 * Parse a localized screen value into a plain exact decimal string. Unlike the number-returning
 * form parsers, this keeps every accepted digit as text for bigint-based financial calculations.
 * Exponent notation is expanded exactly and values that exceed the requested scale are rejected.
 */
export function normalizeLocalizedDecimal(
  raw: string,
  scale: number,
  locale = getNumberLocale(),
): string | null {
  if (/^\s*[+-]?0[xob]/i.test(raw)) return null;
  const parsed = parseMoneyDraft(raw, locale);
  if (!parsed || !fitsMoneyScale(parsed.normalized, scale)) return null;
  const match = parsed.normalized.match(/^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
  if (!match) return null;

  const exponent = BigInt(match[4] ?? '0');
  if (exponent < -64n || exponent > 64n) return null;
  const sign = match[1] === '-' ? '-' : '';
  const digits = `${match[2]}${match[3] ?? ''}`;
  const decimalPosition = BigInt(match[2].length) + exponent;
  if (decimalPosition < -64n || decimalPosition > 128n) return null;
  const position = Number(decimalPosition);
  const integerPart = position <= 0
    ? '0'
    : position >= digits.length
      ? `${digits}${'0'.repeat(position - digits.length)}`
      : digits.slice(0, position);
  const fractionPart = position <= 0
    ? `${'0'.repeat(-position)}${digits}`
    : position >= digits.length
      ? ''
      : digits.slice(position);
  const integer = integerPart.replace(/^0+(?=\d)/, '');
  const fraction = fractionPart.replace(/0+$/, '');
  if (fraction.length > scale) return null;
  return `${sign}${integer}${fraction ? `.${fraction}` : ''}`;
}

/** Parse screen input using its viewer convention and reject values that require target rounding. */
export function parseMoneyInputAtScale(
  raw: string,
  scale = 2,
  locale = getNumberLocale(),
): number | null {
  const parsed = parseMoneyDraft(raw, locale);
  if (!parsed || !fitsMoneyScale(parsed.normalized, scale)) return null;
  return parsed.value;
}

/**
 * Why a money input string at `scale` failed to parse — a genuine SEPARATOR/GROUPING mistake
 * ('format', e.g. `1,234.56` typed under `id-ID`, or a pasted `1234567.89` whose grouping doesn't
 * match either convention) versus a value that parses correctly but carries more fractional
 * digits than the target column can store ('precision', e.g. `1.234` under `en-US` for a
 * numeric(14,2) field). `null` when the raw string is valid at `scale` (no error at all).
 *
 * Both failure modes previously shared one "no more than N decimal places" message, which is
 * simply WRONG for a format mistake — a user who typed the wrong convention's separators is not
 * told which separators this screen expects (#684, AC-PLC-010/FR-PLC-010).
 */
export type MoneyInputErrorKind = 'format' | 'precision';

export function moneyInputErrorKind(
  raw: string,
  scale = 2,
  locale = getNumberLocale(),
): MoneyInputErrorKind | null {
  if (!raw.trim()) return null;
  const parsed = parseMoneyDraft(raw, locale);
  if (!parsed) return 'format';
  return fitsMoneyScale(parsed.normalized, scale) ? null : 'precision';
}

/**
 * The import convention: dot decimal with optional correctly placed ASCII comma grouping. It is
 * the `en-US` grammar by definition, pinned here so a viewer's display preference can never change
 * how a spreadsheet/CSV cell is read.
 */
const NEUTRAL_NUMBER_LOCALE = 'en-US';

function parseNeutralMoneyDraft(raw: string): ParsedMoneyDraft | null {
  return parseMoneyDraft(raw, NEUTRAL_NUMBER_LOCALE);
}

/**
 * DD-I18N-10 — binary float noise from a spreadsheet formula cell is not user precision.
 * `=1234.5+0.06` reaches the importer as `1234.5600000000002` (the double's shortest round-trip
 * string). A value within max(ABS, REL × |value|) of a value at the target scale snaps to it.
 * ABS covers small amounts generously; REL (≈2.25 machine epsilons, i.e. 2–4.5 ULPs) covers large
 * ones, where one formula's noise already exceeds any flat bound (`=10000000.1*3` is 3.7e-9 off).
 * At the numeric(14,2) ceiling (|value| < 1e12) REL × |value| < 5e-4, well under the ~0.001 a
 * genuine third decimal sits from its nearest cent — so `1234.567` is still rejected.
 */
const IMPORT_FLOAT_NOISE_ABS = 1e-9;
const IMPORT_FLOAT_NOISE_REL = 5e-16;

function snapImportFloatNoise(value: number, scale: number): number | null {
  if (!Number.isInteger(scale) || scale < 0) return null;
  const factor = 10 ** scale;
  const snapped = Math.round(value * factor) / factor;
  const tolerance = Math.max(IMPORT_FLOAT_NOISE_ABS, Math.abs(value) * IMPORT_FLOAT_NOISE_REL);
  if (!Number.isFinite(snapped) || Math.abs(value - snapped) > tolerance) return null;
  // `+ 0` folds a negative-zero snap (a tiny negative residue) to a clean 0.
  return snapped + 0;
}

/**
 * Locale-independent import parser with a target fractional-scale guard. A value that fits the
 * scale exactly is returned as parsed; otherwise only float noise (DD-I18N-10) is accepted,
 * normalised to the scale value. On-screen entry never gets this tolerance.
 */
export function parseNeutralMoneyInputAtScale(raw: string, scale = 2): number | null {
  const parsed = parseNeutralMoneyDraft(raw);
  if (!parsed) return null;
  if (fitsMoneyScale(parsed.normalized, scale)) return parsed.value;
  return snapImportFloatNoise(parsed.value, scale);
}

/**
 * Group a valid in-progress money draft without changing its decimal digits or interpreting an
 * unfinished decimal as a completed integer. Invalid drafts stay visible for validation to report.
 */
export function formatMoneyInputDraft(raw: string, locale = getNumberLocale()): string {
  if (!raw || raw.trim() !== raw || /[eE]/.test(raw)) return raw;
  const { decimal, group } = numberSymbols(locale);
  const partialDecimal = raw === decimal || raw === `+${decimal}` || raw === `-${decimal}`;
  if (partialDecimal) return raw;

  const parsed = parseMoneyDraft(raw, locale);
  if (!parsed || /^[-+]?0[xbo]/i.test(raw)) return raw;

  const sign = /^[+-]/.test(raw) ? raw[0] : '';
  const unsigned = sign ? raw.slice(1) : raw;
  const decimalParts = unsigned.split(decimal);
  if (decimalParts.length > 2) return raw;
  const integerPart = decimalParts[0];
  const fractionPart = decimalParts.length === 2 ? decimalParts[1] : undefined;
  const integerDigits = group ? integerPart.split(group).join('') : integerPart;
  if (!/^\d*$/.test(integerDigits) || (fractionPart !== undefined && !/^\d*$/.test(fractionPart))) return raw;

  const groupedInteger = group
    ? integerDigits.replace(/\B(?=(\d{3})+(?!\d))/g, group)
    : integerDigits;
  const leadingZero = groupedInteger === '' && fractionPart !== undefined ? '0' : groupedInteger;
  return `${sign}${leadingZero}${fractionPart === undefined ? '' : `${decimal}${fractionPart}`}`;
}

/**
 * Seed an edit draft from a stored number in the viewer's convention, so re-saving an untouched
 * value reads back the same number (`1234.5` → `1.234,5` under `id-ID`). The number's shortest
 * round-trip decimal form is the source, never `Intl` fraction rounding; exponent forms (far
 * outside money magnitudes) stay machine-readable as-is.
 */
export function formatMoneyInputValue(value: number, locale = getNumberLocale()): string {
  const neutral = String(value);
  if (!/^-?\d+(\.\d+)?$/.test(neutral)) return neutral;
  return formatMoneyInputDraft(neutral.replace('.', numberSymbols(locale).decimal), locale);
}

/** Whole completion %: unfinished work (below 100) never rounds up to a complete-looking 100. */
export function completionPct(value: number): number {
  return value >= 100 ? Math.round(value) : Math.min(99, Math.round(value));
}

/** Format a nullable % value: null → '—'; numeric → '{rounded}%'. */
export function pct(v: number | null): string {
  return v == null ? '—' : `${formatNumberWhole(v)}%`;
}

/** Format a nullable ratio (0.25 → 25.0%) in a number locale, with an optional precision. */
export function formatPercent(value: number | null, fractionDigits?: number): string;
export function formatPercent(value: number | null, locale?: string, fractionDigits?: number): string;
export function formatPercent(
  value: number | null,
  localeOrDigits: string | number = 1,
  requestedDigits = 1,
): string {
  if (value == null) return '—';
  const locale = typeof localeOrDigits === 'string' ? localeOrDigits : getNumberLocale();
  const fractionDigits = typeof localeOrDigits === 'number' ? localeOrDigits : requestedDigits;
  if (!Number.isInteger(fractionDigits) || fractionDigits < 0 || fractionDigits > 20) {
    throw new RangeError('Percentage fraction digits must be an integer from 0 to 20.');
  }
  return numberFormatterFor(`percent-${fractionDigits}`, locale, undefined, {
    style: 'percent',
    minimumFractionDigits: 0,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

// Single source of truth for human date display (CW-7 coherence sweep). Routing ALL date cells
// through this kills the "ISO next to human-formatted" drift the audit flagged. `en-US`, "Jun 14,
// 2026" — matches the prototype's prior `toLocaleDateString` look while staying deterministic.
const DATE_OPTS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
};
// ⛔ No `timeZone` option, deliberately. `parseISO('2026-06-14')` yields LOCAL midnight, and
// formatting it in the LOCAL zone is what keeps a date-only ISO from rendering as the 13th. The
// resolved profile timezone must NEVER be threaded in here (see activeLocale.ts's closing note).
const dateFormatter = () => dateFormatterFor('date', getDateLocale(), DATE_OPTS);

/**
 * Format an ISO date string for display. Accepts ONLY ISO input: a date-only `YYYY-MM-DD`
 * (parsed at LOCAL midnight, so the calendar day never drifts across timezones) or a full ISO
 * timestamp with an offset/`Z` (parsed to that instant). Non-string / blank / non-ISO /
 * invalid-calendar-date input → an em-dash `—` (never a raw ISO string, "Invalid Date", or a
 * throw). Does NOT leniently parse non-ISO formats — `parseISO` is the single parser.
 */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  // Belt-and-suspenders: the TS signature is `string | null | undefined`, but guard so a
  // non-string can never reach `parseISO` (which throws TypeError on non-string input) — keeps
  // the "never throws" guarantee true even for untyped/loose callers.
  if (typeof iso !== 'string') return '—';
  // date-fns `parseISO` reproduces the prior LOCAL-midnight semantics exactly: a date-only ISO
  // ('YYYY-MM-DD', no offset) parses as LOCAL midnight (so "2026-06-14" never renders as the 13th
  // in a behind-UTC zone), and a full timestamp with an offset/Z parses to the same instant as the
  // prior `new Date(iso)`. Unparseable input → Invalid Date → em-dash (no throw).
  const parsed = parseISO(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return dateFormatter().format(parsed);
}

function parseDateOnly(iso: string | null | undefined): Date | null {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const parsed = parseISO(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseInstant(iso: string | null | undefined): Date | null {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(iso)) return null;
  const parsed = parseISO(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Calendar date stored as `YYYY-MM-DD`; personal timezone never shifts the value. */
export function formatDateOnly(iso: string | null | undefined): string {
  const parsed = parseDateOnly(iso);
  return parsed ? dateFormatter().format(parsed) : '—';
}

/** Numeric calendar date stored as `YYYY-MM-DD`; personal timezone never shifts the value. */
export function formatDateOnlyNumeric(iso: string | null | undefined): string {
  const parsed = parseDateOnly(iso);
  if (!parsed) return '—';
  return dateFormatterFor('dateOnlyNumeric', getDateLocale(), {
    month: 'numeric',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed);
}

/** Clock time (24 h, HH:mm) of an ISO instant in the viewer's resolved timezone. */
export function formatInstantTime(iso: string | null | undefined): string {
  const parsed = parseInstant(iso);
  if (!parsed) return '—';
  return dateFormatterFor('instantTime', getDateLocale(), { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: getActiveLocale().timezone }).format(parsed);
}

/** Calendar date derived from an ISO instant, interpreted in the viewer's resolved timezone. */
export function formatInstantDate(iso: string | null | undefined): string {
  const parsed = parseInstant(iso);
  if (!parsed) return '—';
  const timezone = getActiveLocale().timezone;
  return dateFormatterFor('instantDate', getDateLocale(), { ...DATE_OPTS, timeZone: timezone }).format(parsed);
}

/**
 * Numeric display of a project's decision date (#700, #732).
 *
 * A win records the customer contract date in `contract_date` (a DATE) and copies it into
 * `decided_at` as `contract_date::timestamptz`. That copy is midnight UTC only while the database
 * session zone is UTC, so it is NOT a reliable calendar date. Both columns are written together by
 * the win RPC, and `contract_date` is only ever set by a win: when present it is the decision date
 * and is shown as a calendar day, never shifted by the viewer's timezone. Without it (a loss stamps
 * `decided_at = now()`) the decision is a real instant and follows the viewer's profile timezone.
 */
export function formatDecisionDateNumeric(decision: {
  contract_date?: string | null;
  decided_at?: string | null;
}): string {
  if (decision.contract_date) return formatDateOnlyNumeric(decision.contract_date);
  return formatInstantDateNumeric(decision.decided_at);
}

/** Numeric calendar date derived from an ISO instant in the viewer's resolved timezone. */
export function formatInstantDateNumeric(iso: string | null | undefined): string {
  const parsed = parseInstant(iso);
  if (!parsed) return '—';
  const timezone = getActiveLocale().timezone;
  return dateFormatterFor('instantDateNumeric', getDateLocale(), {
    month: 'numeric',
    day: 'numeric',
    year: 'numeric',
    timeZone: timezone,
  }).format(parsed);
}

// ── The screen-rule vocabulary (ux/1110 F1a): ONE day shape, ONE age phrase, ONE tile / table money ──
// "10 Nov 2026", "10 Nov" within the current year, "Nov 2026", "118 days overdue". Day-first with
// the viewer's month names, so the SHAPE never changes with the locale and only the words do.
// Older shapes above (`formatDate`, `formatFullDate`, ...) stay until the area sweeps retire them.

/** A calendar day or an instant: `YYYY-MM-DD` (never shifted), an ISO timestamp (viewer zone), or a Date (local). */
export type DayInput = string | Date | null | undefined;

interface DayFrame { date: Date; timeZone?: string }

function dayFrame(input: DayInput): DayFrame | null {
  if (input instanceof Date) return Number.isNaN(input.getTime()) ? null : { date: input };
  const dateOnly = parseDateOnly(input);
  if (dateOnly) return { date: dateOnly };
  const instant = parseInstant(input);
  return instant ? { date: instant, timeZone: getActiveLocale().timezone } : null;
}

function dayPart(frame: DayFrame, shape: 'day' | 'month'): { day: string; month: string; year: string } {
  const parts = dateFormatterFor(`vocab-${shape}`, getDateLocale(), {
    ...(shape === 'day' ? { day: 'numeric' as const } : {}),
    month: 'short', year: 'numeric',
    ...(frame.timeZone ? { timeZone: frame.timeZone } : {}),
  }).formatToParts(frame.date);
  const find = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { day: find('day'), month: find('month'), year: find('year') };
}

/** "10 Nov 2026" — always with the year. */
export function formatDayYear(input: DayInput): string {
  const frame = dayFrame(input);
  if (!frame) return '—';
  const { day, month, year } = dayPart(frame, 'day');
  return `${day} ${month} ${year}`;
}

/**
 * "10 Nov 2026" for a `YYYY-MM-DD` day that is typed into and read back out of a form field. Built at UTC
 * midnight and formatted in UTC, so the process or viewer zone (and a zone change while the page is open)
 * can never move it to the day before or after. Anything that is not a real calendar day → `—`.
 */
export function formatIsoDay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return '—';
  const date = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (date.getUTCFullYear() !== +m[1] || date.getUTCMonth() !== +m[2] - 1 || date.getUTCDate() !== +m[3]) return '—';
  const { day, month, year } = dayPart({ date, timeZone: 'UTC' }, 'day');
  return `${day} ${month} ${year}`;
}

/** "10 Nov" within the current year, "10 Nov 2026" otherwise. `now` is for tests. */
export function formatDay(input: DayInput, now: Date = new Date()): string {
  const frame = dayFrame(input);
  if (!frame) return '—';
  const { day, month, year } = dayPart(frame, 'day');
  const currentYear = dayPart({ date: now, timeZone: getActiveLocale().timezone }, 'day').year;
  return year === currentYear ? `${day} ${month}` : `${day} ${month} ${year}`;
}

/** A range keeps both years whenever they differ or either endpoint is outside the current year. */
export function formatDayRange(from: DayInput, to: DayInput, now: Date = new Date()): string {
  const start = dayFrame(from);
  const end = dayFrame(to);
  if (!start || !end) return `${formatDay(from, now)} – ${formatDay(to, now)}`;
  const startYear = dayPart(start, 'day').year;
  const endYear = dayPart(end, 'day').year;
  const currentYear = dayPart({ date: now, timeZone: getActiveLocale().timezone }, 'day').year;
  if (startYear !== endYear || startYear !== currentYear || endYear !== currentYear) {
    return `${formatDayYear(from)} – ${formatDayYear(to)}`;
  }
  return `${formatDay(from, now)} – ${formatDay(to, now)}`;
}

/** A range for a narrow column: one year at the end when both days share it ("4 Jan – 15 Feb 2027"), none in the current year. */
export function formatDayRangeShort(from: DayInput, to: DayInput, now: Date = new Date()): string {
  const start = dayFrame(from);
  const end = dayFrame(to);
  if (!start || !end) return formatDayRange(from, to, now);
  const s = dayPart(start, 'day');
  const e = dayPart(end, 'day');
  if (s.year !== e.year) return formatDayRange(from, to, now);
  const currentYear = dayPart({ date: now, timeZone: getActiveLocale().timezone }, 'day').year;
  return `${s.day} ${s.month} – ${e.day} ${e.month}${e.year === currentYear ? '' : ` ${e.year}`}`;
}

/** "Nov 2026" — a month, never "Nov 26" (which reads as a day). */
export function formatMonthYearShort(input: DayInput): string {
  const frame = dayFrame(input);
  if (!frame) return '—';
  const { month, year } = dayPart(frame, 'month');
  return `${month} ${year}`;
}

/** `YYYY-MM-DD` of the calendar day the input falls on, in the same frame `dayFrame` formats it in. */
function calendarDayKey(frame: DayFrame): string {
  if (frame.timeZone) return formatCalendarDayInTimeZone(frame.date, frame.timeZone);
  const d = frame.date;
  return `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const DAY_MS = 86_400_000;
const dayKeyMs = (key: string) => Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)));

/** Whole calendar days past `due` (>= 1), or null when it is due today, in the future, or unreadable. */
export function daysOverdue(due: DayInput, now: Date = new Date()): number | null {
  const frame = dayFrame(due);
  if (!frame) return null;
  const today = calendarDayKey({ date: now, timeZone: frame.timeZone ?? getActiveLocale().timezone });
  const days = Math.round((dayKeyMs(today) - dayKeyMs(calendarDayKey(frame))) / DAY_MS);
  return days >= 1 ? days : null;
}

/** Translator contract `formatDaysOverdue` needs: `status:age.overdue` with `_one` / `_other`; `n` is the formatted number. */
export type AgeTranslate = (
  key: 'status:age.overdue',
  options: { count: number; n: string; defaultValue_one: string; defaultValue_other: string },
) => string;

/** "118 days overdue" — a number with its unit, nothing relative-sounding. null when not overdue. */
export function formatDaysOverdue(due: DayInput, t: AgeTranslate, now: Date = new Date()): string | null {
  const days = daysOverdue(due, now);
  if (days === null) return null;
  return t('status:age.overdue', {
    count: days,
    n: formatNumberWhole(days),
    defaultValue_one: '{{n}} day overdue',
    defaultValue_other: '{{n}} days overdue',
  });
}

// Money. Tiles round to 2-3 significant digits, tables print the whole amount; BOTH always carry the
// currency, and "unknown" is null (the caller hides the tile / column, it never prints 0 or a sentence).
// Exact-cent surfaces (reconciliation, tax, inputs, exports) keep `formatCurrencyCents` / `formatExactMoney`.

const trueMinus = (text: string) => text.replace('-', '−');

/**
 * An amount smaller than one whole unit but not zero (screen-rules "Numbers": never show a non-zero
 * amount as zero). Shows its exact value to the cent ("$0.40"), or "<$0.01" when it is smaller than a
 * cent. Returns null for zero and for amounts of a unit or more: those use the normal whole-unit shapes.
 */
function formatSubUnitMoney(value: number, currency: string, code: boolean): string | null {
  const magnitude = Math.abs(value);
  if (magnitude === 0 || magnitude >= 1) return null;
  const sub = magnitude < 0.005;
  const text = currencyFormatterFor(code ? 'sub-unit-code' : 'sub-unit', currency, {
    minimumFractionDigits: 2, maximumFractionDigits: 2, ...(code ? { currencyDisplay: 'code' as const } : {}),
  }).format(sub ? 0.01 : magnitude);
  const sign = value < 0 ? '−' : '';
  return sub ? `${sign}<${text}` : `${sign}${text}`;
}

/**
 * A decimal string cut to two decimals, so `formatExactMoney` (which takes at most two) never rejects a
 * many-decimal forecast. Cutting, not rounding: the whole-unit rounding that follows reads only the first
 * decimal, so rounding here as well would round twice (1234.4999 must stay 1,234). Null when not a plain decimal.
 */
function truncateDecimalToCents(text: string): string | null {
  const match = /^(-?[0-9]+)(?:[.]([0-9]*))?$/.exec(text);
  if (!match) return null;
  const [, whole, fraction = ''] = match;
  return fraction.length <= 2 ? text : `${whole}.${fraction.slice(0, 2)}`;
}

/** "IDR 7.7B", "$56.5K", "$856", "$0.40". `code`: name the currency by ISO code ("USD 5.3K") for a non-home currency. */
export function formatTileMoney(amount: number | string | null, currency: string, opts: { code?: boolean } = {}): string | null {
  const value = typeof amount === 'string' ? Number(amount) : amount;
  if (value === null || !Number.isFinite(value) || !/^[A-Z]{3}$/.test(currency)) return null;
  const subUnit = formatSubUnitMoney(value, currency, opts.code === true);
  if (subUnit !== null) return subUnit;
  const display = opts.code ? { currencyDisplay: 'code' as const } : {};
  if (Math.abs(value) < 1_000) {
    return trueMinus(currencyFormatterFor(opts.code ? 'tile-small-code' : 'tile-small', currency, {
      minimumFractionDigits: 0, maximumFractionDigits: 0, ...display,
    }).format(value));
  }
  return trueMinus(currencyFormatterFor(opts.code ? 'tile-code' : 'tile', currency, {
    notation: 'compact', maximumSignificantDigits: 3, ...display,
  }).format(value));
}

/** Compact list-band money never shows fractional units; exact amounts belong in the figure's help text. */
export function formatBandMoney(amount: number | string | null, currency: string, opts: { code?: boolean } = {}): string | null {
  const value = amount === null ? null : Number(amount);
  if (value === null || !Number.isFinite(value)) return null;
  if (value !== 0 && Math.abs(value) < 1) {
    const unit = formatTileMoney(1, currency, opts);
    return unit === null ? null : `${value < 0 ? '−' : ''}<${unit}`;
  }
  return formatTileMoney(value, currency, opts);
}

/** "IDR 1,467,628,320": the full amount in whole units, with currency; under one unit, its exact value. */
export function formatTableMoney(amount: number | string | null, currency: string, opts: { code?: boolean } = {}): string | null {
  if (amount === null || !/^[A-Z]{3}$/.test(currency)) return null;
  const value = Number(amount);
  if (!Number.isFinite(value)) return null;
  const subUnit = formatSubUnitMoney(value, currency, opts.code === true);
  if (subUnit !== null) return subUnit;
  if (!opts.code) {
    // A number goes through a fixed 8-decimal string; an exact string keeps every digit it was given.
    const text = truncateDecimalToCents(typeof amount === 'number' ? amount.toFixed(8) : amount);
    return text === null ? null : formatExactMoney(text, currency, getNumberLocale(), { wholeUnits: true });
  }
  // ponytail: the ISO-code form goes through a Number (a second-line amount), exact strings use the branch above.
  return trueMinus(currencyFormatterFor('table-code', currency, {
    minimumFractionDigits: 0, maximumFractionDigits: 0, currencyDisplay: 'code',
  }).format(value));
}

/**
 * One figure per organisation currency plus second lines for the rest: `['IDR 7.7B', '+ USD 5.3K']`.
 * Same-currency entries add up; different currencies are never summed or joined into one "A · B" string.
 * `prefixOtherCurrencies: false` keeps a tile's foreign-currency lines from reading like an addition.
 * A known home amount is first; missing or non-finite amounts are reported as unknown.
 */
export function formatMoneyLines(
  totals: ReadonlyArray<{ currency: string; amount: number | null }>,
  homeCurrency: string,
  kind: 'tile' | 'table' | 'band',
  options: { prefixOtherCurrencies?: boolean } = {},
): { lines: string[]; unknown: boolean } {
  const byCurrency = new Map<string, number>();
  let unknown = totals.length === 0;
  for (const { currency, amount } of totals) {
    if (amount === null || !Number.isFinite(amount)) { unknown = true; continue; }
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + amount);
  }
  const ordered = [...byCurrency].sort(([a], [b]) => Number(b === homeCurrency) - Number(a === homeCurrency));
  const render = kind === 'tile' ? formatTileMoney : kind === 'band' ? formatBandMoney : formatTableMoney;
  const lines = ordered.flatMap(([currency, amount]) => {
    const isHome = currency === homeCurrency;
    const text = render(amount, currency, { code: !isHome });
    const prefix = options.prefixOtherCurrencies !== false && !isHome && amount >= 0;
    if (text === null) { unknown = true; return []; }
    return [prefix ? `+ ${text}` : text];
  });
  return { lines, unknown };
}

// ── Wall-clock <-> instant, for `<input type="datetime-local">` (#684, FR-PLC-006, AC-PLC-005) ──
//
// ⛔ Before #684 a meeting's edit form formatted its `occurred_at` with the PROCESS/BROWSER
// timezone (`toDatetimeLocalValue(new Date(iso))`) while the header displayed it in the resolved
// PROFILE timezone above — a user whose profile zone differs from their device's OS zone saw one
// wall time in the header and a different one in the edit field, and saving an "unedited" value
// silently shifted the meeting's instant. Both directions below default to the SAME
// `getActiveLocale().timezone` the instant formatters above read, so prefill, "now", and submit
// all agree; a caller may still pass an explicit zone (tests; a future non-active-locale use).
//
// No timezone-database dependency: `Intl.DateTimeFormat` already carries the IANA tz database.
// Instant -> wall time is a direct `formatToParts` read; wall time -> instant samples nearby
// offsets and validates the requested value by formatting each candidate back through the zone.

interface WallTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function readWallTimeParts(instant: Date, timeZone: string, withSeconds: boolean): WallTimeParts {
  const parts = dateFormatterFor(withSeconds ? 'wallTimeSec' : 'wallTime', 'en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' as const } : {}),
  }).formatToParts(instant);
  const map: Record<string, string> = {};
  for (const part of parts) if (part.type !== 'literal') map[part.type] = part.value;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: withSeconds ? Number(map.second) : 0,
  };
}

/** The UTC offset (ms) in effect for `instant` in `timeZone`; positive when the zone is ahead of UTC. */
function wallTimeOffsetMs(instant: Date, timeZone: string): number {
  const p = readWallTimeParts(instant, timeZone, true);
  const asUtc = wallPartsAsUtcMs(p);
  return asUtc - instant.getTime();
}

function wallPartsAsUtcMs(parts: WallTimeParts): number {
  const wall = new Date(0);
  wall.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  wall.setUTCHours(parts.hour, parts.minute, parts.second, 0);
  return wall.getTime();
}

/** Format an instant as the wall-clock value a `datetime-local` input shows, in `timeZone`. */
export function instantToZonedDatetimeLocal(instant: Date, timeZone = getActiveLocale().timezone): string {
  const p = readWallTimeParts(instant, timeZone, false);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

const DATETIME_LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function wallTimeFromParts(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): WallTimeParts | null {
  if (
    year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31 ||
    hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59
  ) return null;
  const requested = { year, month, day, hour, minute, second };
  const wall = new Date(0);
  wall.setUTCFullYear(year, month - 1, day);
  wall.setUTCHours(hour, minute, second, 0);
  const roundTrip = {
    year: wall.getUTCFullYear(),
    month: wall.getUTCMonth() + 1,
    day: wall.getUTCDate(),
    hour: wall.getUTCHours(),
    minute: wall.getUTCMinutes(),
    second: wall.getUTCSeconds(),
  };
  return Object.keys(requested).every((key) =>
    requested[key as keyof typeof requested] === roundTrip[key as keyof typeof roundTrip]
  ) ? requested : null;
}

function sameWallTime(left: WallTimeParts, right: WallTimeParts): boolean {
  return left.year === right.year && left.month === right.month && left.day === right.day &&
    left.hour === right.hour && left.minute === right.minute && left.second === right.second;
}

/**
 * Parse a `datetime-local` value as wall-clock time IN `timeZone`, returning the instant it names.
 * Invalid calendar fields and wall times skipped by a clock change return `null`. A repeated wall
 * time resolves to its earlier instant, making the ambiguity deterministic for meeting edits.
 */
export function zonedDatetimeLocalToInstant(value: string, timeZone = getActiveLocale().timezone): Date | null {
  const match = DATETIME_LOCAL_RE.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match;
  const requested = wallTimeFromParts(Number(y), Number(mo), Number(d), Number(h), Number(mi), Number(s ?? '0'));
  if (!requested) return null;
  const wallMs = wallPartsAsUtcMs(requested);
  try {
    // Sampling either side of the approximate instant captures both offsets at a repeated wall
    // time. Exact round-trip checks reject gaps; sorting chooses the earlier candidate in a fold.
    const offsets = new Set([
      wallTimeOffsetMs(new Date(wallMs - 36 * 60 * 60 * 1000), timeZone),
      wallTimeOffsetMs(new Date(wallMs), timeZone),
      wallTimeOffsetMs(new Date(wallMs + 36 * 60 * 60 * 1000), timeZone),
    ]);
    const candidates = [...offsets]
      .map((offset) => new Date(wallMs - offset))
      .filter((candidate) => sameWallTime(readWallTimeParts(candidate, timeZone, true), requested))
      .sort((left, right) => left.getTime() - right.getTime());
    return candidates[0] ?? null;
  } catch {
    return null;
  }
}

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** First real instant that belongs to `date` in `timeZone`; skipped midnights advance to the first valid minute. */
export function firstInstantOfZonedCalendarDay(
  date: string,
  timeZone = getActiveLocale().timezone,
): Date | null {
  const match = DATE_ONLY_RE.exec(date);
  if (!match) return null;
  const [, y, mo, d] = match;
  const dateParts = wallTimeFromParts(Number(y), Number(mo), Number(d), 0, 0, 0);
  if (!dateParts) return null;

  const dateAsUtc = new Date(wallPartsAsUtcMs(dateParts));
  for (let dateOffset = 0; dateOffset < 3; dateOffset += 1) {
    const current = new Date(dateAsUtc);
    current.setUTCDate(current.getUTCDate() + dateOffset);
    const token = `${String(current.getUTCFullYear()).padStart(4, '0')}-${String(current.getUTCMonth() + 1).padStart(2, '0')}-${String(current.getUTCDate()).padStart(2, '0')}`;
    // Most days return on the first attempt; quarter-hour probes bound the rare midnight gap,
    // then inspect the preceding minutes to keep the boundary exact to the datetime-local input.
    for (let minute = 0; minute < 24 * 60; minute += 15) {
      const value = `${token}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
      const candidate = zonedDatetimeLocalToInstant(value, timeZone);
      if (!candidate) continue;
      const firstMinute = Math.max(0, minute - 14);
      for (let earlier = firstMinute; earlier < minute; earlier += 1) {
        const earlierValue = `${token}T${String(Math.floor(earlier / 60)).padStart(2, '0')}:${String(earlier % 60).padStart(2, '0')}`;
        const earlierCandidate = zonedDatetimeLocalToInstant(earlierValue, timeZone);
        if (earlierCandidate) return earlierCandidate;
      }
      return candidate;
    }
  }
  return null;
}

/** Compact currency: "$1.5M" / "$200.0K" / "$500" — space-constrained surfaces (FR-L10N-022:
 *  no welded $, no hand-coded K/M tiers — Intl supplies the compact unit, so id-ID renders its
 *  own under the locale slice). Byte-identical to the old hand-tiered output for USD, incl. the
 *  C4 999_950→$1.0M roll and negative compaction (Intl places the sign: -$2.5M).
 *  AC-W2-9-01: compact on magnitude (Math.abs) — negatives compact too, and sub-1K values fall
 *  through to formatCurrency ("$500", not "$500.0"). */
export function formatCompactCurrency(value: number, currency: string): string {
  if (Math.abs(value) < 1_000) return formatCurrency(value, currency);
  return currencyFormatterFor('compact', currency, { notation: 'compact', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
}

/** OD-MONEY-FMT short KPI money: "$56K", "$56.5K", "IDR 160.9B" — one decimal only when non-zero,
 *  and the true minus (U+2212) that `formatExactMoney` uses, so a figure and its exact twin agree.
 *  `code` names the currency by ISO code ("USD 3.4M") for a figure outside the org currency. */
export function formatShortMoney(value: number, currency: string, opts: { code?: boolean } = {}): string {
  return currencyFormatterFor(opts.code ? 'short-code' : 'short', currency, {
    notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1,
    ...(opts.code ? { currencyDisplay: 'code' } : {}),
  }).format(value).replace('-', '\u2212');
}

/**
 * Compact number WITHOUT a currency (#1437: the currency is said once, in the block heading). A
 * tile whose label already names the currency renders "1.2B", not "IDR 1.2B" above a "· IDR"
 * label. Same shape as `formatShortMoney` (one decimal only when non-zero, true minus), just no
 * currency token — pairing it with an exact `title` that carries the code keeps the metadata honest.
 */
export function formatShortAmount(value: number): string {
  return numberFormatterFor('shortAmount', getNumberLocale(), undefined, {
    notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1,
  }).format(value).replace('-', '\u2212');
}

/** The currency's display glyph for input adornments (FR-L10N-020 — a hardcoded `$` prefix is
 *  the same weld formatCurrency had). Codes without a native symbol (IDR) honestly show the code. */
export function currencySymbol(currency: string): string {
  const parts = currencyFormatterFor('symbol', currency, {}).formatToParts(1);
  const literal = parts.find((p) => p.type === 'currency')?.value ?? currency;
  return literal.trim() || currency;
}

// ── #477 locale-drift sweep: named formatters for every display shape the app renders ──────
// Each export reproduces byte-identically what previously lived as a hardcoded/implicit-locale
// call at a call site. The locale seam (#468) will make these org/user-aware in ONE file.

// Money — cents-exact ERP amounts (numeric(14,2)): "$1,234.50" (FR-L10N-020: record currency).
export function formatCurrencyCents(value: number, currency: string): string {
  return currencyFormatterFor('cents', currency, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

// Money — whole-unit read-only display (#1437). Exact-cent reconciliation uses formatCurrencyCents.
// Money — fine-grained agent/provider costs (sub-$1): "$0.0123" (2–4 dp, record currency).
// Was duplicated verbatim in AdministrationUsage + AgentCostMetrics.
export function formatCurrencyFine(value: number, currency: string): string {
  return currencyFormatterFor('fine', currency, { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value);
}

// Plain grouped number (counts, tokens): "1,234,567". Replaces bare n.toLocaleString().
export function formatNumber(value: number): string {
  return numberFormatterFor('plain', getNumberLocale(), undefined, {}).format(value);
}

/** Plain viewer-grouped number rounded to an integer for display-only rupiah approximations. */
export function formatNumberWhole(value: number): string {
  return numberFormatterFor('whole', getNumberLocale(), undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

// Number with at most 2 fraction digits (credits balance): "1,234.57".
export function formatNumberMax2(value: number): string {
  return numberFormatterFor('max2', getNumberLocale(), undefined, {
    maximumFractionDigits: 2,
  }).format(value);
}

/**
 * A number with every meaningful fraction digit its shortest round-trip form carries, grouped in
 * the viewer's convention (credits balance: `737.123456` stays `737.123456`, not `737.12`).
 */
export function formatNumberExact(value: number): string {
  const fraction = /\.(\d+)$/.exec(String(value))?.[1].length ?? 0;
  return numberFormatterFor(`exact${fraction}`, getNumberLocale(), undefined, {
    maximumFractionDigits: Math.min(fraction, 20),
  }).format(value);
}

// ── Date display variants (all Date-in; construction stays at call sites) ──────────────────

/** "Jun 14" — short month + day. */
export function formatMonthDay(d: Date): string {
  return dateFormatterFor('monthDay', getDateLocale(), { month: 'short', day: 'numeric' }).format(d);
}

/** "Jun" — short month name (dashboard period labels). */
export function formatMonthShort(d: Date): string {
  return dateFormatterFor('monthShort', getDateLocale(), { month: 'short' }).format(d);
}

/** "Sun" — short weekday (timesheet grid columns). */
export function formatWeekday(d: Date): string {
  return dateFormatterFor('weekday', getDateLocale(), { weekday: 'short' }).format(d);
}

/** "Jun 14, 2026" — Date-input twin of formatDate(iso) (same parts, local zone; shares its formatter). */

/** "Jun 14, 2026, 03:45 PM" — last-sync style (hour '2-digit' is zero-padded). */
export function formatDateTime(d: Date): string {
  const timezone = getActiveLocale().timezone;
  return dateFormatterFor('dateTime', getDateLocale(), {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone,
  }).format(d);
}

/** "14 Jun 2026, 15:45" — screen-rule date and 24-hour time for a decision instant. */
export function formatDecisionDateTime(d: Date): string {
  const timezone = getActiveLocale().timezone;
  const locale = getActiveLocale().locale.split('-')[0] === 'en' ? 'en-GB' : getDateLocale();
  return dateFormatterFor('decisionDateTime', locale, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: timezone,
  }).format(d);
}

/** "03:45 PM" — time of day only, in the org's zone (a state banner's "as of"). */
export function formatClockTime(d: Date): string {
  return dateFormatterFor('clockTime', getDateLocale(), { hour: '2-digit', minute: '2-digit', timeZone: getActiveLocale().timezone }).format(d);
}

/** "June 2026" — long month + year (calendar header). */
export function formatMonthYear(d: Date): string {
  return dateFormatterFor('monthYear', getDateLocale(), {
    month: 'long',
    year: 'numeric',
  }).format(d);
}

/** "Sun, Jun 14" — calendar agenda day heading. */
export function formatWeekdayMonthDay(d: Date): string {
  return dateFormatterFor('weekdayMonthDay', getDateLocale(), {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(d);
}

/** "Sun 14" — a compact column heading (weekday and day of month). */
export function formatWeekdayDay(d: Date): string {
  return dateFormatterFor('weekdayDay', getDateLocale(), { weekday: 'short', day: 'numeric' }).format(d);
}

/**
 * "Monday, 6 Jan" / "Senin, 14 Des" — the phone timesheet's selected-day summary. The parts are
 * hand-joined so the shape (long weekday, day, short month) never flips with the locale's own
 * field order (en-US would otherwise print "Monday, Jan 6").
 */
export function formatWeekdayLongDayMonth(d: Date): string {
  const parts = dateFormatterFor('weekdayLongDayMonth', getDateLocale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  }).formatToParts(d);
  const find = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${find('weekday')}, ${find('day')} ${find('month')}`;
}

/**
 * "14 Jun" — milestone target chips.
 *
 * ⚑ DELIBERATELY still pinned to en-GB while every other formatter went locale-aware. The en-GB tag
 * here is not a locale choice, it is how this surface asks for DAY-BEFORE-MONTH: under en-US the
 * same options render "Jun 14" and the chip changes shape for English readers, which is a
 * regression, not localisation (pinned by `format.test.ts` — `formatDayMonth: en-GB "14 Jun"`).
 * Whether the chip should follow the viewer's locale is a design decision that has not been made;
 * it is not made by a locale sweep. Routed through the shared cache so there is still exactly one
 * construction site.
 */
const DAY_MONTH_SHAPE_LOCALE = 'en-GB';
export function formatDayMonth(d: Date): string {
  // English keeps its day-before-month shape; any other language writes the day and month in its own words ("17 Des").
  const locale = getDateLocale();
  return dateFormatterFor('dayMonth', locale.startsWith('en') ? DAY_MONTH_SHAPE_LOCALE : locale, {
    day: '2-digit',
    month: 'short',
  }).format(d);
}

/** UTC "Jun 26" — monthly chart axis ticks. */
export function formatUtcMonthYear(d: Date): string {
  // `timeZone: 'UTC'` is load-bearing and is NOT the resolved profile timezone: a UTC-derived
  // business date must not drift a day. Swap the LOCALE, keep the UTC pin.
  return dateFormatterFor('utcMonthYear', getDateLocale(), {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  }).format(d);
}

/** UTC "June" — full month name in the viewer's date locale (the fiscal-year start month picker, #2329). */
export function formatUtcMonthLong(d: Date): string {
  return dateFormatterFor('utcMonthLong', getDateLocale(), { month: 'long', timeZone: 'UTC' }).format(d);
}

/** UTC "Jun 2026" in the viewer's date locale: month + 4-digit year, so it never reads as a day. */
export function formatUtcMonthYearFull(d: Date): string {
  return dateFormatterFor('utcMonthYearFull', getDateLocale(), {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

/** UTC "15 Mar '25" — S-curve axis: en-GB day-month + quoted 2-digit year (AC-SC-AXIS-004/005).
 *  formatToParts + manual join so the apostrophe is explicit; stays Intl (not date-fns format)
 *  because date-fns is LOCAL-tz and would drift the day in behind-UTC zones. */
// ⚑ Pinned to en-GB for the same reason as formatDayMonth, and one more: the output is HAND-JOINED
// below with a literal space and apostrophe (:`15 Mar '25`). That punctuation is an en/GB
// typographic convention baked into this function — a locale swap does not translate it, it just
// yields a grammatically wrong string that still renders and fails nothing. AC-SC-AXIS-004/005 pin
// the shape. Localising the S-curve axis is its own change, with its own re-baselined snapshots.
export function formatUtcDayMonthYear(d: Date): string {
  const parts = dateFormatterFor('utcDayMonthYear', DAY_MONTH_SHAPE_LOCALE, {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  }).formatToParts(d);
  const find = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${find('day')} ${find('month')} '${find('year')}`;
}

/** Joins a short list with the UI language's conjunction — "15 and 16" / "15 dan 16" (#656: the
 *  activation dialog's supported-versions list). Keyed by locale like every formatter here. */
export function formatList(items: readonly string[]): string {
  const locale = getDateLocale();
  const key = `l|${locale}|conjunction`;
  let formatter = formatterCache.get(key) as Intl.ListFormat | undefined;
  if (!formatter) {
    formatter = new Intl.ListFormat(locale, { type: 'conjunction' });
    formatterCache.set(key, formatter);
  }
  return formatter.format(items);
}

/** Exact decimal STRING formatting (stock quantities and unit costs, #1512): the digits are never routed through a JS float. */
/** Currency style with up to 4 decimals (a stock unit cost); the string input keeps every digit exact. */
export function formatCurrencyDecimal4(value: string, currency: string, locale: string): string {
  return numberFormatterFor('cur-dec4', locale, currency, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(value as unknown as number);
}

export function formatDecimalString(value: string, locale: string, maxFractionDigits: number): string {
  return numberFormatterFor(`dec${maxFractionDigits}`, locale, undefined, { maximumFractionDigits: maxFractionDigits }).format(value as unknown as number);
}

/** "Sun" / "Min" — short weekday name of a date (calendar column headers). */
export function formatWeekdayShort(d: Date): string {
  return dateFormatterFor('weekdayShort', getDateLocale(), { weekday: 'short' }).format(d);
}

/** "812 B", "284 kB", "8.3 MB": decimal units, at most three significant digits, in the reader's number locale. */
export function formatFileSize(bytes: number | null | undefined, locale = getNumberLocale()): string {
  if (bytes == null) return '';
  if (bytes < 1000) return `${bytes} B`;
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const;
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) { value /= 1000; unit += 1; }
  return numberFormatterFor(`fileSize:${units[unit]}`, locale, undefined, {
    style: 'unit', unit: units[unit], unitDisplay: 'short', maximumSignificantDigits: 3,
  }).format(value);
}

/** The words for the time units a record carries ('hours', 'days'), per interface language. Other units are codes and stay as stored. */
const UNIT_WORDS: Record<string, Record<string, [one: string, other: string]>> = {
  en: { hours: ['hour', 'hours'], days: ['day', 'days'] },
  id: { hours: ['jam', 'jam'], days: ['hari', 'hari'] },
};

/** "9 hours" / "9 jam", "7.5 hours" / "7,5 jam", "12 m3": an exact quantity with its unit in the reader's language. */
export function formatQuantityUnit(quantity: number, unit: string | null | undefined): string {
  const amount = formatNumberExact(quantity);
  if (!unit) return amount;
  const words = (UNIT_WORDS[getActiveLocale().locale] ?? UNIT_WORDS.en)[unit.toLowerCase()];
  return `${amount} ${words ? (quantity === 1 ? words[0] : words[1]) : unit}`;
}

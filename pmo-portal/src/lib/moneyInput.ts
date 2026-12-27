import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { numberFormatterFor } from '@/src/lib/formatterCache';

// Money text parsing, moved unchanged from `format.ts` so the tax and import code does not load the whole formatter file.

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

export interface ParsedMoneyDraft {
  value: number;
  normalized: string;
}

export function parseMoneyDraft(raw: string, locale: string): ParsedMoneyDraft | null {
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
 * Whether a normalized decimal can be represented at the requested fractional scale without
 * rounding. Trailing zeros do not consume scale (`1.2300` fits scale 2), and exponent notation is
 * interpreted exactly from its decimal digits (`1e-2` fits, `1e-3` does not).
 */
export function fitsMoneyScale(normalized: string, scale: number): boolean {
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
 * The import convention: dot decimal with optional correctly placed ASCII comma grouping. It is
 * the `en-US` grammar by definition, pinned here so a viewer's display preference can never change
 * how a spreadsheet/CSV cell is read.
 */
const NEUTRAL_NUMBER_LOCALE = 'en-US';

function parseNeutralMoneyDraft(raw: string): ParsedMoneyDraft | null {
  return parseMoneyDraft(raw, NEUTRAL_NUMBER_LOCALE);
}

/**
 * What an import cell holds that the neutral reading would have to guess at, or that a person never means by a number:
 *   `comma`   "2,500": one comma and three digits. It is 2500 with a grouping comma and 2.5 with a decimal comma.
 *   `zero`    "0,250": a comma after a leading zero. It cannot be grouping, so the writer meant a decimal comma, and
 *             grouping would save it as 250.
 *   `machine` "0x10", "0b11", "0o7": a code, not an amount.
 * `null` = the cell has one reading. The wizard turns a problem into a sentence on the row.
 */
export type NeutralNumberProblem = 'comma' | 'zero' | 'machine';

export function neutralNumberProblem(raw: string): NeutralNumberProblem | null {
  const text = raw.trim();
  if (/^0[xXbBoO]/.test(text)) return 'machine';
  if (/^[-+]?0,\d/.test(text)) return 'zero';
  if (/^[-+]?[1-9]\d{0,2},\d{3}$/.test(text)) return 'comma';
  return null;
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
  if (neutralNumberProblem(raw)) return null;
  const parsed = parseNeutralMoneyDraft(raw);
  if (!parsed) return null;
  if (fitsMoneyScale(parsed.normalized, scale)) return parsed.value;
  return snapImportFloatNoise(parsed.value, scale);
}

import { describe, it, expect, vi, afterEach } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import {
  PLATFORM_CURRENCY, completionPct, currencySymbol, formatCompactCurrency, formatCurrency, parseMoneyInput, pct, formatDate, formatDayRange, formatDayRangeShort,
  formatDayRangeCompact,
  formatCurrencyCents, formatCurrencyFine, formatNumber, formatNumberMax2, formatPercent,
  formatDateTime, formatDayMonth, formatExactMoney, formatMonthDay,
  formatMonthYear, formatUtcDayMonthYear, formatUtcMonthYear, formatUtcMonthYearFull, formatWeekday, formatWeekdayMonthDay,
} from './format';
import { formatRelativeTime } from '@/src/lib/relativeTime';

afterEach(() => resetActiveLocale());

describe('formatExactMoney', () => {
  it('formats exact decimal strings without converting large values through Number', () => {
    expect(formatExactMoney('9007199254740993.99', 'USD', 'en-US')).toBe('$9,007,199,254,740,993.99');
  });

  it('returns null for malformed money, currency, or locale input', () => {
    expect(formatExactMoney('1.001', 'USD', 'en-US')).toBeNull();
    expect(formatExactMoney('1.00', 'usd', 'en-US')).toBeNull();
    expect(formatExactMoney('1.00', 'USD', 'not_a_locale')).toBeNull();
  });

  it('AC-MONEY-DISPLAY: rounds exact decimals to whole units without converting through Number', () => {
    expect(formatExactMoney('1467628320.47', 'IDR', 'en-US', { wholeUnits: true })).toBe('IDR 1,467,628,320');
    expect(formatExactMoney('9007199254740993.99', 'USD', 'en-US', { wholeUnits: true })).toBe('$9,007,199,254,740,994');
    expect(formatExactMoney('-1.50', 'USD', 'en-US', { wholeUnits: true })).toBe('−$2');
    expect(formatExactMoney('1.49', 'USD', 'en-US', { wholeUnits: true })).toBe('$1');
  });

  it('keeps ISO currency codes, locale and symbol formatter caches separate for exact amounts', () => {
    expect(formatExactMoney('1.50', 'USD', 'en-US', { wholeUnits: true, currencyDisplay: 'code' })).toBe('USD 2');
    expect(formatExactMoney('1.50', 'USD', 'en-US', { wholeUnits: true })).toBe('$2');
    expect(formatExactMoney('0.50', 'USD', 'id-ID', { currencyDisplay: 'code' })).toBe('USD 0,50');
    expect(formatExactMoney('0.50', 'USD', 'id-ID')).toBe('US$0,50');
    expect(formatExactMoney('9007199254740993.49', 'USD', 'en-US', { wholeUnits: true, currencyDisplay: 'code' })).toBe('USD 9,007,199,254,740,993');
  });

  it('omits a repeated currency when the containing block already names it', () => {
    expect(formatExactMoney('1467628320.47', 'IDR', 'en-US', { wholeUnits: true, omitCurrency: true })).toBe('1,467,628,320');
  });
});

describe('formatCurrency', () => {
  it('formats USD with no fraction digits (AC-410)', () => {
    expect(formatCurrency(5000000, 'USD')).toBe('$5,000,000');
  });
  it('rounds to whole dollars', () => {
    expect(formatCurrency(1234.56, 'USD')).toBe('$1,235');
  });
  it('opts transaction displays into native currency minor units', () => {
    expect(formatCurrency(12.5, 'USD', { precision: 'minor' })).toBe('$12.50');
    expect(formatCurrency(1234567.4, 'IDR', { precision: 'minor' })).toMatch(/1,234,567/);
    expect(formatCurrency(1234567.4, 'IDR', { precision: 'minor' })).toBe(formatCurrency(1234567.4, 'IDR'));
  });
});

describe('formatCompactCurrency — cross-runtime fraction contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('passes minimumFractionDigits: 1 to Intl while retaining one decimal in output', () => {
    const NativeNumberFormat = Intl.NumberFormat;
    let compactOptions: Intl.NumberFormatOptions | undefined;

    const numberFormatSpy = vi.spyOn(Intl, 'NumberFormat').mockImplementation(function (locales, options) {
      if (options?.notation === 'compact') compactOptions = options;
      return new NativeNumberFormat(locales, options);
    });

    const formatted = formatCompactCurrency(2_000_000, 'USD');
    expect(compactOptions?.minimumFractionDigits).toBe(1);
    expect(formatted).toBe('$2.0M');
    expect(numberFormatSpy).toHaveBeenCalledWith(
      'en-US',
      expect.objectContaining({
        style: 'currency',
        currency: 'USD',
        notation: 'compact',
        maximumFractionDigits: 1,
        minimumFractionDigits: 1,
      }),
    );
  });
});

describe('parseMoneyInput — the single parse for validation AND persistence (Wave 3 input integrity)', () => {
  it('parses plain + comma-formatted numbers', () => {
    expect(parseMoneyInput('1500')).toBe(1500);
    expect(parseMoneyInput('4,820,000')).toBe(4820000);
    expect(parseMoneyInput(' 5 ')).toBe(5);
    expect(parseMoneyInput('0')).toBe(0);
    expect(parseMoneyInput('.5')).toBe(0.5);
    expect(parseMoneyInput('5.')).toBe(5);
    expect(parseMoneyInput('-5')).toBe(-5); // sign rule is the caller's, not the parser's
  });
  it('returns null for blank (caller decides if blank is allowed)', () => {
    expect(parseMoneyInput('')).toBeNull();
    expect(parseMoneyInput('   ')).toBeNull();
  });
  it('returns null for non-numeric text — does NOT silently coerce like parseFloat', () => {
    expect(parseMoneyInput('abc')).toBeNull();
    expect(parseMoneyInput('12x')).toBeNull(); // parseFloat would yield 12
    expect(parseMoneyInput('1.2.3')).toBeNull(); // parseFloat would yield 1.2
    expect(parseMoneyInput('0x10')).toBe(16); // Number() reads hex consistently (validate==persist)
  });
  it('parses scientific notation the SAME for validate + persist (the divergence bug: strip-regex made "1e5"→15)', () => {
    expect(parseMoneyInput('1e5')).toBe(100000);
  });
});

describe('pct — nullable % formatter (added for delivery-milestones feature)', () => {
  it('null renders an em-dash', () => {
    expect(pct(null)).toBe('—');
  });
  it('rounds and appends % sign', () => {
    expect(pct(75)).toBe('75%');
    expect(pct(67.7)).toBe('68%');
    expect(pct(0)).toBe('0%');
    expect(pct(100)).toBe('100%');
  });
});

describe('formatPercent — viewer-number-locale percentage display', () => {
  it('uses the active number locale for decimal percentages and keeps null honest', () => {
    setActiveLocale({ locale: 'en', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    expect(formatPercent(0.256)).toBe('25,6%');
    expect(formatPercent(0.25)).toBe('25%');
    expect(formatPercent(0.5525, 2)).toBe('55,25%');
    expect(formatPercent(null)).toBe('—');

    setActiveLocale({ locale: 'id', numberLocale: 'en-US', timezone: 'Asia/Jakarta' });
    expect(formatPercent(0.256)).toBe('25.6%');
  });
});

describe('formatDate — canonical human date formatter (CW-7 coherence: no raw ISO leaks)', () => {
  it('null / undefined / blank render an em-dash, never a raw value', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate(undefined)).toBe('—');
    expect(formatDate('')).toBe('—');
  });
  it('formats a date-only ISO string (YYYY-MM-DD) without timezone drift', () => {
    // Parsed at local midnight so the calendar day is preserved regardless of TZ.
    expect(formatDate('2026-06-14')).toBe('Jun 14, 2026');
  });
  it('formats a full ISO timestamp to the same human date', () => {
    expect(formatDate('2026-06-14T09:30:00.000Z')).toBe('Jun 14, 2026');
  });
  it('returns the em-dash for an unparseable string rather than "Invalid Date" or raw ISO', () => {
    expect(formatDate('not-a-date')).toBe('—');
  });
});

describe('formatDayRange — years are shown on both endpoints when needed', () => {
  it('keeps a compact range in the current year and shows both years otherwise', () => {
    const now = new Date('2026-11-11T12:00:00Z');
    expect(formatDayRange('2026-09-01', '2026-10-30', now)).toBe('1 Sep – 30 Oct');
    expect(formatDayRange('2025-09-01', '2026-06-30', now)).toBe('1 Sep 2025 – 30 Jun 2026');
    expect(formatDayRange('2025-09-01', '2025-10-30', now)).toBe('1 Sep 2025 – 30 Oct 2025');
  });
});

describe('formatDayRangeShort — a timeline column range fits one line', () => {
  it('names a shared year once, at the end; none in the current year; both when they differ', () => {
    const now = new Date('2026-11-11T12:00:00Z');
    expect(formatDayRangeShort('2026-09-01', '2026-10-30', now)).toBe('1 Sep – 30 Oct');
    expect(formatDayRangeShort('2027-01-04', '2027-02-15', now)).toBe('4 Jan – 15 Feb 2027');
    expect(formatDayRangeShort('2026-12-15', '2027-01-04', now)).toBe('15 Dec 2026 – 4 Jan 2027');
  });
});

describe('formatRelativeTime — human relative timestamps for the notifications inbox (FR-AAN-035)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('formats a moment seconds ago', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-03T12:00:05.000Z'));
    expect(formatRelativeTime('2026-07-03T12:00:00.000Z')).toBe('less than a minute ago');
  });

  it('formats minutes/hours/days ago', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-03T12:30:00.000Z'));
    expect(formatRelativeTime('2026-07-03T12:00:00.000Z')).toBe('30 minutes ago');
    vi.setSystemTime(new Date('2026-07-04T12:00:00.000Z'));
    expect(formatRelativeTime('2026-07-03T12:00:00.000Z')).toBe('1 day ago');
  });

  it('null / undefined / unparseable input renders an em-dash, never "Invalid Date"', () => {
    expect(formatRelativeTime(null)).toBe('—');
    expect(formatRelativeTime(undefined)).toBe('—');
    expect(formatRelativeTime('not-a-date')).toBe('—');
  });
});

// ── #477 locale-drift sweep: byte-identical named variants for every swept call-site shape ──

describe('formatCurrencyCents — ERP money, always 2 dp (#477)', () => {
  it('pads to cents and groups: $1,234.50', () => {
    expect(formatCurrencyCents(1234.5, 'USD')).toBe('$1,234.50');
    expect(formatCurrencyCents(0, 'USD')).toBe('$0.00');
    expect(formatCurrencyCents(2500, 'USD')).toBe('$2,500.00');
  });
  it('byte-identical to the swept welded-$ min-2dp form on numeric(14,2) data', () => {
    expect(`$${(1234.5).toLocaleString('en-US', { minimumFractionDigits: 2 })}`).toBe(
      formatCurrencyCents(1234.5, 'USD'),
    );
  });
});

describe('formatCurrency — whole-unit display (#1437)', () => {
  it('rounds all read-only money to whole currency units', () => {
    expect(formatCurrency(1234, 'USD')).toBe('$1,234');
    expect(formatCurrency(1234.5, 'USD')).toBe('$1,235');
    expect(formatCurrency(1234.56, 'USD')).toBe('$1,235');
    expect(formatCurrency(1234567.89, 'USD')).toBe('$1,234,568');
  });
});

describe('#477 review — money formatters agree on where a negative sign goes', () => {
  // Regression for the review finding: the whole-unit money display once welded a `$` and rendered
  // "$-1,234.5", while its siblings used Intl currency style and rendered "-$1,234.50". Two money
  // values on one screen (RevenueByProject KPI tiles vs its table cells) disagreed. Negative money
  // is reachable — open AR goes negative on an overpayment/credit.
  it('all three put the minus BEFORE the symbol', () => {
    expect(formatCurrency(-1234.5, 'USD')).toBe('-$1,235');
    expect(formatCurrencyCents(-1234.5, 'USD')).toBe('-$1,234.50');
    expect(formatCurrencyFine(-0.0123, 'USD')).toBe('-$0.0123');
  });
});

describe('formatCurrencyFine — sub-$1 agent/provider costs (#477)', () => {
  it('keeps 2–4 fraction digits: $0.50 / $0.0123 / $12.3456', () => {
    expect(formatCurrencyFine(0.5, 'USD')).toBe('$0.50');
    expect(formatCurrencyFine(0.0123, 'USD')).toBe('$0.0123');
    expect(formatCurrencyFine(12.3456, 'USD')).toBe('$12.3456');
  });
});

describe('formatNumber — plain grouped counts (#477)', () => {
  it('groups thousands like bare toLocaleString in en-US', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(formatNumber(42)).toBe('42');
  });
});

describe('formatNumberMax2 — credits balance (#477)', () => {
  it('shows at most 2 fraction digits: 1,234 / 1,234.5 / 1,234.57', () => {
    expect(formatNumberMax2(1234)).toBe('1,234');
    expect(formatNumberMax2(1234.5)).toBe('1,234.5');
    expect(formatNumberMax2(1234.567)).toBe('1,234.57');
  });
});

describe('#477 date variants — all deterministic, TZ-stable (local or UTC-pinned construction)', () => {
  it('formatMonthDay: "Jun 14" / "Jul 4" (no padding)', () => {
    expect(formatMonthDay(new Date(2026, 5, 14))).toBe('Jun 14');
    expect(formatMonthDay(new Date(2026, 6, 4))).toBe('Jul 4');
  });
  it('formatWeekday: "Sun" (2026-06-14 is a Sunday)', () => {
    expect(formatWeekday(new Date(2026, 5, 14))).toBe('Sun');
  });
  it('formatDateTime follows the explicitly selected timezone (hour is 2-digit)', () => {
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
    expect(formatDateTime(new Date('2026-06-14T15:45:00.000Z'))).toBe('Jun 14, 2026, 03:45 PM');
    expect(formatDateTime(new Date('2026-06-14T00:00:00.000Z'))).toBe('Jun 14, 2026, 12:00 AM');
  });
  it('formatMonthYear: "June 2026"', () => {
    expect(formatMonthYear(new Date(2026, 5, 1))).toBe('June 2026');
  });
  it('formatWeekdayMonthDay: "Sun, Jun 14"', () => {
    expect(formatWeekdayMonthDay(new Date(2026, 5, 14))).toBe('Sun, Jun 14');
  });
  it('formatDayMonth: en-GB "14 Jun"', () => {
    expect(formatDayMonth(new Date(2026, 5, 14))).toBe('14 Jun');
  });
  it('formatDayMonth: an Indonesian reader gets the day and month in Indonesian ("17 Des", "15 Agu")', () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    expect(formatDayMonth(new Date(2026, 11, 17))).toBe('17 Des');
    expect(formatDayMonth(new Date(2026, 7, 15))).toBe('15 Agu');
  });
  it('formatUtcMonthYear: "Jun 26"', () => {
    expect(formatUtcMonthYear(new Date(Date.UTC(2026, 5, 14)))).toBe('Jun 26');
  });
  it('formatUtcMonthYearFull: month + 4-digit year in the active date locale (en, id)', () => {
    const d = new Date(Date.UTC(2026, 5, 14));
    expect(formatUtcMonthYearFull(d)).toBe('Jun 2026');
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    expect(formatUtcMonthYearFull(d)).toBe('Jun 2026');
    expect(formatUtcMonthYearFull(new Date(Date.UTC(2026, 7, 1)))).toBe('Agu 2026');
    resetActiveLocale();
  });
  it("formatUtcDayMonthYear: \"15 Mar '25\" / \"31 Dec '26\" (quoted 2-digit year, UTC-stable)", () => {
    expect(formatUtcDayMonthYear(new Date(Date.UTC(2025, 2, 15)))).toBe("15 Mar '25");
    expect(formatUtcDayMonthYear(new Date(Date.UTC(2026, 11, 31)))).toBe("31 Dec '26");
  });
});

// ── FR-L10N-020..023: currency-aware money formatters (currency seam consumer) ────────────

describe('FR-L10N-020..023: currency-aware money formatters', () => {
  it('AC-L10N-020: formatCurrency keys the symbol off the record currency — IDR renders "IDR\u00A01,234"', () => {
    // Intl en-US separates a code-symbol currency from the amount with U+00A0 (NBSP), not a plain space.
    expect(formatCurrency(1234, 'IDR')).toBe('IDR\u00A01,234');
  });
  it('AC-L10N-020: USD output is byte-identical to the pre-seam renderer', () => {
    expect(formatCurrency(5000000, 'USD')).toBe('$5,000,000');
    expect(formatCurrency(1234.56, 'USD')).toBe('$1,235');
  });
  it('AC-L10N-020: formatCurrencyCents/Fine take the record currency', () => {
    expect(formatCurrencyCents(1234.5, 'EUR')).toBe('€1,234.50');
    expect(formatCurrencyFine(0.0123, 'IDR')).toBe('IDR\u00A00.0123');
  });
  it('AC-L10N-022: formatCompactCurrency has no welded $ or K/M — currency + Intl compact unit', () => {
    expect(formatCompactCurrency(2500000, 'IDR')).toBe('IDR\u00A02.5M'); // en-US locale ⇒ "M" tier; the $ is gone and the symbol follows the record
    expect(formatCompactCurrency(4100000000, 'IDR')).toBe('IDR\u00A04.1B');
    expect(formatCompactCurrency(4100000000, 'USD')).toBe('$4.1B');
    expect(formatCompactCurrency(1500, 'EUR')).toBe('€1.5K');
  });
  it('AC-L10N-021 (format layer): PLATFORM_CURRENCY is exported and is USD', () => {
    expect(PLATFORM_CURRENCY).toBe('USD');
  });
  it("FR-L10N-020 (input adornment): currencySymbol returns the currency's display glyph", () => {
    expect(currencySymbol('USD')).toBe('$');
    expect(currencySymbol('EUR')).toBe('€');
    expect(currencySymbol('IDR')).toBe('IDR'); // no native symbol — the code is the honest glyph
  });
});

describe('completionPct', () => {
  it('never rounds unfinished work up to 100', () => {
    expect(completionPct(99.6)).toBe(99);
    expect(completionPct(42.4)).toBe(42);
    expect(completionPct(100)).toBe(100);
    expect(completionPct(0)).toBe(0);
  });
});

describe('formatDayRangeCompact (#1574)', () => {
  const now = new Date('2027-05-01T00:00:00Z');
  it('names a month once, one day once, and falls back to the short range over two months', () => {
    expect(formatDayRangeCompact('2027-03-08', '2027-03-19', now)).toBe('8 – 19 Mar');
    expect(formatDayRangeCompact('2027-03-08', '2027-03-08', now)).toBe('8 Mar');
    expect(formatDayRangeCompact('2027-03-22', '2027-04-02', now)).toBe('22 Mar – 2 Apr');
    expect(formatDayRangeCompact('2026-03-08', '2026-03-19', now)).toBe('8 – 19 Mar 2026');
  });
});

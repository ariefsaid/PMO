import { formatExactCents, mulRound } from './exactDecimal';

/**
 * Daily site report revenue (#1522, FR-DSR-010). Exact decimal arithmetic on bigints, never floats
 * (NFR-DSR-003). Mirrors the database's `dsr_line_amount` (1005): each line is quantity x rate, rounded
 * half-up to cents ONCE per line; the report total is the sum of the rounded lines. A line with no rate
 * shows no amount, counts as unrated and adds nothing.
 */
export type DecimalInput = number | string;

export interface DsrRevenueLineInput {
  quantity: DecimalInput;
  /** The rate in force (live for a draft, frozen once validated); null = "no rate". */
  rate: DecimalInput | null;
}

export interface DsrRevenueLine {
  amountCents: bigint | null;
  amount: string | null;
  unrated: boolean;
}

export interface DsrRevenue {
  lines: DsrRevenueLine[];
  totalCents: bigint;
  total: string;
  unratedCount: number;
}

/** Text for the decimal module: outer blanks ignored, any signed value refused (as blank). */
function unsignedText(value: DecimalInput): string {
  const text = typeof value === 'number' ? String(value) : value.trim();
  return text.startsWith('-') ? '' : text;
}

/** quantity x rate in cents, rounded half-up (both inputs are non-negative); null when either is not a plain decimal. */
export function dsrLineAmountCents(quantity: DecimalInput, rate: DecimalInput): bigint | null {
  return mulRound(unsignedText(quantity), unsignedText(rate), 2);
}

export function dsrReportRevenue(lines: DsrRevenueLineInput[]): DsrRevenue {
  let totalCents = 0n;
  let unratedCount = 0;
  const out = lines.map((line): DsrRevenueLine => {
    const cents = line.rate === null ? null : dsrLineAmountCents(line.quantity, line.rate);
    if (cents === null) {
      unratedCount += 1;
      return { amountCents: null, amount: null, unrated: true };
    }
    totalCents += cents;
    return { amountCents: cents, amount: formatExactCents(cents), unrated: false };
  });
  return { lines: out, totalCents, total: formatExactCents(totalCents), unratedCount };
}

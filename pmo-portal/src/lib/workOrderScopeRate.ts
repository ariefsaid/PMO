import { formatDecimal, mulRound, parseDecimal } from './exactDecimal';

/**
 * #3191: the unit rate that applies to one work order line, and the line value (allocated quantity x rate).
 * The line's rate for the work order's area comes first, else the line's contract rate; a rate that is not above zero is no rate
 * (the same test the daily report applies when it prices progress). Exact decimals, the value rounded once to cents.
 */
export type LineRate = { kind: 'area' | 'contract'; rate: string; value: string } | { kind: 'none' };

const positive = (rate: string | number | null | undefined): string | null => {
  if (rate == null) return null;
  const text = String(rate);
  const units = parseDecimal(text, 8);
  return units !== null && units > 0n ? formatDecimal(units, 8, { trim: true }) : null;
};

export function pickLineRate(input: { contractRate: string | number | null | undefined; areaRate?: string | null; quantity: string | number }): LineRate {
  const area = positive(input.areaRate);
  const contract = positive(input.contractRate);
  const rate = area ?? contract;
  if (rate === null) return { kind: 'none' };
  const cents = mulRound(rate, String(input.quantity), 2);
  return cents === null ? { kind: 'none' } : { kind: area !== null ? 'area' : 'contract', rate, value: formatDecimal(cents, 2) };
}

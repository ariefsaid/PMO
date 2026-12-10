/**
 * stockReturn.ts (#3105) — how a return from the work order's material balance cites the issue lines it gives back.
 * A balance row is one item at one location; the return document cites whole issue lines, so one typed quantity may
 * span the oldest issue lines of that item at that location. The database enforces the cap (issued less returned,
 * per cited line); this module only decides which lines to cite, in the same order. Quantities stay decimal strings.
 */
import { isPositiveDecimal, normalizeDecimal } from '@/src/lib/stockFormat';

export interface ReturnableSource {
  sourceLineId: string;
  itemId: string;
  warehouseId: string;
  /** What one posted issue line can still give back: issued less the returned quantity cited on it. */
  remainingQty: string;
}
export interface ReturnPick { itemId: string; warehouseId: string; quantity: string }
export interface ReturnLine { itemId: string; sourceLineId: string; quantity: string }
export interface ReturnAllocationShort { itemId: string; warehouseId: string; quantity: string; available: string }
export type ReturnAllocation = { lines: ReturnLine[] } | { short: ReturnAllocationShort };

/** A quantity as its thousandths, exact (NFR-STK-007): the client never holds stock quantities as floats. */
const units = (value: string): bigint => {
  const text = normalizeDecimal(value);
  const negative = text.startsWith('-');
  const [whole = '0', fraction = ''] = text.replace('-', '').split('.');
  const scaled = BigInt(`${whole || '0'}${fraction.padEnd(3, '0').slice(0, 3)}`);
  return negative ? -scaled : scaled;
};
const quantity = (scaled: bigint): string => {
  const negative = scaled < 0n;
  const digits = (negative ? -scaled : scaled).toString().padStart(4, '0');
  const fraction = digits.slice(-3).replace(/0+$/, '');
  return `${negative ? '-' : ''}${digits.slice(0, -3)}${fraction ? `.${fraction}` : ''}`;
};

/** What one balance row can still return: the remaining issue lines of that item at that location, capped by the row. */
export function returnableQuantity(itemId: string, warehouseId: string, sources: readonly ReturnableSource[], issuedQty?: string): string {
  const fromSources = sources
    .filter((s) => s.itemId === itemId && s.warehouseId === warehouseId)
    .reduce((total, s) => total + units(s.remainingQty), 0n);
  if (issuedQty === undefined) return quantity(fromSources);
  const issued = units(normalizeDecimal(issuedQty));
  return quantity(fromSources < issued ? fromSources : issued);
}

/** Whether a typed quantity asks for more than a row can give back (exact, at the 3-decimal storage scale). */
export const exceedsQuantity = (asked: string, available: string): boolean => units(asked) > units(available);

/**
 * Cites the issue lines of each pick, oldest first, splitting a quantity when one line cannot cover it.
 * A pick above what its lines can give back comes back as `short` and cites nothing.
 */
export function allocateReturnLines(sources: readonly ReturnableSource[], picks: readonly ReturnPick[]): ReturnAllocation {
  const pool = sources.map((s) => ({ ...s, left: units(s.remainingQty) }));
  const lines: ReturnLine[] = [];
  for (const pick of picks) {
    const requested = normalizeDecimal(pick.quantity);
    const candidates = pool.filter((s) => s.itemId === pick.itemId && s.warehouseId === pick.warehouseId);
    if (!isPositiveDecimal(requested)) return { short: { itemId: pick.itemId, warehouseId: pick.warehouseId, quantity: requested, available: '0' } };
    const available = candidates.reduce((total, s) => total + s.left, 0n);
    let left = units(requested);
    if (left > available) return { short: { itemId: pick.itemId, warehouseId: pick.warehouseId, quantity: requested, available: quantity(available) } };
    for (const candidate of candidates) {
      if (left <= 0n || candidate.left <= 0n) continue;
      const take = left < candidate.left ? left : candidate.left;
      lines.push({ itemId: pick.itemId, sourceLineId: candidate.sourceLineId, quantity: quantity(take) });
      candidate.left -= take;
      left -= take;
    }
  }
  return { lines };
}

/** What the checker sees before the invoice exists. The database decides the match again when it makes the invoice (`bill_match_evaluate`). */
export interface OrderedLine {
  id: string; name: string; ordered: number; orderRate: number;
  /** Null for an item that the request was not read with. */
  received: number | null;
  billedBefore: number;
}
export type MatchDifference = 'over_received' | 'over_ordered' | 'price_variance';
export type LineResult = { state: 'empty' } | { state: 'match' } | { state: 'unknown' } | { state: 'differs'; reason: MatchDifference };
export interface MatchCheck {
  lines: Record<string, LineResult>;
  differing: number; filled: number;
  /** The lines do not add up to the amount before tax. */
  amountDiffers: boolean;
  held: boolean;
}

/** Above `limit` raised by the tolerance. The small margin absorbs the error of binary fractions: quantities carry three decimals. */
const above = (value: number, limit: number, pct: number): boolean => value - limit * (1 + pct / 100) > 1e-7;
const cents = (value: number): number => Math.round(value * 100);

function lineResult(item: OrderedLine, entry: { quantity: number; rate: number } | undefined, tolerance: { quantityPct: number; amountPct: number }): LineResult {
  if (!entry) return { state: 'empty' };
  const billed = item.billedBefore + entry.quantity;
  if (item.received !== null && above(billed, item.received, tolerance.quantityPct)) return { state: 'differs', reason: 'over_received' };
  if (above(billed, item.ordered, tolerance.quantityPct)) return { state: 'differs', reason: 'over_ordered' };
  if (above(entry.rate, item.orderRate, tolerance.amountPct)) return { state: 'differs', reason: 'price_variance' };
  return { state: item.received === null ? 'unknown' : 'match' };
}

export function checkMatch({ items, entries, net, tolerance }: {
  items: readonly OrderedLine[]; entries: Record<string, { quantity: number; rate: number }>; net: number; tolerance: { quantityPct: number; amountPct: number };
}): MatchCheck {
  const lines = Object.fromEntries(items.map((item) => [item.id, lineResult(item, entries[item.id], tolerance)]));
  const results = Object.values(lines);
  const filled = results.filter((line) => line.state !== 'empty').length;
  const differing = results.filter((line) => line.state === 'differs').length;
  const total = items.reduce((sum, item) => sum + (entries[item.id] ? cents(entries[item.id].quantity * entries[item.id].rate) : 0), 0);
  const amountDiffers = filled > 0 && Math.abs(cents(net) - total) > Math.round(total * tolerance.amountPct / 100);
  return { lines, differing, filled, amountDiffers, held: filled === 0 || differing > 0 || amountDiffers };
}

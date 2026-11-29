import { isPositiveDecimal } from '@/src/lib/stockFormat';
import type { FreeReservedRow } from '@/src/lib/repositories/stockReservations';

/**
 * The stock screen's figures for every item-and-location pair it lists. The server sends only the pairs that hold a reservation (the
 * rest would be thousands of rows saying "all free"); a stocked pair nobody reserved is free = on hand, reserved 0, nobody holding it.
 * A pair with nothing on hand and no reservation has no figures, exactly as before. Quantities stay the server's decimal strings.
 */
export function withUnreservedFigures(
  held: readonly FreeReservedRow[],
  onHand: readonly { itemId: string; warehouseId: string; qtyOnHand: string }[],
): Map<string, FreeReservedRow> {
  const figures = new Map(held.map((f) => [`${f.itemId}:${f.warehouseId}`, f]));
  for (const r of onHand) {
    const key = `${r.itemId}:${r.warehouseId}`;
    if (figures.has(key) || !isPositiveDecimal(r.qtyOnHand)) continue;
    figures.set(key, { itemId: r.itemId, warehouseId: r.warehouseId, qtyOnHand: r.qtyOnHand, reservedQty: '0', freeQty: r.qtyOnHand, shortBy: '0', reservations: [] });
  }
  return figures;
}

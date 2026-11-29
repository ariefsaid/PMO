import { describe, it, expect } from 'vitest';
import { withUnreservedFigures } from './reservedFigures';
import type { FreeReservedRow } from '@/src/lib/repositories/stockReservations';

const held: FreeReservedRow = { itemId: 'i1', warehouseId: 'w1', qtyOnHand: '70', reservedQty: '20', freeQty: '50', shortBy: '0', reservations: [{ reservationId: 'r', workOrderId: 'wo', workOrderNumber: null, workOrderTitle: 'Slab', remainingQty: '20', expiresOn: null }] };
const onHand = (itemId: string, warehouseId: string, qtyOnHand: string) => ({ itemId, warehouseId, qtyOnHand });

describe('AC-RSV-017 withUnreservedFigures: every stocked pair reads as the server read it before', () => {
  it('keeps a reserved pair exactly as the server sent it', () => {
    expect(withUnreservedFigures([held], [onHand('i1', 'w1', '70')]).get('i1:w1')).toBe(held);
  });

  it('an unreserved pair that holds stock is all free: free = on hand, nothing reserved, nothing short, no holders', () => {
    expect(withUnreservedFigures([held], [onHand('i2', 'w1', '12.5')]).get('i2:w1')).toEqual({ itemId: 'i2', warehouseId: 'w1', qtyOnHand: '12.5', reservedQty: '0', freeQty: '12.5', shortBy: '0', reservations: [] });
  });

  it('a pair with nothing on hand and no reservation has no figures (the screen shows a dash, as before)', () => {
    const m = withUnreservedFigures([], [onHand('i3', 'w1', '0'), onHand('i4', 'w1', '-2')]);
    expect(m.has('i3:w1')).toBe(false);
    expect(m.has('i4:w1')).toBe(false);
  });

  it('a reserved pair with nothing on hand keeps the server figures (short by)', () => {
    const short = { ...held, qtyOnHand: '0', freeQty: '0', shortBy: '20' };
    expect(withUnreservedFigures([short], [onHand('i1', 'w1', '0')]).get('i1:w1')).toBe(short);
  });
});

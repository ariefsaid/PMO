import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc } }));

import { orderReceivingRepository } from '@/src/lib/repositories/orderReceiving';

beforeEach(() => { rpc.mockReset(); });

describe('receiving order search', () => {
  it('sends literal percent and underscore in the search and uses the extra row for hasMore', async () => {
    const rows = Array.from({ length: 26 }, (_, i) => ({ id: `po-${i}`, number: `PO-${i}`, title: 'Fittings' }));
    rpc.mockResolvedValue({ data: rows, error: null });
    const page = await orderReceivingRepository.searchOrders({ query: '50%_off', offset: 25 });
    expect(rpc).toHaveBeenCalledExactlyOnceWith('search_receiving_orders', { p_query: '50%_off', p_offset: 25 });
    expect(page).toEqual({ rows: rows.slice(0, 25), hasMore: true });
  });

  it('finds one saved order by id independently of a search or page', async () => {
    const row = { id: 'saved', number: 'PO-100', title: 'Roof sheets' };
    rpc.mockResolvedValue({ data: [row], error: null });
    await expect(orderReceivingRepository.orderById('saved')).resolves.toEqual(row);
    expect(rpc).toHaveBeenCalledExactlyOnceWith('search_receiving_orders', { p_order_id: 'saved' });
  });

  it('distinguishes a missing order or empty page from a failed read', async () => {
    rpc.mockResolvedValueOnce({ data: [], error: null }).mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'Read unavailable', code: '22023' } });
    await expect(orderReceivingRepository.orderById('missing')).resolves.toBeNull();
    await expect(orderReceivingRepository.searchOrders({ query: '', offset: 0 })).resolves.toEqual({ rows: [], hasMore: false });
    await expect(orderReceivingRepository.searchOrders({ query: '', offset: 25 })).rejects.toMatchObject({ code: '22023' });
  });
});

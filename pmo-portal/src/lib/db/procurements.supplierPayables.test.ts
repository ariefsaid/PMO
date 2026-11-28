import { describe, it, expect, vi, beforeEach } from 'vitest';

const { rpcSpy } = vi.hoisted(() => ({ rpcSpy: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: rpcSpy } }));

import { getSupplierPayablesTotals } from './procurements';

describe('getSupplierPayablesTotals (home supplier figures, #3045)', () => {
  beforeEach(() => rpcSpy.mockReset());

  it('asks the server for one day and turns each currency row into numbers', async () => {
    rpcSpy.mockResolvedValueOnce({ data: [{
      currency: 'IDR', invoice_count: 3, unknown_count: 1, known_count: 2, known_total: '1500000.50',
      not_due_count: 1, not_due_total: '500000', overdue_known_count: 1, overdue_total: '1000000.50',
      overdue_count: 2, oldest_days: 12,
    }, {
      currency: 'USD', invoice_count: 1, unknown_count: 1, known_count: 0, known_total: '0',
      not_due_count: 0, not_due_total: '0', overdue_known_count: 0, overdue_total: '0',
      overdue_count: 1, oldest_days: null,
    }], error: null });

    const rows = await getSupplierPayablesTotals('2026-11-28');

    expect(rpcSpy).toHaveBeenCalledWith('get_supplier_payables_totals', { p_today: '2026-11-28' });
    expect(rows).toEqual([{
      currency: 'IDR', invoiceCount: 3, unknownCount: 1, knownCount: 2, knownTotal: 1500000.5,
      notDueCount: 1, notDueTotal: 500000, overdueKnownCount: 1, overdueTotal: 1000000.5,
      overdueCount: 2, oldestDays: 12,
    }, {
      currency: 'USD', invoiceCount: 1, unknownCount: 1, knownCount: 0, knownTotal: 0,
      notDueCount: 0, notDueTotal: 0, overdueKnownCount: 0, overdueTotal: 0,
      overdueCount: 1, oldestDays: null,
    }]);
  });

  it('returns no rows when the server has none', async () => {
    rpcSpy.mockResolvedValueOnce({ data: null, error: null });
    expect(await getSupplierPayablesTotals('2026-11-28')).toEqual([]);
  });

  it('throws the server error instead of showing zero', async () => {
    rpcSpy.mockResolvedValueOnce({ data: null, error: { message: 'permission denied' } });
    await expect(getSupplierPayablesTotals('2026-11-28')).rejects.toThrow('permission denied');
  });
});

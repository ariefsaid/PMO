import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageable } from '@/src/test/pageable';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: (...args: unknown[]) => pageable(rpc(...args)) } }));

import { listOpeningBalances } from './openingBalances';

const base = { as_of: '2026-11-20', loaded_at: '2026-11-21T08:00:00Z', loaded_by_name: 'Dewi', currency: 'USD', note: null, sub_label: null };
beforeEach(() => rpc.mockReset());
/** Answer each read by its name: the overview and the finished work orders' past records. */
const answer = (overview: unknown, history: unknown = { error: null, data: [] }) =>
  rpc.mockImplementation((name: string) => Promise.resolve(name === 'work_order_history_report' ? history : overview));

describe('listOpeningBalances (AC-OBS-002)', () => {
  it('maps a stock opening and a work-order opening, with numeric text read as numbers', async () => {
    answer({ error: null, data: [
      { ...base, id: 's', kind: 'stock', label: 'CEN', line_count: 1, stock_quantity: '10', stock_value: '50.00', certified_value: null, claimed_value: null, lines: [{ item_code: 'B', item_name: 'Bolt', quantity: 10, value: '50' }] },
      { ...base, id: 'w', kind: 'work_order', label: 'WO-1', line_count: 1, stock_quantity: null, stock_value: null, certified_value: 4000, claimed_value: 3000, lines: [{ item_code: 'L1', description: 'One', certified_quantity: 4, claimed_quantity: 3, claimed_amount: 3000 }] },
    ] });
    const rows = await listOpeningBalances();
    expect(rows[0]).toMatchObject({ kind: 'stock', quantity: 10, value: 50, loadedBy: 'Dewi', lines: [{ itemCode: 'B', value: 50 }] });
    expect(rows[1]).toMatchObject({ kind: 'work_order', certifiedValue: 4000, claimedValue: 3000 });
    expect(rpc).toHaveBeenCalledWith('opening_balances_overview');
  });

  it('a missing figure is an error, never a plausible zero', async () => {
    answer({ error: null, data: [{ ...base, id: 's', kind: 'stock', label: 'CEN', line_count: 1, stock_quantity: null, stock_value: '1', lines: [] }] });
    await expect(listOpeningBalances()).rejects.toThrow(/stock quantity/);
  });

  it('a refusal keeps its code', async () => {
    answer({ error: { message: 'only Admin and Finance read the opening balances', code: '42501' }, data: null });
    await expect(listOpeningBalances()).rejects.toMatchObject({ code: '42501' });
  });

  it('AC-OPB-015 maps each finished work order\'s past record: sales, cost and margin', async () => {
    answer({ error: null, data: [] }, { error: null, data: [{
      id: 'h', work_order_id: 'wo', label: 'SPK-001', project_name: 'Pipeline', closed_on: '2026-06-30', currency: 'IDR',
      sales_amount: '100000.00', cost_amount: '60000.00', margin: '40000.00', note: 'file row 4', loaded_at: '2026-11-21T08:00:00Z', loaded_by_name: 'Dewi',
    }] });
    const rows = await listOpeningBalances();
    expect(rows).toEqual([{ kind: 'past_work_order', id: 'h', workOrderId: 'wo', label: 'SPK-001', subLabel: 'Pipeline', closedOn: '2026-06-30', currency: 'IDR',
      sales: 100000, cost: 60000, margin: 40000, note: 'file row 4', loadedAt: '2026-11-21T08:00:00Z', loadedBy: 'Dewi' }]);
    expect(rpc).toHaveBeenCalledWith('work_order_history_report');
  });

  it('AC-OPB-015 a past record with a missing figure is an error, and a refused report keeps its code', async () => {
    answer({ error: null, data: [] }, { error: null, data: [{ id: 'h', work_order_id: 'wo', label: 'SPK', project_name: null, closed_on: '2026-06-30', currency: 'IDR', sales_amount: '1', cost_amount: null, margin: '1', note: null, loaded_at: 'x', loaded_by_name: null }] });
    await expect(listOpeningBalances()).rejects.toThrow(/cost/);
    answer({ error: null, data: [] }, { error: { message: 'only Admin and Finance read the past records', code: '42501' }, data: null });
    await expect(listOpeningBalances()).rejects.toMatchObject({ code: '42501' });
  });
});

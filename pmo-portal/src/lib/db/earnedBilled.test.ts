import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageable } from '@/src/test/pageable';

/** #2983: the earned and billed reads keep valid figures and refuse a malformed one, naming the field. */
const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: (...args: unknown[]) => pageable(h.rpc(...args)) } }));

import { listWorkOrderEarnedBilled, readPackEarnedBilled, parseEarnedBilledRows } from './earnedBilled';

const row = { work_order_id: 'wo1', currency: 'USD', earned: 110.5, earned_lines: 3, unrated_lines: 1, billed: '70.00', billed_complete: true };
const pack = { project_id: 'p1', currency: 'USD', earned: '5', unrated_lines: 0, work_orders: 2, work_orders_without_progress: 1 };
beforeEach(() => h.rpc.mockReset());

describe('earned and billed DAL', () => {
  it('maps a row and writes money at scale two', () => {
    expect(parseEarnedBilledRows([row, { ...row, work_order_id: 'wo2', earned: null, billed: null, billed_complete: false }])).toEqual([
      { workOrderId: 'wo1', currency: 'USD', earned: '110.50', earnedLines: 3, unratedLines: 1, billed: '70.00', billedComplete: true },
      { workOrderId: 'wo2', currency: 'USD', earned: null, earnedLines: 3, unratedLines: 1, billed: null, billedComplete: false },
    ]);
  });

  it('a refused read is restricted', async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: 'no', code: '42501' } });
    await expect(listWorkOrderEarnedBilled('p1')).resolves.toBe('restricted');
  });

  it('a blank figure, a non-number count or a missing flag is a refusal naming the field', () => {
    expect(() => parseEarnedBilledRows([{ ...row, earned: '' }])).toThrow(/\[0\]\.earned/);
    expect(() => parseEarnedBilledRows([{ ...row, earned_lines: 'x' }])).toThrow(/\[0\]\.earned_lines/);
    expect(() => parseEarnedBilledRows([{ ...row, billed_complete: null }])).toThrow(/\[0\]\.billed_complete/);
    expect(() => parseEarnedBilledRows([{ ...row, work_order_id: null }])).toThrow(/\[0\]\.work_order_id/);
  });

  it('the pack read maps a row and refuses a malformed count', async () => {
    h.rpc.mockResolvedValueOnce({ data: { earned: [pack], projects: { p1: 'Harbour' }, sources: { p1: {} } }, error: null });
    await expect(readPackEarnedBilled()).resolves.toEqual({
      rows: [{ projectId: 'p1', currency: 'USD', earned: '5.00', unratedLines: 0, workOrders: 2, workOrdersWithoutProgress: 1 }],
      names: { p1: 'Harbour' }, sources: { p1: {} },
    });
    expect(h.rpc.mock.calls).toEqual([['management_pack_earned_billed']]);
    h.rpc.mockResolvedValueOnce({ data: { earned: [{ ...pack, work_orders: null }], projects: {}, sources: {} }, error: null });
    await expect(readPackEarnedBilled()).rejects.toMatchObject({ code: 'malformed-response', message: expect.stringMatching(/\[0\]\.work_orders/) });
  });

  it.each(['earned', 'projects', 'sources'])('the pack read refuses an answer without %s, never an empty section', async (key) => {
    h.rpc.mockResolvedValueOnce({ data: { earned: [pack], projects: {}, sources: {}, [key]: undefined }, error: null });
    await expect(readPackEarnedBilled()).rejects.toMatchObject({ code: 'malformed-response', message: expect.stringContaining(key) });
  });

  it('a refused pack read keeps its code', async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { message: 'no', code: '42501' } });
    await expect(readPackEarnedBilled()).rejects.toMatchObject({ code: '42501' });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, from: vi.fn() } }));

import { getBillingEntryLinks } from './billingEntryLinks';

beforeEach(() => { h.rpc.mockReset(); });

describe('billing entry links DAL (migration 2876)', () => {
  it('asks the one cheap rpc, not the board or the plan, and maps all three answers', async () => {
    h.rpc.mockResolvedValue({ data: [{ has_plan_candidates: true, has_board_claims: false, has_plan_settings: true }], error: null });
    await expect(getBillingEntryLinks()).resolves.toEqual({ hasPlanCandidates: true, hasBoardClaims: false, hasPlanSettings: true });
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith('billing_entry_links');
  });

  it('no row, or a null answer, shows no link', async () => {
    h.rpc.mockResolvedValue({ data: [], error: null });
    await expect(getBillingEntryLinks()).resolves.toEqual({ hasPlanCandidates: false, hasBoardClaims: false, hasPlanSettings: false });
    h.rpc.mockResolvedValue({ data: [{ has_plan_candidates: null, has_board_claims: null, has_plan_settings: null }], error: null });
    await expect(getBillingEntryLinks()).resolves.toEqual({ hasPlanCandidates: false, hasBoardClaims: false, hasPlanSettings: false });
  });

  it('a failed read throws, so the link stays hidden instead of guessing', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'denied', code: '42501' } });
    await expect(getBillingEntryLinks()).rejects.toThrow('denied');
  });
});

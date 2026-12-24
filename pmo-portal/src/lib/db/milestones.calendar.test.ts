import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/src/lib/supabase/client', () => ({
  supabase: { rpc: vi.fn() },
}));

import { getProjectsMilestoneDates } from './milestones';
import { supabase } from '@/src/lib/supabase/client';

const rpcSpy = supabase.rpc as ReturnType<typeof vi.fn>;
const gteSpy = vi.fn();
const lteSpy = vi.fn();

beforeEach(() => { rpcSpy.mockReset(); gteSpy.mockReset(); lteSpy.mockReset(); });

function rpcRows(result: unknown) {
  const query = { gte: gteSpy.mockImplementation(() => query), lte: lteSpy.mockImplementation(() => query), order: () => query, range: () => query, then: (resolve: (value: unknown) => unknown) => resolve(result) };
  return query;
}

describe('getProjectsMilestoneDates', () => {
  it('AC-CAL-009: getProjectsMilestoneDates([]) returns [] without calling the RPC', async () => {
    const out = await getProjectsMilestoneDates([]);
    expect(out).toEqual([]);
    expect(rpcSpy).not.toHaveBeenCalled();
  });

  it('maps RPC rows to MilestoneDate[] and passes p_ids', async () => {
    rpcSpy.mockReturnValue(rpcRows({
      data: [{ id: 'm1', project_id: 'p1', name: 'Kickoff', target_date: '2026-06-12' }],
      error: null,
    }));
    const out = await getProjectsMilestoneDates(['p1']);
    expect(out).toEqual([{ id: 'm1', projectId: 'p1', name: 'Kickoff', targetDate: '2026-06-12' }]);
    expect(rpcSpy).toHaveBeenCalledWith('get_projects_milestone_dates', { p_ids: ['p1'] });
  });

  it('asks only for the visible days when given a range, and for all dates when not', async () => {
    rpcSpy.mockReturnValue(rpcRows({ data: [], error: null }));
    await getProjectsMilestoneDates(['p1'], { from: '2026-06-01', to: '2026-07-12' });
    expect(gteSpy).toHaveBeenCalledWith('target_date', '2026-06-01');
    expect(lteSpy).toHaveBeenCalledWith('target_date', '2026-07-12');
    gteSpy.mockClear();
    await getProjectsMilestoneDates(['p1']);
    expect(gteSpy).not.toHaveBeenCalled();
  });

  it('returns [] when the RPC yields null data', async () => {
    rpcSpy.mockReturnValue(rpcRows({ data: null, error: null }));
    const out = await getProjectsMilestoneDates(['p1']);
    expect(out).toEqual([]);
  });

  it('throws an AppError (code preserved) on RPC error', async () => {
    rpcSpy.mockReturnValue(rpcRows({ data: null, error: { message: 'boom', code: '42501' } }));
    await expect(getProjectsMilestoneDates(['p1'])).rejects.toMatchObject({ code: '42501' });
  });
});

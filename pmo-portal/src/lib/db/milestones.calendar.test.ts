import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/src/lib/supabase/client', () => ({
  supabase: { rpc: vi.fn() },
}));

import { getProjectsMilestoneDates, listCalendarPhases } from './milestones';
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

  it('carries the phase done value the read returns, and leaves it out when the read has none', async () => {
    rpcSpy.mockReturnValue(rpcRows({
      data: [
        { id: 'm1', project_id: 'p1', name: 'A', target_date: '2026-06-12', done: true },
        { id: 'm2', project_id: 'p1', name: 'B', target_date: '2026-06-13', done: false },
        { id: 'm3', project_id: 'p1', name: 'C', target_date: '2026-06-14' },
      ],
      error: null,
    }));
    const out = await getProjectsMilestoneDates(['p1']);
    expect(out.map((m) => m.done)).toEqual([true, false, undefined]);
  });

  it('asks only for the visible days when given a range, and for all dates when not', async () => {
    rpcSpy.mockReturnValue(rpcRows({ data: [], error: null }));
    await getProjectsMilestoneDates(['p1'], { from: '2026-06-01', to: '2026-07-12' });
    // the window is an argument of the function, not a filter on its result rows
    expect(rpcSpy).toHaveBeenLastCalledWith('get_projects_milestone_dates', { p_ids: ['p1'], p_from: '2026-06-01', p_to: '2026-07-12' });
    expect(gteSpy).not.toHaveBeenCalled();
    expect(lteSpy).not.toHaveBeenCalled();
    await getProjectsMilestoneDates(['p1']);
    expect(rpcSpy).toHaveBeenLastCalledWith('get_projects_milestone_dates', { p_ids: ['p1'] });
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

describe('listCalendarPhases (#2995)', () => {
  const window = { from: '2026-06-01', to: '2026-07-06' };
  it('sends only the two window dates and maps the rows', async () => {
    rpcSpy.mockReturnValue(rpcRows({
      data: [
        { id: 'm1', project_id: 'p1', name: 'Kickoff', target_date: '2026-06-12', done: false, project_name: 'Tower A long name', project_short_name: 'Tower A' },
        { id: 'm2', project_id: 'p2', name: 'Handover', target_date: '2026-06-13', done: true, project_name: 'Depot', project_short_name: null },
      ],
      error: null,
    }));
    expect(await listCalendarPhases(window)).toEqual([
      { id: 'm1', projectId: 'p1', name: 'Kickoff', targetDate: '2026-06-12', done: false, projectName: 'Tower A' },
      { id: 'm2', projectId: 'p2', name: 'Handover', targetDate: '2026-06-13', done: true, projectName: 'Depot' },
    ]);
    expect(rpcSpy).toHaveBeenCalledExactlyOnceWith('calendar_phases', { p_from: '2026-06-01', p_to: '2026-07-06' });
  });
  it('throws an AppError (code preserved) on RPC error', async () => {
    rpcSpy.mockReturnValue(rpcRows({ data: null, error: { message: 'boom', code: '42501' } }));
    await expect(listCalendarPhases(window)).rejects.toMatchObject({ code: '42501' });
  });
});

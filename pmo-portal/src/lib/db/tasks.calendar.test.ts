import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const state = { fail: false };
  const rpc = vi.fn(async () => (state.fail
    ? { data: null, error: { message: 'boom', code: 'XX001' } }
    : { data: [{
        id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', start_date: null,
        end_date: '2026-11-12', assignee_id: 'u1', created_by: 'u2',
        assignee: { full_name: 'Sam Member' },
        project: { name: 'Tower A', short_name: null },
        milestone_name: 'Foundation',
      }], error: null }));
  const from = vi.fn();
  return { state, rpc, from };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, from: h.from } }));
import { listCalendarTasks } from './tasks';

beforeEach(() => { h.state.fail = false; h.rpc.mockClear(); h.from.mockClear(); });

describe('listCalendarTasks (#1982)', () => {
  it('reads the whole window in ONE request (no paging, no per-project fan-out)', async () => {
    const out = await listCalendarTasks({ from: '2026-11-01', to: '2026-12-01' });
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.from).not.toHaveBeenCalled();
    expect(h.rpc).toHaveBeenCalledWith('calendar_tasks', { p_from: '2026-11-01', p_to: '2026-12-01' });
    expect(out).toEqual([{
      id: 't1', name: 'Pour slab', status: 'To Do', project_id: 'p1', project_name: 'Tower A',
      start_date: null, end_date: '2026-11-12', assignee_id: 'u1', created_by: 'u2',
      // C13 (DS calendar #4): the chip can say whose task it is — the read carries the assignee's name.
      assignee_name: 'Sam Member',
      // 3094: the phase the task belongs to rides on the same read.
      milestone_name: 'Foundation',
    }]);
  });
  it('scopes to one project when asked', async () => {
    await listCalendarTasks({ from: '2026-11-01', to: '2026-12-01', projectId: 'p1' });
    expect(h.rpc).toHaveBeenCalledWith('calendar_tasks', { p_from: '2026-11-01', p_to: '2026-12-01', p_project_id: 'p1' });
  });
  it('throws instead of returning a partial set', async () => {
    h.state.fail = true;
    await expect(listCalendarTasks({ from: '2026-11-01', to: '2026-12-01' })).rejects.toMatchObject({ message: 'boom', code: 'XX001' });
  });
});

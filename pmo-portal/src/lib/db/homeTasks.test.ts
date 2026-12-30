import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc } }));
import { getMyHomeTasks } from './tasks';

const answer = {
  today: '2026-06-10', late: 2002, due_today: 1, projects: { p1: 7 },
  rows: [{ id: 't1', name: 'Weld', end_date: '2026-06-01', project_id: 'p1', project: { name: 'North River Contract', short_name: 'Jetty' } }],
  next: [{ id: 't2', name: 'Undated', end_date: null, project_id: null, project: null }],
};
beforeEach(() => { rpc.mockReset().mockResolvedValue({ data: answer, error: null }); });

describe('getMyHomeTasks (#2970)', () => {
  it('reads the counts and the rows in one request, and names a project as My Tasks does', async () => {
    expect(await getMyHomeTasks()).toEqual({
      today: '2026-06-10', late: 2002, dueToday: 1, lateByProject: { p1: 7 },
      rows: [{ id: 't1', name: 'Weld', end_date: '2026-06-01', project_id: 'p1', project_name: 'Jetty' }],
      next: [{ id: 't2', name: 'Undated', end_date: null, project_id: null, project_name: null }],
    });
    expect(rpc.mock.calls).toEqual([['my_home_tasks']]);
  });

  it('keeps the database error code, and never reads an empty answer as no tasks', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'no', code: '42501' } });
    await expect(getMyHomeTasks()).rejects.toMatchObject({ code: '42501' });
    rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(getMyHomeTasks()).rejects.toThrow('not readable');
  });
});

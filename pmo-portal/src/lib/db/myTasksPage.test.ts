import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc } }));
import { listMyTasksPage } from './tasks';
import { myTasksPageInput } from '@/src/lib/myTasksAddress';

const answer = {
  total: 1, late: 0, all: 5000, open: 1000, done: 4000,
  projects: [{ id: 'p1', name: 'North River Contract', short_name: 'Jetty' }, { id: 'p2', name: 'Tank', short_name: null }],
  work_orders: [{ id: 'w1', wo_number: 'WO-7', title: 'Piling' }, { id: 'w2', wo_number: null, title: 'Fender' }],
  project_order: ['p1'],
  rows: [{ id: 't1', name: 'Weld', status: 'To Do', project_id: 'p1', project: { name: 'North River Contract', short_name: 'Jetty' }, work_order_id: 'w1', work_order: { wo_number: 'WO-7', title: 'Piling' } }],
};
beforeEach(() => { rpc.mockReset().mockResolvedValue({ data: answer, error: null }); });

describe('listMyTasksPage (#2970)', () => {
  it('sends the filters of the address to the database', async () => {
    await listMyTasksPage(myTasksPageInput(new URLSearchParams('queue=overdue&status=Blocked&priority=High&wo=none&project=p1&due=week&q=%20weld%20&page=3&pageSize=100'), '2026-06-10'));
    expect(rpc).toHaveBeenCalledWith('my_tasks_page', {
      p_queue: 'overdue', p_status: 'Blocked', p_priority: 'High', p_work_order: 'none', p_project: 'p1', p_due_by: '2026-06-14',
      p_search: 'weld', p_today: '2026-06-10', p_page: 3, p_size: 100,
    });
  });

  it('asks for the first 50 open tasks when the address says nothing, and ignores values that are not a choice', () => {
    const plain = { queue: 'open', today: '2026-06-10', page: 1, pageSize: 50 };
    expect(myTasksPageInput(new URLSearchParams(), '2026-06-10')).toEqual(plain);
    expect(myTasksPageInput(new URLSearchParams('queue=x&status=Nope&priority=Huge&page=-1&pageSize=5000'), '2026-06-10')).toEqual(plain);
  });

  it('names projects and work orders as the list shows them', async () => {
    const page = await listMyTasksPage(myTasksPageInput(new URLSearchParams(), '2026-06-10'));
    expect(page.projects).toEqual([{ id: 'p1', name: 'Jetty' }, { id: 'p2', name: 'Tank' }]);
    expect(page.workOrders).toEqual([{ id: 'w1', name: 'WO-7 · Piling' }, { id: 'w2', name: 'Fender' }]);
    expect(page.rows[0]).toMatchObject({ project_name: 'Jetty', project_contractual_name: 'North River Contract', work_order_name: 'WO-7 · Piling' });
    expect(page).toMatchObject({ total: 1, late: 0, all: 5000, open: 1000, done: 4000, projectOrder: ['p1'] });
  });

  it('keeps the database error code', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'no', code: '42501' } });
    await expect(listMyTasksPage(myTasksPageInput(new URLSearchParams(), '2026-06-10'))).rejects.toMatchObject({ code: '42501' });
  });
});

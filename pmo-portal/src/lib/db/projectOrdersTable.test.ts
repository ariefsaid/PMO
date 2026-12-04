import { beforeEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ rpc: vi.fn<(...args: unknown[]) => Promise<{ data: unknown; error: { message: string; code: string } | null }>>() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
import { readProjectOrdersTable } from './projectOrdersTable';
const emptyLists = { areas: [], groups: [], liveAreas: [], liveGroups: [], hasLists: false };
beforeEach(() => { h.rpc.mockReset(); h.rpc.mockResolvedValue({ data: { rows: [], disciplines: [], areas: [], groups: [], costError: false }, error: null }); });
it('reads the complete project Orders table in one call with restrictive display flags', async () => {
  expect(await readProjectOrdersTable('p', false, false)).toEqual({ rows: [], disciplines: [], costError: false, lists: emptyLists });
  expect(h.rpc).toHaveBeenCalledExactlyOnceWith('project_orders_table', { p_project_id: 'p', p_billing: false, p_cost: false });
});
it('validates and preserves progress, money, disciplines and due counts', async () => {
  const row = { id: 'w', wo_number: 'WO', title: 'Order', status: 'Issued', project_id: 'p', project_name: null,
    end_date: '2026-12-01', disciplineIds: ['d'], progress: 50,
    billing: { currency: 'USD', invoiced: 10, orderNet: 100, complete: true },
    cost: { currency: 'USD', direct: '25.00', plan: '50.00' }, openSteps: 2, late: 1, openTaskCount: 3 };
  const data = { rows: [row], disciplines: [{ id: 'd', code: 'D', name: 'Discipline' }], areas: [{ id: 'a', code: 'A', name: 'Area', description: null, archived_at: null }], groups: [{ id: 'g', code: 'G', name: 'Group', archived_at: null }], costError: false };
  h.rpc.mockResolvedValue({ data, error: null });
  expect(await readProjectOrdersTable('p', true, true)).toEqual({
    rows: [row], disciplines: data.disciplines, costError: false,
    lists: { areas: data.areas, groups: data.groups, liveAreas: data.areas, liveGroups: data.groups, hasLists: true },
  });
});
it('keeps unread figures null and rejects malformed figures', async () => {
  const row = { id: 'w', wo_number: null, title: 'Order', status: 'Draft', project_id: 'p', project_name: null,
    end_date: null, disciplineIds: [], progress: null, billing: null, cost: null, openSteps: 0, late: 0, openTaskCount: 0 };
  h.rpc.mockResolvedValue({ data: { rows: [row], disciplines: [], areas: [], groups: [], costError: false }, error: null });
  expect((await readProjectOrdersTable('p', false, false)).rows[0]).toEqual(row);
  h.rpc.mockResolvedValue({ data: { rows: [{ ...row, progress: 'bad' }], disciplines: [], areas: [], groups: [], costError: false }, error: null });
  await expect(readProjectOrdersTable('p', false, false)).rejects.toMatchObject({ code: 'malformed-response' });
});
it('preserves database errors rather than returning an empty table', async () => {
  h.rpc.mockResolvedValue({ data: null, error: { message: 'Unavailable', code: 'XX000' } });
  await expect(readProjectOrdersTable('p', false, false)).rejects.toMatchObject({ code: 'XX000' });
});

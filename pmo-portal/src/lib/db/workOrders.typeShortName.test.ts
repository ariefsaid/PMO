import { describe, it, expect, vi, beforeEach } from 'vitest';

/** #3952: the type and the short name travel only through set_work_order_type_short_name (the table's column grants name neither). */
const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  insertBody: vi.fn(),
  updateBody: vi.fn(),
}));
vi.mock('@/src/lib/supabase/client', () => {
  const chain: Record<string, unknown> = {};
  chain.insert = (b: unknown) => { h.insertBody(b); return chain; };
  chain.update = (b: unknown) => { h.updateBody(b); return chain; };
  chain.eq = () => chain;
  chain.select = () => chain;
  chain.single = () => Promise.resolve({ data: { id: 'wo-new' }, error: null });
  chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: [{ id: 'wo-1' }], error: null });
  return { supabase: { from: () => chain, rpc: h.rpc } };
});
import { createWorkOrder, setTypeShortName, updateWorkOrder } from './workOrders';

const base = { title: 'T', clientPoNumber: null, description: null, orderDate: null, startDate: null, endDate: null };
beforeEach(() => { h.rpc.mockReset().mockResolvedValue({ data: null, error: null }); h.insertBody.mockReset(); h.updateBody.mockReset(); });

describe('work-order type and short name writes', () => {
  it('make no call and send no column when the caller carries neither', async () => {
    await updateWorkOrder('wo-1', base);
    expect(h.rpc).not.toHaveBeenCalled();
    expect(h.updateBody.mock.calls[0][0]).not.toHaveProperty('short_name');
    expect(h.updateBody.mock.calls[0][0]).not.toHaveProperty('work_order_type_id');
  });

  it('update calls the RPC for only what the caller carries', async () => {
    await updateWorkOrder('wo-1', { ...base, shortName: 'Jetty fab' });
    expect(h.rpc).toHaveBeenCalledWith('set_work_order_type_short_name', { p_work_order: 'wo-1', p_type: undefined, p_short_name: 'Jetty fab', p_set_type: false, p_set_short_name: true });
  });

  it('create calls the RPC with the new id after the insert, and a clearing null is a set', async () => {
    await createWorkOrder('p1', { ...base, orderValue: 1, taxTreatment: 'exclusive', taxAmount: 0, workOrderTypeId: null, shortName: 'Tank' });
    expect(h.insertBody.mock.calls[0][0]).not.toHaveProperty('short_name');
    expect(h.rpc).toHaveBeenCalledWith('set_work_order_type_short_name', { p_work_order: 'wo-new', p_type: undefined, p_short_name: 'Tank', p_set_type: true, p_set_short_name: true });
  });

  it('a work order that carries area, group, type and short name makes one call for each pair', async () => {
    await updateWorkOrder('wo-1', { ...base, areaId: 'a1', workOrderTypeId: 't1' });
    expect(h.rpc.mock.calls.map((c) => c[0])).toEqual(['set_work_order_area_group', 'set_work_order_type_short_name']);
  });

  it('after issue: one call carries both values and touches no column of the order itself', async () => {
    await setTypeShortName('wo-1', { shortName: 'Jetty fab', workOrderTypeId: 't1' });
    expect(h.rpc.mock.calls).toEqual([['set_work_order_type_short_name', { p_work_order: 'wo-1', p_type: 't1', p_short_name: 'Jetty fab', p_set_type: true, p_set_short_name: true }]]);
    expect(h.updateBody).not.toHaveBeenCalled();
  });

  it('after issue: clearing the type alone leaves the short name alone', async () => {
    await setTypeShortName('wo-1', { workOrderTypeId: null });
    expect(h.rpc).toHaveBeenCalledWith('set_work_order_type_short_name', { p_work_order: 'wo-1', p_type: undefined, p_short_name: undefined, p_set_type: true, p_set_short_name: false });
  });

  it('keeps the refusal code, so the screen can name the cause', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: '23514', message: 'WO_TYPE_ARCHIVED: the work order type is archived' } });
    await expect(setTypeShortName('wo-1', { workOrderTypeId: 't1' })).rejects.toMatchObject({ code: '23514', message: expect.stringContaining('WO_TYPE_ARCHIVED') });
  });
});

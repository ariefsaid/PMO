import { beforeEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ rpc: vi.fn<(...args: unknown[]) => Promise<{ data: unknown; error: { message: string; code: string } | null }>>() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
import { readProjectWorkOrderPanels } from './projectWorkOrderPanels';

const PROJECT = '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e5f';
const WO = '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e60';

const empty = {
  workOrders: [], billing: [], costAmounts: [], planLines: [], sharedSplit: [], finances: null, disciplines: [],
  disciplineRevenue: [], earnedBilled: [], disciplineProfitEnabled: false, revenueSettings: null, revenuePlan: null,
  dailyTarget: null,
};

beforeEach(() => { h.rpc.mockReset(); h.rpc.mockResolvedValue({ data: empty, error: null }); });

it('AC-PERF-3249-C: reads every panel in ONE call, passing the same flags the panels gate on (#3249)', async () => {
  await readProjectWorkOrderPanels(PROJECT, { cost: true, discipline: true, revenue: true });
  expect(h.rpc).toHaveBeenCalledExactlyOnceWith('project_work_order_panels', {
    p_project_id: PROJECT, p_include_cost: true, p_include_discipline: true, p_include_revenue: true,
  });
  h.rpc.mockClear();
  await readProjectWorkOrderPanels(PROJECT, { cost: false, discipline: false, revenue: false });
  expect(h.rpc).toHaveBeenCalledExactlyOnceWith('project_work_order_panels', {
    p_project_id: PROJECT, p_include_cost: false, p_include_discipline: false, p_include_revenue: false,
  });
});

it('AC-PERF-3249-A: parses each section with the parser its own read uses', async () => {
  h.rpc.mockResolvedValue({
    data: {
      ...empty,
      workOrders: [{ id: WO, wo_number: 'WO-1', title: 'Order', status: 'Issued', currency: 'USD' }],
      billing: [{
        work_order_id: WO, project_id: PROJECT, status: 'Issued', currency: 'USD', order_net: '100.00', invoiced: '10.00',
        pending: '0.00', paid: '0.00', remaining: '90.00', figures_complete: true, line_count: 1, unpaid_count: 0,
      }],
      planLines: [{ id: 'pl-1', work_order_id: WO, section_id: null, discipline_id: null, kind: 'crew_hours', value: '8.50', note: null }],
      sharedSplit: [{ work_order_id: WO, percent: 50 }],
      disciplines: [{ id: 'd-1', code: 'CIV', name: 'Civil' }],
      disciplineRevenue: [{ basis: 'billed', discipline_id: 'd-1', currency: 'USD', revenue: '120.00', validated_lines: 2, unrated_lines: 0 }],
      earnedBilled: [{ work_order_id: WO, currency: 'USD', earned: '80.00', earned_lines: 4, unrated_lines: 0, billed: '70.00', billed_complete: true }],
      disciplineProfitEnabled: true,
      revenueSettings: { enabled: true, working_weekdays: [1, 2] },
    },
    error: null,
  });
  const read = await readProjectWorkOrderPanels(PROJECT, { cost: true, discipline: true, revenue: true });
  expect(read.workOrders).toEqual([{ id: WO, wo_number: 'WO-1', title: 'Order', status: 'Issued', currency: 'USD' }]);
  expect(read.billing[0]).toMatchObject({ workOrderId: WO, orderNet: 100, invoiced: 10, figuresComplete: true });
  expect(read.planLines[0]).toMatchObject({ id: 'pl-1', kind: 'crew_hours', value: '8.50' });
  expect(read.split).toEqual([{ workOrderId: WO, percent: '50' }]);
  expect(read.disciplines).toEqual([{ id: 'd-1', code: 'CIV', name: 'Civil' }]);
  expect(read.disciplineRevenue).toEqual([{ basis: 'billed', disciplineId: 'd-1', currency: 'USD', revenue: '120.00', validatedLines: 2, unratedLines: 0 }]);
  expect(read.earnedBilled[0]).toMatchObject({ workOrderId: WO, earned: '80.00', billed: '70.00', billedComplete: true });
  expect(read.disciplineProfitEnabled).toBe(true);
  expect(read.revenueSettings).toEqual({ enabled: true, workingWeekdays: [1, 2] });
});

it('AC-PERF-3249-B: skips the sections a caller may not read instead of inventing empty figures', async () => {
  h.rpc.mockResolvedValue({ data: { ...empty, workOrders: null, billing: null, planLines: null, costAmounts: null, sharedSplit: null, disciplines: null }, error: null });
  const read = await readProjectWorkOrderPanels(PROJECT, { cost: false, discipline: false, revenue: false });
  expect(read.workOrders).toEqual([]);
  expect(read.billing).toEqual([]);
  expect(read.costAmounts).toBeNull();
  expect(read.planLines).toEqual([]);
  expect(read.split).toBeNull();
  expect(read.disciplines).toEqual([]);
  expect(read.disciplineRevenue).toEqual([]);
  expect(read.earnedBilled).toEqual([]);
});

it('AC-PERF-3249-A: orders the discipline list the way its own read does — names, then codes, not the database collation', async () => {
  h.rpc.mockResolvedValue({
    data: { ...empty, disciplines: [{ id: 'd2', code: 'Z', name: 'beta' }, { id: 'd1', code: 'CIV', name: 'Alpha' }] },
    error: null,
  });
  const read = await readProjectWorkOrderPanels(PROJECT, { cost: false, discipline: true, revenue: false });
  expect(read.disciplines.map((d) => d.name)).toEqual(['Alpha', 'beta']);
});

it('AC-PERF-3249-A: refuses a status outside work_orders.status instead of passing it to the roll-up', async () => {
  h.rpc.mockResolvedValue({
    data: { ...empty, workOrders: [{ id: WO, wo_number: null, title: 'Order', status: 'Approved', currency: 'USD' }] },
    error: null,
  });
  await expect(readProjectWorkOrderPanels(PROJECT, { cost: true, discipline: false, revenue: false }))
    .rejects.toMatchObject({ code: 'malformed-response' });
});

it('AC-PERF-3249-A: preserves the database refusal rather than rendering zeros', async () => {
  h.rpc.mockResolvedValue({ data: null, error: { message: 'you cannot see revenue on this project', code: '42501' } });
  await expect(readProjectWorkOrderPanels(PROJECT, { cost: true, discipline: true, revenue: true }))
    .rejects.toMatchObject({ code: '42501' });
});

import { beforeEach, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
const h = vi.hoisted(() => ({ rpc: vi.fn<(...args: unknown[]) => Promise<{ data: unknown; error: { message: string; code: string } | null }>>() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
import { projectWorkOrderPanelsQuery } from './projectWorkOrderPanels';

const ORG = 'org-1';
const PROJECT = '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e5f';
const WO = '6a2cf7e2-1c3b-4a5d-9e8f-0a1b2c3d4e60';

const payload = {
  workOrders: [{ id: WO, wo_number: 'WO-1', title: 'Order', status: 'Issued', currency: 'USD' }],
  billing: [{
    work_order_id: WO, project_id: PROJECT, status: 'Issued', currency: 'USD', order_net: '100.00', invoiced: '10.00',
    pending: '0.00', paid: '0.00', remaining: '90.00', figures_complete: true, line_count: 1, unpaid_count: 0,
  }],
  costAmounts: [], planLines: [], sharedSplit: [], finances: null,
  disciplines: [{ id: 'd-1', code: 'CIV', name: 'Civil' }],
  disciplineRevenue: [], earnedBilled: [], disciplineProfitEnabled: true,
  revenueSettings: { enabled: true, working_weekdays: [1, 2, 3, 4, 5] },
  revenuePlan: null, dailyTarget: null,
};

let qc: QueryClient;
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.rpc.mockReset();
  h.rpc.mockResolvedValue({ data: payload, error: null });
});

it('AC-PERF-3249-C: seeds every panel key the panels read, so they issue no second request', async () => {
  const query = projectWorkOrderPanelsQuery(qc, ORG, PROJECT, { cost: true, discipline: true, revenue: true });
  await (query.queryFn as () => Promise<unknown>)();
  expect(h.rpc).toHaveBeenCalledTimes(1);

  expect(qc.getQueryData(['work-order-plan-vs-actual', ORG, PROJECT])).toMatchObject({
    workOrders: [{ id: WO, woNumber: 'WO-1', revenue: '10.00', revenueComplete: true }],
  });
  expect(qc.getQueryData(['cost-disciplines', ORG])).toEqual([{ id: 'd-1', code: 'CIV', name: 'Civil' }]);
  expect(qc.getQueryData(['org-setting', ORG, 'disciplineProfit'])).toBe(true);
  expect(qc.getQueryData(['discipline-revenue', ORG, PROJECT])).toEqual([]);
  expect(qc.getQueryData(['earned-billed', ORG, PROJECT])).toEqual([]);
  expect(qc.getQueryData(['revenue-plan-settings', ORG])).toEqual({ enabled: true, workingWeekdays: [1, 2, 3, 4, 5] });
});

it('AC-PERF-3249-C: caches the revenue answers a null plan already gave instead of asking twice', async () => {
  h.rpc.mockResolvedValue({ data: { ...payload, revenueSettings: null, revenuePlan: null, dailyTarget: null }, error: null });
  const query = projectWorkOrderPanelsQuery(qc, ORG, PROJECT, { cost: true, discipline: false, revenue: true });
  await (query.queryFn as () => Promise<unknown>)();
  expect(qc.getQueryData(['revenue-plan-settings', ORG])).toEqual({ enabled: false, workingWeekdays: [1, 2, 3, 4, 5] });
  expect(qc.getQueryData(['revenue-plan', ORG, 'project', PROJECT])).toBeNull();
  expect(qc.getQueryData(['revenue-plan', ORG, 'daily-target', 'project', PROJECT])).toBeNull();
});

it('AC-PERF-3249-B: seeds nothing for a section the caller may not read', async () => {
  const query = projectWorkOrderPanelsQuery(qc, ORG, PROJECT, { cost: false, discipline: false, revenue: false });
  await (query.queryFn as () => Promise<unknown>)();
  expect(qc.getQueryData(['work-order-plan-vs-actual', ORG, PROJECT])).toBeUndefined();
  expect(qc.getQueryData(['cost-disciplines', ORG])).toBeUndefined();
  expect(qc.getQueryData(['org-setting', ORG, 'disciplineProfit'])).toBeUndefined();
  expect(qc.getQueryData(['revenue-plan-settings', ORG])).toBeUndefined();
  expect(qc.getQueryData(['revenue-plan', ORG, 'daily-target', 'project', PROJECT])).toBeUndefined();
});

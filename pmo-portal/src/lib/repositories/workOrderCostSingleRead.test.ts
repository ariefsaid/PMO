import { expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
vi.mock('@/src/lib/db/workOrders', () => ({ listProjectWorkOrders: vi.fn().mockResolvedValue([]) }));
vi.mock('@/src/lib/db/workOrderBilling', () => ({ listWorkOrderBilling: vi.fn().mockResolvedValue([]) }));
vi.mock('@/src/lib/db/revenue', () => ({ getProjectFinances: vi.fn().mockResolvedValue(null) }));
vi.mock('@/src/lib/db/workOrderFinance', async (original) => ({
  ...await original<typeof import('@/src/lib/db/workOrderFinance')>(),
  listProjectPlanLines: vi.fn().mockResolvedValue([]), getSharedSplit: vi.fn().mockResolvedValue(null),
}));
import { workOrderFinanceRepository } from './workOrderFinance';
import { projectCostRead } from '@/src/lib/routeQueries/projectCostRead';
import { parseCostAmountRows } from '@/src/lib/db/workOrderFinance';
import { listWorkOrderCostMoney } from '@/src/lib/db/workOrderCostMoney';
const wire = (rows: unknown[], error: unknown = null) => ({ data: { costAmounts: { data: error ? null : rows, error }, idleCost: { data: [], error: null, skipped: false }, performance: { data: { enabled: false }, error: null, skipped: false } }, error: null });

it('shares the project cost request between the prefetched plan and per-record money', async () => {
  const row = { source: 'equipment_usage', record_id: 'e', project_id: 'p', work_order_id: 'w', discipline_id: null,
    occurred_on: null, reference: null, currency: 'USD', amount: '123.45', reason: 'counted', quantity: null, quantity_unit: null, person_id: null };
  h.rpc.mockResolvedValue(wire([row]));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const read = projectCostRead(client, 'org', 'viewer', 'Finance', 'open');
  await client.prefetchQuery({ queryKey: ['pva'], queryFn: () => workOrderFinanceRepository.projectPlanVsActual('p', undefined, () => read('p').then(parseCostAmountRows)) });
  const money = await listWorkOrderCostMoney([{ source: 'equipment_usage', recordId: 'e', projectId: 'p', workOrderId: 'w', disciplineId: null, occurredOn: null, reference: null, quantity: null, quantityUnit: null }], read);
  expect(money.equipment_usage?.e).toEqual({ amount: 123.45, currency: 'USD' });
  expect(h.rpc).toHaveBeenCalledTimes(1);
  expect(h.rpc).toHaveBeenCalledWith('work_order_cost_tab_bundle', expect.objectContaining({ p_project_id: 'p', p_include_idle: true, p_include_performance: true }));
});

it('keeps a refused shared cost read restricted for both consumers', async () => {
  h.rpc.mockReset();
  h.rpc.mockResolvedValue(wire([], { code: '42501', message: 'not authorized' }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const read = projectCostRead(client, 'org', 'viewer', 'hidden', 'open');
  const lines = [{ source: 'equipment_usage' as const, recordId: 'e', projectId: 'p', workOrderId: 'w', disciplineId: null, occurredOn: null, reference: null, quantity: null, quantityUnit: null }];
  const [plan, money] = await Promise.all([
    workOrderFinanceRepository.projectPlanVsActual('p', undefined, () => read('p').then(parseCostAmountRows)),
    listWorkOrderCostMoney(lines, read),
  ]);
  expect(plan.rollup.restricted).toBe(true);
  expect(money.equipment_usage).toBeNull();
  expect(h.rpc).toHaveBeenCalledTimes(1);
});

it('scopes the shared result by viewer and refreshes it when project plans are invalidated', async () => {
  h.rpc.mockReset();
  h.rpc.mockResolvedValue(wire([]));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const first = projectCostRead(client, 'org', 'a', 'Finance', 'open');
  const second = projectCostRead(client, 'org', 'b', 'Finance', 'open');
  await first('p');
  await first('p');
  await second('p');
  expect(h.rpc).toHaveBeenCalledTimes(2);
  await client.invalidateQueries({ queryKey: ['work-order-plan-vs-actual', 'org'] });
  await first('p');
  expect(h.rpc).toHaveBeenCalledTimes(3);
});

it('shares every row beyond the PostgREST page limit', async () => {
  h.rpc.mockReset();
  const rows = Array.from({ length: 1001 }, (_, i) => ({ source: 'equipment_usage', record_id: `e${i}`, project_id: 'p', work_order_id: 'w', discipline_id: null, occurred_on: null, reference: null, amount: '1.00', currency: 'USD', reason: 'counted', quantity: null, quantity_unit: null, person_id: null }));
  h.rpc.mockResolvedValue(wire(rows));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const read = projectCostRead(client, 'org', 'viewer', 'Finance', 'open');
  expect(await read('p')).toHaveLength(1001);
  expect(await read('p')).toHaveLength(1001);
  expect(h.rpc).toHaveBeenCalledTimes(1);
});

it('shares a transport failure across sequential consumers until the visit is retried', async () => {
  h.rpc.mockReset();
  h.rpc.mockResolvedValue({ data: null, error: { code: 'NETWORK_DOWN', message: 'offline' } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const read = projectCostRead(client, 'org', 'viewer', 'Finance', 'open');
  await expect(read('p')).rejects.toMatchObject({ code: 'NETWORK_DOWN' });
  await expect(read.idle('p')).rejects.toMatchObject({ code: 'NETWORK_DOWN' });
  await expect(read.performance('p')).rejects.toMatchObject({ code: 'NETWORK_DOWN' });
  expect(h.rpc).toHaveBeenCalledTimes(1);
  await read.invalidate('p');
  await expect(read('p')).rejects.toMatchObject({ code: 'NETWORK_DOWN' });
  expect(h.rpc).toHaveBeenCalledTimes(2);
});

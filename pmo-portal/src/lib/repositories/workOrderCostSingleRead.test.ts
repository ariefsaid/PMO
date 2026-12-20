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

it('shares the project cost request between the prefetched plan and per-record money', async () => {
  const row = { source: 'equipment_usage', record_id: 'e', project_id: 'p', work_order_id: 'w', discipline_id: null,
    occurred_on: null, reference: null, currency: 'USD', amount: '123.45', reason: 'counted', quantity: null, quantity_unit: null, person_id: null };
  h.rpc.mockImplementation(() => {
    const response = Promise.resolve({ data: [row], error: null });
    return Object.assign(response, { order: () => ({ order: () => ({ range: () => response }) }) });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const read = projectCostRead(client, 'org', 'viewer', 'Finance', 'open');
  await client.prefetchQuery({ queryKey: ['pva'], queryFn: () => workOrderFinanceRepository.projectPlanVsActual('p', undefined, () => read('p').then(parseCostAmountRows)) });
  const money = await listWorkOrderCostMoney([{ source: 'equipment_usage', recordId: 'e', projectId: 'p', workOrderId: 'w', disciplineId: null, occurredOn: null, reference: null, quantity: null, quantityUnit: null }], read);
  expect(money.equipment_usage?.e).toEqual({ amount: 123.45, currency: 'USD' });
  expect(h.rpc).toHaveBeenCalledTimes(1);
});

it('keeps a refused shared cost read restricted for both consumers', async () => {
  h.rpc.mockReset();
  h.rpc.mockImplementation(() => ({ order: () => ({ order: () => ({ range: () => Promise.resolve({ data: null, error: { code: '42501', message: 'not authorized' } }) }) }) }));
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
  h.rpc.mockImplementation(() => ({ order: () => ({ order: () => ({ range: () => Promise.resolve({ data: [], error: null }) }) }) }));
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

it('shares every page rather than truncating the project result', async () => {
  h.rpc.mockReset();
  const rows = Array.from({ length: 1001 }, (_, i) => ({ source: 'equipment_usage', record_id: `e${i}`, amount: '1.00', currency: 'USD' }));
  h.rpc.mockImplementation(() => ({ order: () => ({ order: () => ({ range: (from: number, to: number) => Promise.resolve({ data: rows.slice(from, to + 1), error: null }) }) }) }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const read = projectCostRead(client, 'org', 'viewer', 'Finance', 'open');
  expect(await read('p')).toHaveLength(1001);
  expect(await read('p')).toHaveLength(1001);
  expect(h.rpc).toHaveBeenCalledTimes(2);
});

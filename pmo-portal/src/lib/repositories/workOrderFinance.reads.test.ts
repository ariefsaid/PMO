import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  orders: vi.fn(), billing: vi.fn(), money: vi.fn(), finances: vi.fn(), plans: vi.fn(), split: vi.fn(),
}));
vi.mock('@/src/lib/db/workOrders', () => ({ listProjectWorkOrders: h.orders }));
vi.mock('@/src/lib/db/workOrderBilling', () => ({ listWorkOrderBilling: h.billing }));
vi.mock('@/src/lib/db/revenue', () => ({ getProjectFinances: h.finances }));
vi.mock('@/src/lib/db/workOrderFinance', () => ({
  listProjectCostAmounts: h.money, listProjectPlanLines: h.plans, getSharedSplit: h.split,
}));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: {} }));

import { workOrderFinanceRepository } from './workOrderFinance';

beforeEach(() => {
  vi.resetAllMocks();
  h.billing.mockResolvedValue([]);
  h.money.mockResolvedValue([]);
  h.finances.mockResolvedValue(null);
  h.plans.mockResolvedValue([]);
  h.split.mockResolvedValue(null);
});

it('starts plan and split reads as soon as cost access resolves, without waiting for unrelated reads', async () => {
  let releaseOrders!: (orders: never[]) => void;
  let releaseBilling!: (billing: never[]) => void;
  let releaseFinances!: (finances: null) => void;
  h.orders.mockReturnValue(new Promise((resolve) => { releaseOrders = resolve; }));
  h.billing.mockReturnValue(new Promise((resolve) => { releaseBilling = resolve; }));
  h.finances.mockReturnValue(new Promise((resolve) => { releaseFinances = resolve; }));
  const result = workOrderFinanceRepository.projectPlanVsActual('p1');
  try {
    await vi.waitFor(() => expect(h.plans).toHaveBeenCalledExactlyOnceWith('p1'));
    expect(h.split).toHaveBeenCalledExactlyOnceWith('p1');
  } finally {
    releaseOrders([]);
    releaseBilling([]);
    releaseFinances(null);
    await result;
  }
});

it('never reads plan or split when the cost read is refused', async () => {
  h.orders.mockResolvedValue([]);
  h.money.mockRejectedValue({ code: '42501' });
  const result = await workOrderFinanceRepository.projectPlanVsActual('p1');
  expect(h.plans).not.toHaveBeenCalled();
  expect(h.split).not.toHaveBeenCalled();
  expect(result.plans).toEqual([]);
  expect(result.split).toBeNull();
});

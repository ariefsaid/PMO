import { beforeEach, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const h = vi.hoisted(() => ({ role: 'Project Manager', labour: undefined as unknown, financeReads: [] as unknown[], namesEnabled: [] as boolean[], costEnabled: [] as unknown[], lines: [] as unknown[], carriedEnabled: [] as unknown[], claims: [] as unknown[], carried: [] as unknown[], carriedError: false }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await import('@/src/auth/policy');
  return { usePermission: () => (action: never, entity: never) => can(action, entity, { realRole: h.role as never }) };
});
const settled = (data: unknown) => ({ data, isPending: false, isError: false, refetch: vi.fn() });
vi.mock('@/src/hooks/useOrgQuery', () => ({ useOrgQuery: (key: unknown[], _fn: unknown, o: { enabled: boolean }) => {
  if (key[2] === 'cost-lines') { h.costEnabled.push(o.enabled); return settled(h.lines); }
  if (key[2] === 'carried-claims') { h.carriedEnabled.push(o.enabled); return h.carriedError ? { data: undefined, isPending: false, isError: true, refetch: vi.fn() } : settled(h.carried); }
  if (key[2] === 'budget-records') return settled(h.claims);
  return settled([]);
} }));
vi.mock('@/src/hooks/useProcurements', () => ({ useProjectProcurements: () => settled([]) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrderNames: (_: string, enabled: boolean) => { h.namesEnabled.push(enabled); return settled([{ id: 'w1', wo_number: 'WO-1', title: 'Quay' }]); } }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));
vi.mock('@/src/hooks/useProjectFinances', () => ({ useProjectFinances: (_: string, o: unknown) => { h.financeReads.push(o); return { data: { actuals: { labour: h.labour } } }; } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {} }));
vi.mock('@/src/lib/repositories/workOrderFinance', () => ({ workOrderFinanceRepository: {} }));
import { useBudgetSpendingRecords } from './useBudgetSpendingRecords';

const line = (over: object) => ({ source: 'timesheet_entry', recordId: null, workOrderId: 'w1', currency: 'IDR', amount: '100.00', reason: 'counted', quantity: null, ...over });
beforeEach(() => {
  h.role = 'Project Manager'; h.labour = undefined; h.financeReads = []; h.namesEnabled = []; h.costEnabled = []; h.carriedEnabled = []; h.claims = []; h.carried = []; h.carriedError = false;
  h.lines = [line({}), line({ workOrderId: null, amount: '5.00' }), line({ amount: '30.00', beforeStart: true }), line({ amount: null, currency: null, reason: 'hours-only', quantity: 6, beforeStart: true })];
});

it('while labour is not counted has no labour and asks for nothing new', () => {
  const { result } = renderHook(() => useBudgetSpendingRecords('p1', 'Labor', true));
  expect(result.current.labour).toBeNull();
  expect(h.namesEnabled).toEqual([false]);
  expect(h.financeReads).toEqual([{ enabled: false }]);
});

it('gives a Project Manager the labour by work order, and the earlier labour with its hours', () => {
  h.labour = { from: '2026-10-01', amount: '105.00', hours: '20', unpriced_hours: '2.5', unknown: false };
  const { result } = renderHook(() => useBudgetSpendingRecords('p1', 'Labor', true));
  expect(result.current.labour).toEqual({
    from: '2026-10-01', unknown: false, unpricedHours: 2.5, amount: 105, currency: 'IDR',
    orders: [{ id: 'w1', name: 'WO-1 · Quay', href: '/work-orders/w1', amount: 100 }, { id: null, name: null, href: null, amount: 5 }],
    earlier: { hours: 6, unpricedHours: 0, amount: '30.00', currency: 'IDR' },
  });
  expect(result.current.time).toEqual([]);
});

it('takes the total and the currency from the finances when the cost lines say nothing', () => {
  h.labour = { from: '2026-10-01', amount: '105.00', hours: '20', unpriced_hours: '0', unknown: false };
  h.lines = [];
  expect(renderHook(() => useBudgetSpendingRecords('p1', 'Labor', true)).result.current.labour).toMatchObject({ amount: 105, currency: 'IDR', orders: [] });
});

it('keeps every other category as it is, and the time cost apart while labour is not counted', () => {
  h.role = 'Finance';
  h.lines = [line({ recordId: 't1' })];
  expect(renderHook(() => useBudgetSpendingRecords('p1', 'Labor', true)).result.current.time).toHaveLength(1);
  h.labour = { from: '2026-10-01', amount: '105.00', hours: '20', unpriced_hours: '0', unknown: false };
  expect(renderHook(() => useBudgetSpendingRecords('p1', 'Labor', true)).result.current.time).toEqual([]);
  expect(renderHook(() => useBudgetSpendingRecords('p1', 'Materials', true)).result.current.labour).toBeNull();
});

it('lists a paid claim without the part that a counted purchase carries, and reads that part only when Spent is built from PMO records', () => {
  h.role = 'Finance';
  h.claims = [{ id: 'c1', kind: 'claim', title: 'Bolts', budget_category: 'Materials', amount: 100, currency: 'IDR', status: 'Paid', claimant: null }];
  h.carried = [{ claim_id: 'c1', amount: '40.00' }];
  expect(renderHook(() => useBudgetSpendingRecords('p1', 'Materials', true)).result.current.records.map((r) => r.amount)).toEqual([60]);
  expect(h.carriedEnabled).toEqual([true]);
  expect(renderHook(() => useBudgetSpendingRecords('p1', 'Materials', false)).result.current.records.map((r) => r.amount)).toEqual([100]);
  expect(h.carriedEnabled).toEqual([true, false]);
});

it('reports an error, and lists no full claim, when the carried read is refused', () => {
  h.role = 'Finance';
  h.claims = [{ id: 'c1', kind: 'claim', title: 'Bolts', budget_category: 'Materials', amount: 100, currency: 'IDR', status: 'Paid', claimant: null }];
  h.carriedError = true;
  const { result } = renderHook(() => useBudgetSpendingRecords('p1', 'Materials', true));
  expect(result.current.isError).toBe(true);
  expect(result.current.records).toEqual([]);
});

it('does not read the carried part for a person the page shows no money to', () => {
  h.role = 'Engineer';
  renderHook(() => useBudgetSpendingRecords('p1', 'Materials', true));
  expect(h.carriedEnabled).toEqual([false]);
});

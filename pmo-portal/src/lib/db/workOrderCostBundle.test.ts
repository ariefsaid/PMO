import { expect, it, vi } from 'vitest';
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc } }));
import { readWorkOrderCostBundle, bundleCostAmounts, bundleIdleCost, bundlePerformance } from './workOrderCostBundle';

const row = { source: 'equipment_usage', record_id: 'e', project_id: 'p', work_order_id: 'w', discipline_id: null, occurred_on: null, reference: null, currency: 'USD', amount: '123.45', reason: 'counted', quantity: null, quantity_unit: null, person_id: null };
const response = { costAmounts: { data: [row], error: null }, idleCost: { data: [], error: null, skipped: false }, performance: { data: { enabled: false }, error: null, skipped: false } };
it('uses the gated bundle once and preserves each consumer’s response', async () => {
  rpc.mockResolvedValue({ data: response, error: null });
  const bundle = await readWorkOrderCostBundle('p', { idle: true, performance: true });
  expect(rpc).toHaveBeenCalledExactlyOnceWith('work_order_cost_tab_bundle', { p_project_id: 'p', p_include_idle: true, p_include_performance: true });
  expect(bundleCostAmounts(bundle)).toMatchObject([row]);
  expect(bundleIdleCost(bundle)).toEqual([]);
  expect(bundlePerformance(bundle).enabled).toBe(false);
});
it('keeps one section refusal separate from the other results and preserves error details', () => {
  const bundle = { ...response, idleCost: { data: null, error: { code: '42501', message: 'denied', details: 'detail', hint: null }, skipped: false } };
  expect(bundleCostAmounts(bundle)).toMatchObject([row]);
  expect(() => bundleIdleCost(bundle)).toThrowError(expect.objectContaining({ code: '42501', message: 'denied', details: 'detail' }));
  expect(bundlePerformance(bundle).enabled).toBe(false);
});
it('fails closed on a skipped or malformed section without fabricating an amount', () => {
  expect(() => bundleIdleCost({ ...response, idleCost: { data: null, error: null, skipped: true } })).toThrow();
  expect(() => bundleCostAmounts({ ...response, costAmounts: { data: null, error: null } })).toThrow();
});
it('keeps all cost rows even when the bundle contains more than a page', () => {
  const rows = Array.from({ length: 1001 }, (_, i) => ({ ...row, record_id: String(i) }));
  expect(bundleCostAmounts({ ...response, costAmounts: { data: rows, error: null } })).toHaveLength(1001);
});

it('does not turn a performance failure into an idle or cost failure', () => {
  const bundle = { ...response, performance: { data: null, error: { code: 'P0002', message: 'project not found', details: null }, skipped: false } };
  expect(bundleCostAmounts(bundle)[0].amount).toBe('123.45');
  expect(bundleIdleCost(bundle)).toEqual([]);
  expect(() => bundlePerformance(bundle)).toThrowError(expect.objectContaining({ code: 'P0002' }));
});

it('keeps a refused cost section independent of disabled downstream sections', () => {
  const bundle = { ...response, costAmounts: { data: null, error: { code: '42501', message: 'denied', details: null } } };
  expect(() => bundleCostAmounts(bundle)).toThrowError(expect.objectContaining({ code: '42501' }));
  expect(bundleIdleCost(bundle)).toEqual([]);
  expect(bundlePerformance(bundle).enabled).toBe(false);
});

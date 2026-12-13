import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as Array<[string, ...unknown[]]>, result: { data: [] as unknown[], error: null as null | { message: string } } }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: (table: string) => {
  h.calls.push(['from', table]);
  const builder: Record<string, unknown> = {};
  for (const op of ['select', 'eq', 'order', 'range']) builder[op] = (...args: unknown[]) => { h.calls.push([op, ...args]); return builder; };
  builder.then = (resolve: (value: unknown) => unknown) => resolve(h.result);
  return builder;
} } }));
import { listCataloguePage } from './rateCatalogue';

beforeEach(() => { h.calls.length = 0; h.result = { data: [], error: null }; });
it('bounds both the item page and each item rate history in the request', async () => {
  h.result.data = Array.from({ length: 21 }, (_, i) => ({ id: String(i), rates: Array.from({ length: 11 }, (_, j) => ({ item_id: String(i), variant_id: 'v', rate: '120', effective_from: `2026-01-${String(j + 1).padStart(2, '0')}` })) }));
  const page = await listCataloguePage('p1', 1, 2);
  expect(h.calls).toContainEqual(['eq', 'project_id', 'p1']);
  expect(h.calls).toContainEqual(['range', 20, 40]);
  expect(h.calls).toContainEqual(['range', 20, 30, { referencedTable: 'rates' }]);
  expect(page.items).toHaveLength(20);
  expect(page.rates).toHaveLength(200);
  expect(page.rates[0].rate).toBe(120);
  expect(page.hasMoreItems).toBe(true);
  expect(page.hasMoreRates).toBe(true);
});
it('propagates query failures', async () => {
  h.result.error = { message: 'Unavailable' };
  await expect(listCataloguePage('p1', 0, 0)).rejects.toThrow('Unavailable');
});

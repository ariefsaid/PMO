import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as Array<[string, ...unknown[]]>, result: { data: [] as unknown[], error: null as null | { message: string; code?: string }, count: 0 as number | null } }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: (table: string) => {
  h.calls.push(['from', table]);
  const builder: Record<string, unknown> = {};
  for (const op of ['select', 'eq', 'order', 'range', 'or']) builder[op] = (...args: unknown[]) => { h.calls.push([op, ...args]); return builder; };
  builder.then = (resolve: (value: unknown) => unknown) => resolve(h.result);
  return builder;
} } }));
import { catalogueSearchFilter, listCataloguePage } from './rateCatalogue';

beforeEach(() => { h.calls.length = 0; h.result = { data: [], error: null, count: 0 }; });
const callIndex = (op: string) => h.calls.findIndex((c) => c[0] === op);

it('bounds both the item page and each item rate history in the request, newest rate first, with an exact count', async () => {
  h.result.data = Array.from({ length: 20 }, (_, i) => ({ id: String(i), rates: Array.from({ length: 11 }, (_, j) => ({ item_id: String(i), variant_id: 'v', rate: '120', effective_from: `2026-01-${String(j + 1).padStart(2, '0')}` })) }));
  h.result.count = 45;
  const page = await listCataloguePage('p1', 1, 2);
  expect(h.calls).toContainEqual(['eq', 'project_id', 'p1']);
  expect(h.calls.find((c) => c[0] === 'select')?.[2]).toEqual({ count: 'exact' });
  expect(h.calls).toContainEqual(['range', 20, 39]);
  expect(h.calls).toContainEqual(['range', 20, 30, { referencedTable: 'rates' }]);
  expect(h.calls).toContainEqual(['order', 'effective_from', { referencedTable: 'rates', ascending: false }]);
  expect(page.items).toHaveLength(20);
  expect(page.rates).toHaveLength(200);
  expect(page.rates[0].rate).toBe(120);
  expect(page.total).toBe(45);
  expect(page.hasMoreItems).toBe(true);
  expect(page.hasMoreRates).toBe(true);
  expect(page.itemsWithMoreRates).toHaveLength(20);
});

it('filters on the server before the range, so an item on page 3 is found and counted', async () => {
  h.result.data = [{ id: 'far', item_code: 'Z-90', description: 'Black sand', rates: [] }];
  h.result.count = 1;
  const page = await listCataloguePage('p1', 0, 0, 'black sand');
  const or = h.calls.find((c) => c[0] === 'or');
  expect(or?.[1]).toBe('item_code.ilike."%black sand%",and(description.ilike."%black%",description.ilike."%sand%")');
  expect(callIndex('or')).toBeLessThan(callIndex('range'));
  expect(page.items.map((i) => i.id)).toEqual(['far']);
  expect(page.total).toBe(1);
  expect(page.hasMoreItems).toBe(false);
  expect(page.itemsWithMoreRates).toEqual([]);
});

it('reads without an or filter when there is no text', async () => {
  await listCataloguePage('p1', 0, 0, '   ');
  expect(h.calls.some((c) => c[0] === 'or')).toBe(false);
});

it('escapes the typed text the way the people search does', () => {
  expect(catalogueSearchFilter('50%_a"b*')).toBe('item_code.ilike."%50\\\\%\\\\_a\\"b%",and(description.ilike."%50\\\\%\\\\_a\\"b%")');
  expect(catalogueSearchFilter('  *  ')).toBeNull();
});

it('refuses an unresolved count instead of showing an empty catalogue', async () => {
  h.result.count = null;
  await expect(listCataloguePage('p1', 0, 0)).rejects.toThrow('could not be resolved');
});

it('propagates query failures', async () => {
  h.result.error = { message: 'Unavailable' };
  await expect(listCataloguePage('p1', 0, 0)).rejects.toThrow('Unavailable');
});

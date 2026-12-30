import { beforeEach, describe, expect, it, vi } from 'vitest';

/** #3591: the palette's two delivery searches. One exact-number read and one bounded contains read per type, sent together. */
const h = vi.hoisted(() => {
  type Call = { table: string; select: string; ilike: [string, string][]; or: string[]; order: string[]; limit: number };
  const calls: Call[] = [];
  const answer = { exact: [] as unknown[], matching: [] as unknown[], error: null as unknown };
  const from = vi.fn((table: string) => {
    const call: Call = { table, select: '', ilike: [], or: [], order: [], limit: 0 };
    calls.push(call);
    const q = {
      select: (columns: string) => { call.select = columns; return q; },
      ilike: (column: string, pattern: string) => { call.ilike.push([column, pattern]); return q; },
      or: (filter: string) => { call.or.push(filter); return q; },
      order: (column: string) => { call.order.push(column); return q; },
      limit: (n: number) => { call.limit = n; return q; },
      then: (resolve: (v: unknown) => unknown) => resolve({ data: answer.error ? null : call.or.length ? answer.matching : answer.exact, error: answer.error }),
    };
    return q;
  });
  return { calls, answer, from };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));

import { DELIVERY_SEARCH_LIMIT, searchMaterialRequestHits, searchWorkOrderHits } from './deliveryRecordSearch';
import { REFERENCE_SEARCH_LIMIT } from './recordReferenceSearch';

beforeEach(() => {
  h.calls.length = 0;
  h.answer.exact = [];
  h.answer.matching = [];
  h.answer.error = null;
});

describe('searchWorkOrderHits (#3591)', () => {
  it('asks the server for the number and the title, bounded like the other record search', async () => {
    await searchWorkOrderHits('wo-12');
    expect(DELIVERY_SEARCH_LIMIT).toBe(REFERENCE_SEARCH_LIMIT);
    expect(h.calls.map((c) => c.table)).toEqual(['work_orders', 'work_orders']);
    const [exact, matching] = h.calls;
    expect(exact.ilike).toEqual([['wo_number', 'wo-12']]);
    expect(exact.limit).toBe(DELIVERY_SEARCH_LIMIT);
    expect(matching.or).toEqual(['wo_number.ilike."%wo-12%",title.ilike."%wo-12%"']);
    expect(matching.limit).toBe(DELIVERY_SEARCH_LIMIT + 1);
    for (const call of h.calls) expect(call.select).toBe('id, wo_number, title');
  });

  it('puts the exact number first, once, even when newer matches fill the page', async () => {
    h.answer.exact = [{ id: 'old', wo_number: 'WO-1', title: 'Old order' }];
    h.answer.matching = Array.from({ length: 9 }, (_, i) => ({ id: `n${i}`, wo_number: `WO-1${i}`, title: `New ${i}` }));
    const page = await searchWorkOrderHits('wo-1');
    expect(page.items).toHaveLength(DELIVERY_SEARCH_LIMIT);
    expect(page.items[0]).toEqual({ id: 'old', number: 'WO-1', title: 'Old order' });
    expect(page.hasMore).toBe(true);

    h.answer.matching = [{ id: 'old', wo_number: 'WO-1', title: 'Old order' }];
    expect(await searchWorkOrderHits('wo-1')).toEqual({ items: [{ id: 'old', number: 'WO-1', title: 'Old order' }], hasMore: false });
  });

  it('treats typed wildcards as text', async () => {
    await searchWorkOrderHits('50%_a');
    expect(h.calls[0].ilike).toEqual([['wo_number', '50\\%\\_a']]);
    expect(h.calls[1].or[0]).not.toContain('"%50%_a%"');
  });

  it('a failed read throws and is never an empty answer', async () => {
    h.answer.error = { message: 'denied', code: '42501' };
    await expect(searchWorkOrderHits('wo-1')).rejects.toMatchObject({ code: '42501' });
  });
});

describe('searchMaterialRequestHits (#3591)', () => {
  it('asks the server for the request number and the title of its work order', async () => {
    h.answer.matching = [{ id: 'r1', number: 'MR-7', work_order: { title: 'East slab' } }, { id: 'r2', number: 'MR-8', work_order: null }];
    const page = await searchMaterialRequestHits('slab');
    expect(h.calls.map((c) => c.table)).toEqual(['material_requests', 'material_requests']);
    const [exact, matching] = h.calls;
    expect(exact.ilike).toEqual([['number', 'slab']]);
    expect(matching.ilike).toEqual([['title_match.title', '%slab%']]);
    expect(matching.or).toEqual(['number.ilike."%slab%",title_match.not.is.null']);
    expect(matching.limit).toBe(DELIVERY_SEARCH_LIMIT + 1);
    expect(page).toEqual({ items: [{ id: 'r1', number: 'MR-7', title: 'East slab' }, { id: 'r2', number: 'MR-8', title: 'MR-8' }], hasMore: false });
  });
});

// The narrow read a screen uses to show an order's number: id, wo_number and title only, no joins, no eligibility lookup.
import { describe, it, expect, vi } from 'vitest';

const h = vi.hoisted(() => ({ selects: [] as string[], eqs: [] as Array<[string, string]>, ins: [] as Array<[string, string[]]>, rows: [] as Array<Record<string, unknown>> }));
vi.mock('@/src/lib/supabase/client', () => {
  const b: Record<string, unknown> = {
    select: (c: string) => { h.selects.push(c); return b; },
    eq: (c: string, v: string) => { h.eqs.push([c, v]); return b; },
    in: (c: string, v: string[]) => { h.ins.push([c, v]); return b; },
    order: () => b, gt: () => b, limit: () => b,
    then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve({ data: h.rows, error: null }).then(resolve, reject),
  };
  return { supabase: { from: () => b, rpc: () => { throw new Error('no rpc for a name read'); } } };
});

import { listProjectWorkOrderNames, listWorkOrderNumbersByIds } from './workOrders';

describe('listProjectWorkOrderNames', () => {
  it('reads id, wo_number and title of one project and nothing else', async () => {
    h.rows = [{ id: 'o1', wo_number: 'WO-1', title: 'Pile cap' }];
    const out = await listProjectWorkOrderNames('p1');
    expect(h.selects).toEqual(['id, wo_number, title']);
    expect(h.eqs).toEqual([['project_id', 'p1']]);
    expect(out).toEqual([{ id: 'o1', wo_number: 'WO-1', title: 'Pile cap' }]);
  });
});

describe('listWorkOrderNumbersByIds', () => {
  it('reads id and wo_number of the asked orders only, and asks nothing for no ids', async () => {
    h.selects.length = 0;
    expect(await listWorkOrderNumbersByIds([])).toEqual([]);
    expect(h.selects).toEqual([]);
    h.rows = [{ id: 'o1', wo_number: 'WO-1' }];
    expect(await listWorkOrderNumbersByIds(['o1', 'o2'])).toEqual([{ id: 'o1', wo_number: 'WO-1' }]);
    expect(h.selects).toEqual(['id, wo_number']);
    expect(h.ins).toEqual([['id', ['o1', 'o2']]]);
  });
});

import { describe, expect, it, vi, beforeEach } from 'vitest';

/** The People register read starts its later pages together, in the same order, instead of one after another. */
const h = vi.hoisted(() => ({ ranges: [] as number[][], inflight: 0, maxInflight: 0, selectOpts: [] as unknown[] }));

const mk = () => {
  const q: Record<string, unknown> = {};
  let range: number[] = [0, 0];
  let opts: unknown;
  for (const op of ['is', 'not', 'order']) q[op] = () => q;
  q.select = (_c: string, o?: unknown) => { opts = o; h.selectOpts.push(o); return q; };
  q.range = (a: number, b: number) => { range = [a, b]; h.ranges.push([a, b]); return q; };
  q.then = (res: (v: unknown) => unknown) => {
    h.inflight++; h.maxInflight = Math.max(h.maxInflight, h.inflight);
    const n = Math.min(1000, 2500 - range[0]);
    const data = Array.from({ length: n }, (_, i) => ({ id: `p${range[0] + i}` }));
    return new Promise((r) => setTimeout(r, 5)).then(() => { h.inflight--; return { data, error: null, count: opts ? 2500 : null }; }).then(res);
  };
  return q;
};
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: () => mk() } }));

import { listPeople } from '../people';

describe('listPeople page scan', () => {
  beforeEach(() => { h.ranges = []; h.inflight = 0; h.maxInflight = 0; h.selectOpts = []; });
  it('reads the later pages together and keeps the row order', async () => {
    const rows = (await listPeople('all')) as unknown as Array<{ id: string }>;
    expect(rows).toHaveLength(2500);
    expect(rows[0]!.id).toBe('p0');
    expect(rows[2499]!.id).toBe('p2499');
    expect(h.maxInflight).toBe(2);
  });
});

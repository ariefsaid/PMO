import { beforeEach, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const h = vi.hoisted(() => ({ boundaryReads: 0, rows: Array.from({ length: 5100 }, (_, i) => ({ id: String(i).padStart(5, '0'), status: 'Ordered' })) }));
vi.mock('@/src/lib/supabase/client', () => ({
  supabase: {
    rpc: vi.fn(),
    from: () => {
      let after: string | null = null;
      let upper: string | null = null;
      let limit = 1000;
      let offset: number | null = null;
      let count: string | undefined;
      const q = {
        select: (_selection: string, options?: { count?: string }) => { count = options?.count; return q; },
        order: () => q,
        eq: () => q,
        gt: (_column: string, value: string) => { after = value; return q; },
        lte: (_column: string, value: string) => { upper = value; return q; },
        limit: (n: number) => { limit = n; return q; },
        range: (from: number) => { offset = from; h.boundaryReads++; return q; },
        then: (resolve: (value: unknown) => unknown) => {
          const matching = h.rows.filter((row) => (!after || row.id > after) && (!upper || row.id <= upper));
          const data = offset === null ? matching.slice(0, limit) : matching.slice(offset, offset + 1);
          return Promise.resolve({ data, error: null, count: count === 'exact' ? h.rows.length : 1000 }).then(resolve);
        },
      };
      return q;
    },
  },
}));

import { listProcurements, listProcurementsByVendor } from './procurements';

beforeEach(() => { h.boundaryReads = 0; });

it('splits a large company list into parallel ranges even when the planner underestimates it', async () => {
  const rows = await listProcurements({ withRefs: true, withSharedDetails: true });
  expect(rows.map((row) => row.id)).toEqual(h.rows.map((row) => row.id));
  expect(h.boundaryReads).toBeGreaterThan(0);
});

it('#3635 E03-REQ-05: 1,001 supplier purchases take their commitments in two set calls, 1,000 ids and 1 id', async () => {
  const { supabase } = await import('@/src/lib/supabase/client');
  // ponytail: loose mock type; the generated rpc overloads exceed the checker's depth.
  const rpc = (supabase.rpc as unknown as Mock).mockReset().mockResolvedValue({ data: [], error: null });
  const saved = h.rows;
  h.rows = saved.slice(0, 1001);
  try {
    const rows = await listProcurementsByVendor('v1');
    expect(rows).toHaveLength(1001);
    expect(rpc.mock.calls.map(([fn, args]) => [fn, (args as { p_ids: string[] }).p_ids.length])).toEqual([['procurement_open_commitments', 1000], ['procurement_open_commitments', 1]]);
  } finally { h.rows = saved; }
});

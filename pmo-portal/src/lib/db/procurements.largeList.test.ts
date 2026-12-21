import { beforeEach, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

const h = vi.hoisted(() => ({ signals: [] as AbortSignal[], boundaryReads: 0, rows: Array.from({ length: 5100 }, (_, i) => ({ id: String(i).padStart(5, '0'), status: 'Ordered' })) }));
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
        abortSignal: (signal: AbortSignal) => { h.signals.push(signal); return q; },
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

import { listProcurements, listProcurementsByVendor, listProcurementsByProject } from './procurements';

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

it('sends the same cancel signal to purchase range probes and every page', async () => {
  const { signal } = new AbortController();
  h.signals.length = 0;
  await listProcurements({ withSharedDetails: true, signal });
  expect(h.signals.length).toBeGreaterThanOrEqual(Math.ceil(h.rows.length / 1000) + h.boundaryReads);
  expect(h.signals.every(item => item === signal)).toBe(true);
});

it('starts no company, project or supplier pages after cancellation', async () => {
  const signal = AbortSignal.abort();
  await expect(listProcurements({ signal })).rejects.toMatchObject({ name: 'AbortError' });
  await expect(listProcurementsByProject('p', signal)).rejects.toMatchObject({ name: 'AbortError' });
  await expect(listProcurementsByVendor('v', signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(h.boundaryReads).toBe(0);
});

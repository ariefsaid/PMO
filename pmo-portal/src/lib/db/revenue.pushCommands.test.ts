// Receipt push-command reads: the 100-id groups start together, so a long list pays one round trip, not one per group.
// 196 ids in one address (8,241 characters) were refused by the gateway, and the payments list never loaded.
import { describe, it, expect, vi } from 'vitest';

const h = vi.hoisted(() => ({ outboxIds: [] as string[][], release: [] as Array<() => void>, rows: [] as Array<Record<string, unknown>> }));

vi.mock('@/src/lib/supabase/client', () => {
  const builder = (table: string) => {
    let ids: string[] = [];
    const b: Record<string, unknown> = {
      select: () => b, eq: () => b, is: () => b, or: () => b, order: () => b, range: () => b, gt: () => b, limit: () => b,
      in: (column: string, values: string[]) => { if (column === 'pmo_record_id') ids = values; return b; },
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
        if (table === 'incoming_payments') return Promise.resolve({ data: h.rows, error: null }).then(resolve, reject);
        h.outboxIds.push(ids);
        return new Promise<void>((open) => h.release.push(open)).then(() => ({ data: [], error: null })).then(resolve, reject);
      },
    };
    return b;
  };
  return { supabase: { from: builder } };
});

import { listIncomingPayments } from './revenue';

describe('receipt push commands', () => {
  it('asks for at most 100 receipts per request and starts every group before the first answers', async () => {
    h.rows = Array.from({ length: 201 }, (_, i) => ({ id: `ip-${i}`, status: 'Paid', customer: null, allocations: [] }));
    const done = listIncomingPayments();
    await vi.waitFor(() => expect(h.outboxIds.length).toBe(3));
    expect(h.outboxIds.map((ids) => ids.length)).toEqual([100, 100, 1]);
    h.release.forEach((open) => open());
    expect(await done).toHaveLength(201);
  });
});

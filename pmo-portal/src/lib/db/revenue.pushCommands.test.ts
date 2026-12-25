// Receipt push-command reads: the 500-id groups start together, so a long list pays one round trip, not one per group.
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
  it('starts the second group of 500 receipts before the first answers', async () => {
    h.rows = Array.from({ length: 501 }, (_, i) => ({ id: `ip-${i}`, status: 'Paid', customer: null, allocations: [] }));
    const done = listIncomingPayments();
    await vi.waitFor(() => expect(h.outboxIds.length).toBe(2));
    expect(h.outboxIds.map((ids) => ids.length)).toEqual([500, 1]);
    h.release.forEach((open) => open());
    expect(await done).toHaveLength(501);
  });
});

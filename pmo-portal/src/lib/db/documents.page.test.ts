import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const rows = Array.from({ length: 1205 }, (_, i) => ({ id: String(i).padStart(4, '0'), title: `Document ${String(i).padStart(4, '0')}`, project_id: 'p1' }));
  const calls: { range: number[][]; orders: string[]; counts: unknown[] } = { range: [], orders: [], counts: [] };
  let error: { message: string; code: string } | null = null;
  const from = vi.fn(() => {
    let start = 0, end = 49;
    const q = {
      select: (_columns: string, opts: unknown) => { calls.counts.push(opts); return q; },
      eq: () => q,
      order: (column: string) => { calls.orders.push(column); return q; },
      range: (a: number, b: number) => { start = a; end = b; calls.range.push([a, b]); return q; },
      then: (resolve: (result: unknown) => void) => resolve({ data: rows.slice(start, end + 1), count: rows.length, error }),
    };
    return q;
  });
  return { from, calls, setError: (value: typeof error) => { error = value; } };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));
import { documentRepository } from '@/src/lib/repositories/documents';

describe('project document register pages', () => {
  it('returns the requested second page and the full count in one ordered read', async () => {
    const page = await documentRepository.listPage('p1', { page: 2, pageSize: 50, sort: { key: 'title', dir: 'asc' } });
    expect(page.rows).toHaveLength(50);
    expect(page.rows[0].id).toBe('0050');
    expect(page.rows[49].id).toBe('0099');
    expect(page.total).toBe(1205);
    expect(h.from).toHaveBeenCalledTimes(1);
    expect(h.calls.range).toEqual([[50, 99]]);
    expect(h.calls.orders).toEqual(['title', 'id']);
    expect(h.calls.counts).toEqual([{ count: 'exact' }]);
  });

  it('preserves a read error instead of returning an incomplete page', async () => {
    h.setError({ message: 'read failed', code: 'XX001' });
    try {
      await expect(documentRepository.listPage('p1', { page: 1, pageSize: 50, sort: { key: 'title', dir: 'asc' } }))
        .rejects.toMatchObject({ message: 'read failed', code: 'XX001' });
    } finally {
      h.setError(null);
    }
  });
});

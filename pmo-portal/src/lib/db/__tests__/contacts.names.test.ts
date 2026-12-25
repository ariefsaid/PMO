import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The search palette draws a name and opens a record: it reads two columns, and keeps the name order. */
const h = vi.hoisted(() => ({ selects: [] as string[], keys: [] as unknown[] }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: () => {
  const q: Record<string, unknown> = {};
  q.select = (columns: string) => { h.selects.push(columns); return q; };
  for (const op of ['is', 'order', 'limit', 'gt']) q[op] = () => q;
  q.then = (resolve: (v: unknown) => unknown) => resolve({ data: [{ id: 'b', full_name: 'Budi' }, { id: 'a', full_name: 'Agus' }], error: null });
  return q;
} } }));

import { listContactNames } from '../contacts';

describe('listContactNames', () => {
  beforeEach(() => { h.selects = []; });
  it('reads only id and full_name and orders by name', async () => {
    const rows = await listContactNames();
    expect(h.selects).toEqual(['id, full_name']);
    expect(rows.map((r) => r.full_name)).toEqual(['Agus', 'Budi']);
  });
});

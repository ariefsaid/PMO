// One paged read of id, status, project_id and created_at for all asked projects, newest first within each.
import { describe, it, expect, vi } from 'vitest';

const h = vi.hoisted(() => ({ selects: [] as string[], ins: [] as Array<[string, string[]]>, rows: [] as Array<Record<string, unknown>> }));
vi.mock('@/src/lib/supabase/client', () => {
  const b: Record<string, unknown> = {
    select: (c: string) => { h.selects.push(c); return b; },
    in: (c: string, v: string[]) => { h.ins.push([c, v]); return b; },
    order: () => b, gt: () => b, limit: () => b,
    then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve({ data: h.rows, error: null }).then(resolve, reject),
  };
  return { supabase: { from: () => b } };
});

import { listWorkOrderStatusesByProject } from './workOrders';

describe('listWorkOrderStatusesByProject', () => {
  it('sends one narrow read for all projects and groups newest first, with an empty entry for a project with no order', async () => {
    h.rows = [
      { id: 'o1', status: 'Issued', project_id: 'a', created_at: '2026-01-01' },
      { id: 'o2', status: 'Cancelled', project_id: 'a', created_at: '2026-02-01' },
      { id: 'o3', status: 'Draft', project_id: 'c', created_at: '2026-01-05' },
    ];
    const out = await listWorkOrderStatusesByProject(['a', 'b', 'c']);
    expect(h.selects).toEqual(['id, status, project_id, created_at']);
    expect(h.ins).toEqual([['project_id', ['a', 'b', 'c']]]);
    expect(out).toEqual({ a: [{ id: 'o2', status: 'Cancelled' }, { id: 'o1', status: 'Issued' }], b: [], c: [{ id: 'o3', status: 'Draft' }] });
  });
});

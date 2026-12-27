import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const state = { select: '', rows: [] as unknown[] };
  const q: Record<string, unknown> = {};
  Object.assign(q, {
    select: (cols: string) => { state.select = cols; return q; },
    eq: () => q, is: () => q, order: () => q, range: () => q,
    then: (resolve: (v: unknown) => void) => resolve({ data: state.rows, error: null }),
  });
  return { state, from: vi.fn(() => q) };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));
import { listSubjectDocuments } from './documentExpiry';

describe('listSubjectDocuments', () => {
  it('reads each document with its live type name in the same request', async () => {
    h.state.rows = [
      { id: 'd1', type_id: 't1', type: { name: 'Work permit', archived_at: null } },
      { id: 'd2', type_id: 't2', type: { name: 'Old type', archived_at: '2026-01-01T00:00:00Z' } },
      { id: 'd3', type_id: 't3', type: null },
    ];
    const rows = await listSubjectDocuments('person', 'p1');
    expect(h.from).toHaveBeenCalledTimes(1);
    expect(h.state.select).toContain('type:document_types(name, archived_at)');
    // An archived or unreadable type names nothing, as the live type list did.
    expect(rows).toEqual([
      { id: 'd1', type_id: 't1', type_name: 'Work permit' },
      { id: 'd2', type_id: 't2', type_name: null },
      { id: 'd3', type_id: 't3', type_name: null },
    ]);
  });
});

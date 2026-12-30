import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  let row = { id: 'one', label: 'A', archived_at: null as string | null };
  let filters: [string, unknown][] = [];
  let patch: Record<string, unknown> = {};
  const builder = {
    update: vi.fn((v: Record<string, unknown>) => { patch = v; filters = []; return builder; }),
    eq: vi.fn((key: string, value: unknown) => { filters.push([key, value]); return builder; }),
    is: vi.fn((key: string, value: unknown) => { filters.push([key, value]); return builder; }),
    select: vi.fn(async () => {
      if (!filters.every(([key, value]) => row[key as keyof typeof row] === value)) return { data: [], error: null };
      row = { ...row, ...patch }; return { data: [{ ...row }], error: null };
    }),
  };
  return { builder, from: vi.fn(() => builder), reset: () => { row = { id: 'one', label: 'A', archived_at: null }; }, change: (v: Partial<typeof row>) => { row = { ...row, ...v }; }, row: () => row };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));
import { conditionalListWrite } from './conditionalListWrite';

describe.each(['incident_types', 'safety_list_items', 'dsr_idle_reasons', 'dsr_weather_conditions', 'work_order_types'] as const)('%s conditional list write', (table) => {
  it('rejects a remote change after the read and preserves it', async () => {
    h.reset(); const observed = { ...h.row() }; h.change({ label: 'remote' });
    await expect(conditionalListWrite(table, observed, { label: 'local' })).rejects.toThrow('changed or is no longer writable');
    expect(h.row().label).toBe('remote');
  });
  it('compares an archived timestamp before restoring', async () => {
    h.reset(); h.change({ archived_at: '2026-01-01T00:00:00Z' });
    const observed = { ...h.row() }; h.change({ archived_at: '2026-02-01T00:00:00Z' });
    await expect(conditionalListWrite(table, observed, { archived_at: null })).rejects.toThrow('changed or is no longer writable');
    expect(h.row().archived_at).toBe('2026-02-01T00:00:00Z');
  });
  it('returns the actual postimage and rejects a stale second operation', async () => {
    h.reset(); const observed = { ...h.row() };
    const confirmed = await conditionalListWrite(table, observed, { label: 'B' });
    expect(confirmed.label).toBe('B');
    expect(h.from).toHaveBeenLastCalledWith(table);
    h.change({ label: 'remote' });
    await expect(conditionalListWrite(table, confirmed, { archived_at: '2026-01-01T00:00:00Z' })).rejects.toThrow('changed or is no longer writable');
    expect(h.row().archived_at).toBeNull();
  });
});

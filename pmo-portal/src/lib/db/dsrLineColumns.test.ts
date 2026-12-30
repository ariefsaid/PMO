import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppError } from '@/src/lib/appError';

/** #3952: the organisation's own line columns (migration 3183). The database stamps org_id and refuses a changed type. */
const h = vi.hoisted(() => {
  const result = { value: {} as { data: unknown; error: unknown } };
  const calls: Array<[string, unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const k of ['select', 'order', 'range', 'insert', 'update', 'eq'] as const) builder[k] = (...a: unknown[]) => { calls.push([k, a]); return builder; };
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result.value);
  const from = vi.fn((t: string) => { calls.push(['from', [t]]); return builder; });
  return { from, calls, result };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));
import { listLineColumns, createLineColumn, updateLineColumn, setLineColumnArchived, parseChoices, LINE_COLUMN_LIMIT } from './dsrLineColumns';

beforeEach(() => { h.calls.length = 0; h.result.value = { data: [], error: null }; });

describe('line column reads and writes', () => {
  it('reads every column, archived ones too, in the organisation\'s order', async () => {
    h.result.value = { data: [{ id: 'c1', label: 'Weld', kind: 'number', options: null, sort_order: 1, archived_at: null }], error: null };
    await expect(listLineColumns()).resolves.toEqual([{ id: 'c1', label: 'Weld', kind: 'number', options: null, sort_order: 1, archived_at: null }]);
    expect(h.calls).toContainEqual(['from', ['dsr_line_columns']]);
    expect(h.calls).toContainEqual(['order', ['sort_order']]);
    expect(h.calls.some(([k, a]) => k === 'is' || (k === 'eq' && (a as unknown[])[0] === 'archived_at'))).toBe(false);
  });
  it('creates a column with its type and no organisation (the database stamps it)', async () => {
    await createLineColumn({ label: ' Joint type ', kind: 'choice', options: ['Butt', 'Socket'], sortOrder: 2 });
    expect(h.calls.find(([k]) => k === 'insert')?.[1]).toEqual([{ label: 'Joint type', kind: 'choice', options: ['Butt', 'Socket'], sort_order: 2 }]);
  });
  it('a text or number column carries no options', async () => {
    await createLineColumn({ label: 'Weld', kind: 'number', options: ['x'], sortOrder: 0 });
    expect(h.calls.find(([k]) => k === 'insert')?.[1]).toEqual([{ label: 'Weld', kind: 'number', options: null, sort_order: 0 }]);
  });
  it('an update never sends the type', async () => {
    h.result.value = { data: [{ id: 'c1' }], error: null };
    await updateLineColumn('c1', { label: ' Weld dia ', options: null, sortOrder: 3 });
    expect(h.calls.find(([k]) => k === 'update')?.[1]).toEqual([{ label: 'Weld dia', options: null, sort_order: 3 }]);
  });
  it('an update that changes no row is refused, not shown as saved', async () => {
    h.result.value = { data: [], error: null };
    await expect(setLineColumnArchived('c1', true)).rejects.toBeInstanceOf(AppError);
  });
  it('archives and restores through the archive stamp', async () => {
    h.result.value = { data: [{ id: 'c1' }], error: null };
    await setLineColumnArchived('c1', true);
    await setLineColumnArchived('c1', false);
    const updates = h.calls.filter(([k]) => k === 'update').map(([, a]) => a[0]);
    expect(updates[0]).toMatchObject({ archived_at: expect.any(String) });
    expect(updates[1]).toEqual({ archived_at: null });
  });
  it('a refusal of the database reaches the caller with its code', async () => {
    h.result.value = { data: null, error: { message: 'DSR_COLUMN_LIMIT: an organisation has at most 12 active columns', code: '23514' } };
    await expect(createLineColumn({ label: 'x', kind: 'text', options: null, sortOrder: 0 })).rejects.toBeInstanceOf(AppError);
  });
});

describe('choices typed one per line', () => {
  it('trims, drops blank lines and keeps the order', () => {
    expect(parseChoices(' Butt \n\nSocket\n  \n')).toEqual(['Butt', 'Socket']);
  });
  it('the limit is 12 active columns', () => expect(LINE_COLUMN_LIMIT).toBe(12));
});

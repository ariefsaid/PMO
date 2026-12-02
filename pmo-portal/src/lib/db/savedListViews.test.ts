import { describe, it, expect, vi, beforeEach } from 'vitest';

// A flexible chainable mock of the supabase query builder (the userViews.test.ts pattern): each
// terminal call (the awaited one) resolves the queued result; we assert the recorded calls.
const h = vi.hoisted(() => {
  const result = { value: { data: null as unknown, error: null as unknown } };
  const calls = {
    from: [] as unknown[],
    select: [] as unknown[],
    eq: [] as unknown[],
    order: [] as unknown[],
    limit: [] as unknown[],
    insert: [] as unknown[],
    update: [] as unknown[],
    delete: 0,
    single: 0,
  };
  const builder: Record<string, unknown> = {};
  const chain = (name: keyof typeof calls) => (...args: unknown[]) => {
    if (name === 'delete' || name === 'single') {
      (calls[name] as number)++;
    } else {
      (calls[name] as unknown[]).push(args.length === 1 ? args[0] : args);
    }
    return builder;
  };
  builder.select = chain('select');
  builder.eq = chain('eq');
  builder.order = chain('order');
  builder.limit = chain('limit');
  builder.insert = chain('insert');
  builder.update = chain('update');
  builder.delete = chain('delete');
  builder.single = chain('single');
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result.value);
  const from = vi.fn((table: string) => {
    calls.from.push(table);
    return builder;
  });
  return { from, calls, result };
});

vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));

import {
  listSavedListViews,
  createSavedListView,
  updateSavedListView,
  deleteSavedListView,
  type SavedViewConfig,
} from './savedListViews';
import { AppError } from '@/src/lib/appError';

beforeEach(() => {
  h.from.mockClear();
  for (const k of Object.keys(h.calls) as (keyof typeof h.calls)[]) {
    if (typeof h.calls[k] === 'number') (h.calls[k] as unknown) = 0;
    else (h.calls[k] as unknown[]).length = 0;
  }
  h.result.value = { data: null, error: null };
});

const config: SavedViewConfig = {
  filters: [{ field: 'status', op: 'eq', value: 'active' }],
  sort: [{ field: 'name', direction: 'asc' }],
  group: { field: 'project_id' },
  columns: ['name', 'status'],
  layout: 'table',
};

describe('AC-SLV-001 listSavedListViews', () => {
  it("AC-SLV-001: lists the caller's own views for one list key in save order, never sends org_id/user_id", async () => {
    h.result.value = {
      data: [
        { id: 'v0', list_key: 'projects', name: 'First', config: {}, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
        { id: 'v1', list_key: 'projects', name: 'Second', config: {}, created_at: '2026-02-01T00:00:00Z', updated_at: '2026-02-01T00:00:00Z' },
      ],
      error: null,
    };
    const rows = await listSavedListViews('projects');
    expect(h.calls.from).toEqual(['saved_list_views']);
    // scoped to the one list key — RLS (owner + org) supplies the person and tenancy walls
    expect(h.calls.eq).toContainEqual(['list_key', 'projects']);
    expect(JSON.stringify([h.calls.eq, h.calls.order])).not.toMatch(/org_id|user_id/);
    // save order, stable tiebreak by id, explicitly bounded (FPR-12: PostgREST truncates silently)
    expect(h.calls.order).toContainEqual(['created_at', { ascending: true }]);
    expect(h.calls.order).toContainEqual(['id', { ascending: true }]);
    expect(h.calls.limit).toEqual([200]);
    // the pills apply the config on click: config is selected; org_id/user_id never are
    const cols = String(h.calls.select[0]).split(',');
    expect(cols).toContain('config');
    expect(cols).not.toContain('org_id');
    expect(cols).not.toContain('user_id');
    expect(cols).not.toContain('*');
    expect(rows.map((r) => r.name)).toEqual(['First', 'Second']);
  });

  it('AC-SLV-001: returns [] when supabase returns null data', async () => {
    h.result.value = { data: null, error: null };
    await expect(listSavedListViews('projects')).resolves.toEqual([]);
  });

  it('AC-SLV-001: throws AppError preserving the PG code on a read error', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(listSavedListViews('projects')).rejects.toMatchObject({ message: 'denied', code: '42501' });
    await expect(listSavedListViews('projects')).rejects.toBeInstanceOf(AppError);
  });
});

describe('AC-SLV-001 createSavedListView', () => {
  it('AC-SLV-001: inserts only list_key/name/config, NEVER org_id/user_id, returns the row', async () => {
    h.result.value = {
      data: { id: 'new', list_key: 'projects', name: 'My view', config, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
      error: null,
    };
    const row = await createSavedListView({ listKey: 'projects', name: 'My view', config });
    expect(h.calls.from).toEqual(['saved_list_views']);
    expect(h.calls.insert).toEqual([{ list_key: 'projects', name: 'My view', config }]);
    expect(JSON.stringify(h.calls.insert)).not.toContain('org_id');
    expect(JSON.stringify(h.calls.insert)).not.toContain('user_id');
    expect(h.calls.single).toBe(1);
    expect(row.id).toBe('new');
  });

  it('AC-SLV-002: round-trips the config verbatim (filters, sort, group, columns, layout)', async () => {
    h.result.value = { data: { id: 'new', list_key: 'projects', name: 'X', config, created_at: '', updated_at: '' }, error: null };
    await createSavedListView({ listKey: 'projects', name: 'X', config });
    const payload = h.calls.insert[0] as Record<string, unknown>;
    expect(payload.config).toBe(config);
  });

  it('AC-SLV-006: throws AppError preserving 23505 when the view name already exists on the list', async () => {
    h.result.value = { data: null, error: { message: 'duplicate key value violates unique constraint', code: '23505' } };
    await expect(createSavedListView({ listKey: 'projects', name: 'My view', config })).rejects.toMatchObject({ code: '23505' });
  });

  it('AC-SLV-004: throws AppError preserving 42501 when RLS denies the insert', async () => {
    h.result.value = { data: null, error: { message: 'new row violates row-level security policy', code: '42501' } };
    await expect(createSavedListView({ listKey: 'projects', name: 'My view', config })).rejects.toBeInstanceOf(AppError);
  });
});

describe('AC-SLV-003 updateSavedListView', () => {
  it('AC-SLV-003: renames by id, never sends org_id/user_id, never sends updated_at (the server stamps it), requires the write to land', async () => {
    h.result.value = { data: [{ id: 'v1' }], error: null };
    await updateSavedListView('v1', { name: 'Renamed' });
    expect(h.calls.from).toEqual(['saved_list_views']);
    expect(h.calls.eq).toContainEqual(['id', 'v1']);
    expect(h.calls.select).toContainEqual('id');
    expect(JSON.stringify([h.calls.update, h.calls.eq])).not.toMatch(/org_id|user_id/);
    const payload = h.calls.update[0] as Record<string, unknown>;
    expect(payload.name).toBe('Renamed');
    // updated_at belongs to the saved_list_views_touch_updated_at trigger, never to the client
    expect('updated_at' in payload).toBe(false);
    expect('config' in payload).toBe(false);
  });

  it('AC-SLV-002: re-saves the config verbatim when the patch carries one', async () => {
    h.result.value = { data: [{ id: 'v1' }], error: null };
    await updateSavedListView('v1', { config });
    const payload = h.calls.update[0] as Record<string, unknown>;
    expect(payload.config).toBe(config);
    expect('name' in payload).toBe(false);
  });

  it('AC-SLV-003: throws when the write lands on zero rows (not found / RLS-scoped out)', async () => {
    h.result.value = { data: [], error: null };
    await expect(updateSavedListView('missing', { name: 'X' })).rejects.toMatchObject({ code: '42501' });
  });

  it('AC-SLV-003: throws AppError preserving the PG code on an error', async () => {
    h.result.value = { data: null, error: { message: 'kaboom', code: '42501' } };
    await expect(updateSavedListView('v1', { name: 'X' })).rejects.toMatchObject({ message: 'kaboom', code: '42501' });
  });
});

describe('AC-SLV-003 deleteSavedListView', () => {
  it('AC-SLV-003: deletes by id and requires the write to land', async () => {
    h.result.value = { data: [{ id: 'v1' }], error: null };
    await deleteSavedListView('v1');
    expect(h.calls.from).toEqual(['saved_list_views']);
    expect(h.calls.delete).toBe(1);
    expect(h.calls.eq).toContainEqual(['id', 'v1']);
    expect(h.calls.select).toContainEqual('id');
    expect(JSON.stringify(h.calls)).not.toContain('org_id');
  });

  it('AC-SLV-003: throws when the delete lands on zero rows (not found / RLS-scoped out)', async () => {
    h.result.value = { data: [], error: null };
    await expect(deleteSavedListView('missing')).rejects.toMatchObject({ code: '42501' });
  });

  it('AC-SLV-003: throws AppError preserving the PG code on an error', async () => {
    h.result.value = { data: null, error: { message: 'denied', code: '42501' } };
    await expect(deleteSavedListView('v1')).rejects.toMatchObject({ code: '42501' });
  });
});

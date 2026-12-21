import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppError } from '@/src/lib/appError';

const h = vi.hoisted(() => {
  const result = { value: { data: null as unknown, error: null as unknown } };
  const calls = { from: [] as string[], rpc: [] as Array<[string, unknown]>, select: [] as unknown[], order: [] as unknown[], gt: [] as unknown[], limit: [] as unknown[] };
  const builder: Record<string, unknown> = {};
  const chain = (name: keyof typeof calls) => (...a: unknown[]) => { (calls[name] as unknown[]).push(a.length === 1 ? a[0] : a); return builder; };
  for (const k of ['select', 'order', 'gt', 'limit'] as const) builder[k] = chain(k);
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result.value);
  const from = vi.fn((t: string) => { calls.from.push(t); return builder; });
  const rpc = vi.fn((n: string, a?: unknown) => { calls.rpc.push([n, a]); return Promise.resolve(result.value); });
  return { from, rpc, calls, result };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc } }));

import * as dal from './workOrderCostCategories';
import { workOrderCostCategoryRepository } from '@/src/lib/repositories/workOrderCostCategories';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'c1', org_id: 'org-1', code: 'CIV', name: 'Civil Works',
  archived_at: null as string | null, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...over,
});

beforeEach(() => {
  h.from.mockClear(); h.rpc.mockClear();
  for (const v of Object.values(h.calls)) (v as unknown[]).length = 0;
  h.result.value = { data: null, error: null };
});

describe('MP3.12 cost category read', () => {
  it('reads every column including archived rows, stable by id keyset, sorted by name', async () => {
    h.result.value = {
      data: [
        row({ id: 'c2', code: 'ELE', name: 'Electrical', archived_at: '2026-02-01T00:00:00Z' }),
        row({ id: 'c1', code: 'CIV', name: 'Civil Works' }),
      ],
      error: null,
    };
    const rows = await dal.listWorkOrderCostCategories();
    expect(h.calls.from).toEqual(['work_order_cost_categories']);
    expect(h.calls.select).toEqual(['id, org_id, code, name, archived_at, created_at, updated_at']);
    expect(h.calls.order).toEqual([['id', { ascending: true }]]);
    expect(rows.map((r) => r.id)).toEqual(['c1', 'c2']);
    expect(rows[1].archived_at).toBe('2026-02-01T00:00:00Z');
  });

  it('a failed read throws with its code rather than an empty catalogue', async () => {
    h.result.value = { data: null, error: { message: 'permission denied', code: '42501' } };
    await expect(workOrderCostCategoryRepository.list()).rejects.toMatchObject({ code: '42501' });
  });
});

describe('MP3.12 cost category guarded writes', () => {
  it('create sends only code and name, never org_id, and returns the full row', async () => {
    h.result.value = { data: row({ id: 'c9' }), error: null };
    const created = await workOrderCostCategoryRepository.create({ code: 'CIV', name: 'Civil Works' });
    expect(h.calls.rpc).toEqual([['create_work_order_cost_category', { p_code: 'CIV', p_name: 'Civil Works' }]]);
    expect(created.id).toBe('c9');
    expect(h.calls.from).toEqual([]);
  });

  it('rename sends the exact observed version and never refreshes a stale snapshot', async () => {
    h.result.value = { data: null, error: { message: 'work order cost category changed', code: '40001' } };
    const observed = { id: 'c1', updated_at: '2026-01-01T00:00:00.000001Z' };
    await expect(workOrderCostCategoryRepository.rename(observed, 'Civil')).rejects.toMatchObject({ code: '40001' });
    expect(h.calls.rpc).toEqual([['rename_work_order_cost_category_if_current', {
      p_id: 'c1', p_expected_updated_at: observed.updated_at, p_name: 'Civil',
    }]]);
    expect(h.calls.from).toEqual([]);
  });

  it('rename refuses a missing id or version before sending a request', async () => {
    await expect(dal.renameWorkOrderCostCategory({ id: 'c1', updated_at: '' }, 'Civil')).rejects.toMatchObject({ code: '22023' });
    await expect(dal.renameWorkOrderCostCategory({ id: '', updated_at: 'v1' }, 'Civil')).rejects.toMatchObject({ code: '22023' });
    expect(h.calls.rpc).toEqual([]);
  });

  it('archive and restore send the exact version and boolean state', async () => {
    const observed = { id: 'c1', updated_at: 'v3' };
    h.result.value = { data: row({ updated_at: 'v4', archived_at: '2026-02-01T00:00:00Z' }), error: null };
    await workOrderCostCategoryRepository.archive(observed);
    h.result.value = { data: row({ updated_at: 'v4' }), error: null };
    await workOrderCostCategoryRepository.restore(observed);
    expect(h.calls.rpc).toEqual([
      ['set_work_order_cost_category_archived_if_current', { p_id: 'c1', p_expected_updated_at: 'v3', p_archived: true }],
      ['set_work_order_cost_category_archived_if_current', { p_id: 'c1', p_expected_updated_at: 'v3', p_archived: false }],
    ]);
  });

  it('keeps SQLSTATE codes for refusals and conflicts, including restore 23505', async () => {
    const observed = { id: 'c1', updated_at: 'v1' };
    for (const [code, message] of [
      ['42501', 'only an Admin can manage work order cost categories'],
      ['23505', 'an active work order cost category already uses this code or name'],
      ['P0002', 'work order cost category not found'],
      ['22023', 'name must be 1 to 120 characters'],
    ] as const) {
      h.rpc.mockClear();
      h.calls.rpc.length = 0;
      h.result.value = { data: null, error: { message, code } };
      const err = await workOrderCostCategoryRepository.restore(observed).catch((e) => e);
      expect(err).toBeInstanceOf(AppError);
      expect(err.code).toBe(code);
      expect(h.calls.rpc).toHaveLength(1);
    }
  });

  it('rejects a malformed RPC row instead of returning an untyped object', async () => {
    h.result.value = { data: { id: 'c1' }, error: null };
    await expect(dal.createWorkOrderCostCategory({ code: 'CIV', name: 'Civil' })).rejects.toBeInstanceOf(AppError);
  });
});

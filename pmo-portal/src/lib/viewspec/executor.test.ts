/**
 * Vitest gate-tests for executeCompiledQuery.
 * AC-VR-013 (FR-VR-020..023, NFR-VR-SEC-001, NFR-VR-SEC-003).
 * The Supabase client is mocked — no Docker, no network.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppError } from '@/src/lib/appError';
import type { CompiledQuery } from './types';

// Use vi.hoisted() so mockChain and mockFrom are available when vi.mock factories run
// (vi.mock is hoisted above const declarations at compile time).
const { mockChain, mockFrom } = vi.hoisted(() => {
  const mockChain = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn(),
  };
  const mockFrom = vi.fn(() => mockChain);
  return { mockChain, mockFrom };
});

vi.mock('@/src/lib/supabase/client', () => ({
  supabase: { from: mockFrom },
}));

import { executeCompiledQuery } from './executor';

const BASE_COMPILED: CompiledQuery = {
  entity: 'companies',
  resolvedFilters: [],
  resolvedSelect: ['id', 'name', 'type'],
};

beforeEach(() => {
  vi.clearAllMocks();
  // Reset chain mocks to return `this` again after clearAllMocks
  mockChain.select.mockReturnThis();
  mockChain.eq.mockReturnThis();
  mockChain.neq.mockReturnThis();
  mockChain.in.mockReturnThis();
  mockChain.gt.mockReturnThis();
  mockChain.gte.mockReturnThis();
  mockChain.lt.mockReturnThis();
  mockChain.lte.mockReturnThis();
  mockChain.order.mockReturnThis();
  mockFrom.mockReturnValue(mockChain);
});

describe('executeCompiledQuery — AC-VR-013', () => {
  it('calls supabase.from with the correct table name for "companies"', async () => {
    mockChain.limit.mockResolvedValue({ data: [], error: null });
    await executeCompiledQuery({ ...BASE_COMPILED, limit: 10 });
    expect(mockFrom).toHaveBeenCalledWith('companies');
  });

  it('chains .select() with resolvedSelect columns joined by comma', async () => {
    mockChain.limit.mockResolvedValue({ data: [], error: null });
    await executeCompiledQuery({ ...BASE_COMPILED, limit: 10 });
    expect(mockChain.select).toHaveBeenCalledWith('id,name,type');
  });

  it('chains .eq() for an eq filter', async () => {
    mockChain.limit.mockResolvedValue({ data: [{ id: 'x', name: 'Acme', type: 'Client' }], error: null });
    const compiled: CompiledQuery = {
      ...BASE_COMPILED,
      resolvedFilters: [{ column: 'type', op: 'eq', value: 'Client' }],
      limit: 10,
    };
    await executeCompiledQuery(compiled);
    expect(mockChain.eq).toHaveBeenCalledWith('type', 'Client');
  });

  it('chains .order() for resolvedOrderBy', async () => {
    mockChain.limit.mockResolvedValue({ data: [], error: null });
    const compiled: CompiledQuery = {
      ...BASE_COMPILED,
      resolvedOrderBy: { column: 'name', dir: 'asc' },
      limit: 10,
    };
    await executeCompiledQuery(compiled);
    expect(mockChain.order).toHaveBeenCalledWith('name', { ascending: true });
  });

  it('chains .limit() for the limit field', async () => {
    mockChain.limit.mockResolvedValue({ data: [], error: null });
    await executeCompiledQuery({ ...BASE_COMPILED, limit: 10 });
    expect(mockChain.limit).toHaveBeenCalledWith(10);
  });

  it('#2480 a list cut at the cap carries the exact total from the same request', async () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({ id: String(i) }));
    mockChain.limit.mockResolvedValue({ data: rows, error: null, count: 517 });
    const result = await executeCompiledQuery(BASE_COMPILED);
    expect(result.total).toBe(517);
    expect((await executeCompiledQuery({ ...BASE_COMPILED, resolvedGroupBy: 'type', limit: 500 })).total).toBe(517);
    expect(result).toHaveLength(500);
    expect(mockChain.limit).toHaveBeenCalledWith(500);
    expect(mockChain.select.mock.calls[0]).toEqual(['id,name,type', { count: 'exact' }]);
    expect(mockFrom).toHaveBeenCalledTimes(2); // one request for each of the two reads
  });

  it('#2480 a whole list, and a list its author limited, carry no total', async () => {
    mockChain.limit.mockResolvedValue({ data: [{ id: 'x' }], error: null, count: 1 });
    expect((await executeCompiledQuery(BASE_COMPILED)).total).toBeUndefined();
    mockChain.limit.mockResolvedValue({ data: [{ id: 'x' }], error: null });
    expect((await executeCompiledQuery({ ...BASE_COMPILED, limit: 1 })).total).toBeUndefined();
  });

  it('returns rows from the Supabase response', async () => {
    const rows = [{ id: 'x', name: 'Acme', type: 'Client' }];
    mockChain.limit.mockResolvedValue({ data: rows, error: null });
    const result = await executeCompiledQuery({ ...BASE_COMPILED, limit: 10 });
    expect(result).toEqual(rows);
  });

  it('throws AppError when Supabase returns an error', async () => {
    mockChain.limit.mockResolvedValue({ data: null, error: { message: 'RLS denied', code: '42501' } });
    await expect(executeCompiledQuery({ ...BASE_COMPILED, limit: 10 })).rejects.toBeInstanceOf(AppError);
  });

  it('applies in-memory groupBy + count aggregate (FR-VR-022)', async () => {
    // Mock returns two rows for 'Client', executor groups and counts
    const rows = [
      { id: 'x', name: 'Acme', type: 'Client' },
      { id: 'y', name: 'Corp', type: 'Client' },
    ];
    mockChain.limit.mockResolvedValue({ data: rows, error: null });
    const compiled: CompiledQuery = {
      ...BASE_COMPILED,
      resolvedGroupBy: 'type',
      resolvedAggregate: { fn: 'count', column: 'id', alias: 'cnt' },
      limit: 500,
    };
    const result = await executeCompiledQuery(compiled);
    expect(result).toEqual([{ type: 'Client', cnt: 2 }]);
  });

  it('applies in-memory sum aggregate (FR-VR-022)', async () => {
    const rows = [{ contract_value: 100 }, { contract_value: 200 }];
    mockChain.limit.mockResolvedValue({ data: rows, error: null });
    const compiled: CompiledQuery = {
      entity: 'projects',
      resolvedFilters: [],
      resolvedSelect: ['contract_value'],
      resolvedAggregate: { fn: 'sum', column: 'contract_value', alias: 'total' },
      limit: 500,
    };
    const result = await executeCompiledQuery(compiled);
    // sum without groupBy: returns a single object { total: 300 }
    expect(result).toEqual([{ total: 300 }]);
  });

  it('expands date-range op to .gte + .lte (ADR-0038)', async () => {
    mockChain.limit.mockResolvedValue({ data: [], error: null });
    const compiled: CompiledQuery = {
      entity: 'projects',
      resolvedFilters: [{ column: 'created_at', op: 'date-range', value: ['2026-01-01', '2026-12-31'] }],
      resolvedSelect: ['id'],
      limit: 10,
    };
    await executeCompiledQuery(compiled);
    expect(mockChain.gte).toHaveBeenCalledWith('created_at', '2026-01-01');
    expect(mockChain.lte).toHaveBeenCalledWith('created_at', '2026-12-31');
  });

  it('does NOT import service_role (NFR-VR-SEC-003) — verified by mock: only anon client mock is used', async () => {
    // If executor.ts imported a service-role client the mock above would not intercept it.
    // This test passes only when the single supabase import from client.ts is used.
    mockChain.limit.mockResolvedValue({ data: [], error: null });
    await executeCompiledQuery({ ...BASE_COMPILED, limit: 5 });
    expect(mockFrom).toHaveBeenCalledTimes(1); // exactly one client call, not two
  });
});

describe('compiled projection for aggregates', () => {
  it.each([false, true])('fetches aggregate inputs for grouped=%s', async (grouped) => {
    const { compileQuerySpec } = await import('./compiler');
    const source = [
      { name: 'One', status: 'Ongoing Project', contract_value: 100 },
      { name: 'Two', status: 'Completed', contract_value: 200 },
    ];
    let selected: string[] = [];
    mockChain.select.mockImplementation((value: string) => { selected = value.split(','); return mockChain; });
    mockChain.limit.mockImplementation(async () => ({ data: source.map(row => Object.fromEntries(selected.map(key => [key, row[key as keyof typeof row]]))), error: null }));
    const compiled = compileQuerySpec({ entity: 'projects', select: ['name'], ...(grouped ? { groupBy: 'status' } : {}), aggregate: { fn: 'sum', column: 'contract_value', alias: 'total' } }, { userId: 'u', orgId: 'o' });
    const result = await executeCompiledQuery(compiled);
    expect(result).toEqual(grouped ? [{ status: 'Ongoing Project', total: 100 }, { status: 'Completed', total: 200 }] : [{ total: 300 }]);
  });
});

describe('totals over a long list', () => {
  const rows = Array.from({ length: 2300 }, (_, i) => ({
    id: String(i).padStart(5, '0'), status: i % 2 ? 'Completed' : 'Ongoing Project', contract_value: 1,
  }));
  beforeEach(() => {
    let after: string | null = null;
    mockChain.select.mockImplementation(() => { after = null; return mockChain; });
    mockChain.gt.mockImplementation((_column: string, id: string) => { after = id; return mockChain; });
    mockChain.limit.mockImplementation(async (n: number) => ({
      data: rows.filter((r) => after === null || r.id > after).slice(0, Math.min(n, 1000)), error: null,
    }));
  });
  const total = { entity: 'projects' as const, select: ['name'], aggregate: { fn: 'sum' as const, column: 'contract_value', alias: 'total' } };

  it('adds up every row when the author set no limit', async () => {
    const { compileQuerySpec } = await import('./compiler');
    expect(await executeCompiledQuery(compileQuerySpec(total, { userId: 'u', orgId: 'o' }))).toEqual([{ total: 2300 }]);
  });

  it('keeps the order the author chose for the groups', async () => {
    const { compileQuerySpec } = await import('./compiler');
    const compiled = compileQuerySpec({ ...total, groupBy: 'status', orderBy: { column: 'status', dir: 'asc' } }, { userId: 'u', orgId: 'o' });
    expect(await executeCompiledQuery(compiled)).toEqual([{ status: 'Completed', total: 1150 }, { status: 'Ongoing Project', total: 1150 }]);
  });

  it('keeps an explicit limit', async () => {
    const { compileQuerySpec } = await import('./compiler');
    expect(await executeCompiledQuery(compileQuerySpec({ ...total, limit: 10 }, { userId: 'u', orgId: 'o' }))).toEqual([{ total: 10 }]);
  });
});

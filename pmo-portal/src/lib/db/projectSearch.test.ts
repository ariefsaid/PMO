import { describe, it, expect, vi } from 'vitest';

const { calls, result } = vi.hoisted(() => ({ calls: [] as Array<[string, ...unknown[]]>, result: { data: [] as unknown[], error: null as unknown } }));
vi.mock('@/src/lib/supabase/client', () => {
  const b: Record<string, unknown> = {};
  for (const m of ['select', 'in', 'is', 'or', 'order', 'range', 'limit']) b[m] = (...a: unknown[]) => { calls.push([m, ...a]); return b; };
  b.then = (ok: (v: unknown) => void, no?: (e: unknown) => void) => Promise.resolve(result).then(ok, no);
  return { supabase: { from: () => b } };
});

import { searchProjectPickerOptions, listProjectIdentitiesByIds, PROJECT_SEARCH_PAGE_SIZE } from './projects';

const row = (n: number) => ({ id: `p${n}`, name: `Project ${n}`, short_name: null, code: `C${n}` });

describe('searchProjectPickerOptions (#3553)', () => {
  it('searches name, short name and code on the server, escaped, in a total order, one page at a time', async () => {
    calls.length = 0;
    result.data = [row(1)];
    await searchProjectPickerOptions({ query: '50%_"x', offset: 25 });
    const or = calls.find((c) => c[0] === 'or')![1] as string;
    expect(or).toBe('name.ilike."%50\\\\%\\\\_\\"x%",short_name.ilike."%50\\\\%\\\\_\\"x%",code.ilike."%50\\\\%\\\\_\\"x%"');
    expect(calls.filter((c) => c[0] === 'order').map((c) => c[1])).toEqual(['name', 'id']);
    expect(calls.find((c) => c[0] === 'range')!.slice(1)).toEqual([25, 25 + PROJECT_SEARCH_PAGE_SIZE]);
    expect(calls.some((c) => c[0] === 'is' && c[1] === 'archived_at')).toBe(true);
  });

  it('adds no filter for an empty query and reports hasMore from the one extra row', async () => {
    calls.length = 0;
    result.data = Array.from({ length: PROJECT_SEARCH_PAGE_SIZE + 1 }, (_, i) => row(i));
    const page = await searchProjectPickerOptions({ query: '  ', offset: 0 });
    expect(calls.some((c) => c[0] === 'or')).toBe(false);
    expect(page.rows).toHaveLength(PROJECT_SEARCH_PAGE_SIZE);
    expect(page.hasMore).toBe(true);
  });

  it('narrows to the eligible stages when asked, and defaults to the active scope', async () => {
    calls.length = 0; result.data = []; result.error = null;
    await searchProjectPickerOptions({ query: '', offset: 0, statuses: ['Ongoing Project'] });
    expect(calls.find((c) => c[0] === 'in')!.slice(1)).toEqual(['status', ['Ongoing Project']]);
    calls.length = 0;
    await searchProjectPickerOptions({ query: '', offset: 0 });
    expect((calls.find((c) => c[0] === 'in')![2] as string[]).length).toBeGreaterThan(1);
  });

  it('anyStage keeps every project: no stage and no archive filter', async () => {
    calls.length = 0; result.data = []; result.error = null;
    await searchProjectPickerOptions({ query: 'x', offset: 0, anyStage: true });
    expect(calls.some((c) => c[0] === 'in' || c[0] === 'is')).toBe(false);
  });

  it('reads identity (id, name, short name) of only the named projects, bounded, with no stage filter', async () => {
    calls.length = 0; result.error = null; result.data = [{ id: 'a', name: 'A', short_name: null }];
    expect(await listProjectIdentitiesByIds(['a', 'a', 'b'])).toEqual([{ id: 'a', name: 'A', short_name: null }]);
    expect(calls.find((c) => c[0] === 'select')![1]).toBe('id,name,short_name,project_manager_id');
    expect(calls.find((c) => c[0] === 'in')!.slice(1)).toEqual(['id', ['a', 'b']]);
    expect(calls.some((c) => c[0] === 'is')).toBe(false);
    calls.length = 0;
    expect(await listProjectIdentitiesByIds([])).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('throws on a read error instead of returning an empty page', async () => {
    result.data = [];
    result.error = { message: 'boom', code: 'XX000' };
    await expect(searchProjectPickerOptions({ query: 'a', offset: 0 })).rejects.toBeTruthy();
    result.error = null;
  });
});

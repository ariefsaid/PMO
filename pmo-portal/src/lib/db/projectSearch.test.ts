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

// #3581: the words a person knows, in any order, spread over name, short name and code.
const KEMANG = [
  { id: 'k1', name: 'Kemang Office Tower Phase 1', short_name: null, code: 'KOT-1' },
  { id: 'k2', name: 'Kemang Office Tower Phase 2', short_name: null, code: 'KOT-2' },
  { id: 'k3', name: 'Kemang Residence Tower', short_name: null, code: 'KRT-1' },
  { id: 'm1', name: 'Meridian Steelworks Rooftop', short_name: null, code: 'SP-2401' },
];
/** Applies the recorded `or` filters the way PostgREST would: each call is ANDed, each part ORed, `%word%` contains, case-insensitive. */
const matches = (row: Record<string, unknown>) => calls.filter((c) => c[0] === 'or').every((c) =>
  (c[1] as string).split(/,(?=\w+\.ilike\.)/).some((part) => {
    const [, column, word] = /^(\w+)\.ilike\."%(.*)%"$/.exec(part)!;
    return String(row[column] ?? '').toLowerCase().includes(word.toLowerCase());
  }));
const searchKemang = async (query: string) => {
  calls.length = 0; result.error = null; result.data = KEMANG;
  await searchProjectPickerOptions({ query, offset: 0 });
  result.data = KEMANG.filter(matches);
  return (await searchProjectPickerOptions({ query, offset: 0 })).rows.map((r) => r.code);
};

describe('searchProjectPickerOptions by words (#3581)', () => {
  it('"kemang tower" finds Kemang Office Tower Phase 1, with a word between the two typed words', async () => {
    expect(await searchKemang('kemang tower')).toEqual(expect.arrayContaining(['KOT-1', 'KOT-2', 'KRT-1']));
    expect(await searchKemang('kemang tower')).not.toContain('SP-2401');
  });

  it('a single word and a code behave as before: one filter over name, short name and code', async () => {
    expect(await searchKemang('meridian')).toEqual(['SP-2401']);
    calls.length = 0;
    await searchProjectPickerOptions({ query: 'SP-2401', offset: 0 });
    expect(calls.filter((c) => c[0] === 'or').map((c) => c[1])).toEqual(['name.ilike."%SP-2401%",short_name.ilike."%SP-2401%",code.ilike."%SP-2401%"']);
  });

  it('an exact code comes first, then the whole phrase', async () => {
    expect((await searchKemang('kot-2'))[0]).toBe('KOT-2');
    expect((await searchKemang('residence tower'))[0]).toBe('KRT-1');
  });

  it('keeps at most five words and the same one-page limit', async () => {
    calls.length = 0; result.data = [];
    await searchProjectPickerOptions({ query: 'a b c d e f g', offset: 0 });
    expect(calls.filter((c) => c[0] === 'or')).toHaveLength(5);
    expect(calls.find((c) => c[0] === 'range')!.slice(1)).toEqual([0, PROJECT_SEARCH_PAGE_SIZE]);
  });
});

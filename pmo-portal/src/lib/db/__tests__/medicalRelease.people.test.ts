import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RELEASE_PEOPLE_PAGE_SIZE, searchReleasePeople } from '../medicalRelease';

const h = vi.hoisted(() => ({ rows: [] as unknown[], calls: {} as Record<string, unknown[]>, error: null as unknown }));
vi.mock('@/src/lib/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      h.calls = { table: [table] };
      const q: Record<string, unknown> = {};
      for (const k of ['select', 'is', 'or', 'order', 'range']) q[k] = (...a: unknown[]) => { (h.calls[k] ??= []).push(a); return q; };
      q.then = (resolve: (v: unknown) => void) => resolve({ data: h.rows, error: h.error });
      return q;
    },
  },
}));

beforeEach(() => { h.rows = []; h.error = null; });

describe('searchReleasePeople (#3560): a bounded server page, no hidden columns', () => {
  it('reads one page plus one row, only directory columns, active people, ordered by name then id', async () => {
    h.rows = Array.from({ length: RELEASE_PEOPLE_PAGE_SIZE + 1 }, (_, i) => ({ id: `p${i}`, name: 'Ana', code: `S-${i}`, job_title: null }));
    const out = await searchReleasePeople({ query: '', offset: 0 });
    expect(out.rows).toHaveLength(RELEASE_PEOPLE_PAGE_SIZE);
    expect(out.hasMore).toBe(true);
    expect(h.calls.select).toEqual([['id, name, code, job_title']]);
    expect(h.calls.is).toEqual([['archived_at', null]]);
    expect(h.calls.order).toEqual([['name'], ['id']]);
    expect(h.calls.range).toEqual([[0, RELEASE_PEOPLE_PAGE_SIZE]]);
    expect(h.calls.or).toBeUndefined();
  });

  it('narrows by name or staff code on the server, with LIKE characters escaped', async () => {
    await searchReleasePeople({ query: '50%', offset: 25 });
    expect(String((h.calls.or as string[][])[0][0])).toMatch(/^name\.ilike\..*\\%.*,code\.ilike\./);
    expect(h.calls.range).toEqual([[25, 25 + RELEASE_PEOPLE_PAGE_SIZE]]);
  });

  it('a read error throws and is never an empty page', async () => {
    h.error = { message: 'boom', code: '500' };
    await expect(searchReleasePeople({ query: '', offset: 0 })).rejects.toBeTruthy();
  });
});

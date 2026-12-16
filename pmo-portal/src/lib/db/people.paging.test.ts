import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * #3257 — the People register is read as ONE server page with an exact total, never as the whole
 * org. On the rich performance seed that register holds 3,220 people: reading every row (four
 * 1,000-row pages) and drawing them all took 53 s on CI and over two minutes on a laptop.
 *
 * The read has to keep four properties the old whole-set read got for free:
 *   • an exact count over the WHOLE view (the pager says "of n", never the page length);
 *   • a TOTAL order (`code`, then `id`) so an OFFSET page cannot repeat or skip a person;
 *   • a search applied on the SERVER, before the range, so a match on a later page is found;
 *   • the staff-status view (#2703) applied to the count as well as the rows.
 */
const h = vi.hoisted(() => {
  const calls = {
    select: [] as unknown[][],
    or: [] as string[],
    order: [] as unknown[][],
    range: [] as number[][],
    is: [] as unknown[][],
    not: [] as unknown[][],
    eq: [] as unknown[][],
  };
  let result: { data: unknown; error: unknown; count?: number | null } = { data: [], error: null, count: 0 };
  const queue: Array<{ data: unknown; error: unknown; count?: number | null }> = [];
  const next = () => (queue.length ? queue.shift()! : result);
  const from = vi.fn(() => {
    const q: Record<string, unknown> = {};
    q.select = (...args: unknown[]) => { calls.select.push(args); return q; };
    q.or = (filter: string) => { calls.or.push(filter); return q; };
    q.order = (column: string, options?: unknown) => { calls.order.push([column, options]); return q; };
    q.range = (a: number, b: number) => { calls.range.push([a, b]); return q; };
    q.is = (...args: unknown[]) => { calls.is.push(args); return q; };
    q.not = (...args: unknown[]) => { calls.not.push(args); return q; };
    q.eq = (...args: unknown[]) => { calls.eq.push(args); return q; };
    q.then = (resolve: (value: unknown) => unknown) => resolve(next());
    q.maybeSingle = () => Promise.resolve(next());
    return q;
  });
  return {
    from,
    calls,
    setResult: (nextResult: typeof result) => { result = nextResult; },
    pushResult: (nextResult: typeof result) => { queue.push(nextResult); },
    reset: () => {
      from.mockClear();
      Object.values(calls).forEach((list) => { list.length = 0; });
      queue.length = 0;
      result = { data: [], error: null, count: 0 };
    },
  };
});

vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));

import { findPersonPage, listPeoplePage, PEOPLE_COLUMNS, PEOPLE_PAGE_SIZE } from './people';

const person = (i: number) => ({
  id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
  code: `P-${String(i).padStart(4, '0')}`,
  name: `Person ${String(i).padStart(4, '0')}`,
  job_title: 'Welder',
  profile_id: null,
  manager_id: null,
  archived_at: null,
});

beforeEach(() => h.reset());

describe('AC-PPL-012 the register reads one server page with an exact total', () => {
  it('reads ONE page of the register with the exact count over the WHOLE active view', async () => {
    h.setResult({ data: [person(51)], error: null, count: 3220 });
    const page = await listPeoplePage({ page: 2, pageSize: 50 });

    expect(page.total).toBe(3220);
    expect(page.rows.map((row) => row.code)).toEqual(['P-0051']);
    // The page is a RANGE, never the whole set: page 2 of 50 is rows 50..99.
    expect(h.calls.range).toEqual([[50, 99]]);
    // Total order: code then id, so an offset page cannot repeat or skip a person.
    expect(h.calls.order).toEqual([['code', { ascending: true }], ['id', { ascending: true }]]);
    // A wide projection would download columns the register never draws.
    expect(h.calls.select[0]).toEqual([PEOPLE_COLUMNS, { count: 'exact' }]);
    expect(PEOPLE_COLUMNS).not.toContain('*');
    // Active is the default view and the pre-#2703 read.
    expect(h.calls.is).toEqual([['archived_at', null]]);
    expect(h.calls.not).toEqual([]);
    // org_id is never sent — RLS scopes the rows (ADR-0017).
    expect(h.calls.eq).toEqual([]);
  });

  it('defaults to the shared 50-row page and the active view', async () => {
    h.setResult({ data: [person(1)], error: null, count: 1 });
    await listPeoplePage({ page: 1 });
    expect(PEOPLE_PAGE_SIZE).toBe(50);
    expect(h.calls.range).toEqual([[0, 49]]);
    expect(h.calls.is).toEqual([['archived_at', null]]);
  });

  it('counts only former staff in the Former staff view, and neither in All', async () => {
    h.setResult({ data: [], error: null, count: 12 });
    await listPeoplePage({ status: 'former', page: 1, pageSize: 50 });
    expect(h.calls.not).toEqual([['archived_at', 'is', null]]);
    expect(h.calls.is).toEqual([]);

    h.reset();
    await listPeoplePage({ status: 'all', page: 1, pageSize: 50 });
    expect(h.calls.is).toEqual([]);
    expect(h.calls.not).toEqual([]);
  });

  it('applies a search on the SERVER before the range, escaping LIKE metacharacters', async () => {
    await listPeoplePage({ page: 1, pageSize: 50, search: '50%_off"\\x' });
    expect(h.calls.or).toEqual(['name.ilike."%50\\\\%\\\\_off\\"\\\\\\\\x%",code.ilike."%50\\\\%\\\\_off\\"\\\\\\\\x%"']);
    expect(h.calls.range).toEqual([[0, 49]]);
  });

  it('omits the search filter when the term is blank or whitespace', async () => {
    await listPeoplePage({ page: 1, pageSize: 50, search: '   ' });
    expect(h.calls.or).toEqual([]);
  });

  it('treats a zero exact count as a real empty result (the only verified zero)', async () => {
    h.setResult({ data: [], error: null, count: 0 });
    await expect(listPeoplePage({ page: 1, pageSize: 50 })).resolves.toEqual({ rows: [], total: 0 });
  });

  it('reports a missing exact count as unresolved, never as a verified zero total', async () => {
    // An absent count is the server failing to answer "how many"; rendering it as 0 would show an
    // empty register over a set that may hold thousands.
    h.setResult({ data: [], error: null, count: null });
    await expect(listPeoplePage({ page: 3, pageSize: 50 })).rejects.toMatchObject({ code: 'COUNT_UNRESOLVED' });
  });

  it('preserves the Postgres error code so the page can classify it', async () => {
    h.setResult({ data: null, error: { message: 'permission denied', code: '42501' }, count: null });
    await expect(listPeoplePage({ page: 1, pageSize: 50 })).rejects.toMatchObject({ message: 'permission denied', code: '42501' });
  });
});

describe('AC-PPL-013 a just-added person is found at their page, not page one', () => {
  it('counts the rows that sort BEFORE the person in the register order — no register scan', async () => {
    h.setResult({ data: null, error: null, count: 3220 });
    await expect(findPersonPage({ id: 'p-new', code: 'P-3221', pageSize: 50 })).resolves.toBe(65);
    expect(h.calls.select[0]).toEqual(['id', { count: 'exact', head: true }]);
    expect(h.calls.or).toEqual(['code.lt."P-3221",and(code.eq."P-3221",id.lt.p-new)']);
    // A HEAD count reads no rows, and the jump never issues a range read of its own.
    expect(h.calls.range).toEqual([]);
    // The new person is active, so the position is counted in the active view.
    expect(h.calls.is).toEqual([['archived_at', null]]);
  });

  it('quotes a code containing filter punctuation', async () => {
    h.setResult({ data: null, error: null, count: 0 });
    await expect(findPersonPage({ id: 'p-1', code: 'P,1 "x"', pageSize: 50 })).resolves.toBe(1);
    expect(h.calls.or[0]).toContain('code.lt."P,1 \\"x\\""');
  });

  it('reports a missing position count as unresolved, never as page one', async () => {
    h.setResult({ data: null, error: null, count: null });
    await expect(findPersonPage({ id: 'p-new', code: 'P-9', pageSize: 50 })).rejects.toMatchObject({ code: 'COUNT_UNRESOLVED' });
  });

  it('throws a position read error instead of claiming a page', async () => {
    h.setResult({ data: null, error: { message: 'denied', code: '42501' }, count: null });
    await expect(findPersonPage({ id: 'p-new', code: 'P-9', pageSize: 50 })).rejects.toMatchObject({ code: '42501' });
  });
});

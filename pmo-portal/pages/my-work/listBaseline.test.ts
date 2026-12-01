import { describe, expect, it } from 'vitest';
import {
  baselineGaps,
  compareDate,
  compareNumber,
  compareText,
  groupRows,
  normalizeQuery,
  sortRows,
  textMatches,
  type ListBaseline,
  type ListGroupSpec,
  type ListSortSpec,
} from './listBaseline';

interface Row {
  id: string;
  name: string | null;
  project: string | null;
  due: string | null;
  amount: number | null;
}

const row = (over: Partial<Row> & { id: string }): Row => ({
  name: null, project: null, due: null, amount: null, ...over,
});

const rows: Row[] = [
  row({ id: 'a', name: 'Pour slab', project: 'Site Alpha', due: '2026-12-05', amount: 300 }),
  row({ id: 'b', name: 'Order rebar', project: 'Site Beta', due: '2026-12-01', amount: 100 }),
  row({ id: 'c', name: 'Fix pump', project: 'Site Alpha', due: null, amount: null }),
  row({ id: 'd', name: 'Order formwork', project: null, due: '2026-12-01', amount: 200 }),
];

describe('search matching (the block searches what the config names)', () => {
  it('normalises a typed query: surrounding space goes, case is ignored', () => {
    expect(normalizeQuery('  Slab  ')).toBe('slab');
    expect(normalizeQuery('')).toBe('');
  });

  it('matches a row on any named field, case-insensitively', () => {
    expect(textMatches(['Pour slab', 'Site Alpha'], 'SLAB')).toBe(true);
    expect(textMatches(['Pour slab', 'Site Alpha'], 'beta')).toBe(false);
  });

  it('a blank query matches every row, and a missing field is never a match', () => {
    expect(textMatches(['Pour slab', null, undefined], '   ')).toBe(true);
    expect(textMatches([null, undefined], 'slab')).toBe(false);
  });
});

describe('comparators put a missing value last, whichever direction the sort runs', () => {
  it('text: case-insensitive, empties last', () => {
    expect(compareText('alpha', 'Beta')).toBeLessThan(0);
    expect(compareText('same', 'SAME')).toBe(0);
    expect(compareText(null, 'alpha')).toBeGreaterThan(0);
    expect(compareText('alpha', '  ')).toBeLessThan(0);
  });

  it('dates compare as ISO day strings, undated last', () => {
    expect(compareDate('2026-12-01', '2026-12-05')).toBeLessThan(0);
    expect(compareDate(null, '2026-12-05')).toBeGreaterThan(0);
  });

  it('numbers compare numerically, unknown last (never as zero)', () => {
    expect(compareNumber(9, 100)).toBeLessThan(0);
    expect(compareNumber(null, 0)).toBeGreaterThan(0);
  });
});

describe('sortRows', () => {
  const sorts: ListSortSpec<Row>[] = [
    { key: 'due', label: { key: 'due', text: 'Due' }, compare: (a, b) => compareDate(a.due, b.due) },
    { key: 'name', label: { key: 'name', text: 'Name' }, compare: (a, b) => compareText(a.name, b.name) },
  ];

  it('orders by the chosen key, ascending', () => {
    expect(sortRows(rows, { key: 'name', dir: 'asc' }, sorts).map((r) => r.id)).toEqual(['c', 'd', 'b', 'a']);
  });

  it('orders descending but still trails the undated row', () => {
    expect(sortRows(rows, { key: 'due', dir: 'desc' }, sorts).map((r) => r.id)).toEqual(['a', 'b', 'd', 'c']);
  });

  it('a key the page never declared leaves the read order alone', () => {
    expect(sortRows(rows, { key: 'nope', dir: 'asc' }, sorts).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('is stable: equal values keep the order they arrived in', () => {
    expect(sortRows(rows, { key: 'due', dir: 'asc' }, sorts).map((r) => r.id)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('never mutates the rows it is handed', () => {
    const before = rows.map((r) => r.id);
    sortRows(rows, { key: 'due', dir: 'desc' }, sorts);
    expect(rows.map((r) => r.id)).toEqual(before);
  });
});

describe('groupRows', () => {
  const byProject: ListGroupSpec<Row> = {
    key: 'project',
    label: { key: 'project', text: 'Project' },
    of: (r) => r.project ?? '—',
    order: ['Site Alpha'],
  };

  it('honours the declared order first, then first-seen order, dropping empty groups', () => {
    const groups = groupRows(rows, byProject);
    expect(groups.map((g) => g.key)).toEqual(['Site Alpha', 'Site Beta', '—']);
    expect(groups[0].rows.map((r) => r.id)).toEqual(['a', 'c']);
  });

  it('starts a group with no declared order at the first row that carries it', () => {
    const groups = groupRows(rows, { ...byProject, order: undefined });
    expect(groups.map((g) => g.key)).toEqual(['Site Alpha', 'Site Beta', '—']);
  });
});

describe('baselineGaps — the mechanical half of map rule 3', () => {
  const complete: ListBaseline<Row> = {
    listId: 'demo',
    search: { label: { key: 's', text: 'Search' }, fields: ['name'], where: 'client', matches: (r, q) => textMatches([r.name], q) },
    views: [],
    filters: [],
    sorts: [{ key: 'name', label: { key: 'name', text: 'Name' }, compare: (a, b) => compareText(a.name, b.name) }],
    defaultSort: { key: 'name', dir: 'asc' },
    groups: [],
    defaultGroup: null,
    layouts: [{ layout: 'table', label: { key: 'table', text: 'Table' } }],
    newAction: { label: { key: 'new', text: 'New' } },
    export: { entity: { key: 'entity', text: 'Demo' } },
    import: { entity: null, reason: 'Nothing to import' },
    exceptions: [],
  };

  it('reports every missing piece that has no stated reason', () => {
    const gaps = baselineGaps({
      ...complete,
      search: null,
      sorts: [],
      layouts: [],
      newAction: null,
      export: { entity: null },
      import: { entity: null, reason: '   ' },
    });
    expect(gaps.map((g) => g.control).sort()).toEqual(['export', 'import', 'layout', 'new', 'search', 'sort']);
  });

  it('a stated reason clears the gap', () => {
    const gaps = baselineGaps({
      ...complete,
      search: null,
      import: { entity: null, reason: 'Nothing to import' },
      exceptions: [{ control: 'search', reason: 'Tasks are read whole; nothing to search on the server.' }],
    });
    expect(gaps).toEqual([]);
  });

  it('a complete collection has no gaps at all', () => {
    expect(baselineGaps(complete)).toEqual([]);
  });
});

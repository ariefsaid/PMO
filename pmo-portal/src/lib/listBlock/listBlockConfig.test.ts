import { describe, expect, it } from 'vitest';
import {
  clearListBlockFilters,
  compareListBlockNumber,
  compareListBlockText,
  countActiveListBlockFilters,
  groupListBlockRows,
  listBlockTextMatches,
  parseListBlockSort,
  queryListBlockRows,
  serializeListBlockSort,
  sortListBlockRows,
  type ListBlockFilterDefinition,
  type ListBlockGroupDefinition,
  type ListBlockSearchDefinition,
  type ListBlockSortDefinition,
} from './listBlockConfig';

interface Row {
  id: string;
  name: string | null;
  amount: number | null;
  kind: string;
}

const rows: Row[] = [
  { id: 'a', name: 'Beta', amount: 30, kind: 'x' },
  { id: 'b', name: null, amount: null, kind: 'y' },
  { id: 'c', name: 'alpha', amount: 10, kind: 'x' },
  { id: 'd', name: 'Gamma', amount: 20, kind: 'y' },
];

const byName: ListBlockSortDefinition<Row> = { key: 'name', label: 'Name', compare: (a, b) => compareListBlockText(a.name, b.name) };
const byAmount: ListBlockSortDefinition<Row> = { key: 'amount', label: 'Amount', compare: (a, b) => compareListBlockNumber(a.amount, b.amount) };
const sorts = [byName, byAmount];

const search: ListBlockSearchDefinition<Row> = {
  placeholder: 'Search…',
  ariaLabel: 'Search',
  surface: 'test-list',
  module: 'test',
  server: false,
  keys: ['name'],
  matches: (row, query) => listBlockTextMatches(row.name, query),
};

describe('list block config — sorting', () => {
  it('keeps the incoming order when no sort is chosen', () => {
    expect(sortListBlockRows(rows, sorts, null).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('sorts ascending and descending by a named key', () => {
    expect(sortListBlockRows(rows, sorts, { key: 'name', dir: 'asc' }).map((r) => r.id)).toEqual(['c', 'a', 'd', 'b']);
    expect(sortListBlockRows(rows, sorts, { key: 'name', dir: 'desc' }).map((r) => r.id)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('keeps an unknown sort key as the incoming order rather than inventing one', () => {
    expect(sortListBlockRows(rows, sorts, { key: 'missing', dir: 'asc' }).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('sorts unknown numbers last in both directions', () => {
    expect(sortListBlockRows(rows, sorts, { key: 'amount', dir: 'asc' }).map((r) => r.id)).toEqual(['c', 'd', 'a', 'b']);
    expect(sortListBlockRows(rows, sorts, { key: 'amount', dir: 'desc' }).map((r) => r.id)).toEqual(['a', 'd', 'c', 'b']);
  });

  it('is stable: equal keys keep their incoming order', () => {
    const tied: Row[] = [
      { id: '1', name: 'Same', amount: 1, kind: 'x' },
      { id: '2', name: 'same', amount: 2, kind: 'x' },
      { id: '3', name: 'SAME', amount: 3, kind: 'x' },
    ];
    expect(sortListBlockRows(tied, sorts, { key: 'name', dir: 'desc' }).map((r) => r.id)).toEqual(['1', '2', '3']);
  });

  it('round-trips the URL form, and reads anything malformed as no sort', () => {
    expect(serializeListBlockSort({ key: 'amount', dir: 'desc' })).toBe('amount:desc');
    expect(serializeListBlockSort(null)).toBeNull();
    expect(parseListBlockSort('amount:desc', sorts)).toEqual({ key: 'amount', dir: 'desc' });
    expect(parseListBlockSort('name', sorts)).toEqual({ key: 'name', dir: 'asc' });
    expect(parseListBlockSort('nope:desc', sorts)).toBeNull();
    expect(parseListBlockSort('', sorts)).toBeNull();
  });
});

describe('list block config — search', () => {
  it('returns every row for a blank query', () => {
    expect(queryListBlockRows(rows, search, '   ').map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('narrows loaded rows through the local predicate, case-insensitively', () => {
    expect(queryListBlockRows(rows, search, 'ALP').map((r) => r.id)).toEqual(['c']);
  });

  it('leaves a server-searched list untouched — the read already applied the query', () => {
    const serverSearch: ListBlockSearchDefinition<Row> = { ...search, server: true, matches: () => false };
    expect(queryListBlockRows(rows, serverSearch, 'alpha').map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('treats a missing text value as not matching, and a blank query as matching everything', () => {
    expect(listBlockTextMatches(null, 'a')).toBe(false);
    expect(listBlockTextMatches('Beta', '')).toBe(true);
  });
});

describe('list block config — grouping', () => {
  const groups: ListBlockGroupDefinition<Row>[] = [
    { value: 'none', label: 'None' },
    { value: 'kind', label: 'Kind', groupBy: (row) => row.kind },
    { value: 'kindOrdered', label: 'Kind (fixed order)', groupBy: (row) => row.kind, groupOrder: ['y', 'z', 'x'] },
  ];

  it('returns one ungrouped list for the none option', () => {
    expect(groupListBlockRows(rows, groups, 'none')).toEqual([{ key: '', rows }]);
    expect(groupListBlockRows([], groups, 'none')).toEqual([]);
  });

  it('groups rows in first-seen order', () => {
    const grouped = groupListBlockRows(rows, groups, 'kind');
    expect(grouped.map((g) => g.key)).toEqual(['x', 'y']);
    expect(grouped[0].rows.map((r) => r.id)).toEqual(['a', 'c']);
  });

  it('keeps a fixed heading order and shows an empty heading', () => {
    const grouped = groupListBlockRows(rows, groups, 'kindOrdered');
    expect(grouped.map((g) => g.key)).toEqual(['y', 'z', 'x']);
    expect(grouped[1].rows).toEqual([]);
  });
});

describe('list block config — filters', () => {
  const filters: ListBlockFilterDefinition<Row>[] = [
    { key: 'status', label: 'Status', kind: 'segment', value: 'Open', options: [{ value: 'All', label: 'All' }, { value: 'Open', label: 'Open' }] },
    { key: 'overdue', label: 'Overdue only', kind: 'toggle', value: 'true' },
    { key: 'company', label: 'Company', kind: 'reference', value: 'co-1' },
    { key: 'customer', label: 'Customer', kind: 'reference', value: 'co-2', pinnedByContext: true },
    { key: 'empty', label: 'Project', kind: 'reference', value: '' },
  ];

  it('counts the choices the person made, not the context they arrived with', () => {
    expect(countActiveListBlockFilters(filters)).toBe(3);
  });

  it('clears choices to their unfiltered value and keeps a context filter', () => {
    const cleared = clearListBlockFilters(filters);
    expect(cleared.map((f) => f.value)).toEqual(['All', '', '', 'co-2', '']);
  });
});

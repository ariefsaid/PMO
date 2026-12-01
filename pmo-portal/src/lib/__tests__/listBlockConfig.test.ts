import { describe, expect, it } from 'vitest';
import { filterRows, groupRows, sortRows, type ListGroupDef, type ListSortDef } from '../listBlockConfig';

interface Row { id: string; name: string; score: number; team: string | null }

const rows: Row[] = [
  { id: 'a', name: 'Beta', score: 3, team: 'Red' },
  { id: 'b', name: 'Alpha', score: 1, team: 'Blue' },
  { id: 'c', name: 'Gamma', score: 2, team: null },
  { id: 'd', name: 'Delta', score: 1, team: 'Red' },
];

const sortKeys: ListSortDef<Row>[] = [
  { key: 'name', label: 'Name', compare: (a, b) => a.name.localeCompare(b.name) },
  { key: 'score', label: 'Score', compare: (a, b) => a.score - b.score },
];

const groups: ListGroupDef<Row>[] = [
  { key: 'team', label: 'Team', of: (row) => row.team },
];

describe('list block config helpers (#3284 phase A)', () => {
  it('sorts by one key in either direction and leaves the rows equal to it in their own order', () => {
    expect(sortRows(rows, 'name', 'asc', sortKeys).map((r) => r.id)).toEqual(['b', 'a', 'd', 'c']);
    expect(sortRows(rows, 'name', 'desc', sortKeys).map((r) => r.id)).toEqual(['c', 'd', 'a', 'b']);
    // Equal scores keep the list's own order, so the page's default order survives a tie.
    expect(sortRows(rows, 'score', 'asc', sortKeys).map((r) => r.id)).toEqual(['b', 'd', 'c', 'a']);
  });

  it('returns the list untouched when no key is chosen (the page keeps its own default order)', () => {
    expect(sortRows(rows, undefined, 'asc', sortKeys).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(sortRows(rows, 'missing', 'asc', sortKeys).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('groups rows by the chosen key with an ungrouped bucket last', () => {
    const grouped = groupRows(rows, 'team', groups);
    expect(grouped.map((group) => group.key)).toEqual(['Blue', 'Red', null]);
    expect(grouped[1].rows.map((r) => r.id)).toEqual(['a', 'd']);
    expect(grouped[2].rows.map((r) => r.id)).toEqual(['c']);
  });

  it('is one ungrouped bucket when no grouping is chosen', () => {
    expect(groupRows(rows, undefined, groups)).toEqual([{ key: null, rows }]);
  });

  it('filters by every active value and ignores a filter with no choice', () => {
    const match = {
      team: (row: Row, value: string) => row.team === value,
      name: (row: Row, value: string) => row.name.toLowerCase().includes(value.toLowerCase()),
    };
    expect(filterRows(rows, {}, match).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(filterRows(rows, { team: 'Red' }, match).map((r) => r.id)).toEqual(['a', 'd']);
    expect(filterRows(rows, { team: 'Red', name: 'delt' }, match).map((r) => r.id)).toEqual(['d']);
    expect(filterRows(rows, { team: '' }, match).map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});

import { describe, expect, it } from 'vitest';
import { groupCollection, narrowCollection, type CollectionSpec } from './spec';

interface Row { id: string; name: string; status: string; purpose: string | null }

const columns = [
  { key: 'name', header: 'Name', cell: (r: Row) => r.name },
  { key: 'status', header: 'Status', cell: (r: Row) => r.status },
];

const spec: CollectionSpec<Row> = {
  key: 'rows',
  title: 'Rows',
  search: (r) => `${r.name} ${r.status}`,
  filters: [{ key: 'status', label: 'Status', options: [{ value: '', label: 'All' }, { value: 'Open', label: 'Open' }], test: (r, v) => r.status === v }],
  sorts: [
    { key: 'name', label: 'Name', compare: (a, b) => a.name.localeCompare(b.name) },
    { key: 'status', label: 'Status', compare: (a, b) => a.status.localeCompare(b.status) },
  ],
  groups: [{ key: 'purpose', label: 'Purpose', of: (r) => r.purpose }],
  columns,
};

const rows: Row[] = [
  { id: '1', name: 'Beta', status: 'Open', purpose: 'fuel' },
  { id: '2', name: 'Alpha', status: 'Closed', purpose: null },
  { id: '3', name: 'Gamma', status: 'Open', purpose: 'fuel' },
];

describe('narrowCollection — the list block folds the toolbar over the page’s own rows', () => {
  it('searches the text the page declares, case-insensitively', () => {
    expect(narrowCollection(rows, spec, { search: 'alp' }).map((r) => r.id)).toEqual(['2']);
    expect(narrowCollection(rows, spec, { search: '  ' }).map((r) => r.id)).toEqual(['1', '2', '3']);
  });

  it('applies each active filter and ignores the "all" choice', () => {
    expect(narrowCollection(rows, spec, { filters: { status: 'Open' } }).map((r) => r.id)).toEqual(['1', '3']);
    expect(narrowCollection(rows, spec, { filters: { status: '' } }).map((r) => r.id)).toEqual(['1', '2', '3']);
  });

  it('sorts by the chosen key in either direction, and leaves the source order with no sort', () => {
    expect(narrowCollection(rows, spec, { sortKey: 'name' }).map((r) => r.name)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(narrowCollection(rows, spec, { sortKey: 'name', descending: true }).map((r) => r.name)).toEqual(['Gamma', 'Beta', 'Alpha']);
    expect(narrowCollection(rows, spec).map((r) => r.id)).toEqual(['1', '2', '3']);
  });

  it('does not mutate the rows it was given', () => {
    narrowCollection(rows, spec, { sortKey: 'name', descending: true });
    expect(rows.map((r) => r.id)).toEqual(['1', '2', '3']);
  });
});

describe('groupCollection — one dimension, in the order the rows arrive', () => {
  it('groups by the row’s own value and keeps a row with none under null', () => {
    const groups = groupCollection(rows, spec.groups[0]);
    expect(groups.map((g) => g.key)).toEqual(['fuel', null]);
    expect(groups[0].rows.map((r) => r.id)).toEqual(['1', '3']);
    expect(groups[1].rows.map((r) => r.id)).toEqual(['2']);
  });
});

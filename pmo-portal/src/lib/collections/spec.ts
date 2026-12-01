import type { Column } from '@/src/components/ui/DataTable';

/**
 * A collection's floor (map #3277 rule 3): the parts a list block needs from the PAGE that owns the
 * rows. The block supplies the chrome (header, toolbar, saved views, pager, import/export); the page
 * supplies what is true about its own records — how to search them, which filters exist, how they
 * sort and group, and which columns they show.
 *
 * It is deliberately plain data with pure functions, so it can be asserted without a browser and so a
 * page and its tab render the SAME definition (a record's Contacts tab and any other view of contacts
 * must not drift).
 */
export interface CollectionFilterOption {
  /** '' is the "all" choice. */
  value: string;
  label: string;
}

export interface CollectionFilter<Row> {
  key: string;
  label: string;
  options: readonly CollectionFilterOption[];
  /** The row matches this choice. Called only with a non-empty value. */
  test: (row: Row, value: string) => boolean;
}

export interface CollectionSort<Row> {
  key: string;
  label: string;
  compare: (a: Row, b: Row) => number;
}

export interface CollectionGroup<Row> {
  key: string;
  label: string;
  /** The group a row belongs to; null groups under "none". */
  of: (row: Row) => string | null;
}

export interface CollectionSpec<Row> {
  /** Stable id: the tab's key, the saved view's scope and the export's entity name. */
  key: string;
  title: string;
  /** The text the toolbar's one search box matches (every column a person would type). */
  search: (row: Row) => string;
  filters: readonly CollectionFilter<Row>[];
  sorts: readonly CollectionSort<Row>[];
  groups: readonly CollectionGroup<Row>[];
  columns: readonly Column<Row>[];
  /** What the tab's badge counts — the whole scoped set, not the narrowed view. */
  count?: (rows: readonly Row[]) => number;
}

export interface CollectionNarrowing {
  search?: string;
  /** filter key → chosen option value ('' or absent = all). */
  filters?: Readonly<Record<string, string>>;
  sortKey?: string;
  descending?: boolean;
}

/** Fold the toolbar's state over the rows: search, then every active filter, then the one sort. */
export function narrowCollection<Row>(
  rows: readonly Row[],
  spec: CollectionSpec<Row>,
  narrowing: CollectionNarrowing = {},
): Row[] {
  const needle = narrowing.search?.trim().toLowerCase() ?? '';
  let out = rows.filter((row) => {
    if (needle && !spec.search(row).toLowerCase().includes(needle)) return false;
    for (const filter of spec.filters) {
      const value = narrowing.filters?.[filter.key] ?? '';
      if (value && !filter.test(row, value)) return false;
    }
    return true;
  });
  const sort = spec.sorts.find((s) => s.key === narrowing.sortKey);
  if (sort) {
    out = [...out].sort((a, b) => (narrowing.descending ? sort.compare(b, a) : sort.compare(a, b)));
  }
  return out;
}

/** Group rows in the chosen dimension's order of first appearance, so a stable sort above keeps its order. */
export function groupCollection<Row>(
  rows: readonly Row[],
  group: CollectionGroup<Row>,
): Array<{ key: string | null; rows: Row[] }> {
  const groups = new Map<string | null, Row[]>();
  for (const row of rows) {
    const key = group.of(row);
    const bucket = groups.get(key);
    if (bucket) bucket.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.entries()].map(([key, groupRows]) => ({ key, rows: groupRows }));
}

import type { Column } from '@/src/components/ui';

/**
 * The page-specific half of a list block (#3277 rule 2, #3284 phase A).
 *
 * The block (#3278) owns the header, toolbar, summary strip, body and pager. A page supplies what only it
 * knows: its columns, its filter definitions, its sort keys, its group options, its saved views and its export.
 * The types here are deliberately plain data so the block never learns a page's internals, and so a page keeps
 * ONE description of its list instead of re-deriving columns in the table and again in the export.
 *
 * Provisional shape: #3278's block is not on this branch yet. When it lands, phase B maps these fields onto the
 * block's props in one place — the page modules do not change.
 */

/** One choice a filter offers (a status, a project, a crew). */
export interface ListFilterOption {
  value: string;
  label: string;
}

/**
 * A filter the toolbar offers as a chip.
 * `pills` are few, ordered, status-like values (they become view pills); `select` is a long, data-derived list
 * (project, supplier, person) and becomes a "+ Add filter" entry.
 */
export interface ListFilterDef {
  /** URL parameter the choice is written to. */
  key: string;
  label: string;
  kind: 'pills' | 'select';
  options: ListFilterOption[];
}

/** A column the header can sort by, with the comparison the page's rows need. */
export interface ListSortDef<Row> {
  /** The column key this sorts (the table reports it from the header). */
  key: string;
  label: string;
  compare: (a: Row, b: Row) => number;
}

/** A grouping the list can take. `of` returns the group a row belongs to (null = ungrouped). */
export interface ListGroupDef<Row> {
  key: string;
  label: string;
  of: (row: Row) => string | null;
}

/** A named setup the viewer can return to (personal until #3280 adds shared views). */
export interface ListViewDef {
  key: string;
  label: string;
  /** The filter values this view writes, keyed like `ListFilterDef.key`. Empty = the unfiltered list. */
  params: Record<string, string>;
}

/**
 * The export the block's Export & import menu offers.
 * `scope: 'loaded'` exports the rows the list holds; `'all'` means the page can read every matching row
 * (a server-side export read). A page without that read states the limitation rather than exporting a subset
 * silently — see the page's `exceptions`.
 */
export interface ListExportDef<Row> {
  entity: string;
  columns: Column<Row>[];
  scope: 'loaded' | 'all';
}

/** A page's whole description of its collection. */
export interface DeliveryListConfig<Row> {
  /** Stable key: analytics surface and saved-view namespace. */
  key: string;
  title: string;
  columns: Column<Row>[];
  filters: ListFilterDef[];
  sortKeys: ListSortDef<Row>[];
  groupBy: ListGroupDef<Row>[];
  views: ListViewDef[];
  export: ListExportDef<Row>;
  search: {
    /** True when the read filters on the server; false means the block filters the rows it holds. */
    server: boolean;
    /** The term the page must add to its read for this to be true, when it is false. */
    missingRead?: string;
  };
  /** Every missing baseline control, with its reason (rule 3). */
  exceptions: string[];
}

/** Sort rows by one of the config's keys (stable: rows that compare equal keep their order). */
export function sortRows<Row>(rows: readonly Row[], key: string | undefined, dir: 'asc' | 'desc', keys: readonly ListSortDef<Row>[]): Row[] {
  const def = keys.find((entry) => entry.key === key);
  if (!def) return [...rows];
  const sign = dir === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => sign * def.compare(a, b));
}

/** The groups a list's rows fall into, in the config's own group order, with an ungrouped bucket last. */
export function groupRows<Row>(rows: readonly Row[], key: string | undefined, defs: readonly ListGroupDef<Row>[]): Array<{ key: string | null; rows: Row[] }> {
  const def = defs.find((entry) => entry.key === key);
  if (!def) return [{ key: null, rows: [...rows] }];
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const group = def.of(row);
    if (group === null) continue;
    const bucket = groups.get(group);
    if (bucket) bucket.push(row);
    else groups.set(group, [row]);
  }
  const ordered = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([group, groupRows]) => ({ key: group, rows: groupRows }));
  const ungrouped = rows.filter((row) => def.of(row) === null);
  return ungrouped.length > 0 ? [...ordered, { key: null, rows: ungrouped }] : ordered;
}

/** The rows matching every active filter value (an empty value means "not filtered on"). */
export function filterRows<Row>(rows: readonly Row[], values: Record<string, string>, match: Record<string, (row: Row, value: string) => boolean>): Row[] {
  return rows.filter((row) => Object.entries(values).every(([key, value]) => {
    if (!value) return true;
    const test = match[key];
    return test ? test(row, value) : true;
  }));
}

import type { Column } from '@/src/components/ui';
import type React from 'react';

/**
 * The list-block contract (#3277 rule 2–3, ticket #3286).
 *
 * The one list block every collection renders takes its page-specific half from a config like this: what
 * the list searches, which filters and sorts it offers, how it groups, which views and columns exist, and
 * where export/import hand off. The block owns the arrangement (header, summary, toolbar, body, pager); a
 * page owns only these definitions, so moving a page onto the block changes no behaviour it already had.
 *
 * Everything here is plain data plus pure helpers — no hooks, no JSX — so a page's floor is provable in a
 * unit test and the block can render a config it was handed.
 */

/** How a filter is presented. `segment` = the pills/tabs; `toggle` = one on/off affordance; `reference` = a company/person/project picker; `dateRange` = from/to days. */
export type ListBlockFilterKind = 'segment' | 'toggle' | 'reference' | 'dateRange';

export interface ListBlockFilterOption {
  value: string;
  label: string;
}

export interface ListBlockFilterDefinition<Row> {
  /** URL/working-set key. Never translated; stable across languages. */
  key: string;
  label: string;
  kind: ListBlockFilterKind;
  /** Present for `segment` filters. The first option is the unfiltered one ("All"). */
  options?: readonly ListBlockFilterOption[];
  /** The live value: '' or undefined means the filter is off. */
  value?: string;
  /** True when the rows are narrowed by a server read (the block must not re-filter them). */
  server?: boolean;
  /** Local predicate, for a filter applied to already-loaded rows. */
  matches?: (row: Row, value: string) => boolean;
  /**
   * Set when clearing filters must leave this one alone: a drill-through filter the person arrived with
   * (a customer or project context) is context, not a choice.
   */
  pinnedByContext?: boolean;
}

export type ListBlockSortDirection = 'asc' | 'desc';

export interface ListBlockSortState {
  key: string;
  dir: ListBlockSortDirection;
}

export interface ListBlockSortDefinition<Row> {
  key: string;
  label: string;
  compare: (a: Row, b: Row) => number;
}

export interface ListBlockGroupDefinition<Row> {
  /** '' / 'none' = no grouping. */
  value: string;
  label: string;
  /** True on the grouping the list is showing now (the block renders it as chosen). */
  active?: boolean;
  /** The group a row belongs to, for a group that is computed from the row. */
  groupBy?: (row: Row) => string;
  /** A fixed order for group headings (e.g. board steps); every listed key gets a heading. */
  groupOrder?: readonly string[];
  /** A line beside the group heading (e.g. the group's open balance), computed from its rows. */
  summary?: (label: string, rows: Row[]) => React.ReactNode;
}

export interface ListBlockLayoutDefinition {
  value: string;
  label: string;
  icon?: string;
}

export interface ListBlockSearchDefinition<Row> {
  placeholder: string;
  ariaLabel: string;
  /** Analytics surface id (`search_used`). */
  surface: string;
  module: string;
  /** True when the query is sent to the server; false when `matches` narrows the loaded rows. */
  server: boolean;
  matches?: (row: Row, query: string) => boolean;
  /** The fields the search reads — documented so a server search indexes the same ones. */
  keys: readonly string[];
}

export interface ListBlockImportDefinition {
  /** Import descriptor key (`company`, `project`, …). */
  entity: string;
  label: string;
}

export interface ListBlockExportDefinition<Row> {
  /** Sheet name + filename stem. */
  entity: string;
  columns: Column<Row>[];
  /** The rows as they stand now (filtered, sorted, grouped-flattened). */
  rows: readonly Row[];
  /** Extra disabling beyond "no rows" (a pending read, an unavailable business day). */
  disabled?: boolean;
  /**
   * A list that shows one server page still exports the WHOLE matching set: the handler reads it at
   * click time. When present it wins over `rows` and the file is never short of the filter.
   */
  fetchRows?: () => Promise<Row[]>;
}

/** A baseline control this list does without, and why — the map's rule 3 allows a stated exception. */
export interface ListBlockException {
  control: 'search' | 'filter' | 'sort' | 'group' | 'columns' | 'savedViews' | 'import' | 'export' | 'layout';
  reason: string;
}

export interface ListBlockConfig<Row> {
  /**
   * Stable identity for this list — its URL working set, its personal saved views and its saved column
   * widths all key on it.
   */
  viewKey: string;
  title: string;
  search?: ListBlockSearchDefinition<Row>;
  filters: readonly ListBlockFilterDefinition<Row>[];
  sorts: readonly ListBlockSortDefinition<Row>[];
  groups: readonly ListBlockGroupDefinition<Row>[];
  layouts?: readonly ListBlockLayoutDefinition[];
  /** The table columns as the page builds them today; the block adds column choice on top. */
  columns: Column<Row>[];
  export?: ListBlockExportDefinition<Row>;
  imports?: readonly ListBlockImportDefinition[];
  exceptions?: readonly ListBlockException[];
}

/**
 * Sort rows by one sort key. A missing or unknown key keeps the incoming order (never "sorts by nothing"
 * into a different order), and equal rows keep theirs (a stable sort, so a server's own order survives).
 */
export function sortListBlockRows<Row>(
  rows: readonly Row[],
  sorts: readonly ListBlockSortDefinition<Row>[],
  state: ListBlockSortState | null | undefined,
): Row[] {
  if (!state) return [...rows];
  const sort = sorts.find((candidate) => candidate.key === state.key);
  if (!sort) return [...rows];
  const direction = state.dir === 'desc' ? -1 : 1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const order = sort.compare(a.row, b.row);
      return order === 0 ? a.index - b.index : order * direction;
    })
    .map(({ row }) => row);
}

/** True when the query is empty after trimming — the state every search starts in. */
export function isListBlockQueryEmpty(query: string): boolean {
  return query.trim() === '';
}

/**
 * Narrow rows by a search definition. A blank query returns every row; a server-backed definition returns
 * the rows untouched (the read already applied it).
 */
export function queryListBlockRows<Row>(
  rows: readonly Row[],
  search: ListBlockSearchDefinition<Row> | undefined,
  query: string,
): Row[] {
  if (!search || isListBlockQueryEmpty(query)) return [...rows];
  if (search.server || !search.matches) return [...rows];
  return rows.filter((row) => search.matches!(row, query.trim()));
}

/** One group heading: its key, its display label, and the rows under it in their existing order. */
export interface ListBlockGroup<Row> {
  key: string;
  rows: Row[];
}

/**
 * Group rows by the chosen group definition. With a `groupOrder`, headings appear in that order and an
 * empty group still gets a heading (a board column that has nothing in it says so). Otherwise the headings
 * keep first-seen order. `''` / a definition without `groupBy` means one ungrouped list.
 */
export function groupListBlockRows<Row>(
  rows: readonly Row[],
  groups: readonly ListBlockGroupDefinition<Row>[],
  value: string | null | undefined,
): ListBlockGroup<Row>[] {
  const group = groups.find((candidate) => candidate.value === value);
  if (!group || !group.groupBy) return rows.length ? [{ key: '', rows: [...rows] }] : [];
  const buckets = new Map<string, Row[]>();
  for (const key of group.groupOrder ?? []) buckets.set(key, []);
  for (const row of rows) {
    const key = group.groupBy(row);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }
  return [...buckets.entries()]
    .filter(([key, bucket]) => bucket.length > 0 || Boolean(group.groupOrder?.includes(key)))
    .map(([key, bucket]) => ({ key, rows: bucket }));
}

/** Encode a sort for the URL (`?sort=amount:desc`). A null state writes nothing. */
export function serializeListBlockSort(state: ListBlockSortState | null | undefined): string | null {
  if (!state) return null;
  return `${state.key}:${state.dir}`;
}

/** Read a sort back from the URL. Anything malformed is "no sort", never a crash or a wrong order. */
export function parseListBlockSort(
  raw: string | null | undefined,
  sorts: readonly { key: string }[],
): ListBlockSortState | null {
  if (!raw) return null;
  const [key, dir] = raw.split(':');
  if (!key || !sorts.some((sort) => sort.key === key)) return null;
  return { key, dir: dir === 'desc' ? 'desc' : 'asc' };
}

/**
 * How many filters the person has turned on — the number beside "Filters". Context filters and the
 * unfiltered option do not count: they are not choices the person made on this screen.
 */
export function countActiveListBlockFilters<Row>(filters: readonly ListBlockFilterDefinition<Row>[]): number {
  return filters.filter((filter) => {
    if (filter.pinnedByContext) return false;
    const value = filter.value ?? '';
    if (value === '') return false;
    if (filter.kind === 'segment') {
      const first = filter.options?.[0];
      return !first || value !== first.value;
    }
    if (filter.kind === 'toggle') return value === 'true';
    return true;
  }).length;
}

/** Clear every choice-driven filter, keeping the ones the person arrived with. */
export function clearListBlockFilters<Row>(
  filters: readonly ListBlockFilterDefinition<Row>[],
): ListBlockFilterDefinition<Row>[] {
  return filters.map((filter) => {
    if (filter.pinnedByContext) return filter;
    return {
      ...filter,
      value: filter.kind === 'segment' ? (filter.options?.[0]?.value ?? '') : '',
    };
  });
}

/** Sort rows by a value that may be absent: empty sorts last in both directions, never first "as zero". */
export function compareListBlockText(a: string | null | undefined, b: string | null | undefined): number {
  const left = (a ?? '').trim();
  const right = (b ?? '').trim();
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  return left.localeCompare(right, undefined, { sensitivity: 'base', numeric: true });
}

/** Sort rows by a number that may be unknown: unknown sorts last in both directions. */
export function compareListBlockNumber(a: number | null | undefined, b: number | null | undefined): number {
  const left = a == null || !Number.isFinite(a) ? null : a;
  const right = b == null || !Number.isFinite(b) ? null : b;
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left - right;
}

/** Case- and accent-insensitive "does this text contain the query", for a local search predicate. */
export function listBlockTextMatches(value: string | null | undefined, query: string): boolean {
  if (!value) return false;
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  return value.toLocaleLowerCase().includes(needle);
}

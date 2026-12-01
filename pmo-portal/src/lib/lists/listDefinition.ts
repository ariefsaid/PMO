/**
 * The shape every list page hands to the list block (#3277 rule 2, #3278, #3285).
 *
 * A page states what its list holds and how it is searched, filtered, sorted, grouped,
 * columned and exported. The block renders the controls; the page never composes its own
 * toolbar again. Anything a page cannot offer is written down as an exception with a reason
 * (map rule 3: "Each missing piece is a stated exception"), and `missingBaseline` fails a page
 * that silently drops one.
 */

/** Rule 3's baseline for a collection. `layout` and `import` are opt-in per page (see the fields below). */
export const BASELINE_CONTROLS = ['search', 'filter', 'sort', 'group', 'columns', 'savedViews', 'export'] as const;
export type ListControl = (typeof BASELINE_CONTROLS)[number] | 'layout' | 'import';

/** Rule 1: a collection's rows open their own record; a line list belongs to a parent record; a tool is not a list. */
export type ListKind = 'collection' | 'line-list' | 'tool';

/** Where a filter's choice comes from: a fixed list, or the values present in the data (tags, projects). */
export type FilterKind = 'select' | 'text' | 'toggle' | 'range';

export interface ListSearch<Row> {
  placeholderKey: string;
  /** The read takes the text (the server pages the rows); false = the block searches the loaded rows. */
  serverSide: boolean;
  /** The text a row is matched on, lowercased by the caller. */
  text: (row: Row) => string;
}

export interface ListFilter<Row> {
  /** Stable id: the saved view and the URL carry this, never the label. */
  key: string;
  /** The query parameter the filter writes (the page keeps its filters in the URL). */
  urlKey: string;
  labelKey: string;
  kind: FilterKind;
  /** Fixed choices; omit when `optionsFromData` is set. */
  options?: readonly { value: string; labelKey: string }[];
  optionsFromData?: boolean;
  /**
   * `rows` (the default) narrows the loaded rows here; `read` narrows the read itself, so the
   * choices are handed to the page's own query and no row predicate exists.
   */
  appliesTo?: 'rows' | 'read';
  /** An empty value means "all" and matches everything. Required for a `rows` filter. */
  matches?: (row: Row, value: string) => boolean;
}

/** A page's own named view (beyond the block's All and saved views): a preset pill over the same list. */
export interface ListPreset {
  key: string;
  labelKey: string;
}

export interface ListSort<Row> {
  /** The column key the header carries; the block sorts by it on the column's own click. */
  key: string;
  labelKey: string;
  compare: (a: Row, b: Row) => number;
}

export interface ListGroup<Row> {
  key: string;
  labelKey: string;
  /** The group a row belongs to; the block shows the groups in the order this function yields first. */
  of: (row: Row) => string;
  /** Fixed group order (a workflow order such as short → in transit → closed); omit for alphabetical. */
  order?: readonly string[];
}

export interface ListException {
  control: ListControl;
  reason: string;
}

export interface ListDefinition<Row> {
  /** Stable id: the saved-view storage key and the route's own name. */
  id: string;
  route: string;
  titleKey: string;
  kind: ListKind;
  search: ListSearch<Row> | null;
  filters: readonly ListFilter<Row>[];
  /** The page's own view pills, in order; All and the person's saved views sit before and after them. */
  presets: readonly ListPreset[];
  sorts: readonly ListSort<Row>[];
  /** The sort the list opens on: a `sorts` key. */
  defaultSort: string;
  groups: readonly ListGroup<Row>[];
  /** Column keys in reading order — the column chooser's list and a saved view's column set. */
  columns: readonly string[];
  /** Rule 3: a layout switch "where it fits" (a calendar needs a date, a board needs a grouping). */
  layouts: readonly ('table' | 'cards')[];
  /** The export's entity word (the sheet and file name), or null when the page does not export. */
  exportEntity: string | null;
  /** The entity the page imports (the Export & import menu's Import item), or null. */
  importEntity: string | null;
  exceptions: readonly ListException[];
}

/**
 * What `missingBaseline` reads: none of these fields mention the row type, so every list
 * definition (whatever its row) can be checked without casting.
 */
export type ListBaseline = Pick<ListDefinition<never>, 'kind' | 'search' | 'filters' | 'sorts' | 'groups' | 'columns' | 'exportEntity' | 'exceptions'>;

/**
 * The controls this list neither offers nor states as an exception. Empty for a page that keeps
 * the floor; a page that drops a baseline control must say why.
 */
export function missingBaseline(definition: ListBaseline): ListControl[] {
  const excepted = new Set(definition.exceptions.map((e) => e.control));
  const offered: Record<(typeof BASELINE_CONTROLS)[number], boolean> = {
    search: definition.search !== null,
    filter: definition.filters.length > 0,
    sort: definition.sorts.length > 0,
    group: definition.groups.length > 0,
    columns: definition.columns.length > 0,
    // Saved views are the block's, per person; only a page that is not a collection goes without.
    savedViews: definition.kind === 'collection',
    export: definition.exportEntity !== null,
  };
  return BASELINE_CONTROLS.filter((control) => !offered[control] && !excepted.has(control));
}

/** The text a search matches: the row's own fields, joined, lowercased — one place, so every page reads the same. */
export const searchText = (...parts: ReadonlyArray<string | null | undefined>): string =>
  parts.filter((part): part is string => Boolean(part)).join(' ').toLowerCase();

/** Codes and numbers compare numerically ("ITEM-9" before "ITEM-10"); names read naturally. */
export const compareCode = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true });
export const compareText = (a: string, b: string): number => a.localeCompare(b);
/** Empty is last: an unknown figure never leads a list sorted by it. */
export const compareNumbers = (a: string | number | null | undefined, b: string | number | null | undefined): number => {
  const x = a === null || a === undefined || a === '' ? null : Number(a);
  const y = b === null || b === undefined || b === '' ? null : Number(b);
  if (x === null && y === null) return 0;
  if (x === null) return 1;
  if (y === null) return -1;
  return x - y;
};

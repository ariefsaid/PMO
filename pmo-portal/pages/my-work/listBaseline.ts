/**
 * The page side of the list block (map #3277 rules 2–3, block #3278).
 *
 * One vocabulary for the My work lists: a page describes what its list IS — which fields a search
 * reads, which filters exist and where they run (server or the loaded rows), how it sorts, how it
 * groups, which layouts fit, and what it exports or imports — and the block renders it. The pages
 * keep their own reads and cells; only the description is shared, so the same controls land in the
 * same order on every screen without a second implementation of any of them.
 *
 * Rule 3 comes with teeth: every baseline control (search, filter, sort, group, columns, saved
 * views, import, export, layout) is either present or carries a stated reason. `baselineGaps`
 * answers "which pieces are missing without saying why", so a page cannot quietly shrink.
 */

/** One piece of baseline (also the vocabulary for why a page hasn't got it). */
export type ListControl = 'search' | 'filter' | 'sort' | 'group' | 'columns' | 'views' | 'import' | 'export' | 'layout' | 'new';

/** A label, already translated by the page's own `t()` (the config factories take the translator). */
export type ListLabel = string;

/** The one sentence a missing control owes the reader (map rule 3). */
export interface ListException {
  control: ListControl;
  reason: string;
}

export interface ListSearchSpec<Row> {
  label: ListLabel;
  /** The fields the match reads, named for the block's search help. */
  fields: readonly string[];
  /**
   * `server` — the read itself narrows (a paged list), so the pager's "of N" stays true.
   * `client` — the page holds every row of the set and narrows what it has.
   */
  where: 'server' | 'client';
  /** Required when `where` is `client`: does this row match the typed query. */
  matches?: (row: Row, query: string) => boolean;
}

export interface ListFilterOption {
  value: string;
  label: ListLabel;
}

export interface ListFilterSpec<Row> {
  key: string;
  label: ListLabel;
  control: 'select' | 'multi' | 'date-range' | 'toggle';
  where: 'server' | 'client';
  options?: readonly ListFilterOption[];
  /** Client-side filters only: does this row pass the chosen value. `''` and `'all'` mean "no filter". */
  passes?: (row: Row, value: string) => boolean;
}

/** A named view pill ("All", "My…", a page preset). Saved views (#3280) add their own. */
export interface ListViewSpec<Row> {
  key: string;
  label: ListLabel;
  /** The rows this pill shows, for a page whose pill is a client-side scope. */
  includes?: (row: Row) => boolean;
}

export type ListSortKind = 'text' | 'date' | 'number';

export interface ListSortSpec<Row> {
  key: string;
  label: ListLabel;
  kind: ListSortKind;
  /** The value to order on. Blank text, a missing date and an unknown figure all sort last. */
  value: (row: Row) => string | number | null | undefined;
}

export interface ListSort {
  key: string;
  dir: 'asc' | 'desc';
}

export interface ListGroupSpec<Row> {
  key: string;
  label: ListLabel;
  /** The group a row belongs to. */
  of: (row: Row) => string;
  /** Groups people expect first; anything else follows in first-seen order. */
  order?: readonly string[];
}

export type ListLayoutKind = 'table' | 'cards' | 'board' | 'calendar' | 'timeline';

export interface ListLayoutSpec {
  layout: ListLayoutKind;
  label: ListLabel;
}

export interface ListExportSpec {
  /** The workbook's name. `null` = this list has no export, and `baselineGaps` wants a reason. */
  entity: ListLabel | null;
  /** Stable, ordered fields the page exports (the DataTable column definitions supply the values). */
  fields?: readonly string[];
}

export interface ListColumnsSpec {
  /** All row fields represented by the table, in display order. */
  fields: readonly string[];
  /** Column keys the chooser may hide. The row's own identity column always stays. */
  hideable: readonly string[];
}

export interface ListImportSpec {
  /** The import's entity (master-data lists). `null` = nothing to import, with the reason. */
  entity: string | null;
  reason?: string;
}

export interface ListBaseline<Row> {
  /** Stable per list — saved views (#3280) and remembered columns hang off it. */
  listId: string;
  title: ListLabel;
  search: ListSearchSpec<Row> | null;
  views: readonly ListViewSpec<Row>[];
  filters: readonly ListFilterSpec<Row>[];
  sorts: readonly ListSortSpec<Row>[];
  defaultSort: ListSort;
  groups: readonly ListGroupSpec<Row>[];
  defaultGroup: string | null;
  layouts: readonly ListLayoutSpec[];
  /** The page's one primary action. `null` = this list has none, and `baselineGaps` wants a reason. */
  newAction: { label: ListLabel } | null;
  export: ListExportSpec;
  import: ListImportSpec;
  /** Which columns the chooser may hide. `null` = no chooser, and `baselineGaps` wants a reason. */
  columns: ListColumnsSpec | null;
  /** Every missing control's stated reason (map rule 3). */
  exceptions: readonly ListException[];
}

// ── Pure helpers the pages share ────────────────────────────────────────────────────────────

/** The typed term, as the comparison wants it. */
export function normalizeQuery(value: string): string {
  return value.trim().toLocaleLowerCase();
}

/** Does any of `fields` contain the typed term? A blank query matches; a missing field never does. */
export function textMatches(fields: readonly (string | null | undefined)[], query: string): boolean {
  const needle = normalizeQuery(query);
  if (!needle) return true;
  return fields.some((field) => (field ?? '').toLocaleLowerCase().includes(needle));
}

const isBlank = (value: string | null | undefined): boolean => (value ?? '').trim() === '';

/** Text compare: case-insensitive, and an empty value sorts last (it is "not set", not "a"). */
export function compareText(a: string | null | undefined, b: string | null | undefined): number {
  const left = isBlank(a);
  const right = isBlank(b);
  if (left || right) return left === right ? 0 : left ? 1 : -1;
  return (a as string).toLocaleLowerCase().localeCompare((b as string).toLocaleLowerCase());
}

/** ISO day compare (`YYYY-MM-DD`): an undated row sorts last. */
export function compareDate(a: string | null | undefined, b: string | null | undefined): number {
  const left = isBlank(a);
  const right = isBlank(b);
  if (left || right) return left === right ? 0 : left ? 1 : -1;
  return (a as string).localeCompare(b as string);
}

/** Number compare: an unknown figure sorts last — never as zero. */
export function compareNumber(a: number | null | undefined, b: number | null | undefined): number {
  const left = a === null || a === undefined || Number.isNaN(a);
  const right = b === null || b === undefined || Number.isNaN(b);
  if (left || right) return left === right ? 0 : left ? 1 : -1;
  return (a as number) - (b as number);
}

/** The compare for one sort kind, over values a row may not have. */
export function compareValues(
  kind: ListSortKind,
  a: string | number | null | undefined,
  b: string | number | null | undefined,
): number {
  if (kind === 'number') return compareNumber(typeof a === 'number' ? a : null, typeof b === 'number' ? b : null);
  const left = typeof a === 'number' ? String(a) : a;
  const right = typeof b === 'number' ? String(b) : b;
  return kind === 'date' ? compareDate(left, right) : compareText(left, right);
}

/**
 * The rows in the chosen order. A missing value trails in BOTH directions (an undated task is not
 * "the oldest"), a key the page never declared leaves the read order alone, and equal rows keep the
 * order they arrived in.
 */
export function sortRows<Row>(rows: readonly Row[], sort: ListSort, sorts: readonly ListSortSpec<Row>[]): Row[] {
  const spec = sorts.find((candidate) => candidate.key === sort.key);
  if (!spec) return [...rows];
  const sign = sort.dir === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const left = spec.value(a);
    const right = spec.value(b);
    const result = compareValues(spec.kind, left, right);
    if (result === 0) return 0;
    // "Missing sorts last" is the comparators' answer in one direction only; never flip it.
    const leftMissing = spec.kind === 'number' ? typeof left !== 'number' : isBlank(typeof left === 'number' ? String(left) : left);
    const rightMissing = spec.kind === 'number' ? typeof right !== 'number' : isBlank(typeof right === 'number' ? String(right) : right);
    if (leftMissing !== rightMissing) return leftMissing ? 1 : -1;
    return result * sign;
  });
}

/** The rows grouped by `spec.of`, declared groups first, then first-seen order; empty groups drop. */
export function groupRows<Row>(rows: readonly Row[], spec: ListGroupSpec<Row>): Array<{ key: string; rows: Row[] }> {
  const byKey = new Map<string, Row[]>();
  for (const row of rows) {
    const key = spec.of(row);
    const bucket = byKey.get(key);
    if (bucket) bucket.push(row);
    else byKey.set(key, [row]);
  }
  const declared = (spec.order ?? []).filter((key) => byKey.has(key));
  const rest = [...byKey.keys()].filter((key) => !declared.includes(key));
  return [...declared, ...rest].map((key) => ({ key, rows: byKey.get(key) as Row[] }));
}

/**
 * Every baseline control that is missing AND has no stated reason. A page ships with this empty:
 * each missing piece carries its reason in `exceptions`, so the choice is visible in the page's own
 * config instead of living in a review comment.
 */
export function baselineGaps<Row>(baseline: ListBaseline<Row>): ListException[] {
  const stated = new Set(
    baseline.exceptions.filter((e) => e.reason.trim() !== '').map((e) => e.control),
  );
  const missing: ListControl[] = [];
  if (!baseline.search) missing.push('search');
  if (baseline.views.length === 0) missing.push('views');
  if (baseline.filters.length === 0) missing.push('filter');
  if (baseline.sorts.length === 0) missing.push('sort');
  if (baseline.groups.length === 0) missing.push('group');
  if (!baseline.export.entity || !baseline.export.fields?.length) missing.push('export');
  if (!baseline.import.entity && !(baseline.import.reason ?? '').trim()) missing.push('import');
  if (baseline.layouts.length === 0) missing.push('layout');
  if (!baseline.columns || baseline.columns.fields.length === 0 || baseline.columns.hideable.length === 0) missing.push('columns');
  if (!baseline.newAction) missing.push('new');
  return missing.filter((control) => !stated.has(control)).map((control) => ({ control, reason: '' }));
}

import { TableFrame } from './TableFrame';
import React, { useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PaginationFooter, type PaginationState } from './PaginationFooter';
import { ListFooterContext } from './ListFooterContext';
import { useTable, type ColumnDef, type RowSelectionState, type Updater } from '@tanstack/react-table';
import { dataTableFeatures, type DataTableFeatures, type GridRow } from './dataTableFeatures';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { NativeSelect } from '@/src/components/shadcn/native-select';
import { ListPhoneSortContext } from './ListPhoneSortContext';
import { cn } from '@/src/lib/ui/cn';
import { ListState, type ActionSpec } from '@/src/components/blocks/ListState';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { firstTableRows, useFirstRows } from '@/src/hooks/useFirstRows';
import { AuthContext } from '@/src/auth/AuthContext';
import { RowMenu, MenuButton, type RowMenuItem } from './RowMenu';
import { Toolbar, SearchMini, type FilteredEmptyOptions, type SearchMiniProps } from './TableControls';
import {
  useTableColumnSizing,
  columnMinSize,
  columnMaxSize,
  columnDefaultSize,
} from '@/src/hooks/useTableColumnSizing';
import { DataTableGrid } from './DataTableGrid';
import { DataTableDesktop } from './DataTableDesktop';
import { DataTableMobile } from './DataTableMobile';
import { dropBlankColumns } from './dataTableColumns';
import { cycleSort, isColumnSortable, sortTableRows } from './dataTableSort';
import { isColumnHideable, useColumnVisibility } from './useColumnVisibility';
import { ColumnChooser } from './ColumnChooser';
import type { GroupedRowEntry } from './DataTableShared';
import type { ButtonVariant } from '@/src/components/blocks/ActionButton';

export { RowMenu, MenuButton, type RowMenuItem };
export { Toolbar, SearchMini, type SearchMiniProps };

export type ColAlign = 'num' | 'center';

export type ColumnKind = 'primary' | 'text' | 'meta' | 'money' | 'number' | 'percent' | 'status' | 'date' | 'actions' | 'select';

export interface Column<Row> {
  key: string;
  header: React.ReactNode;
  cell: (row: Row) => React.ReactNode;
  /** Shared semantic presentation for common table column roles. */
  kind?: ColumnKind;
  /** Optional plain-text title for the `title` attribute when the primary cell is a React node. */
  primaryTitle?: (row: Row) => string;
  /** Render this cell as the row's accessible header rather than a data cell. */
  rowHeader?: boolean;
  /** Optional muted second line for a primary identity cell. */
  secondaryCell?: (row: Row) => React.ReactNode;
  /** First column only: a control drawn before the cell and outside its open-row button (a tree's
   *  expand toggle), so one interactive element never sits inside another. */
  lead?: (row: Row) => React.ReactNode;
  /** First column only: the cell draws its own activation control beside its own links (JOB-F17: a task
   *  name with its source-issue link), so the table wraps neither in a row-open button — one interactive
   *  element never sits inside another. Pointer activation on the rest of the row is the table's own
   *  row-click; keyboard activation is the cell's own control. */
  ownActivation?: boolean;
  /** One table-level explanation, referenced by a mark in this column header. */
  caveat?: { reason: React.ReactNode; remedy?: React.ReactNode };
  align?: ColAlign;
  /** When set, the header is sortable and reports this key to onSort. */
  sortKey?: string;
  /** Default `true` for data columns; set `false` to disable sorting on this column. */
  sortable?: boolean;
  /** Optional explicit comparator value for built-in sorting (falls back to exportValue, primaryTitle, or cell text). */
  sortValue?: (row: Row) => string | number | boolean | null | undefined;
  /** Plain-text label for the column chooser when `header` is a React node. */
  label?: string;
  /** Set `false` to prevent hiding this column in the column chooser. */
  hideable?: boolean;
  /** Hide this column by default until the user turns it on in the column chooser. */
  defaultHidden?: boolean;
  /** The group heading this column is listed under in the column chooser. Columns of one group follow each other. */
  group?: string;
  /**
   * Extra Tailwind classes applied to both the `<th>` and each `<td>` in this column.
   * Use for responsive hiding, e.g. `"hidden xl:table-cell"`.
   */
  colClassName?: string;
  /**
   * Optional value used by the `.xlsx` export seam (`src/lib/export`). Returns the
   * column's DISPLAY value as a plain scalar — never a React node. Numbers stay
   * numbers (tabular), dates as ISO `YYYY-MM-DD`, status as its label. Columns
   * without `exportValue` are serialized as an empty string in the export.
   */
  exportValue?: (row: Row) => string | number | boolean;
  /** Explicit cell type for spreadsheet export ('number' | 'date' | 'text'). */
  exportType?: 'number' | 'date' | 'text';
  /** Pin this column to the left edge while the table scrolls sideways (header, cells and total rows). */
  stickyLeft?: boolean;
  /** Last column of the library grid only: keep its buttons in view at the right edge while the table scrolls sideways. */
  stickyEnd?: boolean;
  /** Carried on the column list for the export seam only; never rendered (header, cell or card line). */
  exportOnly?: boolean;
  /**
   * A column whose cell is blank (nothing, or the "—" empty marker) on every loaded row is not rendered.
   * Set this to keep it anyway, e.g. a column the user expects to find even when empty. Never applied while
   * loading, empty or failed (no rows yet), nor to the first column, a `stickyLeft`/`rowHeader` column, one with a
   * `caveat` (the caveat explains its blanks), or one that a `totals` row fills.
   */
  keepWhenBlank?: boolean;
  /** Preferred width in CSS pixels for resizable desktop tables. */
  size?: number;
  /** Minimum width when resizing is enabled. */
  minSize?: number;
  /** Maximum width when resizing is enabled. */
  maxSize?: number;
}

export interface SortState {
  key: string;
  dir: 'asc' | 'desc';
}

/** One named fact of a phone card's second line. The label is read out, never drawn. Blank content leaves the fact out. */
export interface CardFact {
  label: React.ReactNode;
  content: React.ReactNode;
}

/** The two lines of a phone list card (#2061): name and status, then customer, value and progress. Every other
 *  field of the row stays on the record it opens. A price the reader may not see is simply not passed. */
export interface CardLines {
  name: React.ReactNode;
  status?: React.ReactNode;
  customer?: CardFact;
  value?: CardFact;
  progress?: CardFact;
  /** A blocking reason that only the row states. It sits under the two lines. */
  note?: React.ReactNode;
  /** The value stands at the end of the name's line, the progress at the end of the second line, and the status has a third line. Absent: the default two lines. */
  valueFirst?: boolean;
}

export interface DataTableSelection<Row> {
  /** Controlled selection shared across grouped tables when needed. */
  selectedIds: ReadonlySet<string>;
  onChange: (ids: Set<string>) => void;
  /** Accessible name for each checkbox; falls back to the primary title. */
  rowLabel?: (row: Row) => string;
  /** Phone cards: show "Select all rows" only once a row is ticked, so the first card is not pushed down by a control. */
  selectAllAfterFirst?: boolean;
}

interface DataTablePropsBase<Row> {
  rows: Row[];
  /**
   * The table's column list. ⚑ **Memoised pages contract (#2102).** A row/card re-renders only
   * when its data, its selection/target flags, a locale switch, or this ARRAY's IDENTITY
   * changes; `rowMenu`, `onActivate`, `rowLabel`, `mobileCardTitle`, `mobileCardDetails`, `cardLines` and
   * the `rowKey`/`selectionLabel` closures are compared by PRESENCE only, never by identity.
   * So a cell may read page state (query status, permissions, currency, a "Unavailable" money
   * state) only through the closures it captures while this array is built: if that state can
   * change between renders, rebuild the array (`useMemo` over those values) — an unchanged
   * array with changed semantics will NOT repaint the rows, which is exactly the stale-closure
   * bug the memo trades against the per-render cost. Pages that build columns inline in the
   * render body opt out of the skip: every parent re-render then repaints every row.
   */
  columns: Column<Row>[];
  rowKey: (row: Row) => string;
  /** Click/Enter on a row (drill-down). */
  onActivate?: (row: Row) => void;
  /** Destination for the row-open control. When set, browser link actions remain available. */
  rowHref?: (row: Row) => string | undefined;
  /**
   * Accessible name for the row's activation control. When provided alongside
   * `onActivate`, the first column's content is wrapped in a real focusable
   * focusable control carrying this name — so each row has a keyboard- and
   * screen-reader-reachable affordance WITHOUT overriding the `<tr>`'s implicit
   * `role="row"`. Omit when the first cell already renders its own focusable
   * control (e.g. a name button) to avoid nesting interactive elements.
   * Answer '' for a row that does not open: it gets no open control and no pointer.
   */
  rowLabel?: (row: Row) => string;
  /** Optional accessible name for the active table or mobile list structure. */
  accessibleName?: string;
  /** Compact mobile title and details for record cards that do not need a field-by-field definition list. */
  mobileCardTitle?: (row: Row) => React.ReactNode;
  mobileCardDetails?: (row: Row) => React.ReactNode;
  /** Phone cards as two-line rows. Replaces `mobileCardTitle` and `mobileCardDetails`. When `rowLabel` is not given,
   *  `name` draws its own link or button; either way that control's hit area is the whole row. */
  cardLines?: (row: Row) => CardLines;
  /** `engine="grid"` and cards: a control before the first cell's content (cards: before the row menu) that opens
   *  `rowDetail`. Cells and cards are cached per row, so it must read its open state from context, and be a stable function. */
  rowExpander?: (row: Row) => React.ReactNode;
  /** The full-width block under a row (in the card, under its text). On cards it renders for every row: return a
   *  component that draws nothing while closed. */
  rowDetail?: (row: Row, card: boolean) => React.ReactNode;
  /** The `rowKey`s whose detail row the grid draws. */
  openRowIds?: ReadonlySet<string>;
  /** Cards: render this column's cell as one bounded line at the card's foot instead of a mid-card
   *  dl row (#3403). For a cell whose tap must never be the card's centre (e.g. the work-order link),
   *  so the card's main tap area stays the record's own. */
  cardFootColumn?: string;
  /** Cards: pin the row menu in the card's top-right corner so it adds no height; the first line leaves room for it. Default off. */
  cardMenuCorner?: boolean;
  /** Cards: right-align numeric values (and totals) so every figure ends on the card's one right edge. Default keeps them at the label column's x. */
  cardValuesEnd?: boolean;
  /** Optional DOM target id for a row that a route will scroll to and focus programmatically. */
  rowTarget?: (row: Row) => string | undefined;
  /** Draw every row at once instead of the first screenful first. Default: on when rows are scroll targets (`rowTarget`). */
  wholeRows?: boolean;
  /** Optional `data-testid` for each row's own element: the `<tr>` at desktop width, the card `<li>` on a phone.
   *  A cell keeps its own test id; this names the row, so a selector scoped to a record reaches every cell of it. */
  rowTestId?: (row: Row) => string | undefined;
  selectedKey?: string;
  sort?: SortState;
  onSort?: (key: string) => void;
  /** Sets the sort exactly (the grid engine's header menu picks a direction). Falls back to `onSort`. */
  onSortChange?: (next: SortState | undefined) => void;
  /**
   * Desktop body engine. Unset: the library grid whenever it carries every feature this table uses
   * (see `gridCarries`), else the hand-built table. `table` forces the hand-built table; `grid` is the vendored library
   * data grid (header menus, resize, pinned identity column, sticky header, density). Phone cards,
   * list states and the pager are the same for both.
   */
  engine?: 'table' | 'grid';
  /** Enable built-in client-side sorting when `onSort` is not provided (default `true`). */
  sortable?: boolean;
  /** Initial sort state for built-in uncontrolled sorting. */
  defaultSort?: SortState;
  /** Controlled set of hidden column keys (e.g. from `useColumnVisibility` / `ListPage`). */
  hiddenColumns?: ReadonlySet<string>;
  /** Render a built-in column chooser strip above the table when used standalone without `ListPage`. */
  showColumnChooser?: boolean;
  /** Drawn at the start of the standalone column chooser strip, so search and Columns share one toolbar row. */
  toolbarStart?: React.ReactNode;
  emptyTitle?: string;
  emptySub?: React.ReactNode;
  emptyAction?: ActionSpec;
  /** Select outline when the page around the table already carries a filled action. */
  emptyActionVariant?: ButtonVariant;
  /** Empty copy and clear action when current filters exclude every row. */
  filteredEmpty?: FilteredEmptyOptions;
  /** The plural record name in lower case ("invoices"): the shared empty and no-match lines take it. */
  recordName?: string;
  errorTitle?: string;
  errorSub?: string;
  /**
   * Per-row overflow menu items (hidden until row hover). Return `undefined`
   * (or `[]`) for "no menu for this row" — a real per-row state (e.g. an
   * archived record with nothing left to do) — the trigger is simply omitted
   * for that row.
   */
  rowMenu?: (row: Row) => RowMenuItem[] | undefined;
  /** Starts deferred row-action reads when a person opens a row menu. */
  onRowMenuOpenChange?: (open: boolean) => void;
  className?: string;
  /** Omit the table's outer frame when it is embedded in an existing surface. */
  embedded?: boolean;
  /** Use no extra card inset when the containing settings surface already supplies it. */
  cardInset?: 'default' | 'none';
  /**
   * Opt-in (AC-TBL-CARDS-001): render the stacked record cards whenever the table's OWN width is below this many px,
   * not only below the `md` viewport. For a table in a column narrower than the viewport implies (the record layout,
   * beside the record panel), where its columns cannot fit and would otherwise scroll sideways inside a clipped box.
   */
  cardBelow?: number;
  /** Reduce vertical cell padding in the desktop table; the card branch keeps its own spacing. */
  compactRows?: boolean;
  /** Stable identity for saved column widths. */
  tableId?: string;
  /** Optional grouping key; each distinct group is introduced by an aligned in-table row. */
  groupBy?: (row: Row) => string;
  /** Optional value shown beside each group label (for example, the group's open balance). */
  groupHeader?: (label: string, rows: Row[]) => React.ReactNode;
  /** Optional heading content for a group key; when given it replaces the key AND the built-in row count. */
  groupLabel?: (key: string) => React.ReactNode;
  /** Optional fixed group order; every listed key gets a heading row even when it has no rows. */
  groupOrder?: readonly string[];
  /** The group heading cell spans every data column. Pass false to keep it in the first. */
  groupHeaderSpan?: boolean;
  /** Aligned subtotal/total rows rendered in a semantic <tfoot>; values are keyed by column key. */
  totals?: Array<{ key: string; label: React.ReactNode; values?: Record<string, React.ReactNode> }>;
  /** True result size when known. Leave unset while a paged result is still loading. */
  total?: number;
  /** A following page exists. The shared footer names the partial result and exposes its recovery action. */
  hasMore?: boolean;
  onLoadMore?: () => void;
  isLoadingMore?: boolean;
  loadMoreLabel?: string;
  /** Numbered pages at the foot (needs `total`). When set, the "Load more" footer is replaced by the shared pager. */
  pagination?: PaginationState;
  /** Slice the sorted client-side rows using the supplied page. */
  paginateRows?: boolean;
  /** A qualifying note shown beside the page count. */
  footerNote?: React.ReactNode;
  /** Optional controlled multi-row selection. */
  selection?: DataTableSelection<Row>;
  /** Callback notifying when the table's inner scrollport has overflowing content on the right. */
  onOverflowChange?: (overflowing: boolean) => void;
}

/** A failed table read must carry the callback for the table's own retry. */
export type DataTableProps<Row> = DataTablePropsBase<Row> & (
  | { state?: 'loading' | 'empty' | 'error'; onRetry: () => void }
  | { state?: 'loading' | 'empty'; onRetry?: () => void }
);

/** One identity, so a table without rows does not rebuild its grid on every render. */
const NO_ROWS: never[] = [];

/** Whether `ref`'s width is below `below` px — measured before paint, then followed with a ResizeObserver. An unmeasured
 *  width (0, e.g. no layout) reads as wide, so the table stays the default. Switching branches never changes the width
 *  (the parent column decides it), so this cannot oscillate. */
function useNarrowerThan(ref: React.RefObject<HTMLElement | null>, below: number | undefined): boolean {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!below || !el) {
      setNarrow(false);
      return;
    }
    const decide = () => {
      const w = el.getBoundingClientRect().width;
      setNarrow(w > 0 && w < below);
    };
    decide();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(decide);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, below]);
  return narrow;
}

/**
 * Generic, typed data table (the signature surface). Presentational: the three
 * async states delegate to ListState via the `state` prop. Rows are keyboard-
 * activatable; sortable headers expose aria-sort.
 *
 * Mobile reflow (OD-W4-4, AC-IXD-MOBILE-W4-C1) — SINGLE render:
 * - `useIsDesktop()` reads `(min-width: 768px)` synchronously at first paint and
 *   re-renders on viewport change. EXACTLY ONE branch is in the DOM at a time:
 *   - At `md`+ (≥768px): the same desktop `<table>` branch and behaviors.
 *   - Below `md` (<768px): a stacked card list — each row maps to a card with the
 *     first column as the activation title and the remaining columns as a <dl>
 *     label:value list. All data is shown (no column dropped).
 * - Because only one branch renders, each cell's content (text + interactive
 *   controls) appears exactly ONCE in the DOM/AT tree — no duplication, no
 *   aria-hidden, no `hidden`/`md:hidden` CSS toggle, and no dup-match test tax.
 */
export function DataTable<Row>({
  rows,
  columns: allColumns,
  rowKey,
  onActivate,
  rowHref,
  rowLabel,
  rowTarget,
  wholeRows = Boolean(rowTarget),
  rowTestId,
  selectedKey,
  sort,
  onSort,
  onSortChange,
  engine,
  sortable = true,
  defaultSort,
  hiddenColumns: controlledHiddenColumns,
  showColumnChooser = false,
  toolbarStart,
  state,
  emptyTitle: emptyTitleProp,
  emptySub,
  emptyAction,
  emptyActionVariant,
  filteredEmpty,
  recordName,
  errorTitle = 'Could not load',
  errorSub,
  onRetry,
  rowMenu,
  onRowMenuOpenChange,
  className,
  embedded = false,
  cardInset = 'default',
  cardBelow,
  compactRows = false,
  accessibleName,
  mobileCardTitle,
  mobileCardDetails,
  cardLines,
  rowExpander,
  rowDetail,
  openRowIds,
  cardValuesEnd,
  cardFootColumn,
  cardMenuCorner,
  tableId,
  groupBy,
  groupHeader,
  groupLabel,
  groupOrder,
  groupHeaderSpan = true,
  totals,
  total,
  hasMore = false,
  onLoadMore,
  isLoadingMore = false,
  loadMoreLabel,
  footerNote,
  pagination,
  paginateRows = false,
  selection,
  onOverflowChange,
}: DataTableProps<Row>) {
  const { t } = useTranslation('projects');
  const userId = useContext(AuthContext)?.currentUser?.id;
  const internalVisibility = useColumnVisibility(
    controlledHiddenColumns === undefined ? tableId : undefined,
    allColumns,
    userId,
  );
  const activeHiddenColumns = controlledHiddenColumns ?? internalVisibility.hiddenColumns;

  const isControlledSort = Boolean(onSort);
  const [internalSort, setInternalSort] = useState<SortState | undefined>(defaultSort);
  const activeSort = isControlledSort ? sort : internalSort;
  const handleSort = isControlledSort
    ? onSort
    : (key: string) => setInternalSort((current) => cycleSort(current, key));

  const setSortExact = onSortChange
    ?? (isControlledSort ? (next: SortState | undefined) => { const key = next?.key ?? activeSort?.key; if (key) onSort?.(key); } : setInternalSort);
  const paginationPage = pagination?.page;
  const paginationSize = pagination?.pageSize;
  const displayRows = useMemo(
    () => {
      const sorted = isControlledSort || !activeSort ? rows : sortTableRows(rows, allColumns, activeSort);
      return paginateRows && paginationPage !== undefined && paginationSize !== undefined
        ? sorted.slice((paginationPage - 1) * paginationSize, paginationPage * paginationSize) : sorted;
    },
    [isControlledSort, activeSort, rows, allColumns, paginateRows, paginationPage, paginationSize],
  );

  const visibleColumns = useMemo(() => {
    const nonExport = allColumns.filter((column) => !column.exportOnly);
    const afterChooser = activeHiddenColumns.size === 0
      ? nonExport
      : nonExport.filter((column, index) => !isColumnHideable(column, index) || !activeHiddenColumns.has(column.key));
    return dropBlankColumns(afterChooser, displayRows, totals, !state);
  }, [allColumns, activeHiddenColumns, displayRows, totals, state]);
  // The row memo (#2102) keys on the columns array's identity. The blank-column filter returns a new
  // array whenever `rows` changes, so keep the previous one while its members are unchanged.
  const stableColumns = useRef(visibleColumns);
  if (
    stableColumns.current !== visibleColumns
    && (stableColumns.current.length !== visibleColumns.length
      || stableColumns.current.some((column, index) => column !== visibleColumns[index]))
  ) stableColumns.current = visibleColumns;
  const columns = stableColumns.current;
  const { columnSizing, onColumnSizingChange, persistColumnSizing } = useTableColumnSizing(
    tableId,
    userId,
    columns as Column<unknown>[],
  );
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const tableInstanceId = useId().replace(/:/g, '');
  const caveatId = `datatable-caveat-${tableInstanceId}`;
  const caveats = columns.flatMap((column) => column.caveat ? [column.caveat] : []);
  const rootRef = useRef<HTMLDivElement>(null);
  const accessibleRowLabel = (row: Row) => {
    const label = rowLabel?.(row);
    const openLabel = label?.match(/^Open (.+)$/);
    return openLabel
      ? t('table.openRow', 'Open {{name}}', { name: openLabel[1] })
      : label;
  };
  const wideViewport = useIsDesktop();
  const narrowTable = useNarrowerThan(rootRef, cardBelow);
  const isDesktop = wideViewport && !narrowTable;
  // The grid carries every feature but one: it pins columns from the left edge inward, so a `stickyLeft`
  // column that is not the first would move beside the first. Such a table keeps the hand-built renderer.
  const gridCarries = !columns.some((column, index) => index > 0 && column.stickyLeft);
  const useGrid = engine === 'grid' || (engine === undefined && gridCarries);
  // Overflow-lifecycle contract: whenever the branch decision is NOT desktop, report
  // `onOverflowChange?.(false)` so the consumer's scroll mask (the assistant records table's
  // `data-table-widget-scroll-mask`) never stays painted over the mobile cards — at the
  // initial mobile render and whenever the viewport leaves desktop. The desktop module
  // owns the seam hook and unmounts on that transition, so this report lives at the
  // owner level, which stays mounted across the switch and never fires on a whole-table
  // unmount (identical to the pre-extraction component's disabled-branch report).
  useLayoutEffect(() => {
    if (!isDesktop) onOverflowChange?.(false);
  }, [isDesktop, onOverflowChange]);
  const tableColumns = useMemo<ColumnDef<DataTableFeatures, GridRow<Row>>[]>(() => columns.map((column) => {
    return {
      id: column.key,
      accessorFn: (row) => row,
      enableSorting: isColumnSortable(column, isControlledSort, sortable),
      header: () => column.header,
      ...(columnDefaultSize(column) !== undefined ? { size: columnDefaultSize(column) } : {}),
      ...(columnMinSize(column) !== undefined ? { minSize: columnMinSize(column) } : {}),
      ...(columnMaxSize(column) !== undefined ? { maxSize: columnMaxSize(column) } : {}),
    };
  }), [columns, isControlledSort, sortable]);
  // A screen passes a new `rowKey` on every pass. The same ids stay the same array, so the grid keeps its rows (#3785).
  const nextRowIds = useMemo(() => displayRows.map((row, index) => rowKey(row) || String(index)), [rowKey, displayRows]);
  const stableRowIds = useRef(nextRowIds);
  if (stableRowIds.current.length !== nextRowIds.length || stableRowIds.current.some((id, index) => id !== nextRowIds[index])) stableRowIds.current = nextRowIds;
  const currentRowIds = stableRowIds.current;
  const rowSelectionState = useMemo<RowSelectionState>(
    () => Object.fromEntries([...(selection?.selectedIds ?? [])].map((id) => [id, true])),
    [selection?.selectedIds],
  );
  const updateSelection = (updater: Updater<RowSelectionState>) => {
    if (!selection) return;
    const nextState = typeof updater === 'function' ? updater(rowSelectionState) : updater;
    const visibleIds = new Set(currentRowIds);
    const nextIds = new Set([...selection.selectedIds].filter((id) => !visibleIds.has(id)));
    for (const [id, isSelected] of Object.entries(nextState)) {
      if (isSelected) nextIds.add(id);
    }
    selection.onChange(nextIds);
  };
  const table = useTable<DataTableFeatures, GridRow<Row>>({
    features: dataTableFeatures,
    data: displayRows as GridRow<Row>[],
    columns: tableColumns,
    getRowId: (_row, index) => currentRowIds[index] ?? String(index),
    manualSorting: true,
    enableColumnResizing: isDesktop,
    enableRowSelection: Boolean(selection),
    state: {
      sorting: activeSort ? [{ id: columns.find((column) => (column.sortKey ?? column.key) === activeSort.key)?.key ?? activeSort.key, desc: activeSort.dir === 'desc' }] : [],
      columnSizing,
      rowSelection: rowSelectionState,
    },
    onRowSelectionChange: updateSelection,
    onColumnSizingChange,
  });
  const modelRows = table.getRowModel().rows;
  // True only between a pointer resize's down and up (#2102): the body freezes while the
  // drag moves (widths travel via CSS variables on <table>), so per-move renders touch the
  // ~10 header cells and never the 200×N body cells.
  const isResizingColumn = Boolean(table.state.columnResizing.isResizingColumn);
  const toggleGroup = (group: string) => setCollapsedGroups((current) => {
    const next = new Set(current);
    if (next.has(group)) next.delete(group);
    else next.add(group);
    return next;
  });
  const groupedRows: GroupedRowEntry<Row>[] = useMemo(() => {
    if (!groupBy) return modelRows.map((modelRow) => ({ type: 'data' as const, modelRow, group: undefined }));
    const groups = new Map<string, typeof modelRows>((groupOrder ?? []).map((key) => [key, []]));
    for (const modelRow of modelRows) {
      const group = groupBy(modelRow.original);
      const grouped = groups.get(group);
      if (grouped) grouped.push(modelRow);
      else groups.set(group, [modelRow]);
    }
    return Array.from(groups, ([label, groupRows]) => ({ type: 'group' as const, label, rows: groupRows }))
      .flatMap((group) => [{ type: 'heading' as const, label: group.label, count: group.rows.length, rows: group.rows }, ...group.rows.map((modelRow) => ({ type: 'data' as const, modelRow, group: group.label }))]);
  }, [groupBy, groupOrder, modelRows]);
  // The first screenful is drawn at once and the rest right after it. The grid does the same for its own rows.
  const firstRows = useFirstRows(groupedRows.length, isDesktop ? firstTableRows(columns) : 8, wholeRows);
  const drawnRows = useMemo(() => (firstRows < groupedRows.length ? groupedRows.slice(0, firstRows) : groupedRows), [groupedRows, firstRows]);
  const groupToggle = (key: string, count: number) => (
    <button type="button" className="min-h-6" aria-expanded={!collapsedGroups.has(key)} onClick={() => toggleGroup(key)}>
      {groupLabel ? groupLabel(key) : <>{key}<span className="ml-2 font-normal text-muted-foreground">{count}</span></>}
    </button>
  );
  const colSpan = columns.length + (rowMenu ? 1 : 0) + (selection ? 1 : 0);
  // Select-all acts on the rows the user can see: a collapsed group's rows, and rows outside `rows`, keep their state.
  const visibleSelectionIds = groupedRows.flatMap((entry) =>
    entry.type !== 'data' || (entry.group && collapsedGroups.has(entry.group)) ? [] : [entry.modelRow.id]);
  // Cheap primitive for the memoised body (#2102): which visible rows are selected. The body
  // paints checkboxes from `modelRow.getIsSelected()` inside its own render, so without this
  // signature a frozen body would never repaint a selection toggle. `\u0000` cannot appear in a
  // row id, so it is a safe joiner (a comma would collide `{'a,b'}` with `{'a','b'}`).
  const selectedVisibleSignature = selection
    ? visibleSelectionIds.filter((id) => selection.selectedIds.has(id)).sort().join('\u0000')
    : '';
  const visibleSelectionCount = visibleSelectionIds.filter((id) => selection?.selectedIds.has(id)).length;
  const selectAllChecked: boolean | 'mixed' = visibleSelectionCount === 0
    ? false
    : visibleSelectionCount === visibleSelectionIds.length ? true : 'mixed';
  const toggleAllRows = (checked: boolean) => {
    table.setRowSelection((current) => {
      const next = { ...current };
      for (const id of visibleSelectionIds) {
        if (checked) next[id] = true;
        else delete next[id];
      }
      return next;
    });
  };
  const selectionLabel = (row: Row, primaryColumn?: Column<Row>) => selection?.rowLabel?.(row)
    ?? t('table.selectRow', 'Select {{row}}', { row: rowLabel?.(row)?.replace(/^Open\s+/i, '') ?? primaryColumn?.primaryTitle?.(row) ?? rowKey(row) });

  // A list's phone toolbar row has a slot for the sort: cards carry no sort headers, so the table draws its sort there.
  const phoneSortTarget = useContext(ListPhoneSortContext);
  const phoneSortable = !isDesktop && phoneSortTarget && (!isControlledSort || onSortChange)
    ? columns.filter((column) => !column.exportOnly && isColumnSortable(column, isControlledSort && !onSortChange, sortable)) : [];
  const phoneSort = phoneSortable.length > 0 && phoneSortTarget ? createPortal(
    <NativeSelect aria-label={t('ui:table.sort', 'Sort')} size="sm" className="w-full min-w-0 max-w-full font-medium [&>select]:min-h-11 [&>select]:pl-2.5 [&>select]:pr-7 [&>select]:text-ellipsis"
      value={activeSort ? `${activeSort.key}:${activeSort.dir}` : ''}
      onChange={(event) => {
        const value = event.target.value;
        if (!value) { setSortExact(undefined); return; }
        const [key, dir] = value.split(':');
        setSortExact({ key, dir: dir as 'asc' | 'desc' });
      }}>
      <option value="">{t('ui:table.sortDefault', 'Sort')}</option>
      {phoneSortable.flatMap((column) => {
        const key = column.sortKey ?? column.key;
        const label = column.label ?? (typeof column.header === 'string' ? column.header : column.key);
        return (['asc', 'desc'] as const).map((dir) => <option key={`${key}:${dir}`} value={`${key}:${dir}`}>{label} {dir === 'asc' ? '↑' : '↓'}</option>);
      })}
    </NativeSelect>,
    phoneSortTarget,
  ) : null;

  const listFooter = useContext(ListFooterContext);
  const tableHasFooter = Boolean((pagination && total !== undefined) || (!pagination && (hasMore || total !== undefined)));
  const registerTableFooter = listFooter?.registerTableFooter;
  const frameHasPager = listFooter?.frameHasPager ?? false;
  useLayoutEffect(() => {
    if (!tableHasFooter || frameHasPager || !registerTableFooter) return;
    return registerTableFooter();
  }, [tableHasFooter, frameHasPager, registerTableFooter]);

  // Shared ListState node — rendered once and reused in both branches via a
  // local variable so the async-state code is one source of truth.
  const listStateNode = state ? (
    <>
      {state === 'loading' && <ListState variant="loading" shape="table" columns={Math.min(colSpan, 8)} rows={6} />}
      {state === 'empty' && (
        <ListState
          variant="empty"
          title={filteredEmpty
            ? filteredEmpty.message ?? (recordName ? t('ui:listState.noMatch', { record: recordName, defaultValue: 'No {{record}} match these filters.' }) : t('ui:listState.noMatchDefault', 'Nothing matches these filters.'))
            : emptyTitleProp ?? (recordName ? t('ui:listState.empty', { record: recordName, defaultValue: 'No {{record}} yet.' }) : t('table.emptyDefault', 'Nothing here yet'))}
          sub={filteredEmpty ? undefined : emptySub}
          icon={filteredEmpty ? 'search' : undefined}
          action={filteredEmpty
            ? { label: filteredEmpty.clearFiltersLabel ?? t('ui:listState.clearAllFilters', 'Clear all filters'), onClick: filteredEmpty.onClearFilters }
            : emptyAction}
          actionVariant={filteredEmpty ? 'outline' : emptyActionVariant}
        />
      )}
      {state === 'error' && (
        <ListState
          variant="error"
          title={errorTitle}
          sub={errorSub}
          onRetry={onRetry}
        />
      )}
    </>
  ) : null;

  return (
    <TableFrame ref={rootRef} framed={!embedded} clip={!embedded} className={cn(
      'min-w-0 max-w-full',
      cardInset === 'none' && '[&_[data-dt-cards]>li]:px-0',
      className,
    )}>
      {phoneSort}
      {showColumnChooser && isDesktop && (!state || toolbarStart) && (
        <div className="flex items-center justify-between gap-2 border-b border-border bg-card px-[var(--table-cell-inset)] py-1.5 print:hidden">
          {toolbarStart ?? <span />}
          <ColumnChooser {...internalVisibility.columnsConfig} />
        </div>
      )}
      {state === 'empty' ? listStateNode : isDesktop && useGrid ? (
        <DataTableGrid
          instanceId={tableInstanceId}
          columns={columns}
          // A table that is loading or failed shows its state in place of rows and groups.
          rows={state ? NO_ROWS as Row[] : displayRows}
          rowIds={currentRowIds}
          groupBy={groupBy}
          groupOrder={state ? undefined : groupOrder}
          collapsedGroups={collapsedGroups}
          onToggleGroup={toggleGroup}
          accessibleName={accessibleName}
          rowTestId={rowTestId}
          selectedKey={selectedKey}
          selection={selection && {
            state: rowSelectionState,
            onChange: updateSelection,
            rowLabel: selectionLabel,
            allChecked: selectAllChecked,
            onToggleAll: toggleAllRows,
            disabled: state !== undefined || visibleSelectionIds.length === 0,
          }}
          totals={totals}
          groupLabel={groupLabel}
          groupHeader={groupHeader}
          groupHeaderSpan={groupHeaderSpan}
          caveatId={caveatId}
          onOverflowChange={onOverflowChange}
          failed={state === 'error'}
          onActivate={onActivate}
          accessibleRowLabel={accessibleRowLabel}
          rowHref={rowHref}
          rowTarget={rowTarget}
          wholeRows={wholeRows}
          rowMenu={rowMenu}
          rowExpander={rowExpander}
          rowDetail={rowDetail}
          openRowIds={openRowIds}
          onRowMenuOpenChange={onRowMenuOpenChange}
          sort={activeSort}
          onSortChange={setSortExact}
          sortableColumn={(column) => isColumnSortable(column, isControlledSort, sortable)}
          columnSizing={columnSizing}
          onColumnSizingChange={onColumnSizingChange}
          persistColumnSizing={persistColumnSizing}
          emptyMessage={listStateNode}
          dense
          compactRows={compactRows}
        />
      ) : isDesktop ? (
        <DataTableDesktop
          columns={columns}
          table={table}
          groupedRows={drawnRows}
          collapsedGroups={collapsedGroups}
          groupToggle={groupToggle}
          groupHeader={groupHeader}
          groupHeaderSpan={groupHeaderSpan}
          tableInstanceId={tableInstanceId}
          caveatId={caveatId}
          accessibleName={accessibleName}
          onActivate={onActivate}
          rowHref={rowHref}
          rowLabel={rowLabel}
          accessibleRowLabel={accessibleRowLabel}
          rowTarget={rowTarget}
          rowTestId={rowTestId}
          selectedKey={selectedKey}
          rowMenu={rowMenu}
          onRowMenuOpenChange={onRowMenuOpenChange}
          selection={selection}
          selectAllChecked={selectAllChecked}
          toggleAllRows={toggleAllRows}
          selectionLabel={selectionLabel}
          visibleSelectionIds={visibleSelectionIds}
          state={state}
          listStateNode={listStateNode}
          totals={totals}
          onSort={handleSort}
          columnSizing={columnSizing}
          compactRows={compactRows}
          persistColumnSizing={persistColumnSizing}
          isResizingColumn={isResizingColumn}
          selectedVisibleSignature={selectedVisibleSignature}
          onOverflowChange={onOverflowChange}
        />
      ) : (
        <DataTableMobile
          columns={columns}
          groupedRows={drawnRows}
          collapsedGroups={collapsedGroups}
          groupToggle={groupToggle}
          groupHeader={groupHeader}
          tableInstanceId={tableInstanceId}
          accessibleName={accessibleName}
          onActivate={onActivate}
          rowHref={rowHref}
          rowLabel={rowLabel}
          accessibleRowLabel={accessibleRowLabel}
          rowTarget={rowTarget}
          rowTestId={rowTestId}
          selectedKey={selectedKey}
          rowMenu={rowMenu}
          onRowMenuOpenChange={onRowMenuOpenChange}
          selection={selection}
          selectAllChecked={selectAllChecked}
          toggleAllRows={toggleAllRows}
          selectionLabel={selectionLabel}
          visibleSelectionIds={visibleSelectionIds}
          state={state}
          listStateNode={listStateNode}
          totals={totals}
          mobileCardTitle={mobileCardTitle}
          mobileCardDetails={mobileCardDetails}
          cardLines={cardLines}
          rowExpander={rowExpander}
          rowDetail={rowDetail}
          cardValuesEnd={cardValuesEnd}
          cardFootColumn={cardFootColumn}
          cardMenuCorner={cardMenuCorner}
        />
      )}
      {caveats.length > 0 && <p id={caveatId} className="border-t border-border/70 px-[var(--table-cell-inset)] py-2 text-control text-muted-foreground">
        {caveats.map((caveat, index) => <React.Fragment key={index}>{index > 0 && ' '}<span className="text-warning-foreground">*</span> {caveat.reason}{caveat.remedy && <> {caveat.remedy}</>}</React.Fragment>)}
      </p>}
      {!frameHasPager && pagination && total !== undefined && <PaginationFooter pagination={pagination} total={total} shown={displayRows.length} note={footerNote} />}
      {(!frameHasPager || hasMore) && !pagination && (hasMore || (total !== undefined && total > 0)) && (
        <ListState
          variant="partial"
          partialLayout="centeredAction"
          className="border-t border-border/70 px-3 py-2.5"
          title={total !== undefined
            ? t('ui.listPage.showingOf', { ns: 'common', defaultValue: 'Showing {{count}} of {{total}}', count: rows.length, total })
            : t('listPage.loadedMoreAvailable', { defaultValue: '{{count}} loaded, more available', count: rows.length })}
          action={hasMore && onLoadMore ? {
            label: loadMoreLabel ?? 'Load more',
            onClick: onLoadMore,
            loading: isLoadingMore,
          } : undefined}
        />
      )}
    </TableFrame>
  );
}

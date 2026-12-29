import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  useTable,
  type ColumnDef,
  type ColumnPinningState,
  type ColumnSizingState,
  type ExpandedState,
  type RowSelectionState,
  type SortingState,
  type Updater,
} from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { DataGrid, dataGridFeatures, type DataGridFeatures } from '@/src/components/reui/data-grid/data-grid';
import type { DataGridI18nOverrides } from '@/src/components/reui/data-grid/data-grid-i18n';
import { ChevronRightIcon } from 'lucide-react';
import {
  DataGridTable,
  DataGridTableFillFootCell,
  DataGridTableFootRow,
  DataGridTableFootRowCell,
} from '@/src/components/reui/data-grid/data-grid-table';
import { DataGridColumnHeader } from '@/src/components/reui/data-grid/data-grid-column-header';
import { cn } from '@/src/lib/ui/cn';
import { Button } from '@/src/components/blocks/ActionButton';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { RowMenu, type RowMenuItem } from './RowMenu';
import { RowOpenControl } from '@/src/components/blocks/RowOpenControl';
import { LeadSlot, PrimaryCell } from './DataTableShared';
import { columnAlignmentClass, isNumericColumn, numericColumnClass } from './dataTableColumns';
import { columnDefaultSize, columnMaxSize, columnMinSize } from '@/src/hooks/useTableColumnSizing';
import { extractNodeText } from './dataTableSort';
import { rowContentKey, useLiveRowProps } from '@/src/hooks/useLiveRowProps';
import { firstTableRows, useFirstRows } from '@/src/hooks/useFirstRows';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { useResponsiveColumns } from './useResponsiveColumns';
import { splitColumnWidths } from './splitColumnWidths';
import { headerMinWidth, useUnwrappedColumnWidths } from './useUnwrappedColumnWidths';
import type { Column, DataTableProps, SortState } from './DataTable';

/**
 * The library grid body of `DataTable` (`engine="grid"`, desktop branch only).
 *
 * Behaviour comes from the vendored data grid on TanStack Table v9: header menus (sort, pin),
 * column resize, a pinned identity column, a sticky header inside a bounded scroll area, and
 * group rows as expandable tree rows. Look comes from DESIGN.md tokens (see the `pmo:` notes in
 * the vendored files). `DataTable` keeps everything else: visible columns, blank-column drop,
 * sorting rules, saved widths, list states, the mobile cards and the pager below.
 */
type GridDatum<Row> =
  | { kind: 'row'; id: string; row: Row }
  | { kind: 'group'; id: string; label: string; count: number; members: Row[]; subRows: GridDatum<Row>[] };

/** Ticked rows. `DataTable` owns the set; the grid draws the boxes and reports each change. */
export interface GridSelection<Row> {
  state: RowSelectionState;
  onChange: (updater: Updater<RowSelectionState>) => void;
  rowLabel: (row: Row, primaryColumn?: Column<Row>) => string;
  allChecked: boolean | 'mixed';
  onToggleAll: (checked: boolean) => void;
  disabled: boolean;
}

export interface DataTableGridProps<Row> {
  /** Prefix for the ids of the parts one element names or describes. */
  instanceId: string;
  columns: Column<Row>[];
  rows: Row[];
  rowIds: string[];
  groupBy?: (row: Row) => string;
  groupOrder?: readonly string[];
  groupLabel?: (key: string) => React.ReactNode;
  /** Content beside a group's name, from the group's rows. */
  groupHeader?: (label: string, rows: Row[]) => React.ReactNode;
  /** The group heading is one cell across the whole row. */
  groupHeaderSpan?: boolean;
  /** Names of the groups a person closed. */
  collapsedGroups: ReadonlySet<string>;
  onToggleGroup: (label: string) => void;
  onActivate?: (row: Row) => void;
  accessibleRowLabel: (row: Row) => string | undefined;
  rowHref?: (row: Row) => string | undefined;
  rowTarget?: (row: Row) => string | undefined;
  wholeRows: boolean;
  rowTestId?: (row: Row) => string | undefined;
  accessibleName?: string;
  /** The row that is open beside the list. */
  selectedKey?: string;
  selection?: GridSelection<Row>;
  totals?: DataTableProps<Row>['totals'];
  /** Id of the note that explains the marked columns. */
  caveatId: string;
  /** Hears whether content is hidden past the right edge. */
  onOverflowChange?: (overflowing: boolean) => void;
  rowMenu?: (row: Row) => RowMenuItem[] | undefined;
  rowExpander?: (row: Row) => React.ReactNode;
  rowDetail?: (row: Row, card: boolean) => React.ReactNode;
  openRowIds?: ReadonlySet<string>;
  onRowMenuOpenChange?: (open: boolean) => void;
  sort?: SortState;
  onSortChange: (next: SortState | undefined) => void;
  sortableColumn: (column: Column<Row>) => boolean;
  columnSizing: ColumnSizingState;
  onColumnSizingChange: (updater: Updater<ColumnSizingState>) => void;
  persistColumnSizing: () => void;
  dense?: boolean;
  /** Two-line rows keep their height: less space above and below the text. */
  compactRows?: boolean;
  isLoading?: boolean;
  /** A failed read: the headers stay for a screen reader only. */
  failed?: boolean;
  /** Shown in place of rows when there are none (the list's empty or error state). */
  emptyMessage?: React.ReactNode;
  /** Optional height bound for a grid in a constrained surface. */
  maxHeight?: string;
}

const ROW_MENU_COLUMN = '__row-menu';
const ROW_MENU_WIDTH = 40;
const SELECT_COLUMN = '__select';
const SELECT_WIDTH = 40;
const NO_SELECTION: RowSelectionState = {};

const INTERACTIVE = 'button, a, select, input, textarea, label, [role="checkbox"], [role="menuitem"], [contenteditable]';

/** A click on a control inside a cell (a select, a link, a button) never opens the row. */
function guarded(content: React.ReactNode): React.ReactNode {
  if (content == null || typeof content === 'string' || typeof content === 'number') return content;
  return <span className="contents" onClick={(event) => { if ((event.target as HTMLElement).closest?.(INTERACTIVE)) event.stopPropagation(); }}>{content}</span>;
}

/** A plain text or number cell gets its full text as a tooltip, so a truncated value stays readable. */
function withTitle(node: React.ReactNode): React.ReactNode {
  return typeof node === 'string' || typeof node === 'number' ? <span title={String(node)}>{node}</span> : node;
}

/** The grid's own labels (header menu, group toggle, states) in the viewer's language. */
function useGridI18n(): DataGridI18nOverrides {
  const { t, i18n } = useTranslation();
  return useMemo(() => ({
    labels: {
      sortAscending: t('ui:table.grid.sortAscending', 'Sort ascending'),
      sortDescending: t('ui:table.grid.sortDescending', 'Sort descending'),
      pinColumnStart: t('ui:table.grid.pinColumnStart', 'Pin to left'),
      pinColumnEnd: t('ui:table.grid.pinColumnEnd', 'Pin to right'),
      moveColumnStart: t('ui:table.grid.moveColumnStart', 'Move to left'),
      moveColumnEnd: t('ui:table.grid.moveColumnEnd', 'Move to right'),
      columnsMenu: t('ui:table.grid.columnsMenu', 'Columns'),
      unpinColumn: (column: string) => t('ui:table.grid.unpinColumn', 'Unpin {{column}} column', { column }),
      toggleColumns: t('ui:table.grid.toggleColumns', 'Show or hide columns'),
      resizeColumn: (column: string) => t('ui:table.grid.resizeColumn', 'Resize {{column}} column', { column }),
      selectRow: t('ui:table.grid.selectRow', 'Select row'),
      selectAll: t('ui:table.grid.selectAll', 'Select all'),
      expandRow: t('ui:table.grid.expandRow', 'Expand group'),
      collapseRow: t('ui:table.grid.collapseRow', 'Collapse group'),
      loading: t('ui:table.grid.loading', 'Loading…'),
      empty: t('ui:table.grid.empty', 'Nothing here yet'),
      allRowsLoaded: t('ui:table.grid.allRowsLoaded', 'All records loaded'),
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps -- labels follow the active language
  }), [t, i18n.language]);
}

/** 12 px at each side of a cell, through the shared inset variable, so a column that sets its own inset keeps it. */
const CELL_INSET = '[--table-cell-inset:0.75rem] px-[var(--table-cell-inset)]';

export function DataTableGrid<Row>({
  instanceId,
  columns: allColumns,
  rows,
  rowIds,
  groupBy,
  groupOrder,
  groupLabel,
  groupHeader,
  groupHeaderSpan = false,
  collapsedGroups,
  onToggleGroup,
  onActivate,
  accessibleRowLabel: rowLabelOf,
  rowHref,
  rowTarget,
  wholeRows,
  rowTestId,
  accessibleName,
  selectedKey,
  selection,
  totals,
  caveatId,
  onOverflowChange,
  rowMenu,
  rowExpander,
  rowDetail,
  openRowIds,
  onRowMenuOpenChange,
  sort,
  onSortChange,
  sortableColumn,
  columnSizing,
  onColumnSizingChange,
  persistColumnSizing,
  dense = false,
  compactRows = false,
  isLoading = false,
  failed = false,
  emptyMessage,
  maxHeight,
}: DataTableGridProps<Row>) {
  const { t } = useTranslation();
  const gridI18n = useGridI18n();
  const columns = useResponsiveColumns(allColumns);
  const primaryKey = columns[0]?.key;
  // The leftover width goes to the column that names the row: the first primary column, else the first column.
  const fillIndex = Math.max(0, columns.findIndex((col) => col.kind === 'primary'));
  const hasRowMenu = Boolean(rowMenu);
  const hasSelection = Boolean(selection);
  const lastColumn = columns.length > 1 ? columns[columns.length - 1] : undefined;
  const endKey = lastColumn?.stickyEnd ? lastColumn.key : undefined;
  // The identity column is always pinned, with the tick box before it.
  const columnPinning = useMemo<ColumnPinningState>(
    () => ({ start: [...(hasSelection ? [SELECT_COLUMN] : []), ...(primaryKey ? [primaryKey] : [])], end: [...(endKey ? [endKey] : []), ...(hasRowMenu ? [ROW_MENU_COLUMN] : [])] }),
    [primaryKey, endKey, hasRowMenu, hasSelection],
  );

  const firstRows = useFirstRows(rows.length, firstTableRows(columns), wholeRows);
  const data = useMemo<GridDatum<Row>[]>(() => {
    const leaves = rows.map((row, index) => ({ kind: 'row' as const, id: rowIds[index] ?? String(index), row }));
    if (!groupBy) return firstRows < leaves.length ? leaves.slice(0, firstRows) : leaves;
    const groups = new Map<string, GridDatum<Row>[]>((groupOrder ?? []).map((key) => [key, []]));
    leaves.forEach((leaf) => {
      const key = groupBy(leaf.row);
      const members = groups.get(key);
      if (members) members.push(leaf);
      else groups.set(key, [leaf]);
    });
    // Every key of a fixed order keeps its heading, even with no rows.
    // A heading counts and adds up all its rows, also while only the first ones are drawn.
    let left = firstRows;
    return [...groups].map(([label, members]) => {
      const subRows = left < members.length ? members.slice(0, left) : members;
      if (!collapsedGroups.has(label)) left -= subRows.length;
      return { kind: 'group' as const, id: `group:${label}`, label, count: members.length, members: members.flatMap((member) => (member.kind === 'row' ? [member.row] : [])), subRows };
    });
  }, [rows, rowIds, groupBy, groupOrder, firstRows, collapsedGroups]);

  const expanded = useMemo<ExpandedState>(
    () => Object.fromEntries([...data.filter((datum) => datum.kind === 'group' && !collapsedGroups.has(datum.label)).map((datum) => datum.id), ...(openRowIds ?? [])].map((id) => [id, true])),
    [data, collapsedGroups, openRowIds],
  );

  const sorting = useMemo<SortingState>(() => {
    if (!sort) return [];
    const column = columns.find((col) => (col.sortKey ?? col.key) === sort.key);
    return [{ id: column?.key ?? sort.key, desc: sort.dir === 'desc' }];
  }, [sort, columns]);
  const onSortingChange = (updater: Updater<SortingState>) => {
    const next = typeof updater === 'function' ? updater(sorting) : updater;
    const first = next[0];
    if (!first) return onSortChange(undefined);
    const column = columns.find((col) => col.key === first.id);
    onSortChange({ key: column?.sortKey ?? first.id, dir: first.desc ? 'desc' : 'asc' });
  };

  // Fit flexible columns to the scroller, retaining room for unwrapped figures and dates.
  // When those columns need more space, the table scrolls within its card.
  const scrollerRef = useRef<HTMLDivElement>(null);
  const scrollerId = useId();
  const [available, setAvailable] = useState<number>();
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });
  const updateScrollEdges = useCallback((scroller: HTMLDivElement) => {
    const { clientWidth, scrollWidth, scrollLeft } = scroller;
    const max = scrollWidth - clientWidth;
    const overflowing = clientWidth > 0 && max > 1;
    const left = overflowing && scrollLeft > 0.5;
    const right = overflowing && max - scrollLeft > 0.5;
    setScrollEdges((current) => current.left === left && current.right === right ? current : { left, right });
  }, []);

  useEffect(() => {
    const element = scrollerRef.current;
    if (!element) return;
    const update = () => {
      setAvailable(element.clientWidth || undefined);
      updateScrollEdges(element);
    };
    const onScroll = () => updateScrollEdges(element);
    const tableElement = element.querySelector('table');
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
    observer?.observe(element);
    if (tableElement) observer?.observe(tableElement);
    if (!observer) window.addEventListener('resize', update);
    element.addEventListener('scroll', onScroll, { passive: true });
    update();
    return () => {
      observer?.disconnect();
      if (!observer) window.removeEventListener('resize', update);
      element.removeEventListener('scroll', onScroll);
    };
  }, [updateScrollEdges]);

  useLayoutEffect(() => { onOverflowChange?.(scrollEdges.right); }, [scrollEdges.right, onOverflowChange]);

  const scrollColumns = (direction: -1 | 1) => {
    const element = scrollerRef.current;
    if (!element) return;
    const pinned = Array.from(element.querySelectorAll<HTMLElement>('thead th[data-pinned]'))
      .reduce((width, header) => width + header.offsetWidth, 0);
    // Advance at most the uncovered viewport width so a pinned column never causes us to skip cells.
    const step = Math.max(1, element.clientWidth - pinned);
    const max = element.scrollWidth - element.clientWidth;
    element.scrollLeft = Math.max(0, Math.min(max, element.scrollLeft + direction * step));
    updateScrollEdges(element);
  };
  const measuredColumns = useMemo(() => columns.map((col) => ({ key: col.key, unwrapped: col.kind === 'date' || col.kind === 'status' || isNumericColumn(col) })), [columns]);
  const { least: contentWidths, natural: naturalWidths, word: wordWidths } = useUnwrappedColumnWidths(scrollerRef, measuredColumns, rows, t, hasSelection ? 1 : 0);
  const fittedSizing = useMemo(() => {
    const tracks = columns.map((col) => {
      const unwrapped = col.kind === 'date' || col.kind === 'status' || isNumericColumn(col);
      const preferred = columnDefaultSize(col) ?? (unwrapped ? 96 : 190);
      const measured = contentWidths[col.key];
      const header = measured ?? headerMinWidth(typeof col.header === 'string' ? col.header : col.label ?? '');
      const declared = columnMinSize(col) ?? (unwrapped ? preferred : 120);
      const most = columnMaxSize(col);
      const natural = unwrapped ? measured : naturalWidths[col.key];
      // Text that fits a narrower column does not need the declared minimum. A column with one fixed width keeps it.
      const least = Math.max(declared === most ? declared : Math.min(declared, natural ?? declared), header);
      return {
        least,
        squeezed: unwrapped || declared === most ? undefined : Math.max(header, wordWidths[col.key] ?? least),
        preferred,
        most: most === undefined ? undefined : Math.max(most, least),
        natural: natural === undefined ? undefined : Math.max(natural, least),
        saved: columnSizing[col.key],
        grows: !unwrapped && col.kind !== 'status' && col.kind !== 'actions' && col.kind !== 'select',
      };
    });
    const reserved = (hasRowMenu ? ROW_MENU_WIDTH : 0) + (hasSelection ? SELECT_WIDTH : 0);
    return splitColumnWidths(tracks, available && available - reserved).map((size, index) => ({
      size,
      minSize: Math.min(size, tracks[index].least),
      // A wide screen can give a column more than its most. The grid would cut it back to that size.
      maxSize: tracks[index].most === undefined ? undefined : Math.max(tracks[index].most!, tracks[index].saved === undefined ? size : 0),
    }));
  }, [columns, columnSizing, hasRowMenu, hasSelection, available, contentWidths, naturalWidths, wordWidths]);

  // A row's label is asked for several times in one pass, and each answer is a translation.
  const labels = new Map<Row, string | undefined>();
  const accessibleRowLabel = (row: Row) => {
    if (!labels.has(row)) labels.set(row, rowLabelOf(row));
    return labels.get(row);
  };
  const numberLocale = getNumberLocale();
  // Rows that are not redrawn call the newest handler and menu item, not the one from the pass that drew them.
  const selectionLabel = selection?.rowLabel;
  const live = useLiveRowProps<Row, Column<Row>>({ onActivate, rowHref, rowMenu, accessibleRowLabel, selectionLabel: selectionLabel ?? (() => '') });
  // Painted cells per row object; a new column set, language or activation drops them all.
  // ponytail: whole-cache reset on any column change; per-column invalidation if that ever shows up in a profile.
  const cellCache = useMemo(
    () => new WeakMap<object, Map<string, { key: string; node: React.ReactNode }>>(),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the cache is keyed on what changes a cell's output
    [columns, t, numberLocale, Boolean(onActivate)],
  );

  // flexRender draws a function header as a component, so a new function on each rebuild is a new component
  // type: React would remount every header whenever the screen passes new columns. Each column keeps one
  // function that calls the newest renderer instead. Cells are called as plain functions (`plainCell`).
  const renderers = useRef(new Map<string, { latest: (ctx: never) => React.ReactNode; stable: (ctx: never) => React.ReactNode }>());
  const stableRenderer = <F,>(slot: string, render: F): F => {
    let entry = renderers.current.get(slot);
    if (!entry) {
      const created = { latest: render as unknown as (ctx: never) => React.ReactNode, stable: (ctx: never) => created.latest(ctx) };
      entry = created;
      renderers.current.set(slot, entry);
    }
    entry.latest = render as unknown as (ctx: never) => React.ReactNode;
    return entry.stable as unknown as F;
  };

  // The group's name is the toggle's name (the hand-built table's contract); the hint says what a click does.
  const groupHeading = useCallback((datum: Extract<GridDatum<Row>, { kind: 'group' }>) => {
    const open = !collapsedGroups.has(datum.label);
    const toggle = (
      <button
        type="button"
        aria-expanded={open}
        title={open ? gridI18n.labels?.collapseRow : gridI18n.labels?.expandRow}
        onClick={(event) => { event.stopPropagation(); onToggleGroup(datum.label); }}
        // A `GroupHeader` label draws its own chevron.
        className="inline-flex min-h-6 items-center gap-1.5 rounded-lg font-semibold text-foreground has-[[data-group-tone]]:[&>svg]:hidden"
      >
        <ChevronRightIcon aria-hidden className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-90')} />
        {groupLabel ? groupLabel(datum.label) : <>{datum.label}<span className="font-normal text-muted-foreground">{datum.count}</span></>}
      </button>
    );
    if (!groupHeader) return toggle;
    return <div className="flex flex-wrap items-center justify-between gap-x-4 font-semibold">{toggle}{groupHeader(datum.label, datum.members)}</div>;
  }, [collapsedGroups, gridI18n, onToggleGroup, groupLabel, groupHeader]);

  // A screen passes new callbacks on every pass. New column definitions make the grid build its headers and cells again, so
  // the definitions read the newest callbacks from here and change only when a column, a width or a feature does.
  const fresh = useRef({ selection, groupHeading, rowExpander, rowDetail });
  fresh.current = { selection, groupHeading, rowExpander, rowDetail };
  const canActivate = Boolean(onActivate);
  const hasRowExpander = Boolean(rowExpander);
  const hasRowDetail = Boolean(rowDetail);
  const sortableKeys = columns.map((col) => (sortableColumn(col) ? '1' : '0')).join('');
  const gridColumns = useMemo<ColumnDef<DataGridFeatures, GridDatum<Row>>[]>(() => {
    const defs: ColumnDef<DataGridFeatures, GridDatum<Row>>[] = columns.map((col, colIndex) => {
      const spoken = (typeof col.header === 'string' ? col.header : extractNodeText(col.header)).replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').trim();
      const title = col.label ?? (spoken || col.key.charAt(0).toUpperCase() + col.key.slice(1));
      const headerProps = React.isValidElement(col.header) ? (col.header.props as { title?: string; 'aria-label'?: string }) : undefined;
      const hint = headerProps?.title;
      const sortable = sortableKeys[colIndex] === '1';
      // A tooltip or a header of several lines is drawn as the caller wrote it. Its own text names the column.
      const ownHeader = col.caveat !== undefined || (React.isValidElement(col.header) && (!sortable || typeof col.header.type !== 'string'
        || React.Children.toArray((col.header.props as { children?: React.ReactNode }).children).some(React.isValidElement)));
      // The mark sits beside the name and outside it. The note below the table explains the mark.
      const caveatMark = col.caveat ? <span aria-hidden="true" className="ml-0.5 shrink-0 text-warning-foreground">*</span> : null;
      const labelId = `datatable-header-label-${instanceId}-${col.key}`;
      const minimum = columnMinSize(col);
      const alignClass = cn(columnAlignmentClass(col), numericColumnClass(col), col.colClassName);
      const { size, minSize, maxSize } = fittedSizing[colIndex];
      return {
        id: col.key,
        accessorFn: (datum) => datum,
        enableSorting: sortable,
        enablePinning: colIndex === 0 || col.key === endKey,
        enableResizing: minimum === undefined || minimum !== columnMaxSize(col), // a fixed column has no handle
        size,
        minSize,
        ...(maxSize !== undefined ? { maxSize } : {}),
        meta: {
          headerTitle: title,
          headerAriaLabel: headerProps?.['aria-label'] ?? (spoken || title),
          ...(ownHeader ? { headerLabelledBy: labelId } : {}),
          ...(col.caveat ? { headerDescribedBy: caveatId } : {}),
          rowHeader: (datum: GridDatum<Row>) => (datum.kind === 'group' ? colIndex === 0 : col.rowHeader === true),
          headerMenu: false, // a header click sorts on every column (the list block's contract); the identity column stays pinned
          // The last header keeps the inset of its cells, so its name lines up with its figures.
          headerClassName: cn(CELL_INSET, alignClass, 'whitespace-nowrap text-sm text-muted-foreground', columnAlignmentClass(col) === 'text-right' && '[&>div]:justify-end', columnAlignmentClass(col) === 'text-center' && '[&>div]:justify-center'),
          // DESIGN.md: a cell holds its text whole (a customer or project name wraps, never an ellipsis); the full text is also its title tooltip.
          // A cell's own `.truncate` span (a column's `cell()` often returns one) is rewritten like the hand-built table does: left alone, an inline `truncate` span neither clips nor wraps and its text runs over the next column.
          cellClassName: cn(CELL_INSET, alignClass, compactRows && 'py-0.5', 'text-sm break-words overflow-visible! text-clip! [&_.truncate]:break-words [&_.truncate]:overflow-visible [&_.truncate]:text-clip', col.kind === 'date' || isNumericColumn(col) ? 'whitespace-nowrap [&_.truncate]:whitespace-nowrap' : 'whitespace-normal! [&_.truncate]:whitespace-normal'),
          fillWidth: colIndex === fillIndex && columnSizing[col.key] === undefined,
          ...(colIndex === 0 && hasRowDetail ? { expandedContent: (datum: GridDatum<Row>) => (datum.kind === 'row' ? fresh.current.rowDetail?.(datum.row, false) : null) } : {}),
        },
        header: ({ column }) => (!sortable
          // A column that does not sort offers no button.
          ? <span data-header-label="" title={typeof col.header === 'string' ? col.header : undefined} className="inline-block whitespace-nowrap align-middle"><span id={labelId}>{col.header}</span>{caveatMark}</span>
          : ownHeader
            ? <DataGridColumnHeader column={column} title="" icon={<span><span id={labelId}>{col.header}</span>{caveatMark}</span>} />
          : hint
          // A header's own hover hint (its definition) stays on the library header.
          ? <div title={hint} className="flex h-full">{<DataGridColumnHeader column={column} title={title} />}</div>
          : <DataGridColumnHeader column={column} title={title} />),
        cell: ({ row }) => {
          const datum = row.original;
          if (datum.kind === 'group') {
            return colIndex === 0 ? fresh.current.groupHeading(datum) : null;
          }
          const record = datum.row;
          const label = colIndex === 0 ? live.accessibleRowLabel(record) : undefined;
          const href = colIndex === 0 ? live.rowHref(record) : undefined;
          // A cell is painted once per row object (#2102, the hand-built table's row memo): the same
          // element is handed back on a parent pass, so React skips it. Name and link are part of the key.
          const key = `${col.key}\u0000${label ?? ''}\u0000${href ?? ''}`;
          // A row can be a plain value (a category name), which a WeakMap cannot hold: its grid entry stands in.
          const owner: object = typeof record === 'object' && record !== null ? record : datum;
          let painted = cellCache.get(owner);
          if (!painted) cellCache.set(owner, (painted = new Map()));
          const hit = painted.get(col.key);
          if (hit && hit.key === key) return hit.node;
          const content = col.kind === 'primary'
            ? <PrimaryCell title={col.cell(record)} titleText={col.primaryTitle?.(record)} secondary={col.secondaryCell?.(record)} />
            : withTitle(col.cell(record));
          // Only a named row gets the open control (the hand-built table's `canActivate`): an unnamed one
          // would wrap the cell's own link in a button with no name.
          const open = colIndex === 0 && canActivate && label && col.ownActivation !== true;
          const node = colIndex !== 0 ? guarded(content) : (
            <LeadSlot lead={hasRowExpander ? <>{guarded(fresh.current.rowExpander?.(record))}{col.lead?.(record)}</> : col.lead?.(record)}>
              {open
                ? <RowOpenControl href={href} label={label} onActivate={() => live.onActivate(record)}>{content}</RowOpenControl>
                : guarded(content)}
            </LeadSlot>
          );
          painted.set(col.key, { key, node });
          return node;
        },
      };
    });
    if (hasSelection) {
      const selectAll = t('table.selectAllRows', { ns: 'projects', defaultValue: 'Select all rows' });
      defs.unshift({
        id: SELECT_COLUMN,
        accessorFn: (datum) => datum,
        enableSorting: false,
        enableResizing: false,
        enableHiding: false,
        size: SELECT_WIDTH,
        minSize: SELECT_WIDTH,
        maxSize: SELECT_WIDTH,
        meta: { headerTitle: selectAll },
        header: () => {
          const current = fresh.current.selection;
          return current ? <Checkbox checked={current.allChecked} onChange={current.onToggleAll} label={selectAll} disabled={current.disabled} /> : null;
        },
        cell: ({ row }) => (row.original.kind === 'row' ? (
          <span onClick={(event) => event.stopPropagation()}>
            <Checkbox checked={row.getIsSelected()} onChange={(checked) => row.toggleSelected(checked)} label={live.selectionLabel(row.original.row, columns[0])} />
          </span>
        ) : null),
      });
    }
    if (hasRowMenu) {
      defs.push({
        id: ROW_MENU_COLUMN,
        accessorFn: (datum) => datum,
        enableSorting: false,
        enableResizing: false,
        enableHiding: false,
        // 40px: the hand-built table's row-menu column, so both engines fit the same track.
        size: ROW_MENU_WIDTH,
        minSize: ROW_MENU_WIDTH,
        maxSize: ROW_MENU_WIDTH,
        meta: { headerTitle: t('table.actions', { ns: 'projects', defaultValue: 'Actions' }), cellClassName: cn('px-1.5', compactRows && 'py-0.5') },
        header: () => <span className="sr-only">{t('table.actions', { ns: 'projects', defaultValue: 'Actions' })}</span>,
        cell: ({ row }) => {
          if (row.original.kind !== 'row') return null;
          const items = live.rowMenu(row.original.row) ?? [];
          return items.length > 0
            ? <span onClick={(event) => event.stopPropagation()}><RowMenu items={items} onOpenChange={onRowMenuOpenChange} /></span>
            : null;
        },
      });
    }
    for (const def of defs) {
      if (typeof def.header === 'function') def.header = stableRenderer(`${def.id}:header`, def.header);
      def.meta = { ...def.meta, plainCell: true };
    }
    return defs;
  }, [instanceId, caveatId, hasSelection, columns, endKey, columnSizing, fittedSizing, sortableKeys, live, canActivate, hasRowMenu, hasRowExpander, hasRowDetail, onRowMenuOpenChange, t, cellCache, fillIndex, compactRows]);

  const table = useTable<DataGridFeatures, GridDatum<Row>>({
    features: dataGridFeatures,
    data,
    columns: gridColumns,
    getRowId: (datum) => datum.id,
    getSubRows: (datum) => (datum.kind === 'group' ? datum.subRows : undefined),
    manualSorting: true,
    manualPagination: true,
    // Groups start open and only a person closes one: new rows must not reset them to closed.
    autoResetExpanded: false,
    columnResizeMode: 'onChange',
    enableRowSelection: (row) => hasSelection && row.original.kind === 'row',
    state: { sorting, columnSizing, columnPinning, expanded, rowSelection: selection?.state ?? NO_SELECTION },
    onRowSelectionChange: selection?.onChange,
    onSortingChange,
    // State follows every move; storage is written once per gesture (#2102): at the drag's end
    // (the effect below) or at once for a discrete change such as a double-click reset.
    onColumnSizingChange: (updater) => {
      onColumnSizingChange(updater);
      if (!table.store.state.columnResizing.isResizingColumn) persistColumnSizing();
    },
  });

  const resizingColumn = table.state.columnResizing.isResizingColumn;
  const wasResizing = useRef(resizingColumn);
  useEffect(() => {
    if (wasResizing.current && !resizingColumn) persistColumnSizing();
    wasResizing.current = resizingColumn;
  }, [resizingColumn, persistColumnSizing]);

  return (
    <DataGrid
      table={table}
      i18n={gridI18n}
      recordCount={rows.length}
      tableLabel={accessibleName}
      isCurrentRow={selectedKey === undefined ? undefined : (datum: GridDatum<Row>) => datum.kind === 'row' && datum.id === selectedKey}
      isLoading={isLoading}
      loadingMode="skeleton"
      emptyMessage={emptyMessage}
      onRowClick={onActivate ? (datum: GridDatum<Row>) => {
        if (datum.kind === 'row' && accessibleRowLabel(datum.row) !== '') onActivate(datum.row);
      } : undefined}
      canClickRow={(datum: GridDatum<Row>) => datum.kind === 'row' && accessibleRowLabel(datum.row) !== ''}
      getRowDomId={(datum: GridDatum<Row>) => (datum.kind === 'row' ? rowTarget?.(datum.row) : undefined)}
      getRowRenderKey={(datum: GridDatum<Row>) => (datum.kind === 'group' || openRowIds?.has(datum.id) ? undefined : [
        datum.row, cellCache, compactRows, hasSelection, hasRowMenu, onRowMenuOpenChange, datum.id === selectedKey, rowTestId?.(datum.row),
        rowContentKey(datum.row, { onActivate, rowHref, rowMenu, accessibleRowLabel, selectionLabel: selectionLabel ?? (() => ''), rowTarget }, columns[0]),
      ])}
      getRowTestId={(datum: GridDatum<Row>) => (datum.kind === 'row' ? rowTestId?.(datum.row) : undefined)}
      renderFullWidthRow={groupHeaderSpan ? (datum: GridDatum<Row>) => (datum.kind === 'group' ? groupHeading(datum) : undefined) : undefined}
      tableClassNames={{ header: failed ? 'sr-only' : '', fullWidthCell: 'px-3 py-1.5' }}
      tableLayout={{
        dense,
        headerSticky: !failed,
        headerBackground: true,
        rowBorder: true,
        cellBorder: true,
        columnsResizable: true,
        columnsPinnable: true,
        width: 'fixed',
      }}
    >
      {(scrollEdges.left || scrollEdges.right) && (
        <div className="flex justify-end gap-1 border-b border-border bg-card px-[var(--table-cell-inset)] py-1 print:hidden">
          {([
            { direction: -1, available: scrollEdges.left, label: t('ui:table.grid.scrollLeft', 'Scroll columns left') },
            { direction: 1, available: scrollEdges.right, label: t('ui:table.grid.scrollRight', 'Scroll columns right') },
          ] as const).map(({ direction, available: canScroll, label }) => (
            <Button
              key={direction}
              variant="outline"
              iconOnly
              title={label}
              aria-label={label}
              aria-controls={scrollerId}
              aria-disabled={!canScroll}
              className="aria-disabled:opacity-50"
              onClick={() => { if (canScroll) scrollColumns(direction); }}
            >
              <ChevronRightIcon aria-hidden="true" className={direction === -1 ? 'rotate-180' : undefined} />
            </Button>
          ))}
        </div>
      )}
      {/* Native horizontal overflow keeps wide tables reachable; normal lists grow with the page. */}
      <div id={scrollerId} ref={scrollerRef} data-testid="dt-table-branch" data-dt-overflowing={scrollEdges.right ? '' : undefined} style={{ maxHeight }} className={cn(
        'min-w-0 w-full max-w-full overflow-x-auto overflow-y-auto',
        // PMO theme tokens are HSL channels. ReUI needs resolved colors to mask cells that scroll under a pin.
        '[--data-grid-surface:hsl(var(--card))] [&_tr:not([data-row-id^=group]):hover>[data-pinned]]:bg-[color:color-mix(in_oklab,hsl(var(--muted))_40%,hsl(var(--card)))]',
        // The open row and a ticked row keep one solid colour, under the pinned cells too.
        '[&_tbody_tr[data-current]]:bg-surface-selected! [&_tbody_tr[data-current]>[data-pinned]]:bg-surface-selected! [&_tbody_tr[data-state=selected]:not([data-current])>[data-pinned]]:bg-[color:color-mix(in_oklab,hsl(var(--muted))_50%,hsl(var(--card)))]!',
        // Rules use the border token (the hand-built table's row rule is the same 70% border).
        '[&_tbody_th]:border-border/70 [&_td]:border-border/70 [&_tr]:border-border [&_thead_th]:h-10 [&_thead_th]:whitespace-nowrap [&_tbody_tr[data-row-id^=group]>*]:h-10',
        // One row height per table: two lines when the first cell carries a name and a second line, else one.
        columns.some((column) => column.kind === 'primary') ? '[&_tbody_tr:not([data-row-id^=group])>*]:h-14' : '[&_tbody_tr:not([data-row-id^=group])>*]:h-10',
        // Whole-pixel lines keep whole-pixel rows. On a half pixel, a pinned cell covers the rule of the row above it.
        '[&_tbody_.leading-tight]:leading-4.25',
        // Header: faint tint, muted regular type. Column rules are fainter than row rules. A group row takes the wash of its state.
        '[&_thead_th]:font-normal [&_thead_th]:text-muted-foreground [&_thead_th]:border-border/60 [&_tbody_th]:border-e-border/60 [&_td]:border-e-border/60',
        '[&_tbody_tr[data-row-id^=group]>*]:bg-muted/50',
        '[&_tbody_tr[data-row-id^=group]:has([data-group-tone=warning])>*]:bg-hl-badge-warning/50 [&_tbody_tr[data-row-id^=group]:has([data-group-tone=danger])>*]:bg-hl-badge-danger/50',
        '[&_tbody_tr[data-row-id^=group]:has([data-group-tone=positive])>*]:bg-hl-badge-positive/50 [&_tbody_tr[data-row-id^=group]:has([data-group-tone=info])>*]:bg-hl-badge-info/50',
        '[&_tbody_tr[data-row-id^=group]:has([data-group-tone=accent])>*]:bg-hl-badge-accent/50',
      )}>
        <DataGridTable footerContent={totals && totals.length > 0 ? totals.map((total) => (
          <DataGridTableFootRow key={total.key} fillCell={false} className="h-[var(--table-row-min-height)] bg-secondary font-semibold tabular [&>td]:border-t-[1.5px] [&>td]:border-border [&>td]:bg-secondary">
            {selection && <DataGridTableFootRowCell columnId={SELECT_COLUMN} />}
            {columns.map((column, index) => (
              <DataGridTableFootRowCell key={column.key} columnId={column.key} className={cn(CELL_INSET, 'font-semibold text-foreground', columnAlignmentClass(column), numericColumnClass(column), column.colClassName)}>
                {total.values?.[column.key] ?? (index === 0 ? total.label : null)}
              </DataGridTableFootRowCell>
            ))}
            <DataGridTableFillFootCell />
            {rowMenu && <DataGridTableFootRowCell columnId={ROW_MENU_COLUMN} />}
          </DataGridTableFootRow>
        )) : undefined} />
      </div>
    </DataGrid>
  );
}

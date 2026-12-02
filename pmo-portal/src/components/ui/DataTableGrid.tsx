import React, { useMemo, useState } from 'react';
import {
  useTable,
  type ColumnDef,
  type ColumnPinningState,
  type ColumnSizingState,
  type ExpandedState,
  type SortingState,
  type Updater,
} from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { DataGrid, dataGridFeatures, type DataGridFeatures } from '@/src/components/reui/data-grid/data-grid';
import { DataGridTable, DataGridTableRowExpand } from '@/src/components/reui/data-grid/data-grid-table';
import { DataGridColumnHeader } from '@/src/components/reui/data-grid/data-grid-column-header';
import { DataGridScrollArea } from '@/src/components/reui/data-grid/data-grid-scroll-area';
import { cn } from './cn';
import { RowMenu, type RowMenuItem } from './RowMenu';
import { RowOpenControl } from './RowOpenControl';
import { LeadSlot, PrimaryCell } from './DataTableShared';
import { columnAlignmentClass, numericColumnClass } from './dataTableColumns';
import { columnDefaultSize, columnMaxSize, columnMinSize } from './useTableColumnSizing';
import { extractNodeText } from './dataTableSort';
import type { Column, SortState } from './DataTable';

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
  | { kind: 'group'; id: string; label: string; count: number; subRows: GridDatum<Row>[] };

export interface DataTableGridProps<Row> {
  columns: Column<Row>[];
  rows: Row[];
  rowIds: string[];
  groupBy?: (row: Row) => string;
  groupOrder?: readonly string[];
  groupLabel?: (key: string) => React.ReactNode;
  onActivate?: (row: Row) => void;
  accessibleRowLabel: (row: Row) => string | undefined;
  rowHref?: (row: Row) => string | undefined;
  rowTarget?: (row: Row) => string | undefined;
  rowMenu?: (row: Row) => RowMenuItem[] | undefined;
  sort?: SortState;
  onSortChange: (next: SortState | undefined) => void;
  sortableColumn: (column: Column<Row>) => boolean;
  columnSizing: ColumnSizingState;
  onColumnSizingChange: (updater: Updater<ColumnSizingState>) => void;
  persistColumnSizing: () => void;
  dense?: boolean;
  isLoading?: boolean;
  /** Shown in place of rows when there are none (the list's empty or error state). */
  emptyMessage?: React.ReactNode;
  /** Bounds the grid's own scroll area so its header stays in view; defaults to the viewport less the shell. */
  maxHeight?: string;
}

const ROW_MENU_COLUMN = '__row-menu';

export function DataTableGrid<Row>({
  columns,
  rows,
  rowIds,
  groupBy,
  groupOrder,
  groupLabel,
  onActivate,
  accessibleRowLabel,
  rowHref,
  rowTarget,
  rowMenu,
  sort,
  onSortChange,
  sortableColumn,
  columnSizing,
  onColumnSizingChange,
  persistColumnSizing,
  dense = false,
  isLoading = false,
  emptyMessage,
  maxHeight = 'calc(100dvh - 14rem)',
}: DataTableGridProps<Row>) {
  const { t } = useTranslation();
  const primaryKey = columns[0]?.key;
  // The identity column starts pinned; a person may unpin it from its header menu.
  const [pinnedLeft, setPinnedLeft] = useState<string[]>(() => (primaryKey ? [primaryKey] : []));
  const columnPinning = useMemo<ColumnPinningState>(
    () => ({ start: pinnedLeft, end: rowMenu ? [ROW_MENU_COLUMN] : [] }),
    [pinnedLeft, rowMenu],
  );
  const [expanded, setExpanded] = useState<ExpandedState>(true);

  const data = useMemo<GridDatum<Row>[]>(() => {
    const leaves = rows.map((row, index) => ({ kind: 'row' as const, id: rowIds[index] ?? String(index), row }));
    if (!groupBy) return leaves;
    const groups = new Map<string, GridDatum<Row>[]>((groupOrder ?? []).map((key) => [key, []]));
    leaves.forEach((leaf) => {
      const key = groupBy(leaf.row);
      const members = groups.get(key);
      if (members) members.push(leaf);
      else groups.set(key, [leaf]);
    });
    return [...groups].filter(([, members]) => members.length > 0)
      .map(([label, members]) => ({ kind: 'group' as const, id: `group:${label}`, label, count: members.length, subRows: members }));
  }, [rows, rowIds, groupBy, groupOrder]);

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

  const gridColumns = useMemo<ColumnDef<DataGridFeatures, GridDatum<Row>>[]>(() => {
    const defs: ColumnDef<DataGridFeatures, GridDatum<Row>>[] = columns.map((col, colIndex) => {
      const title = col.label ?? (typeof col.header === 'string' ? col.header : extractNodeText(col.header));
      const alignClass = cn(columnAlignmentClass(col), numericColumnClass(col), col.colClassName);
      return {
        id: col.key,
        accessorFn: (datum) => datum,
        enableSorting: sortableColumn(col),
        enablePinning: colIndex === 0,
        enableResizing: true,
        ...(columnDefaultSize(col) !== undefined ? { size: columnDefaultSize(col) } : {}),
        minSize: columnMinSize(col) ?? 120,
        ...(columnMaxSize(col) !== undefined ? { maxSize: columnMaxSize(col) } : {}),
        meta: {
          headerTitle: title,
          headerClassName: cn(alignClass, columnAlignmentClass(col) === 'text-right' && '[&>div]:justify-end'),
          cellClassName: cn(alignClass, 'break-words'),
        },
        header: ({ column }) => <DataGridColumnHeader column={column} title={title} />,
        cell: ({ row }) => {
          const datum = row.original;
          if (datum.kind === 'group') {
            if (colIndex !== 0) return null;
            return (
              <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                <DataGridTableRowExpand row={row} />
                {groupLabel ? groupLabel(datum.label) : <>{datum.label}<span className="font-normal text-muted-foreground">{datum.count}</span></>}
              </span>
            );
          }
          const record = datum.row;
          const content = col.kind === 'primary'
            ? <PrimaryCell title={col.cell(record)} titleText={col.primaryTitle?.(record)} secondary={col.secondaryCell?.(record)} />
            : col.cell(record);
          if (colIndex !== 0) return content;
          const label = accessibleRowLabel(record);
          const open = onActivate && label !== '' && col.ownActivation !== true;
          return (
            <LeadSlot lead={col.lead?.(record)}>
              {open
                ? <RowOpenControl href={rowHref?.(record)} label={label ?? ''} onActivate={() => onActivate(record)}>{content}</RowOpenControl>
                : content}
            </LeadSlot>
          );
        },
      };
    });
    if (rowMenu) {
      defs.push({
        id: ROW_MENU_COLUMN,
        accessorFn: (datum) => datum,
        enableSorting: false,
        enableResizing: false,
        enableHiding: false,
        size: 48,
        minSize: 48,
        maxSize: 48,
        meta: { headerTitle: t('ui:table.rowActions', 'Row actions'), cellClassName: 'px-2' },
        header: () => <span className="sr-only">{t('ui:table.rowActions', 'Row actions')}</span>,
        cell: ({ row }) => {
          if (row.original.kind !== 'row') return null;
          const items = rowMenu(row.original.row) ?? [];
          return items.length > 0
            ? <span onClick={(event) => event.stopPropagation()}><RowMenu items={items} /></span>
            : null;
        },
      });
    }
    return defs;
  }, [columns, sortableColumn, groupLabel, accessibleRowLabel, onActivate, rowHref, rowMenu, t]);

  const table = useTable<DataGridFeatures, GridDatum<Row>>({
    features: dataGridFeatures,
    data,
    columns: gridColumns,
    getRowId: (datum) => datum.id,
    getSubRows: (datum) => (datum.kind === 'group' ? datum.subRows : undefined),
    manualSorting: true,
    manualPagination: true,
    columnResizeMode: 'onChange',
    state: { sorting, columnSizing, columnPinning, expanded },
    onSortingChange,
    onColumnSizingChange: (updater) => {
      onColumnSizingChange(updater);
      persistColumnSizing();
    },
    onColumnPinningChange: (updater) => {
      const next = typeof updater === 'function' ? updater(columnPinning) : updater;
      setPinnedLeft(next.start ?? []);
    },
    onExpandedChange: setExpanded,
  });

  return (
    <DataGrid
      table={table}
      recordCount={rows.length}
      isLoading={isLoading}
      loadingMode="skeleton"
      emptyMessage={emptyMessage}
      onRowClick={onActivate ? (datum: GridDatum<Row>) => {
        if (datum.kind === 'row' && accessibleRowLabel(datum.row) !== '') onActivate(datum.row);
      } : undefined}
      getRowDomId={(datum: GridDatum<Row>) => (datum.kind === 'row' ? rowTarget?.(datum.row) : undefined)}
      tableLayout={{
        dense,
        headerSticky: true,
        headerBackground: true,
        rowBorder: true,
        columnsResizable: true,
        columnsPinnable: true,
        width: 'fixed',
      }}
    >
      {/* Dense rows: 40px, the compact list height the hand-built table already used. */}
      <DataGridScrollArea style={{ maxHeight }} className={cn('w-full', dense && '[--table-row-min-height:40px]')}>
        <DataGridTable />
      </DataGridScrollArea>
    </DataGrid>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTable, type ColumnDef, type ExpandedState, type SortingState, type Updater } from '@tanstack/react-table';
import { ArrowUpDownIcon, ChevronRightIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DataGrid, dataGridFeatures, type DataGridFeatures } from '@/src/components/reui/data-grid/data-grid';
import { DataGridTable } from '@/src/components/reui/data-grid/data-grid-table';
import { DataGridColumnHeader } from '@/src/components/reui/data-grid/data-grid-column-header';
import { NextStepButton } from '@/src/components/blocks/ActionButton/NextStepButton';
import type { Tone } from '@/src/components/blocks/tone';
import { Button } from '@/src/components/blocks/ActionButton';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/src/components/shadcn/dropdown-menu';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { cn } from '@/src/components/shadcn/cn';
import { headerMinWidth, useUnwrappedColumnWidths } from '@/src/components/templates/table/useUnwrappedColumnWidths';

/**
 * The receivables invoice grid, built on the library data grid: rows grouped under a header row
 * (dot, name, count, open balance), a tick box per row, the row's next action as a button, and a slot
 * for the row menu. The page owns the rows, their order, the cells and every handler; this file only lays them out.
 */
export interface QueueColumn<Row> {
  key: string;
  header: React.ReactNode;
  /** The header's plain name (sort button, screen reader) when `header` is not a string. */
  label?: string;
  cell: (row: Row) => React.ReactNode;
  /** A short note after the header name (the amount column's tax basis). */
  headerNote?: React.ReactNode;
  align?: string;
  kind?: string;
  size?: number;
  /** The row's main figure reads in bold. */
  strong?: boolean;
  sortKey?: string;
  /** A second sort offered in this header (the invoice code shown under the client name). */
  alsoSortBy?: { key: string; label: string };
}
export interface QueueGroup<Row> { key: string; label: string; tone: 'amber' | 'violet' | 'green' | 'grey'; rows: Row[]; summary?: React.ReactNode }
export interface QueueAction { label: string; onClick: () => void }

export interface InvoiceQueueGridProps<Row> {
  columns: QueueColumn<Row>[];
  /** One group with an empty label draws no header row (the ungrouped list). */
  groups: QueueGroup<Row>[];
  /** Full selection scope when only one page of groups is rendered. */
  selectionRows?: Row[];
  rowId: (row: Row) => string;
  rowName: (row: Row) => string;
  onOpen: (row: Row) => void;
  openLabel: (row: Row) => string;
  selected: ReadonlySet<string>;
  onSelectedChange: (next: Set<string>) => void;
  selectLabel: (row: Row) => string;
  nextStep: (row: Row) => QueueAction | null;
  nextStepHeader: string;
  rowMenu: (row: Row) => React.ReactNode;
  sort?: { key: string; dir: 'asc' | 'desc' };
  onSortChange: (next: { key: string; dir: 'asc' | 'desc' } | undefined) => void;
  empty?: React.ReactNode;
  className?: string;
}

type Datum<Row> =
  | { kind: 'row'; id: string; row: Row }
  | { kind: 'group'; id: string; group: QueueGroup<Row>; subRows: Datum<Row>[] };

const DOT: Record<QueueGroup<unknown>['tone'], string> = {
  amber: 'bg-warning',
  violet: 'bg-violet',
  green: 'bg-success',
  grey: 'bg-muted-foreground/50',
};
/** The next-step button takes the colour of its group's state. */
const GROUP_TONE: Record<QueueGroup<unknown>['tone'], Tone> = { amber: 'warning', violet: 'neutral', green: 'positive', grey: 'neutral' };
const SELECT = '__select';
const STEP = '__next-step';
const MENU = '__row-menu';

/** The customer and its project context share the compact two-line row. */
export function QueueClientCell({ name, project, manager, code }: { name: string; project: string | null; manager: string; /** The invoice code, a muted second line. */ code?: React.ReactNode }) {
  const projectShort = project?.startsWith(`${name} `) ? project.slice(name.length).replace(/^[\s—–-]+/, '') : project;
  const context = [projectShort, manager].filter(Boolean).join(' · ');
  return (
    <span className="flex min-w-0 max-w-[16rem] flex-col">
      <span className="min-w-0 whitespace-normal break-words font-medium text-foreground" title={name}>{name}</span>
      {code != null && <span data-testid="queue-invoice-code" className="min-w-0 whitespace-normal break-all font-normal text-muted-foreground">{code}</span>}
      {context && <span className="min-w-0 whitespace-normal break-words font-normal text-muted-foreground" title={context}>{context}</span>}
    </span>
  );
}

/** The sort menu of a merged header (client name over invoice number): one button that says "Sort" and a menu that names every order in words. */
function SortMenu({ spec, clientKey, clientTitle, sort, onSortChange }: { spec: { key: string; label: string }; clientKey: string; clientTitle: string; sort?: { key: string; dir: 'asc' | 'desc' }; onSortChange: (next: { key: string; dir: 'asc' | 'desc' } | undefined) => void }) {
  const { t } = useTranslation();
  const invoiceName = t('finance:receivables.invoiceNumberName', 'Invoice number');
  const options = [
    { key: clientKey, dir: 'asc' as const, label: t('finance:receivables.sortAsc', '{{name}}, A to Z', { name: clientTitle }) },
    { key: clientKey, dir: 'desc' as const, label: t('finance:receivables.sortDesc', '{{name}}, Z to A', { name: clientTitle }) },
    { key: spec.key, dir: 'asc' as const, label: t('finance:receivables.sortLow', '{{name}}, low to high', { name: invoiceName }) },
    { key: spec.key, dir: 'desc' as const, label: t('finance:receivables.sortHigh', '{{name}}, high to low', { name: invoiceName }) },
  ];
  const current = options.find((option) => option.key === sort?.key && option.dir === sort?.dir);
  const value = current ? `${current.key}:${current.dir}` : '';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" data-testid="queue-sort-menu" aria-label={t('finance:receivables.sortMenu', 'Sort order')} onClick={(event) => event.stopPropagation()}
          className="h-auto min-h-6 gap-1 px-1.5 text-muted-foreground">
          <ArrowUpDownIcon aria-hidden className="size-3.5" />{t('finance:receivables.sort', 'Sort')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuRadioGroup value={value} onValueChange={(next) => {
          const chosen = options.find((option) => `${option.key}:${option.dir}` === next);
          if (chosen) onSortChange({ key: chosen.key, dir: chosen.dir });
        }}>
          {options.map((option) => <DropdownMenuRadioItem key={`${option.key}:${option.dir}`} value={`${option.key}:${option.dir}`} data-testid={`sort-by-${option.key}-${option.dir}`}>{option.label}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A short late badge, with its full accessible wording. */
export function QueueLateBadge({ late, lateFull }: { late: string; lateFull: string }) {
  return (
      <span title={lateFull} className="inline-flex whitespace-nowrap rounded-md bg-destructive/10 px-1.5 text-xs font-medium leading-5 text-destructive-text">
        <span aria-hidden>{late}</span><span className="sr-only">{lateFull}</span>
      </span>
  );
}
const stop = (event: React.SyntheticEvent) => event.stopPropagation();

export function InvoiceQueueGrid<Row>({
  columns, groups, selectionRows, rowId, rowName, onOpen, openLabel, selected, onSelectedChange, selectLabel,
  nextStep, nextStepHeader, rowMenu, sort, onSortChange, empty, className,
}: InvoiceQueueGridProps<Row>) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const scrollerRef = useRef<HTMLDivElement>(null);
  const measuredColumns = useMemo(() => columns.map((col) => ({ key: col.key, unwrapped: col.align === 'num' || col.kind === 'date' || col.kind === 'money' || col.kind === 'number' || col.kind === 'percent' })), [columns]);
  const contentWidths = useUnwrappedColumnWidths(scrollerRef, measuredColumns, groups, t, 1);
  // The columns that may wrap give back width when the table is wider than its card, so no column is cut off.
  const [available, setAvailable] = useState<number>();
  useEffect(() => {
    const element = scrollerRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setAvailable(element.clientWidth || undefined));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const columnSizes = useMemo(() => {
    const base = columns.map((col, index) => Math.max(col.size ?? 150, contentWidths[col.key] ?? 0, headerMinWidth(col.label ?? (typeof col.header === 'string' ? col.header : col.key)), index === 0 ? 0 : 0));
    const floors = columns.map((col, index) => measuredColumns[index].unwrapped ? base[index] : Math.min(base[index], Math.max(110, headerMinWidth(col.label ?? (typeof col.header === 'string' ? col.header : col.key)))));
    const total = base.reduce((sum, size) => sum + size, 0) + 36 + 188 + 36;
    const room = base.reduce((sum, size, index) => sum + size - floors[index], 0);
    const factor = available && total > available && room > 0 ? Math.min(1, (total - available) / room) : 0;
    return base.map((size, index) => Math.floor(size - (size - floors[index]) * factor));
  }, [columns, measuredColumns, contentWidths, available]);
  const grouped = groups.some((group) => group.label !== '');
  const allIds = useMemo(() => selectionRows ? selectionRows.map(rowId) : groups.flatMap((group) => group.rows.map(rowId)), [groups, selectionRows, rowId]);

  const groupToneById = useMemo(() => new Map(groups.flatMap((group) => group.rows.map((row) => [rowId(row), group.tone] as const))), [groups, rowId]);

  const data = useMemo<Datum<Row>[]>(() => {
    const leaves = (rows: Row[]): Datum<Row>[] => rows.map((row) => ({ kind: 'row', id: rowId(row), row }));
    if (!grouped) return groups.flatMap((group) => leaves(group.rows));
    return groups.filter((group) => group.rows.length > 0)
      .map((group) => ({ kind: 'group', id: `group:${group.key}`, group, subRows: leaves(group.rows) }));
  }, [groups, grouped, rowId]);
  const expanded = useMemo<ExpandedState>(
    () => Object.fromEntries(data.filter((datum) => datum.kind === 'group' && !collapsed.has(datum.id)).map((datum) => [datum.id, true])),
    [data, collapsed],
  );
  const sorting = useMemo<SortingState>(() => {
    if (!sort) return [];
    const column = columns.find((col) => (col.sortKey ?? col.key) === sort.key);
    return [{ id: column?.key ?? sort.key, desc: sort.dir === 'desc' }];
  }, [sort, columns]);

  // ponytail: the column set is rebuilt when the ticked set changes; cache cells per row if a long list ever lags.
  const gridColumns = useMemo<ColumnDef<DataGridFeatures, Datum<Row>>[]>(() => {
    const toggle = (ids: string[], on: boolean) => {
      const next = new Set(selected);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      onSelectedChange(next);
    };
    const allTicked = allIds.length > 0 && allIds.every((id) => selected.has(id));
    const defs: ColumnDef<DataGridFeatures, Datum<Row>>[] = [{
      id: SELECT,
      accessorFn: (datum) => datum,
      enableSorting: false,
      enableResizing: false,
      size: 36, minSize: 36, maxSize: 36,
      meta: { headerTitle: t('table.selectAllRows', 'Select all rows') },
      header: () => (
        <Checkbox
          checked={allTicked ? true : allIds.some((id) => selected.has(id)) ? 'mixed' : false}
          disabled={allIds.length === 0}
          onChange={(value) => toggle(allIds, value)}
          label={t('table.selectAllRows', 'Select all rows')}
        />
      ),
      cell: ({ row }) => {
        const datum = row.original;
        if (datum.kind === 'group') return null;
        return (
          <span onClick={stop} className="flex">
            <Checkbox checked={selected.has(datum.id)} onChange={(value) => toggle([datum.id], value)} label={selectLabel(datum.row)} />
          </span>
        );
      },
    }];
    columns.forEach((col, index) => {
      const title = col.label ?? (typeof col.header === 'string' ? col.header : col.key);
      const right = col.align === 'num';
      defs.push({
        id: col.key,
        accessorFn: (datum) => datum,
        enableSorting: true,
        enableResizing: false,
        size: columnSizes[index],
        minSize: Math.min(columnSizes[index], Math.max(88, headerMinWidth(title))),
        meta: {
          headerTitle: title,
          headerMenu: false,
          headerClassName: cn(right && 'text-right [&>div]:justify-end'),
          cellClassName: cn('overflow-visible! align-middle', col.kind === 'date' || right ? 'whitespace-nowrap!' : 'whitespace-normal!', right && 'text-right', col.strong && '[&_.tabular]:first:font-semibold'),
          fillWidth: index === 0,
        },
        header: ({ column }) => (col.headerNote
          // The note sits under the name, so a narrow money column keeps both whole.
          ? <span className="flex flex-col items-end leading-tight"><DataGridColumnHeader column={column} title={title} />{col.headerNote}</span>
          : col.alsoSortBy
            ? <span className="flex items-center gap-2"><DataGridColumnHeader column={column} title={title} /><SortMenu spec={col.alsoSortBy} clientKey={col.sortKey ?? col.key} clientTitle={title} sort={sort} onSortChange={onSortChange} /></span>
            : <DataGridColumnHeader column={column} title={title} />),
        cell: ({ row }) => {
          const datum = row.original;
          if (datum.kind === 'group') {
            if (index !== 0) return null;
            const open = row.getIsExpanded();
            // The group's name and count are the toggle's name; the hint says what a click does.
            return (
              <span className="flex items-center gap-2 whitespace-nowrap">
                <button
                  type="button" aria-expanded={open}
                  title={open ? t('ui:table.grid.collapseRow', 'Collapse group') : t('ui:table.grid.expandRow', 'Expand group')}
                  onClick={(event) => { stop(event); setCollapsed((current) => { const next = new Set(current); if (open) next.add(datum.id); else next.delete(datum.id); return next; }); }}
                  className="inline-flex items-center gap-2 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <ChevronRightIcon aria-hidden className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-90')} />
                  <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[datum.group.tone])} />
                  <span className="font-semibold text-foreground">{datum.group.label}</span>
                  <span className="tabular-nums text-muted-foreground">{datum.group.rows.length}</span>
                </button>
                {datum.group.summary}
              </span>
            );
          }
          if (index !== 0) return col.cell(datum.row);
          // The first cell is the row's open control (keyboard and screen reader); a click anywhere on the row opens it too.
          return (
            <button
              type="button" aria-label={openLabel(datum.row)}
              onClick={(event) => { stop(event); onOpen(datum.row); }}
              className="block w-full rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {col.cell(datum.row)}
            </button>
          );
        },
      });
    });
    defs.push({
      id: STEP,
      accessorFn: (datum) => datum,
      enableSorting: false,
      enableResizing: false,
      size: 188, minSize: 188,
      meta: { headerTitle: nextStepHeader, headerMenu: false },
      header: () => <span className="font-normal text-secondary-foreground/80">{nextStepHeader}</span>,
      cell: ({ row }) => {
        if (row.original.kind !== 'row') return null;
        const record = row.original.row;
        const action = nextStep(record);
        return action ? (
          <NextStepButton tone={GROUP_TONE[groupToneById.get(rowId(record)) ?? 'grey']} aria-label={`${action.label}: ${rowName(record)}`} onClick={(event) => { stop(event); action.onClick(); }}>
            {action.label}
          </NextStepButton>
        ) : null;
      },
    }, {
      id: MENU,
      accessorFn: (datum) => datum,
      enableSorting: false,
      enableResizing: false,
      size: 36, minSize: 36, maxSize: 36,
      meta: { headerTitle: t('projects:table.rowActions', 'Row actions') },
      header: () => <span className="sr-only">{t('projects:table.rowActions', 'Row actions')}</span>,
      cell: ({ row }) => {
        if (row.original.kind !== 'row') return null;
        // The page hands in its own row menu: the library menu stacks below the toast layer.
        return <span onClick={stop} className="flex justify-end">{rowMenu(row.original.row)}</span>;
      },
    });
    return defs;
  }, [columns, allIds, selected, onSelectedChange, selectLabel, openLabel, onOpen, rowName, rowId, groupToneById, nextStep, nextStepHeader, rowMenu, t, columnSizes, sort, onSortChange]);

  const table = useTable<DataGridFeatures, Datum<Row>>({
    features: dataGridFeatures,
    data,
    columns: gridColumns,
    getRowId: (datum) => datum.id,
    getSubRows: (datum) => (datum.kind === 'group' ? datum.subRows : undefined),
    manualSorting: true,
    manualPagination: true,
    state: { sorting, expanded, columnPinning: { start: [], end: [MENU] } },
    onSortingChange: (updater: Updater<SortingState>) => {
      const first = (typeof updater === 'function' ? updater(sorting) : updater)[0];
      if (!first) return onSortChange(undefined);
      const column = columns.find((col) => col.key === first.id);
      onSortChange({ key: column?.sortKey ?? first.id, dir: first.desc ? 'desc' : 'asc' });
    },
  });

  return (
    <DataGrid
      table={table}
      recordCount={groups.reduce((sum, group) => sum + group.rows.length, 0)}
      emptyMessage={empty}
      onRowClick={(datum: Datum<Row>) => { if (datum.kind === 'row') onOpen(datum.row); }}
      tableLayout={{ headerSticky: true, headerBackground: true, rowBorder: true, columnsPinnable: true, columnsResizable: true, width: 'fixed' }}
    >
      <div
        ref={scrollerRef}
        data-testid="dt-table-branch"
        className={cn(
          'w-full overflow-auto border-t border-border',
          '[&_th]:border-border [&_td]:border-border/70 [&_tr]:border-border [&_th]:whitespace-nowrap [&_th]:h-10',
          '[&_tbody_tr:not(:has([aria-expanded]))>td]:h-14 [&_tbody_tr:has([aria-expanded])>td]:h-[41px]',
          // A group header row reads as a band, like the reference.
          '[&_tr:has([aria-expanded])]:bg-muted/50',
          className,
        )}
      >
        <DataGridTable />
      </div>
    </DataGrid>
  );
}

import React, { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  useTable,
  type ColumnDef,
  type ExpandedState,
  type SortingState,
  type ColumnVisibilityState,
} from '@tanstack/react-table';
import { DownloadIcon, EllipsisIcon, type LucideIcon } from 'lucide-react';
import { DataGrid, dataGridFeatures, type DataGridFeatures } from '@/src/components/reui/data-grid/data-grid';
import { DataGridColumnHeader } from '@/src/components/reui/data-grid/data-grid-column-header';
import {
  DataGridTable,
  DataGridTableFootRow,
  DataGridTableFootRowCell,
  DataGridTableRowExpand,
} from '@/src/components/reui/data-grid/data-grid-table';
import { Button } from '@/src/components/shadcn/button';
import { Checkbox } from '@/src/components/shadcn/checkbox';
import { cn } from '@/src/components/shadcn/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/src/components/shadcn/dropdown-menu';
import { NativeSelect, NativeSelectOption } from '@/src/components/shadcn/native-select';
import { ListPage } from '@/src/components/templates/ListPage';
import { useOptionalPageParam } from '@/src/hooks/usePageParam';
import { Figure, FigureHiddenLine, FigureScope, StatTiles, type StatTile } from '@/src/components/blocks/figures';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { VarianceCell } from '@/src/components/blocks/VarianceCell';
import { ProgressCell } from '@/src/components/blocks/ProgressCell';
import { DOT_TONE, type Tone } from '@/src/components/blocks/tone';
import { FindingChips, type FindingChip } from '@/src/components/dashboard/hub/company/FindingLine';

/**
 * The project budget tab as ONE card, after the approved "Project Budget" reference: title band,
 * four coloured tiles with a bar each, one toolbar row (view, status chips, search, version, columns,
 * export) and a tree grid whose totals row stays at the bottom.
 *
 * Display only. Every amount arrives already calculated and formatted from ProjectBudget; this file
 * formats nothing and decides no rule. The one thing it derives is a tile's bar length (the tile's
 * amount as a share of the budget), and it prints no number for it.
 */

export type BudgetTone = 'violet' | 'blue' | 'amber' | 'green' | 'red';

/** A tile's highlight role. The colour itself comes from the `--hl-*` roles; this file holds no colour. */
const TILE_TONE: Record<BudgetTone, Tone> = { violet: 'accent', blue: 'info', amber: 'warning', green: 'positive', red: 'danger' };

export interface BudgetTile {
  key: string;
  label: string;
  icon: LucideIcon;
  tone: BudgetTone;
  /** The short figure; null reads as a dash with the caption saying why. */
  value: string | null;
  /** The full amount behind a short figure: hover text and screen-reader text. */
  exactValue?: string;
  negative?: boolean;
  caption?: string;
  /** Read by screen readers beside the caption (the rate's source date). */
  captionNote?: string;
  /** Where an unknown figure is fixed; shown after the caption only while the figure is unknown. */
  captionLink?: { to: string; label: string };
  /** The figure's definition, listed in the card's one help control. */
  help: string;
  /** A second definition, for the figure printed under the bar. */
  shareHelp?: { label: string; text: string };
  /** Bar length, 0 to 100; null draws an empty track. */
  share: number | null;
  /** The line under the bar. */
  shareLine?: React.ReactNode;
  /** The figure is still being read, or its read failed (with Retry). The tile keeps its label and shows no number. */
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
}

export type BudgetStatusTone = 'neutral' | 'warn' | 'lost';

export interface BudgetBoardLine {
  id: string;
  description: string;
  fiscalYear: string;
  amountText: string;
}

export interface BudgetBoardRow {
  id: string;
  name: string;
  /** A second line under the name (why a row exists). */
  note?: string;
  /** False for a display-only remainder: no drawer, no status, no menu. */
  openable: boolean;
  /** What opening the row does, when it is not the category's own details. */
  openLabel?: string;
  budget: number | null;
  budgetText: string | null;
  spent: number | null;
  spentText: string | null;
  /** The spent text is a word ("Unknown"), not an amount. */
  spentMuted?: boolean;
  /** What the spent amount leaves out, in a few words under it. */
  spentNote?: string;
  committed: number | null;
  committedText: string;
  left: number | null;
  leftText: string | null;
  used: number | null;
  status: { tone: BudgetStatusTone; label: string } | null;
  lines: BudgetBoardLine[];
  menu: { label: string; onClick: () => void }[];
}

export interface BudgetBoardTotals {
  budget: string;
  spent: string | null;
  committed: string;
  left: string | null;
  /** The number behind `left`, so a negative total takes the variance highlight. */
  leftValue?: number | null;
  used: string | null;
}

/** Hover text that says where each column's figures come from. */
export interface BudgetBoardSources {
  budget: string;
  spent: string;
  committed: string;
  left: string;
  used: string;
  totalLeft: string;
  totalUsed: string;
}

/** One clause of the finding line. */
export interface BudgetBoardFinding extends Pick<FindingChip, 'key' | 'text' | 'tone' | 'onPress'> {
  /** Pressing it filters the categories on this status label. */
  statusFilter?: string;
}

export interface BudgetBoardProps {
  title: string;
  /** Currency and tax basis, beside the title. */
  unit: React.ReactNode;
  /** The one primary action of the card. */
  primaryAction?: { label: string; onClick: () => void };
  tiles: BudgetTile[];
  /** The exceptions, worst first, between the title and the figures. */
  findings?: BudgetBoardFinding[];
  view: 'actual' | 'forecast';
  onViewChange: (view: 'actual' | 'forecast') => void;
  forecastAvailable: boolean;
  versions: { id: string; label: string }[];
  versionId: string;
  onVersionChange: (id: string) => void;
  /** Rows of the selected version; null when no version is selected. */
  rows: BudgetBoardRow[] | null;
  totals: BudgetBoardTotals | null;
  sources: BudgetBoardSources;
  selected: Set<string>;
  onSelectedChange: (next: Set<string>) => void;
  onOpenRow: (id: string) => void;
  onExport: () => void;
  onExportSelected: () => void;
  onAdjustSelected?: () => void;
  /** Between the toolbar and the grid: the draft editor, notes about the selected version. */
  aboveGrid?: React.ReactNode;
  /** Under the grid: spending checks still running or failed. */
  belowGrid?: React.ReactNode;
  /** Shown in place of the grid when no version is selected. */
  noVersion?: React.ReactNode;
  /** The forecast view's own content. */
  forecast?: React.ReactNode;
}

type GridRow =
  | (BudgetBoardRow & { kind: 'category'; subRows: GridRow[] })
  | (BudgetBoardLine & { kind: 'line' });

const STATUS_TONE: Record<BudgetStatusTone, Tone> = { neutral: 'positive', warn: 'warning', lost: 'danger' };

const UNBREAKABLE = /(≈ IDR [\d.,]+ \([^)]*\)|≈ IDR [\d.,]+|\([^)]*\))/;

// Desktop at 640px and up; with no matchMedia (tests, server) the grid is drawn.
const WIDE = '(min-width: 640px)';
const subscribeWide = (onChange: () => void) => {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
const isWide = () => typeof window === 'undefined' || !window.matchMedia || window.matchMedia(WIDE).matches;

/** Row selection, read by the checkbox cells: the column definitions stay the same objects, so a cell is never rebuilt under a click. */
const SelectionContext = React.createContext<{
  selected: Set<string>;
  toggle: (id: string, on: boolean) => void;
  all: boolean;
  some: boolean;
  any: boolean;
  toggleAll: (on: boolean) => void;
}>({ selected: new Set(), toggle: () => {}, all: false, some: false, any: false, toggleAll: () => {} });

function RowCheck({ id, label }: { id: string; label: string }) {
  const { selected, toggle } = useContext(SelectionContext);
  return <Checkbox aria-label={label} checked={selected.has(id)} onCheckedChange={(value) => toggle(id, Boolean(value))} onClick={(event) => event.stopPropagation()} />;
}

function AllCheck({ label }: { label: string }) {
  const { all, some, any, toggleAll } = useContext(SelectionContext);
  return <Checkbox aria-label={label} checked={all} indeterminate={some && !all} disabled={!any} onCheckedChange={(value) => toggleAll(Boolean(value))} />;
}

const BudgetBoard: React.FC<BudgetBoardProps> = ({
  title, unit, primaryAction, tiles, findings = [], view, onViewChange, forecastAvailable, versions, versionId, onVersionChange,
  rows, totals, sources, selected, onSelectedChange, onOpenRow, onExport, onExportSelected, onAdjustSelected,
  aboveGrid, belowGrid, noVersion, forecast,
}) => {
  const { t } = useTranslation('finance');
  const narrow = !useSyncExternalStore(subscribeWide, isWide, () => true);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [expanded, setExpanded] = useState<ExpandedState>({});
  const [columnVisibility, setColumnVisibility] = useState<ColumnVisibilityState>({});
  const [requestedPage, setPage] = useOptionalPageParam();
  const [pageSize, setPageSize] = useState(50);

  const allRows = useMemo(() => rows ?? [], [rows]);
  // Chips come from the statuses the rows carry, in the order they first appear.
  const statuses = useMemo(() => {
    const seen = new Map<string, { tone: BudgetStatusTone; count: number }>();
    allRows.forEach((row) => {
      if (!row.status) return;
      const entry = seen.get(row.status.label);
      if (entry) entry.count += 1;
      else seen.set(row.status.label, { tone: row.status.tone, count: 1 });
    });
    return [...seen].map(([label, entry]) => ({ label, ...entry }));
  }, [allRows]);
  const activeFilter = statusFilter !== null && statuses.some((status) => status.label === statusFilter) ? statusFilter : null;
  const needle = search.trim().toLowerCase();
  const shownRows = useMemo(() => allRows.filter((row) =>
    (activeFilter === null || row.status?.label === activeFilter) &&
    (needle === '' || row.name.toLowerCase().includes(needle) || row.lines.some((line) => line.description.toLowerCase().includes(needle))),
  ), [allRows, activeFilter, needle]);
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(shownRows.length / pageSize)));
  const pageRows = shownRows.slice((page - 1) * pageSize, page * pageSize);
  const data = useMemo<GridRow[]>(() => shownRows.map((row) => ({
    ...row,
    kind: 'category' as const,
    subRows: row.lines.map((line) => ({ ...line, kind: 'line' as const })),
  })), [shownRows]);

  // Cells call the newest handler through a stable function, so the columns below never change identity.
  const latestOpen = useRef(onOpenRow);
  useEffect(() => { latestOpen.current = onOpenRow; });
  const openRow = useCallback((id: string) => latestOpen.current(id), []);
  const selectLabel = (name: string) => t('projectDetail.budget.selectCategory', 'Select {{category}}', { category: name });
  const toggleRow = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id); else next.delete(id);
    onSelectedChange(next);
  };
  const selection = {
    selected,
    toggle: toggleRow,
    all: shownRows.length > 0 && shownRows.every((row) => selected.has(row.id)),
    some: shownRows.some((row) => selected.has(row.id)),
    any: shownRows.length > 0,
    toggleAll: (on: boolean) => onSelectedChange(on ? new Set(shownRows.map((row) => row.id)) : new Set()),
  };

  const usedBadge = (row: BudgetBoardRow) => row.used === null ? null : (
    <ProgressCell
      value={row.used}
      tone={row.status ? STATUS_TONE[row.status.tone] : 'neutral'}
      title={sources.used}
      label={t('projectDetail.budget.percentUsedFor', '{{category}} percent used', { category: row.name })}
    >{Math.round(row.used)}%</ProgressCell>
  );
  const statusBadge = (row: BudgetBoardRow) => row.status && row.openable
    ? <StatusBadge tone={STATUS_TONE[row.status.tone]}>{row.status.label}</StatusBadge>
    : null;
  const rowMenu = (row: BudgetBoardRow) => row.menu.length === 0 ? null : (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={t('projectDetail.budget.categoryActions', '{{category}} actions', { category: row.name })} onClick={(event) => event.stopPropagation()} />}
      >
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        {row.menu.map((item) => <DropdownMenuItem key={item.label} onClick={(event) => { event.stopPropagation(); item.onClick(); }}>{item.label}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  // The grid cuts a long name at its column; the phone list wraps it.
  const nameControl = (row: BudgetBoardRow, fit: 'truncate' | 'break-words') => row.openable ? (
    <button
      type="button"
      className={cn('min-w-0 rounded-sm text-left font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring', fit)}
      aria-label={row.openLabel ?? t('projectDetail.budget.openCategory', 'Open {{category}} budget details', { category: row.name })}
      onClick={(event) => { event.stopPropagation(); openRow(row.id); }}
    >
      {row.name}
    </button>
  ) : <span className={cn('min-w-0 font-medium text-foreground', fit)}>{row.name}</span>;

  const sourcesKey = Object.values(sources).join('\u0000');
  const money = 'text-right tabular-nums';
  const moneyHeader = 'text-right [&>div]:justify-end';
  const hasSpentNote = allRows.some((row) => row.spentNote);
  const columns = useMemo<ColumnDef<DataGridFeatures, GridRow>[]>(() => {
    const moneyColumn = (
      id: 'budget' | 'spent' | 'committed' | 'left',
      header: string,
      size: number,
      cell: (row: BudgetBoardRow) => React.ReactNode,
    ): ColumnDef<DataGridFeatures, GridRow> => ({
      id,
      accessorFn: (row) => (row.kind === 'category' ? row[id] ?? undefined : undefined),
      sortUndefined: 'last',
      size,
      minSize: 100,
      meta: { headerTitle: header, headerMenu: false, headerClassName: moneyHeader, cellClassName: money },
      header: ({ column }) => <DataGridColumnHeader column={column} title={header} />,
      cell: ({ row }) => row.original.kind === 'category'
        ? cell(row.original)
        : id === 'budget' ? <span title={t('projectDetail.budget.budgetLineSource', 'Source: selected budget version line item.')} className="text-muted-foreground">{row.original.amountText}</span> : null,
    });
    return [
      {
        id: 'select',
        enableSorting: false,
        enableResizing: false,
        enableHiding: false,
        size: 40,
        minSize: 40,
        maxSize: 40,
        meta: { headerTitle: t('projectDetail.budget.selectAllCategories', 'Select all categories') },
        header: () => <AllCheck label={t('projectDetail.budget.selectAllCategories', 'Select all categories')} />,
        cell: ({ row }) => row.original.kind === 'category'
          ? <RowCheck id={row.original.id} label={t('projectDetail.budget.selectCategory', 'Select {{category}}', { category: row.original.name })} />
          : null,
      },
      {
        id: 'category',
        accessorFn: (row) => (row.kind === 'category' ? row.name : row.description),
        enableHiding: false,
        size: 210,
        minSize: 200,
        meta: { headerTitle: t('financeCopy.category', 'Category'), headerMenu: false, fillWidth: true },
        header: ({ column }) => <DataGridColumnHeader column={column} title={t('financeCopy.category', 'Category')} />,
        cell: ({ row }) => {
          const datum = row.original;
          if (datum.kind === 'line') {
            return (
              <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                <DataGridTableRowExpand row={row} />
                <span className="min-w-0 truncate">{datum.description || '—'}</span>
                <span className="shrink-0 whitespace-nowrap">{t('financeCopy.fiscalYear', 'Fiscal year')}: {datum.fiscalYear}</span>
              </span>
            );
          }
          return (
            <span className="flex min-w-0 items-center gap-1.5">
              <DataGridTableRowExpand row={row} />
              <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-2">
                  {nameControl(datum, 'truncate')}
                  {datum.lines.length > 0 && <span className="shrink-0 tabular-nums text-muted-foreground" title={t('projectDetail.budget.lineCount', { count: datum.lines.length, defaultValue_one: '{{count}} budget line', defaultValue_other: '{{count}} budget lines' })}>{datum.lines.length}</span>}
                </span>
                {datum.note && <span className="text-sm text-muted-foreground">{datum.note}</span>}
              </span>
            </span>
          );
        },
      },
      moneyColumn('budget', t('projectDetail.budget.budgetBeforeTax', 'Budget'), 130, (row) => row.budgetText === null ? null : <span title={sources.budget}>{row.budgetText}</span>),
      moneyColumn('spent', t('projectDetail.budget.spent', 'Spent'), hasSpentNote ? 210 : 130, (row) => row.spentText === null ? null : <span title={row.spentMuted ? undefined : sources.spent} className={row.spentMuted ? 'text-muted-foreground' : undefined}>
        {row.spentText}{row.spentNote && <span className="block whitespace-normal text-sm text-warning-foreground">{row.spentNote}</span>}</span>),
      moneyColumn('committed', t('projectDetail.budget.committed', 'Committed'), 130, (row) => <span title={sources.committed}>{row.committedText}</span>),
      moneyColumn('left', t('projectDetail.budget.leftAfterSpending', 'Left after spending'), 170, (row) => row.leftText === null ? null
        : <VarianceCell value={row.left} title={sources.left}>{row.leftText}</VarianceCell>),
      {
        id: 'used',
        accessorFn: (row) => (row.kind === 'category' ? row.used ?? undefined : undefined),
        sortUndefined: 'last',
        size: 100,
        minSize: 80,
        meta: { headerTitle: t('projectDetail.budget.percentUsed', '% used'), headerMenu: false, headerClassName: moneyHeader, cellClassName: 'text-right' },
        header: ({ column }) => <DataGridColumnHeader column={column} title={t('projectDetail.budget.percentUsed', '% used')} />,
        cell: ({ row }) => row.original.kind === 'category' ? usedBadge(row.original) : null,
      },
      {
        id: 'status',
        accessorFn: (row) => (row.kind === 'category' ? row.status?.label : undefined),
        sortUndefined: 'last',
        size: 140,
        minSize: 120,
        meta: { headerTitle: t('projectDetail.budget.status', 'Status'), headerMenu: false },
        header: ({ column }) => <DataGridColumnHeader column={column} title={t('projectDetail.budget.status', 'Status')} />,
        cell: ({ row }) => row.original.kind === 'category' ? statusBadge(row.original) : null,
      },
      {
        id: 'menu',
        enableSorting: false,
        enableResizing: false,
        enableHiding: false,
        size: 48,
        minSize: 48,
        maxSize: 48,
        meta: { headerTitle: t('ui:table.rowActions', 'Row actions') },
        header: () => <span className="sr-only">{t('ui:table.rowActions', 'Row actions')}</span>,
        cell: ({ row }) => row.original.kind === 'category' ? rowMenu(row.original) : null,
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the cell helpers read only t and the source texts
  }, [t, sourcesKey, hasSpentNote]);

  // A column with nothing in it (spending unknown for every category and for the total) is left out.
  const visibility = useMemo<ColumnVisibilityState>(() => {
    const blank = (text: (row: BudgetBoardRow) => unknown, total: unknown) => total === null && allRows.every((row) => text(row) === null);
    return {
      ...(blank((row) => row.spentText, totals?.spent ?? null) ? { spent: false } : {}),
      ...(blank((row) => row.leftText, totals?.left ?? null) ? { left: false } : {}),
      ...(blank((row) => row.used, totals?.used ?? null) ? { used: false } : {}),
      ...columnVisibility,
    };
  }, [allRows, totals, columnVisibility]);

  const table = useTable<DataGridFeatures, GridRow>({
    features: dataGridFeatures,
    data,
    columns,
    getRowId: (row) => (row.kind === 'category' ? row.id : `line:${row.id}`),
    getSubRows: (row) => (row.kind === 'category' ? row.subRows : undefined),
    manualPagination: false,
    paginateExpandedRows: false,
    state: { sorting, expanded, columnVisibility: visibility, pagination: { pageIndex: page - 1, pageSize } },
    onSortingChange: setSorting,
    onExpandedChange: setExpanded,
    onColumnVisibilityChange: setColumnVisibility,
  });

  const tableName = t('projectDetail.budget.actualTable', 'Budget vs actual by category');
  // ponytail: the library grid takes no accessible name on this branch; name its table once it is in the page.
  const nameTable = (node: HTMLDivElement | null) => node?.querySelector('table')?.setAttribute('aria-label', tableName);
  const shown = (id: string) => visibility[id] !== false;
  const totalCells: { id: string; node: React.ReactNode; className?: string }[] = totals ? [
    { id: 'budget', node: <span title={sources.budget} tabIndex={0}>{totals.budget}</span>, className: money },
    { id: 'spent', node: totals.spent === null ? null : <span title={sources.spent} tabIndex={0}>{totals.spent}</span>, className: money },
    { id: 'committed', node: <span title={sources.committed} tabIndex={0}>{totals.committed}</span>, className: money },
    { id: 'left', node: totals.left === null ? null : <VarianceCell value={totals.leftValue ?? null} title={sources.totalLeft}><span tabIndex={0}>{totals.left}</span></VarianceCell>, className: money },
    { id: 'used', node: totals.used === null ? null : <span title={sources.totalUsed} tabIndex={0}>{totals.used}</span>, className: money },
    { id: 'status', node: null },
  ] : [];

  const figureHelp = (
    <dl className="flex flex-col gap-2" data-testid="figure-help-list">
      {tiles.flatMap((tile) => [{ label: tile.label, text: tile.help }, ...(tile.shareHelp ? [tile.shareHelp] : [])]).map((entry) => <div key={entry.label}><dt className="font-semibold">{entry.label}</dt><dd>{entry.text}</dd></div>)}
    </dl>
  );

  const shareLabel = t('projectDetail.budget.shareOfBudget', 'of budget');
  const statTiles: StatTile[] = tiles.map((tile) => ({
    label: tile.label,
    // An unknown figure stays as "—" with "Unknown"; its reason and fix link go to the page's one line.
    value: tile.value,
    ...(tile.value === null && !tile.loading && !tile.error ? { keepWhenUnknown: true, unavailableReason: tile.caption ?? '', hiddenLink: tile.captionLink } : {}),
    exactValue: tile.value === null ? undefined : tile.exactValue,
    tone: tile.negative ? 'neg' : undefined,
    highlight: TILE_TONE[tile.tone],
    icon: <tile.icon />,
    sub: tile.caption && tile.value !== null ? (
      <>
        {tile.caption.split(UNBREAKABLE).map((part, index) => UNBREAKABLE.test(part) ? <span key={index} className="whitespace-nowrap">{part}</span> : part)}
        {tile.captionNote && <span className="sr-only">{` (${tile.captionNote})`}</span>}
        {tile.value === null && tile.captionLink && <>{' · '}<Link to={tile.captionLink.to} className="font-medium text-primary-text underline-offset-4 hover:underline">{tile.captionLink.label}</Link></>}
      </>
    ) : undefined,
    loading: tile.loading, error: tile.error, onRetry: tile.onRetry,
    bar: tile.loading || tile.error ? undefined : { share: tile.share, line: tile.shareLine ?? (tile.share !== null ? <><span className="font-medium text-foreground">{Math.round(tile.share)}%</span> {shareLabel}</> : null) },
  }));

  const figuresLabel = t('projectDetail.budget.figures', 'Budget figures');
  const figuresSummary = { tiles: statTiles, tilesLabel: figuresLabel, tilesTestId: 'project-budget-figures' };

  const chip = (label: string, active: boolean, onClick: () => void, tone?: Tone) => (
    <Button key={label} variant="outline" size="sm" aria-pressed={active} onClick={onClick} className={cn(active && 'bg-muted')}>
      {tone && <span aria-hidden className={cn('size-2 rounded-full', DOT_TONE[tone])} />}
      {label}
    </Button>
  );

  const bulkBar = selected.size > 0 && view === 'actual' ? (
    <div className="flex min-w-0 flex-wrap items-center gap-2 border-t px-3 py-2" role="toolbar" aria-label={t('projectDetail.budget.selectedCategories', 'Selected categories')}>
      <span className="text-control font-medium">{t('projectDetail.budget.selectedCount', '{{count}} selected', { count: selected.size })}</span>
      {onAdjustSelected && <Button variant="outline" size="sm" onClick={onAdjustSelected}>{t('projectDetail.budget.adjustInDraft', 'Adjust in a draft')}</Button>}
      <Button variant="outline" size="sm" onClick={onExportSelected}>{t('projectDetail.budget.exportRows', 'Export lines')}</Button>
      <Button variant="ghost" size="sm" onClick={() => onSelectedChange(new Set())}>{t('common.clear', 'Clear')}</Button>
    </div>
  ) : null;

  const filterRow = (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {view === 'actual' && statuses.length > 0 && (
        <div role="group" aria-label={t('projectDetail.budget.filterByStatus', 'Filter by status')} className="flex min-w-0 flex-wrap items-center gap-1.5">
          {chip(t('projectDetail.budget.filterAll', 'All'), activeFilter === null, () => setStatusFilter(null))}
          {statuses.map((status) => chip(status.label, activeFilter === status.label, () => setStatusFilter(status.label), STATUS_TONE[status.tone]))}
        </div>
      )}
      <NativeSelect
        size="sm"
        aria-label={t('projectDetail.budget.version', 'Version')}
        value={versionId}
        disabled={view === 'forecast'}
        onChange={(event) => onVersionChange(event.target.value)}
      >
        {versions.map((version) => <NativeSelectOption key={version.id} value={version.id}>{version.label}</NativeSelectOption>)}
      </NativeSelect>
      {view === 'actual' && <Button variant="outline" size="sm" onClick={onExport}><DownloadIcon />{t('projectDetail.budget.export', 'Export')}</Button>}
    </div>
  );

  const hideable = table.getAllLeafColumns().filter((column) => column.getCanHide());
  const columnsConfig = view === 'actual' && rows !== null && !narrow ? {
    listId: 'project-budget',
    columns: hideable.map((column) => ({ key: column.id, label: (column.columnDef.meta as { headerTitle?: string } | undefined)?.headerTitle ?? column.id })),
    hiddenKeys: new Set(hideable.filter((column) => !column.getIsVisible()).map((column) => column.id)),
    onChange: (hidden: Set<string>) => setColumnVisibility(Object.fromEntries(hideable.map((column) => [column.id, !hidden.has(column.id)]))),
  } : undefined;

  const emptyMessage = allRows.length === 0 ? (
    <span className="flex flex-col items-center gap-1 py-6 text-center">
      <span className="font-medium text-foreground">{t('projectDetail.budget.noCategories', 'No budget categories in this version')}</span>
      <span className="text-sm text-muted-foreground">{t('projectDetail.budget.noCategoriesSub', 'Add budget lines to show the category breakdown.')}</span>
    </span>
  ) : t('projectDetail.budget.noMatchingCategories', 'No category matches this filter.');

  // 390: the job is one category at a time, so each category is a labelled block and the total closes the list.
  const leftLabel = t('projectDetail.budget.leftAfterSpending', 'Left after spending');
  const spentLabel = t('projectDetail.budget.spent', 'Spent');
  const phoneList = (
    <ul aria-label={tableName} className="flex flex-col divide-y divide-border border-y border-border">
      {shownRows.length === 0 && <li className="p-4 text-sm text-muted-foreground">{emptyMessage}</li>}
      {pageRows.map((row) => (
        <li key={row.id} className="flex flex-col gap-2 p-4">
          <div className="flex min-w-0 items-center gap-2">
            <RowCheck id={row.id} label={selectLabel(row.name)} />
            <span className="flex min-w-0 flex-1 flex-col">{nameControl(row, 'break-words')}{row.note && <span className="text-sm text-muted-foreground">{row.note}</span>}</span>
            {statusBadge(row)}
            {rowMenu(row)}
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
            {([
              [t('projectDetail.budget.budgetBeforeTax', 'Budget'), row.budgetText],
              [t('projectDetail.budget.spent', 'Spent'), row.spentText],
              [t('projectDetail.budget.committed', 'Committed'), row.committedText],
              [t('projectDetail.budget.leftAfterSpending', 'Left after spending'), row.leftText],
            ] as const).filter(([, value]) => value !== null).map(([label, value]) => (
              <div key={label} className="flex min-w-0 flex-col items-start"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{label === leftLabel ? <VarianceCell value={row.left} className="-ml-1.5">{value}</VarianceCell> : value}</dd>{label === spentLabel && row.spentNote && <dd className="text-warning-foreground">{row.spentNote}</dd>}</div>
            ))}
            {row.used !== null && <div className="flex min-w-0 flex-col items-start"><dt className="text-muted-foreground">{t('projectDetail.budget.percentUsed', '% used')}</dt><dd>{usedBadge(row)}</dd></div>}
          </dl>
        </li>
      ))}
      {totals && (
        <li className="flex flex-col gap-2 bg-muted/40 p-4">
          <span className="font-semibold">{t('financeCopy.total', 'Total')}</span>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
            {([
              [t('projectDetail.budget.budgetBeforeTax', 'Budget'), totals.budget],
              [t('projectDetail.budget.spent', 'Spent'), totals.spent],
              [t('projectDetail.budget.committed', 'Committed'), totals.committed],
              [t('projectDetail.budget.leftAfterSpending', 'Left after spending'), totals.left],
              [t('projectDetail.budget.percentUsed', '% used'), totals.used],
            ] as const).filter(([, value]) => value !== null).map(([label, value]) => (
              <div key={label} className="flex min-w-0 flex-col"><dt className="text-muted-foreground">{label}</dt><dd><Figure>{value}</Figure></dd></div>
            ))}
          </dl>
        </li>
      )}
    </ul>
  );

  const grid = (
    <DataGrid
      table={table}
      recordCount={pageRows.length}
      emptyMessage={emptyMessage}
      onRowClick={(row: GridRow) => { if (row.kind === 'category' && row.openable) openRow(row.id); }}
      i18n={{ labels: {
        expandRow: t('projectDetail.budget.showLines', 'Show budget lines'),
        collapseRow: t('projectDetail.budget.hideLines', 'Hide budget lines'),
      } }}
      tableLayout={{ headerBackground: true, footerBackground: true, rowBorder: true, headerBorder: true, width: 'fixed' }}
      tableClassNames={{
        // The totals row stays in view while the rows scroll under it.
        footer: 'sticky bottom-0 z-10 [&_td]:bg-muted [&_td]:font-semibold [&_td]:text-foreground',
      }}
    >
      <div ref={nameTable} className="max-h-[70vh] w-full overflow-auto border-y border-border [&_td]:border-border/70 [&_th]:border-border [&_tr]:border-border">
        <DataGridTable
          footerContent={totals && (
            <DataGridTableFootRow>
              <DataGridTableFootRowCell />
              <DataGridTableFootRowCell className="font-semibold text-foreground">{t('financeCopy.total', 'Total')}</DataGridTableFootRowCell>
              {totalCells.filter((cell) => shown(cell.id)).map((cell) => <DataGridTableFootRowCell key={cell.id} className={cell.className}>{cell.node}</DataGridTableFootRowCell>)}
              <DataGridTableFootRowCell />
            </DataGridTableFootRow>
          )}
        />
      </div>
    </DataGrid>
  );

  return (
    <FigureScope>
    <section aria-label={t('projectDetail.budget.budgetVsActual', 'Budget vs actual')} className="min-w-0">
      {/* 390: the work (view, version, categories) comes first and the figures close the board, so the work is above the fold. */}
      <ListPage
        embedded
        viewsOwnRow
        title={title}
        countLine={view === 'actual' && rows !== null ? t('finance:budgetCategoryCount', { count: shownRows.length, defaultValue_one: '{{count}} budget category', defaultValue_other: '{{count}} budget categories' }) : undefined}
        pagination={view === 'actual' && rows !== null ? { page, pageSize, onPageChange: setPage, onPageSizeChange: (size) => { setPageSize(size); setPage(1); } } : undefined}
        paginationTotal={view === 'actual' && rows !== null ? shownRows.length : undefined}
        paginationShown={view === 'actual' && rows !== null ? pageRows.length : undefined}
        help={figureHelp}
        primaryAction={primaryAction ? <Button onClick={primaryAction.onClick}>{primaryAction.label}</Button> : undefined}
        summary={narrow ? undefined : figuresSummary}
        headerKeepsAction={findings.length > 0}
        headerSubtitle={findings.length > 0 ? (
          <FindingChips testId="budget-finding" chips={findings.map(({ statusFilter: status, ...finding }) => ({ ...finding, onPress: status === undefined ? finding.onPress : () => setStatusFilter(status) }))} />
        ) : undefined}
        banner={<div className="flex min-w-0 flex-col gap-1 text-control text-muted-foreground"><p>{unit}</p><FigureHiddenLine /></div>}
        viewsConfig={{
          options: [
            { value: 'actual', label: t('projectDetail.budget.budgetVsActual', 'Budget vs actual') },
            ...(forecastAvailable ? [{ value: 'forecast', label: t('projectDetail.budget.forecast', 'Forecast') }] : []),
          ],
          value: view,
          // The tab list also reports its current value when its tabs change; only a real switch is passed on.
          onChange: (next) => { if (next !== view) onViewChange(next as 'actual' | 'forecast'); },
          ariaLabel: t('projectDetail.budget.budgetView', 'Budget view'),
          semantics: 'tabs',
        }}
        searchConfig={view === 'actual' && rows !== null ? {
          value: search,
          onChange: setSearch,
          ariaLabel: t('projectDetail.budget.searchCategories', 'Search categories or lines'),
          placeholder: t('projectDetail.budget.searchCategories', 'Search categories or lines'),
        } : undefined}
        filterBuilder={filterRow}
        columnsConfig={columnsConfig}
        bulkBar={bulkBar}
        showing={view === 'actual' && rows !== null ? { shown: shownRows.length, total: allRows.length } : undefined}
      >
        {aboveGrid && <div className="flex flex-col gap-3 px-3 py-3 empty:hidden">{aboveGrid}</div>}
        {view === 'forecast'
          ? <div className="p-3">{forecast}</div>
          : rows === null
            ? noVersion && <div className="p-3">{noVersion}</div>
            : <SelectionContext.Provider value={selection}>{narrow ? phoneList : grid}</SelectionContext.Provider>}
        {view === 'actual' && belowGrid && <div className="flex flex-col gap-2 px-3 py-3">{belowGrid}</div>}
      </ListPage>
      {narrow && (
        <section aria-label={figuresLabel} data-testid="project-budget-figures" className="mt-3">
          <StatTiles tiles={statTiles} columns={4} />
        </section>
      )}
    </section>
    </FigureScope>
  );
};

export default BudgetBoard;

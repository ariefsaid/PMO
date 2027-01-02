import React from 'react';
import { Link } from 'react-router';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/src/components/shadcn/table';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { cn } from '@/src/components/shadcn/cn';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';

export type BreakdownColumn = 'plan' | 'actual' | 'difference' | 'quantity' | 'status';

export interface BreakdownTableRow {
  key: string;
  testId?: string;
  /** 0 is a category or a total, 1 an item, 2 a dated line. */
  depth?: 0 | 1 | 2;
  label: React.ReactNode;
  /** A muted note after the label (a count, a unit, a reason). On a phone it sits under the label. */
  meta?: React.ReactNode;
  /** A row with children shows a chevron button that opens them. The screen owns the open state. */
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  toggleRef?: (element: HTMLButtonElement | null) => void;
  total?: boolean;
  /** A muted row on a grey band, outside the figures above it. Its colours come with its cells. */
  band?: boolean;
  /** The one worst row of a group. Its difference and status take the danger tone. Other rows stay neutral. */
  danger?: boolean;
  /** A dated line's record. On a phone the whole line opens it. */
  href?: string;
  /** Status cells that are plain words show as a status badge. */
  cells: Partial<Record<BreakdownColumn, React.ReactNode>>;
}

const INDENT = ['ps-4', 'ps-10', 'ps-18'] as const;
const PHONE_INDENT = ['ps-4', 'ps-8', 'ps-14'] as const;
const HEAD = 'text-label font-normal text-muted-foreground';

/**
 * The breakdown table (UX audit rank 3): one row per category with plan, actual, difference and status. A category opens to its
 * items and an item to its dated lines. The screen builds the rows and owns what is open. This block draws them: a light table
 * edge to edge on a desktop, and on a phone stacked rows (name and status on one line, then label and value per figure; an item
 * or a dated line is one line with its amount at the right). A screen with no plan leaves the `plan` and `difference` columns out.
 */
export const BreakdownTable: React.FC<{
  caption: string;
  firstColumn: React.ReactNode;
  columnLabels: Record<BreakdownColumn, string>;
  columns: ReadonlyArray<BreakdownColumn>;
  rows: ReadonlyArray<BreakdownTableRow>;
  testId?: string;
  tableId?: string;
}> = ({ caption, firstColumn, columnLabels, columns, rows, testId, tableId = 'breakdown-table' }) => {
  const isDesktop = useIsDesktop();
  const figure = (row: BreakdownTableRow, key: BreakdownColumn) => {
    const value = row.cells[key];
    if (value == null) return null;
    if (key === 'status' && value === '—') return <span className="text-muted-foreground">—</span>;
    if (key === 'status' && typeof value === 'string') return <StatusBadge tone={row.danger ? 'danger' : 'neutral'}>{value}</StatusBadge>;
    return <span className={cn('tabular-nums', row.total && 'font-semibold', key === 'difference' && row.danger && 'text-destructive')}>{value}</span>;
  };
  const chevron = (row: BreakdownTableRow) => <Icon name="chev" className={cn('shrink-0 text-muted-foreground transition-transform', row.expanded && 'rotate-90')} />;

  if (isDesktop) {
    const name = (row: BreakdownTableRow) => {
      const meta = row.meta != null && <span className="font-normal text-muted-foreground"> · {row.meta}</span>;
      if (!row.expandable) return <span className={cn('block', row.total && 'font-semibold')}>{row.label}{meta}</span>;
      return (
        <Button variant="ghost" ref={row.toggleRef} aria-expanded={row.expanded === true} onClick={row.onToggle}
          className={cn('h-auto min-h-11 w-full justify-start gap-2 px-0 text-left whitespace-normal hover:bg-transparent aria-expanded:bg-transparent', row.depth === 0 || row.depth == null ? 'font-medium' : 'font-normal', row.total && 'font-semibold')}>
          {chevron(row)}
          <span>{row.label}{meta}</span>
        </Button>
      );
    };
    return (
      <div data-testid={testId}>
        <Table id={tableId} className="text-control" aria-label={caption}>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className={cn(HEAD, 'ps-4')}>{firstColumn}</TableHead>
              {columns.map((key) => <TableHead key={key} className={cn(HEAD, key === 'status' ? 'pe-4' : 'text-right')}>{columnLabels[key]}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody className="tabular-nums">
            {rows.map((row) => {
              const depth = row.depth ?? 0;
              return (
                <TableRow key={row.key} data-testid={row.testId} className={cn(row.total && 'bg-surface font-semibold hover:bg-surface', row.band && 'border-b-0 bg-surface-table-head hover:bg-surface-table-head', depth > 0 && 'bg-surface/60', depth === 2 && 'text-muted-foreground')}>
                  <TableHead scope="row" className={cn('h-auto py-0 font-normal text-foreground', INDENT[depth], depth === 2 && 'text-muted-foreground', row.total && 'font-semibold')}>{name(row)}</TableHead>
                  {columns.map((key) => (
                    <TableCell key={key} className={cn(key === 'status' ? 'pe-4' : 'text-right', key === 'status' && depth === 2 && 'font-medium')}>{figure(row, key)}</TableCell>
                  ))}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    );
  }

  // Phone: stacked rows. The first figure column that holds the item's amount goes to the right of an item or a dated line.
  const amountKey: BreakdownColumn | undefined = columns.includes('actual') ? 'actual' : columns.includes('quantity') ? 'quantity' : undefined;
  const figureColumns = columns.filter((key) => key !== 'status');
  const phoneRow = (row: BreakdownTableRow) => {
    const depth = row.depth ?? 0;
    const status = columns.includes('status') && row.cells.status !== '—' ? figure(row, 'status') : null;
    if (depth === 0) {
      const heading = (
        <>
          <span className={cn('flex min-w-0 items-center gap-2', row.total ? 'font-semibold' : 'font-medium')}>
            {row.expandable && chevron(row)}
            <span className="min-w-0">{row.label}</span>
          </span>
          {status && <span className="shrink-0">{status}</span>}
        </>
      );
      const hasFigures = figureColumns.some((key) => row.cells[key] != null && row.cells[key] !== '—');
      return (
        <div key={row.key} data-testid={row.testId} className={cn('border-t border-border', row.total && 'bg-surface')}>
          {row.expandable
            ? <button type="button" ref={row.toggleRef} aria-expanded={row.expanded === true} onClick={row.onToggle} className="flex min-h-11 w-full items-center justify-between gap-2 px-4 pt-3 text-left">{heading}</button>
            : <div className="flex min-h-11 items-center justify-between gap-2 px-4 pt-3">{heading}</div>}
          {row.meta != null && <p className={cn('text-label text-muted-foreground', row.expandable ? 'ps-10 pe-4' : 'px-4')}>{row.meta}</p>}
          {hasFigures && (
            <dl className={cn('grid gap-1 px-4 pb-3 pt-2 text-control tabular-nums', row.expandable && 'ps-10')}>
              {figureColumns.map((key) => row.cells[key] == null || row.cells[key] === '—' ? null : (
                <div key={key} className="flex justify-between gap-3"><dt className="text-muted-foreground">{columnLabels[key]}</dt><dd className="text-right">{figure(row, key)}</dd></div>
              ))}
            </dl>
          )}
          {!hasFigures && <div className="pb-3" />}
        </div>
      );
    }
    const amount = amountKey ? figure(row, amountKey) : null;
    const left = (
      <span className="min-w-0">
        <span className={cn('block', depth === 2 && 'text-control text-muted-foreground')}>{row.label}</span>
        {row.meta != null && <span className="block text-label text-muted-foreground">{row.meta}</span>}
      </span>
    );
    const box = cn('flex min-h-11 w-full items-center justify-between gap-2 border-t border-border bg-surface/60 py-2 pe-4 text-left', PHONE_INDENT[depth]);
    const right = amount != null && <span className={cn('shrink-0 whitespace-nowrap tabular-nums', depth === 2 && 'text-muted-foreground')}>{amount}</span>;
    if (row.expandable) {
      return (
        <div key={row.key} data-testid={row.testId}>
          <button type="button" ref={row.toggleRef} aria-expanded={row.expanded === true} onClick={row.onToggle} className={box}>
            <span className="flex min-w-0 items-center gap-2">{chevron(row)}{left}</span>{right}
          </button>
        </div>
      );
    }
    if (row.href) {
      return <Link key={row.key} data-testid={row.testId} to={row.href} className={cn(box, 'text-control')}>{left}{right}</Link>;
    }
    return <div key={row.key} data-testid={row.testId} className={cn(box, 'text-control')}>{left}{right}</div>;
  };
  return (
    <div data-testid={testId} id={tableId} role="group" aria-label={caption} className="border-t border-border">
      {rows.map((row) => phoneRow(row))}
    </div>
  );
};

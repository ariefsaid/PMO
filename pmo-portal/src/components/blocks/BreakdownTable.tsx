import React from 'react';
import { DataTable, type Column } from '@/src/components/templates/table';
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
  /** A muted note after the label (a count, a unit, a reason). */
  meta?: React.ReactNode;
  /** A row with children shows a chevron button that opens them. The screen owns the open state. */
  expandable?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  toggleRef?: (element: HTMLButtonElement | null) => void;
  total?: boolean;
  /** The one worst row of a group. Its difference and status take the danger tone. Other rows stay neutral. */
  danger?: boolean;
  /** Status cells that are plain words show as a status badge. */
  cells: Partial<Record<BreakdownColumn, React.ReactNode>>;
}

const INDENT = ['', 'pl-4', 'pl-14'] as const;

/**
 * The breakdown table (UX audit rank 3): one row per category with plan, actual, difference and status. A category opens to its
 * items and an item to its dated lines. The screen builds the rows and owns what is open. This block draws them: a chevron
 * button of at least 44 px, tabular figures, one danger tone for the worst row, and on a phone the table's stacked rows.
 * A screen with no plan leaves the `plan` and `difference` columns out.
 */
export const BreakdownTable: React.FC<{
  caption: string;
  firstColumn: React.ReactNode;
  columnLabels: Record<BreakdownColumn, string>;
  columns: ReadonlyArray<BreakdownColumn>;
  rows: ReadonlyArray<BreakdownTableRow>;
  testId?: string;
  tableId?: string;
}> = ({ caption, firstColumn, columnLabels, columns: wanted, rows, testId, tableId = 'breakdown-table' }) => {
  // On a phone the status badge joins the name on the first line, so a row is the name and three figure lines.
  const isDesktop = useIsDesktop();
  const statusBesideName = !isDesktop && wanted.includes('status');
  const columns = statusBesideName ? wanted.filter((key) => key !== 'status') : wanted;
  const head = (row: BreakdownTableRow) => {
    const badge = statusBesideName && row.cells.status != null ? figure(row, 'status') : null;
    const content = <>{row.label}{row.meta != null && <span className="ml-2 font-normal text-muted-foreground">{row.meta}</span>}{badge && <span className="ml-2 inline-block align-middle">{badge}</span>}</>;
    const indent = INDENT[row.depth ?? 0];
    if (!row.expandable) return <span className={cn('block', indent, row.total && 'font-semibold')}>{content}</span>;
    return (
      <Button variant="ghost" ref={row.toggleRef} aria-expanded={row.expanded === true} onClick={row.onToggle}
        className={cn('h-auto min-h-11 w-full justify-start gap-2 px-0 text-left font-normal whitespace-normal hover:bg-transparent aria-expanded:bg-transparent', indent, row.total && 'font-semibold')}>
        <Icon name="chev" className={cn('shrink-0 transition-transform', row.expanded && 'rotate-90')} />
        <span>{content}</span>
      </Button>
    );
  };
  const figure = (row: BreakdownTableRow, key: BreakdownColumn) => {
    const value = row.cells[key];
    if (value == null) return null;
    if (key === 'status' && typeof value === 'string') return <StatusBadge tone={row.danger ? 'danger' : 'neutral'}>{value}</StatusBadge>;
    return <span className={cn('tabular-nums', row.total && 'font-semibold', key === 'difference' && row.danger && 'text-destructive')}>{value}</span>;
  };
  const tableColumns: Column<BreakdownTableRow>[] = [
    { key: 'head', header: firstColumn, rowHeader: true, cell: head },
    ...columns.map((key) => ({
      key,
      header: columnLabels[key],
      align: key === 'status' ? undefined : 'num' as const,
      keepWhenBlank: true,
      cell: (row: BreakdownTableRow) => figure(row, key),
    })),
  ];
  return (
    <div data-testid={testId}>
      <DataTable<BreakdownTableRow> embedded sortable={false} compactRows rows={rows as BreakdownTableRow[]} columns={tableColumns}
        rowKey={(row) => row.key} rowTestId={(row) => row.testId} tableId={tableId} accessibleName={caption} />
    </div>
  );
};

import React from 'react';
import { DataTable, type Column } from '@/src/components/templates/table';
import { cn } from '@/src/lib/ui/cn';

/** One figure cell: its text, and whether it is words (muted) or an overspend (danger, the word "over" in the text). */
export interface PvaCell { text: React.ReactNode; tone?: 'words' | 'over'; testId?: string }
export interface PvaRow {
  key: string;
  testId?: string;
  head: React.ReactNode;
  cells: ReadonlyArray<PvaCell | null>;
  total?: boolean;
  action?: React.ReactNode;
}
export interface PvaColumn { key: string; label: string }

/**
 * The plan-vs-actual table family (#2519 block, its work-order twin): one figure per cell, right-aligned tabular figures on one
 * baseline, headers over their columns, totals on the same edges. The first and last cells sit on the card's inset, so the
 * table shares the heading's left edge. A column group's label sits over the first column of its run. On a phone each row reads
 * as its name over labelled figures (a card per row).
 */
export const PvaTable: React.FC<{
  caption: string;
  firstColumn: React.ReactNode;
  columns: ReadonlyArray<PvaColumn>;
  rows: ReadonlyArray<PvaRow>;
  /** Group labels over runs of columns (planned/actual pairs): `[label, span]`, after the first column. */
  groups?: ReadonlyArray<[string, number]>;
  actionsLabel?: string;
  testId?: string;
  /** A narrow home (a drawer): the name column takes only what it needs and figures sit closer. */
  dense?: boolean;
  /** A muted last row on a grey band, outside the totals: its name, and its values by column key. */
  band?: { label: React.ReactNode; values: Record<string, React.ReactNode> } | null;
}> = ({ caption, firstColumn, columns, rows, groups, actionsLabel, testId, dense = false, band = null }) => {
  const hasActions = actionsLabel !== undefined;
  // The label a phone shows beside each figure: its group and column ("Direct cost · Plan").
  const groupOf: string[] = (groups ?? []).flatMap(([label, span]) => Array<string>(span).fill(label));
  const header = (i: number) => {
    const group = groupOf[i];
    const label = columns[i]?.label ?? '';
    // One group label marks the start of its run, so a reader still sees which figures belong together.
    if (!group || groupOf[i - 1] === group) return label;
    return <><span className="block text-muted-foreground">{group}</span><span className="block">{label}</span></>;
  };
  const tableColumns: Column<PvaRow>[] = [
    {
      key: 'head',
      header: firstColumn,
      rowHeader: true,
      cell: (r) => <span className={r.total ? 'font-semibold' : undefined}>{r.head}</span>,
    },
    ...columns.map((c, i) => ({
      key: c.key,
      header: header(i),
      align: 'num' as const,
      cell: (r: PvaRow) => {
        const cell = r.cells[i];
        if (cell == null) return null;
        return <span
          data-testid={cell.testId}
          className={cn(
            r.total && 'font-semibold',
            cell.tone === 'words' && 'font-normal text-muted-foreground',
            cell.tone === 'over' && 'text-destructive-text',
          )}
        >{cell.text}</span>;
      },
    })),
    ...(hasActions ? [{
      key: 'actions',
      header: <span className="sr-only">{actionsLabel}</span>,
      kind: 'actions' as const,
      align: 'num' as const,
      cell: (r: PvaRow) => r.action ?? null,
    }] : []),
  ];
  return (
    <div data-testid={testId} className={band ? '[&_tfoot_td]:bg-surface-table-head [&_tfoot_tr]:bg-surface-table-head' : undefined}>
      <DataTable<PvaRow> tableId="pva-table"
        embedded
        sortable={false}
        compactRows={dense}
        rows={rows as PvaRow[]}
        columns={tableColumns}
        rowKey={(r) => r.key}
        rowTestId={(r) => r.testId}
        accessibleName={caption}
        totals={band ? [{ key: 'band', label: band.label, values: band.values }] : undefined}
      />
    </div>
  );
};

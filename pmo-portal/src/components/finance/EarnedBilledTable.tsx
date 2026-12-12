import React from 'react';
import { DataTable, type Column } from '@/src/components/templates/table';
import { cn } from '@/src/lib/ui/cn';

/** A cell of the earned/billed tables: money text, or words (not available, incomplete, restricted...) for a figure that is not a number. */
export interface EbCell { text: string; words: boolean }
export interface EbTableRow { key: string; testId: string; label: string; cells: EbCell[]; total?: boolean }

/** Presentational table shared by the project tab and the management pack (#2733). Scrolls sideways inside its own box on a phone. */
export const EarnedBilledTable: React.FC<{
  caption: string;
  firstColumn: string;
  columns: ReadonlyArray<{ key: string; label: string }>;
  rows: ReadonlyArray<EbTableRow>;
}> = ({ caption, firstColumn, columns, rows }) => {
  const tableColumns: Column<EbTableRow>[] = [
    {
      key: 'label', header: firstColumn, kind: 'text', rowHeader: true,
      cell: (r) => <span className={cn(r.total && 'font-semibold')}>{r.label}</span>,
      primaryTitle: (r) => r.label,
    },
    ...columns.map((c, index) => ({
      key: c.key,
      header: c.label,
      kind: 'money' as const,
      cell: (r: EbTableRow) => {
        const cell = r.cells[index];
        return (
          <span
            data-testid={`${r.testId}-${c.key}`}
            className={cn('block tabular-nums text-right', cell?.words && 'text-muted-foreground', r.total && 'font-semibold')}
          >{cell?.text}</span>
        );
      },
    })),
  ];

  return (
    <div className="min-w-0">
      <p className="py-1 text-left text-sm font-medium text-foreground">{caption}</p>
      <DataTable tableId="earned-billed-table"
        embedded
        rows={[...rows]}
        columns={tableColumns}
        rowKey={(r) => r.key}
        rowTestId={(r) => r.testId}
        accessibleName={caption}
        sortable={false}
      />
    </div>
  );
};

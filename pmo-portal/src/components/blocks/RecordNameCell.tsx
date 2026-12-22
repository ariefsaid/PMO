import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

export interface RecordNameCellProps {
  /** The name of the record or the party it is for. It leads. */
  name: string;
  /** The record code. It follows on a muted line. */
  code?: string | null;
  /** Make the name bold, for a cell that is a link. */
  strong?: boolean;
  className?: string;
}

/** The first cell of a row in a list of records: the name first, the code muted after it (rule CE-3). */
export const RecordNameCell: React.FC<RecordNameCellProps> = ({ name, code, strong = false, className }) => (
  <span className={cn('flex min-w-0 flex-col gap-0.5', className)}>
    <span className={cn('min-w-0 truncate text-foreground', strong ? 'font-semibold' : 'font-medium')} title={name}>{name}</span>
    <span className="min-w-0 truncate record-id text-muted-foreground" title={code ?? ''}>{code ?? '—'}</span>
  </span>
);

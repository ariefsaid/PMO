import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

export interface TwoLineCellProps {
  /** The first line: the name of the record. It may be a link or a button. */
  title: React.ReactNode;
  /** The second line: the party, the number and the small facts. */
  subtitle?: React.ReactNode;
  className?: string;
}

/** The first cell of a row: a name over one grey line. Each line stays on one row and is cut with an ellipsis. */
export const TwoLineCell: React.FC<TwoLineCellProps> = ({ title, subtitle, className }) => (
  <div className={cn('flex min-w-0 flex-col', className)}>
    <span className="min-w-0 line-clamp-1 text-control font-medium leading-tight text-foreground">{title}</span>
    {subtitle && <span className="min-w-0 line-clamp-1 text-label leading-tight text-muted-foreground">{subtitle}</span>}
  </div>
);

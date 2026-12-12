import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { VARIANCE_TONE } from './tone';

export interface VarianceCellProps {
  /** The signed number behind the text. Below zero the cell takes the warning highlight; the sign is never the only cue. */
  value: number | null;
  /** The amount as the screen formats it (this block formats nothing). */
  children: React.ReactNode;
  title?: string;
  className?: string;
}

/** An amount that is a difference (left, over, under). Equal-width digits; a negative one sits on the warning variance role. */
export const VarianceCell: React.FC<VarianceCellProps> = ({ value, children, title, className }) => {
  const negative = value !== null && value < 0;
  return (
    <span
      data-slot="variance-cell"
      data-negative={negative ? 'true' : undefined}
      title={title}
      className={cn('inline-block rounded-md px-1.5 text-right tabular-nums', negative && VARIANCE_TONE.warning, className)}
    >
      {children}
    </span>
  );
};

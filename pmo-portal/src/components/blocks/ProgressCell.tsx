import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { BAR_TONE, type Tone } from './tone';

export interface ProgressCellProps {
  /** Share used, 0 to 100 (more than 100 draws a full bar). */
  value: number;
  tone?: Tone;
  /** The number beside the bar ("42%"); the screen formats it. */
  children: React.ReactNode;
  /** Names the bar for a screen reader ("Materials percent used"). */
  label: string;
  title?: string;
  className?: string;
}

/** A small bar with its number: how much of a limit is used. The fill comes from the bar highlight roles. */
export const ProgressCell: React.FC<ProgressCellProps> = ({ value, tone = 'neutral', children, label, title, className }) => {
  const width = Math.max(0, Math.min(100, value));
  return (
    <span data-slot="progress-cell" title={title} className={cn('inline-flex items-center justify-end gap-2 whitespace-nowrap', className)}>
      <span
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(width)}
        className="h-1.5 w-12 shrink-0 overflow-hidden rounded-full bg-hl-bar-track"
      >
        <span className={cn('block h-full rounded-full', BAR_TONE[tone])} style={{ width: `${width}%` }} />
      </span>
      <span className="tabular-nums">{children}</span>
    </span>
  );
};

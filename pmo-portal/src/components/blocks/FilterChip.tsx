import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { DOT_TONE, type Tone } from './tone';

export interface FilterChipProps {
  /** The field name ("Status"). */
  label: string;
  /** The chosen value ("Requested"). */
  value: string;
  /** The coloured dot before the label shows which kind of filter this is. */
  tone?: Tone;
  /** Draws a remove button; the button name comes from `removeLabel`. */
  onRemove?: () => void;
  removeLabel?: string;
  className?: string;
}

/** One active filter: a coloured dot, the field, the value and a remove button. */
export const FilterChip: React.FC<FilterChipProps> = ({ label, value, tone = 'neutral', onRemove, removeLabel, className }) => (
  <span className={cn('inline-flex h-7 max-w-full items-center gap-1.5 rounded-md border border-border bg-card px-2 text-control', className)}>
    <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', DOT_TONE[tone])} />
    <span className="shrink-0 text-muted-foreground">{label}</span>
    <span className="min-w-0 truncate font-medium text-foreground">{value}</span>
    {onRemove && (
      <button
        type="button"
        aria-label={removeLabel ?? `Remove ${label}`}
        onClick={onRemove}
        className="-me-1 inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span aria-hidden="true">×</span>
      </button>
    )}
  </span>
);

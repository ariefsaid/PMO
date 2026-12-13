import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { DOT_TONE, FIGURE_TONE, type Tone } from './tone';
import { Figure } from './figures/Figure';

export interface FigureCardProps {
  /** The card name, beside its coloured dot. */
  label: string;
  tone?: Tone;
  /** The count chip in the top right corner ("6 invoices"). */
  count?: React.ReactNode;
  /** The one big figure. */
  value: React.ReactNode;
  /** One line under the figure. */
  caption?: React.ReactNode;
  /** A card that filters the list below it is a button; `active` marks the filter that is on. */
  onClick?: () => void;
  active?: boolean;
  ariaLabel?: string;
  testId?: string;
  className?: string;
}

/** One figure with a coloured dot, a count chip and a caption. The count chip takes the card's highlight colour. */
export const FigureCard: React.FC<FigureCardProps> = ({ label, tone = 'neutral', count, value, caption, onClick, active, ariaLabel, testId, className }) => {
  const body = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-control font-medium text-foreground">
          <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', DOT_TONE[tone])} />
          <span className="truncate">{label}</span>
        </span>
        {count !== undefined && count !== null && (
          <span className={cn('shrink-0 rounded-md px-1.5 py-0.5 text-label font-medium tabular-nums', FIGURE_TONE[tone])}>{count}</span>
        )}
      </span>
      <Figure tier="tile" className="mt-1 block text-foreground">{value}</Figure>
      {caption && <span className="mt-0.5 block text-label text-muted-foreground">{caption}</span>}
    </>
  );
  const frame = cn('block min-w-0 rounded-card border border-border bg-card p-3 text-left', className);
  return onClick ? (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={active}
      aria-label={ariaLabel}
      onClick={onClick}
      className={cn(frame, 'transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary')}
    >
      {body}
    </button>
  ) : (
    <div data-testid={testId} className={frame}>{body}</div>
  );
};

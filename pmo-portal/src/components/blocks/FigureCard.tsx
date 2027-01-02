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
  /** Inside a card that already has a frame: a quiet label, no dot and no border. */
  plain?: boolean;
  className?: string;
}

/** One figure with a coloured dot, a count chip and a caption. The count chip takes the card's highlight colour. */
export const FigureCard: React.FC<FigureCardProps> = ({ label, tone = 'neutral', count, value, caption, onClick, active, ariaLabel, testId, plain = false, className }) => {
  const body = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className={cn('flex min-w-0 items-center gap-2 text-control', plain ? 'text-muted-foreground' : 'font-medium text-foreground')}>
          {!plain && <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', DOT_TONE[tone])} />}
          <span className={plain ? 'min-w-0 break-words' : 'truncate'}>{label}</span>
        </span>
        {count !== undefined && count !== null && (
          <span className={cn('shrink-0 rounded-md px-1.5 py-0.5 text-label font-medium tabular-nums', FIGURE_TONE[tone])}>{count}</span>
        )}
      </span>
      <Figure tier="tile" className={cn('block text-foreground', !plain && 'mt-1')}>{value}</Figure>
      {caption && <span className={cn('block text-muted-foreground', plain ? 'text-control' : 'mt-0.5 text-label')}>{caption}</span>}
    </>
  );
  const frame = cn('block min-w-0 text-left', plain ? 'px-4 py-3' : 'rounded-card border border-border bg-card p-3', className);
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

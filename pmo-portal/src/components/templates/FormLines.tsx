import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

// ---------------------------------------------------------------------------
// FormLines: the priced-lines group of a form dialog (reference: the invoice builder's line table).
// From `md` up each line is ONE grid row under a column heading row, so description, quantity, price and
// amount line up down the sheet. On a phone each line is a small stack and the fields show their own
// labels (the caller passes `hideLabel` only when `useIsDesktop()` is true). The heading row is
// aria-hidden: each control keeps its own accessible name.
// ---------------------------------------------------------------------------

export interface FormLinesHead {
  label: React.ReactNode;
  /** Right-align the heading over a number column. */
  numeric?: boolean;
}

export interface FormLinesProps {
  /** CSS grid-template-columns for md and up, e.g. `minmax(0,1fr) 5rem 7rem 7rem 2.25rem`. */
  columns: string;
  heads: FormLinesHead[];
  children: React.ReactNode;
  className?: string;
  /** The heading row is a light tinted band with lines above and below (a line sheet inside a card). */
  tinted?: boolean;
}

export const FormLines: React.FC<FormLinesProps> = ({ columns, heads, children, className, tinted }) => (
  <div className={cn('mb-2', className)} style={{ ['--form-lines-cols' as string]: columns }}>
    <div
      aria-hidden
      className={cn(
        'hidden gap-2 border-b border-border pb-1.5 text-control font-semibold text-muted-foreground md:grid md:[grid-template-columns:var(--form-lines-cols)]',
        tinted && 'border-t bg-secondary/50 py-2 font-medium md:gap-x-4',
      )}
    >
      {heads.map((h, i) => (
        <span key={i} className={cn(h.numeric && 'text-right')}>{h.label}</span>
      ))}
    </div>
    {children}
  </div>
);

/** One line: a grid row from `md` up, a stack on a phone. Children are the cells, in column order. */
export const FormLine: React.FC<React.HTMLAttributes<HTMLDivElement> & { phoneCard?: boolean }> = ({ children, className, phoneCard, ...rest }) => (
  <div
    {...rest}
    className={cn(
      'grid grid-cols-1 gap-2 border-b border-border py-2.5 md:items-start md:[grid-template-columns:var(--form-lines-cols)]',
      // phoneCard: on a phone the line is one bordered card of three columns (figures side by side); cells order themselves with `max-md:order-*`.
      phoneCard && 'max-md:mb-3 max-md:grid-cols-3 max-md:gap-x-3 max-md:rounded-md max-md:border max-md:border-border max-md:bg-card max-md:p-3 md:py-3.5',
      className,
    )}
  >
    {children}
  </div>
);

/**
 * A computed figure cell (a line amount): right-aligned, equal-width digits, level with a field's text.
 * `stacked`: on a phone the label sits above the figure (three figures share one card row) instead of beside it.
 */
export const FormLineFigure: React.FC<{ label: React.ReactNode; children: React.ReactNode; stacked?: boolean; className?: string }> = ({ label, children, stacked, className }) => (
  <div className={cn('flex items-baseline justify-between gap-2 md:min-h-[var(--control-height)] md:items-center md:justify-end', stacked && 'max-md:min-h-0 max-md:flex-col max-md:items-start max-md:justify-start max-md:gap-1', className)}>
    <span className={cn('text-control md:sr-only', stacked ? 'font-normal text-muted-foreground' : 'font-semibold text-foreground')}>{label}</span>
    <span className={cn('text-control tabular-nums', stacked && 'max-md:flex max-md:min-h-11 max-md:items-center')}>{children}</span>
  </div>
);

/** A line's label, quantity control and unit stay within a narrow form. */
export const FormLineControl: React.FC<{ label: React.ReactNode; unit: React.ReactNode; children: React.ReactNode }> = ({ label, unit, children }) => (
  <label className="grid min-w-0 max-w-full grid-cols-[minmax(0,14rem)_6rem_auto] items-center gap-2">
    <span className="min-w-0 break-words">{label}</span>
    {children}
    <span className="text-muted-foreground">{unit}</span>
  </label>
);

/**
 * Rows that open under a line and run on the grid's own columns (earlier requests under a material request line).
 * From `md` up a tinted band across the whole line; on a phone a small bordered list below the line's figures.
 */
export const FormLineSubRows: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ children, className, ...rest }) => (
  <div
    {...rest}
    className={cn(
      'min-w-0 border-y border-border bg-secondary/40 max-md:order-4 max-md:col-span-3 max-md:rounded-md max-md:border max-md:bg-transparent md:col-span-full md:-mx-4 md:px-4 max-md:p-3',
      className,
    )}
  >
    {children}
  </div>
);

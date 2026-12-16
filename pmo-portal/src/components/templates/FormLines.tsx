import React from 'react';
import { cn } from '@/src/lib/ui/cn';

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
}

export const FormLines: React.FC<FormLinesProps> = ({ columns, heads, children, className }) => (
  <div className={cn('mb-2', className)} style={{ ['--form-lines-cols' as string]: columns }}>
    <div
      aria-hidden
      className="hidden gap-2 border-b border-border pb-1.5 text-control font-semibold text-muted-foreground md:grid md:[grid-template-columns:var(--form-lines-cols)]"
    >
      {heads.map((h, i) => (
        <span key={i} className={cn(h.numeric && 'text-right')}>{h.label}</span>
      ))}
    </div>
    {children}
  </div>
);

/** One line: a grid row from `md` up, a stack on a phone. Children are the cells, in column order. */
export const FormLine: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div
    className={cn(
      'grid grid-cols-1 gap-2 border-b border-border py-2.5 md:items-start md:[grid-template-columns:var(--form-lines-cols)]',
      className,
    )}
  >
    {children}
  </div>
);

/** A computed figure cell (a line amount): right-aligned, equal-width digits, level with a field's text. */
export const FormLineFigure: React.FC<{ label: React.ReactNode; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-baseline justify-between gap-2 md:justify-end md:pt-2">
    <span className="text-control font-semibold text-foreground md:sr-only">{label}</span>
    <span className="text-control tabular-nums">{children}</span>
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

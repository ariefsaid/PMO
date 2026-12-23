import React, { useLayoutEffect, useMemo, useState } from 'react';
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

// ---------------------------------------------------------------------------
// The line sheet (stock count, material request): one grid under tinted column heads when its OWN card is wide
// enough for a real Item column, one card per line below that. The switch follows the width of the sheet (not the
// window), and one measured value drives both the layout classes (`sheet-grid:` / `sheet-card:`, set on the
// sheet's `data-sheet`) and the caller's `grid` flag (which labels to hide).
// ---------------------------------------------------------------------------

/** Narrowest the Item column may get before the sheet becomes cards, in px. */
export const SHEET_ITEM_MIN = 240;
const REM = 16;
const SHEET_GAP = 16;
const SHEET_PAD = 32;

/** The sheet width, in px, where the columns plus an Item column of `itemMin` still fit. */
export function sheetMinWidth(columns: string, itemMin = SHEET_ITEM_MIN): number {
  const tracks = columns.replace(/minmax\([^)]*\)/g, 'ITEM').split(/\s+/).filter(Boolean);
  const fixed = tracks.reduce((sum, t) => sum + (t === 'ITEM' ? itemMin : parseFloat(t) * REM), 0);
  return Math.ceil(fixed + (tracks.length - 1) * SHEET_GAP + SHEET_PAD);
}

export interface SheetLayout { ref: (el: HTMLDivElement | null) => void; grid: boolean }

/** Measures the sheet's own width. Until it is measured (and where nothing can be measured) the sheet is a grid. */
export function useSheetLayout(columns: string, itemMin = SHEET_ITEM_MIN): SheetLayout {
  // A callback ref: the sheet may mount later than the form (after the reads it waits for), and it is measured when it does.
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const min = useMemo(() => sheetMinWidth(columns, itemMin), [columns, itemMin]);
  const [grid, setGrid] = useState(true);
  useLayoutEffect(() => {
    if (!el) return undefined;
    const measure = () => {
      // offsetWidth, not getBoundingClientRect: the text size setting zooms the page, and only offsetWidth stays in the same px as `min`.
      const width = el.offsetWidth;
      if (width > 0) setGrid(width >= min);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el, min]);
  return { ref: setEl, grid };
}

export interface SheetLinesProps {
  layout: SheetLayout;
  /** Grid columns when the sheet is a grid, e.g. `2rem minmax(0,1fr) 6.5rem 2.75rem`. The `minmax` track is the Item column. */
  columns: string;
  /** Grid columns of one card (when the sheet is cards), e.g. `4rem minmax(0,1fr) 4.75rem`. */
  cardColumns: string;
  heads: FormLinesHead[];
  children: React.ReactNode;
  className?: string;
}

/** The sheet: tinted column heads over the lines (grid), or just the lines as cards. Each control keeps its own accessible name. */
export const SheetLines: React.FC<SheetLinesProps> = ({ layout, columns, cardColumns, heads, children, className }) => (
  <div
    ref={layout.ref}
    data-sheet={layout.grid ? 'grid' : 'card'}
    className={cn('px-4', className)}
    style={{ ['--form-lines-cols' as string]: columns, ['--sheet-card-cols' as string]: cardColumns }}
  >
    {layout.grid && (
      <div
        aria-hidden
        className="-mx-4 grid gap-x-4 border-y border-border bg-secondary/50 px-4 py-2 text-control font-medium text-muted-foreground [grid-template-columns:var(--form-lines-cols)]"
      >
        {heads.map((h, i) => (
          <span key={i} className={cn(h.numeric && 'text-right')}>{h.label}</span>
        ))}
      </div>
    )}
    {children}
  </div>
);

/** One line of the sheet. A grid row (full-width rules, centred cells) or a bordered card of three columns. */
export const SheetLine: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ children, className, ...rest }) => (
  <div
    {...rest}
    className={cn(
      'grid grid-cols-1 gap-2 border-b border-border py-2.5',
      'sheet-grid:-mx-4 sheet-grid:items-start sheet-grid:gap-x-4 sheet-grid:px-4 sheet-grid:py-3.5 sheet-grid:[grid-template-columns:var(--form-lines-cols)]',
      'sheet-card:mb-3 sheet-card:gap-x-2 sheet-card:rounded-md sheet-card:border sheet-card:border-border sheet-card:bg-card sheet-card:p-3 sheet-card:[grid-template-columns:var(--sheet-card-cols)]',
      className,
    )}
  >
    {children}
  </div>
);

/** A computed figure of a line. In the grid it sits level with a field's text under its head; on a card its label stands above it. */
export const SheetFigure: React.FC<{ label: React.ReactNode; children: React.ReactNode; className?: string }> = ({ label, children, className }) => (
  <div className={cn('flex min-w-0 flex-col gap-1 sheet-grid:min-h-[var(--control-height)] sheet-grid:items-end sheet-grid:justify-center sheet-grid:gap-0 [@media(pointer:coarse)]:sheet-grid:min-h-11', className)}>
    <span className="text-control text-muted-foreground sheet-grid:sr-only">{label}</span>
    <span className="flex min-h-11 items-center text-control tabular-nums sheet-grid:min-h-0 sheet-grid:text-end">{children}</span>
  </div>
);

/** Rows that open under a line and run on the grid's own columns (earlier requests under a request line). */
export const SheetSubRows: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ children, className, ...rest }) => (
  <div
    {...rest}
    className={cn(
      'min-w-0 border-y border-border bg-secondary/40 sheet-card:rounded-md sheet-card:border sheet-card:bg-transparent sheet-card:p-3 sheet-grid:col-span-full sheet-grid:-mx-4 sheet-grid:px-4',
      className,
    )}
  >
    {children}
  </div>
);

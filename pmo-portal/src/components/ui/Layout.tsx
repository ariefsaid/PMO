import React from 'react';
import { cn } from './cn';

/**
 * Layout primitives: every gap between blocks on a screen comes from here, on the spacing tokens, so a page
 * composes blocks and never sets a margin, padding or gap of its own.
 *   Stack   — blocks one under another (panel 24/16px, group 16px, tight 8px, line 4px).
 *   Cluster — items side by side that wrap (a toolbar, a row of chips, a label and its figure).
 *   DashboardGrid + GridCell — the one 12-column grid of a dashboard; one gutter, rows that end together.
 */

type Gap = 'panel' | 'section' | 'group' | 'tight' | 'line' | 'none';
const STACK_GAP: Record<Gap, string> = {
  section: 'gap-[var(--space-section)]',
  panel: 'gap-[var(--space-panel-gap)]',
  group: 'gap-[var(--space-group)]',
  tight: 'gap-2',
  line: 'gap-1',
  none: 'gap-0',
};

type StackProps = React.HTMLAttributes<HTMLElement> & {
  gap?: Gap;
  as?: 'div' | 'section' | 'ul' | 'ol';
  /** The last block grows to fill the stack's height (a column that ends level with its neighbour). */
  growLast?: boolean;
};

export const Stack = React.forwardRef<HTMLElement, StackProps>(({ gap = 'panel', as = 'div', growLast = false, className, ...rest }, ref) => {
  const Tag = as as 'div';
  return <Tag ref={ref as React.Ref<HTMLDivElement>} className={cn('flex min-w-0 flex-col', STACK_GAP[gap], growLast && '[&>:last-child]:flex-1', className)} {...rest} />;
});
Stack.displayName = 'Stack';

const CLUSTER_GAP = { line: 'gap-1', tight: 'gap-2', group: 'gap-x-3 gap-y-2', wide: 'gap-x-6 gap-y-2' } as const;
const JUSTIFY = { start: 'justify-start', between: 'justify-between', end: 'justify-end' } as const;
const ALIGN = { center: 'items-center', start: 'items-start', end: 'items-end', baseline: 'items-baseline' } as const;

type ClusterProps = React.HTMLAttributes<HTMLElement> & {
  gap?: keyof typeof CLUSTER_GAP;
  justify?: keyof typeof JUSTIFY;
  align?: keyof typeof ALIGN;
  as?: 'div' | 'span' | 'ul';
  /** Keep one line (no wrap). */
  nowrap?: boolean;
};

export const Cluster = React.forwardRef<HTMLElement, ClusterProps>(({ gap = 'tight', justify = 'start', align = 'center', as = 'div', nowrap = false, className, ...rest }, ref) => {
  const Tag = as as 'div';
  return <Tag ref={ref as React.Ref<HTMLDivElement>} className={cn('flex min-w-0', nowrap ? 'flex-nowrap' : 'flex-wrap', CLUSTER_GAP[gap], JUSTIFY[justify], ALIGN[align], className)} {...rest} />;
});
Cluster.displayName = 'Cluster';

/** The dashboard grid: one column on a phone, 12 columns from 900px, one gutter. Cells stretch to their row. */
export const DashboardGrid: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, ...rest }) => (
  <div className={cn('grid min-w-0 grid-cols-1 gap-[var(--space-panel-gap)] min-[900px]:grid-cols-12', className)} {...rest} />
);

const SPAN = {
  full: 'min-[900px]:col-span-12',
  half: 'min-[900px]:col-span-6',
  third: 'min-[900px]:col-span-6 min-[1280px]:col-span-4',
  twoThirds: 'min-[900px]:col-span-12 min-[1280px]:col-span-8',
  threeQuarters: 'min-[900px]:col-span-9',
  quarter: 'min-[900px]:col-span-3',
} as const;
// Static strings so the stylesheet keeps every order the phone layout uses.
const PHONE_ORDER = ['', 'max-[899px]:order-1', 'max-[899px]:order-2', 'max-[899px]:order-3', 'max-[899px]:order-4', 'max-[899px]:order-5',
  'max-[899px]:order-6', 'max-[899px]:order-7', 'max-[899px]:order-8', 'max-[899px]:order-9', 'max-[899px]:order-10', 'max-[899px]:order-11', 'max-[899px]:order-12'] as const;

type GridCellProps = React.HTMLAttributes<HTMLDivElement> & {
  span?: keyof typeof SPAN;
  /** Position in the one-column phone order (1 first). */
  phoneOrder?: number;
  /** The cell's block grows to the row's height, so the row's cards end together. */
  fill?: boolean;
  /** Blocks stacked in the cell (panel gap); with `fill` the last one grows. */
  stack?: boolean;
  /** On a phone the cell dissolves and its blocks take their own `phoneOrder`. */
  phoneContents?: boolean;
  /**
   * Desktop placement that differs from reading order: `row` pins the cell to a grid row and `end` puts it at the
   * row's right edge, so a block read later (a figure after the list) can sit beside the first block.
   */
  row?: 1 | 2;
  end?: boolean;
};
const ROW = { 1: 'min-[900px]:row-start-1', 2: 'min-[900px]:row-start-2' } as const;
const END_START: Partial<Record<keyof typeof SPAN, string>> = { quarter: 'min-[900px]:col-start-10', half: 'min-[900px]:col-start-7', third: 'min-[900px]:col-start-7 min-[1280px]:col-start-9' };

export const GridCell = React.forwardRef<HTMLDivElement, GridCellProps>(({ span = 'full', phoneOrder, fill = false, stack = false, phoneContents = false, row, end = false, className, ...rest }, ref) => (
  <div
    ref={ref}
    className={cn(
      'min-w-0',
      SPAN[span],
      phoneOrder ? PHONE_ORDER[phoneOrder] : undefined,
      (fill || stack) && 'flex flex-col',
      stack && 'gap-[var(--space-panel-gap)]',
      fill && '[&>:last-child]:flex-1',
      phoneContents && 'max-[899px]:contents',
      row ? ROW[row] : undefined,
      end ? END_START[span] : undefined,
      className,
    )}
    {...rest}
  />
));
GridCell.displayName = 'GridCell';

/**
 * Two blocks side by side inside one card body from 900px (7 : 5 of the card), stacked on a phone.
 * A lone block takes the whole width, so withholding one side never leaves a hole.
 */
export const Split: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, ...rest }) => (
  <div
    className={cn(
      'grid min-w-0 gap-x-[var(--space-panel-gap)] gap-y-[var(--space-group)] min-[900px]:grid-cols-12 [&>*]:min-w-0',
      'min-[900px]:[&>:first-child:not(:only-child)]:col-span-7 min-[900px]:[&>:last-child:not(:only-child)]:col-span-5 min-[900px]:[&>:only-child]:col-span-12',
      className,
    )}
    {...rest}
  />
);

/** A one-column page for a phone-first home: centred, the page gutter around it, blocks 16px apart. */
export const PhonePage: React.FC<React.HTMLAttributes<HTMLElement>> = ({ className, ...rest }) => (
  <main className={cn('mx-auto flex w-full max-w-xl flex-col gap-[var(--space-group)] p-4', className)} {...rest} />
);

/**
 * A bordered block inside a section (one work order's crew, one item to confirm): a tight inset, its lines 8px apart.
 * `holdsActionBar`: a phone action bar inside it sits in the flow under the content instead of pinned to the screen.
 */
export const SubPanel: React.FC<React.HTMLAttributes<HTMLDivElement> & { holdsActionBar?: boolean }> = ({ holdsActionBar = false, className, ...rest }) => (
  <div className={cn('flex min-w-0 flex-col gap-2 rounded-md border border-border p-3', holdsActionBar && '[&_[data-mobile-action-bar]]:static! [&_[data-mobile-action-bar]]:mt-2', className)} {...rest} />
);

/** Equal columns inside a card body: two from 900px (`two`), else one; blocks 16px apart, columns one gutter apart. */
export const Columns: React.FC<React.HTMLAttributes<HTMLDivElement> & { two?: boolean }> = ({ two = true, className, ...rest }) => (
  <div className={cn('grid min-w-0 gap-x-[var(--space-panel-gap)] gap-y-[var(--space-group)] [&>*]:min-w-0', two && 'min-[900px]:grid-cols-2 min-[900px]:[&>:only-child]:col-span-2', className)} {...rest} />
);

/**
 * A block with nothing to show, kept as one quiet line on the canvas instead of a card: its title, what is absent,
 * and the way in. It weighs less than the blocks with content around it, and keeps its heading for screen readers.
 */
export const QuietLine: React.FC<{ title: React.ReactNode; note: React.ReactNode; action?: React.ReactNode }> = ({ title, note, action }) => (
  <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 border-t border-border pt-[var(--space-group)]">
    <h2 className="text-control font-semibold text-foreground">{title}</h2>
    <p className="text-control text-muted-foreground">{note}</p>
    {action != null && <div className="ml-auto">{action}</div>}
  </div>
);

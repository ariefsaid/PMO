import React from 'react';
import { cn } from './cn';
import { Card, CardHead, type CardHeadingLevel } from './Card';
import { PageHeader } from './PageHeader';

/**
 * The dashboard's shared layout pieces (owner decision OD-VISUAL-1: the ReUI library's geometry and
 * density on our tokens). Every home block is a `DashboardSection` sitting in a `DashboardCell` of the
 * one `DashboardGrid`, so rows end together and the phone has one stacking order. ALL spacing between
 * blocks and inside a section lives here — a dashboard page file hand-sets no padding, margin, gap or
 * space utility of its own.
 */

const CELL_SPAN: Record<number, string> = {
  3: 'min-[900px]:col-span-3',
  4: 'min-[900px]:col-span-4',
  5: 'min-[900px]:col-span-5',
  6: 'min-[900px]:col-span-6',
  7: 'min-[900px]:col-span-7',
  8: 'min-[900px]:col-span-8',
  9: 'min-[900px]:col-span-9',
  12: 'min-[900px]:col-span-12',
};

const CELL_ORDER: Record<number, string> = {
  1: 'max-[899px]:order-1',
  2: 'max-[899px]:order-2',
  3: 'max-[899px]:order-3',
  4: 'max-[899px]:order-4',
  5: 'max-[899px]:order-5',
  6: 'max-[899px]:order-6',
  7: 'max-[899px]:order-7',
  8: 'max-[899px]:order-8',
  9: 'max-[899px]:order-9',
  10: 'max-[899px]:order-10',
  11: 'max-[899px]:order-11',
};

export interface DashboardGridProps {
  children: React.ReactNode;
  className?: string;
  testId?: string;
  'aria-label'?: string;
}

/**
 * The dashboard's ONE grid: twelve columns from 900px with the panel gutter between blocks. Cells
 * stretch to their row's height (the default), so the cards of one row end together; a card that
 * must end at its own content opts out with `items-start` on its cell.
 */
export const DashboardGrid: React.FC<DashboardGridProps> = ({ children, className, testId, 'aria-label': ariaLabel }) => (
  <div
    data-testid={testId}
    aria-label={ariaLabel}
    className={cn('grid grid-cols-1 items-stretch gap-[var(--space-panel-gap)] min-[900px]:grid-cols-12', className)}
  >
    {children}
  </div>
);

/** The page's one vertical rhythm: head, grid and foot blocks separated by the panel gutter. */
export const DashboardStack: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({ className, children, ...rest }) => (
  <div className={cn('flex flex-col gap-[var(--space-panel-gap)]', className)} {...rest}>
    {children}
  </div>
);

export interface DashboardCellProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Columns of the twelve taken from 900px up (default full width). */
  span?: keyof typeof CELL_SPAN;
  /** The block's place in the phone's stacking order (one number per block, the day's reading order). */
  order?: keyof typeof CELL_ORDER;
}

/** One block's place in the DashboardGrid. Spacing and column geometry come from here, not the page. */
export const DashboardCell = React.forwardRef<HTMLDivElement, DashboardCellProps>(function DashboardCell(
  { span = 12, order, className, children, ...rest },
  ref,
) {
  return (
    <div ref={ref} className={cn('grid min-w-0', CELL_SPAN[span], order !== undefined && CELL_ORDER[order], className)} {...rest}>
      {children}
    </div>
  );
});

export interface DashboardSectionProps extends React.HTMLAttributes<HTMLDivElement> {
  title: React.ReactNode;
  level?: CardHeadingLevel;
  /** Secondary line under the heading, outside its accessible name. */
  subline?: React.ReactNode;
  /** Controls that live beside the title. */
  actions?: React.ReactNode;
  /** The waiting tone: the block that waits on the person is the heaviest surface on the page. */
  tone?: 'waiting' | 'plain';
  /** Body spans the card edge to edge with the table inset (tables and charts that draw their own insets). */
  flush?: boolean;
  /** Pinned to the card's foot, so the cards of one row end on their footers together. */
  foot?: React.ReactNode;
  bodyClassName?: string;
  testId?: string;
}

/**
 * A home block: the panel card, its heading row, and the inset body. The card is `flex flex-col`, so a
 * stretched cell fills its row's height and `foot` pins to the bottom edge.
 */
export const DashboardSection: React.FC<DashboardSectionProps> = ({
  title,
  level = 2,
  subline,
  actions,
  tone = 'plain',
  flush = false,
  foot,
  bodyClassName,
  testId,
  className,
  children,
  ...rest
}) => (
  <Card
    data-testid={testId}
    className={cn('flex min-w-0 flex-col', tone === 'waiting' && 'bg-waiting-surface', className)}
    {...rest}
  >
    <CardHead level={level} actions={actions} subline={subline}>{title}</CardHead>
    {flush ? (
      <div className={cn('min-w-0 overflow-x-auto [--table-cell-inset:var(--panel-inset)]', bodyClassName)}>{children}</div>
    ) : (
      <div className={cn('flex min-w-0 flex-1 flex-col px-[var(--panel-inset)] pb-4 [&+*]:pt-0', bodyClassName)}>{children}</div>
    )}
    {foot != null && <div className={cn('mt-auto px-[var(--panel-inset)] pb-4 pt-2', !flush && 'pt-0')}>{foot}</div>}
  </Card>
);

export interface DashboardPageHeadProps {
  title: React.ReactNode;
  help?: string;
  /** The header's one action cluster (period picker, refresh). */
  action?: React.ReactNode;
  /** The one finding line (and hidden-figures line) directly under the title. */
  summary?: React.ReactNode;
  /** Holds the summary row's height while its reads land, so nothing below jumps. */
  pending?: boolean;
  className?: string;
}

/**
 * The dashboard's page head: title with its action cluster, then the one finding line. The row keeps its
 * height in every state (skeleton while it loads, one line and Retry when it fails).
 */
export const DashboardPageHead: React.FC<DashboardPageHeadProps> = ({ title, help, action, summary, pending = false, className }) => (
  <div className={cn('flex flex-col gap-2', className)}>
    <PageHeader title={title} help={help} action={action} />
    <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-6 gap-y-2">
      {pending ? (
        <div aria-hidden className="flex gap-2">
          <div className="skel h-7 w-52 rounded-full" />
          <div className="skel h-7 w-64 rounded-full max-[639px]:hidden" />
        </div>
      ) : null}
      {summary}
    </div>
  </div>
);

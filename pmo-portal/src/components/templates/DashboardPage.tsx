import React from 'react';
import { cn } from '@/src/components/shadcn/cn';

export interface DashboardPageProps {
  /** The title row: the screen passes its `PageHeader` (title, the help control, the period picker and refresh). */
  header: React.ReactNode;
  /** The line under the title: what needs a look, the hidden-figures line. */
  summary?: React.ReactNode;
  /** Names the figure strip for a screen reader. */
  figuresLabel: string;
  /**
   * The figure tiles (`KPITile`). A tile the role may not see is `null`, `false` or `undefined`: it takes no cell,
   * and the strip is sized to the tiles that show. With none, no strip is drawn.
   */
  tiles: React.ReactNode[];
  /** A figure band that owns its filters or custom layout. */
  figureBand?: React.ReactNode;
  /** The wide chart block, left of the aside from 1100px. */
  main?: React.ReactNode;
  /** The summary panel or short list, right of the main block from 1100px. */
  aside?: React.ReactNode;
  /** On a phone the aside (what needs you) goes above the figures. */
  asideFirst?: boolean;
  /** Full-width rows under the figures, in order. Use `DashboardPair` for two cards on one row. */
  children?: React.ReactNode;
  /** The figure strip's ref (lets a screen start its reads when the strip comes near). */
  tilesRef?: React.Ref<HTMLElement>;
  testId?: string;
}

/** One row of two equal cards from 900px; stacked below. */
export const DashboardPair: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div className={cn('grid min-w-0 items-stretch gap-[var(--space-panel-gap)] min-[900px]:grid-cols-2 min-[900px]:[&>*]:h-full', className)}>{children}</div>
);

/** Shared dimensions for the dashboard and finance overview tiles. */
export const DASHBOARD_TILE_ROW_CLASS = 'gap-0 overflow-hidden rounded-lg border border-border bg-card [&>*]:rounded-none [&>*]:border-0 [&>*]:border-r [&>*]:border-b [&>*]:border-border [&>[data-kpi-tile]]:min-h-[168px]';

/** Phone: two a line (an odd last tile takes the line). Wider: one line. Five tiles are three over two until 1280px. */
function stripClass(count: number): string {
  return cn(
    'grid min-w-0 grid-cols-2 max-[899px]:[&>*:last-child:nth-child(odd)]:col-span-2',
    DASHBOARD_TILE_ROW_CLASS,
    count >= 5
      ? 'min-[900px]:max-[1279px]:grid-cols-6 min-[900px]:max-[1279px]:[&>*]:col-span-2 min-[900px]:max-[1279px]:[&>*:nth-child(n+4)]:col-span-3 min-[1280px]:grid-flow-col min-[1280px]:auto-cols-fr'
      : 'min-[900px]:grid-flow-col min-[900px]:auto-cols-fr',
  );
}

/**
 * The dashboard page: a header, a strip of figure tiles, then one chart beside one summary panel, then full-width rows.
 * One 12-column grid with one gap. Below 1100px every block takes the full width, in reading order.
 * The screen passes the figures, the chart and the lists; it never sets a column or a breakpoint.
 */
export const DashboardPage: React.FC<DashboardPageProps> = ({
  header, summary, figuresLabel, tiles, figureBand, main, aside, asideFirst, children, tilesRef, testId,
}) => {
  const shown = React.Children.toArray(tiles);
  const rows = React.Children.toArray(children);
  return (
    <div className="space-y-[var(--space-panel-gap)]">
      <div>
        {header}
        {summary}
      </div>
      <div data-testid={testId} className="grid grid-cols-1 items-stretch gap-[var(--space-panel-gap)] min-[1100px]:grid-cols-12">
        {figureBand != null && <div className="min-w-0 min-[1100px]:col-span-12">{figureBand}</div>}
        {shown.length > 0 && (
          <section ref={tilesRef} aria-label={figuresLabel} data-tiles={shown.length} className={cn(stripClass(shown.length), 'min-[1100px]:col-span-12', asideFirst && aside != null && 'max-[1099px]:order-1')}>
            {shown}
          </section>
        )}
        {main != null && <div className={cn('min-w-0 min-[1100px]:[&>*]:h-full min-[1100px]:[&>*>[data-card-surface]]:h-full', aside != null ? 'min-[1100px]:col-span-8' : 'min-[1100px]:col-span-12', asideFirst && aside != null && 'max-[1099px]:order-2')}>{main}</div>}
        {aside != null && <div className={cn('min-w-0 min-[1100px]:[&>*]:h-full', main != null ? 'min-[1100px]:col-span-4' : 'min-[1100px]:col-span-12', asideFirst && 'max-[1099px]:order-first')}>{aside}</div>}
        {rows.map((row, index) => (
          <div key={React.isValidElement(row) && row.key != null ? row.key : index} className={cn('min-w-0 min-[1100px]:col-span-12', asideFirst && aside != null && 'max-[1099px]:order-3')}>{row}</div>
        ))}
      </div>
    </div>
  );
};

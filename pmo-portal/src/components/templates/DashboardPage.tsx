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
  /** A work-first phone layout may place a supplied figure band after its cards. */
  figureBandAfterOnPhone?: boolean;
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
  /** Extra classes for the wrapper of the child row with this key (for a phone order that differs from the source order). */
  rowClasses?: Record<string, string>;
  testId?: string;
}

/**
 * One row of two equal cards from 900px; stacked below. The cards stretch to the taller one by default.
 * `fit`: each card keeps its frame but ends at its own content height, so a short card never holds a blank band.
 */
export const DashboardPair: React.FC<{ children: React.ReactNode; className?: string; fit?: boolean }> = ({ children, className, fit = false }) => (
  <div className={cn('grid min-w-0 gap-[var(--space-panel-gap)] min-[900px]:grid-cols-2', fit ? 'items-start' : 'items-stretch min-[900px]:[&>*]:h-full', className)}>{children}</div>
);

/** Shared dimensions for the dashboard and finance overview tiles. */
export const DASHBOARD_TILE_ROW_CLASS = 'gap-4 [&>[data-kpi-tile]]:min-h-[112px] sm:[&>[data-kpi-tile]]:min-h-[136px]';

/** Tiles in a row share the full width equally, whatever their number. */
// eslint-disable-next-line react-refresh/only-export-components -- shared class helper beside its component; HMR-only lint concern
export function dashboardStripSizeClass(count: number): string {
  if (count <= 1) return 'w-full grid-cols-1';
  if (count === 2) return 'w-full grid-cols-1 sm:grid-cols-2';
  if (count === 3) return 'w-full grid-cols-1 min-[640px]:max-[899px]:grid-cols-2 min-[900px]:grid-cols-3';
  return count >= 5
    ? 'w-full grid-cols-1 min-[640px]:max-[899px]:grid-cols-2 min-[900px]:grid-flow-col min-[900px]:auto-cols-fr'
    : 'w-full grid-cols-1 min-[640px]:max-[899px]:grid-cols-2 min-[900px]:grid-cols-4';
}

/** Phone: one cell per line. Five tiles are three over two until 1280px. */
function stripClass(count: number): string {
  return cn(
    'grid min-w-0',
    DASHBOARD_TILE_ROW_CLASS,
    count >= 5
      ? 'w-full grid-cols-1 min-[640px]:max-[899px]:grid-cols-2 min-[640px]:max-[899px]:[&>*:last-child:nth-child(odd)]:col-span-2 min-[900px]:max-[1279px]:grid-cols-6 min-[900px]:max-[1279px]:[&>*]:col-span-2 min-[900px]:max-[1279px]:[&>*:nth-child(n+4)]:col-span-3 min-[1280px]:grid-flow-col min-[1280px]:auto-cols-fr'
      : dashboardStripSizeClass(count),
  );
}

/**
 * The dashboard page: a header, a strip of figure tiles, then one chart beside one summary panel, then full-width rows.
 * One 12-column grid with one gap. Below 1100px every block takes the full width, in reading order.
 * The screen passes the figures, the chart and the lists; it never sets a column or a breakpoint.
 */
export const DashboardPage: React.FC<DashboardPageProps> = ({
  header, summary, figuresLabel, tiles, figureBand, figureBandAfterOnPhone, main, aside, asideFirst, children, tilesRef, rowClasses, testId,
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
        {figureBand != null && figureBand !== false && <div className={cn('min-w-0 min-[1100px]:col-span-12', figureBandAfterOnPhone && 'max-sm:order-1')}>{figureBand}</div>}
        {shown.length > 0 && (
          <section ref={tilesRef} aria-label={figuresLabel} data-tiles={shown.length} className={cn(stripClass(shown.length), 'min-[1100px]:col-span-12', asideFirst && aside != null && 'max-[1099px]:order-1')}>
            {shown}
          </section>
        )}
        {main != null && <div className={cn('min-w-0 min-[1100px]:[&>*]:h-full min-[1100px]:[&>*>[data-card-surface]]:h-full', aside != null ? 'min-[1100px]:col-span-8' : 'min-[1100px]:col-span-12', asideFirst && aside != null && 'max-[1099px]:order-2')}>{main}</div>}
        {aside != null && <div className={cn('min-w-0 min-[1100px]:[&>*]:h-full', main != null ? 'min-[1100px]:col-span-4' : 'min-[1100px]:col-span-12', asideFirst && 'max-[1099px]:order-first')}>{aside}</div>}
        {rows.map((row, index) => (
          <div key={React.isValidElement(row) && row.key != null ? row.key : index} className={cn('min-w-0 min-[1100px]:col-span-12', asideFirst && aside != null && 'max-[1099px]:order-3', figureBandAfterOnPhone && 'max-sm:order-first', React.isValidElement(row) && row.key != null && rowClasses?.[String(row.key).replace(/^\.\$/, '')])}>{row}</div>
        ))}
      </div>
    </div>
  );
};

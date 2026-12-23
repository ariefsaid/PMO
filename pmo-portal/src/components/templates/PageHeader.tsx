import React from 'react';
import { HelpPopover } from '@/src/components/blocks/HelpPopover';
import { FigureHelpList } from '@/src/components/blocks/figures';
import { useFigureScope } from '@/src/components/blocks/figures';
import { cn } from '@/src/lib/ui/cn';
import { Badge } from '@/src/components/reui/badge';

export interface PageHeaderProps {
  /** The page title. */
  title: React.ReactNode;
  /** 1 for a route's own page (default), 2 for a page embedded inside another. */
  headingLevel?: 1 | 2;
  /** Quiet figure beside the title, e.g. a count chip. */
  count?: React.ReactNode;
  /** The ONE filled primary action of the page ("New project"), top right. */
  action?: React.ReactNode;
  /**
   * The ONE help control of the page: what a definition or caveat on this screen means. Opens from a
   * "?" beside the title. Per-tile and per-column "?" icons do not exist: inside a `FigureScope`, the
   * help text of the figure tiles is appended to this popover automatically.
   */
  help?: React.ReactNode;
  /** Names the help button ("About {{subject}}"); defaults to a string title. */
  helpSubject?: string;
  /**
   * @deprecated Removed: no sentence sits under a page title (screen rule "Words"). Kept as a typed no-op
   * because ~80 callers still pass one; `scripts/check-date-formatting.mjs` lists them and blocks new ones.
   */
  subtitle?: React.ReactNode;
  /** Supporting status shown beneath the page title. */
  subtitleLine?: React.ReactNode;
  /** Extra content right after the title and its count chip (a portal target, for a page whose list owns the count). */
  titleAddon?: React.ReactNode;
  /** The title band of a framed list card: padded to the frame, no margin below. */
  framed?: boolean;
  /** A long line under the title wraps inside the title column, so the action stays on the title row (from 640px up). */
  keepActionBeside?: boolean;
  /** On a phone the action stays at the right of the title instead of dropping under it; a long title wraps in its own column. */
  actionBesideOnPhone?: boolean;
  /** Render a list count below its heading. */
  countAsLine?: boolean;
  className?: string;
  'data-testid'?: string;
}

/**
 * The page title row: title, the one primary action, at most one help control. Nothing else:
 * no subtitle, no stats, no status (a record's status lives in `RecordHeader`).
 */
export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  headingLevel = 1,
  count,
  action,
  help,
  helpSubject,
  framed = false,
  countAsLine = false,
  keepActionBeside = false,
  actionBesideOnPhone = false,
  titleAddon,
  subtitleLine,
  className,
  'data-testid': dataTestId = 'page-header',
}) => {
  const hasFigureHelp = (useFigureScope()?.help.length ?? 0) > 0;
  const hasHelp = (help != null && help !== false) || hasFigureHelp;
  return (
  <div
    data-testid={dataTestId}
    className={cn('flex items-center justify-between gap-3', actionBesideOnPhone ? 'flex-nowrap' : 'flex-wrap', keepActionBeside && 'sm:items-start', framed ? 'px-3 py-2.5' : 'mb-4', className)}
  >
    <div className={cn('flex min-w-0 flex-col gap-1', keepActionBeside && 'sm:flex-1 sm:basis-0', actionBesideOnPhone && 'flex-1 basis-0')}>
    <div className={cn("flex min-w-0 gap-2", framed ? "items-start max-sm:items-center" : "items-center")}>
      <div className={cn((framed || countAsLine) && "flex flex-col gap-0.5")}>
      {headingLevel === 2 ? (
        <h2 className="text-section font-semibold">{title}</h2>
      ) : (
        <h1 className="text-page font-semibold">{title}</h1>
      )}
      {count != null && count !== false && ((framed || countAsLine) ? (
        <span data-testid="list-page-count" className="text-xs text-muted-foreground tabular-nums">{count}</span>
      ) : (
        <Badge data-testid="list-page-count" variant="secondary" radius="full" className="font-normal tabular-nums">{count}</Badge>
      ))}
      </div>
      {titleAddon}
      {hasHelp && (
        <HelpPopover subject={helpSubject ?? (typeof title === 'string' ? title : '')}>
          {help}
          <FigureHelpList />
        </HelpPopover>
      )}
    </div>
    {subtitleLine && <div className="flex flex-wrap items-center gap-x-2 text-label text-muted-foreground">{subtitleLine}</div>}
    </div>
    {actionBesideOnPhone && action ? <div className="shrink-0">{action}</div> : action}
  </div>
  );
};

PageHeader.displayName = 'PageHeader';

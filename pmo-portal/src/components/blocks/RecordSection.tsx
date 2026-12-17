import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { Card } from '@/src/components/shadcn/card';

/** A labelled inset for an editor or other group inside a record. */
export const InsetSection: React.FC<React.HTMLAttributes<HTMLElement> & { as?: 'section' | 'article' | 'div'; variant?: 'default' | 'panel' | 'record' | 'surface' | 'plain'; compact?: boolean; radius?: 'compact' | 'panel'; flush?: boolean; tinted?: boolean }> = ({ as: Element = 'section', variant = 'default', compact = false, radius = 'panel', flush = false, tinted = false, className, ...props }) => (
  <Element className={cn('border border-border', variant === 'plain' ? cn('rounded-card', !flush && 'p-4', tinted && 'bg-surface') : variant === 'surface' ? cn('bg-card', radius === 'compact' ? 'rounded-md' : 'rounded-lg', compact ? 'p-3' : 'p-4') : variant === 'record' ? 'rounded-md p-4' : variant === 'panel' ? 'space-y-3 rounded-md bg-card p-[var(--panel-inset)]' : 'space-y-3 rounded-lg p-4', className)} {...props} />
);

/**
 * RecordSection: the ONE section of a record page. A record page is a header panel plus these panels;
 * nothing sits bare on the page background.
 *
 *   ┌──────────────────────────────────────────┐
 *   │ Heading (on the panel inset)    [actions]│   ← 12–16px from the heading text; heading and actions share one baseline, wrapped actions sit 12px under it
 *   │ content on the same inset  — or, flush —  │
 *   ├──────────────────────────────────────────┤
 *   │ table cell text starts on the inset       │   ← `flush`: table touches the panel edges
 *   └──────────────────────────────────────────┘
 *
 * The section is a labelled region (named by its title). API (kept small on purpose):
 *   • `title`   the heading text (an h2; the accessible name stays the title alone).
 *   • `actions` optional controls on the heading's right (one per section; a record action never sits bare).
 *   • children  none = a heading-only panel (heading + its action, nothing under it).
 *   • `flush`   content spans edge to edge (a table whose first column text is on the inset).
 *               Default: content is padded to the same inset as the heading.
 * Panels stack with the section gap (32px) via `RecordStack`; the heading sits 16px above its content.
 */
export interface RecordSectionProps {
  title: React.ReactNode;
  /** A short count or status next to the title, outside its accessible name. */
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  flush?: boolean;
  /** One muted line under the heading (a unit or basis said once), outside the heading's accessible name. */
  subline?: React.ReactNode;
  /** Stable id for the heading, for callers whose anchors or tests address the region by it. */
  headingId?: string;
  /** Preserves a screen's existing header anchor when moving it into a section. */
  headingRowTestId?: string;
  /** Extra classes on the content wrapper (a panel that fills its grid row stretches its content). */
  bodyClassName?: string;
  children?: React.ReactNode;
  /** A footer that belongs to the content (a pager under a table). It sits inside the section's border, under the content. */
  footer?: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}

export const RecordSection: React.FC<RecordSectionProps> = ({ title, badge, actions, flush = false, subline, headingId: headingIdProp, headingRowTestId, bodyClassName, children, footer, className, 'data-testid': testId }) => {
  const autoId = React.useId();
  const headingId = headingIdProp ?? autoId;
  const hasBody = children != null && children !== false;
  return (
  <Card data-testid={testId} aria-labelledby={headingId} role="region" className={cn('gap-0 py-0 text-[length:inherit]', className)}>
    <div data-testid={headingRowTestId} className={cn('flex flex-wrap items-baseline justify-between gap-x-2 gap-y-2 px-[var(--space-content-inset)] pt-[var(--space-content-inset)]', hasBody ? 'pb-[var(--space-group)]' : 'pb-[var(--space-content-inset)]')}>
      {badge != null && badge !== false
        ? <div className="min-w-0 flex-[1_1_auto]">
            <div className="flex flex-wrap items-center gap-2"><h2 id={headingId} className="text-section font-semibold text-foreground">{title}</h2>{badge}</div>
            {subline != null && subline !== false && <p className="mt-0.5 text-sm font-normal text-muted-foreground">{subline}</p>}
          </div>
        : subline != null && subline !== false
        ? <div className="min-w-0 flex-[1_1_auto]">
            <h2 id={headingId} className="text-section font-semibold text-foreground">{title}</h2>
            <p className="mt-0.5 text-sm font-normal text-muted-foreground">{subline}</p>
          </div>
        : <h2 id={headingId} className="min-w-0 flex-[1_1_auto] text-section font-semibold text-foreground">{title}</h2>}
      {actions != null && actions !== false && <div data-testid="record-section-actions" className="flex flex-wrap items-baseline gap-2 sm:ml-auto sm:justify-end max-sm:has-[[data-actions-wide]]:w-full">{actions}</div>}
    </div>
    {hasBody && (
      <div data-flush={flush ? 'true' : undefined} className={cn(flush ? 'p-0 [--table-edge-inset:1rem] [&_li[data-record-row]:first-child]:pt-1' : 'px-[var(--space-content-inset)] pb-[var(--space-content-inset)]', bodyClassName)}>{children}</div>
    )}
    {footer != null && footer !== false && <div data-testid="record-section-footer">{footer}</div>}
  </Card>
  );
};

/** The vertical rhythm of record cards follows the shared responsive panel gap. */
export const RecordStack: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <div className={cn('flex flex-col gap-[var(--space-panel-gap)]', className)}>{children}</div>
);

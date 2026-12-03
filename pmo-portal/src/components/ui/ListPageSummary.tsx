import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from './cn';
import { StatTiles, type StatTile } from './StatTiles';
import { useIsDesktop } from './useIsDesktop';

export interface ListSummaryFigure {
  key: string;
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'warning' | 'destructive';
  active?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
  testId?: string;
}

export interface ListSummaryConfig {
  /** Compact exception figures; clicking a figure applies or toggles its filter. */
  exceptions?: ListSummaryFigure[];
  /** Position / KPI figures rendered alongside or below exceptions. */
  figures?: StatTile[];
  /** Collapse behind a tap on phone viewports per screen rules (default `true`). */
  collapsibleOnPhone?: boolean;
  summaryLabel?: string;
}

export const ListPageSummary: React.FC<{
  summary: ListSummaryConfig | React.ReactNode;
  embedded?: boolean;
}> = ({ summary, embedded = false }) => {
  const { t } = useTranslation('ui');
  const isDesktop = useIsDesktop();

  if (summary == null || summary === false) return null;

  if (React.isValidElement(summary) || typeof summary !== 'object' || !('exceptions' in summary || 'figures' in summary)) {
    return (
      <div data-testid="list-page-summary" className="mb-4">
        {summary as React.ReactNode}
      </div>
    );
  }

  const config = summary as ListSummaryConfig;
  const exceptions = config.exceptions ?? [];
  const figures = config.figures ?? [];
  if (exceptions.length === 0 && figures.length === 0) return null;

  const toneClass = (tone?: ListSummaryFigure['tone']) =>
    tone === 'destructive'
      ? 'text-destructive-text'
      : tone === 'warning'
        ? 'text-warning-foreground'
        : 'text-foreground';

  const body = (
    <div className="space-y-4">
      {exceptions.length > 0 && (
        <div className="flex flex-wrap gap-x-8 gap-y-1 rounded-md border border-border bg-card px-4 py-1.5">
          {exceptions.map((item) => (
            <div key={item.key} className="flex items-center gap-2 text-control">
              {item.onClick ? (
                <button
                  type="button"
                  data-testid={item.testId}
                  aria-pressed={item.active}
                  aria-label={item.ariaLabel}
                  onClick={item.onClick}
                  className={cn(
                    'min-h-11 rounded-sm text-left font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:underline sm:min-h-0',
                    toneClass(item.tone),
                  )}
                >
                  <span className="text-foreground font-normal">{item.label}</span>{' '}
                  <span className="tabular-nums font-semibold">{item.value}</span>
                </button>
              ) : (
                <>
                  <span>{item.label}</span>
                  <span className={cn('tabular-nums font-semibold', toneClass(item.tone))}>{item.value}</span>
                </>
              )}
            </div>
          ))}
        </div>
      )}
      {figures.length > 0 && <StatTiles tiles={figures} columns={figures.length} />}
    </div>
  );

  if (!isDesktop && config.collapsibleOnPhone !== false) {
    return (
      <details data-testid="list-page-summary" className={cn('mb-4 rounded-md border border-border bg-card', embedded && 'max-sm:mb-2')}>
        <summary className="cursor-pointer px-4 py-3 text-control font-medium">
          {config.summaryLabel ?? t('table.summary', 'Summary')}
        </summary>
        <div className="px-4 pb-4">{body}</div>
      </details>
    );
  }

  return (
    <div
      data-testid="list-page-summary"
      className={cn('mb-4', embedded && '[--space-content-inset:var(--panel-inset)]')}
    >
      {body}
    </div>
  );
};

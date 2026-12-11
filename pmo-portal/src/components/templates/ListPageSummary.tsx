import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/components/ui/cn';
import { StatTiles, type StatTile } from '@/src/components/ui/StatTiles';
import { useIsDesktop } from '@/src/components/ui/useIsDesktop';
import { FigureCard, type FigureCardProps } from '@/src/components/blocks/FigureCard';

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
  /** Figure cards with a coloured dot and a count chip, in one row above the list. A card with `onClick` filters the list. */
  cards?: FigureCardProps[];
  /** Tinted figure tiles (an icon, a figure on a highlight role, a bar). Like `cards`, they stand beside the list card, never inside it. */
  tiles?: StatTile[];
  /** Names the tiles' section for a screen reader. */
  tilesLabel?: string;
  tilesTestId?: string;
  /** Position / KPI figures rendered alongside or below exceptions. */
  figures?: StatTile[];
  /** Collapse behind a tap on phone viewports per screen rules (default `true`). */
  collapsibleOnPhone?: boolean;
  summaryLabel?: string;
  /** Draw the figures without the divider strip around them (used when the cards stand beside the list card). */
  bare?: boolean;
}

export const ListPageSummary: React.FC<{
  summary: ListSummaryConfig | React.ReactNode;
  embedded?: boolean;
}> = ({ summary, embedded = false }) => {
  const { t } = useTranslation('ui');
  const isDesktop = useIsDesktop();

  if (summary == null || summary === false) return null;

  if (React.isValidElement(summary) || typeof summary !== 'object' || !('exceptions' in summary || 'figures' in summary || 'cards' in summary || 'tiles' in summary)) {
    return (
      <div data-testid="list-page-summary" className="border-b px-3 py-2.5">
        {summary as React.ReactNode}
      </div>
    );
  }

  const config = summary as ListSummaryConfig;
  const exceptions = config.exceptions ?? [];
  const figures = config.figures ?? [];
  const cards = config.cards ?? [];
  if (exceptions.length === 0 && figures.length === 0 && cards.length === 0) return null;

  const toneClass = (tone?: ListSummaryFigure['tone']) =>
    tone === 'destructive'
      ? 'text-destructive-text'
      : tone === 'warning'
        ? 'text-warning-foreground'
        : 'text-foreground';

  const body = (
    <div className="space-y-4">
      {cards.length > 0 && (
        <div data-testid="list-page-figure-cards" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {cards.map((card, index) => <FigureCard key={card.testId ?? card.label ?? index} {...card} />)}
        </div>
      )}
      {exceptions.length > 0 && (
        <div className="flex flex-wrap gap-x-8 gap-y-1 px-0 py-0.5">
          {exceptions.map((item) => (
            <div key={item.key} className="flex items-center gap-2 text-sm">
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
      <details data-testid="list-page-summary" className={cn(!config.bare && 'border-b')}>
        <summary className={cn('cursor-pointer text-sm font-medium', config.bare ? 'py-1' : 'px-3 py-2.5')}>
          {config.summaryLabel ?? t('table.summary', 'Summary')}
        </summary>
        <div className={cn(!config.bare && 'px-3 pb-3', config.bare && 'pt-2')}>{body}</div>
      </details>
    );
  }

  return (
    <div
      data-testid="list-page-summary"
      className={cn(!config.bare && 'border-b px-3 py-2.5', embedded && '[--space-content-inset:var(--panel-inset)]')}
    >
      {body}
    </div>
  );
};

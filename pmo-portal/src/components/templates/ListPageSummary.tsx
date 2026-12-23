import React from 'react';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { cn } from '@/src/lib/ui/cn';
import { type StatTile } from '@/src/components/blocks/figures';
import type { IconName } from '@/src/components/blocks/Icon';
import type { Tone } from '@/src/components/blocks/tone';
import { ListFigureBand, type ListBandItem } from './ListFigureBand';
import { type FigureCardProps } from '@/src/components/blocks/FigureCard';

/** The failed-read state a figure can carry: label kept, no number, one Retry (E09-REQ-27). */
export interface ListSummaryError {
  error?: boolean;
  onRetry?: () => void;
  retrying?: boolean;
}

export interface ListSummaryFigure extends ListSummaryError {
  key: string;
  label: string;
  value: React.ReactNode;
  exactValue?: string;
  sub?: React.ReactNode;
  tone?: 'default' | 'warning' | 'destructive';
  active?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
  testId?: string;
  iconName?: IconName;
  iconTone?: Tone;
}

export interface ListSummaryConfig {
  /** A different query owns the visible numbers. Keep the filter buttons in place. */
  pending?: boolean;
  /** Compact exception figures; clicking a figure applies or toggles its filter. */
  exceptions?: ListSummaryFigure[];
  /** Figures in the list band. A card with `onClick` filters the list. */
  cards?: FigureCardProps[];
  /** Position figures shown in the list band. */
  tiles?: StatTile[];
  /** Names the tiles' section for a screen reader. */
  tilesLabel?: string;
  tilesTestId?: string;
  /** Position / KPI figures rendered alongside or below exceptions. */
  figures?: (StatTile & ListSummaryError)[];
  /** Retained for callers; the band wraps into two columns on narrow screens. */
  collapsibleOnPhone?: boolean;
  summaryLabel?: string;
  /** Supporting content joined directly under the band. */
  after?: React.ReactNode;
  /** Keep each figure's caption on the figure's own line (the work order strip). */
  oneLineCaptions?: boolean;
  /** Draw the figures without the divider strip around them (used when the cards stand beside the list card). */
  bare?: boolean;
}

export const ListPageSummary: React.FC<{
  summary: ListSummaryConfig | React.ReactNode;
  embedded?: boolean;
  flush?: boolean;
  /** On a phone, one line per figure (the strip that follows a phone list). */
  phoneRows?: boolean;
}> = ({ summary, embedded = false, flush = false, phoneRows = false }) => {
  if (summary == null || summary === false) return null;

  if (React.isValidElement(summary) || typeof summary !== 'object' || !('exceptions' in summary || 'figures' in summary || 'cards' in summary || 'tiles' in summary)) {
    return (
      <div data-testid="list-page-summary" className={cn('border-b empty:hidden', !flush && 'px-3 py-2.5')}>
        {summary as React.ReactNode}
      </div>
    );
  }

  const config = summary as ListSummaryConfig;
  const items: ListBandItem[] = [
    ...(config.cards ?? []).map((card, index) => ({ key: card.testId ?? index, label: card.label, value: card.value, sub: <>{card.count}{card.count && card.caption ? ' · ' : null}{card.caption}</>, onClick: card.onClick, active: card.active, ariaLabel: card.ariaLabel, testId: card.testId })),
    ...(config.exceptions ?? []).map((item) => ({ ...item, tone: item.tone === 'destructive' ? 'neg' as const : undefined, valueClassName: item.tone === 'warning' ? 'text-warning-foreground' : undefined })),
    ...(config.figures ?? []).map((item, index) => ({ ...item, key: `figure-${index}`, testId: item.testId ?? 'stat-tile' })),
    ...(config.tiles ?? []).map((item, index) => ({ ...item, key: `tile-${index}`, testId: item.testId ?? 'stat-tile' })),
  ];
  if (!items.length) return null;
  // Keep the filter buttons, icons and line height stable. Value-specific details
  // (including the exact amount for assistive technology) belong to the old query.
  const figures = config.pending ? items.map((item) => ({
    ...item,
    value: <span className="flex h-lh items-center"><Skeleton aria-hidden="true" className="h-4 w-12" /></span>,
    exactValue: undefined, ariaLabel: undefined, sub: undefined, bar: undefined,
    unavailableReason: undefined, unavailableShort: undefined, hiddenLink: undefined, help: undefined,
  })) : items;
  return <div data-testid="list-page-summary" className={cn(embedded && '[--space-content-inset:var(--panel-inset)]')}>
    <section data-testid={config.cards?.length ? 'list-page-figure-cards' : config.tiles?.length ? (config.tilesTestId ?? 'list-page-figure-tiles') : undefined} aria-label={config.tilesLabel}>
      <div data-testid={config.figures?.length || config.tiles?.length ? 'stat-tiles' : undefined}><ListFigureBand items={figures} phoneRows={phoneRows} oneLineCaptions={config.oneLineCaptions} /></div>
    </section>
    {config.after}
  </div>;
};

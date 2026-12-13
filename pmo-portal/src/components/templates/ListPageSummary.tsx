import React from 'react';
import { cn } from '@/src/lib/ui/cn';
import { type StatTile } from '@/src/components/blocks/figures';
import type { IconName } from '@/src/components/blocks/Icon';
import type { Tone } from '@/src/components/blocks/tone';
import { ListFigureBand, type ListBandItem } from './ListFigureBand';
import { type FigureCardProps } from '@/src/components/blocks/FigureCard';

export interface ListSummaryFigure {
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
  figures?: StatTile[];
  /** Retained for callers; the band wraps into two columns on narrow screens. */
  collapsibleOnPhone?: boolean;
  summaryLabel?: string;
  /** Supporting content joined directly under the band. */
  after?: React.ReactNode;
  /** Draw the figures without the divider strip around them (used when the cards stand beside the list card). */
  bare?: boolean;
}

export const ListPageSummary: React.FC<{
  summary: ListSummaryConfig | React.ReactNode;
  embedded?: boolean;
  flush?: boolean;
}> = ({ summary, embedded = false, flush = false }) => {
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
  return <div data-testid="list-page-summary" className={cn(embedded && '[--space-content-inset:var(--panel-inset)]')}>
    <section data-testid={config.cards?.length ? 'list-page-figure-cards' : config.tiles?.length ? (config.tilesTestId ?? 'list-page-figure-tiles') : undefined} aria-label={config.tilesLabel}>
      <div data-testid={config.figures?.length || config.tiles?.length ? 'stat-tiles' : undefined}><ListFigureBand items={items} /></div>
    </section>
    {config.after}
  </div>;
};

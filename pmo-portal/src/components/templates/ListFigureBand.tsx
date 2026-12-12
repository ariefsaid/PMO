import React from 'react';
import { cn } from '@/src/lib/ui/cn';
import { FigureContent } from '@/src/components/blocks/figures/FigureContent';
import { useFigureReport, type HiddenFigure } from '@/src/components/blocks/figures/useFigureScope';
import type { StatTile } from '@/src/components/blocks/figures/StatTiles';

export const LIST_BAND_CLASS = 'grid min-w-0 grid-cols-2 border-b sm:grid-flow-col sm:grid-cols-none sm:auto-cols-[minmax(0,1fr)]';
export const LIST_BAND_CELL_CLASS = 'relative flex min-h-[55px] min-w-0 flex-col justify-center gap-0.5 border-r bg-card px-3 py-1.5 text-left last:border-r-0';
export const LIST_BAND_VALUE_CLASS = 'whitespace-nowrap text-xl font-semibold tabular-nums';

/** The same joined frame for custom figure cells that need richer content. */
export function ListFigureBandFrame({ as: Element = 'div', className, children, ...props }: React.HTMLAttributes<HTMLElement> & { as?: 'div' | 'ol' }) {
  return <Element data-figure-band-frame tabIndex={0} className={cn(LIST_BAND_CLASS, className)} {...props}>{children}</Element>;
}

export interface ListBandItem extends StatTile {
  key: React.Key;
  onClick?: () => void;
  active?: boolean;
  ariaLabel?: string;
  valueClassName?: string;
  help?: string;
}

/** Equal list figures wrap on phones and share one row on wider screens. */
export function ListFigureBand({ items, className }: { items: ListBandItem[]; className?: string }) {
  const unknown = (item: ListBandItem) => item.unavailableReason != null || item.value == null;
  const inScope = useFigureReport(items.filter(unknown).map<HiddenFigure>((item) => ({
    label: typeof item.label === 'string' ? item.label : '', reason: item.unavailableReason ?? '',
    ...(item.hiddenLink ? { link: item.hiddenLink } : {}),
  })), items.filter((item) => item.help && !unknown(item)).map((item) => ({ label: typeof item.label === 'string' ? item.label : '', text: item.help! })));
  const visible = inScope ? items.filter((item) => !unknown(item)) : items;
  if (!visible.length) return null;
  return <ListFigureBandFrame data-testid="list-figure-band" className={className}>
    {visible.map((item) => {
      const content = <>
        <span className="text-label font-normal text-muted-foreground">{item.label}</span>
        <span tabIndex={item.onClick ? undefined : 0} className={cn('flex min-w-0 flex-wrap items-baseline gap-x-2 sm:flex-nowrap', item.onClick ? 'w-full' : 'overflow-x-auto')}>
          <span data-testid={item.valueTestId} className={cn(LIST_BAND_VALUE_CLASS, item.tone === 'neg' && 'text-destructive-text', item.tone === 'pos' && 'text-success-text', item.valueClassName)}><FigureContent value={item.value} exactValue={item.exactValue} unavailableReason={item.unavailableReason} unavailableShort={item.unavailableShort} /></span>
          {item.sub != null && <span className="min-w-0 break-words text-label text-muted-foreground">{item.sub}</span>}
          {item.bar?.line != null && <span className="min-w-0 break-words text-label text-muted-foreground">{item.bar.line}</span>}
        </span>
      </>;
      return item.onClick ? <button key={item.key} type="button" data-testid={item.testId} aria-label={item.ariaLabel} aria-pressed={item.active} onClick={item.onClick} className={cn(LIST_BAND_CELL_CLASS, 'overflow-x-auto hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted')}>{content}</button>
        : <div key={item.key} data-testid={item.testId} className={LIST_BAND_CELL_CLASS}>{content}</div>;
    })}
  </ListFigureBandFrame>;
}

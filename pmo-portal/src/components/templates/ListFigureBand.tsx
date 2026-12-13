import React from 'react';
import { cn } from '@/src/lib/ui/cn';
import { FigureContent } from '@/src/components/blocks/figures/FigureContent';
import { useFigureReport, type HiddenFigure } from '@/src/components/blocks/figures/useFigureScope';
import { Icon } from '@/src/components/blocks/Icon';
import { ICON_TONE } from '@/src/components/blocks/figures/iconTone';
import type { StatTile } from '@/src/components/blocks/figures/StatTiles';

export const LIST_BAND_CLASS = 'grid min-w-0 grid-cols-2 border-b sm:grid-flow-col sm:grid-cols-none sm:auto-cols-[minmax(0,1fr)]';
export const LIST_BAND_CELL_CLASS = 'relative flex min-h-[55px] min-w-0 flex-col justify-start gap-0.5 border-r bg-card px-3 py-1.5 text-left last:border-r-0';
export const LIST_BAND_VALUE_CLASS = 'whitespace-nowrap text-xl font-semibold tabular-nums';

/** The same joined frame for custom figure cells that need richer content. */
export function ListFigureBandFrame({ as: Element = 'div', framed = false, className, children, ...props }: React.HTMLAttributes<HTMLElement> & { as?: 'div' | 'ol'; framed?: boolean }) {
  return <Element data-figure-band-frame tabIndex={0} className={cn(LIST_BAND_CLASS, framed && 'rounded-md border border-border', className)} {...props}>{children}</Element>;
}

/** A clipped outer frame for a figure band with optional toolbar or other content. */
export function FigureBandPanel({ children }: { children: React.ReactNode }) {
  return <div className="overflow-hidden rounded-card border border-border bg-card">{children}</div>;
}

/** A shared responsive row for multiple figure groups. */
export function ListFigureBandComposition({ children }: { children: React.ReactNode }) {
  return <div data-testid="list-page-figure-cards" className="grid grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] [&>*]:border-b">{children}</div>;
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
export function ListFigureBand({ items, className, framed = false }: { items: ListBandItem[]; className?: string; framed?: boolean }) {
  const unknown = (item: ListBandItem) => item.unavailableReason != null || item.value == null;
  const inScope = useFigureReport(items.filter(unknown).map<HiddenFigure>((item) => ({
    label: typeof item.label === 'string' ? item.label : '', reason: item.unavailableReason ?? '',
    ...(item.hiddenLink ? { link: item.hiddenLink } : {}),
  })), items.filter((item) => item.help && !unknown(item)).map((item) => ({ label: typeof item.label === 'string' ? item.label : '', text: item.help! })));
  const visible = inScope ? items.filter((item) => !unknown(item)) : items;
  if (!visible.length) return null;
  // Cells never cut their text and never leave one cell alone on a row: the columns are chosen from the count.
  // Phone: always two columns, so the figures stay short and the first record stays on screen; an odd count lets
  // the last cell span both columns instead of standing alone. Wide: one row up to six cells, then even rows.
  const count = visible.length;
  const wideColumns = count <= 6 ? count : Math.ceil(count / 2);
  const phoneColumns = 2;
  const lastSpansPhone = count % 2 === 1;
  return <ListFigureBandFrame data-testid="list-figure-band" className={cn('border-b-0 grid-cols-[repeat(var(--band-phone),minmax(0,1fr))]! sm:grid-flow-row! sm:grid-cols-[repeat(var(--band-wide),minmax(0,1fr))]!', className)} style={{ '--band-phone': phoneColumns, '--band-wide': wideColumns } as React.CSSProperties} framed={framed}>
    {visible.map((item, index) => {
      const span = lastSpansPhone && index === count - 1 && 'max-sm:col-span-2';
      const content = <>
        {item.iconName && <span aria-hidden className={cn('absolute left-3 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-card [&_svg]:size-4', ICON_TONE[item.iconTone ?? 'info'])}><Icon name={item.iconName} /></span>}
        <span className="text-label font-normal text-muted-foreground">{item.label}</span>
        <span className="flex min-w-0 w-full flex-wrap items-baseline gap-x-2">
          <span data-testid={item.valueTestId} className={cn(LIST_BAND_VALUE_CLASS, item.tone === 'neg' && 'text-destructive-text', item.tone === 'pos' && 'text-success-text', item.valueClassName)}><FigureContent value={item.value} exactValue={item.exactValue} unavailableReason={item.unavailableReason} unavailableShort={item.unavailableShort} /></span>
          {item.sub != null && <span className="min-w-0 break-words text-label text-muted-foreground">{item.sub}</span>}
          {item.bar?.line != null && <span className="min-w-0 break-words text-label text-muted-foreground">{item.bar.line}</span>}
        </span>
      </>;
      return item.onClick ? <button key={item.key} type="button" data-testid={item.testId} aria-label={item.ariaLabel} aria-pressed={item.active} onClick={item.onClick} className={cn(LIST_BAND_CELL_CLASS, 'border-b', span, item.iconName && 'pl-12', 'hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted')}>{content}</button>
        : <div key={item.key} data-testid={item.testId} className={cn(LIST_BAND_CELL_CLASS, 'border-b', span, item.iconName && 'pl-12')}>{content}</div>;
    })}
  </ListFigureBandFrame>;
}

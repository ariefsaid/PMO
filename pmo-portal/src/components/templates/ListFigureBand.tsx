import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/lib/ui/cn';
import { FigureContent } from '@/src/components/blocks/figures/FigureContent';
import { useFigureReport, type HiddenFigure } from '@/src/components/blocks/figures/useFigureScope';
import { Icon } from '@/src/components/blocks/Icon';
import { Button } from '@/src/components/blocks/ActionButton';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { loadingCopy } from '@/src/lib/i18n/loading';
import { ICON_TONE } from '@/src/components/blocks/figures/iconTone';
import { phoneRowSpans } from '@/src/components/blocks/figures/wideFigure';
import type { StatTile } from '@/src/components/blocks/figures/StatTiles';
import { figureBandColumns } from './figureBandColumns';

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

/** The cells a grid draws: its element children, looking through wrappers that take no box of their own. */
function bandCells(element: Element): Element[] {
  return [...element.children].flatMap((child) => {
    const display = getComputedStyle(child).display;
    if (display === 'none') return [];
    return display === 'contents' ? bandCells(child) : [child];
  });
}

/**
 * A grid of figure cells whose columns follow the number of cells it holds, so a wide screen never leaves a cell alone on a
 * row beside an empty band. The count is read from the drawn cells, because the groups are separate parts that each add
 * their own. Phone and tablet: two columns, an odd last cell spans both.
 */
export function FigureBandGrid({ children, className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [layout, setLayout] = React.useState<{ columns: number; lastSpan: number; odd: boolean } | null>(null);
  React.useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    let last: Element | undefined;
    const measure = () => {
      const cells = bandCells(element);
      last?.removeAttribute('data-band-last');
      last = cells[cells.length - 1];
      last?.setAttribute('data-band-last', '');
      const next = { ...figureBandColumns(cells.length), odd: cells.length % 2 === 1 };
      setLayout((current) => (current && current.columns === next.columns && current.lastSpan === next.lastSpan && current.odd === next.odd ? current : next));
    };
    measure();
    if (typeof MutationObserver === 'undefined') return undefined;
    const observer = new MutationObserver(measure);
    observer.observe(element, { childList: true, subtree: true });
    return () => { observer.disconnect(); last?.removeAttribute('data-band-last'); };
  }, []);
  return (
    <div
      ref={ref}
      data-figure-band
      {...props}
      style={layout ? ({ '--band-cols': layout.columns, '--band-last': layout.lastSpan, '--band-last-phone': layout.odd ? 2 : 1 } as React.CSSProperties) : undefined}
      className={cn('grid min-w-0 grid-cols-2 sm:grid-flow-row! max-lg:[&>[data-band-last]]:col-span-(--band-last-phone)', layout ? 'lg:grid-cols-[repeat(var(--band-cols),minmax(0,1fr))]! lg:[&>[data-band-last]]:col-span-(--band-last)' : 'sm:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]!', className)}
    >{children}</div>
  );
}

/** A shared responsive row for multiple figure groups. */
export function ListFigureBandComposition({ children }: { children: React.ReactNode }) {
  return <FigureBandGrid data-testid="list-page-figure-cards" className="[&>*]:border-b">{children}</FigureBandGrid>;
}
export interface ListBandItem extends StatTile {
  key: React.Key;
  onClick?: () => void;
  active?: boolean;
  ariaLabel?: string;
  valueClassName?: string;
  help?: string;
  /** The figure's read failed: the cell keeps its label and offers Retry instead of a number or dash. */
  error?: boolean;
  onRetry?: () => void;
  retrying?: boolean;
}

/** The failed state of a figure cell (E09-REQ-27): label kept, no number, one outline Retry. */
function BandCellError({ item }: { item: ListBandItem }) {
  const { t, ready, i18n } = useTranslation(undefined, { useSuspense: false });
  const copy = loadingCopy(ready ? i18n.language : undefined);
  return (
    <span role="alert" className="flex min-w-0 w-full flex-wrap items-center gap-x-2 gap-y-1 text-control">
      <span className="flex items-center gap-2 text-foreground">
        <Icon name="alert" aria-hidden className="size-4 shrink-0 text-destructive" />
        {copy.valueFailed}
      </span>
      {item.onRetry && (
        <Button variant="outline" size="sm" aria-disabled={item.retrying || undefined} onClick={item.retrying ? undefined : item.onRetry}>
          <Icon name="refresh" aria-hidden className={cn('size-4', item.retrying && 'animate-spin')} />
          {ready ? t('ui.listState.retry', 'Retry') : 'Retry'}
        </Button>
      )}
    </span>
  );
}

/** A named filter cell also names the full amount behind its short figure. */
const cellName = ({ ariaLabel, exactValue, loading }: ListBandItem) =>
  ariaLabel && exactValue && !loading && !ariaLabel.includes(exactValue) ? `${ariaLabel} ${exactValue}` : ariaLabel;

/** Equal list figures wrap on phones and share one row on wider screens. */
export function ListFigureBand({ items, className, framed = false, phoneRows = false, oneLineCaptions = false }: { items: ListBandItem[]; className?: string; framed?: boolean; oneLineCaptions?: boolean; /** On a phone draw one line per figure: label left, value right. */ phoneRows?: boolean }) {
  // A failed cell is not an unknown figure: it stays visible with its Retry.
  const { t: tr } = useTranslation();
  const unknown = (item: ListBandItem) => !item.error && !item.loading && (item.unavailableReason != null || item.value == null);
  // An unknown figure marked keepWhenUnknown stays on its cell as "—" with "Unknown"; the page's one line still names it.
  const kept = (item: ListBandItem) => unknown(item) && item.keepWhenUnknown === true;
  const inScope = useFigureReport(items.filter((item) => unknown(item) && (!kept(item) || item.unavailableReason)).map<HiddenFigure>((item) => ({
    label: typeof item.label === 'string' ? item.label : '', reason: item.unavailableReason ?? '',
    ...(item.hiddenLink ? { link: item.hiddenLink } : {}),
    ...(kept(item) ? { unknown: true } : {}),
  })), items.filter((item) => item.help && !unknown(item)).map((item) => ({ label: typeof item.label === 'string' ? item.label : '', text: item.help! })));
  const visible = inScope ? items.filter((item) => !unknown(item) || kept(item)) : items;
  if (!visible.length) return null;
  // Cells never cut their text and never leave one cell alone on a row: the columns are chosen from the count.
  // Phone: two columns, so the first record stays on screen. A long amount takes its row, as on the other figure tiles, and
  // a cell left alone spans both columns. Wide: one row up to six cells, then even rows.
  const count = visible.length;
  const wideColumns = count <= 6 ? count : Math.ceil(count / 2);
  const phoneColumns = phoneRows ? 1 : 2;
  const phoneSpans = phoneRows ? [] : phoneRowSpans(visible);
  return <ListFigureBandFrame data-testid="list-figure-band" data-phone-rows={phoneRows || undefined} className={cn('border-b-0 grid-cols-[repeat(var(--band-phone),minmax(0,1fr))]! sm:grid-flow-row! sm:grid-cols-[repeat(var(--band-wide),minmax(0,1fr))]!', phoneRows && 'max-sm:grid-cols-1!', className)} style={{ '--band-phone': phoneColumns, '--band-wide': wideColumns } as React.CSSProperties} framed={framed}>
    {visible.map((item, index) => {
      const span = phoneSpans[index] && 'max-sm:col-span-2 max-sm:border-r-0';
      const rowCell = phoneRows && 'max-sm:min-h-11 max-sm:flex-row max-sm:items-center max-sm:justify-between max-sm:gap-3 max-sm:border-r-0 max-sm:py-2';
      const content = item.error ? <>
        {item.iconName && <span aria-hidden className={cn('absolute left-3 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-card [&_svg]:size-4', ICON_TONE[item.iconTone ?? 'info'])}><Icon name={item.iconName} /></span>}
        <span className="text-label font-normal text-muted-foreground">{item.label}</span>
        <BandCellError item={item} />
      </> : <>
        {item.iconName && <span aria-hidden className={cn('absolute left-3 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-card [&_svg]:size-4', ICON_TONE[item.iconTone ?? 'info'])}><Icon name={item.iconName} /></span>}
        {/* In a phone row the label gives way to the figure. */}
        <span className={cn('text-label font-normal text-muted-foreground', phoneRows && 'max-sm:min-w-0 max-sm:break-words')}>{item.label}</span>
        <span className={cn('flex min-w-0 w-full flex-wrap items-baseline gap-x-2', phoneRows && 'max-sm:w-auto max-sm:min-w-min max-sm:flex-wrap max-sm:justify-end max-sm:text-right')}>
          <span data-testid={item.valueTestId} className={cn(LIST_BAND_VALUE_CLASS, item.tone === 'neg' && 'text-destructive-text', item.tone === 'pos' && 'text-success-text', item.valueClassName)}>{item.loading ? <Skeleton data-testid="stat-skeleton" className="h-6 w-20" /> : kept(item) ? '—' : <FigureContent value={item.value} exactValue={item.exactValue} unavailableReason={item.unavailableReason} unavailableShort={item.unavailableShort} />}</span>
          {!item.loading && (kept(item) ? <span className="min-w-0 break-words text-label text-muted-foreground">{tr('status:figures.unknownCaption', 'Unknown')}</span> : item.sub != null && <span className={cn('min-w-0 text-label text-muted-foreground', oneLineCaptions ? 'whitespace-nowrap' : 'break-words')}>{item.sub}</span>)}
          {!item.loading && !kept(item) && item.bar?.line != null && <span className="min-w-0 break-words text-label text-muted-foreground">{item.bar.line}</span>}
        </span>
      </>;
      // A failed cell is never a filter button: its recovery is Retry, not a view.
      return item.onClick && !item.error ? <button key={item.key} type="button" data-testid={item.testId} aria-label={cellName(item)} aria-pressed={item.active} onClick={item.onClick} className={cn(LIST_BAND_CELL_CLASS, 'border-b', span, rowCell, item.iconName && 'pl-12', 'hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted')}>{content}</button>
        : <div key={item.key} data-testid={item.testId} className={cn(LIST_BAND_CELL_CLASS, 'border-b', span, rowCell, item.iconName && 'pl-12')}>{content}</div>;
    })}
  </ListFigureBandFrame>;
}

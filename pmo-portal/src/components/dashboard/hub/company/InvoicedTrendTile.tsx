import React from 'react';
import { useTranslation } from 'react-i18next';
import { Figure, FigureContent } from '@/src/components/blocks/figures';
import { chartTheme } from '@/src/components/blocks/figures';
import { cn } from '@/src/lib/ui/cn';
import { moneyFigure } from '@/src/lib/dashboardMoney';
import { formatUtcMonthYearFull } from '@/src/lib/format';
import { TREND_MONTHS, type InvoicedTrend } from '@/src/lib/dashboardTrend';
import { FIGURE_LINE_CLASS } from '@/src/components/blocks/figures';
import { Skeleton } from '@/src/components/shadcn/skeleton';

const W = 400;
const H = 88;
const PAD = 6;
const monthText = (iso: string) => formatUtcMonthYearFull(new Date(`${iso}T00:00:00Z`));

/** Named as one image; the text summary beside it carries the same facts (AC-DTR-003). Scaled from zero so a fall to nothing reads as one. */
const Line: React.FC<{ points: InvoicedTrend['points']; name: string; className?: string }> = ({ points, name, className }) => {
  const values = points.map((p) => p.amount);
  const lo = Math.min(0, ...values);
  const span = Math.max(0, ...values) - lo;
  const y = (v: number) => H - PAD - ((v - lo) * (H - 2 * PAD)) / span;
  const xy = values.map((v, i) => [PAD + (i * (W - 2 * PAD)) / (values.length - 1), y(v)]);
  const path = xy.map(([x, py]) => `${x},${py}`).join(' ');
  const [fx, fy] = xy[0];
  const [lx, ly] = xy[xy.length - 1];
  const primary = chartTheme.series.primary;
  return (
    <svg role="img" aria-label={name} focusable="false" viewBox={`0 0 ${W} ${H}`} className={className ?? 'h-auto w-full'} preserveAspectRatio={className ? 'none' : undefined}>
      <line x1={PAD} x2={W - PAD} y1={y(0)} y2={y(0)} stroke={chartTheme.grid} strokeWidth="1" />
      <polygon points={`${PAD},${y(0)} ${path} ${W - PAD},${y(0)}`} fill={primary} fillOpacity="0.1" />
      <polyline points={path} fill="none" stroke={primary} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={fx} cy={fy} r="3.5" fill={primary} />
      <circle cx={lx} cy={ly} r="3.5" fill={primary} />
    </svg>
  );
};

/**
 * #1597: the headline money figure with its trend. Every number is the management pack's own monthly
 * total (see selectInvoicedTrend); this tile only lays it out. Fewer than three months of history
 * keeps the figure and drops the line.
 */
export const InvoicedTrendTile: React.FC<{ trend: InvoicedTrend; /** Inside a card: no frame of its own. */ bare?: boolean; /** Small line only: the card above already shows the figure, so no second headline. */ compact?: boolean }> = ({ trend, bare = false, compact = false }) => {
  const { t } = useTranslation('dashboard');
  const reason = t('figures.moneyUnknownReason', 'The accounting source did not provide a comparable amount.');
  const money = (amount: number) => moneyFigure(amount, trend.currency, reason);
  const total = money(trend.total);
  const label = t('trend.label', 'Invoiced, last {{months}} completed months · excl. tax', { months: TREND_MONTHS });
  const { first, last } = { first: trend.points[0], last: trend.points[trend.points.length - 1] };
  const firstText = `${monthText(first.month)} · ${money(trend.first).value}`;
  const lastText = `${monthText(last.month)} · ${money(trend.last).value}`;

  if (compact) return (
    <section aria-label={label} data-testid="invoiced-trend" className="grid min-w-0 gap-1">
      <p data-testid="invoiced-trend-summary" className="text-control text-muted-foreground">{t('trend.compactLabel', 'Invoiced, last {{months}} months', { months: TREND_MONTHS })}</p>
      <Line points={trend.points} className="h-14 w-full" name={t('trend.chartName', 'Invoiced trend, {{first}} to {{last}}', { first: monthText(first.month), last: monthText(last.month), })} />
      <div aria-hidden="true" className="flex justify-between gap-3 text-control text-muted-foreground tabular"><span>{firstText}</span><span>{lastText}</span></div>
    </section>
  );
  return (
    <section aria-label={label} data-testid="invoiced-trend" className={cn('flex min-w-0 flex-wrap items-center justify-between gap-x-8 gap-y-4', !bare && 'rounded-card border border-border bg-card px-4 pb-3.5 pt-4')}>
      <div className="flex min-w-0 flex-col gap-2.5">
        <span className="text-control font-medium text-muted-foreground">{label}</span>
        <div className={FIGURE_LINE_CLASS}>
          <Figure><FigureContent value={total.value} exactValue={total.exactValue} unavailableReason={total.unavailableReason} /></Figure>
        </div>
        {trend.hasLine && (
          <p data-testid="invoiced-trend-summary" className="text-control text-muted-foreground">
            <span className="tabular">{t('trend.latest', 'Latest month, {{month}}: {{amount}}', { month: monthText(last.month), amount: money(trend.last).value })}</span>
            <span className="sr-only">{t('trend.since', 'from {{month}}: {{amount}}', { month: monthText(first.month), amount: money(trend.first).value })}</span>
          </p>
        )}
      </div>
      {trend.hasLine && (
        <div className="flex min-w-0 basis-72 flex-1 flex-col gap-1.5 sm:max-w-lg">
          <Line points={trend.points} name={t('trend.chartName', 'Invoiced trend, {{first}} to {{last}}', { first: monthText(first.month), last: monthText(last.month), })} />
          <div aria-hidden="true" className="flex justify-between gap-3 text-control text-muted-foreground tabular">
            <span>{firstText}</span>
            <span>{lastText}</span>
          </div>
        </div>
      )}
    </section>
  );
};

/**
 * The tile's loading state: the same frame and the same text and chart slots as the tile, so its height comes from
 * the tile's own classes and not from a typed number. A text slot is one line of the tile's text size.
 */
export const InvoicedTrendTileLoading: React.FC<{ bare?: boolean; compact?: boolean }> = ({ bare = false, compact = false }) => {
  const { t } = useTranslation();
  const line = (width: string) => <Skeleton className={cn('inline-block h-3 align-middle', width)} />;
  const label = <span className="sr-only">{t('ui.listState.loading', 'Loading…')}</span>;
  if (compact) return (
    <section aria-busy="true" data-testid="invoiced-trend-loading" data-compact="true" className="grid min-w-0 gap-1">
      {label}
      <p className="text-control">{line('w-40')}</p>
      <Skeleton className="h-14 w-full" />
      <div aria-hidden="true" className="flex justify-between gap-3 text-control"><span>{line('w-24')}</span><span>{line('w-24')}</span></div>
    </section>
  );
  return (
    <section aria-busy="true" data-testid="invoiced-trend-loading" className={cn('flex min-w-0 flex-wrap items-center justify-between gap-x-8 gap-y-4', !bare && 'rounded-card border border-border bg-card px-4 pb-3.5 pt-4')}>
      {label}
      <div className="flex min-w-0 flex-col gap-2.5">
        <span className="text-control">{line('w-56')}</span>
        <div className={FIGURE_LINE_CLASS}><Skeleton className="h-8 w-40" /></div>
        <p className="text-control">{line('w-48')}</p>
      </div>
      <div className="flex min-w-0 basis-72 flex-1 flex-col gap-1.5 sm:max-w-lg">
        <Skeleton className="aspect-[400/88] w-full" />
        <div aria-hidden="true" className="flex justify-between gap-3 text-control"><span>{line('w-24')}</span><span>{line('w-24')}</span></div>
      </div>
    </section>
  );
};

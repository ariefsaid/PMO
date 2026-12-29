import React from 'react';
import { Figure } from '@/src/components/blocks/figures';
import { useTranslation } from 'react-i18next';
import { chartTheme } from '@/src/components/blocks/figures';
import { formatCurrency, formatTileMoney } from '@/src/lib/format';
import { TextHelp } from '@/src/components/blocks/HelpPopover';
import { FigureContent } from '@/src/components/blocks/figures/FigureContent';
import { useOrgCurrencyState } from '@/src/hooks/useOrgCurrency';
import { cn } from '@/src/lib/ui/cn';
import type { AgeingBuckets, PayablesAgeingBuckets } from '@/src/lib/finance/financePosition';
import { SplitBar, type SplitBarPart } from './SplitBar';
import { FIGURE_LINE_CLASS } from '@/src/components/blocks/figures';
import { ListFigureBand } from '@/src/components/templates/ListFigureBand';

type AgeingKind = 'receivables' | 'payables';
type AgeingValues = Record<string, AgeingBuckets | PayablesAgeingBuckets>;
type BucketKey = keyof AgeingBuckets | keyof PayablesAgeingBuckets;

export interface AgeingStripProps {
  kind: AgeingKind;
  heading?: string;
  /** What the age counts, beside the heading (the basis of the buckets). */
  caption?: string;
  ariaLabel?: string;
  values: AgeingValues;
  /** L12: invoices whose balance is unknown, counted in their age bucket — never added as zero, never dropped. */
  unknownCounts?: Record<string, Partial<Record<BucketKey, number>>>;
  /** Known receivables with no derivable due date, counted separately from balances. */
  noDueDateCounts?: Record<string, number>;
  unknownTotal?: number;
  /** Use status-palette hues for payables age buckets on screens that pair this chart with status pills. */
  payablesStatusColors?: boolean;
  /** A host that frames the strip in its own panel owns the spacing below it: no bottom margin of the strip's own, and the legend's colour dots hang in the panel's inset so the labels start on it. */
  flush?: boolean;
  /** Compact legend for a list frame. */
  compact?: boolean;
  /** Show the age amounts as joined cells with the chart below. */
  band?: boolean;
  /** Show the age amounts as bordered cells (label above, amount below) with the chart under them: the Finance hub's look. A word in a label never breaks. */
  cells?: boolean;
}

const RECEIVABLE_BUCKETS = ['notDue', 'noDueDate', 'd1_30', 'd31_60', 'd61_90', 'over90'] as const;
const PAYABLE_BUCKETS = ['d0_30', 'd31_60', 'd61_90', 'over90'] as const;

const BUCKET_COLORS: Record<BucketKey, string> = {
  notDue: chartTheme.series.neutral,
  noDueDate: chartTheme.series.neutral,
  d0_30: chartTheme.series.neutral,
  d1_30: chartTheme.series.primary,
  d31_60: 'hsl(var(--primary-text) / 0.72)',
  d61_90: 'hsl(var(--primary-text) / 0.48)',
  over90: chartTheme.series.destructive,
};

const PAYABLE_STATUS_COLORS: Record<BucketKey, string> = {
  ...BUCKET_COLORS,
  d31_60: 'hsl(var(--warning) / 0.48)',
  d61_90: 'hsl(var(--warning) / 0.72)',
};

/**
 * An amount on an age card: the short form ("Rp 1,42 M") so a large figure never leaves its cell (#3849). The exact amount is the
 * accessible name, the hover title, and a popover that opens on a tap, a press or the keyboard. Only the display changes: `cents` is the
 * same sum the exact line below the cards uses.
 */
const CardAmount: React.FC<{ cents: number; currency: string }> = ({ cents, currency }) => {
  const exact = formatCurrency(cents / 100, currency);
  const short = formatTileMoney(cents / 100, currency) ?? exact;
  return <TextHelp content={exact}><span className="whitespace-nowrap"><FigureContent value={short} exactValue={exact} /></span></TextHelp>;
};

export const AgeingStrip: React.FC<AgeingStripProps> = ({ kind, heading, caption, ariaLabel, values, unknownCounts = {}, noDueDateCounts = {}, unknownTotal = 0, payablesStatusColors = false, flush = false, compact = false, band = false, cells = false }) => {
  const { t } = useTranslation();
  const { currency: orgCurrency, isResolved } = useOrgCurrencyState();
  const bucketKeys: readonly BucketKey[] = kind === 'receivables' ? RECEIVABLE_BUCKETS : PAYABLE_BUCKETS;
  const bucketColors = kind === 'payables' && payablesStatusColors ? PAYABLE_STATUS_COLORS : BUCKET_COLORS;
  const labels: Record<BucketKey, string> = {
    notDue: t('finance:area.notDue', 'Not yet due'),
    noDueDate: t('finance:area.noDueDate', 'No due date'),
    d0_30: t('finance:area.days0to30', '0–30 days'),
    d1_30: t('finance:area.days1to30', '1–30 days'),
    d31_60: t('finance:area.days31to60', '31–60 days'),
    d61_90: t('finance:area.days61to90', '61–90 days'),
    over90: t('finance:area.over90Days', 'Over 90 days'),
  };
  // The basis of each age ("tax included", "since the invoice was recorded") lives in the page's one help control.
  const title = heading ?? (kind === 'receivables'
    ? t('finance:area.receivablesAgeingTitle', 'Client balances by age')
    : t('finance:area.payablesAgeingBasis', 'Invoice age, by days'));
  const currencies = [...new Set([...Object.keys(values), ...Object.keys(unknownCounts), ...(kind === 'receivables' ? Object.keys(noDueDateCounts) : [])])].map((currency) => [currency, values[currency]] as const).sort(([left], [right]) => {
    if (isResolved && left === orgCurrency) return -1;
    if (isResolved && right === orgCurrency) return 1;
    return 0;
  });

  const amountFor = (buckets: AgeingBuckets | PayablesAgeingBuckets | undefined, key: BucketKey): number =>
    kind === 'receivables'
      ? (buckets as AgeingBuckets | undefined)?.[key as keyof AgeingBuckets] ?? 0
      : (buckets as PayablesAgeingBuckets | undefined)?.[key as keyof PayablesAgeingBuckets] ?? 0;

  return (
    <section aria-label={ariaLabel ?? title} className={cn('min-w-0', cells && '@container', !flush && 'mb-5')}>
      {/* The heading and the unknown count share one line, so the table below starts higher. */}
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-[14px] font-semibold">{title}</h2>
        {caption && <p className="text-control text-muted-foreground">{caption}</p>}
        {currencies.length > 0 && unknownTotal > 0 && <p className="text-control text-muted-foreground">{t('finance:area.ageingUnknownCount', { defaultValue: unknownTotal === 1 ? '{{count}} balance unknown' : '{{count}} balances unknown', count: unknownTotal })}</p>}
      </div>
      {currencies.length === 0 && <p className="text-sm text-muted-foreground">{unknownTotal > 0
        ? t('finance:area.ageingUnknown', { defaultValue: unknownTotal === 1 ? '{{count}} balance unknown' : '{{count}} balances unknown', count: unknownTotal })
        : t('finance:area.ageingEmpty', 'No balances to group by age')}</p>}
      {currencies.map(([currency, buckets]) => {
        const amounts = bucketKeys.map((key) => amountFor(buckets, key));
        const total = amounts.reduce((sum, amount) => sum + Math.max(amount, 0), 0);
        // The shared one-row split bar names the buckets it paints, in words, for a reader who cannot see
        // it; a bucket with no known amount paints nothing and is not named (the legend still lists it).
        const barParts: SplitBarPart[] = bucketKeys.map((key, index) => {
          const amountLabel = formatCurrency((amounts[index] ?? 0) / 100, currency);
          return {
            key,
            amount: amounts[index] ?? 0,
            color: bucketColors[key],
            label: labels[key],
            amountLabel,
            // The bucket and its amount stay reachable on hover, as the chart's tooltip was.
            title: `${labels[key]} · ${amountLabel}`,
            testId: `ageing-segment-${currency}-${key}`,
          };
        });
        return (
          <div key={currency} className="mb-4 min-w-0 last:mb-0">
            {/* One currency needs no name above its bar; the name is what tells a mixed chart's bars apart. */}
            {currencies.length > 1 && <div className="mb-1 text-control font-medium text-muted-foreground">{currency}</div>}
            {band && <div data-testid={`ageing-legend-${currency}`}><ListFigureBand className="mb-2 rounded-md border border-border" items={bucketKeys.map((key, index) => {
              const amount = amounts[index] ?? 0;
              const unknown = unknownCounts[currency]?.[key] ?? 0;
              const noDueDateCount = kind === 'receivables' && key === 'noDueDate' ? noDueDateCounts[currency] ?? 0 : 0;
              const unknownLabel = t('financeHub:hub.fix.ageing.unknownCount', { defaultValue: unknown === 1 ? '{{count}} balance unknown' : '{{count}} balances unknown', count: unknown });
              return {
                key,
                testId: `ageing-bucket-${currency}-${key}`,
                label: <span className="flex items-center gap-2"><span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: bucketColors[key] }} />{labels[key]}</span>,
                value: unknown > 0 && amount === 0 ? unknownLabel : <CardAmount cents={amount} currency={currency} />,
                sub: <>{unknown > 0 && amount !== 0 && t('financeHub:hub.fix.ageing.plusUnknown', { defaultValue: '+ {{label}}', label: unknownLabel })}{noDueDateCount > 0 && <> {t('finance:area.ageingNoDueDateCount', { count: noDueDateCount, defaultValue_one: '{{count}} invoice', defaultValue_other: '{{count}} invoices' })}</>}</>,
              };
            })} /></div>}
            {cells && <div data-testid={`ageing-legend-${currency}`} style={{ '--ageing-cols': bucketKeys.length } as React.CSSProperties}
              className="mb-2 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border @[720px]:grid-cols-[repeat(var(--ageing-cols),minmax(0,1fr))]">
              {bucketKeys.map((key, index) => {
                const amount = amounts[index] ?? 0;
                const unknown = unknownCounts[currency]?.[key] ?? 0;
                const noDueDateCount = kind === 'receivables' && key === 'noDueDate' ? noDueDateCounts[currency] ?? 0 : 0;
                const unknownLabel = t('financeHub:hub.fix.ageing.unknownCount', { defaultValue: unknown === 1 ? '{{count}} balance unknown' : '{{count}} balances unknown', count: unknown });
                return (
                  <div key={key} data-testid={`ageing-bucket-${currency}-${key}`} className="min-w-0 bg-card px-3 py-2">
                    <span className="block text-label text-muted-foreground [overflow-wrap:normal] [word-break:normal]">{labels[key]}</span>
                    {unknown > 0 && amount === 0
                      ? <span className="block text-control text-muted-foreground">{unknownLabel}</span>
                      : <Figure className={cn('block whitespace-nowrap font-semibold', amount === 0 ? 'text-muted-foreground' : 'text-foreground')}><CardAmount cents={amount} currency={currency} /></Figure>}
                    {unknown > 0 && amount !== 0 && <span className="block text-label text-muted-foreground">{t('financeHub:hub.fix.ageing.plusUnknown', { defaultValue: '+ {{label}}', label: unknownLabel })}</span>}
                    {noDueDateCount > 0 && <span className="block text-label text-muted-foreground">{t('finance:area.ageingNoDueDateCount', { count: noDueDateCount, defaultValue_one: '{{count}} invoice', defaultValue_other: '{{count}} invoices' })}</span>}
                  </div>
                );
              })}
            </div>}
            <SplitBar
              label={t('financeHub:hub.fix.ageingBarLabel', '{{currency}} balance distribution by age', { currency })}
              parts={barParts}
              className={band || cells ? 'h-3 rounded-md' : compact ? 'h-6 rounded-md' : 'h-9 rounded-md'}
              trackClassName={band || cells || compact ? 'absolute inset-0' : 'absolute inset-x-0 top-1/2 h-6 -translate-y-1/2'}
              scaleMax={total}
              testId={`ageing-bar-${currency}`}
            />
            {!band && !cells && <div data-testid={`ageing-legend-${currency}`} className={cn('mt-2', compact ? 'flex flex-wrap gap-x-6 gap-y-2' : 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,170px),1fr))] gap-x-3 gap-y-2', flush && !compact && '-ml-4')}>
              {bucketKeys.map((key, index) => {
                const amount = amounts[index] ?? 0;
                const unknown = unknownCounts[currency]?.[key] ?? 0;
                const noDueDateCount = kind === 'receivables' && key === 'noDueDate' ? noDueDateCounts[currency] ?? 0 : 0;
                const unknownLabel = t('financeHub:hub.fix.ageing.unknownCount', { defaultValue: unknown === 1 ? '{{count}} balance unknown' : '{{count}} balances unknown', count: unknown });
                return (
                  <div key={key} data-testid={`ageing-bucket-${currency}-${key}`} className={cn('min-w-0 items-baseline', compact ? 'flex flex-wrap gap-x-2' : 'grid grid-cols-[10px_minmax(0,1fr)_auto]', flush && !compact ? 'gap-x-1.5' : 'gap-x-2')}>
                    <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: bucketColors[key] }} />
                    <span className="min-w-0 break-words text-control text-muted-foreground">{labels[key]}</span>
                    {unknown > 0 && amount === 0
                      ? <span className="text-right text-control text-muted-foreground">{unknownLabel}</span>
                      : <Figure className={cn(FIGURE_LINE_CLASS, !compact && 'text-right', amount === 0 ? 'text-muted-foreground' : 'text-foreground')}>{formatCurrency(amount / 100, currency)}</Figure>}
                    {unknown > 0 && amount !== 0 && <span className="col-span-2 col-start-2 text-right text-control text-muted-foreground">{t('financeHub:hub.fix.ageing.plusUnknown', { defaultValue: '+ {{label}}', label: unknownLabel })}</span>}
                    {noDueDateCount > 0 && <span className="col-span-2 col-start-2 text-right text-control text-muted-foreground">{t('finance:area.ageingNoDueDateCount', { count: noDueDateCount, defaultValue_one: '{{count}} invoice', defaultValue_other: '{{count}} invoices' })}</span>}
                  </div>
                );
              })}
            </div>}
          </div>
        );
      })}
    </section>
  );
};

import React, { useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card, CardHead, CardPad } from '@/src/components/ui/Card';
import { ListState } from '@/src/components/ui/ListState';
import { useProjectStatusLabel } from '@/src/hooks/useProjectStatusLabel';
import { lostReasonLabel } from '@/src/lib/lostReasons';
import { useFigureReport } from '@/src/components/ui/useFigureScope';
import { PROCUREMENT_STAGES, type ProcurementStage } from '@/src/lib/procurement/stage';
import { formatMonthShort, formatTileMoney } from '@/src/lib/format';
import { tileMoneyLines } from '@/src/components/dashboard/restructure/currencyOrder';
import type { PipelineProject, PipelineStage } from '@/src/lib/db/dashboard';
import type { AgeingBuckets } from '@/src/lib/finance/financePosition';
import { BarList, ChartCard, MonthColumns, type BarRow, type ChartTone } from '@/src/components/dashboard/charts';
import { WinRateCard } from '@/src/components/dashboard/WinRateCard';
import { useLossBreakdown, type WinRateRange } from '@/src/hooks/useDashboard';
import { openPipelineStages, stageCurrencyState } from './pipelineStages';

import { CardLink } from '@/src/components/ui/CardLink';
import { Columns, Stack } from '@/src/components/ui/Layout';
export { CardLink };

const money = (amount: number, currency: string) => formatTileMoney(amount, currency) ?? '';
const cnJoin = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(' ');


/** The weighted pipeline: total, the open stages as descending bars on one scale, what was won, and the win rates. */
export const SalesOverviewCard: React.FC<{
  weighted: { value: React.ReactNode; exact?: string } | null;
  forecastMargin: number | null | undefined;
  stages: PipelineStage[];
  projects?: PipelineProject[];
  pending: boolean;
  error: boolean;
  retry: () => void;
  currency: string;
  period: string;
  won?: { count: number; amounts: Array<{ currency: string; amount: number }>; href?: string };
  range: WinRateRange;
  className?: string;
  /** Pipeline and win rate side by side (a two-thirds-wide card). */
  wide?: boolean;
  /** Drawn under the win rate (e.g. win and loss by client). */
  aside?: React.ReactNode;
  /** False until the card may read its win rate (#3180). */
  readsEnabled?: boolean;
}> = ({ weighted, forecastMargin, stages, projects, pending, error, retry, currency, period, won, range, className, wide = false, aside, readsEnabled = true }) => {
  const { t } = useTranslation('dashboard');
  const navigate = useNavigate();
  const statusLabel = useProjectStatusLabel();
  const open = openPipelineStages(stages);
  const state = stageCurrencyState(stages, projects);
  const max = Math.max(1, ...open.map((stage) => stage.weighted_value));
  const wonValue = won ? tileMoneyLines(won.amounts, currency, formatTileMoney) : [];
  return (
    <Card data-testid="sales-overview" className={cnJoin('flex flex-col', className)}>
      <CardHead level={2} actions={<CardLink to="/sales">{t('dashboard:hub.company.openSales', 'Open sales')}</CardLink>}>{t('home.sales', 'Sales')}</CardHead>
      <CardPad className="flex-1">
       <Columns two={wide}>
        <Stack gap="group" className={wide ? undefined : 'contents'}>
        {/* The two sales figures as one pair: labels on one line, values on one baseline, the same size. */}
        <div className="grid grid-cols-2 items-start gap-x-[var(--space-panel-gap)]">
          {pending && [0, 1].map((key) => <div key={key} aria-hidden className="grid gap-1.5 py-0.5"><div className="skel h-4 w-2/5" /><div className="skel h-8 w-3/5" /></div>)}
          {weighted && (
            <div className="min-w-0">
              <div className="text-control text-muted-foreground">{t('home.pipelineWeighted', 'Weighted pipeline')}</div>
              <div className="text-metric font-semibold leading-tight tracking-[-0.02em] tabular" title={weighted.exact}>{weighted.value}</div>
              {forecastMargin != null && <div className="text-control text-muted-foreground">{t('dashboard:hub.company.forecastMargin', 'Forecast margin')}: {(forecastMargin * 100).toFixed(1)}%</div>}
            </div>
          )}
          {won && (
            <button type="button" onClick={() => navigate(won.href ?? '/projects?filter=won')} className="col-start-2 min-h-11 min-w-0 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <span className="block text-control text-muted-foreground">{t('home.wonThisYear', 'Won')}{period ? ` · ${period}` : ''} · {won.count}</span>
              <span className="block text-metric font-semibold leading-tight tracking-[-0.02em] tabular">{wonValue.map((line) => <span key={line} data-currency-line className="block">{line}</span>)}</span>
            </button>
          )}
        </div>
        {pending ? <ListState variant="loading" shape="bars" rows={4} />
          : error ? <ListState variant="error" title={t('dashboard:hub.company.pipelineError', "Couldn't load pipeline stages")} onRetry={retry} quiet />
            : open.length === 0 ? <ListState variant="empty" icon="pipe" title={t('hub.company.noPipeline', 'No open pipeline stages')} />
              : (
                // AC-1117: each stage bar is a link to the pipeline filtered to that stage (one scale, weighted value).
                <ul aria-label={t('home.pipelineChart', 'Weighted pipeline by stage')} className="flex flex-col gap-1">
                  {open.map((stage) => {
                    const name = `${statusLabel(stage.status as string)} · ${stage.count}`;
                    const currencies = state.forStage(stage);
                    const value = state.complete && (currencies.size === 1 || stage.count === 0) ? money(stage.weighted_value, [...currencies][0] ?? currency) : null;
                    return (
                      <li key={String(stage.status)}>
                        <Link to={`/sales?status=${encodeURIComponent(stage.status as string)}`} aria-label={value ? `${name}: ${value}` : name}
                          className="grid min-h-11 grid-cols-[minmax(7rem,12.5rem)_minmax(0,1fr)] items-center gap-x-3 text-control text-foreground hover:bg-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                          <span className="min-w-0 break-words py-1 leading-tight">{name}</span>
                          <span className="flex min-w-0 items-center gap-2">
                            {state.complete && state.currencies.size === 1 && <span aria-hidden className="h-[18px] min-w-0.5 rounded-r bg-primary" style={{ width: `${Math.max(1, (stage.weighted_value / max) * 75)}%` }} />}
                            <span className="shrink-0 font-semibold tabular">{value}</span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
        </Stack>
        <Stack gap="group" className={wide ? undefined : 'contents'}>
          <WinRateCard currency={currency} range={range} hidePeriodControl embedded helpInPage enabled={readsEnabled} />
          {aside}
        </Stack>
       </Columns>
      </CardPad>
    </Card>
  );
};

/** Invoiced and collected by month. The caller supplies the last completed-month window; sparse windows stay figures. */
export const InvoicedCollectedCard: React.FC<{
  months: Array<{ month: string; amount: number }> | undefined;
  /** Completed-month window used when collections are known but monthly invoicing is not. */
  periodMonths?: string[];
  collectedByMonth: Map<string, number> | undefined;
  collectedUnsynced: boolean;
  pending: boolean;
  error: boolean;
  retry: () => void;
  currency: string;
  className?: string;
  /** Inside the Finances card: no frame, no link of its own, a value axis with faint lines. */
  embedded?: boolean;
  chartHeight?: number;
  /** Grow to the row's height beside a taller neighbour (`chartHeight` is then the least height). */
  fill?: boolean;
}> = ({ months, periodMonths = [], collectedByMonth, collectedUnsynced, pending, error, retry, currency, className, embedded = false, chartHeight, fill = false }) => {
  const { t } = useTranslation('dashboard');
  const withCollected = Boolean(collectedByMonth && !collectedUnsynced);
  const hasInvoices = months !== undefined;
  const collectionsPrimary = !hasInvoices && withCollected;
  // The title names what the chart draws; before its reads land (or when they fail) it keeps the usual title.
  const title = withCollected || pending || error ? t('home.invoicedVsCollected', 'Invoiced and collected · last 12 completed months') : t('home.invoicedByMonth', 'Invoiced · last 12 completed months');
  const invoicedName = t('home.chartInvoiced', 'Invoiced, excl. tax');
  const collectedName = t('home.chartCollected', 'Collected');
  const sourceMonths = months ?? (withCollected ? periodMonths.map((month) => ({ month, amount: 0 })) : []);
  const points = sourceMonths.map((point) => {
    const monthKey = point.month.slice(0, 7);
    const collected = withCollected ? collectedByMonth!.get(monthKey) ?? 0 : undefined;
    const invoiced = hasInvoices ? point.amount : undefined;
    const primary = collectionsPrimary ? collected : invoiced;
    return {
      key: monthKey,
      tick: formatMonthShort(new Date(Number(point.month.slice(0, 4)), Number(point.month.slice(5, 7)) - 1, 1)),
      a: primary ?? 0,
      labelA: primary === undefined ? undefined : money(primary, currency),
      ...(hasInvoices && withCollected && !collectionsPrimary ? { b: collected ?? 0, labelB: money(collected ?? 0, currency) } : {}),
    };
  });
  const activeMonths = points.filter((point) => point.a !== 0 || (point.b !== undefined && point.b !== 0)).length;
  const collectionGap = !withCollected
    ? t('home.collectedTrendGap', 'Collected is incomplete; invoiced amounts are shown.')
    : null;
  const invoiceGap = !hasInvoices && withCollected
    ? t('home.invoicedTrendGap', 'Invoiced is incomplete; collected amounts are shown.')
    : null;
  const gap = [invoiceGap, collectionGap].filter(Boolean).join(' ');
  return (
    <ChartCard title={title} embedded={embedded} className={className} actions={embedded ? undefined : <CardLink to="/finance/receivables">{t('dashboard:hub.company.openInvoices', 'Open invoices')}</CardLink>}
      known={activeMonths >= 3} hiddenReason={t('home.reasonTrend', 'fewer than three months have invoiced or collected amounts')}
      pending={pending} error={error ? { title: t('trend.error', "Couldn't load the invoiced trend"), retry } : undefined} pendingHeight={(chartHeight ?? 160) + 28} testId="chart-invoiced-collected">
      <MonthColumns points={points} ariaLabel={collectionsPrimary ? `${title} · ${collectedName}` : title} seriesNames={collectionsPrimary ? [collectedName] : [invoicedName, collectedName]} tickInterval={points.length > 8 ? 1 : 0} height={chartHeight} fill={fill}
        valueAxis={embedded ? (value) => (value === 0 ? '0' : money(value, currency)) : undefined} />
      {gap && <p data-testid="invoiced-collected-gap" className="mt-2 text-control text-muted-foreground">{gap}</p>}
    </ChartCard>
  );
};

/** One hue in steps, in stage order: the parts of one whole, never a rainbow. */
const STAGE_STEPS = ['hsl(var(--primary))', 'hsl(var(--primary) / 0.7)', 'hsl(var(--primary) / 0.45)', 'hsl(var(--primary) / 0.28)'];

/**
 * Purchasing cases by stage: the four stages in order, each named with its count on one line, each a link to the
 * procurement list at that stage. A compact block that sits under Finances in the company home's right column.
 */
export const PurchasingCard: React.FC<{ counts: Array<{ status: ProcurementStage; count: number }>; stageName: (stage: ProcurementStage) => string; pending: boolean; error: boolean; retry: () => void; className?: string }> = ({ counts, stageName, pending, error, retry, className }) => {
  const { t } = useTranslation('dashboard');
  const title = t('dashboard:hub.company.purchasingByStage', 'Purchasing by stage');
  const empty = counts.every((row) => row.count === 0);
  const countOf = (stage: ProcurementStage) => counts.find((row) => row.status === stage)?.count ?? 0;
  const total = counts.reduce((sum, row) => sum + row.count, 0);
  return (
    <ChartCard title={title} actions={<CardLink to="/procurement">{t('dashboard:hub.company.openProcurements', 'Open procurements')}</CardLink>} pending={pending}
      error={error ? { title: t('dashboard:hub.company.purchasesError', "Couldn't load purchasing stages"), retry } : undefined} skeleton={{ shape: 'bars', rows: 1 }} testId="chart-purchasing" className={className}>
      {empty
        ? <p className="text-control text-muted-foreground">{t('dashboard:hub.company.noPurchases', 'No procurements to show')}</p>
        : (
          // Four stage figures on one line (two over two on a narrow card), then the stages' shares as one thin bar
          // with the open total under it: the card is as tall as its facts, and a stretched card's slack sits above the bar.
          // Four across when the card has room for the longest stage name, else two by two (never a word cut in half).
          <div className="@container flex flex-1 flex-col gap-3">
            <ol aria-label={`${title}. ${PROCUREMENT_STAGES.map((stage) => `${stageName(stage)} ${countOf(stage)}`).join(', ')}`} className="grid list-none grid-cols-2 gap-x-3 gap-y-2 p-0 @md:grid-cols-4">
              {PROCUREMENT_STAGES.map((stage) => (
                <li key={stage} className="min-w-0">
                  <Link to={`/procurement?stage=${stage.toLowerCase()}`} aria-label={`${stageName(stage)}: ${countOf(stage)}`}
                    className="-mx-1.5 flex min-h-11 flex-col justify-center rounded-md px-1.5 text-foreground hover:bg-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                    <span className="text-page font-semibold leading-tight tabular">{countOf(stage)}</span>
                    <span className="min-w-0 break-words text-control text-muted-foreground">{stageName(stage)}</span>
                  </Link>
                </li>
              ))}
            </ol>
            <div aria-hidden className="mt-auto flex h-1.5 gap-0.5 overflow-hidden rounded-full">
              {PROCUREMENT_STAGES.filter((stage) => countOf(stage) > 0).map((stage, index) => (
                <span key={stage} className="h-full rounded-full" style={{ flexGrow: countOf(stage), background: STAGE_STEPS[index] }} />
              ))}
            </div>
            <p className="text-control text-muted-foreground">{t('dashboard:hub.company.procurementsOpen', { count: total, defaultValue_one: '{{count}} procurement open', defaultValue_other: '{{count}} procurements open' })}</p>
          </div>
        )}
    </ChartCard>
  );
};

/**
 * Why deals were lost: bars for the reasons that were recorded. With none recorded the chart is left out (and counted in
 * the page's hidden line); win and loss by client stay as rows under their own heading.
 */
export const LossReasonsCard: React.FC<{ range: WinRateRange; className?: string; /** A titled section inside another card. */ embedded?: boolean; refreshToken?: number; /** False until the card is near the screen (#3180). */ enabled?: boolean }> = ({ range, className, embedded = false, refreshToken = 0, enabled = true }) => {
  const { t } = useTranslation('dashboard');
  const { t: tl } = useTranslation('lostReason');
  const { data, isPending, isError, refetch } = useLossBreakdown(range, enabled);
  const lastRefreshToken = useRef(refreshToken);
  useEffect(() => {
    if (lastRefreshToken.current !== refreshToken) {
      lastRefreshToken.current = refreshToken;
      void refetch();
    }
  }, [refreshToken, refetch]);
  const reasons = (data?.by_reason ?? []).filter((row) => row.reason !== null).map((row) => ({ ...row, total: row.losses_count + row.declined_count })).filter((row) => row.total > 0);
  const clients = data?.by_client ?? [];
  const title = t('home.whyLost', 'Why deals were lost');
  const noneRecorded = Boolean(data) && (data?.by_reason.length ?? 0) > 0 && reasons.length === 0;
  useFigureReport(noneRecorded ? [{ label: title, reason: t('home.reasonLossReasons', 'no loss reason is recorded') }] : []);
  const clientRows = clients.length > 0 && (
    <section aria-label={tl('breakdown.clientsTitle', 'Win and loss by client')} className={reasons.length > 0 ? 'mt-4' : undefined}>
      {reasons.length > 0 && <h4 className="mb-1.5 text-control font-semibold">{tl('breakdown.clientsTitle', 'Win and loss by client')}</h4>}
      <ul className="grid gap-1 text-control">
        {clients.map((c) => (
          <li key={c.client_id ?? 'unknown'} className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 break-words">{c.client_name ?? tl('breakdown.unknownClient', 'Unknown client')}</span>
            <span className="shrink-0 tabular text-muted-foreground">{tl('breakdown.wonLost', '{{won}} won, {{lost}} lost', { won: c.wins_count, lost: c.losses_count })}</span>
          </li>
        ))}
      </ul>
    </section>
  );
  const nothing = reasons.length === 0 && clients.length === 0;
  if (!isPending && !isError && noneRecorded && !clientRows) return null;
  // One heading in every state (loading, failed, reasons, clients only): the block never changes its name as data lands.
  const heading = t('home.winsAndLosses', 'Wins and losses');
  const body = (
    <>
        {isPending ? <ListState variant="loading" shape="bars" rows={3} />
          : isError ? <ListState variant="error" title={tl('breakdown.errorTitle', "Couldn't load the loss breakdown")} onRetry={() => void refetch()} quiet />
          : (
            <>
              {reasons.length > 0 && <h4 className="mb-1.5 text-control font-semibold">{title}</h4>}
              {reasons.length > 0 && <BarList ariaLabel={title} rows={reasons.map((row) => ({ id: row.reason as string, name: lostReasonLabel((key, d) => String(tl(key, d)), row.reason), value: row.total, label: String(row.total), tone: 'accent' as const }))} />}
              {nothing && <p className="text-control text-muted-foreground">{tl('breakdown.none', 'No lost deals in this period.')}</p>}
              {reasons.length > 0 ? clientRows : <div>{clientRows}</div>}
            </>
          )}
    </>
  );
  if (embedded) {
    return (
      <section data-testid="chart-loss-reasons" aria-label={heading} className={cnJoin('border-t border-border pt-4', className)}>
        <h3 className="mb-2 text-control font-semibold">{heading}</h3>
        {body}
      </section>
    );
  }
  return (
    <Card data-testid="chart-loss-reasons" className={className}>
      <CardHead level={2} actions={<CardLink to="/sales">{t('dashboard:hub.company.openSales', 'Open sales')}</CardLink>}>{heading}</CardHead>
      <div className="px-[var(--panel-inset)] pb-4">{body}</div>
    </Card>
  );
};

const AGE_TONE: Record<keyof AgeingBuckets, ChartTone> = { notDue: 'accent', noDueDate: 'neutral', d1_30: 'accent', d31_60: 'accent', d61_90: 'bad', over90: 'bad' };
const AGE_KEYS = ['notDue', 'noDueDate', 'd1_30', 'd31_60', 'd61_90', 'over90'] as const;

/** What clients owe, by how long it has been due (known balances only, in the organisation currency). */
export const ReceivablesAgeCard: React.FC<{ ageing: Record<string, AgeingBuckets>; unknownCount: number; noDueDateCount?: number; currency: string; pending: boolean; error: boolean; retry: () => void; className?: string; embedded?: boolean; rowPitch?: number }> = ({ ageing, unknownCount, noDueDateCount = 0, currency, pending, error, retry, className, embedded = false, rowPitch }) => {
  const { t } = useTranslation();
  const buckets = ageing[currency];
  const labels: Record<keyof AgeingBuckets, string> = {
    notDue: t('finance:area.notDue', 'Not yet due'),
    noDueDate: t('finance:area.noDueDate', 'No due date'),
    d1_30: t('finance:area.days1to30', '1–30 days'),
    d31_60: t('finance:area.days31to60', '31–60 days'),
    d61_90: t('finance:area.days61to90', '61–90 days'),
    over90: t('finance:area.over90Days', 'Over 90 days'),
  };
  const rows: BarRow[] = buckets ? AGE_KEYS.map((key) => ({ id: key, name: labels[key], value: buckets[key] / 100, label: money(buckets[key] / 100, currency), tone: AGE_TONE[key] })) : [];
  const title = t('dashboard:home.receivablesByAge', 'Owed by clients, by age');
  // A known zero is said, never hidden: with nothing owed at all the block keeps its heading and one sentence.
  const owing = rows.some((row) => (row.value ?? 0) > 0);
  const nothingOwed = !owing && noDueDateCount === 0 && unknownCount === 0;
  return (
    <ChartCard title={title} embedded={embedded} actions={embedded ? undefined : <CardLink to="/finance/receivables">{t('dashboard:hub.company.openInvoices', 'Open invoices')}</CardLink>}
      known={nothingOwed || (Boolean(buckets) && (noDueDateCount > 0 || owing))} hiddenReason={t('dashboard:home.reasonAgeing', 'no client balance is known')}
      pending={pending} error={error ? { title: t('dashboard:home.overdueError', "Couldn't load overdue invoices"), retry } : undefined} skeleton={{ shape: 'bars', rows: 6 }} testId="chart-receivables-age" className={className}>
      {nothingOwed
        ? <p className="text-control text-muted-foreground">{t('dashboard:home.nothingOwedByClients', 'Nothing owed by clients')}</p>
        : <BarList rows={rows} ariaLabel={title} rowPitch={rowPitch} />}
      {noDueDateCount > 0 && <p className="mt-2 text-control text-muted-foreground">{t('finance:area.ageingNoDueDateSummary', { count: noDueDateCount, defaultValue_one: '{{count}} invoice with no due date', defaultValue_other: '{{count}} invoices with no due date' })}</p>}
      {unknownCount > 0 && <p className="mt-2 text-control text-muted-foreground">{t('dashboard:home.ageingUnknown', { count: unknownCount, defaultValue_one: '{{count}} invoice with an unknown balance is not drawn', defaultValue_other: '{{count}} invoices with unknown balances are not drawn' })}</p>}
    </ChartCard>
  );
};

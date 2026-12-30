import React from 'react';
import { useTranslation } from 'react-i18next';
import { ChartCard, MonthColumns, SeriesKey } from '@/src/components/dashboard/charts';
import { ListState } from '@/src/components/blocks/ListState';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { useMonthlyInvoiceFacts, usePaidPaymentFacts } from '@/src/hooks/useRevenue';
import { useOrgCurrencyState } from '@/src/hooks/useOrgCurrency';
import { selectCollectedByMonth } from '@/src/components/dashboard/restructure/useCompanyFigures';
import { addMonths, monthsBetween } from '@/src/lib/reports/months';
import { formatMonthShort, formatTileMoney } from '@/src/lib/format';

const FinanceRevenueTrend: React.FC<{ today: string | null; enabled: boolean; actions?: React.ReactNode }> = ({ today, enabled, actions }) => {
  const { t } = useTranslation('dashboard');
  const currencyState = useOrgCurrencyState();
  const to = addMonths(`${(today ?? new Date().toISOString()).slice(0, 7)}-01`, -1);
  const from = addMonths(to, -5);
  // The reads start with the page, not after the org's day is known (the paid-payment read does not use the day at all; the invoice
  // window starts from this device's date and is the same read once the org day agrees). Nothing of them is shown until the day is known.
  const dayKnown = Boolean(today);
  const invoices = useMonthlyInvoiceFacts(from, addMonths(to, 1), enabled);
  const payments = usePaidPaymentFacts(enabled);
  const invoicesData = dayKnown ? invoices.data : undefined;
  const paymentsData = dayKnown ? payments.data : undefined;
  // A read that failed before it loaded keeps its failure, marked as retrying, while Retry re-reads it.
  const invoicesHold = useHeldFailure(invoices.isError, invoices.isPending, { fetching: invoices.isFetching });
  const paymentsHold = useHeldFailure(payments.isError, payments.isPending, { fetching: payments.isFetching });
  const invoicesFailed = dayKnown && invoicesHold.failed;
  const paymentsFailed = dayKnown && paymentsHold.failed;
  const invoiceValues = new Map<string, number>();
  for (const invoice of invoicesData ?? []) {
    if (invoice.currency !== currencyState.currency || invoice.net == null) continue;
    const month = invoice.invoice_date.slice(0, 7);
    invoiceValues.set(month, (invoiceValues.get(month) ?? 0) + Number(invoice.net) + Number(invoice.recovery ?? 0));
  }
  const invoicesByMonth = invoicesData === undefined ? undefined : invoiceValues;
  const collectedByMonth = selectCollectedByMonth(paymentsData, currencyState.currency);
  const hasInvoices = invoicesByMonth !== undefined;
  const hasCollections = collectedByMonth !== undefined;
  const collectionsPrimary = !hasInvoices && hasCollections;
  const hasPair = hasInvoices && hasCollections && !collectionsPrimary;
  const months = monthsBetween(from, to);
  const points = months.map((month) => {
    const monthKey = month.slice(0, 7);
    const collected = hasCollections ? collectedByMonth?.get(monthKey) ?? 0 : undefined;
    const invoiced = hasInvoices ? invoiceValues.get(monthKey) ?? 0 : undefined;
    const date = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1);
    const primary = collectionsPrimary ? collected : invoiced;
    return {
      key: month,
      tick: formatMonthShort(date),
      a: primary ?? 0,
      labelA: primary === undefined ? undefined : formatTileMoney(primary, currencyState.currency) ?? undefined,
      ...(hasPair ? {
        b: collected ?? 0,
        labelB: formatTileMoney(collected ?? 0, currencyState.currency) ?? undefined,
      } : {}),
    };
  });
  const title = t('home.financeRevenueTrend', 'Invoiced and collected · 6 months');
  const invoicedLabel = t('home.invoiced', 'Invoiced');
  const collectedLabel = t('home.collected', 'Collected');
  const collectionGap = !hasCollections && dayKnown && !paymentsHold.pending
    ? t('home.collectedTrendGap', 'Collected is incomplete; invoiced amounts are shown.')
    : null;
  const invoiceGap = !hasInvoices && hasCollections
    ? t('home.invoicedTrendGap', 'Invoiced is incomplete; collected amounts are shown.')
    : null;
  const hasSeries = hasInvoices || hasCollections;
  const hasNonZero = points.some((point) => point.a !== 0 || (point.b !== undefined && point.b !== 0));
  const canDraw = hasSeries && hasNonZero && points.length >= 3;
  const gap = [invoiceGap, collectionGap].filter(Boolean).join(' ');
  const failed = !hasSeries && (invoicesFailed || paymentsFailed);
  const pending = !failed && (!today || !currencyState.isResolved || invoicesHold.pending || paymentsHold.pending);
  const retryFailed = () => { if (invoicesFailed) void invoices.refetch(); if (paymentsFailed) void payments.refetch(); };
  const retrying = invoicesHold.retrying || paymentsHold.retrying;
  // One series failed and the other is here: the card stays, the message names the failed one and Retry reads it alone (#3630).
  const partFailed = !failed && ((!hasInvoices && invoicesFailed) || (!hasCollections && paymentsFailed));

  if (!enabled) return null;
  return (
    <ChartCard
      title={title}
      actions={actions}
      keepWhenUnknown={Boolean(actions)}
      known={canDraw || partFailed}
      hiddenReason={!hasSeries
        ? t('home.reasonTrendUnavailable', "Monthly series aren't available yet")
        : hasNonZero
          ? t('home.reasonTrend', 'fewer than three months have invoiced or collected amounts')
          : t('home.reasonTrendNoActivity', 'no invoice or collection amounts are recorded in these months')}
      pending={pending}
      error={failed ? { title: t('home.financeRevenueTrendError', 'The monthly totals could not be loaded.'), retry: retryFailed, retrying } : undefined}
      testId="finance-revenue-trend"
    >
      {canDraw && <>
      <MonthColumns
        points={points}
        ariaLabel={collectionsPrimary ? `${title} · ${collectedLabel}` : title}
        seriesNames={collectionsPrimary
          ? [collectedLabel]
          : [t('home.chartInvoiced', 'Invoiced, excl. tax'), collectedLabel]}
        labelAll
        valueAxis={(value) => formatTileMoney(value, currencyState.currency) ?? String(value)}
        minWidth={660}
      />
      {!hasPair && <SeriesKey items={collectionsPrimary
        ? [{ label: collectedLabel, tone: 'accent' }]
        : [{ label: invoicedLabel, tone: 'accent' }]} />}
      </>}
      {partFailed ? (
        <div data-testid="finance-revenue-trend-gap" className="mt-2">
          <ListState variant="error" quiet title={canDraw ? gap : undefined} section={invoicesFailed ? invoicedLabel : collectedLabel} retrying={retrying} onRetry={retryFailed} />
        </div>
      ) : gap && <p data-testid="finance-revenue-trend-gap" className="mt-2 text-control text-muted-foreground">{gap}</p>}
    </ChartCard>
  );
};

export default FinanceRevenueTrend;

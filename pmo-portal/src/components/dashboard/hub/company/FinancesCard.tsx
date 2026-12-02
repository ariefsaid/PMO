import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardHead } from '@/src/components/ui/Card';
import { cn } from '@/src/components/ui/cn';
import { ListState } from '@/src/components/ui/ListState';
import { formatTileMoney } from '@/src/lib/format';
import { moneyTileValue } from '@/src/components/dashboard/dashMoney';
import { chartTheme } from '@/src/components/ui/chartTheme';
import { SplitBar, type SplitBarPart } from '@/src/components/finance/SplitBar';
import type { OwedSplit } from '@/src/components/dashboard/restructure/useCompanyFigures';
import { CardLink } from './OverviewCards';
import { owedShares, owedTotals } from './owedSplit';

const money = (amount: number, currency: string, home?: string) => formatTileMoney(amount, currency, { code: home !== undefined && currency !== home }) ?? '';

/**
 * One side of what is owed: the known total (one currency per line), one shared split bar of not yet due
 * against overdue (overdue in the exception colour, each part named with its amount for a reader who
 * cannot see it), and one line of counts. An unknown balance is named on that line, never drawn and never
 * added as zero.
 */
const OwedFigure: React.FC<{
  testId: string;
  title: string;
  split: OwedSplit | undefined;
  pending: boolean;
  error: boolean;
  retry: () => void;
  currency: string;
  /** The count line's parts; the line breaks only between parts (at the separator dot), never inside one. */
  countLine: (split: OwedSplit) => string[];
  errorTitle: string;
}> = ({ testId, title, split, pending, error, retry, currency, countLine, errorTitle }) => {
  const { t } = useTranslation('dashboard');
  const totals = split ? owedTotals(split) : [];
  const figure = moneyTileValue(totals.length > 0 ? totals : split && split.unknownBalances === 0 ? [{ currency, amount: 0 }] : null, currency);
  const barCurrency = totals.find((row) => row.currency === currency) ? currency : totals[0]?.currency ?? currency;
  const shares = split ? owedShares(split, barCurrency) : null;
  // The shared split bar paint the known total split in two: not yet due, and overdue in the exception
  // colour. A side with no known balance paints nothing, so the bar draws no part and names nothing.
  const barParts: SplitBarPart[] = shares ? [
    { key: 'notDue', amount: shares.notDueAmount, color: chartTheme.series.primary, label: t('home.notYetDue', 'Not yet due'), amountLabel: money(shares.notDueAmount, barCurrency, currency), testId: `${testId}-not-due` },
    { key: 'overdue', amount: shares.overdueAmount, color: chartTheme.series.destructive, label: t('home.overdueShort', 'Overdue'), amountLabel: money(shares.overdueAmount, barCurrency, currency), testId: `${testId}-overdue` },
  ] : [];
  return (
    <section data-testid={testId} aria-label={title} className="grid min-w-0 content-start gap-2 px-[var(--panel-inset)] py-4">
      <h3 className="text-control font-medium">{title}</h3>
      {pending ? <ListState variant="loading" shape="figure" />
        : error || !split ? <ListState variant="error" title={errorTitle} onRetry={retry} quiet />
          : (
            <>
              {figure && <div className="text-metric font-semibold tracking-[-0.02em] tabular" title={figure.exact}>{figure.value}</div>}
              <SplitBar
                label={t('home.owedSplitLabel', '{{title}}, split by due date', { title })}
                parts={barParts}
                className="h-2.5 rounded-full"
                gapPx={2}
                emptyClassName="bg-muted"
                testId={`${testId}-bar`}
              />
              {shares && (
                <div className="flex flex-wrap justify-between gap-x-4 text-control tabular">
                  {shares.notDueAmount > 0 && <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[3px] bg-primary" />{t('home.notYetDue', 'Not yet due')} {money(shares.notDueAmount, barCurrency, currency)}</span>}
                  {shares.overdueAmount > 0 && <span className="inline-flex items-center gap-1.5 text-destructive-text"><span aria-hidden className="size-2.5 rounded-[3px] bg-destructive" />{t('home.overdueShort', 'Overdue')} {money(shares.overdueAmount, barCurrency, currency)}</span>}
                </div>
              )}
              <p className="text-control text-muted-foreground">{/* The dot travels with the clause after it, so a wrapped line never ends on a separator. */}
                {countLine(split).map((part, index) => <React.Fragment key={index}>{index > 0 && ' '}<span className="inline-block">{index > 0 && <span aria-hidden>·&nbsp;</span>}{part}</span></React.Fragment>)}</p>
              {split.unknownBalances > 0 && <p className="-mt-2 text-control text-muted-foreground">{t('home.balancesUnknown', { count: split.unknownBalances, defaultValue_one: '{{count}} balance unknown, not in the total', defaultValue_other: '{{count}} balances unknown, not in the total' })}</p>}
            </>
          )}
    </section>
  );
};


/**
 * A short ranking: each project's full name and amount on one line, its bar under it. The bar is the share of the row's
 * whole that is already done (`share`, 0 to 1): filled part billed, empty part left. A row whose whole is unknown has
 * no bar at all: unknown is never drawn as empty or as full. Names are never cut, so the list reads the same at any width.
 */
const RankedBars: React.FC<{ rows: Array<{ id: string; name: string; label: string; note?: string; share: number | null; shareLabel?: string }>; ariaLabel: string }> = ({ rows, ariaLabel }) => (
  <ol aria-label={ariaLabel} className="grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] gap-x-[var(--space-panel-gap)] gap-y-3 p-0">
    {rows.map((row) => {
      const text = (
        <div aria-hidden={row.share !== null || undefined} className="flex flex-wrap items-baseline justify-between gap-x-4 text-control">
          <span className="min-w-0 break-words">{row.name}</span>
          <span className="tabular"><span className="font-semibold">{row.label}</span>{row.note && <span className="text-muted-foreground"> {row.note}</span>}</span>
        </div>
      );
      return (
        <li key={row.id} data-record-row className="grid gap-1.5">
          {text}
          {/* The bar is the row's accessible figure: its name says the project, the amount and the billed share once. */}
          {row.share !== null && (
            <svg role="img" aria-label={`${row.name}: ${row.label}${row.note ? ` ${row.note}` : ''}${row.shareLabel ? `, ${row.shareLabel}` : ''}`} className="block h-1.5 w-full">
              <rect width="100%" height="6" rx="3" style={{ fill: chartTheme.grid }} />
              {row.share > 0 && <rect width={`${Math.max(1, row.share * 100)}%`} height="6" rx="3" style={{ fill: chartTheme.series.primary }} />}
            </svg>
          )}
        </li>
      );
    })}
  </ol>
);

/** Left to bill by project: the projects with the most signed work still to invoice, each named in full. */
export const LeftToBillSection: React.FC<{
  currency: string;
  rows: Array<{ id: string; name: string; amount: number; contract?: number | null }> | undefined;
  pending: boolean;
  error: boolean;
  retry: () => void;
  className?: string;
  /** How many projects to name (the rest are one tap away in reports): as many as fit beside the chart. */
  limit?: number;
}> = ({ currency, rows, pending, error, retry, className, limit = 3 }) => {
  const { t } = useTranslation('dashboard');
  const topProjects = rows?.slice(0, limit) ?? [];
  const leftTitle = t('home.leftToBillByProject', 'Left to bill by project');
  if (!pending && !error && topProjects.length === 0) return null;
  return (
    <section data-testid="left-to-bill-projects" aria-label={leftTitle} className={className}>
      <div className="mb-2 flex items-baseline justify-between gap-3"><h3 className="text-control font-semibold">{leftTitle}</h3><CardLink to="/finance/reports">{t('home.openReports', 'Open reports')}</CardLink></div>
      {pending ? <ListState variant="loading" shape="bars" rows={limit} />
        : error ? <ListState variant="error" title={t('home.leftToBillError', "Couldn't load what is left to bill")} onRetry={retry} quiet />
          : <RankedBars rows={topProjects.map((row) => {
            // What the contract has already billed: the contract less what is left. No contract value, no share.
            const share = row.contract && row.contract > 0 ? Math.min(1, Math.max(0, (row.contract - row.amount) / row.contract)) : null;
            return { id: row.id, name: row.name, label: money(row.amount, currency), share,
              note: row.contract ? t('home.leftOfContract', 'left of {{amount}}', { amount: money(row.contract, currency) }) : undefined,
              shareLabel: share === null ? undefined : t('home.billedShare', '{{percent}}% billed', { percent: Math.round(share * 100) }) };
          })} ariaLabel={leftTitle} />}
    </section>
  );
};

/**
 * Finances: what is owed each way, money in by month, and what is still to bill (or, for finance, owed by age).
 * The pair of owed figures sits at the top so a later cash forecast can take the block's top without a rebuild.
 */
export const FinancesCard: React.FC<{
  className?: string;
  currency: string;
  receivables: OwedSplit | undefined;
  receivablesPending: boolean;
  receivablesError: boolean;
  payables: OwedSplit | undefined;
  payablesPending: boolean;
  payablesError: boolean;
  retry: () => void;
  /** Money in by month; left out when the page draws it in its own band. */
  chart?: React.ReactNode;
  leftToBill?: { rows: Array<{ id: string; name: string; amount: number }> | undefined; pending: boolean; error: boolean };
  extra?: React.ReactNode;
}> = ({ className, currency, receivables, receivablesPending, receivablesError, payables, payablesPending, payablesError, retry, chart, leftToBill, extra }) => {
  const { t } = useTranslation('dashboard');
  const receivableLine = (split: OwedSplit): string[] => split.count === 0 ? [t('home.noOpenInvoices', 'No open client invoices')] : [
    t('home.openInvoiceCount', { count: split.count, defaultValue_one: '{{count}} invoice', defaultValue_other: '{{count}} invoices' }),
    split.oldestDays !== null ? t('home.oldestOverdueDays', 'oldest {{days}} days overdue', { days: split.oldestDays }) : null,
  ].filter((part): part is string => Boolean(part));
  const payableLine = (split: OwedSplit): string[] => split.count === 0 ? [t('home.noSupplierInvoices', 'No supplier invoice to pay')] : [
    t('home.supplierInvoiceCount', { count: split.count, defaultValue_one: '{{count}} supplier invoice', defaultValue_other: '{{count}} supplier invoices' }),
    split.oldestDays !== null ? t('home.oldestDaysOld', 'oldest {{days}} days', { days: split.oldestDays }) : null,
  ].filter((part): part is string => Boolean(part));
  return (
    <Card data-testid="finances" className={cn('flex flex-col', className)}>
      <CardHead level={2} className="max-[479px]:flex-wrap max-[479px]:[&>div:last-child]:ml-0 max-[479px]:[&>div:last-child]:basis-full" actions={<span className="flex flex-wrap gap-x-4"><CardLink to="/finance/receivables">{t('home.openReceivables', 'Open receivables')}</CardLink><CardLink to="/finance/payables">{t('home.openPayables', 'Open payables')}</CardLink></span>}>{t('home.finances', 'Finances')}</CardHead>
      <div className={cn('grid border-border min-[480px]:grid-cols-2', (chart || extra || leftToBill) && 'border-b', 'min-[480px]:divide-x max-[479px]:divide-y divide-border')}>
        <OwedFigure testId="owed-to-us" title={t('home.owedToUs', 'Owed to us')}
          split={receivables} pending={receivablesPending} error={receivablesError} retry={retry} currency={currency} countLine={receivableLine}
          errorTitle={t('home.receivablesError', "Couldn't load invoices")} />
        <OwedFigure testId="owed-to-suppliers" title={t('home.owedToSuppliers', 'Owed to suppliers')}
          split={payables} pending={payablesPending} error={payablesError} retry={retry} currency={currency} countLine={payableLine}
          errorTitle={t('home.payablesError', "Couldn't load invoices")} />
      </div>
      {(chart || extra || leftToBill) && (
        <div className="flex flex-col gap-5 px-[var(--panel-inset)] pb-4 pt-4">
          {chart}
          {extra}
          {leftToBill && <LeftToBillSection currency={currency} rows={leftToBill.rows} pending={leftToBill.pending} error={leftToBill.error} retry={retry} />}
        </div>
      )}
    </Card>
  );
};

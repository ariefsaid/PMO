import React from 'react';
import { useTranslation } from 'react-i18next';
import { type StatTile } from '@/src/components/blocks/figures';
import { ListFigureBand } from '@/src/components/templates/ListFigureBand';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { useFxOrgDay } from '@/src/hooks/useFxOrgDay';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import { formatCurrency, formatMoneyLines } from '@/src/lib/format';
import { calendarAgeDays, isProcurementReadyToPay, supplierInvoiceDate } from '@/src/lib/finance/financePosition';
import { shownAmount, totalsByCurrency, type CurrencyTotal, type ProcurementListRole } from '@/src/lib/procurement/listModel';

export type ProcurementTab = 'needs-you' | 'all' | 'orphans';

interface ProcurementKpiRowProps {
  rows: ProcurementWithRefs[];
  role: ProcurementListRole;
  joined?: boolean;
}

/** The recorded part of a money total, one line per currency (home first); null when nothing is recorded, never 0. */
function figureLines(totals: readonly CurrencyTotal[], home: string): { lines: string[] | null; exact: string; unrecorded: number } {
  const known = totals.flatMap((total) => {
    const amount = shownAmount(total);
    return amount === null ? [] : [{ currency: total.currency, amount }];
  });
  const unrecorded = totals.reduce((sum, total) => sum + (total.unknown ? (total.unknownCount ?? 0) : 0), 0);
  const exact = known.map((total) => formatCurrency(total.amount, total.currency, { precision: 'minor' })).join(' + ');
  if (totals.length === 0) return { lines: formatMoneyLines([{ currency: home, amount: 0 }], home, 'band').lines, exact, unrecorded: 0 };
  return { lines: known.length === 0 ? null : formatMoneyLines(known, home, 'band').lines, exact, unrecorded };
}

/**
 * Company-wide money above the shared procurement list: what is owed, what is ordered. The scope tabs own the
 * counts, so only the figures no tab owns are tiles. A total with nothing recorded is not drawn: the page's
 * one hidden-figures line (inside its `FigureScope`) says so.
 *
 * Memoised on (rows, role): the page re-renders once per query settle and on every tab/search change, and
 * this row totals every procurement — none of which changes unless the rows or the viewer do.
 */
export const ProcurementKpiRow = React.memo(function ProcurementKpiRow({ rows, role, joined = false }: ProcurementKpiRowProps) {
  const { t } = useTranslation('procurementList');
  const home = useOrgCurrency();
  const organizationDay = useFxOrgDay(true);
  const engineer = role === 'Engineer';
  const unpaidRows = rows.filter(isProcurementReadyToPay);
  const oldestInvoice = unpaidRows
    .map((row) => supplierInvoiceDate(row))
    .filter((value): value is string => Boolean(value))
    .sort()[0];
  const orderedRows = rows.filter((row) => row.status === 'Ordered' || row.status === 'Received');

  const tile = (label: string, count: number, totals: CurrencyTotal[], caption: string | undefined, testId: string, basis: string): StatTile => {
    const { lines, exact, unrecorded } = figureLines(totals, home);
    return {
      label,
      iconName: testId === 'unpaid' ? 'payments' : 'cart',
      iconTone: testId === 'unpaid' ? 'warning' : 'info',
      value: lines === null ? null : <span data-testid={`summary-total-${testId}`} title={`${exact}. ${basis}`} aria-label={`${exact}. ${basis}`} tabIndex={0} className="block rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{lines.map((line) => <span key={line} className="block">{line}</span>)}</span>,
      unavailableReason: lines === null ? t('kpi.notRecorded', 'amounts are not recorded') : undefined,
      // The caption counts the same procurements as the figure; an incomplete total says so.
      sub: <span className="min-w-0 break-words">{[t('count.procurements', { count, defaultValue_one: '{{count}} procurement', defaultValue_other: '{{count}} procurements' }), unrecorded > 0 && lines !== null ? t('kpi.partial', { count: unrecorded, defaultValue: '{{count}} not recorded' }) : caption].filter(Boolean).join(' · ')}</span>,
    };
  };

  const tiles: StatTile[] = [
    // An engineer's figures are request amounts only; supplier invoices are not theirs to see, so no unpaid tile.
    ...(engineer ? [] : [tile(
      t('kpi.unpaid', 'Supplier invoices unpaid'),
      unpaidRows.length,
      totalsByCurrency(unpaidRows, role, 'pay'),
      calendarAgeDays(oldestInvoice, organizationDay.day) === null ? undefined : t('kpi.invoiceAge', { count: calendarAgeDays(oldestInvoice, organizationDay.day)!, defaultValue_one: 'Invoice age {{count}} day', defaultValue_other: 'Invoice age {{count}} days' }),
      'unpaid',
      t('money.pay', 'Each supplier invoice counts what is still open, also when the procurement has the status Paid. Totals stay separate by currency.'),
    )]),
    tile(t('kpi.ordered', 'Ordered, not invoiced'), orderedRows.length, totalsByCurrency(orderedRows, role, 'most-real'), undefined, 'ordered',
      engineer ? t('money.engineer', 'Request amount only. Supplier invoice and payment amounts are not shown.') : t('money.mostReal', 'Most real amount per procurement: paid, then supplier invoice, then purchase order, then request. Summed by currency.')),
  ];

  return (
    <section aria-label={t('summary.label', 'Procurement summary')} className={joined ? 'contents' : undefined}>
      <div data-testid="stat-tiles" className={joined ? 'contents' : undefined}><ListFigureBand className={joined ? 'contents!' : 'border-b-0'} items={tiles.map((item, index) => ({ ...item, key: index, testId: item.testId ?? 'stat-tile' }))} /></div>
    </section>
  );
});

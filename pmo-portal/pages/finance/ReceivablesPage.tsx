import React, { useDeferredValue, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { SectionNavigation } from '@/src/components/blocks/Tabs';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { KPITile } from '@/src/components/blocks/figures';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { ReceivablesTiles } from '@/pages/finance/receivables/ReceivablesLayout';
import { FigureHiddenLine, FigureScope } from '@/src/components/blocks/figures';
import { figureCols, moneyTileProps } from '@/src/components/finance/moneyTile';
import { AgeingStrip } from '@/src/components/finance/AgeingStrip';
import { useReceivablesPagePosition } from '@/src/hooks/useReceivablesPagePosition';
import { BillingBoardLink } from '@/src/components/finance/BillingBoardLink';
import { BillingPlanLink } from '@/src/components/finance/BillingPlanLink';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { deriveArDueDate } from '@/src/lib/repositories/revenueDisplay';
import { groupUnknownOverdueReceivablesByAge, type CurrencyTotals, type FinancePosition } from '@/src/lib/finance/financePosition';
import { formatCurrency, formatDay, formatTileMoney } from '@/src/lib/format';
import { monthStart } from '@/src/lib/reports/months';
import type { IncomingPaymentRow, SalesInvoiceRow } from '@/src/lib/db/revenue';
import { isOpenClientInvoiceStatus } from '@/src/lib/revenue/clientInvoiceStatus';
import SalesInvoices from '@/pages/SalesInvoices';
import IncomingPayments from '@/pages/IncomingPayments';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { firstContentState } from '@/src/components/shell/firstContentState';

type ReceivablesView = 'invoices' | 'payments';

function previousMonthStart(day: string): string {
  const date = new Date(`${monthStart(day)}T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() - 1);
  return date.toISOString().slice(0, 10);
}

function nextMonthStart(day: string): string {
  const date = new Date(`${monthStart(day)}T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString().slice(0, 10);
}

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function dueSoonTotals(invoices: { erp_outstanding_amount: number | null; currency: string }[]): CurrencyTotals {
  const totals: CurrencyTotals = {};
  for (const invoice of invoices) {
    if (invoice.erp_outstanding_amount == null || !Number.isFinite(invoice.erp_outstanding_amount)) continue;
    totals[invoice.currency] = (totals[invoice.currency] ?? 0) + Math.round(invoice.erp_outstanding_amount * 100);
  }
  return totals;
}

function owedTotals(position: FinancePosition): CurrencyTotals {
  const totals: CurrencyTotals = {};
  for (const [currency, buckets] of Object.entries(position.receivablesAgeing)) {
    totals[currency] = Object.values(buckets).reduce((sum, cents) => sum + cents, 0);
  }
  // #2625: the ages hold what is due now; the retention still held is owed too, so it stays in the owed figure.
  for (const [currency, cents] of Object.entries(position.receivablesRetentionHeld ?? {})) {
    totals[currency] = (totals[currency] ?? 0) + cents;
  }
  return totals;
}

function monthlyCash(payments: IncomingPaymentRow[], from: string, to: string): { totals: CurrencyTotals; unknown: number } {
  const totals: CurrencyTotals = {};
  let unknown = 0;
  for (const payment of payments) {
    const date = payment.date?.slice(0, 10);
    if (!date || date < from || date >= to || payment.status !== 'Paid' || payment.cancelled_at || payment.erp_cancelled_at) continue;
    // `amount` includes withheld tax; this figure is cash actually received.
    if (payment.received_amount == null || !Number.isFinite(payment.received_amount)) { unknown += 1; continue; }
    totals[payment.currency] = (totals[payment.currency] ?? 0) + Math.round(payment.received_amount * 100);
  }
  return { totals, unknown };
}

export default function ReceivablesPage() {
  const { t } = useTranslation();
  const may = usePermission();
  const orgCurrency = useOrgCurrency();
  const [searchParams] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const pagePosition = useReceivablesPagePosition();
  const { position, today, invoices, payments } = pagePosition;
  const { receivablesPending, receivablesError, cashPending, cashError } = pagePosition;
  const isDesktop = useIsDesktop();
  const view: ReceivablesView = pathname.endsWith('/payments') || (pathname === '/finance/receivables' && searchParams.get('view') === 'payments') ? 'payments' : 'invoices';
  const afterFirstData = useAfterFirstData();
  // The list draws from the reads above it: the figures are drawn first, then the list, with no wait for the page to settle (#3757).
  const listReady = useDeferredValue(view === 'invoices' ? !receivablesPending : !cashPending) || afterFirstData;
  // `open` and `create` show the list early. The list removes `create` once its form is open: keep the list then, or the form closes with it.
  const listWanted = listReady || searchParams.has('open') || searchParams.has('create');
  const [listShownFor, setListShownFor] = useState<ReceivablesView | null>(null);
  if (listWanted && listShownFor !== view) setListShownFor(view);
  const canCreateInvoice = may('create', 'salesInvoice');
  const canCreatePayment = may('create', 'incomingPayment');
  const owed = useMemo(() => owedTotals(position), [position]);
  // ADR-0105: retention still held is its own figure until a release is recorded; it is never aged or overdue.
  const retentionHeld = Object.entries(position.receivablesRetentionHeld ?? {})
    .filter(([, cents]) => cents > 0)
    .sort(([a], [b]) => (a === orgCurrency ? -1 : b === orgCurrency ? 1 : a.localeCompare(b)))
    .map(([currency, cents]) => formatCurrency(cents / 100, currency));
  const openInvoices = useMemo(() => invoices.filter((invoice) => isOpenClientInvoiceStatus(invoice.status) && (invoice.erp_outstanding_amount == null || invoice.erp_outstanding_amount > 0)), [invoices]);
  const owedUnknown = position.receivablesUnknownCount;
  const receivablesUnknownAgeing = groupUnknownOverdueReceivablesByAge(position.overdue);
  const unknownBalancesWithoutAge = Math.max(0, owedUnknown - receivablesUnknownAgeing.total);
  const overdueUnknown = position.overdueUnknownCount;
  const overduePercent = receivablesPending || receivablesError
    ? null
    : owedUnknown || overdueUnknown ? null : owed[orgCurrency] ? Math.round(((position.overdueTotals[orgCurrency] ?? 0) / owed[orgCurrency]) * 100) : 0;
  const dueSoon = useMemo(() => {
    if (!today) return [];
    const end = addDays(today, 30);
    return openInvoices.flatMap((invoice) => {
      const due = deriveArDueDate(invoice.invoice_date, invoice.erp_payment_terms_days, invoice.erp_due_date, invoice.received_date);
      return due && due >= today && due <= end ? [{ invoice, due }] : [];
    }).sort((a, b) => a.due.localeCompare(b.due));
  }, [openInvoices, today]);
  const dueSoonUnknown = dueSoon.filter(({ invoice }) => invoice.erp_outstanding_amount == null || !Number.isFinite(invoice.erp_outstanding_amount)).length;
  const dueSoonByCurrency = useMemo(() => dueSoonTotals(dueSoon.map(({ invoice }) => invoice)), [dueSoon]);
  const thisMonthCash = useMemo(() => today ? monthlyCash(payments, monthStart(today), nextMonthStart(today)) : { totals: {}, unknown: 0 }, [payments, today]);
  const lastMonthCash = useMemo(() => today ? monthlyCash(payments, previousMonthStart(today), monthStart(today)) : { totals: {}, unknown: 0 }, [payments, today]);
  // #2603: a change "vs last month" says nothing useful when last month had no receipts at all, in any currency.
  const nothingLastMonth = !!today && !cashPending && !cashError && !lastMonthCash.unknown && Object.values(lastMonthCash.totals).every((cents) => cents === 0);
  const cashCurrencies = Object.entries(thisMonthCash.totals).filter(([, cents]) => cents !== 0).map(([currency]) => currency);
  const cashComparisonCurrency = cashCurrencies.length === 1 ? cashCurrencies[0] : orgCurrency;
  const cashDeltaCents = (thisMonthCash.totals[cashComparisonCurrency] ?? 0) - (lastMonthCash.totals[cashComparisonCurrency] ?? 0);
  const cashDelta = (() => {
    if (!today || cashPending || cashError || thisMonthCash.unknown || lastMonthCash.unknown || cashCurrencies.length > 1) return undefined;
    const amount = formatTileMoney(Math.abs(cashDeltaCents) / 100, cashComparisonCurrency);
    const cashIncreased = cashDeltaCents > 0;
    const cashDecreased = cashDeltaCents < 0;
    return amount === null ? undefined : cashIncreased ? `+${amount}` : cashDecreased ? `−${amount}` : amount;
  })();
  const owedTile = receivablesPending || receivablesError || (owedUnknown > 0 && !owed[orgCurrency]) ? null : moneyTileProps(position.receivablesCount === 0 ? { [orgCurrency]: 0 } : owed, orgCurrency);
  const overdueTile = receivablesPending || receivablesError || (overdueUnknown > 0 && !position.overdueTotals[orgCurrency]) ? null : moneyTileProps(position.overdue.length === 0 ? { [orgCurrency]: 0 } : position.overdueTotals, orgCurrency);

  const dueSoonTile = moneyTileProps(dueSoon.length === 0 && today ? { [orgCurrency]: 0 } : dueSoonByCurrency, orgCurrency);
  const hasCurrentPayments = today && payments.some((payment) => {
    const date = payment.date?.slice(0, 10);
    return date && date >= monthStart(today) && date < nextMonthStart(today) && payment.status === 'Paid' && !payment.cancelled_at && !payment.erp_cancelled_at;
  });
  const cashTile = moneyTileProps(today && !hasCurrentPayments ? { [orgCurrency]: 0 } : thisMonthCash.totals, orgCurrency);

  const viewHref = (nextView: ReceivablesView, update?: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(searchParams);
    next.delete('view');
    next.delete('open');
    update?.(next);
    const query = next.toString();
    return `/finance/receivables/${nextView}${query ? `?${query}` : ''}`;
  };
  const changeView = (nextView: ReceivablesView) => navigate(viewHref(nextView), { replace: true });
  const openNewInvoice = () => navigate(viewHref('invoices', (next) => next.set('create', '1')), { replace: true });
  const openNewPayment = () => navigate(viewHref('payments', (next) => { next.set('create', '1'); next.delete('invoice'); }), { replace: true });
  const recordPayment = (invoice: SalesInvoiceRow) => navigate(viewHref('payments', (next) => { next.set('invoice', invoice.id); next.set('create', '1'); }), { replace: true });

  // One short reason for a hidden figure: the count and the fact, nothing about the accounting system
  // (the page's help carries the why; the long sentence cost every hidden-figure state 6 words).
  const unknownReason = (count: number) => t('finance:area.ageingUnknownCount', { defaultValue: count === 1 ? '{{count}} balance unknown' : '{{count}} balances unknown', count });
  const seeInvoices = { to: '/finance/receivables?status=Unpaid', label: t('financeHub:hub.seeInvoices', 'See invoices') };

  return (
    <FigureScope>
    <ListPage
      firstContent={firstContentState(view === 'invoices' ? { isPending: receivablesPending, isError: receivablesError } : { isPending: cashPending, isError: cashError })}
      forceFrame
      bodyInset={false}
      embeddedExportToHeader
      headerActionBesideOnPhone={false}
      title={t('finance:receivables.title', 'Receivables')}
      countLine={(view === 'invoices' ? pagePosition.invoiceCount : pagePosition.paymentCount) == null ? undefined
        : view === 'invoices' ? t('finance:receivables.invoiceCount', { count: pagePosition.invoiceCount, defaultValue: '{{count}} invoices' })
          : t('finance:receivables.paymentCount', { count: pagePosition.paymentCount, defaultValue: '{{count}} payments received' })}
      sectionNavigation={<SectionNavigation ariaLabel={t('finance:area.viewInvoicesOrPayments', 'Receivables list')} items={[
        { to: viewHref('invoices'), active: view === 'invoices', label: t('finance:area.invoicesList', 'Invoices'), count: pagePosition.invoiceCount },
        { to: viewHref('payments'), active: view === 'payments', label: t('finance:area.paymentsList', 'Payments received'), count: pagePosition.paymentCount },
      ]} />}
      help={<p>{t('finance:receivables.helpAges', 'Client balances by age count days past due, tax included. Overdue shows known balances only; invoices with an unknown balance are listed, not added.')}</p>}
      helpSubject={t('finance:receivables.title', 'Receivables')}
      primaryAction={<div className="flex flex-wrap items-center gap-2 max-md:contents">
        {isDesktop && <BillingBoardLink />}
        {isDesktop && <BillingPlanLink />}
        {canCreateInvoice && <div data-testid="receivables-header-new-invoice"><Button type="button" variant={view === 'invoices' ? 'primary' : 'outline'} onClick={openNewInvoice}><Icon name="plus" />{t('finance:area.newInvoice', 'New invoice')}</Button></div>}
        {canCreatePayment && <div data-testid="receivables-header-receive-payment"><Button type="button" variant={view === 'payments' ? 'primary' : 'outline'} onClick={openNewPayment}><Icon name="plus" />{t('financeCopy.receivePayment', 'Receive payment')}</Button></div>}
        {!isDesktop && <BillingBoardLink />}
        {!isDesktop && <BillingPlanLink />}
      </div>}
    >
      <div className="flex min-w-0 flex-col">
      <div className="order-2 empty:hidden"><FigureHiddenLine /></div>

      <div className="order-4 min-w-0 max-md:order-6">
        <ReceivablesTiles label={t('finance:receivables.figures', 'Receivables figures')} columns={figureCols((owedTile || receivablesPending || receivablesError ? 1 : 0) + (overdueTile || receivablesPending || receivablesError ? 1 : 0) + 2)}>
          <KPITile
            icon="dollar" tone="blue" label={t('finance:receivables.owed', 'Client balance')} caption={t('financeHub:hub.taxIncluded', 'tax included')}
            value={owedTile?.value ?? null} exactValue={owedTile?.exactValue} loading={receivablesPending} error={receivablesError}
            unavailableReason={owedTile || receivablesPending || receivablesError ? undefined : unknownReason(owedUnknown)} hiddenLink={seeInvoices}
            help={t('finance:receivables.owedHelp', 'Known outstanding balances on submitted and unpaid client invoices, including tax.')}
          />
          <KPITile
            icon="alert" tone="red" label={t('finance:receivables.overdue', 'Overdue')} caption={receivablesPending || receivablesError || overduePercent == null ? t('finance:receivables.overdueContext', 'past their due date') : t('finance:receivables.overduePercent', '{{percent}}% of owed', { percent: overduePercent })}
            value={overdueTile?.value ?? null} exactValue={overdueTile?.exactValue} loading={receivablesPending} error={receivablesError}
            unavailableReason={overdueTile || receivablesPending || receivablesError ? undefined : unknownReason(overdueUnknown)} hiddenLink={seeInvoices}
            help={t('finance:receivables.overdueHelp', 'Known overdue balances divided by known owed balances in the same currency. Invoice count includes invoices with an unknown balance.')}
          />
          <KPITile
            icon="cal" tone="amber" label={t('finance:receivables.dueNext30', 'Due in next 30 days')}
            caption={!receivablesPending && !receivablesError && dueSoon[0] ? t('finance:receivables.nextDue', 'next due {{date}}', { date: formatDay(dueSoon[0].due) }) : t('finance:receivables.dueSoonContext', 'due within 30 days')}
            value={receivablesPending || receivablesError ? null : dueSoonTile.value} exactValue={receivablesPending || receivablesError ? undefined : dueSoonTile.exactValue} loading={receivablesPending} error={receivablesError}
            unavailableReason={!receivablesPending && !receivablesError && dueSoonTile.value == null && dueSoonUnknown > 0 ? unknownReason(dueSoonUnknown) : undefined} hiddenLink={seeInvoices}
            help={t('finance:receivables.dueHelp', 'Open invoices with a due date from today through 30 days from today, using the invoice date, client terms, and ERP due date.')}
          />
          <KPITile
            icon="inbox" tone="green" label={t('finance:receivables.receivedThisMonth', 'Received this month')}
            caption={nothingLastMonth ? t('finance:receivables.nothingLastMonth', 'nothing received last month') : !cashPending && !cashError && cashDelta ? t('finance:receivables.vsLastMonth', '{{delta}} vs last month', { delta: cashDelta }) : t('finance:receivables.receivedContext', 'payments this month')}
            value={cashPending || cashError || thisMonthCash.unknown ? null : cashTile.value} exactValue={cashPending || cashError || thisMonthCash.unknown ? undefined : cashTile.exactValue} loading={cashPending} error={cashError}
            unavailableReason={!cashPending && !cashError && thisMonthCash.unknown ? t('finance:receivables.receiptUnknown', { defaultValue: '{{count}} receipt amounts unknown', count: thisMonthCash.unknown }) : undefined}
            help={t('finance:receivables.receivedHelp', 'Cash received on non-cancelled payments dated in this calendar month, compared with the previous calendar month.')}
          />
        </ReceivablesTiles>
        <div className="px-3 py-3">
        {cashError && <ListState
          variant="error"
          title={t('finance:area.attentionLoadError', 'Finance activity could not be loaded.')}
          onRetry={pagePosition.retryCash}
          testId="receivables-cash-load-error"
          className="mb-5"
        />}
        {receivablesPending && <section aria-label={t('finance:area.receivablesAgeingTitle', 'Client balances by age')} className="mb-5 min-w-0">
          <h2 className="mb-2 text-[14px] font-semibold">{t('finance:area.receivablesAgeingTitle', 'Client balances by age')}</h2>
          <ListState variant="loading" shape="chart" rows={1} className="p-0" loadingLabel={t('ui.listState.loading', 'Loading…')} />
        </section>}
        {receivablesError && <ListState
          variant="error"
          title={t('finance:area.attentionLoadError', 'Finance activity could not be loaded.')}
          onRetry={pagePosition.retryReceivables}
          testId="receivables-position-load-error"
          className="mb-5"
        />}
        {!receivablesPending && !receivablesError && <AgeingStrip band kind="receivables" values={position.receivablesAgeing} unknownCounts={receivablesUnknownAgeing.counts} noDueDateCounts={position.receivablesNoDueDateCounts} unknownTotal={unknownBalancesWithoutAge} />}
        {!receivablesPending && !receivablesError && retentionHeld.length > 0 && <p className="-mt-3 mb-5 text-sm text-muted-foreground" data-testid="receivables-retention-held">
          {t('finance:receivables.retentionHeld', 'Retention held, not due until released: {{amount}}', { amount: retentionHeld.join(' · ') })}
        </p>}
        </div>
      </div>

      <section aria-label={t('finance:area.viewInvoicesOrPayments', 'Receivables list')} className="order-5 min-w-0 [&>div>div>[data-slot=card]]:rounded-none [&>div>div>[data-slot=card]]:border-0 [&>div>div>[data-slot=card]]:ring-0">
        {/* The list uses the same frame as the figure band above it. */}
        <div>
          {(listWanted || listShownFor === view) && (view === 'invoices'
            ? <SalesInvoices embedded onRecordPayment={recordPayment} secondaryAction={canCreatePayment ? { label: t('financeCopy.receivePayment', 'Receive payment'), onSelect: openNewPayment } : undefined} />
            : <IncomingPayments embedded onPaidFromInvoice={() => changeView('invoices')} secondaryAction={canCreateInvoice ? { label: t('finance:area.newInvoice', 'New invoice'), onSelect: openNewInvoice } : undefined} />)}
        </div>
      </section>
      </div>
    </ListPage>
    </FigureScope>
  );
}

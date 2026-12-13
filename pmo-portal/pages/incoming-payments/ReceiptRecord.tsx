import { FigureDetailsGrid } from '@/src/components/templates/FigureDetailsGrid';
import React, { useMemo } from 'react';
import { AuthContext } from '@/src/auth/AuthContext';
import { canOpenBreadcrumbParent } from '@/src/components/shell/routeMatch';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { RecordDateActivity } from '@/src/components/blocks/ActivityPanel';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { RecordEmptyState } from '@/src/components/blocks/RecordEmptyState';
import { Icon } from '@/src/components/blocks/Icon';
import { Figure } from '@/src/components/blocks/figures';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { formatCurrency, formatDay } from '@/src/lib/format';
import type { IncomingPaymentRow } from '@/src/lib/db/revenue';
import { knownUnappliedCash, type ReceiptAllocation } from '@/src/lib/revenue/receiptAllocation';
import { receiptNumber } from '@/src/lib/revenue/nativeInvoice';
import { incomingPaymentStatusVariant, salesInvoiceStatusVariant } from '@/src/lib/status/statusVariants';
import { OdooReceiptStatus } from './OdooReceiptStatus';

import { DataTable, type Column } from '@/src/components/templates/table';
interface Props {
  receipt: IncomingPaymentRow;
  /** Allocations to show (`null` = the source has not reported them). */
  allocations: ReceiptAllocation[] | null;
  onBack: () => void;
  odoo?: boolean;
}

/** S-06 (RF-030..034) — the read-only receipt page: every invoice allocation, cash not yet applied, and recorded withholding. */
export const ReceiptRecord: React.FC<Props> = ({ receipt, allocations, onBack, odoo = false }) => {
  const breadcrumbRole = React.useContext(AuthContext)?.role ?? null;
  const { t } = useTranslation();
  const money = (n: number) => formatCurrency(n, receipt.currency, { precision: 'minor' });
  const cancelled = Boolean(receipt.cancelled_at || receipt.erp_cancelled_at);
  const unapplied = knownUnappliedCash({ ...receipt, allocation_details: allocations });
  const notReported = t('uxs06.notReported', 'Not reported');
  const notReportedValue = () => <span className="font-normal text-muted-foreground">{notReported}</span>;
  const slip = receipt.withholding_slip_number;

  // FIN-S5: the payment total always; other known figures appear when they differ from the total or are non-zero.
  // Missing figures are labelled in the header so each unknown stays attached to the figure it describes.
  const withheldShown = receipt.withheld_amount != null && receipt.withheld_amount > 0;
  const cashDiffers = receipt.received_amount != null && receipt.received_amount !== receipt.amount && (!odoo || withheldShown);
  const unappliedShown = unapplied !== null && unapplied > 0;
  const missingHeaderFacts: Array<{ label: string; value: React.ReactNode }> = [
    ...(receipt.received_amount == null ? [{ label: t('financeCopy.cashReceived', 'Cash received'), value: notReportedValue() }] : []),
    ...(receipt.withheld_amount == null ? [{ label: t('financeCopy.taxWithheld', 'Tax withheld'), value: notReportedValue() }] : []),
    ...(unapplied === null ? [{ label: t('uxs06.unappliedCol', 'Not yet applied'), value: notReportedValue() }] : []),
  ];
  const facts: Array<{ label: string; testId?: string; value: React.ReactNode }> = [
    ...(cashDiffers ? [{ label: t('financeCopy.cashReceived', 'Cash received'), value: <Figure>{money(receipt.received_amount!)}</Figure> }] : []),
    ...(withheldShown ? [{
      label: t('financeCopy.taxWithheld', 'Tax withheld'), testId: 'receipt-withheld',
      value: <>
        <Figure>{money(receipt.withheld_amount!)}</Figure>
        {slip && <span className="mt-0.5 block record-id">{slip}</span>}
      </>,
    }] : []),
    ...(withheldShown ? [{
      label: t('finance:financeCopy.withholdingArticle', 'Withholding article'), testId: 'receipt-withholding-article',
      value: receipt.withholding_article === 'pph23' ? t('finance:financeCopy.withholdingArticlePph23', 'PPh 23')
        : receipt.withholding_article === 'pph4_2' ? t('finance:financeCopy.withholdingArticlePph42', 'PPh 4(2)')
        : t('finance:financeCopy.withholdingArticleNotStated', 'Not stated'),
    }] : []),
    ...(unappliedShown ? [{ label: t('uxs06.unappliedCol', 'Not yet applied'), testId: 'receipt-unapplied', value: <Figure>{money(unapplied)}</Figure> }] : []),
  ];
  const allocationColumns = useMemo<Column<ReceiptAllocation & { rowKey: string }>[]>(() => [
    { key: 'invoice', header: t('financeCopy.invoice', 'Invoice #'), kind: 'primary', cell: (allocation) => allocation.invoice_id
      ? <Link to={`/sales-invoices/${encodeURIComponent(allocation.invoice_id)}`} className="record-id font-semibold text-primary-text hover:underline focus-visible:underline">{allocation.invoice_number}</Link>
      : <span className="record-id font-semibold text-foreground" title={t('uxs06.invoiceNotInPmo', 'This invoice is not in PMO yet.')}>{allocation.invoice_number}</span>, primaryTitle: (allocation) => allocation.invoice_number },
    { key: 'amount', header: t('uxs06.applied', 'Applied'), kind: 'money', align: 'num', cell: (allocation) => allocation.amount != null && allocation.currency != null ? formatCurrency(Number(allocation.amount), allocation.currency, { precision: 'minor' }) : notReported },
  ], [notReported, t]);
  const number = receiptNumber(receipt);
  const status = odoo
    ? <OdooReceiptStatus receipt={receipt} fallback={cancelled
      ? <StatusPill variant={salesInvoiceStatusVariant('Cancelled')}>{t('financeCopy.statusCancelled', 'Cancelled')}</StatusPill>
      : <StatusPill variant={incomingPaymentStatusVariant(receipt.status)}>{receipt.status === 'Paid' ? t('uxs06.statusReceived', 'Received') : t('uxs06.statusExpected', 'Expected')}</StatusPill>}
    />
    : cancelled
    ? <StatusPill variant={salesInvoiceStatusVariant('Cancelled')}>{t('financeCopy.statusCancelled', 'Cancelled')}</StatusPill>
    : <StatusPill variant={incomingPaymentStatusVariant(receipt.status)}>
        {receipt.status === 'Paid' ? t('uxs06.statusReceived', 'Received') : t('uxs06.statusExpected', 'Expected')}
      </StatusPill>;

  const title = odoo && !number
    ? t('finance:receipts.incomingPaymentUnnumbered', 'Incoming payment, not numbered yet')
    : t('finance:receipts.incomingPaymentTitle', 'Incoming payment {{number}}', { number: number ?? receipt.id });
  const invoicesLink = receipt.customer_id ? (
    <Link to={`/finance/receivables?view=invoices&customer=${encodeURIComponent(receipt.customer_id)}`} className={buttonClasses('outline', 'sm')}>
      {t('uxs06.openClientInvoices', "Open client's invoices")}
    </Link>
  ) : null;

  return (
    <main className="w-full">
      <Button variant="ghost" onClick={onBack} className="mb-4 -ml-3 sm:hidden">
        <Icon name="back" className="size-4" />
        {t('uxs06.backToReceipts', 'Back to Incoming Payments')}
      </Button>
      <RecordShell
        headerCard
        sidePanel={<RecordDateActivity title={t('finance:record.activity')} description={t('finance:receiptActivity.description')} label={t('finance:receiptActivity.date')} date={receipt.date ? formatDay(receipt.date) : '—'} />}
        parentInBreadcrumb={canOpenBreadcrumbParent('/finance/receivables', breadcrumbRole)}
        trail={[{ label: t('uxs06.backToReceipts', 'Back to Incoming Payments'), href: '/finance/receivables' }, { label: title }]}
        items={[{ value: 'overview', label: t('finance:record.overview', 'Overview') }]}
        value="overview"
        onChange={() => {}}
        ariaLabel={t('finance:record.receiptSections', 'Receipt sections')}
        idBase="receipt-record"
        header={<RecordHeader
        icon={null}
        name={title}
        status={status}
        meta={receipt.customer_name ?? '—'}
        stats={[
          { label: t('financeCopy.date', 'Date'), value: receipt.date ? formatDay(receipt.date) : '—' },
          {
            label: t('finance:receipts.paymentTotal', 'Payment total'),
            value: receipt.amount != null ? money(receipt.amount) : notReportedValue(),
            figure: receipt.amount != null,
          },
          ...missingHeaderFacts,
        ]}
      />}
      >
      <RecordSection title={t('finance:receipts.invoicesThisPaymentSettled', 'Invoices this payment settled')} actions={allocations && allocations.length > 0 ? invoicesLink : undefined}>
      {facts.length > 0 && <FigureDetailsGrid variant="receipt">
        {facts.map((f) => (
          <div key={f.label}>
            <dt className="text-control text-muted-foreground">{f.label}</dt>
            <dd data-testid={f.testId} className="mt-0.5 text-control">{f.value}</dd>
          </div>
        ))}
      </FigureDetailsGrid>}
      {allocations === null ? (
        <RecordEmptyState title={t('finance:receipts.allocationsUnavailable', 'Allocation details unavailable')} description={t('uxs06.coverageUnknown', 'The accounting system has not reported which invoices this receipt settled.')} action={invoicesLink} />
      ) : allocations.length === 0 ? (
        <RecordEmptyState title={t('finance:receipts.noAllocations', 'No invoices allocated')} description={t('uxs06.onAccount', 'This receipt is not applied to any invoice. The cash is held on account.')} action={invoicesLink} />
      ) : (
        <DataTable
          rows={allocations.map((allocation, index) => ({ ...allocation, rowKey: `${allocation.invoice_number}-${index}` }))}
          columns={allocationColumns}
          rowKey={(allocation) => allocation.rowKey}
          tableId="receipt-settled-invoices"
          accessibleName={t('finance:receipts.invoicesThisPaymentSettled', 'Invoices this payment settled')}
        />
      )}
      </RecordSection>
      </RecordShell>
    </main>
  );
};

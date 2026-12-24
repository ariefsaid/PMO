import React from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useIncomingPayment, useSalesInvoiceNumbers } from '@/src/hooks/useRevenue';
import { useExternalDomainOwnership } from '@/src/hooks/useExternalDomainOwnership';
import { useRecordContext } from '@/src/hooks/useRecordContext';
import { odooOwnsRevenueTier } from '@/src/lib/adapterSeam/odoo/ownership';
import { displayAllocations, receiptAllocations } from '@/src/lib/revenue/receiptAllocation';
import { ReceiptRecord } from './ReceiptRecord';
import type { IncomingPaymentRow } from '@/src/lib/db/revenue';

/** The invoices whose numbers `displayAllocations` will ask for: nothing else is read. */
function invoiceIdsShown(row: IncomingPaymentRow | null | undefined): string[] {
  if (!row) return [];
  if (row.pmo_native) return [...new Set((row.allocations ?? []).map((a) => a.sales_invoice_id))];
  return receiptAllocations(row) === null && row.push_command_state != null && row.sales_invoice_id ? [row.sales_invoice_id] : [];
}

const shell = 'mx-auto w-full max-w-[1200px] px-4 py-5 sm:px-6';

/** One receipt's record page. It reads that receipt and the numbers of the invoices it settled, never the receipt or invoice lists. */
export const ReceiptRecordPage: React.FC<{ receiptId: string; embedded?: boolean }> = ({ receiptId, embedded = false }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const may = usePermission();
  const recordContext = useRecordContext('/incoming-payments', receiptId);
  const { data: record, isPending, isError, refetch } = useIncomingPayment(receiptId);
  const odoo = (useExternalDomainOwnership().data ?? []).some((row) => row.domain === 'revenue' && odooOwnsRevenueTier(row.externalTier));
  const numbers = useSalesInvoiceNumbers(invoiceIdsShown(record));

  if (!may('view', 'incomingPayment') && !embedded) {
    return (
      <div className="flex h-[calc(100vh-var(--header-h))] items-center justify-center px-4">
        <div className="text-center">
          <h2 className="text-heading font-semibold">{t('financeCopy.youDonTHaveAccessToIncomingPayments', "You don't have access to Incoming Payments")}</h2>
          <p className="mt-2 text-muted-foreground">
            {t('financeCopy.theIncomingPaymentsListIsAvailableToFinanceProjectManagersAndExecutives', "The incoming payments list is available to Finance, Project Managers, and Executives.")}</p>
          <Button variant="outline" onClick={() => navigate('/')} className="mt-4">
            <Icon name="back" className="size-4 mr-2" />
            {t('financeCopy.backToDashboard', "Back to dashboard")}</Button>
        </div>
      </div>
    );
  }
  if (isPending) return <main className={shell}><ListState variant="loading" shape="table" rows={3} /></main>;
  const back = (
    <Button variant="ghost" onClick={recordContext.closeRecord} className="mb-4 -ml-3">
      <Icon name="back" className="size-4" />
      {t('uxs06.backToReceipts', 'Back to Incoming Payments')}
    </Button>
  );
  if (isError) {
    return (
      <main className={shell}>
        {back}
        <ListState variant="error" title={t('financeCopy.incomingPaymentsLoadFailed', 'Incoming payments could not be loaded.')} onRetry={() => void refetch()} retryLabel={t('ui.listState.retry', 'Retry')} />
      </main>
    );
  }
  if (!record) {
    return (
      <main className={shell}>
        {back}
        <ListState variant="empty" icon="doc" title={t('uxs06.receiptNotFound', "We couldn't find this receipt")} sub={t('uxs06.receiptNotFoundBody', 'It may have been removed, or you may not have access to it.')} />
      </main>
    );
  }
  return <ReceiptRecord receipt={record} allocations={displayAllocations(record, (id) => numbers.get(id) ?? null)} onBack={recordContext.closeRecord} odoo={odoo} />;
};

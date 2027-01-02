import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { DataTable, type Column } from '@/src/components/templates/table';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { usePaymentRequestCounts } from '@/src/hooks/useProcurementRecords';
import { formatMonthYearShort, formatNumberWhole, formatPercent } from '@/src/lib/format';
import type { PaymentRequestCounts } from '@/src/lib/paymentRequests/contract';
import { shiftMonth } from '@/src/lib/reports/months';
import { FormDialog } from '@/src/components/blocks/dialogs/FormDialog';

/** Supplier payments with and without a request: this month and the two months before it, one read for each month. */
export function MonthlyCounts({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('paymentRequestsImport');
  const today = useOrgToday();
  const reads = [
    usePaymentRequestCounts(shiftMonth(today, 0)), usePaymentRequestCounts(shiftMonth(today, -1)), usePaymentRequestCounts(shiftMonth(today, -2)),
  ];
  const failed = reads.filter((read) => read.isError);
  const columns: Column<PaymentRequestCounts>[] = [
    { key: 'month', header: t('paymentRequestsImport:counts.month', 'Month'), kind: 'primary', cell: (row) => formatMonthYearShort(row.month) },
    { key: 'with', header: t('paymentRequestsImport:counts.with', 'With a request'), kind: 'number', align: 'num', cell: (row) => formatNumberWhole(row.from_request) },
    { key: 'without', header: t('paymentRequestsImport:counts.without', 'Without a request'), kind: 'number', align: 'num', cell: (row) => formatNumberWhole(row.direct) },
    { key: 'share', header: t('paymentRequestsImport:counts.share', 'Share'), kind: 'percent', align: 'num', keepWhenBlank: true,
      cell: (row) => (row.from_request + row.direct > 0 ? formatPercent(row.from_request / (row.from_request + row.direct), 0) : '—') },
    { key: 'missing', header: t('paymentRequestsImport:counts.missing', 'Paid without a required document'), kind: 'status',
      cell: (row) => (
        <StatusBadge tone={row.paid_without_document === 0 ? 'positive' : 'warning'}>
          {row.paid_without_document === 0 ? '0' : t('paymentRequestsImport:counts.requests', { count: row.paid_without_document, defaultValue_one: '{{count}} request', defaultValue_other: '{{count}} requests' })}
        </StatusBadge>
      ) },
  ];
  return (
    <FormDialog frame="ruled"
      wide onClose={onClose}
      title={t('paymentRequestsImport:counts.title', 'Monthly counts')}
      description={t('paymentRequestsImport:counts.sub', 'Payments to suppliers with and without a request. Requests from the history import are not counted.')}
      footer={<Button variant="outline" onClick={onClose}>{t('paymentRequestsImport:close', 'Close')}</Button>}
    >
      {failed.length > 0
        ? <ListState variant="error" title={t('paymentRequestsImport:counts.failed', 'The counts could not be loaded')} onRetry={() => failed.forEach((read) => void read.refetch())} />
        : <DataTable
            rows={reads.flatMap((read) => read.data ?? [])} columns={columns} rowKey={(row) => row.month} sortable={false}
            state={reads.some((read) => read.isPending) ? 'loading' : undefined}
            mobileCardTitle={(row) => formatMonthYearShort(row.month)}
            accessibleName={t('paymentRequestsImport:counts.title', 'Monthly counts')} tableId="payment-request-monthly-counts"
          />}
      <p className="text-muted-foreground">{t('paymentRequestsImport:counts.note', 'The last column must be 0. Another number means that a request was paid while a required document was missing.')}</p>
    </FormDialog>
  );
}

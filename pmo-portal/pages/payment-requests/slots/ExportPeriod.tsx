import React, { useEffect, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { ChartColumnIcon, ClockIcon, EllipsisIcon, Loader2Icon } from 'lucide-react';
import { usePermission } from '@/src/auth/usePermission';
import { Button } from '@/src/components/blocks/ActionButton';
import { MonthField } from '@/src/components/blocks/fields/MonthField';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { useExport } from '@/src/components/export/useExport';
import { FormGrid } from '@/src/components/blocks/form';
import { Button as IconButton } from '@/src/components/shadcn/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/src/components/shadcn/dropdown-menu';
import type { Column } from '@/src/components/templates/table';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { paymentRequestKeys, useAccountingReferenceMutations } from '@/src/hooks/useProcurementRecords';
import { formatMonthYearShort, formatNumberWhole } from '@/src/lib/format';
import { budgetCategoryLabel } from '@/src/lib/i18n/budgetCategoryLabel';
import { safeCellText } from '@/src/lib/import/spreadsheetText';
import { monthEnd } from '@/src/lib/reports/months';
import type { PaymentExportCursor, PaymentExportRow } from '@/src/lib/paymentRequests/contract';
import { MonthlyCounts } from '../imports/MonthlyCounts';
import { FormDialog } from '@/src/components/blocks/dialogs/FormDialog';

/** One row of the file for each request, invoice and payment. Text that a spreadsheet would read as a formula stays text. */
function useExportColumns(): Column<PaymentExportRow>[] {
  const { t } = useTranslation('paymentRequestsImport');
  const kind = {
    request: t('paymentRequestsImport:kind.request', 'Request'), bill: t('paymentRequestsImport:kind.bill', 'Invoice'), payment: t('paymentRequestsImport:kind.payment', 'Payment'),
  };
  const origin = {
    request: t('paymentRequestsImport:export.origin.request', 'Request'), direct: t('paymentRequestsImport:export.origin.direct', 'Direct'),
    imported: t('paymentRequestsImport:export.origin.imported', 'Imported history'),
  };
  const text = (key: string, header: string, value: (row: PaymentExportRow) => string | null): Column<PaymentExportRow> =>
    ({ key, header, cell: () => null, exportType: 'text', exportValue: (row) => safeCellText(value(row) ?? '') });
  const money = (key: string, header: string, value: (row: PaymentExportRow) => number | null): Column<PaymentExportRow> =>
    ({ key, header, cell: () => null, exportType: 'number', exportValue: (row) => value(row) ?? '' });
  return [
    text('number', t('paymentRequestsImport:export.col.number', 'Number'), (row) => row.number),
    text('kind', t('paymentRequestsImport:export.col.kind', 'Kind'), (row) => kind[row.entity]),
    text('origin', t('paymentRequestsImport:export.col.origin', 'Origin'), (row) => origin[row.route]),
    { key: 'date', header: t('paymentRequestsImport:export.col.date', 'Date'), cell: () => null, exportType: 'date', exportValue: (row) => row.date ?? '' },
    text('supplier', t('paymentRequestsImport:export.col.supplier', 'Supplier'), (row) => row.supplier_name),
    text('taxNumber', t('paymentRequestsImport:export.col.taxNumber', 'Supplier tax number'), (row) => row.supplier_tax_number),
    text('invoice', t('paymentRequestsImport:export.col.invoice', 'Invoice number'), (row) => row.invoice_number),
    text('request', t('paymentRequestsImport:export.col.request', 'Request number'), (row) => row.request_number),
    text('purchase', t('paymentRequestsImport:export.col.purchase', 'Purchase'), (row) => row.procurement_code),
    text('description', t('paymentRequestsImport:export.col.description', 'Description'), (row) => row.description),
    money('amount', t('paymentRequestsImport:export.col.amount', 'Amount'), (row) => row.amount),
    money('tax', t('paymentRequestsImport:export.col.tax', 'Tax'), (row) => row.tax_amount),
    money('withheld', t('paymentRequestsImport:export.col.withheld', 'Withheld tax'), (row) => row.withheld_amount),
    text('currency', t('paymentRequestsImport:export.col.currency', 'Currency'), (row) => row.currency),
    text('project', t('paymentRequestsImport:export.col.project', 'Project'), (row) => row.project_name),
    text('category', t('paymentRequestsImport:export.col.category', 'Budget category'), (row) => (row.budget_category ? budgetCategoryLabel(row.budget_category, t) : null)),
    text('reference', t('paymentRequestsImport:export.col.reference', 'Accounting reference'), (row) => row.accounting_reference),
    text('files', t('paymentRequestsImport:export.col.files', 'Files'), (row) => row.file_names.join(', ')),
  ];
}

/** Every page of the period, one after the other. A failed page keeps the pages before it, so a retry reads only what is left. */
function usePeriodRows(from: string, to: string, enabled: boolean) {
  const orgId = useOrgId();
  const { exportRows: { mutateAsync: readPage } } = useAccountingReferenceMutations();
  const query = useInfiniteQuery({
    queryKey: [...paymentRequestKeys.all(orgId), 'export', from, to],
    queryFn: ({ pageParam }) => readPage({ from: `${from}-01`, to: monthEnd(`${to}-01`), cursor: pageParam }),
    initialPageParam: null as PaymentExportCursor | null, getNextPageParam: (page) => page.next_cursor ?? undefined,
    enabled: Boolean(orgId) && enabled, retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const { hasNextPage, isFetching, isError, fetchNextPage } = query;
  useEffect(() => {
    if (enabled && hasNextPage && !isFetching && !isError) void fetchNextPage();
  }, [enabled, hasNextPage, isFetching, isError, fetchNextPage]);
  const pages = query.data?.pages ?? [];
  return {
    rows: pages.flatMap((page) => page.rows), ready: query.isSuccess && !hasNextPage && !isFetching, failed: isError && !isFetching, failedPage: pages.length + 1,
    retry: () => void (pages.length > 0 ? fetchNextPage() : query.refetch()),
  };
}

function ExportDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('paymentRequestsImport');
  const thisMonth = useOrgToday().slice(0, 7);
  const [from, setFrom] = useState(thisMonth);
  const [to, setTo] = useState(thisMonth);
  const backwards = from !== '' && to !== '' && from > to;
  const chosen = from !== '' && to !== '' && !backwards;
  const { rows, ready, failed, failedPage, retry } = usePeriodRows(from, to, chosen);
  const columns = useExportColumns();
  const { exportXlsx, busy } = useExport();
  const requests = rows.filter((row) => row.entity === 'request').length;
  const direct = rows.filter((row) => row.route === 'direct').length;
  const empty = ready && rows.length === 0;
  const period = from === to ? formatMonthYearShort(`${from}-01`) : `${formatMonthYearShort(`${from}-01`)} – ${formatMonthYearShort(`${to}-01`)}`;
  const line = (label: string, count: number, last = false) => (
    <div className={`flex items-center justify-between gap-4 ${last ? 'border-t border-border pt-2' : ''}`}>
      <dt className="text-muted-foreground">{label}</dt><dd className={last ? 'text-section font-semibold tabular-nums' : 'font-medium tabular-nums'}>{formatNumberWhole(count)}</dd>
    </div>
  );
  return (
    <FormDialog frame="ruled"
      onClose={onClose} busy={busy}
      title={t('paymentRequestsImport:export.title', 'Export a period')}
      description={t('paymentRequestsImport:export.sub', 'One .xlsx file with the requests, invoices and payments of this period.')}
      footer={<>
        {empty ? <Button variant="primary" onClick={onClose}>{t('paymentRequestsImport:close', 'Close')}</Button> : (<>
          <Button variant="ghost" disabled={busy} onClick={onClose}>{t('paymentRequestsImport:field.cancel', 'Cancel')}</Button>
          <Button
            variant="primary" disabled={!chosen || !ready || failed} loading={busy}
            onClick={() => void exportXlsx(rows, columns, 'PaymentPeriod').then((saved) => { if (saved) onClose(); })}
          ><Icon name="download" />{t('paymentRequestsImport:export.save', 'Export .xlsx')}</Button>
        </>)}
      </>}
    >
      <FormGrid>
        <MonthField label={t('paymentRequestsImport:export.from', 'From month')} required value={from} onChange={setFrom} />
        <MonthField label={t('paymentRequestsImport:export.to', 'To month')} required value={to} onChange={setTo}
          error={backwards ? t('paymentRequestsImport:export.backwards', 'Choose the same month or a later one.') : undefined} />
      </FormGrid>
      <div aria-live="polite" className="flex min-h-32 flex-col gap-3">
        {chosen && failed && (
          <StatusNotice tone="error" density="inset" role="alert" foreground>
            <b className="font-semibold">{t('paymentRequestsImport:export.failed', 'The file is not ready')}</b>
            <span>{t('paymentRequestsImport:export.failedPage', 'Page {{page}} could not be read. No file was made. Your period stays selected.', { page: failedPage })}</span>
            <span className="mt-2"><Button variant="outline" size="sm" onClick={retry}><Icon name="refresh" />{t('paymentRequestsImport:tryAgain', 'Try again')}</Button></span>
          </StatusNotice>
        )}
        {chosen && !failed && !ready && (
          <div className="flex items-center gap-2 text-muted-foreground"><Loader2Icon aria-hidden="true" className="size-4 animate-spin" />
            {t('paymentRequestsImport:export.reading', { count: rows.length, n: formatNumberWhole(rows.length), defaultValue_one: 'Preparing the file: {{n}} row read', defaultValue_other: 'Preparing the file: {{n}} rows read' })}
          </div>
        )}
        {chosen && empty && <p>{t('paymentRequestsImport:export.empty', 'There is no request, invoice or payment in {{period}}. Choose another period.', { period })}</p>}
        {chosen && ready && !empty && (<>
          <dl className="flex flex-col gap-2.5">
            {line(t('paymentRequestsImport:export.requests', 'Requests'), requests)}
            {line(t('paymentRequestsImport:export.fromRequest', 'Invoices and payments from a request'), rows.length - requests - direct)}
            {line(t('paymentRequestsImport:export.direct', 'Invoices and payments without a request'), direct)}
            {line(t('paymentRequestsImport:export.total', 'Rows'), rows.length, true)}
          </dl>
          <p className="text-muted-foreground">{t('paymentRequestsImport:export.note', 'Rows without a request have the mark "Direct" in the Origin column. Text that starts with =, + or @ is written as text.')}</p>
        </>)}
      </div>
    </FormDialog>
  );
}

/** The export of payments for a period (`exportRows`), and the menu with the monthly counts. Host: the header of `PaymentRequestList`. */
export const ExportPeriod: React.FC = () => {
  const { t } = useTranslation('paymentRequestsImport');
  const may = usePermission();
  const navigate = useNavigate();
  const [open, setOpen] = useState<'export' | 'counts' | null>(null);
  const on = useOrgSwitch('paymentRequests').data === true;
  if (!on) return null;
  const menu = [
    ...(may('view', 'paymentList') ? [{ icon: <ChartColumnIcon />, label: t('paymentRequestsImport:counts.title', 'Monthly counts'), onClick: () => setOpen('counts') }] : []),
    ...(may('manage', 'paymentRequest') ? [{ icon: <ClockIcon />, label: t('paymentRequestsImport:history.menu', 'Import history'), onClick: () => void navigate('/administration/accounting#payment-history') }] : []),
  ];
  return (
    <>
      {/* The same people who record a payment export the period (Finance and Admin). The database function refuses everyone else. */}
      {may('pay', 'paymentList') && <Button variant="outline" onClick={() => setOpen('export')}>{t('paymentRequestsImport:export.title', 'Export a period')}</Button>}
      {menu.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<IconButton variant="outline" size="icon" className="touch-target" aria-label={t('paymentRequestsImport:menu', 'More payment request actions')} />}><EllipsisIcon /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-40">
            {menu.map((item) => <DropdownMenuItem key={item.label} onClick={item.onClick}>{item.icon}{item.label}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {open === 'export' && <ExportDialog onClose={() => setOpen(null)} />}
      {open === 'counts' && <MonthlyCounts onClose={() => setOpen(null)} />}
    </>
  );
};

import React from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { DataTable, type Column } from '@/src/components/templates/table/DataTable';
import { LateText } from '@/src/components/blocks/LateText';
import { isMostUrgentLateRow } from '@/src/lib/ui/lateTextRows';
import { formatTableMoney } from '@/src/lib/format';
import { invoiceGross } from '@/src/lib/revenue/nativeInvoice';
import type { useFinancePosition } from '@/src/hooks/useFinancePosition';

export type OverdueRow = ReturnType<typeof useFinancePosition>['position']['overdue'][number];

/**
 * The Home "Client overdue" table, in its own chunk (#3526): the table and data grid code load when the card nears the
 * screen, not with the dashboard. Same columns, amounts, links and states as before.
 */
export const OverdueClientsTable: React.FC<{ rows: OverdueRow[]; loading: boolean }> = ({ rows: overdueRows, loading }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const overdueColumns: Column<OverdueRow>[] = [
    { key: 'client', header: t('home.colClient', 'Client'), rowHeader: true, cell: (row) => <span className="font-medium">{row.invoice.customer_name}</span>, exportValue: (row) => row.invoice.customer_name ?? '' },
    { key: 'invoice', header: t('home.colInvoice', 'Invoice'), cell: (row) => row.invoice.pmo_number ?? row.invoice.si_number ?? row.invoice.reference_number ?? null, exportValue: (row) => row.invoice.pmo_number ?? row.invoice.si_number ?? row.invoice.reference_number ?? '' },
    { key: 'total', header: t('home.colInvoiceTotal', 'Total'), kind: 'money', align: 'num', cell: (row) => { const gross = invoiceGross(row.invoice); return gross === null ? null : formatTableMoney(gross, row.invoice.currency); }, exportValue: (row) => invoiceGross(row.invoice) ?? '' },
    { key: 'outstanding', header: t('home.colOutstanding', 'Outstanding'), kind: 'money', align: 'num', cell: (row) => row.outstanding === null ? null : <span className="tabular">{formatTableMoney(row.outstanding / 100, row.invoice.currency)}</span>, exportValue: (row) => row.outstanding === null ? '' : row.outstanding / 100 },
    { key: 'late', header: t('home.colLate', 'Overdue'), align: 'num', cell: (row) => <LateText emphasis={isMostUrgentLateRow(overdueRows, row)}>{t('home.daysOverdue', { count: row.daysOverdue, defaultValue_one: '{{count}} day overdue', defaultValue_other: '{{count}} days overdue' })}</LateText>, exportValue: (row) => row.daysOverdue },
  ];
  return (
            <DataTable rows={overdueRows} columns={overdueColumns} rowKey={(row) => row.invoice.id} onActivate={() => navigate('/finance/receivables?overdue=true')} rowHref={() => '/finance/receivables?overdue=true'} rowLabel={(row) => t('home.openInvoiceFor', 'Open overdue invoice for {{name}}', { name: row.invoice.customer_name ?? '' })} state={loading ? 'loading' : overdueRows.length === 0 ? 'empty' : undefined} emptyTitle={t('home.noOverdue', 'No overdue client invoices')} tableId="dashboard-company-overdue-clients" embedded />
  );
};

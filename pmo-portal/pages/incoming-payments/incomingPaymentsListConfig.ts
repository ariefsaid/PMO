import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/ui';
import type { IncomingPaymentRow } from '@/src/lib/db/revenue';
import { compareListBlockNumber, compareListBlockText, listBlockTextMatches, type ListBlockConfig } from '@/src/lib/listBlock/listBlockConfig';
import { incomingPaymentStatusLabel, type StatusFilter } from './receiptColumns';

export interface IncomingPaymentsListBlockInput {
  t: TFunction;
  statusFilters: readonly StatusFilter[];
  statusFilter: StatusFilter;
  search: string;
  /** Rows as the table shows them (status, period drill, unapplied drill and search already applied). */
  rows: IncomingPaymentRow[];
  columns: Column<IncomingPaymentRow>[];
  exportColumns: Column<IncomingPaymentRow>[];
  receiptNumber: (payment: IncomingPaymentRow) => string | null;
  displayStatus: (payment: IncomingPaymentRow) => StatusFilter;
  /** Dashboard drills that arrive as context: a `from`/`to` month window and `todo=unapplied`. */
  periodWindow: boolean;
  unappliedOnly: boolean;
}

/**
 * The payments-received list's half of the list block (#3286). It sits under the same dataset switch as
 * invoices on Receivables; the block is the same block, scoped to this dataset.
 */
export function incomingPaymentsListBlockConfig(input: IncomingPaymentsListBlockInput): ListBlockConfig<IncomingPaymentRow> {
  const { t } = input;
  return {
    viewKey: 'incomingPayments',
    title: t('finance:area.paymentsList', 'Payments received'),
    search: {
      placeholder: t('financeCopy.searchPayments', 'Search payments…'),
      ariaLabel: t('financeCopy.searchIncomingPayments', 'Search incoming payments'),
      surface: 'incoming-payments-list',
      module: 'incomingPayments',
      // The receipts list reads every receipt and narrows in the browser: number and customer name (#781).
      server: false,
      keys: ['ip_number', 'pmo_number', 'customer_name'],
      matches: (payment, query) =>
        listBlockTextMatches(input.receiptNumber(payment), query) || listBlockTextMatches(payment.customer_name, query),
    },
    filters: [
      {
        key: 'status',
        label: t('financeCopy.filterByStatus', 'Filter by status'),
        kind: 'segment',
        options: input.statusFilters.map((value) => ({ value, label: incomingPaymentStatusLabel(value, t) })),
        value: input.statusFilter,
      },
      {
        key: 'period',
        label: t('finance:receivables.period', 'Period'),
        kind: 'dateRange',
        // A dashboard drill's month window: context the person arrived with, cleared only by leaving the link.
        value: input.periodWindow ? t('finance:receivables.periodFromDrill', 'From the dashboard') : '',
        server: true,
        pinnedByContext: true,
      },
      {
        key: 'unapplied',
        label: t('finance:receivables.unappliedOnly', 'Unapplied cash only'),
        kind: 'toggle',
        value: input.unappliedOnly ? 'true' : '',
        server: true,
        pinnedByContext: true,
      },
    ],
    sorts: [
      { key: 'number', label: t('financeCopy.receipt', 'Receipt'), compare: (a, b) => compareListBlockText(input.receiptNumber(a), input.receiptNumber(b)) },
      { key: 'customer', label: t('financeCopy.customer', 'Customer'), compare: (a, b) => compareListBlockText(a.customer_name, b.customer_name) },
      { key: 'date', label: t('financeCopy.date', 'Date'), compare: (a, b) => compareListBlockText(a.date, b.date) },
      { key: 'amount', label: t('finance:receivables.amount', 'Amount'), compare: (a, b) => compareListBlockNumber(a.received_amount ?? a.amount, b.received_amount ?? b.amount) },
      { key: 'status', label: t('finance:receivables.status', 'Status'), compare: (a, b) => compareListBlockText(input.displayStatus(a), input.displayStatus(b)) },
    ],
    groups: [
      { value: 'none', label: t('finance:receivables.groupNone', 'None') },
      { value: 'customer', label: t('finance:receivables.groupClient', 'Client'), groupBy: (payment) => payment.customer_name ?? t('finance:receivables.clientUnavailable', 'Client not recorded') },
      { value: 'status', label: t('finance:receivables.status', 'Status'), groupBy: (payment) => input.displayStatus(payment) },
    ],
    columns: input.columns,
    export: {
      entity: 'Incoming Payments',
      columns: input.exportColumns,
      rows: input.rows,
    },
    exceptions: [
      { control: 'import', reason: 'A receipt is recorded with Receive payment against a real invoice allocation; an imported row could not carry the allocation.' },
      { control: 'layout', reason: 'Receipts are a table only: amount, withheld tax and received amount have to line up per row.' },
    ],
    imports: [],
  };
}

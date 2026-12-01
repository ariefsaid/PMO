import type React from 'react';
import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/ui';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { compareListBlockNumber, compareListBlockText, type ListBlockConfig, type ListBlockGroupDefinition } from '@/src/lib/listBlock/listBlockConfig';
import { salesInvoiceStatusLabel, type StatusFilter } from './salesInvoiceListModel';

/** The invoice list's grouping: by client or by project (the page's Group by control), with the open balance beside the heading. */
export type InvoiceGroupMode = 'none' | 'client' | 'project';

export interface SalesInvoicesListBlockInput {
  t: TFunction;
  statusFilters: readonly StatusFilter[];
  statusFilter: StatusFilter;
  groupMode: InvoiceGroupMode;
  search: string;
  /** Rows as the table shows them (status, customer, project, overdue and search already applied). */
  rows: SalesInvoiceRow[];
  columns: Column<SalesInvoiceRow>[];
  exportColumns: Column<SalesInvoiceRow>[];
  /** The client drill the person arrived with (`?customer=`); context, not a choice. */
  customerId: string | null;
  customerLabel: string | null;
  /** The project drill the person arrived with (`?project=`); context, not a choice. */
  projectId: string | null;
  projectLabel: string | null;
  overdueActive: boolean;
  /** Null while the organisation's business day is unknown — overdue cannot be decided without it. */
  organizationToday: string | null;
  projectLabelOf: (invoice: SalesInvoiceRow) => string | null;
  /** The open-balance line the grouped table prints beside a client/project heading. */
  groupSummary: (label: string, rows: SalesInvoiceRow[]) => React.ReactNode;
}

/**
 * The invoices list's half of the list block (#3286). The receivables page keeps its two datasets — invoices
 * and payments received — as a dataset switch above the block; this config is the invoice dataset's floor.
 */
export function salesInvoicesListBlockConfig(input: SalesInvoicesListBlockInput): ListBlockConfig<SalesInvoiceRow> {
  const { t, statusFilter, groupMode, projectLabelOf, groupSummary } = input;
  const groups: ListBlockGroupDefinition<SalesInvoiceRow>[] = [
    { value: 'none', label: t('finance:receivables.groupNone', 'None'), active: groupMode === 'none' },
    {
      value: 'client',
      label: t('finance:receivables.groupClient', 'Client'),
      active: groupMode === 'client',
      groupBy: (invoice) => invoice.customer_name ?? t('finance:receivables.clientUnavailable', 'Client not recorded'),
      summary: groupSummary,
    },
    {
      value: 'project',
      label: t('finance:receivables.groupProject', 'Project'),
      active: groupMode === 'project',
      groupBy: (invoice) => projectLabelOf(invoice) ?? t('finance:receivables.projectUnassigned', 'Unassigned project'),
      summary: groupSummary,
    },
  ];
  return {
    viewKey: 'salesInvoices',
    title: t('finance:area.invoicesList', 'Invoices'),
    search: {
      placeholder: t('financeCopy.searchInvoices', 'Search invoices…'),
      ariaLabel: t('financeCopy.searchSalesInvoices', 'Search sales invoices'),
      surface: 'sales-invoices-list',
      module: 'salesInvoices',
      // The invoice list reads every invoice and narrows in the browser: number, reference, customer and project.
      server: false,
      keys: ['si_number', 'reference_number', 'customer_name', 'project_id'],
    },
    filters: [
      {
        key: 'status',
        label: t('financeCopy.filterByStatus', 'Filter by status'),
        kind: 'segment',
        options: input.statusFilters.map((value) => ({ value, label: salesInvoiceStatusLabel(value, t) })),
        value: statusFilter,
      },
      {
        key: 'overdue',
        label: t('uxs05.overdueOnly', 'Overdue only'),
        kind: 'toggle',
        value: input.overdueActive ? 'true' : '',
      },
      {
        key: 'customer',
        label: t('financeCopy.customer', 'Customer'),
        kind: 'reference',
        value: input.customerId ?? '',
        server: true,
        pinnedByContext: true,
        options: input.customerId ? [{ value: input.customerId, label: input.customerLabel ?? input.customerId }] : [],
      },
      {
        key: 'project',
        label: t('financeCopy.project', 'Project'),
        kind: 'reference',
        value: input.projectId ?? '',
        server: true,
        pinnedByContext: true,
        options: input.projectId ? [{ value: input.projectId, label: input.projectLabel ?? input.projectId }] : [],
      },
    ],
    sorts: [
      { key: 'number', label: t('financeCopy.invoiceNumber', 'Invoice'), compare: (a, b) => compareListBlockText(a.si_number, b.si_number) },
      { key: 'customer', label: t('financeCopy.customer', 'Customer'), compare: (a, b) => compareListBlockText(a.customer_name, b.customer_name) },
      { key: 'project', label: t('financeCopy.project', 'Project'), compare: (a, b) => compareListBlockText(projectLabelOf(a), projectLabelOf(b)) },
      { key: 'date', label: t('financeCopy.date', 'Date'), compare: (a, b) => compareListBlockText(a.invoice_date, b.invoice_date) },
      { key: 'status', label: t('finance:receivables.status', 'Status'), compare: (a, b) => compareListBlockText(a.status, b.status) },
      { key: 'amount', label: t('finance:receivables.amount', 'Amount'), compare: (a, b) => compareListBlockNumber(a.amount, b.amount) },
      { key: 'outstanding', label: t('finance:receivables.outstanding', 'Outstanding'), compare: (a, b) => compareListBlockNumber(a.erp_outstanding_amount, b.erp_outstanding_amount) },
    ],
    groups,
    columns: input.columns,
    export: {
      entity: 'Sales Invoices',
      columns: input.exportColumns,
      rows: input.rows,
      // "Overdue only" cannot be decided before the business day is known: the file would be empty, not short.
      disabled: input.overdueActive && !input.organizationToday,
    },
    exceptions: [
      { control: 'import', reason: 'An invoice is raised with New invoice, which validates the project, customer, tax basis and lines; a spreadsheet cannot carry them.' },
      { control: 'layout', reason: 'The invoice list is a table only: its money columns have to line up to be read.' },
    ],
    imports: [],
  };
}

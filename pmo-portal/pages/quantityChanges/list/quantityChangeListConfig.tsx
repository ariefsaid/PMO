import type { TFunction } from 'i18next';
import type { Column } from '@/src/components/ui';
import { StatusPill } from '@/src/components/ui';
import { formatDay } from '@/src/lib/format';
import type { QcrListRow } from '@/src/lib/db/quantityChanges';
import type { RequestStatus } from '@/src/lib/quantityChangeRules';
import type { DeliveryListConfig, ListFilterOption, ListSortDef } from '@/src/lib/listBlockConfig';

/**
 * `/quantity-changes`' half of the list block (#3277 rule 2, #3284 phase A).
 *
 * The requests table is the page's one collection; the Over-contract table is a line list (#3277 rule 1) and
 * keeps the table only. This module is the collection's single description: columns (table and export),
 * filters, sort keys, group options, views, and the stated exceptions.
 */

/** The request states, in the order the page offers them. */
export const QCR_STATUSES: RequestStatus[] = ['draft', 'pending_approval', 'returned', 'approved', 'sent_to_client', 'client_accepted', 'client_declined', 'withdrawn'];

/** English defaults for the status labels the catalogue translates (`status:quantityChange.*`). */
export const QCR_STATUS_LABELS: Record<RequestStatus, string> = {
  draft: 'Draft',
  pending_approval: 'Pending approval',
  returned: 'Returned',
  approved: 'Approved',
  sent_to_client: 'Sent to client',
  client_accepted: 'Client accepted',
  client_declined: 'Client declined',
  withdrawn: 'Withdrawn',
};

/** The request's status as the list names it (the catalogue's label, else the English default). */
export function qcrStatusLabel(t: TFunction, status: RequestStatus): string {
  return t(`status:quantityChange.${status}`, QCR_STATUS_LABELS[status]);
}

export function quantityChangeColumns(t: TFunction): Column<QcrListRow>[] {
  return [
    {
      key: 'workOrder',
      header: t('detail.workOrder', 'Work order'),
      kind: 'primary',
      size: 240,
      sortKey: 'workOrder',
      cell: (r) => r.work_order_label,
      exportValue: (r) => r.work_order_label,
    },
    {
      key: 'date',
      header: t('list.date', 'Date'),
      kind: 'date',
      sortKey: 'date',
      cell: (r) => formatDay(r.created_at),
      exportValue: (r) => r.created_at,
      exportType: 'date',
    },
    {
      key: 'lines',
      header: t('lines.title', 'Lines'),
      align: 'num',
      sortKey: 'lines',
      cell: (r) => t('list.line', { count: r.line_count, defaultValue: '{{count}} lines' }),
      exportValue: (r) => r.line_count,
      exportType: 'number',
    },
    {
      key: 'author',
      header: t('list.author', 'Author'),
      sortKey: 'author',
      cell: (r) => r.author_name ?? '—',
      exportValue: (r) => r.author_name ?? '',
    },
    {
      key: 'status',
      header: t('list.status', 'Status'),
      kind: 'status',
      size: 180,
      minSize: 180,
      sortKey: 'status',
      cell: (r) => <StatusPill record="quantityChange" state={r.status} />,
      exportValue: (r) => qcrStatusLabel(t, r.status),
    },
  ];
}

export function quantityChangeSortKeys(t: TFunction): ListSortDef<QcrListRow>[] {
  const text = (a: string, b: string) => a.localeCompare(b);
  return [
    { key: 'date', label: t('list.date', 'Date'), compare: (a, b) => a.created_at.localeCompare(b.created_at) },
    { key: 'workOrder', label: t('detail.workOrder', 'Work order'), compare: (a, b) => text(a.work_order_label, b.work_order_label) },
    { key: 'lines', label: t('lines.title', 'Lines'), compare: (a, b) => a.line_count - b.line_count },
    { key: 'author', label: t('list.author', 'Author'), compare: (a, b) => text(a.author_name ?? '', b.author_name ?? '') },
    { key: 'status', label: t('list.status', 'Status'), compare: (a, b) => QCR_STATUSES.indexOf(a.status) - QCR_STATUSES.indexOf(b.status) },
  ];
}

export function quantityChangeListConfig(input: {
  t: TFunction;
  projectOptions: ListFilterOption[];
}): DeliveryListConfig<QcrListRow> {
  const { t, projectOptions } = input;
  return {
    key: 'quantityChanges',
    title: t('list.title', 'Requests'),
    columns: quantityChangeColumns(t),
    filters: [
      { key: 'status', label: t('list.status', 'Status'), kind: 'pills', options: QCR_STATUSES.map((s) => ({ value: s, label: qcrStatusLabel(t, s) })) },
      { key: 'project', label: t('list.project', 'Project'), kind: 'select', options: projectOptions },
    ],
    sortKeys: quantityChangeSortKeys(t),
    groupBy: [
      { key: 'status', label: t('list.status', 'Status'), of: (r) => qcrStatusLabel(t, r.status) },
      { key: 'workOrder', label: t('detail.workOrder', 'Work order'), of: (r) => r.work_order_label },
      { key: 'author', label: t('list.author', 'Author'), of: (r) => r.author_name },
    ],
    views: [
      { key: 'all', label: t('list.allRequests', { defaultValue: 'All requests' }), params: {} },
      { key: 'pending', label: t('list.awaitingApproval', { defaultValue: 'Awaiting approval' }), params: { status: 'pending_approval' } },
    ],
    export: {
      entity: t('title', 'Quantity change requests'),
      columns: quantityChangeColumns(t),
      // The read is one page with `hasMore`: there is no export-everything read yet (exception 2).
      scope: 'loaded',
    },
    search: {
      server: false,
      missingRead: 'useQuantityChangeRequests filters on status and project only; it must take a text term (work order label, author) before search can reach beyond the loaded page',
    },
    exceptions: [
      'Import: a request is raised from New request; there is no bulk format.',
      'Export covers the rows in view: the read is paged and has no export-everything variant.',
      'Search filters the loaded page until the read takes a text term.',
      'The Over-contract table is a line list (rule 1): table only, no search, group or columns.',
      'Request limit and Who may review requests are page settings, not collections; they stay below the list.',
    ],
  };
}

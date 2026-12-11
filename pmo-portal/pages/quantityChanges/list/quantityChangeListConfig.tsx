import type { TFunction } from 'i18next';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { formatDay } from '@/src/lib/format';
import type { QcrListRow } from '@/src/lib/db/quantityChanges';
import type { RequestStatus } from '@/src/lib/quantityChangeRules';
import type { ListFilterDef } from '../../lists/ListFilterChips';

import type { Column } from '@/src/components/templates/table';
/**
 * `/quantity-changes`' half of the list block (#3277 rule 2, #3284 phase B). The requests table is the page's
 * one collection; the Over-contract table is a line list (#3277 rule 1) and keeps the table only. This module
 * is the collection's single description: columns (table and export), the view pills, the chip fields and the
 * group options — so the block's toolbar and the table cannot drift.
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
      // The states move through the request lifecycle, not alphabetically.
      sortValue: (r) => QCR_STATUSES.indexOf(r.status),
      cell: (r) => <StatusPill record="quantityChange" state={r.status} />,
      exportValue: (r) => qcrStatusLabel(t, r.status),
    },
  ];
}

/** The view pills: every request state, with "All requests" first and "Awaiting approval" leading the states. */
export function quantityChangeViewOptions(t: TFunction): Array<{ value: string; label: string }> {
  const statuses = QCR_STATUSES.map((s) => ({ value: s, label: qcrStatusLabel(t, s) }));
  const awaiting = statuses.find((s) => s.value === 'pending_approval')!;
  return [
    { value: '', label: t('list.allRequests', { defaultValue: 'All requests' }) },
    awaiting,
    ...statuses.filter((s) => s.value !== 'pending_approval'),
  ];
}

/** The group options: none, or one of the three facts a section of requests shares. */
export function quantityChangeGroupOptions(t: TFunction): Array<{ value: string; label: string }> {
  return [
    { value: 'none', label: t('list.groupNone', { defaultValue: 'Group: None' }) },
    { value: 'status', label: t('list.groupStatus', { defaultValue: 'Group: Status' }) },
    { value: 'workOrder', label: t('list.groupWorkOrder', { defaultValue: 'Group: Work order' }) },
    { value: 'author', label: t('list.groupAuthor', { defaultValue: 'Group: Author' }) },
  ];
}

/** A row's group label for `DataTable.groupBy`; null stays ungrouped. */
export function quantityChangeGroupOf(mode: string, r: QcrListRow, t: TFunction): string | null {
  if (mode === 'status') return qcrStatusLabel(t, r.status);
  if (mode === 'workOrder') return r.work_order_label;
  if (mode === 'author') return r.author_name;
  return null;
}

/**
 * The chip fields behind `+ Add filter`. The status pills sit in the strip (above); the project scope
 * is an ordinary chip, cleared like any other.
 */
export function quantityChangeFilterDefs(
  t: TFunction,
  projectOptions: Array<{ value: string; label: string }>,
): ListFilterDef[] {
  return [
    { key: 'project', label: t('list.project', 'Project'), kind: 'select', options: projectOptions },
  ];
}

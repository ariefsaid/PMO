import type { TFunction } from 'i18next';
import type { MaterialRequestListRow, MaterialRequestStatus } from '@/src/lib/repositories/materialRequests';
import type { ListBaseline, ListFilterOption, ListSortSpec } from './listBaseline';
import { textMatches } from './listBaseline';

export const MATERIAL_REQUESTS_LIST_ID = 'material-requests';

export function materialRequestSearchMatches(row: MaterialRequestListRow, query: string): boolean {
  return textMatches([row.number, row.workOrder?.wo_number, row.workOrder?.title], query);
}

export function waitingMaterialRequestSearchMatches(
  row: { number?: string | null; workOrder?: { wo_number: string | null; title: string } | null },
  query: string,
): boolean {
  return textMatches([row.number, row.workOrder?.wo_number, row.workOrder?.title], query);
}

export function materialRequestSorts(t: TFunction): ListSortSpec<MaterialRequestListRow>[] {
  return [
    { key: 'number', label: t('materialRequests:list.columns.number', 'Request'), kind: 'text', value: (r) => r.number },
    { key: 'workOrder', label: t('materialRequests:list.columns.workOrder', 'Work order'), kind: 'text', value: (r) => r.workOrder?.wo_number ?? r.workOrder?.title },
    { key: 'status', label: t('materialRequests:list.columns.status', 'Status'), kind: 'text', value: (r) => r.status },
    { key: 'neededBy', label: t('materialRequests:list.columns.neededBy', 'Needed by'), kind: 'date', value: (r) => r.neededBy },
    { key: 'createdAt', label: t('materialRequests:list.columns.raised', 'Raised'), kind: 'date', value: (r) => r.createdAt },
  ];
}

export function materialRequestsBaseline(input: {
  t: TFunction;
  statuses: readonly ListFilterOption[];
  workOrders: readonly ListFilterOption[];
}): ListBaseline<MaterialRequestListRow> {
  const { t, statuses, workOrders } = input;
  return {
    listId: MATERIAL_REQUESTS_LIST_ID,
    title: t('materialRequests:list.title', 'Material requests'),
    search: {
      label: t('materialRequests:list.search', 'Search material requests'),
      fields: ['request number', 'work-order number', 'work-order title'],
      where: 'server',
      // The All queue filters before its numbered page; Waiting for me is already a complete,
      // role-filtered inbox, so the same named fields narrow that in-memory queue there.
      matches: materialRequestSearchMatches,
    },
    views: [
      { key: 'waiting', label: t('materialRequests:list.waiting', 'Waiting for me') },
      { key: 'all', label: t('materialRequests:list.all', 'All requests') },
    ],
    filters: [
      { key: 'status', label: t('materialRequests:list.filterStatus', 'Status'), control: 'select', where: 'server', options: statuses },
      { key: 'workOrderId', label: t('materialRequests:list.columns.workOrder', 'Work order'), control: 'select', where: 'server', options: workOrders },
      { key: 'neededBy', label: t('materialRequests:list.columns.neededBy', 'Needed by'), control: 'date-range', where: 'server' },
    ],
    sorts: materialRequestSorts(t),
    defaultSort: { key: 'createdAt', dir: 'desc' },
    groups: [
      { key: 'status', label: t('materialRequests:list.columns.status', 'Status'), of: (r) => r.status },
      { key: 'workOrder', label: t('materialRequests:list.columns.workOrder', 'Work order'), of: (r) => r.workOrder?.title ?? t('materialRequests:list.noWorkOrder', 'No work order') },
      { key: 'project', label: t('expenses.columns.project', 'Project'), of: (r) => r.projectId },
    ],
    defaultGroup: null,
    layouts: [{ layout: 'table', label: t('projects.view.table', 'Table') }],
    newAction: { label: t('materialRequests:list.new', 'New request') },
    export: {
      entity: t('materialRequests:list.title', 'Material requests'),
      fields: ['number', 'work_order', 'status', 'needed_by', 'created_at'],
    },
    import: { entity: null, reason: 'A request needs a work order, need date, lines and the configured approval path; a flat import cannot create that contract.' },
    columns: {
      fields: ['number', 'workOrder', 'status', 'neededBy', 'createdAt'],
      hideable: ['workOrder', 'status', 'neededBy', 'createdAt'],
    },
    exceptions: [
      { control: 'layout', reason: 'A request is one approval record with a work-order destination; the current list is a table.' },
    ],
  };
}

/** Narrows a raw status to the domain union used by the DAL. */
export function isMaterialRequestStatus(value: string): value is MaterialRequestStatus {
  return ['draft', 'pending', 'approved', 'rejected', 'cancelled', 'fulfilled'].includes(value);
}

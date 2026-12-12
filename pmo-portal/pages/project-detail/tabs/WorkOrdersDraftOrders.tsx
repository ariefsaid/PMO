import { WorkOrderSupplyWarning } from '@/src/components/SupplyRiskWarning';
import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { statusLabel } from '@/src/lib/status/statusMap';
import { useWorkOrderLists } from '@/src/hooks/useWorkOrderLists';
import { usePermission } from '@/src/auth/usePermission';
import { formatCurrency, formatDay } from '@/src/lib/format';
import type { WorkOrderRow } from '@/src/lib/db/workOrders';

import { DataTable, MenuButton, type Column } from '@/src/components/templates/table';
/** The draft-orders list on the work orders tab — draft rows stay out of the issued register. */
const EMPTY = '—'; // the shared empty marker (screen rules: em dash only as empty marker)

const WorkOrdersDraftOrders: React.FC<{
  rows: WorkOrderRow[];
  readsPending: boolean;
  readsFetching: boolean;
  readsError: boolean;
  lineReadsPending: boolean;
  lineReadsFailed: boolean;
  /** Prices hidden: false drops the value column. */
  canViewBilling: boolean;
  openPoDrawer: (row: WorkOrderRow) => void;
  onEdit: (row: WorkOrderRow) => void;
  onSetValue: (row: WorkOrderRow) => void;
  onIssue: (row: WorkOrderRow) => void;
  onCancel: (row: WorkOrderRow) => void;
  onAllocateLines: (row: WorkOrderRow) => void;
}> = ({ rows, readsPending, readsFetching, readsError, lineReadsPending, lineReadsFailed, canViewBilling, openPoDrawer, onEdit, onSetValue, onIssue, onCancel, onAllocateLines }) => {
  const { t } = useTranslation('project');
  const may = usePermission();
  const lists = useWorkOrderLists();
  const issueBlocked = (row: WorkOrderRow) => readsPending || readsFetching || readsError || row.issue_eligibility !== 'allowed';
  // A blocked Issue says why under the order's own name, so the actions column keeps one width on every row.
  const gateFor = (row: WorkOrderRow) => {
    if (!issueBlocked(row) || !may('transition', 'workOrder')) return null;
    const body = readsPending || readsFetching
      ? t('project:workOrderEligibility.checking', 'Checking issue eligibility…')
      : readsError
        ? t('project:workOrderEligibility.unavailable', 'Issue eligibility could not be checked. Refresh this page and try again.')
        : row.issue_eligibility === 'missing_witness'
          ? t('projectDetail.workOrders.issueGate.unstampedBody', 'The value must be set by an authorized reviewer before this order can be issued.')
          : row.issue_eligibility === 'self'
            ? t('projectDetail.workOrders.issueGate.body', 'You set its value. Ask another authorized reviewer to review and issue it.')
            : row.issue_eligibility === 'reviewer_required' || row.issue_eligibility === 'inactive_reviewer'
              ? t('projectDetail.workOrders.issueGate.peerBody', 'The value must be set by your supervisor or a more senior active reviewer before it can be issued.')
              : t('project:workOrderEligibility.unavailable', 'Issue eligibility could not be checked. Refresh this page and try again.');
    return <GateNotice variant="blocked" inline title={body} className="mt-1 text-sm [&>div]:line-clamp-2">{body}</GateNotice>;
  };
  const columns: Column<WorkOrderRow>[] = [
    {
      key: 'order',
      header: t('projectDetail.workOrders.filter.orders', 'Order'),
      kind: 'primary',
      ownActivation: true,
      size: 220, minSize: 220,
      cell: (row) => (
        <div className="min-w-0">
          <Link to={`/work-orders/${row.id}`} data-wo-anchor={row.id} data-testid={`wo-page-link-${row.id}`} className="block truncate rounded-sm font-medium text-primary-text underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            title={row.wo_number ? `${row.wo_number} ${row.title}` : row.title}>
            {row.wo_number ?? row.title}
          </Link>
          {row.wo_number && <p className="line-clamp-2 text-sm text-muted-foreground" title={row.title}>{row.title}</p>}
          <WorkOrderSupplyWarning workOrderId={row.id} projectId={row.project_id} />
          {gateFor(row)}
        </div>
      ),
    },
    { key: 'status', header: t('projectDetail.workOrders.filter.status', 'Status'), kind: 'status', size: 112, maxSize: 112, cell: (row) => <StatusPill variant="neutral">{statusLabel('workOrder', row.status, t)}</StatusPill> },
    { key: 'customerPo', header: <span className="whitespace-nowrap">{t('projectDetail.workOrders.clientPo', 'Customer PO')}</span>, kind: 'meta', colClassName: 'whitespace-nowrap', size: 150, minSize: 56, cell: (row) => row.client_po_number ?? EMPTY },
    ...(lists.hasLists ? [
      { key: 'area', header: t('projectDetail.workOrders.areaLabel', 'Area'), kind: 'meta' as const, colClassName: 'whitespace-nowrap', size: 140, minSize: 56, cell: (row: WorkOrderRow) => { const name = lists.areas.find((e) => e.id === row.area_id)?.name; return name ? <span data-testid={`wo-area-${row.id}`}>{name}</span> : EMPTY; } },
      { key: 'group', header: t('projectDetail.workOrders.groupLabel', 'Group'), kind: 'meta' as const, colClassName: 'whitespace-nowrap', size: 140, minSize: 56, cell: (row: WorkOrderRow) => { const name = lists.groups.find((e) => e.id === row.group_id)?.name; return name ? <span data-testid={`wo-group-${row.id}`}>{name}</span> : EMPTY; } },
    ] : []),
    { key: 'orderDate', header: <span className="whitespace-nowrap">{t('projectDetail.workOrders.orderDate', 'Order date')}</span>, kind: 'date', colClassName: 'whitespace-nowrap', minSize: 56, cell: (row) => (row.order_date ? formatDay(row.order_date) : EMPTY) },
    // Prices hidden: the column is not rendered for a person outside the project's money scope.
    ...(canViewBilling ? [{ key: 'value', header: <span className="whitespace-nowrap">{t('projectDetail.workOrders.export.value', 'Order value')}</span>, kind: 'money' as const, colClassName: 'whitespace-nowrap', minSize: 56, cell: (row: WorkOrderRow) => (row.order_value == null ? EMPTY : formatCurrency(row.order_value, row.currency)) }] : []),
    {
      key: 'actions',
      header: <span className="sr-only">{t('projectDetail.workOrders.action.columnActions', 'Actions')}</span>,
      kind: 'actions',
      minSize: 128,
      cell: (row) => {
        const canEdit = may('edit', 'workOrder', { record: { status: row.status } });
        const canSetValue = may('setValue', 'workOrder', { record: { status: row.status } });
        const canTransition = may('transition', 'workOrder');
        const blocked = issueBlocked(row);
        return (
          <div className="flex items-center justify-end gap-1">
            {!blocked && canTransition && <Button variant="outline" size="sm" onClick={() => onIssue(row)}>{t('projectDetail.workOrders.action.issue', 'Issue')}</Button>}
            <MenuButton ariaLabel={t('projectDetail.workOrders.action.orderMenuLabel', 'Actions for {{order}}', { order: row.wo_number ?? row.title })} items={[
              ...(canEdit ? [{ label: t('projectDetail.workOrders.action.editOrder', 'Edit order'), onClick: () => onEdit(row) }] : []),
              ...(canSetValue ? [{ label: t('projectDetail.workOrders.action.setValue', 'Set value'), onClick: () => onSetValue(row) }] : []),
              ...(!lineReadsPending && !lineReadsFailed && may('create', 'workOrderLine', { record: { status: row.status } }) ? [{ label: t('projectTabs:contractQuantities.workOrders.contractLines.edit', 'Allocate contract lines'), onClick: () => onAllocateLines(row) }] : []),
              ...(canTransition ? [{ label: t('projectDetail.workOrders.action.cancelGeneric', 'Cancel'), danger: true, onClick: () => onCancel(row) }] : []),
              { label: t('projectDetail.workOrders.action.viewPo', 'View customer PO'), onClick: () => openPoDrawer(row) },
            ]} />
          </div>
        );
      },
    },
  ];
  return (
    <DataTable<WorkOrderRow>
      rows={rows}
      columns={columns}
      rowKey={(row) => row.id}
      accessibleName={t('projectDetail.workOrders.drafts', 'Draft orders')}
      onActivate={openPoDrawer}
      embedded
      tableId="project-detail-draft-orders"
    />
  );
};

export default WorkOrdersDraftOrders;

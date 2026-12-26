import { IndividualDecisionNotice } from '@/src/components/blocks/IndividualDecisionNotice';
import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import React, { useMemo, useState } from 'react';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportButton } from '@/src/components/export';
import { ListFilterChips, type ListFilterDef, type ListFilterValues } from '@/pages/lists/ListFilterChips';
import { AuthContext } from '@/src/auth/AuthContext';
import { usePermission } from '@/src/auth/usePermission';
import { useWorkOrderAllocations } from '@/src/hooks/useWorkOrderRecord';
import { useOverContract, useQuantityChangeRequests, useWorkOrderAllocatedLines, useWorkOrderRequestBudget } from '@/src/hooks/useQuantityChanges';
import type { QcrListRow } from '@/src/lib/db/quantityChanges';
import { formatDay } from '@/src/lib/format';
import { limitReached, overLinesOnWorkOrder } from '@/src/lib/quantityChangeRules';
import { RaiseQuantityChangeDialog } from '../quantityChanges/RaiseQuantityChangeDialog';

import { useColumnVisibility, type Column } from '@/src/components/templates/table';
/** The block keeps the columns chooser per person; a page rendered outside a session has no per-person key. */
const useColumnViewerId = (): string | undefined => React.useContext(AuthContext)?.currentUser?.id;

/**
 * #2578: the quantity change requests of one work order as the shared list block (#3282) — its request
 * count beside the organisation limit, the doorway to raise one, and the requests themselves with
 * search, status filter, Group, Columns and Export. Rendered only for the roles that may read them.
 */
const QuantityChangesBody: React.FC<{ workOrderId: string; projectId: string; status: string }> = ({ workOrderId, projectId, status }) => {
  const { t } = useTranslation('quantityChanges');
  const navigate = useNavigate();
  const may = usePermission();
  const currentUserId = useColumnViewerId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<ListFilterValues>({});
  const [group, setGroup] = useState<'none' | 'status'>('none');
  const list = useQuantityChangeRequests({ workOrderId }, 0);
  const budget = useWorkOrderRequestBudget(workOrderId);
  const over = useOverContract(projectId, true);
  const mayRaise = may('create', 'quantityChange') && status !== 'Closed' && status !== 'Cancelled';
  const reached = budget.data ? limitReached(budget.data.request_count, budget.data.request_limit) : false;
  // The work order page already reads its allocations (one read per order). That read refuses a list of 1000 lines or
  // more: only then does this section read its own unlimited copy, as before.
  const shared = useWorkOrderAllocations(workOrderId);
  const own = useWorkOrderAllocatedLines(workOrderId, shared.isError);
  const allocated = shared.isError ? own : shared;
  // #3136: the same lines the request dialog offers, so the section and the dialog never disagree.
  const onOrder = overLinesOnWorkOrder(over.data ?? [], new Set((allocated.data ?? []).map((a) => a.boq_item_id)));
  const overCount = onOrder.over.length;
  const requestedCount = overCount - onOrder.raisable.length;
  const rows = useMemo(() => list.data?.rows ?? [], [list.data]);
  const statuses = useMemo(() => [...new Set(rows.map((r) => r.status).filter(Boolean))].sort(), [rows]);

  const defs: ListFilterDef[] = useMemo(() => (statuses.length === 0 ? [] : [{
    key: 'status',
    label: t('workOrder.filter.status', 'Filter by status'),
    kind: 'select' as const,
    options: statuses.map((value) => ({ value, label: value })),
  }]), [statuses, t]);

  const columns: Column<QcrListRow>[] = useMemo(() => [
    {
      key: 'created_at',
      header: t('workOrder.col.raised', 'Raised'),
      kind: 'date',
      cell: (r) => <span className="tabular-nums text-foreground">{formatDay(r.created_at)}</span>,
      exportValue: (r) => r.created_at,
    },
    {
      key: 'author_name',
      header: t('workOrder.col.author', 'Author'),
      cell: (r) => <span className="truncate text-muted-foreground">{r.author_name ?? '—'}</span>,
      exportValue: (r) => r.author_name ?? '',
    },
    {
      key: 'status',
      header: t('workOrder.col.status', 'Status'),
      cell: (r) => <StatusPill record="quantityChange" state={r.status} />,
      exportValue: (r) => r.status,
    },
  ], [t]);

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return rows.filter((r) => {
      if (filters.status && r.status !== filters.status) return false;
      if (!query) return true;
      return [r.author_name, formatDay(r.created_at)].some((value) => value?.toLocaleLowerCase().includes(query));
    });
  }, [filters, rows, search]);

  const columnVisibility = useColumnVisibility('work-order-quantity-changes', columns, currentUserId);

  return (
    <div data-testid="wo-quantity-changes">
    <ListPage
      embedded
      title={t('workOrder.title', 'Quantity changes')}
      count={rows.length}
      primaryAction={mayRaise ? (
        <Button aria-label={t('workOrder.raise', 'Request a quantity change')} variant="primary" size="sm" onClick={() => setOpen(true)} disabled={reached}>
          <Icon name="plus" />
          {t('workOrder.raiseShort', 'Request change')}
        </Button>
      ) : undefined}
      banner={(
        <div className="flex flex-col gap-1 text-control text-foreground" data-testid="wo-qcr-summary">
          {budget.data && (budget.data.request_count > 0 || budget.data.request_limit !== null) && (
            <p data-testid="wo-qcr-count">
              {t('workOrder.count', 'Requests')} <span className="tabular-nums">{budget.data.request_count}{budget.data.request_limit !== null ? ` / ${budget.data.request_limit}` : ''}</span>
              {reached ? ` · ${t('raise.limitReached', 'This work order has reached its request limit')}` : ''}
            </p>
          )}
          {overCount > 0 && <p>{t('workOrder.overLines', { defaultValue: '{{count}} contract lines over their quantity', count: overCount })}
            {requestedCount > 0 ? ` · ${t('workOrder.overRequested', { defaultValue: '{{count}} already requested', count: requestedCount })}` : ''}</p>}
          <p><Link to={`/quantity-changes?project=${projectId}`} className="text-primary-text hover:underline" data-testid="wo-qcr-all">{t('workOrder.all', 'All quantity change requests and over-contract lines')}</Link></p>
        </div>
      )}
      searchConfig={{
        value: search,
        onChange: setSearch,
        placeholder: t('workOrder.search.placeholder', 'Search requests…'),
        ariaLabel: t('workOrder.search.ariaLabel', 'Search quantity change requests'),
        searchSurface: 'work-order-quantity-changes',
        module: 'workOrders',
        resultCount: filtered.length,
      }}
      filterBuilder={defs.length > 0
        ? <ListFilterChips defs={defs} values={filters} onChange={setFilters} testId="wo-quantity-changes-filter-chips" />
        : undefined}
      groupConfig={{
        label: t('workOrder.group.label', 'Group by'),
        value: group,
        onChange: (next) => setGroup(next as typeof group),
        options: [
          { value: 'none', label: t('workOrder.group.none', 'Group: None') },
          { value: 'status', label: t('workOrder.group.status', 'Group: Status') },
        ],
      }}
      columnsConfig={columnVisibility.columnsConfig}
      exportImport={{
        content: <ExportButton rows={filtered} columns={columns} entity={t('workOrder.title', 'Quantity changes')} disabled={filtered.length === 0} />,
      }}
      showing={{ shown: filtered.length, total: rows.length }}
      desktopToolbarTestId="wo-quantity-changes-toolbar"
      mobileToolbarTestId="wo-quantity-changes-mobile-toolbar"
    >
      <IndividualDecisionNotice />
      {list.isPending && <ListState variant="loading" shape="table" rows={1} />}
      {list.isError && <ListState variant="error" title={t('list.error', 'Requests could not be loaded.')} onRetry={() => void list.refetch()} />}
      {!list.isPending && !list.isError && rows.length === 0 && (
        <ListState variant="empty" icon="doc" title={t('workOrder.empty', 'No quantity change requests on this work order')} />
      )}
      {!list.isPending && !list.isError && rows.length > 0 && (
        <DataTable<QcrListRow>
          rows={filtered}
          columns={columns}
          rowKey={(r) => r.id}
          rowHref={(r) => `/quantity-changes/${r.id}`}
          rowLabel={(r) => t('workOrder.openRow', 'Open the request of {{day}}', { day: formatDay(r.created_at) })}
          onActivate={(r) => navigate(`/quantity-changes/${r.id}`)}
          hiddenColumns={columnVisibility.hiddenColumns}
          groupBy={group === 'none' ? undefined : (r) => r.status}
          tableId="wo-quantity-changes"
          state={filtered.length === 0 ? 'empty' : undefined}
          emptyTitle={t('workOrder.noMatchTitle', 'No requests match these filters.')}
          emptySub={t('workOrder.noMatchSub', 'Try a different status or clear the search.')}
          emptyAction={{ label: t('workOrder.clearFilters', 'Clear all filters'), onClick: () => { setSearch(''); setFilters({}); } }}
        />
      )}
      {open && <RaiseQuantityChangeDialog presetProjectId={projectId} presetWorkOrderId={workOrderId} onClose={() => setOpen(false)} onCreated={(id) => navigate(`/quantity-changes/${id}`)} />}
    </ListPage>
    </div>
  );
};

export const QuantityChangesSection: React.FC<{ workOrderId: string; projectId: string; status: string }> = (props) => {
  const ready = useAfterFirstData();
  return ready ? <QuantityChangesBody {...props} /> : null;
};

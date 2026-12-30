import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { DataTable, type Column } from '@/src/components/templates/table';
import { WindowPaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { useBillingReconciliation } from '@/src/hooks/useBillingStages';
import { useAfterDraw } from '@/src/hooks/useAfterDraw';
import { useClampPage } from '@/src/hooks/usePageParam';
import { RECONCILIATION_PAGE_SIZE, type ReconciliationRow } from '@/src/lib/db/billingStages';
import { formatNumberExact, formatTableMoney } from '@/src/lib/format';

/** The server owns the quantities; unknown work-order progress remains unknown. */
export const BillingReconciliation: React.FC<{ projectId: string; workOrderId: string | null; currency: string }> = ({ projectId, workOrderId, currency }) => {
  const { t } = useTranslation('project');
  const scope = `${projectId}:${workOrderId ?? ''}`;
  const [paging, setPaging] = React.useState({ scope, page: 0 });
  const page = paging.scope === scope ? paging.page : 0;
  const query = useBillingReconciliation(projectId, workOrderId, page);
  const total = query.total ?? undefined;
  // The shared pager counts pages from 1.
  const setPage = React.useCallback((next: number) => setPaging({ scope, page: next - 1 }), [scope]);
  useClampPage(page + 1, total, RECONCILIATION_PAGE_SIZE, setPage);
  // Its table is the lowest and widest of the section, so it is drawn after what stands above it (#3512).
  const tableReady = useAfterDraw(!query.isPending, true);
  const title = t('projectDetail.billing.reconciliation.title', 'Billing reconciliation');
  const statusLabels = { unbilled: t('projectDetail.billing.reconciliation.statusUnbilled', 'Unbilled'), partly_billed: t('projectDetail.billing.reconciliation.statusPartly', 'Partly billed'), fully_billed: t('projectDetail.billing.reconciliation.statusFully', 'Fully billed'), surplus: t('projectDetail.billing.reconciliation.statusSurplus', 'Surplus') };
  const quantity = (value: number | null) => value === null ? t('projectDetail.billing.reconciliation.unknown', 'Unknown') : formatNumberExact(value);
  const columns: Column<ReconciliationRow>[] = [
    {
      key: 'item',
      header: t('projectDetail.billing.reconciliation.item', 'Item'),
      cell: (row) => <span className="font-medium"><span>{row.itemCode}</span> <span>{row.description}</span><span className="ml-1 text-muted-foreground">({row.unit})</span></span>,
      rowHeader: true,
    },
    { key: 'scope', header: t('projectDetail.billing.reconciliation.scope', 'Scope'), align: 'num', cell: (row) => <span className="tabular-nums">{quantity(row.scopeQty)}</span> },
    { key: 'progress', header: t('projectDetail.billing.reconciliation.progress', 'Progress'), align: 'num', cell: (row) => <span className="tabular-nums">{quantity(row.progressQty)}</span> },
    { key: 'measured', header: t('projectDetail.billing.reconciliation.measured', 'Measured'), align: 'num', cell: (row) => <span className="tabular-nums">{quantity(row.measuredQty)}</span> },
    { key: 'billed', header: t('projectDetail.billing.reconciliation.billed', 'Billed'), align: 'num', cell: (row) => <span className="tabular-nums">{quantity(row.billedQty)}</span> },
    { key: 'amount', header: t('projectDetail.billing.reconciliation.amount', 'Billed amount'), kind: 'money', cell: (row) => formatTableMoney(row.billedAmount, currency) },
    { key: 'unbilled', header: t('projectDetail.billing.reconciliation.unbilled', 'Unbilled'), align: 'num', cell: (row) => <span className="tabular-nums">{quantity(row.unbilledQty)}</span> },
    { key: 'surplus', header: t('projectDetail.billing.reconciliation.surplus', 'Surplus'), align: 'num', cell: (row) => <span className="tabular-nums">{quantity(row.surplusQty)}</span> },
    { key: 'status', header: t('projectDetail.billing.reconciliation.status', 'Status'), cell: (row) => statusLabels[row.status] },
  ];
  return <section className={workOrderId ? 'border-t border-border p-4' : 'panel-card min-w-0 p-[var(--panel-inset)]'} aria-label={title}>
    <h3 className="text-group font-semibold">{title}</h3>
    {query.isPending || query.isFetching || (!tableReady && Boolean(query.data?.length)) ? <p className="mt-2 text-sm text-muted-foreground">{t('projectDetail.billing.reconciliation.loading', 'Loading reconciliation…')}</p>
      : query.isError ? <div role="alert" className="mt-2 text-sm"><p>{t('projectDetail.billing.reconciliation.error', 'Reconciliation could not be loaded.')}</p><Button variant="outline" size="sm" onClick={() => void query.refetch()}>{t('projectDetail.billing.stages.retry', 'Retry')}</Button></div>
      : <div className="mt-3 min-w-0">
        {!query.data?.length ? <p className="text-sm text-muted-foreground">{t('projectDetail.billing.reconciliation.empty', 'No contract items to reconcile.')}</p> :
        <DataTable<ReconciliationRow> tableId="billing-reconciliation"
          embedded
          sortable={false}
          rows={query.data}
          columns={columns}
          rowKey={(row) => row.boqItemId}
          accessibleName={title}
        />}
        {(query.hasSharedProgress ?? query.data?.some((row) => row.progressQty === null)) && <p className="mt-2 text-sm text-muted-foreground">{t('projectDetail.billing.reconciliation.sharedProgress', 'Progress for shared items is recorded at project level.')}</p>}
        {(page > 0 || query.hasMore) && <div className="mt-3">
          <WindowPaginationFooter page={page + 1} pageSize={RECONCILIATION_PAGE_SIZE} shown={query.data?.length ?? 0} hasMore={Boolean(query.hasMore)} total={total} onPageChange={setPage} />
        </div>}
      </div>}
  </section>;
};

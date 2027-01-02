import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { AutoPagedDataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import type { Column } from '@/src/components/templates/table';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { usePermission } from '@/src/auth/usePermission';
import { usePaymentLists } from '@/src/hooks/useProcurementRecords';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { formatTableMoney } from '@/src/lib/format';
import type { PaymentListIndexRow } from '@/src/lib/paymentRequests/contract';
import { PausedNotice } from '../PausedNotice';
import { LIST_TONE } from './listModel';
import { NewListDialog } from './NewListDialog';

const pathOf = (id: string) => `/finance/payment-lists/${id}`;

/** `/finance/payment-lists`: every payment list (`usePaymentLists`). Exported from `pages/finance/PayablesPage.tsx`. */
export const PaymentListsIndex: React.FC = () => {
  const { t } = useTranslation('paymentLists');
  const { t: shared } = useTranslation('paymentRequests');
  const navigate = useNavigate();
  const canCreate = usePermission()('create', 'paymentList');
  const onOff = useOrgSwitch('paymentRequests');
  const read = usePaymentLists(onOff.data === true);
  const [creating, setCreating] = useState(false);
  const rows = read.data?.pages.flatMap((page) => page.rows) ?? [];
  const paused = read.data?.pages[0]?.paused ?? false;
  const failed = onOff.isError || read.isError;
  const loading = !failed && (onOff.data === undefined || read.isPending);

  const empty = !loading && !failed && rows.length === 0;

  const columns = useMemo<Column<PaymentListIndexRow>[]>(() => [
    {
      key: 'list', header: t('index.list'), kind: 'text', rowHeader: true,
      cell: (row) => <div className="min-w-0 text-control"><span className="block break-words font-medium">{row.title}</span><span className="block break-words font-normal text-muted-foreground">{[t('bills', { count: row.line_count }), row.sender_name ?? row.created_by_name].filter(Boolean).join(' · ')}</span></div>,
    },
    {
      key: 'status', header: t('index.status'), kind: 'status', size: 190,
      cell: (row) => <div className="text-control"><StatusBadge tone={LIST_TONE[row.status]}>{shared(`paymentRequests:listStatus.${row.status}`)}</StatusBadge>{row.status === 'ready' && <span className="block text-muted-foreground">{t('index.paidOf', { paid: row.paid_count, count: row.line_count })}</span>}</div>,
    },
    {
      key: 'amount', header: t('index.amount'), kind: 'money', align: 'num', size: 160,
      cell: (row) => <div>{row.totals.map((total, i) => <span key={total.currency} className="block">{formatTableMoney(total.amount, total.currency, { code: i > 0 })}</span>)}</div>,
    },
  ], [t, shared]);

  if (onOff.data === false) return <ListPage title={t('title')}><ListState variant="empty" icon="lock" title={t('off')} sub={t('offSub')} /></ListPage>;
  return (
    <ListPage
      title={t('title')}
      banner={<PausedNotice paused={paused} />}
      primaryAction={canCreate && !failed && !empty ? <Button disabled={loading} onClick={() => setCreating(true)}><Icon name="plus" aria-hidden className="size-4" />{t('newList')}</Button> : undefined}
    >
      {empty ? (
        <ListState variant="empty" icon="payments" title={t('index.empty')} actionVariant="outline" action={canCreate ? { label: t('newList'), onClick: () => setCreating(true) } : undefined} />
      ) : (
        <AutoPagedDataTable
          rows={rows}
          columns={columns}
          accessibleName={t('index.table')}
          rowKey={(row) => row.id}
          rowHref={(row) => pathOf(row.id)}
          rowLabel={(row) => t('index.open', { title: row.title })}
          onActivate={(row) => navigate(pathOf(row.id))}
          cardLines={(row) => ({
            name: row.title, status: columns[1].cell(row), value: { content: columns[2].cell(row), label: t('index.amount') },
            customer: { content: [t('bills', { count: row.line_count }), row.sender_name ?? row.created_by_name].filter(Boolean).join(' · '), label: t('index.list') },
          })}
          state={loading ? 'loading' : failed ? 'error' : undefined}
          errorTitle={t('index.failed')}
          errorSub={t('readFailedSub')}
          onRetry={() => void (onOff.isError ? onOff.refetch() : read.refetch())}
          hasMore={read.hasNextPage}
          onLoadMore={() => void read.fetchNextPage()}
          isLoadingMore={read.isFetchingNextPage}
          embedded
        />
      )}
      {creating && <NewListDialog onClose={() => setCreating(false)} onCreated={({ id }) => navigate(pathOf(id))} />}
    </ListPage>
  );
};

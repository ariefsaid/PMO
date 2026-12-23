import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { ListState } from '@/src/components/blocks/ListState';
import { TwoLineCell } from '@/src/components/blocks/TwoLineCell';
import { Icon } from '@/src/components/blocks/Icon';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { DataTable, type Column } from '@/src/components/templates/table/DataTable';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import { useOrderReceivingEnabled, useOrdersToReceive } from '@/src/hooks/useOrderReceiving';
import { useMyStockLocations } from '@/src/hooks/useStock';
import type { OrderToReceive } from '@/src/lib/db/orderReceiving';

const RECEIVING_PATH = '/stock/new/receive';

/**
 * Finance hub: the purchase orders that still have quantity to receive, so supplier invoices can be matched.
 * It reads on its own and never holds another section. The receiving switch is read at once, and the order list
 * after the page has painted (`listEnabled`). It holds its place as a skeleton while the switch is unknown, draws
 * nothing when receiving is off, and shows its own error with Retry when the switch or the list cannot be read.
 * A login the list refuses (42501) sees no block at all and no retry.
 */
export const OrdersToReceiveCard: React.FC<{ listEnabled: boolean }> = ({ listEnabled }) => {
  const { t } = useTranslation('financeHub');
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const switchRead = useOrderReceivingEnabled(true);
  const on = switchRead.data === true;
  const list = useOrdersToReceive(listEnabled && on);
  const refused = (list.error as { code?: string } | null)?.code === '42501';
  const mine = useMyStockLocations(on && (list.data?.rows.length ?? 0) > 0, { skipAdmin: true });
  const hold = useHeldFailure((switchRead.isError || list.isError) && !refused, switchRead.isPending || (on && (!listEnabled || list.isPending)), { fetching: switchRead.isFetching || list.isFetching });
  if (refused) return null;
  if (!hold.failed && !hold.pending && !on) return null;

  const title = t('hub.ordersToReceive.title', 'Purchase orders to receive');
  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const canReceive = may('create', 'stockDocument', { record: { viewOnly: realRole !== effectiveRole, isKeeper: mine.keepsAny } });
  const retry = () => { if (switchRead.isError) void switchRead.refetch(); if (list.isError || switchRead.isError) void list.refetch(); };
  const orderTitle = (row: OrderToReceive) => `${row.number} · ${row.title}`;
  const orderSub = (row: OrderToReceive) => [row.supplier_name, row.project_name].filter(Boolean).join(' · ');
  const action = (row: OrderToReceive) => (
    <Link
      to={`${RECEIVING_PATH}?order=${encodeURIComponent(row.id)}`}
      aria-label={canReceive
        ? t('hub.ordersToReceive.receiveOrder', { defaultValue: 'Receive {{number}}', number: row.number })
        : t('hub.ordersToReceive.openOrder', { defaultValue: 'Open {{number}}', number: row.number })}
      className={buttonClasses('outline', 'sm', 'shrink-0')}
    >{canReceive ? t('hub.ordersToReceive.receive', 'Receive') : t('hub.ordersToReceive.open', 'Open')}</Link>
  );
  const columns: Column<OrderToReceive>[] = [
    {
      key: 'order', header: t('hub.ordersToReceive.colOrder', 'Purchase order · Supplier'), kind: 'primary', sortable: false,
      cell: (row) => <span title={orderTitle(row)}>{orderTitle(row)}</span>, secondaryCell: orderSub, primaryTitle: orderTitle,
      exportValue: (row) => row.number,
    },
    { key: 'action', header: t('hub.ordersToReceive.colAction', 'Action'), kind: 'actions', align: 'num', sortable: false, cell: action },
  ];

  return (
    <Card role="region" aria-labelledby="finance-hub-to-receive" data-testid="finance-hub-to-receive" className="flex h-full flex-col">
      <CardHead id="finance-hub-to-receive">{title}{!hold.failed && !hold.pending && rows.length > 0 && ` (${total})`}</CardHead>
      <CardPad className="flex flex-1 flex-col">
        {hold.failed ? (
          <ListState variant="error" quiet section={title} holdClass="min-h-24" retrying={hold.retrying} onRetry={retry} />
        ) : hold.pending ? (
          <ListState variant="loading" rows={4} section={title} holdClass="min-h-24" />
        ) : rows.length === 0 ? (
          <p className="flex min-h-11 items-center gap-2 text-control text-muted-foreground">
            <Icon name="circle-check" aria-hidden className="size-5 shrink-0" />
            <span>{t('hub.ordersToReceive.none', 'Nothing is waiting to be received.')}</span>
          </p>
        ) : (
          <>
            <div className="max-sm:-mx-[var(--table-cell-inset)]"><DataTable rows={rows} columns={columns} rowKey={(row) => row.id}
              mobileCardTitle={(row) => <span className="flex min-w-0 items-center justify-between gap-3"><TwoLineCell className="font-normal" titleLines={2} title={orderTitle(row)} subtitle={orderSub(row)} />{action(row)}</span>}
              mobileCardDetails={() => null} tableId="finance-hub-orders-to-receive" accessibleName={title} embedded sortable={false} /></div>
            <div className="mt-auto flex min-h-11 flex-wrap items-center justify-between gap-x-3 border-t border-border text-control text-muted-foreground">
              <span>{t('hub.ordersToReceive.showing', { shown: rows.length, total, defaultValue: 'Showing {{shown}} of {{total}}' })}</span>
              <Link to={RECEIVING_PATH} className="font-medium text-primary-text underline-offset-4 hover:underline">{t('hub.ordersToReceive.openReceiving', 'Open receiving')}</Link>
            </div>
          </>
        )}
      </CardPad>
    </Card>
  );
};

import React from 'react';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { useOrderReceivingEnabled } from '@/src/hooks/useOrderReceiving';
import StockNewDocument from './StockMovementForm';
import OrderReceiving, { OrderReceivingSetting } from './OrderReceiving';

function ReceivingEntry() {
  const flag = useOrderReceivingEnabled();
  const { t } = useTranslation('stock');
  if (flag.isPending) return <ListState variant="loading" rows={4} />;
  if (flag.isError) return <div role="alert"><p>{t('receiving.loadError')}</p><Button variant="outline" onClick={() => void flag.refetch()}>{t('receiving.retry')}</Button></div>;
  return flag.data ? <OrderReceiving /> : <StockNewDocument aboveLines={<OrderReceivingSetting />} />;
}
export default function StockNewEntry() {
  return useParams<{ kind: string }>().kind === 'receive' ? <ReceivingEntry /> : <StockNewDocument />;
}

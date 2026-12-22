import React from 'react';
import { useTranslation } from 'react-i18next';
import type { UseQueryResult } from '@tanstack/react-query';
import { ListPage } from '@/src/components/templates/ListPage';
import { ListState } from '@/src/components/blocks/ListState';
import { useEmbeddedList } from '@/pages/lists/useEmbeddedList';
import { FLOAT_RECEIPTS_ID, floatReceiptsCollection, type FloatReceiptRow } from './imprestCollections';

import { DataTable } from '@/src/components/templates/table';
export const FloatReceiptsList: React.FC<{
  rows: readonly FloatReceiptRow[];
  currency: string;
  query: Pick<UseQueryResult, 'isPending' | 'isError' | 'refetch'>;
}> = ({ rows, currency, query }) => {
  const { t } = useTranslation();
  const title = t('imprest:receipts.title', 'Receipts');
  const list = useEmbeddedList({ known: !query.isPending && !query.isError, id: FLOAT_RECEIPTS_ID, rows, exportEntity: title, ...floatReceiptsCollection(t, rows, currency) });
  return (
    <ListPage embedded title={title} {...list.pageProps}>
      {query.isPending ? <ListState variant="loading" shape="table" rows={4} loadingRole="status" />
        : query.isError ? <ListState variant="error" title={t('imprest:receipts.error', 'These records could not be loaded.')} onRetry={() => void query.refetch()} />
          : <DataTable<FloatReceiptRow> {...list.tableProps} rowKey={(c) => c.id} emptyTitle={t('imprest:history.noReceipts', 'No receipts yet')} />}
    </ListPage>
  );
};

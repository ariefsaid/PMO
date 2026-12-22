import React from 'react';
import { useTranslation } from 'react-i18next';
import type { UseQueryResult } from '@tanstack/react-query';
import { ListPage } from '@/src/components/templates/ListPage';
import { ListState } from '@/src/components/blocks/ListState';
import { useEmbeddedList } from '@/pages/lists/useEmbeddedList';
import type { TaskWithRefs } from '@/src/lib/db/tasks';
import { MEETING_ACTION_ITEMS_ID, meetingActionItemsCollection } from './meetingCollections';

import { DataTable } from '@/src/components/templates/table';
export const MeetingActionItemsList: React.FC<{
  rows: readonly TaskWithRefs[];
  query: Pick<UseQueryResult<TaskWithRefs[]>, 'isPending' | 'isError' | 'refetch'>;
  primaryAction?: React.ReactNode;
}> = ({ rows, query, primaryAction }) => {
  const { t } = useTranslation();
  const title = t('meetingDetail.actionItems.title', 'Action items');
  const list = useEmbeddedList({ known: !query.isPending && !query.isError, id: MEETING_ACTION_ITEMS_ID, rows, exportEntity: title, ...meetingActionItemsCollection(t) });
  return (
    <ListPage embedded title={title} primaryAction={primaryAction} {...list.pageProps}>
      {query.isPending ? <ListState variant="loading" shape="table" rows={4} loadingRole="status" />
        : query.isError ? <ListState variant="error" title={t('meetingDetail.actionItems.error', "This meeting's action items could not be loaded.")} onRetry={() => void query.refetch()} />
          : <DataTable<TaskWithRefs> {...list.tableProps} {...list.missProps} rowKey={(task) => task.id}
            emptyTitle={t('meetings:record.actionItems.emptyTitle', 'No action items yet')}
            emptySub={t('meetingDetail.actionItems.empty', 'No action items yet. Type /action in the minutes to create one.')} />}
    </ListPage>
  );
};

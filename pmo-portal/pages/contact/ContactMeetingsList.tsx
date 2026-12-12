import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { UseQueryResult } from '@tanstack/react-query';
import { ListPage } from '@/src/components/templates/ListPage';
import { ListState } from '@/src/components/blocks/ListState';
import { useEmbeddedList } from '@/pages/lists/useEmbeddedList';
import type { ContactMeetingRef } from '@/src/lib/db/meetings';
import { CONTACT_MEETINGS_ID, contactMeetingsCollection } from './contactCollections';

import { DataTable } from '@/src/components/templates/table';
export const ContactMeetingsList: React.FC<{ query: Pick<UseQueryResult<ContactMeetingRef[]>, 'data' | 'isPending' | 'isError' | 'refetch'> }> = ({ query }) => {
  const { t } = useTranslation();
  const title = t('crm:contactRecord.meetings.title', 'Meetings');
  const list = useEmbeddedList({ known: !query.isPending && !query.isError, id: CONTACT_MEETINGS_ID, rows: query.data ?? [], exportEntity: title, ...contactMeetingsCollection(t) });
  return (
    <ListPage
      embedded
      title={title}
      primaryAction={<Link to="/meetings" className="text-control font-medium text-primary-text hover:underline">{t('crm:contactRecord.meetings.allMeetings', 'All meetings')}</Link>}
      {...list.pageProps}
    >
      {query.isPending ? <ListState variant="loading" shape="table" rows={4} loadingRole="status" />
        : query.isError ? <ListState variant="error" title={t('crm:contactRecord.meetings.error', 'Minuted meetings could not be loaded.')} onRetry={() => void query.refetch()} />
          : <DataTable<ContactMeetingRef> {...list.tableProps} rowKey={(m) => m.id}
            emptyTitle={t('crm:contactRecord.meetings.emptyTitle', 'No minuted meetings you can see')}
            emptySub={t('crm:contactRecord.meetings.empty', 'A meeting shows here when this person was an attendee.')} />}
    </ListPage>
  );
};

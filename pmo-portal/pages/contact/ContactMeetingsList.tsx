import React from 'react';
import { lookupRecovery } from '@/src/lib/lookupRecovery';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { useContactMeetings } from '@/src/hooks/useContacts';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListPage } from '@/src/components/templates/ListPage';
import { ListState } from '@/src/components/blocks/ListState';
import { useEmbeddedList } from '@/pages/lists/useEmbeddedList';
import type { ContactMeetingRef } from '@/src/lib/db/meetings';
import { CONTACT_MEETINGS_ID, contactMeetingsCollection } from './contactCollections';

import { DataTable } from '@/src/components/templates/table';
export const ContactMeetingsList: React.FC<{ query: ReturnType<typeof useContactMeetings> }> = ({ query }) => {
  const { t } = useTranslation();
  const title = t('crm:contactRecord.meetings.title', 'Meetings');
  const partial = Boolean(query.hasNextPage);
  const list = useEmbeddedList({ known: !query.isPending && !query.isError && !partial, partial, id: CONTACT_MEETINGS_ID, rows: query.data ?? [], exportEntity: title, ...contactMeetingsCollection(t) });
  const retry = lookupRecovery(query);
  const more = () => { if (partial && !query.isFetching) void query.fetchNextPage({ cancelRefetch: false }); };
  const searching = Boolean(list.pageProps.searchConfig.value.trim());
  return (
    <ListPage
      embedded
      title={title}
      primaryAction={<Link to="/meetings" className="text-control font-medium text-primary-text hover:underline">{t('crm:contactRecord.meetings.allMeetings', 'All meetings')}</Link>}
      {...list.pageProps}
    >
      {query.isPending && !retry.visible ? <ListState variant="loading" shape="table" rows={4} loadingRole="status" />
        : retry.visible && !query.isFetchNextPageError ? <ListState variant="error" title={t('crm:contactRecord.meetings.error', 'Minuted meetings could not be loaded.')} onRetry={retry.button.onClick} retrying={retry.retrying} />
          : <>
            <DataTable<ContactMeetingRef> {...list.tableProps} rowKey={(m) => m.id}
              emptyTitle={partial ? t('crm:contactRecord.meetings.partial', 'No matches in the meetings loaded so far')
                : searching ? t('crm:contactRecord.meetings.noMatch', 'No meetings match your search')
                : t('crm:contactRecord.meetings.emptyTitle', 'No minuted meetings you can see')}
              emptySub={partial || searching ? undefined : t('crm:contactRecord.meetings.empty', 'A meeting shows here when this person was an attendee.')} />
            {query.isFetchNextPageError ? (
              <ListState variant="error" quiet title={t('crm:contactRecord.meetings.moreError', 'Older meetings could not be loaded.')} onRetry={more} retrying={query.isFetching} />
            ) : partial && (
              <Button variant="ghost" size="sm" loading={query.isFetching} onClick={more}>
                {t('crm:contactRecord.meetings.loadMore', 'Load more meetings')}
              </Button>
            )}
          </>}
    </ListPage>
  );
};

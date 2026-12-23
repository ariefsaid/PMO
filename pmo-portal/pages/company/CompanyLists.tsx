import React from 'react';
import { useTranslation } from 'react-i18next';
import type { UseQueryResult } from '@tanstack/react-query';
import { ListPage } from '@/src/components/templates/ListPage';
import { ListState } from '@/src/components/blocks/ListState';
import { useEmbeddedList } from '@/pages/lists/useEmbeddedList';
import type { ContactRow } from '@/src/lib/db/contacts';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import {
  COMPANY_CONTACTS_ID, COMPANY_PROJECTS_ID, COMPANY_PROCUREMENT_ID,
  companyContactsCollection, companyProjectsCollection, companyProcurementCollection,
} from './companyCollections';

import { DataTable } from '@/src/components/templates/table';
/** The company record's three tabs: `ListPage` embedded over `DataTable`, fed by the spec above. */
type Read<Row> = Pick<UseQueryResult<Row[]>, 'data' | 'isPending' | 'isError' | 'refetch'>;

export const CompanyContactsList: React.FC<{
  query: Read<ContactRow>;
  primaryAction?: React.ReactNode;
  headerSecondaryActions?: React.ReactNode;
}> = ({ query, primaryAction, headerSecondaryActions }) => {
  const { t } = useTranslation();
  const title = t('companyDetail.contacts.title', 'Contacts');
  const rows = query.data ?? [];
  const list = useEmbeddedList({ known: !query.isPending && !query.isError, id: COMPANY_CONTACTS_ID, rows, exportEntity: title, ...companyContactsCollection(t) });
  return (
    <ListPage embedded title={title} primaryAction={primaryAction} headerSecondaryActions={headerSecondaryActions} {...list.pageProps}>
      {query.isPending ? <ListState variant="loading" shape="table" rows={4} loadingLabel={t('companyDetail.contacts.loading', 'Loading…')} loadingAriaLabel={t('companyDetail.contacts.loadingLabel', 'Loading contacts')} loadingRole="status" />
        : query.isError ? <ListState variant="error" title={t('crm:companyRecord.contacts.error', 'Contacts could not be loaded.')} onRetry={() => void query.refetch()} />
          : <DataTable<ContactRow> {...list.tableProps} {...list.missProps} rowKey={(c) => c.id}
            emptyTitle={t('companyDetail.contacts.empty', 'No contacts yet')}
            emptySub={t('crm:companyRecord.contacts.emptySub', 'Add the people you deal with at this company.')} />}
    </ListPage>
  );
};

export const CompanyProjectsList: React.FC<{ query: Read<ProjectWithRefs> }> = ({ query }) => {
  const { t } = useTranslation();
  const title = t('companyDetail.relatedProjects.heading', 'Related projects');
  const rows = query.data ?? [];
  const list = useEmbeddedList({ known: !query.isPending && !query.isError, id: COMPANY_PROJECTS_ID, rows, exportEntity: title, ...companyProjectsCollection(t, rows) });
  return (
    <ListPage embedded title={title} {...list.pageProps}>
      {query.isPending ? <ListState variant="loading" shape="table" rows={4} loadingRole="status" />
        : query.isError ? <ListState variant="error" title={t('companyDetail.related.loadError', "Couldn't load {{section}}", { section: title.toLowerCase() })} onRetry={() => void query.refetch()} />
          : <DataTable<ProjectWithRefs> {...list.tableProps} {...list.missProps} rowKey={(p) => p.id} emptyTitle={t('companyDetail.relatedProjects.empty', 'No related projects yet')} />}
    </ListPage>
  );
};

export const CompanyProcurementList: React.FC<{ query: Read<ProcurementWithRefs> }> = ({ query }) => {
  const { t } = useTranslation();
  const title = t('companyDetail.relatedProcurement.heading', 'Procurement');
  const rows = query.data ?? [];
  const list = useEmbeddedList({ known: !query.isPending && !query.isError, id: COMPANY_PROCUREMENT_ID, rows, exportEntity: title, ...companyProcurementCollection(t, rows) });
  return (
    <ListPage embedded title={title} {...list.pageProps}>
      {query.isPending ? <ListState variant="loading" shape="table" rows={4} loadingRole="status" />
        : query.isError ? <ListState variant="error" title={t('companyDetail.related.loadError', "Couldn't load {{section}}", { section: title.toLowerCase() })} onRetry={() => void query.refetch()} />
          : <DataTable<ProcurementWithRefs> {...list.tableProps} {...list.missProps} rowKey={(p) => p.id} emptyTitle={t('companyDetail.relatedProcurement.empty', 'No procurement yet')} />}
    </ListPage>
  );
};

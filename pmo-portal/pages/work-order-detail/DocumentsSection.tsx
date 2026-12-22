import { InsetSection } from '@/src/components/blocks/RecordSection';
import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import React, { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { useViewerOnDemand } from '@/src/components/documents/viewerContext';
import { storageTarget } from '@/src/components/documents/targets/storage';
import { referenceTarget } from '@/src/components/documents/targets/reference';
import { projectOwner, projectReference, validMicrosoftBrowserUrl } from '@/src/lib/m365/reference';
import { repositories } from '@/src/lib/repositories';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { ExportButton } from '@/src/components/export';
import { ListFilterChips, type ListFilterDef, type ListFilterValues } from '@/pages/lists/ListFilterChips';
import { AuthContext } from '@/src/auth/AuthContext';
import { formatDay } from '@/src/lib/format';
import type { ProjectDocumentRow } from '@/src/lib/db/documents';
import { WorkOrderDocumentActions, type WorkOrderDocumentSlot } from './WorkOrderDocumentActions';

import { useColumnVisibility, type Column } from '@/src/components/templates/table';
interface Props {
  workOrderId?: string;
  projectId?: string;
  folderDoc?: ProjectDocumentRow | null;
  documents: ProjectDocumentRow[];
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
}

/** The block keeps the columns chooser per person; a page rendered outside a session has no per-person key. */
const useColumnViewerId = (): string | undefined => React.useContext(AuthContext)?.currentUser?.id;

const EMPTY_SLOT: WorkOrderDocumentSlot = {
  headerActions: null,
  folderTree: null,
  renderRowAction: () => null,
  hiddenInput: null,
};

/** The work order's documents as the shared list block (#3282): search, filters, Group, Columns, Export. */
const DocumentsBlock: React.FC<Omit<Props, 'workOrderId' | 'projectId' | 'folderDoc'> & { slot: WorkOrderDocumentSlot }> = ({
  documents,
  isPending,
  isError,
  onRetry,
  slot,
}) => {
  const { t } = useTranslation('workOrders');
  const currentUserId = useColumnViewerId();
  const viewer = useViewerOnDemand();
  /** Counts and ranges stay unknown until the read answers, so a pending or failed read never reads as zero. */
  const settled = !isPending && !isError;
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [filters, setFilters] = useState<ListFilterValues>({});
  const [group, setGroup] = useState<'none' | 'category' | 'status'>('none');

  const open = useCallback((doc: ProjectDocumentRow) => {
    const reference = projectReference(doc);
    if (reference?.web_url && validMicrosoftBrowserUrl(reference.web_url)) {
      viewer.open(referenceTarget({ reference, owner: projectOwner(doc), title: doc.title }));
    } else if (doc.file_path) {
      viewer.open(storageTarget({ key: `project-document:${doc.id}`, name: doc.title, filePath: doc.file_path,
        getSignedUrl: (path, opts) => repositories.document.getSignedUrl(path, opts) }));
    }
  }, [viewer]);

  const categories = useMemo(() => [...new Set(documents.map((d) => d.category).filter((c): c is string => Boolean(c)))].sort(), [documents]);
  const statuses = useMemo(() => [...new Set(documents.map((d) => d.status))].sort(), [documents]);

  const defs: ListFilterDef[] = useMemo(() => [
    ...(categories.length > 0 ? [{
      key: 'category',
      label: t('documents.filter.category', 'Filter by category'),
      kind: 'select' as const,
      options: categories.map((value) => ({ value, label: value })),
    }] : []),
    ...(statuses.length > 0 ? [{
      key: 'status',
      label: t('documents.filter.status', 'Filter by status'),
      kind: 'select' as const,
      options: statuses.map((value) => ({ value, label: value })),
    }] : []),
  ], [categories, statuses, t]);

  const columns: Column<ProjectDocumentRow>[] = useMemo(() => [
    {
      key: 'title',
      header: t('documents.col.title', 'Document'),
      cell: (d) => {
        const reference = projectReference(d);
        const canOpen = Boolean(d.file_path || (reference?.web_url && validMicrosoftBrowserUrl(reference.web_url)));
        return canOpen
          ? <button type="button" className="truncate text-left underline" onClick={() => open(d)}>{d.title}</button>
          : <span className="truncate">{d.title}</span>;
      },
      exportValue: (d) => d.title,
    },
    {
      key: 'category',
      header: t('documents.col.category', 'Category'),
      cell: (d) => <span className="truncate text-muted-foreground">{d.category || '—'}</span>,
      exportValue: (d) => d.category ?? '',
      colClassName: 'hidden sm:table-cell',
    },
    {
      key: 'code',
      header: t('documents.col.code', 'Code'),
      cell: (d) => <span className="truncate tabular-nums text-muted-foreground">{d.code || '—'}</span>,
      exportValue: (d) => d.code ?? '',
      colClassName: 'hidden lg:table-cell',
    },
    {
      key: 'revision',
      header: t('documents.col.revision', 'Revision'),
      cell: (d) => <span className="tabular-nums text-muted-foreground">{d.revision || '—'}</span>,
      exportValue: (d) => d.revision ?? '',
      colClassName: 'hidden md:table-cell',
    },
    {
      key: 'doc_date',
      header: t('documents.col.date', 'Date'),
      kind: 'date',
      cell: (d) => <span className="tabular text-muted-foreground">{d.doc_date ? formatDay(d.doc_date) : '—'}</span>,
      exportValue: (d) => d.doc_date ?? '',
      colClassName: 'hidden md:table-cell',
    },
    {
      key: 'status',
      header: t('documents.col.status', 'Status'),
      cell: (d) => (d.status ? <StatusPill record="document" state={d.status} /> : <span>—</span>),
      exportValue: (d) => d.status ?? '',
    },
    {
      key: 'action',
      header: '',
      kind: 'actions',
      cell: (d) => slot.renderRowAction(d),
    },
  ], [open, slot, t]);

  const filtered = useMemo(() => {
    const query = deferredSearch.trim().toLocaleLowerCase();
    return documents.filter((d) => {
      if (filters.category && d.category !== filters.category) return false;
      if (filters.status && d.status !== filters.status) return false;
      if (!query) return true;
      return [d.title, d.code, d.category].some((value) => value?.toLocaleLowerCase().includes(query));
    });
  }, [documents, filters, deferredSearch]);

  const columnVisibility = useColumnVisibility('work-order-documents', columns, currentUserId);
  const groupOptions = [
    { value: 'none' as const, label: t('documents.group.none', 'Group: None') },
    { value: 'category' as const, label: t('documents.group.category', 'Group: Category') },
    { value: 'status' as const, label: t('documents.group.status', 'Group: Status') },
  ];

  return (
    <div data-testid="wo-documents">
    <ListPage
      embedded
      title={t('documents.title', 'Documents')}
      count={settled ? documents.length : undefined}
      headerSecondaryActions={slot.headerActions}
      banner={slot.folderTree ? <InsetSection as="div" variant="plain" flush>{slot.folderTree}</InsetSection> : undefined}
      searchConfig={{
        value: search,
        onChange: setSearch,
        placeholder: t('documents.search.placeholder', 'Search documents…'),
        ariaLabel: t('documents.search.ariaLabel', 'Search documents'),
        searchSurface: 'work-order-documents',
        module: 'workOrders',
        resultCount: settled ? filtered.length : undefined,
      }}
      filterBuilder={defs.length > 0
        ? <ListFilterChips defs={defs} values={filters} onChange={setFilters} testId="wo-documents-filter-chips" />
        : undefined}
      groupConfig={{ label: t('documents.group.label', 'Group by'), value: group, onChange: (next) => setGroup(next as typeof group), options: groupOptions }}
      columnsConfig={columnVisibility.columnsConfig}
      exportImport={{
        content: <ExportButton rows={filtered} columns={columns} entity={t('documents.title', 'Documents')} disabled={filtered.length === 0} />,
      }}
      showing={settled ? { shown: filtered.length, total: documents.length } : undefined}
      desktopToolbarTestId="wo-documents-toolbar"
      mobileToolbarTestId="wo-documents-mobile-toolbar"
    >
      {isPending && <ListState variant="loading" shape="table" rows={3} />}
      {isError && <ListState variant="error" title={t('documents.error', 'The documents could not be loaded.')} onRetry={onRetry} />}
      {!isPending && !isError && documents.length === 0 && (
        <ListState variant="empty" icon="doc" title={t('documents.empty', 'No visible documents are linked to this work order yet.')} />
      )}
      {!isPending && !isError && documents.length > 0 && (
        <DataTable<ProjectDocumentRow>
          rows={filtered}
          columns={columns}
          rowKey={(d) => d.id}
          hiddenColumns={columnVisibility.hiddenColumns}
          groupBy={group === 'none' ? undefined : (d) => (group === 'category' ? d.category ?? '—' : d.status ?? '—')}
          tableId="wo-documents"
          state={filtered.length === 0 ? 'empty' : undefined}
          emptyTitle={t('documents.noMatchTitle', 'No documents match these filters.')}
          emptySub={t('documents.noMatchSub', 'Try a different category or clear the search.')}
          emptyAction={{ label: t('documents.clearFilters', 'Clear all filters'), onClick: () => { setSearch(''); setFilters({}); } }}
        />
      )}
      {slot.hiddenInput}
    </ListPage>
    </div>
  );
};

/** Caller-visible work-order documents and cloud folder tree. */
export const DocumentsSection: React.FC<Props> = ({
  workOrderId,
  projectId,
  folderDoc = null,
  documents,
  isPending,
  isError,
  onRetry,
}) => {
  if (workOrderId && projectId) {
    return (
      <WorkOrderDocumentActions
        workOrderId={workOrderId}
        projectId={projectId}
        documents={documents}
        folderDoc={folderDoc}
      >
        {(slot) => <DocumentsBlock documents={documents} isPending={isPending} isError={isError} onRetry={onRetry} slot={slot} />}
      </WorkOrderDocumentActions>
    );
  }
  return <DocumentsBlock documents={documents} isPending={isPending} isError={isError} onRetry={onRetry} slot={EMPTY_SLOT} />;
};

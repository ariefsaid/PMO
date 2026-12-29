import { safeTrack, trackJobStarted } from '@/src/lib/analytics';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { isMicrosoftFolder } from './documentUtils';
import { mapBoundedSettled } from '@/src/lib/pagedRead';
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useDocumentWorkflow } from './useDocumentWorkflow';
import { useDocumentFiles } from './useDocumentFiles';
import { useDocumentMicrosoft } from './useDocumentMicrosoft';
import { DocumentDrawer } from './DocumentDrawer';
import { parsePageParam, useClampPage } from '@/src/hooks/usePageParam';
import { GateNotice } from '@/src/components/blocks/GateNotice';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { usePermission } from '@/src/auth/usePermission';
import { useAuth } from '@/src/auth/useAuth';
import { useDocumentRegisterPage, useDocumentMutations } from '@/src/hooks/useDocuments';
import { useDocumentVerification } from '@/src/hooks/useDocumentVerification';
import { useAssignableProfiles } from '@/src/hooks/useTasks';
import { useRevision } from '@/src/hooks/useRevision';
import { useRecordFolderAction } from '@/src/components/m365/useRecordFolderAction';
import { MicrosoftEntry } from './ProjectDocumentMicrosoft';
import { LinkedDocumentCell } from '@/src/components/m365/LinkedDocumentCell';
import { projectOwner } from '@/src/lib/m365/reference';
import { useDocumentLinkPermissions } from '@/src/components/m365/DocumentLinkPermissions';
import { projectReference, validMicrosoftBrowserUrl, type MicrosoftReferenceInput } from '@/src/lib/m365/reference';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type {
  ProjectDocumentRow,
  DocStatus,
} from '@/src/lib/db/documents';
import { toCsv } from '@/src/lib/export/toCsv';
import { createDocumentRegisterCells } from './documentRegisterCells';
import { buildDocumentRegisterColumns, buildDocumentMobileCardDetails } from './documentRegisterColumns';
import { buildDocumentRowMenu } from './documentRowMenu';
import { DOC_STATUSES } from './documentUtils';
import DocumentsToolbar, { type DocumentAddOption, type DocumentsView } from './DocumentsToolbar';
import { LinkedFolderTree, type FolderTreeRoot } from '@/src/components/m365/LinkedFolderTree';
import DocumentsBulkBar from './DocumentsBulkBar';
import { documentCategoryLabel } from '@/src/lib/documentCategories';
import { DOCUMENT_PAGE_SIZE, documentCategoryNames, documentStatusNames } from '@/src/lib/documents/registerFirstPage';
import DocumentsDialogs, { transitionActionLabel } from './DocumentsDialogs';

import { DataTable, TableFrame, type DataTableSelection, type SortState } from '@/src/components/templates/table';
import { usePageSize } from '@/src/hooks/usePageSize';

export interface DocumentsTabProps {
  projectId: string;
  /** Reports the register row count (null while unavailable) so the parent chrome can badge it. */
  onCountChange?: (count: number | null) => void;
  /** The PROJECT's code (loaded by the parent), used to suggest convention folders in the picker. */
  projectCode?: string | null;
}

/**
 * Per-project DOCUMENT REGISTER with repository-backed metadata, local-file actions, and
 * Microsoft 365 references. List, filter, group, bulk actions and preview share one surface.
 *
 * Status workflow: Draft → Issued → Approved / Rejected → Closed. The Approve/Reject step is
 * SoD-gated (approver ≠ author): the document's author can never approve their own document.
 * Gating reads the REAL JWT role + the current user id; RLS is the enforcement authority.
 *
 * The focused pieces live beside this file: documentRegisterCells, documentRegisterColumns,
 * documentRowMenu, DocumentsToolbar, DocumentsBulkBar and DocumentsDialogs.
 */

// Status pills use the single workflow variant registry. Labels carry the exact state identity.

const DocumentsTab: React.FC<DocumentsTabProps> = ({ projectId, projectCode = null, onCountChange }) => {
  // ENG-12 (partly): the tab showing starts the job; the first preview or download finishes it.
  useEffect(() => { safeTrack(() => trackJobStarted('ENG-12')); }, []);
  const [searchParams, routerSetSearchParams] = useSearchParams();
  // The router's setter changes identity with every address write. The columns depend on callbacks that use it, so
  // they go through one stable setter: a settled search must not rebuild the columns and repaint rows that stay (#2478).
  const latestSetSearchParams = useRef(routerSetSearchParams);
  useEffect(() => { latestSetSearchParams.current = routerSetSearchParams; }, [routerSetSearchParams]);
  const setSearchParams = useCallback<typeof routerSetSearchParams>((...args) => latestSetSearchParams.current(...args), []);
  const { t } = useTranslation('project');
  const may = usePermission();
  const documentLinkPermissions = useDocumentLinkPermissions();
  const { currentUser } = useAuth();
  const { toast } = useToast();
  const { data: orgProfiles } = useAssignableProfiles();
  const { create, update, transition, bulkTransition, refresh, remove, discard, link, unlink } = useDocumentMutations(projectId);
  const { createRevision } = useRevision(projectId);

  // #2079: the search and the three filters live in the address with the page; unknown values keep everything.
  const search = searchParams.get('q') ?? '';
  const deferredSearch = useDeferredValue(search);
  const requestedCategory = searchParams.get('category') ?? '';
  const requestedStatus = searchParams.get('status');
  const statusFilter: DocStatus | '' = DOC_STATUSES.find((status) => status === requestedStatus) ?? '';
  const requestedSource = searchParams.get('source');
  const sourceFilter = requestedSource === 'upload' || requestedSource === 'onedrive' ? requestedSource : '';
  // The register pages 50 a page; the page lives in the address (?page=) like the other lists (#843).
  const page = parsePageParam(searchParams.get('page') ?? '');
  const [pageSize, setPageSize] = usePageSize(DOCUMENT_PAGE_SIZE);
  const setPage = useCallback((next: number, options?: { replace?: boolean }) => {
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      if (next > 1) params.set('page', String(next)); else params.delete('page');
      return params;
    }, { replace: options?.replace ?? false });
  }, [setSearchParams]);
  // A changed search or filter is a different result set: it starts again at page 1.
  const setRegisterFilter = useCallback((key: 'q' | 'category' | 'status' | 'source', value: string) => {
    setSearchParams((current) => {
      const params = new URLSearchParams(current);
      if (value) params.set(key, value); else params.delete(key);
      params.delete('page');
      return params;
    }, { replace: true });
  }, [setSearchParams]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [sort, setSort] = useState<SortState>({ key: 'title', dir: 'asc' });
  const [bulkStatus, setBulkStatus] = useState<DocStatus | ''>('');
  const [pendingBulkStatus, setPendingBulkStatus] = useState<DocStatus | null>(null);
  const [bulkStatusOpen, setBulkStatusOpen] = useState(false);
  const [bulkFailure, setBulkFailure] = useState<{ succeeded: number; failures: Array<{ id: string; title: string; headline: string; detail: string }> } | null>(null);

  // Modal: null = closed; { doc: null } = create; { doc } = edit.
  const [formTarget, setFormTarget] = useState<{ doc: ProjectDocumentRow | null; reference?: MicrosoftReferenceInput } | null>(null);
  const { microsoftEntry, setMicrosoftEntry, unlinkTarget, setUnlinkTarget, latestRevision,
    setLatestRevision, startLatestRevision, onUnlinkConfirm, onSelectReference } = useDocumentMicrosoft(
    documentLinkPermissions, link, unlink, (reference) => setFormTarget({ doc: null, reference }),
  );
  const [deleteTarget, setDeleteTarget] = useState<ProjectDocumentRow | null>(null);
  const [deleteError, setDeleteError] = useState<{ headline: string; detail: string } | null>(null);
  // The selected document lives in URL state so copied register links reopen the same preview.
  const drawerId = searchParams.get('open');
  const [drawerLookupId, setDrawerLookupId] = useState(drawerId);
  const setDrawerDoc = useCallback((doc: ProjectDocumentRow | null) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (doc) next.set('open', doc.id);
      else next.delete('open');
      return next;
    }, { replace: doc === null });
  }, [setSearchParams]);
  const [revisionParent, setRevisionParent] = useState<ProjectDocumentRow | null>(null);
  const [revisionError, setRevisionError] = useState<{ headline: string; detail: string } | null>(null);

  const categoryLabels = useMemo(() => documentCategoryNames(t), [t]);
  const translatedStatuses = useMemo(() => documentStatusNames(t), [t]);
  const viewParam = searchParams.get('documentsView');
  const { data, isPending, isError, refetch } = useDocumentRegisterPage(projectId, {
    page, pageSize, search: deferredSearch, category: requestedCategory, status: statusFilter,
    source: sourceFilter, sortKey: sort.key, sortDirection: sort.dir, grouped: viewParam === 'grouped',
    drawerId: drawerLookupId, categoryLabels, statusLabels: translatedStatuses,
    revisionLabel: t('projectDetail.documents.revLabel', 'Rev'),
  });
  // The register read names every category it holds; a link to one it does not hold drops back to all.
  const unknownCategory = Boolean(requestedCategory && data && !data.categories.includes(requestedCategory));
  useEffect(() => {
    if (unknownCategory) setRegisterFilter('category', '');
  }, [unknownCategory, setRegisterFilter]);
  useEffect(() => {
    onCountChange?.(isPending || isError || data == null ? null : data.registerTotal);
  }, [data, isError, isPending, onCountChange]);

  const currentUserId = currentUser?.id ?? null;
  const canCreate = may('create', 'document');
  const canCreateMicrosoftReference = documentLinkPermissions.projectCreate();
  // General document write-role (Admin·Exec·PM·Finance) — gates the non-author status moves
  // (Issue Draft→Issued, Close Approved→Closed). A-7: the metadata "Edit" action is additionally
  // AUTHOR-scoped (only the author, or Admin break-glass) — computed per row via canEditDoc().
  const canWriteDocs = may('create', 'document');
  const canDelete = may('delete', 'document');
  const canApprove = may('transition', 'documentStatus');

  const { pending, setPending, transitionError, setTransitionError, sodBlocked, setSodBlocked, reviewUnavailableLabel,
    isOwnDocument, statusActions, allowedStatusTargets, onTransitionConfirm } = useDocumentWorkflow({
    canWriteDocs, canApprove, currentUserId, transition,
  });

  // A-7 (rbac-visibility §H): Edit a document = ◆ author. The policy predicate is record-scoped,
  // so pass the row's author_id + the current user. Admin is break-glass (edit is not an SoD
  // axis). RLS/RPC stays the authority; this is FE clarity.
  // One callback per user and role (#2478): the file cell keeps its identity by it.
  const canEditDoc = useCallback((d: ProjectDocumentRow) =>
    may('edit', 'document', { currentUserId, record: { author_id: d.author_id } }), [currentUserId, may]);

  const all = useMemo(() => data?.rows ?? [], [data]);
  const profileNames = useMemo(
    () => new Map<string, string>((orgProfiles ?? []).map((profile) => [profile.id, profile.full_name?.trim() ?? ''] as const)),
    [orgProfiles],
  );
  const categoryName = useCallback((doc: ProjectDocumentRow) =>
    (doc.category?.trim() ? documentCategoryLabel(t, doc.category.trim()) : '') || (isMicrosoftFolder(doc)
      ? t('projectDetail.documents.category.microsoftFolders', 'Microsoft folders')
      : t('projectDetail.documents.category.uncategorized', 'Uncategorized')), [t]);
  const categories = useMemo(
    () => (data?.categories ?? []).map((name) => documentCategoryLabel(t, name)).sort((a, b) => a.localeCompare(b)),
    [data, t],
  );
  const missingCount = data?.missing ?? 0;
  const expiredCount = data?.expired ?? 0;
  const needsActionCount = missingCount + expiredCount;
  const relatedDocuments = useMemo(() => [...all, ...(data?.lineage ?? []), ...(data?.drawer ? [data.drawer] : [])], [all, data]);
  const { fileInputRef, handleFileSelected, createWithFile, resetCreate, handleDownload, openPreview, downloadSelected, drawerFileContent, fileCell } =
    useDocumentFiles(projectId, relatedDocuments, canEditDoc);
  // #3487: a closed add form forgets the entry it saved without a file; the next form creates afresh.
  useEffect(() => { if (!formTarget) resetCreate(); }, [formTarget, resetCreate]);

  const documentsById = useMemo(() => {
    const map = new Map<string, ProjectDocumentRow>();
    relatedDocuments.forEach((doc) => map.set(doc.id, doc));
    return map;
  }, [relatedDocuments]);

  // Page rows can change without changing any revision relationships. Keep the maps used by the
  // column cells stable in that case, so a server-filtered page does not repaint every surviving row.
  const lineageKey = useMemo(() => JSON.stringify([...(data?.lineage ?? [])].sort((a, b) => a.id.localeCompare(b.id))), [data?.lineage]);
  const lineageById = useMemo(() => new Map((data?.lineage ?? []).map((doc) => [doc.id, doc])),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the serialized rows are the content key
    [lineageKey]);
  const revisionRowsKey = useMemo(() => JSON.stringify(Array.from(new Map(relatedDocuments
    .filter((doc) => doc.parent_document_id)
    .map((doc) => [doc.id, doc])).values()).sort((a, b) => a.id.localeCompare(b.id))), [relatedDocuments]);
  const childDocumentsByParentId = useMemo(() => {
    const map = new Map<string, ProjectDocumentRow[]>();
    Array.from(new Map(relatedDocuments.map((doc) => [doc.id, doc])).values()).forEach((doc) => {
      if (doc.parent_document_id) {
        const children = map.get(doc.parent_document_id) ?? [];
        children.push(doc);
        map.set(doc.parent_document_id, children);
      }
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the serialized revision rows are the content key
  }, [revisionRowsKey]);

  useEffect(() => {
    if (!isPending && drawerId && !documentsById.has(drawerId)) setDrawerLookupId(drawerId);
  }, [drawerId, documentsById, isPending]);

  // The Drawer resolves its row against the refreshed register, never a stale copy, so a link,
  // unlink or check landing while it is open is reflected without losing focus or state.
  const drawerDoc = drawerId ? (documentsById.get(drawerId) ?? null) : null;
  const isEarlierRevision = useCallback((doc: ProjectDocumentRow) => childDocumentsByParentId.has(doc.id), [childDocumentsByParentId]);

  // The tree's tops: every linked Microsoft project folder in the register (work-order folders live on their work order).
  const folderRoots = useMemo<FolderTreeRoot[]>(() => (data?.folders ?? []).flatMap((doc) => {
    if (doc.work_order_id) return [];
    const reference = isMicrosoftFolder(doc) ? projectReference(doc) : null;
    return reference ? [{ key: doc.id, title: doc.title, drive_id: reference.drive_id, item_id: reference.item_id, web_url: reference.web_url }] : [];
  }), [data]);
  // A project whose files live in a linked folder opens on that folder (#2806: seeing the files must
  // not need another click); a chosen view, kept in the address, always wins.
  const documentsView: DocumentsView = viewParam === 'register' || viewParam === 'grouped' || viewParam === 'folders'
    ? viewParam
    : folderRoots.length > 0 ? 'folders' : 'register';
  const setDocumentsView = (view: DocumentsView) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set('documentsView', view);
      return next;
    }, { replace: true });
  };
  const setSortBy = (key: string) => setSort((current) => ({
    key,
    dir: current.key === key && current.dir === 'asc' ? 'desc' : 'asc',
  }));
  const pagedRows = all;
  const total = data?.total ?? 0;
  useClampPage(page, isPending ? undefined : total, pageSize, setPage);

  // The register and its open preview share one display-triggered verification batch. Include the
  // live drawer row even when filters hide it, and deduplicate it against the visible register.
  const verificationRows = useMemo(() => {
    const rowsById = new Map(pagedRows.map((doc) => [doc.id, doc] as const));
    if (drawerDoc) rowsById.set(drawerDoc.id, drawerDoc);
    return Array.from(rowsById.values());
  }, [drawerDoc, pagedRows]);
  const verification = useDocumentVerification(projectId, verificationRows, !isError);
  // Keyed by content (#2478): a search changes the page, and with it the array of files that await
  // a check, while the files themselves are often the same. An unchanged set keeps its identity.
  const checkedIds = verification.documentIds.join(',');
  const verificationIds = useMemo(
    () => new Set(verification.documentIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the joined ids are the key
    [checkedIds],
  );
  // `retry` is a new closure on every render and reads the check's current batch. The Microsoft
  // cell below keeps its identity between renders, so its Retry action calls the latest closure.
  const retryVerification = useRef(verification.retry);
  useEffect(() => { retryVerification.current = verification.retry; });
  const verificationChecking = verification.checking;
  const verificationFailed = Boolean(verification.error);

  const state: 'loading' | 'empty' | 'error' | undefined = isPending
    ? 'loading'
    : isError || !data
      ? 'error'
      : (data.registerTotal === 0)
        ? 'empty'
        : undefined;

  const selectionScope = `${currentUser?.org_id ?? ''}:${currentUser?.id ?? ''}:${currentUser?.role ?? ''}:${projectId}`;
  const [selectionCache, setSelectionCache] = useState(() => ({ scope: selectionScope, rows: new Map<string, ProjectDocumentRow>() }));
  useEffect(() => {
    setSelectedIds(new Set());
    setSelectionCache({ scope: selectionScope, rows: new Map() });
  }, [selectionScope]);
  const selectedDocuments = selectionCache.scope === selectionScope ? Array.from(selectedIds).flatMap((id) => {
    const row = all.find((doc) => doc.id === id) ?? selectionCache.rows.get(id);
    return row ? [row] : [];
  }) : [];
  const documentSelection: DataTableSelection<ProjectDocumentRow> = {
    selectedIds,
    onChange: (ids) => {
      setBulkStatus('');
      setBulkFailure(null);
      setSelectionCache((previous) => {
        const next = new Map(previous.scope === selectionScope ? previous.rows : []);
        for (const id of next.keys()) if (!ids.has(id)) next.delete(id);
        all.forEach((doc) => { if (ids.has(doc.id)) next.set(doc.id, doc); });
        return { scope: selectionScope, rows: next };
      });
      setSelectedIds(ids);
    },
    rowLabel: (doc) => t('projectDetail.documents.selectDocument', 'Select {{title}}', { title: doc.title }),
  };

  // #2478: the table repaints a row only while the columns array keeps its identity (the `columns`
  // contract on DataTable). The tab rebuilt its columns in the render body, so every keystroke
  // repainted the 50-row page, deferred search or not. The cells, the Microsoft cell and the
  // columns are each one value until something a cell reads changes.
  const cells = useMemo(
    () => createDocumentRegisterCells({ t, profileNames, currentUserId, fileCell }),
    [t, profileNames, currentUserId, fileCell],
  );
  const { ownerLabel, sourceName, documentHasFile, statusLabels } = cells;
  // A complete Microsoft reference renders through the shared linked-document details in the
  // preview; a row with an incomplete reference remains an ordinary upload/source row.
  const microsoftCell = useMemo<(d: ProjectDocumentRow, compact?: boolean) => React.ReactNode>(() => (d, compact = false) => {
    const reference = projectReference(d);
    return reference ? (
      <LinkedDocumentCell
        reference={reference}
        title={d.title}
        owner={projectOwner(d)}
        compact={compact}
        verification={verificationIds.has(d.id) ? {
          checking: verificationChecking,
          failed: verificationFailed,
          retry: () => retryVerification.current(isError ? [d] : undefined),
        } : undefined}
      />
    ) : null;
  }, [isError, retryVerification, verificationChecking, verificationFailed, verificationIds]);
  // The File column appears only when a visible row can carry a file. The builder takes that one
  // answer, not the filtered list: a search changes the list on every deferred commit.
  const hasFileColumn = useMemo(() => pagedRows.some(documentHasFile), [pagedRows, documentHasFile]);
  const columns = useMemo(
    () => buildDocumentRegisterColumns({
      t, documentsById: lineageById, childDocumentsByParentId, setDrawerDoc, categoryName, hasFileColumn, cells, microsoftCell,
    }),
    [t, lineageById, childDocumentsByParentId, setDrawerDoc, categoryName, hasFileColumn, cells, microsoftCell],
  );
  const mobileCardDetails = buildDocumentMobileCardDetails({ categoryName, cells, microsoftCell, canEditDoc });

  const projectHasFolder = (data?.folders.length ?? 0) > 0;
  const folder = useRecordFolderAction({
    target: { kind: 'project', id: projectId },
    hasFolder: projectHasFolder,
    onChooseExisting: () => { if (canCreateMicrosoftReference) setMicrosoftEntry({ kind: 'create' }); },
  });
  // Every way to add a document sits inside the tab's one "Add document" control.
  const addOptions: DocumentAddOption[] = [
    ...(canCreate ? [{
      key: 'upload',
      label: t('projectDetail.documents.add.upload', 'Upload a document'),
      onSelect: () => setFormTarget({ doc: null }),
    }] : []),
    ...(canCreateMicrosoftReference ? [{
      key: 'link',
      label: t('m365Documents.link', 'Link from Microsoft 365'),
      onSelect: () => setMicrosoftEntry({ kind: 'create' }),
    }] : []),
    ...(folder.allowed && !projectHasFolder ? [{
      key: 'folder',
      label: folder.pending ? t('projectDetail.documents.add.folderPending', 'Creating folder…') : folder.label,
      onSelect: () => { void folder.start(); },
      disabled: !folder.canStart,
    }] : []),
  ];
  const selectedDocumentsHaveFile = selectedDocuments.some(documentHasFile);

  const bulkStatusTargets = selectedDocuments.length > 0
    ? allowedStatusTargets(selectedDocuments[0]).filter((target) =>
        selectedDocuments.every((doc) => allowedStatusTargets(doc).includes(target)),
      )
    : [];

  const copyDocumentLink = async (doc: ProjectDocumentRow) => {
    try {
      const linkUrl = new URL(window.location.href);
      linkUrl.searchParams.set('open', doc.id);
      if (!linkUrl.searchParams.has('documentsView')) linkUrl.searchParams.set('documentsView', 'register');
      await navigator.clipboard.writeText(linkUrl.toString());
      toast(t('projectDetail.documents.toast.linkCopied', 'Document link copied'), doc.title, 'success');
    } catch {
      toast(
        t('projectDetail.documents.toast.linkCopyFailedTitle', 'Could not copy document link'),
        t('projectDetail.documents.toast.linkCopyFailed', 'Check browser clipboard access and try again.'),
        'warning',
      );
    }
  };

  const rowMenu = buildDocumentRowMenu({
    t, openPreview, handleDownload, canEditDoc, canWriteDocs, canDelete, canCreateMicrosoftReference,
    documentLinkPermissions, statusActions, startLatestRevision, copyDocumentLink,
    setFormTarget, setMicrosoftEntry, setUnlinkTarget, setRevisionParent, setDeleteTarget,
  });

  const onBulkStatusConfirm = async () => {
    if (!pendingBulkStatus) return;
    setBulkFailure(null);
    const targets = selectedDocuments.filter((doc) => allowedStatusTargets(doc).includes(pendingBulkStatus));
    const results = await mapBoundedSettled(targets, 5, (doc) => bulkTransition.mutateAsync({ id: doc.id, status: pendingBulkStatus }));
    if (targets.length > 0) void refresh();
    const failures: Array<{ doc: ProjectDocumentRow; error: unknown }> = [];
    results.forEach((r, i) => { if (r.status === 'rejected') failures.push({ doc: targets[i], error: r.reason }); });
    const succeeded = targets.length - failures.length;
    setBulkStatus('');
    setBulkStatusOpen(false);
    if (succeeded > 0) {
      toast(
        t('projectDetail.documents.bulk.statusUpdated', 'Status updated for {{count}} documents', { count: succeeded }),
        transitionActionLabel(pendingBulkStatus, t),
        'success',
      );
    }
    if (failures.length > 0) {
      const { headline, detail } = classifyMutationError(failures[0].error);
      const visibleFailures = failures.map(({ doc, error }) => {
        const classified = classifyMutationError(error, undefined, { suppressCapture: true });
        return { id: doc.id, title: doc.title, headline: classified.headline, detail: classified.detail };
      });
      setSelectedIds(new Set(failures.map(({ doc }) => doc.id)));
      setBulkFailure({ succeeded, failures: visibleFailures });
      toast(
        t('projectDetail.documents.bulk.statusFailed', 'Some documents could not be updated'),
        visibleFailures.map((failure) => `${failure.title}: ${failure.detail || failure.headline}`).join(' · ') || detail || headline,
        'warning',
      );
    } else {
      setPendingBulkStatus(null);
      setSelectedIds(new Set());
      setBulkFailure(null);
    }
  };

  const exportSelectedRegister = () => {
    const table = {
      header: [
        t('projectDetail.documents.column.document', 'Document'),
        t('projectDetail.documents.column.code', 'Code'),
        t('projectDetail.documents.column.category', 'Category'),
        t('projectDetail.documents.column.revision', 'Revision'),
        t('projectDetail.documents.column.status', 'Status'),
        t('projectDetail.documents.column.source', 'Source'),
        t('projectDetail.documents.column.owner', 'Owner'),
        t('projectDetail.documents.column.documentDate', 'Document date'),
      ],
      body: selectedDocuments.map((doc) => [
        doc.title,
        doc.code ?? '',
        categoryName(doc),
        doc.revision ?? '',
        isMicrosoftFolder(doc) ? '' : String(doc.status),
        sourceName(doc),
        ownerLabel(doc),
        doc.doc_date ?? '',
      ]),
    };
    const url = URL.createObjectURL(new Blob([toCsv(table)], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `project-${projectId}-document-register.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const onDeleteConfirm = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteError(null);
    try {
      await remove.mutateAsync(target.id);
      toast(t('projectDetail.documents.toast.deleted', 'Document deleted'), target.title, 'success');
      setDeleteTarget(null);
      setDeleteError(null);
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      setDeleteError({ headline, detail });
      toast(headline, detail, 'warning');
    }
  };

  const handleCreateRevision = (data: { title: string; code: string; category: string; revision: string; doc_date: string; microsoft?: MicrosoftReferenceInput }) => {
    const parent = latestRevision?.parent ?? revisionParent;
    if (!parent || (data.microsoft && !documentLinkPermissions.projectCreate())) return;
    setRevisionError(null);
    createRevision.mutate(
      { parentId: parent.id, ...data },
      {
        onSuccess: () => {
          toast(
            t('projectDetail.documents.toast.revisionCreated', 'Revision created'),
            `${parent.title} ${t('projectDetail.documents.revLabel', 'Rev')} ${data.revision}`,
            'success',
          );
          setRevisionParent(null);
          setLatestRevision(null);
        },
        onError: (err) => {
          const { headline, detail } = classifyMutationError(err);
          setRevisionError({ headline, detail });
          toast(headline, detail, 'warning');
        },
      },
    );
  };

  const previewParentDoc = drawerDoc?.parent_document_id ? documentsById.get(drawerDoc.parent_document_id) ?? null : null;
  const previewChildDocs = drawerDoc && isEarlierRevision(drawerDoc) ? childDocumentsByParentId.get(drawerDoc.id) ?? [] : [];
  const previewTransitions = drawerDoc ? statusActions(drawerDoc).filter((action) => action.label !== reviewUnavailableLabel) : [];
  const previewSodBlocked = Boolean(drawerDoc && drawerDoc.status === 'Issued' && canApprove && isOwnDocument(drawerDoc));
  const previewCanEdit = Boolean(drawerDoc && canEditDoc(drawerDoc) && drawerDoc.status !== 'Closed' && drawerDoc.status !== 'Superseded');
  const previewSharePointUrl = drawerDoc ? projectReference(drawerDoc)?.web_url ?? null : null;
  const safePreviewSharePointUrl = previewSharePointUrl && validMicrosoftBrowserUrl(previewSharePointUrl)
    ? previewSharePointUrl
    : null;
  const editPreview = () => {
    if (!drawerDoc) return;
    const doc = drawerDoc;
    setDrawerDoc(null);
    setFormTarget({ doc });
  };
  const deletePreview = () => {
    if (!drawerDoc) return;
    const doc = drawerDoc;
    setDrawerDoc(null);
    setDeleteTarget(doc);
  };

  return (
    <>
    <ListPage embedded hideHeader title={t('projectDetail.documents.title', 'Documents')}>
    <div className="min-w-0">
      {microsoftEntry && (
        <MicrosoftEntry code={projectCode} onClose={() => setMicrosoftEntry(null)} onSelect={onSelectReference} />
      )}

      {/* SoD block (approver = author): persistent inline reason for a hidden Approve/Reject. */}
      {sodBlocked && (
        <GateNotice variant="blocked" className="mb-3.5" data-testid="document-sod-gate">
          <div>
            {t('projectDetail.documents.sod.ownDocument', "You can't approve your own document")}{' '}
            (<b className="font-semibold">{sodBlocked.title}</b>).{' '}
            {t(
              'projectDetail.documents.sod.explanation',
              'Approving a document is a segregation-of-duties step, so a different reviewer must approve or reject it.',
            )}
            <div className="mt-2.5">
              <Button variant="ghost" size="sm" onClick={() => setSodBlocked(null)}>
                {t('projectDetail.documents.dismiss', 'Dismiss')}
              </Button>
            </div>
          </div>
        </GateNotice>
      )}

      {needsActionCount > 0 && (
        <GateNotice variant="blocked" className="mb-3.5" data-testid="documents-action-banner">
          {t('projectDetail.documents.needsAction', '{{count}} documents need action · {{missing}} missing · {{expired}} expired', {
            count: needsActionCount,
            missing: missingCount,
            expired: expiredCount,
          })}
        </GateNotice>
      )}

      {/* The folder step's progress, result and remedy (it is started from the Add document menu). */}
      {folder.allowed && (
        <div data-testid="record-folder-action" className={folder.hasNotice ? 'mb-3 min-w-0 space-y-2' : 'contents'}>
          {folder.outcome}
          {folder.remedies && <div className="flex flex-wrap items-center gap-2">{folder.remedies}</div>}
          {folder.reconnectError}
        </div>
      )}

      {/* Selection actions and their failure report sit above the assembly, so the assembly stays one
          unbroken surface (toolbar seamed to its rows) whatever the selection is. */}
      {bulkFailure && <StatusNotice tone="error" subtle role="alert" className="mb-3">
        {bulkFailure.succeeded > 0 && <p>{t('projectDetail.documents.bulk.partialSuccess', 'Updated {{count}} document(s). Failed documents remain selected for retry.', { count: bulkFailure.succeeded })}</p>}
        <ul className="list-disc space-y-1 pl-5">{bulkFailure.failures.map((failure) => <li key={failure.id}>{failure.title}: {failure.headline}{failure.detail ? `. ${failure.detail}` : ''}</li>)}</ul>
      </StatusNotice>}

      {selectedDocuments.length > 0 && (
        <DocumentsBulkBar
          selectedCount={selectedDocuments.length}
          selectedDocumentsHaveFile={selectedDocumentsHaveFile}
          onDownloadSelected={() => void downloadSelected(selectedDocuments)}
          bulkStatus={bulkStatus}
          setBulkStatus={setBulkStatus}
          bulkStatusTargets={bulkStatusTargets}
          statusLabels={statusLabels}
          bulkStatusOpen={bulkStatusOpen}
          setBulkStatusOpen={setBulkStatusOpen}
          onReviewStatus={() => { setBulkFailure(null); setPendingBulkStatus(bulkStatus as DocStatus); }}
          onExportSelected={exportSelectedRegister}
          onClearSelection={() => { setSelectedIds(new Set()); setBulkStatus(''); setBulkStatusOpen(false); }}
        />
      )}

      {/* One card assembly (DESIGN.md §3): the register toolbar seams to the rows below it, so the
          filters and the register read as one surface in every state, like the record's other tabs. */}
      <div className="min-w-0" data-testid="documents-register-assembly">
        <DocumentsToolbar
          search={search}
          setSearch={(value) => setRegisterFilter('q', value)}
          categories={categories}
          categoryFilter={requestedCategory && documentCategoryLabel(t, requestedCategory)}
          // The address keeps the stored name, so a shared link works in either language.
          setCategoryFilter={(label) => setRegisterFilter('category', data?.categories.find((name) => documentCategoryLabel(t, name) === label) ?? '')}
          statusFilter={statusFilter}
          setStatusFilter={(value) => setRegisterFilter('status', value)}
          sourceFilter={sourceFilter}
          setSourceFilter={(value) => setRegisterFilter('source', value)}
          documentsView={documentsView}
          setDocumentsView={setDocumentsView}
          addOptions={addOptions}
        />

        {state === 'loading' && (
          <TableFrame>
            <ListState variant="loading" rows={5} />
          </TableFrame>
        )}

        {state === 'error' && (
          // The error alert brings its own destructive boundary (ListState), so it is not nested in
          // a second frame; it sits under the assembly header as its own block.
          <ListState
            variant="error"
            title={t('projectDetail.documents.errorTitle', 'Documents could not be loaded.')}
            sub={t(
              'projectDetail.documents.errorSub',
              'The request failed. Check your connection and try again.',
            )}
            onRetry={() => refetch()}
          />
        )}

        {documentsView === 'folders' && (state === undefined || state === 'empty') && (
          <TableFrame clip data-testid="documents-folder-tree">
            {folderRoots.length > 0 ? <LinkedFolderTree roots={folderRoots} /> : (
              // No linked folder: what is absent and the one control that fixes it (the same step as
              // the Add document menu's link option), on the heading's left edge.
              <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-4">
                <span className="min-w-0 text-control text-muted-foreground">{t('projectDetail.documents.folders.none', 'No Microsoft folder is linked to this project.')}</span>
                {canCreateMicrosoftReference && (
                  <Button variant="outline" size="sm" onClick={() => setMicrosoftEntry({ kind: 'create' })}>
                    {t('m365Documents.link', 'Link from Microsoft 365')}
                  </Button>
                )}
              </div>
            )}
          </TableFrame>
        )}

        {documentsView !== 'folders' && state === 'empty' && (
          // The empty register is one row in the same card, where the first row would be: what is
          // missing and how to start, on the heading's left edge. No second Add control (the toolbar's
          // is the one), no centred block floating in the card.
          <TableFrame className="px-4 py-4" data-testid="documents-register-empty">
            <p className="text-control text-muted-foreground">{t('projectDetail.documents.emptyTitle', 'No documents yet')}</p>
          </TableFrame>
        )}

        {documentsView !== 'folders' && state === undefined && (
          <TableFrame clip>
          <DataTable<ProjectDocumentRow>
            embedded
            rows={pagedRows}
            total={total}
            pagination={{ page, pageSize, onPageChange: setPage, onPageSizeChange: setPageSize }}
            columns={columns}
            rowKey={(d) => d.id}
            selection={documentSelection}
            onActivate={(d) => setDrawerDoc(d)}
            rowMenu={rowMenu}
            selectedKey={drawerDoc?.id}
            sort={sort}
            onSort={setSortBy}
            groupBy={documentsView === 'grouped' ? categoryName : undefined}
            state={total === 0 ? 'empty' : undefined}
            mobileCardDetails={mobileCardDetails}
            emptyTitle={t('projectDetail.documents.noSearchMatch', 'No documents match your search')}
            emptySub={t('projectDetail.documents.noSearchMatchSub', 'Try a different title, code, or category.')}
            tableId="project-detail-tabs-documentstab-table"
          />
          </TableFrame>
        )}
      </div>
    </div>
    </ListPage>

      {drawerDoc && (
        <DocumentDrawer
          doc={drawerDoc}
          parentDoc={previewParentDoc}
          childDocs={previewChildDocs}
          transitions={previewTransitions}
          sodBlocked={previewSodBlocked}
          fileContent={drawerFileContent(drawerDoc)}
          hasFile={Boolean(drawerDoc.file_path)}
          sharePointUrl={safePreviewSharePointUrl}
          fullRecordHref={`/projects/${projectId}/documents`}
          canEdit={previewCanEdit}
          canDelete={canDelete}
          nestedOpen={!!pending}
          onClose={() => setDrawerDoc(null)}
          onEdit={editPreview}
          onDelete={deletePreview}
          onDownload={() => void handleDownload(drawerDoc)}
          onView={documentHasFile(drawerDoc) ? () => openPreview(drawerDoc) : undefined}
          onViewDocument={setDrawerDoc}
          microsoftFile={microsoftCell(drawerDoc)}
        />
      )}

      <DocumentsDialogs
        formTarget={formTarget}
        setFormTarget={setFormTarget}
        canCreateMicrosoftReference={canCreateMicrosoftReference}
        onCreateDocument={async (input, file) => {
          const reference = formTarget?.reference;
          if (reference && !documentLinkPermissions.projectCreate()) {
            throw Object.assign(new Error('View-only session'), { code: '42501' });
          }
          // One INSERT carries the reference (no empty intermediate row).
          // Q2 / #3487 / F3: not "added" until its file has landed; a failure takes the entry away again
          // (when the database allows it) and keeps the form open with the typed details for a retry.
          if (!(await createWithFile(
            () => create.mutateAsync(reference ? { ...input, source: 'onedrive', microsoft: reference } : input),
            file,
            (id) => discard.mutateAsync(id),
          ))) return;
          toast(t('projectDetail.documents.toast.added', 'Document added'), input.title, 'success');
          setFormTarget(null);
        }}
        onUpdateDocument={async (id, input) => {
          // A category change moves the whole revision lineage together (FR-DCV-009), so it goes through the re-file step.
          const current = all.find((d) => d.id === id);
          const refileTo = input.category_id && current && input.category_id !== current.category_id ? input.category_id : undefined;
          await update.mutateAsync(refileTo ? { id, input: { ...input, category: current?.category ?? input.category, category_id: undefined }, refileTo } : { id, input });
          toast(t('projectDetail.documents.toast.updated', 'Document updated'), input.title, 'success');
          setFormTarget(null);
        }}
        onDocumentError={(err) => {
          const { headline, detail } = classifyMutationError(err);
          toast(headline, detail, 'warning');
        }}
        onChangeReference={canCreateMicrosoftReference ? () => { setFormTarget(null); setMicrosoftEntry({ kind: 'create' }); } : undefined}
        fileInputRef={fileInputRef}
        onFileSelected={handleFileSelected}
        revisionTarget={latestRevision}
        revisionParent={revisionParent}
        onCreateRevision={handleCreateRevision}
        revisionLoading={createRevision.isPending}
        revisionError={revisionError}
        onRevisionClose={() => { setRevisionParent(null); setLatestRevision(null); setRevisionError(null); }}
        unlinkTarget={unlinkTarget}
        onUnlinkConfirm={onUnlinkConfirm}
        onUnlinkClose={() => setUnlinkTarget(null)}
        unlink={unlink}
        pending={pending}
        transitionError={transitionError}
        onTransitionConfirm={onTransitionConfirm}
        onTransitionCancel={() => { setPending(null); setTransitionError(null); }}
        transitionLoading={transition.isPending}
        pendingBulkStatus={pendingBulkStatus}
        bulkFailure={bulkFailure}
        onBulkStatusConfirm={() => void onBulkStatusConfirm()}
        onBulkStatusCancel={() => setPendingBulkStatus(null)}
        bulkSelectedCount={selectedDocuments.length}
        deleteTarget={deleteTarget}
        deleteError={deleteError}
        onDeleteConfirm={() => void onDeleteConfirm()}
        onDeleteCancel={() => { setDeleteTarget(null); setDeleteError(null); }}
        deleteLoading={remove.isPending}
      />
    </>
  );
};

export default DocumentsTab;

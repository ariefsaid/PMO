import { safeTrack, trackJobDone } from '@/src/lib/analytics';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/src/components/blocks/Toast';
import { FileCell } from '@/src/components/FileCell';
import { useFileUpload } from '@/src/hooks/useFileUpload';
import { useUploadDestination } from '@/src/hooks/useUploadDestination';
import { validateFile } from '@/src/lib/validateFile';
import { repositories } from '@/src/lib/repositories';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { projectReference, validMicrosoftBrowserUrl } from '@/src/lib/m365/reference';
import { useViewerOnDemand } from '@/src/components/documents/viewerContext';
import { projectRegisterTarget } from '@/src/components/documents/targets/projectRegister';
import type { ProjectDocumentRow } from '@/src/lib/db/documents';
import { statusLabel } from '@/src/lib/status/statusMap';
import { isMicrosoftFolder } from './documentUtils';

export function useDocumentFiles(
  projectId: string,
  all: ProjectDocumentRow[],
  canEditDoc: (doc: ProjectDocumentRow) => boolean,
  options?: { workOrderId?: string; hasFolder?: boolean },
) {
  const { t } = useTranslation('project');
  const { toast } = useToast();
  const viewer = useViewerOnDemand();
  const destination = useUploadDestination();
  const { upload, progress, uploadErrors, cancelUpload, clearUploadError } = useFileUpload(projectId);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [activeFileDoc, setActiveFileDoc] = useState<{ docId: string; mode: 'upload' | 'replace' } | null>(null);
  const [clientUploadErrors, setClientUploadErrors] = useState<Record<string, string>>({});
  const removeClientUploadError = (docId: string) => {
    setClientUploadErrors((prev) => {
      const next = { ...prev };
      delete next[docId];
      return next;
    });
  };

  const clearAnyUploadError = (docId: string) => {
    removeClientUploadError(docId);
    clearUploadError(docId);
  };

  // The destination resolution read ONCE for every dispatch (the chooser pick and the add form's attach),
  // so the two paths cannot drift into different destinations again.
  const destinationWhere = destination.kind === 'microsoft' ? 'microsoft' : 'private';

  /** One dispatch for every document-file pick (#3152 / quality Q1): a refused or unplaceable file
   * always says why, out loud — it never lands silently. Resolves `true` only when the upload was
   * actually dispatched and landed; a failed upload stays classified on the row's file cell. */
  /** True when the file may be stored now; otherwise says why, out loud. */
  const canStore = (file: File): boolean => {
    const validation = validateFile(file);
    if (!validation.ok) {
      toast(validation.message ?? t('projectDetail.documents.fileValidationFailed', 'File validation failed'), undefined, 'warning');
      return false;
    }
    // The destination can turn unknown while a chooser or the add form is open: never fall back to private storage on a guess.
    if (destination.kind === 'unknown') {
      toast(t('projectDetail.documents.uploadDestinationUnknown', 'Could not tell where to store files yet. Wait a moment and try again.'), undefined, 'warning');
      return false;
    }
    return true;
  };

  const dispatchUpload = (docId: string, file: File, oldPath: string | null): Promise<boolean> => {
    if (!canStore(file)) return Promise.resolve(false);
    return upload.mutateAsync({
      docId,
      file,
      destination: destinationWhere,
      oldPath,
      ...(options?.workOrderId ? { workOrderId: options.workOrderId, hasRecordFolder: Boolean(options.hasFolder) } : {}),
    }).then(() => true).catch(() => false);
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeFileDoc) return;

    const target = all.find((doc) => doc.id === activeFileDoc.docId);
    if (!target || target.status !== 'Draft' || !canEditDoc(target)) {
      if (fileInputRef.current) fileInputRef.current.value = '';
      setActiveFileDoc(null);
      // #3152: a refused pick says why instead of doing nothing.
      toast(t('projectDetail.documents.uploadNotAllowed', 'Could not attach the file: this document can no longer take one, or you may not change it.'), undefined, 'warning');
      return;
    }
    clearAnyUploadError(activeFileDoc.docId);
    const validation = validateFile(file);
    if (!validation.ok) {
      setClientUploadErrors((prev) => ({
        ...prev,
        [activeFileDoc.docId]:
          validation.message ??
          t('projectDetail.documents.fileValidationFailed', 'File validation failed'),
      }));
      if (fileInputRef.current) fileInputRef.current.value = '';
      setActiveFileDoc(null);
      return;
    }

    // The destination can turn unknown while the chooser is open: dispatchUpload refuses out loud and never guesses.
    void dispatchUpload(activeFileDoc.docId, file, target.file_path);

    if (fileInputRef.current) fileInputRef.current.value = '';
    setActiveFileDoc(null);
  };

  /** #3124: attach the file picked in the add form to the row just created (no chooser, no draft left empty).
   * Quality Q1/Q2: the attach refuses out loud (never silently) and the promise settles only when the
   * file landed or was refused, so the caller cannot announce success before the file is there. */
  const uploadNewFile = (docId: string, file: File): Promise<boolean> => dispatchUpload(docId, file, null);

  /** #3487/F3: the add form's create and attach as one step. A file that cannot be stored is refused before
   * any row exists. When the upload fails after the create, `discard` takes that just-created entry away
   * again, so a failed upload leaves no empty Draft behind and the form's details are retried onto a new
   * entry. If the database refuses the discard, the entry is kept and the next try in the same dialog
   * uploads to it, so a retry never makes a second row. Call
   * `resetCreate` when the dialog closes. */
  const savedWithoutFile = useRef<string | null>(null);
  const createWithFile = async (
    create: () => Promise<{ id: string }>,
    file?: File,
    discard?: (id: string) => Promise<unknown>,
  ): Promise<boolean> => {
    if (file && !canStore(file)) return false;
    const id = savedWithoutFile.current ?? (await create()).id;
    if (file && !(await uploadNewFile(id, file))) {
      const removed = discard ? await discard(id).then(() => true).catch(() => false) : false;
      if (removed) {
        savedWithoutFile.current = null;
        toast(t('projectDetail.documents.uploadFailedNothingAdded', 'The file upload failed, so no document was added. Your details and file are still here: click Add document to try again.'), undefined, 'warning');
      } else {
        savedWithoutFile.current = id;
        toast(t('projectDetail.documents.savedWithoutFile', 'The document was saved without its file. Click Add document again to retry the upload.'), undefined, 'warning');
      }
      return false;
    }
    savedWithoutFile.current = null;
    return true;
  };
  const resetCreate = useCallback(() => { savedWithoutFile.current = null; }, []);

  const handleUploadClick = (docId: string) => {
    const doc = all.find((item) => item.id === docId);
    if (!doc || doc.status !== 'Draft' || !canEditDoc(doc) || destination.kind === 'unknown') return;
    clearAnyUploadError(docId);
    setActiveFileDoc({ docId, mode: 'upload' });
    fileInputRef.current?.click();
  };

  const handleReplaceClick = (docId: string) => {
    const doc = all.find((item) => item.id === docId);
    if (!doc || doc.status !== 'Draft' || !canEditDoc(doc) || destination.kind === 'unknown') return;
    clearAnyUploadError(docId);
    setActiveFileDoc({ docId, mode: 'replace' });
    fileInputRef.current?.click();
  };

  const handleDownload = async (doc: ProjectDocumentRow) => {
    if (!doc.file_path) return;
    try {
      const url = await repositories.document.getSignedUrl(doc.file_path, { download: true });
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.file_path.split('/').pop() || 'file';
      a.click();
      safeTrack(() => trackJobDone('ENG-12'));
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };

  /** FR-001: one dialog viewer for a stored file and for a Microsoft reference alike. */
  const openPreview = (doc: ProjectDocumentRow) => {
    // The viewer names the revision and status it shows, so the reader knows which version this is.
    const detail = isMicrosoftFolder(doc) ? undefined : [
      doc.revision ? `${t('projectDetail.documents.revLabel', 'Rev')} ${doc.revision}` : null,
      statusLabel('document', doc.status, t),
    ].filter(Boolean).join(' · ');
    const target = projectRegisterTarget(doc, (path, opts) => repositories.document.getSignedUrl(path, opts), detail);
    if (target) { safeTrack(() => trackJobDone('ENG-12')); viewer.open(target); return; }
    if (projectReference(doc)?.web_url) toast(t('m365Documents.cell.openRefused', 'This Microsoft link cannot be opened.'), undefined, 'warning');
  };

  const downloadSelected = async (selectedDocuments: ProjectDocumentRow[]) => {
    selectedDocuments.forEach((doc) => {
      const url = !doc.file_path ? projectReference(doc)?.web_url : null;
      if (url && validMicrosoftBrowserUrl(url)) window.open(url, '_blank', 'noopener,noreferrer');
    });
    for (const doc of selectedDocuments.filter((item) => Boolean(item.file_path))) await handleDownload(doc);
  };

  // C4: the drawer shows a File field only when there is a file, a Draft to upload to, an upload in flight or an error.
  const drawerFileContent = (doc: ProjectDocumentRow) => (doc.source !== 'onedrive'
    && (doc.file_path || doc.status === 'Draft' || progress[doc.id] != null || clientUploadErrors[doc.id] || uploadErrors[doc.id]) ? fileCell(doc) : undefined);
  // #2478: the register repaints a row only when its data or the column closures change, so the
  // file cell is ONE function while what it paints is the same. The upload progress, both error
  // maps, the edit gate and the destination are its dependencies: a change to any of them is a new
  // cell, and the rows that carry it repaint.
  // The handlers are read through a ref when a person clicks. A cell that kept its identity would
  // otherwise hold an old copy of the register's handlers.
  const fileActions = useRef({ handleUploadClick, handleReplaceClick, handleDownload, openPreview, clearAnyUploadError });
  useEffect(() => {
    fileActions.current = { handleUploadClick, handleReplaceClick, handleDownload, openPreview, clearAnyUploadError };
  });
  const destinationKind = destination.kind;
  const fileCell = useMemo(() => (doc: ProjectDocumentRow) => {
    if (doc.source === 'onedrive') return <span className="text-muted-foreground">{'—'}</span>;
    return (
      <FileCell
        status={String(doc.status)}
        filePath={doc.file_path}
        title={doc.title}
        uploadProgress={progress[doc.id] ?? null}
        uploadError={clientUploadErrors[doc.id] ?? uploadErrors[doc.id]?.message ?? null}
        onUpload={doc.status === 'Draft' && canEditDoc(doc) && destinationKind !== 'unknown' ? () => fileActions.current.handleUploadClick(doc.id) : undefined}
        onReplace={doc.status === 'Draft' && canEditDoc(doc) && destinationKind !== 'unknown' ? () => fileActions.current.handleReplaceClick(doc.id) : undefined}
        onCancelUpload={progress[doc.id] != null ? () => cancelUpload(doc.id) : undefined}
        onRemoveError={clientUploadErrors[doc.id] || uploadErrors[doc.id] ? () => fileActions.current.clearAnyUploadError(doc.id) : undefined}
        onDownload={doc.file_path ? () => void fileActions.current.handleDownload(doc) : undefined}
        onPreview={doc.file_path ? () => fileActions.current.openPreview(doc) : undefined}
      />
    );
  }, [canEditDoc, cancelUpload, clientUploadErrors, destinationKind, progress, uploadErrors]);

  return { fileInputRef, handleFileSelected, createWithFile, resetCreate, handleDownload, openPreview, downloadSelected, drawerFileContent, fileCell };
}

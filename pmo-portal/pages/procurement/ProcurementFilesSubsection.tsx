import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { useProcurementFiles } from '@/src/hooks/useProcurementFiles';
import { FILE_INPUT_ACCEPT, VIEWABLE_EXTENSIONS } from '@/src/lib/fileConstants';
import { procurementFileName, procurementFileTarget } from '@/src/components/documents/targets/procurement';
import { useViewerOnDemand } from '@/src/components/documents/viewerContext';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { UploadFailure } from '@/src/lib/m365/uploadClient';
import type { ProcPhase, ProcurementFileRow } from '@/src/lib/db/procurementFiles';

// ---------------------------------------------------------------------------
// ProcurementFilesSubsection — many files per procurement PHASE row (ADR-0023).
// A compact attachment list under a quotation / GR / VI row: writers upload + soft-archive
// (ConfirmDialog), everyone reads/downloads (signed URL). Token-pure (DESIGN.md), no raw
// hex/px. RLS (migration 0028) is the enforcement authority; `canWrite` is UX-only.
// ---------------------------------------------------------------------------

export interface ProcurementFilesSubsectionProps {
  phase: ProcPhase;
  /** The phase parent id (quotation_id / receipt_id / invoice_id). */
  parentId: string;
  /** The owning procurement id — used for storage path + query invalidation. */
  procurementId: string;
  /** Whether write affordances (upload/archive) are shown. UX gate; RLS is authoritative. */
  canWrite: boolean;
  canRemove?: boolean;
  /** Current user id stamped onto new file rows (who uploaded). */
  uploadedById: string | null;
  /**
   * The row's files as already embedded by the procurement detail query. When given, no per-row
   * list query runs (one detail read serves every row); archived rows are hidden here.
   */
  files?: EmbeddedProcurementFile[];
  /** With `files`: the caller's own read of them has not landed yet / failed (shows the same states a per-row read did). */
  loading?: boolean;
  failed?: boolean;
  /** Inside a table column already headed "Attachments", omit the repeated label and top divider. */
  hideHeading?: boolean;
  /** The entry holding this section is closed: show the attach control but start no read (the destination) until it opens. */
  deferReads?: boolean;
}

export type EmbeddedProcurementFile = Pick<ProcurementFileRow, 'id' | 'title' | 'file_path' | 'archived_at'> &
  Partial<Pick<ProcurementFileRow, 'source' | 'ms_web_url' | 'ms_item_name'>>;

function filename(path: string | null): string {
  if (!path) return 'file';
  const parts = path.split('/');
  return parts[parts.length - 1] || 'file';
}

const sharePointBacked = (f: EmbeddedProcurementFile) => f.source === 'onedrive' && !!f.ms_web_url;

function getExtension(path: string): string {
  const lastDot = path.lastIndexOf('.');
  return lastDot >= 0 ? path.slice(lastDot).toLowerCase() : '';
}

function isPreviewable(path: string | null): boolean {
  return path != null && (VIEWABLE_EXTENSIONS as readonly string[]).includes(getExtension(path));
}

export const ProcurementFilesSubsection: React.FC<ProcurementFilesSubsectionProps> = ({
  phase,
  parentId,
  procurementId,
  canWrite,
  canRemove = canWrite,
  uploadedById,
  files: embedded,
  loading,
  failed,
  hideHeading = false,
  deferReads = false,
}) => {
  const { t } = useTranslation('procurementRecord');
  const { toast } = useToast();
  const viewer = useViewerOnDemand();
  const { list, upload, archive, download, progress, uploadError, clearUploadError, uploadDisabled } =
    useProcurementFiles(phase, parentId, procurementId, uploadedById, {
      list: embedded === undefined,
      destination: !deferReads,
    });
  const inputRef = useRef<HTMLInputElement>(null);
  const [pendingArchive, setPendingArchive] = useState<EmbeddedProcurementFile | null>(null);

  const files: EmbeddedProcurementFile[] = embedded
    ? embedded.filter((f) => f.archived_at == null)
    : (list.data ?? []);
  const listPending = embedded === undefined ? list.isPending : Boolean(loading);
  const listError = embedded === undefined ? list.isError : Boolean(failed);
  const uploading = progress != null;

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-picking the same file
    if (!file) return;
    clearUploadError();
    upload.mutate(
      { file },
      {
        onSuccess: () => toast(t('files.attached', 'File attached'), file.name, 'success'),
        onError: (err: unknown) => {
          if (err instanceof UploadFailure) return; // the hook already shows the typed recovery text inline
          const { headline, detail } = classifyMutationError(err);
          toast(headline, detail, 'warning');
        },
      },
    );
  };

  const downloadFile = async (file: EmbeddedProcurementFile) => {
    if (!file.file_path) return;
    try {
      const url = await download(file.file_path, { download: true });
      // A link, not a new window: Safari blocks a window opened after the wait for the signed URL.
      const link = document.createElement('a');
      link.href = url;
      link.download = filename(file.file_path);
      link.click();
    } catch (err) {
      const { headline, detail } = classifyMutationError(err);
      toast(headline, detail, 'warning');
    }
  };

  const preview = (file: EmbeddedProcurementFile, opener: HTMLElement) =>
    viewer.open(
      procurementFileTarget({
        phase,
        file: { source: null, ms_web_url: null, ms_item_name: null, ...file },
        getSignedUrl: (path, opts) => download(path, opts),
      }),
      opener,
    );

  const confirmArchive = () => {
    if (!pendingArchive) return;
    const target = pendingArchive;
    setPendingArchive(null);
    archive.mutate(target.id, {
      onSuccess: () => toast(t('files.removed', 'File removed'), undefined, 'success'),
      onError: (err: unknown) => {
        const { headline, detail } = classifyMutationError(err);
        toast(headline, detail, 'warning');
      },
    });
  };

  return (
    <div className={hideHeading ? 'flex flex-col gap-1.5' : 'mt-2 flex flex-col gap-1.5 border-t border-dashed border-border/60 pt-2'}>
      <div className="flex items-center gap-2">
        {!hideHeading && (
          <>
            <span className="text-sm font-semibold text-muted-foreground">
              {t('files.heading', 'Attachments')}
            </span>
            <span className="flex-1" />
          </>
        )}
        {canWrite && (
          <>
            <input
              ref={inputRef}
              type="file"
              accept={FILE_INPUT_ACCEPT}
              aria-label={t('files.attachInput', 'Attach a file')}
              disabled={uploadDisabled}
              className="sr-only"
              tabIndex={-1}
              onChange={onPick}
            />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading || upload.isPending || uploadDisabled}
              className="touch-target inline-flex items-center gap-1 rounded-sm text-sm font-medium text-primary-text hover:underline disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Icon name="upload" className="size-3.5" />
              {uploading ? t('files.uploading', 'Uploading {{progress}}%', { progress }) : t('files.attach', 'Attach file')}
            </button>
          </>
        )}
      </div>

      {listPending ? (
        <p className="text-sm text-muted-foreground">{t('files.loading', 'Loading attachments…')}</p>
      ) : listError ? (
        <p role="alert" className="text-sm text-destructive-text">
          {t('files.loadError', 'Attachments could not be loaded.')}
        </p>
      ) : files.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('files.empty', 'No files attached.')}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {files.map((f) => {
            const name = procurementFileName({ source: null, ms_web_url: null, ms_item_name: null, ...f });
            return (
              <li key={f.id} className="flex items-center gap-2 text-sm">
                <Icon name="file" className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate" title={name}>
                  {name}
                </span>
                <span className="ml-auto flex items-center gap-1.5">
                  {(sharePointBacked(f) || isPreviewable(f.file_path)) && (
                    <button
                      type="button"
                      onClick={(e) => preview(f, e.currentTarget)}
                      aria-label={t('files.previewNamed', 'Preview file {{name}}', { name })}
                      title={t('files.preview', 'Preview')}
                      className="touch-target rounded-sm p-0.5 text-muted-foreground hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <Icon name="eye" className="size-4" />
                    </button>
                  )}
                  {f.file_path && <button
                    type="button"
                    onClick={() => void downloadFile(f)}
                    aria-label={t('files.downloadNamed', 'Download file {{name}}', { name })}
                    title={t('files.download', 'Download')}
                    className="touch-target rounded-sm p-0.5 text-muted-foreground hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <Icon name="download" className="size-4" />
                  </button>}
                  {canRemove && (
                    <button
                      type="button"
                      onClick={() => setPendingArchive(f)}
                      aria-label={t('files.removeNamed', 'Remove file {{name}}', { name })}
                      title={t('files.remove', 'Remove')}
                      className="touch-target rounded-sm p-0.5 text-muted-foreground hover:text-destructive focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    >
                      <Icon name="x" className="size-3.5" />
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {uploadError && (
        <p role="alert" className="text-sm text-destructive-text">
          {uploadError.message}
        </p>
      )}

      <ConfirmDialog
        open={pendingArchive !== null}
        tone="destructive"
        title={t('files.removeTitle', 'Remove this attachment?')}
        description={
          pendingArchive
            ? t('files.removeBody', 'This removes “{{name}}” from this record. It can be re-uploaded if needed.', { name: filename(pendingArchive.file_path) })
            : ''
        }
        confirmLabel={t('files.remove', 'Remove')}
        loading={archive.isPending}
        onConfirm={confirmArchive}
        onCancel={() => setPendingArchive(null)}
      />
    </div>
  );
};

ProcurementFilesSubsection.displayName = 'ProcurementFilesSubsection';

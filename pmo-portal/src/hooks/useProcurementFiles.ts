import { useState, useCallback, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { uploadWithProgress, classifyUploadError } from '@/src/lib/uploadTransport';
import { FILE_MIME_BY_EXT, MAX_FILE_SIZE_MB } from '@/src/lib/fileConstants';
import type { ClassifiedUploadError } from '@/src/lib/uploadTransport';
import { UploadFailure, uploadRecordFile } from '@/src/lib/m365/uploadClient';
import { useUploadDestination, useUploadFailureText } from '@/src/hooks/useUploadDestination';
import type { ProcPhase, ProcurementFileRow } from '@/src/lib/db/procurementFiles';

/**
 * Per-phase procurement-file list + upload/archive/download mutations (ADR-0023).
 *
 * Parallel to `useFileUpload` (the project-documents hook) but bound to a single phase row
 * (quotation/receipt/invoice) and the `procurement-files` bucket — kept separate so the two
 * streams stay isolated (no behavior change to the documents register). The DAL stamps
 * org_id via the column default + RLS; the client never sends it. `uploadedById` = the
 * current user id, passed by the caller (the file row records who uploaded it).
 */

function getExtension(filename: string): string {
  const lastDot = filename.lastIndexOf('.');
  return lastDot >= 0 ? filename.slice(lastDot).toLowerCase() : '';
}

export interface ProcFileUploadArgs {
  file: File;
  /** Optional human title for the file row (defaults to null → filename is the display). */
  title?: string | null;
}

export function useProcurementFiles(
  phase: ProcPhase,
  parentId: string,
  procurementId: string,
  uploadedById: string | null,
  /** `list: false` skips the per-row file-list query — for callers that already hold the files
   *  (the procurement detail query embeds them) and only need the upload/archive mutations. */
  opts?: { list?: boolean; /** `false`: the upload destination is not read yet (the caller's entry is closed); `uploadDisabled` holds until it is. */ destination?: boolean },
) {
  const qc = useQueryClient();
  const destination = useUploadDestination({ enabled: opts?.destination !== false });
  const failureText = useUploadFailureText();
  const queryKey = ['procurement-files', phase, parentId] as const;
  const invalidate = () => {
    qc.invalidateQueries({ queryKey });
    qc.invalidateQueries({ queryKey: ['procurement-files-batch', procurementId] });
    // The detail query embeds each row's files, so a change must refetch it too.
    qc.invalidateQueries({
      predicate: (q) => q.queryKey[0] === 'procurement' && q.queryKey[2] === procurementId,
    });
  };

  // A single in-flight upload per phase row (one file picker at a time).
  const [progress, setProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<ClassifiedUploadError | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const list = useQuery<ProcurementFileRow[]>({
    queryKey,
    queryFn: () => repositories.procurementFiles.list(phase, parentId),
    enabled: opts?.list !== false,
  });

  const runUpload = async ({ file, title }: ProcFileUploadArgs): Promise<ProcurementFileRow> => {
    setProgress(0);
    setUploadError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      if (destination.kind === 'microsoft') {
        // SharePoint destination: custody stores the file in the purchase case's folder, then ONE insert records
        // it. A failure leaves nothing saved and never falls back to private storage.
        const reference = await uploadRecordFile({ kind: 'procurement_file', phase, parent_id: parentId }, file, controller.signal);
        setProgress(100);
        try {
          return await repositories.procurementFiles.confirmMicrosoftUpload(phase, parentId, reference, title ?? null, uploadedById);
        } catch {
          throw new UploadFailure('attach');
        }
      }
      if (destination.kind === 'unknown') throw new UploadFailure('unavailable');
      const { signedUrl, path } = await repositories.procurementFiles.prepareUpload(
        phase,
        procurementId,
        file.name,
      );
      const ext = getExtension(file.name);
      const contentType = FILE_MIME_BY_EXT[ext] || file.type || 'application/octet-stream';
      await uploadWithProgress(signedUrl, file, {
        contentType,
        upsert: false,
        onProgress: (p) => setProgress(p),
        signal: controller.signal,
      });
      // Transport succeeded → the object is now in the bucket. If the confirm INSERT fails
      // (e.g. RLS reject), the object would orphan, so clean it up best-effort before
      // re-throwing (matches the shipped useFileUpload pattern, #78).
      try {
        const row = await repositories.procurementFiles.confirmUpload(
          phase,
          parentId,
          path,
          title ?? null,
          uploadedById,
        );
        return row;
      } catch (confirmError) {
        repositories.procurementFiles.cleanupObject(path).catch(() => {});
        throw confirmError;
      }
    } finally {
      abortRef.current = null;
    }
  };

  const upload = useMutation({
    mutationFn: runUpload,
    onSuccess: () => {
      setProgress(null);
      invalidate();
    },
    onError: (error: unknown) => {
      const classified: ClassifiedUploadError = error instanceof UploadFailure
        ? error.kind === 'cancelled'
          ? { type: 'cancel', message: 'Upload cancelled' }
          : { type: 'server', message: failureText(error.kind, { purchase: true }) }
        : classifyUploadError(error, MAX_FILE_SIZE_MB);
      if (classified.type !== 'cancel') setUploadError(classified);
      setProgress(null);
      abortRef.current = null;
    },
  });

  const archive = useMutation({
    mutationFn: (id: string) => repositories.procurementFiles.archive(phase, id),
    onSuccess: () => invalidate(),
  });

  const download = useCallback(
    (filePath: string, opts?: { download?: boolean; expiresIn?: number }) =>
      repositories.procurementFiles.getSignedUrl(filePath, opts),
    [],
  );

  const cancelUpload = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const clearUploadError = useCallback(() => setUploadError(null), []);

  /** True until the org's destination is known: callers withhold the attach control rather than guess. */
  const uploadDisabled = destination.kind === 'unknown';
  return { list, upload, archive, download, progress, uploadError, cancelUpload, clearUploadError, uploadDisabled };
}
